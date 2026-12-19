import { useContext, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View
} from 'react-native';
import { useRouter } from 'expo-router';
import { Pill, CheckCircle2, Clock } from 'lucide-react-native';
import { DeviceFrame } from '../../src/components/DeviceFrame';
import { ParentBottomNavBar } from '../../src/components/Navigation';
import { useAuth } from '../../src/hooks/useAuth';
import { AppContext } from '../../src/store/AppContext';
import { apiClient } from '../../src/services/api-client/client';
import {
  loadMedicationLog,
  saveMedicationLog,
  ManualMedicationEntry
} from '../../src/services/manualMedicationLog';

interface PersonalMedItem {
  id: string;
  name: string;
  dose?: string;
  scheduledTime?: string;
  status: 'taken' | 'pending' | 'missed';
  source: 'db' | 'local';
  definitionSource?: 'FHIR' | 'KinGuardian';
  adherenceSource?: 'KinGuardian';
}

function ScheduledPersonalMedicines({ userId }: { userId: string }) {
  const context = useContext(AppContext);
  const [dbMeds, setDbMeds] = useState<PersonalMedItem[] | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const parentPerson =
    context?.people.find(
      (p) =>
        p.id === context.currentPersonId ||
        p.id === 'dad' ||
        (p.relationship || '').toLowerCase().includes('father') ||
        (p.relationship || '').toLowerCase().includes('parent')
    ) || context?.people[0];
  const targetSubjectId = parentPerson?.backendSubjectId || userId;
  const targetPersonId = parentPerson?.id || 'dad';

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      apiClient.medications.listBySubject(targetSubjectId),
      apiClient.medications.getFhirMedicationRequests(targetSubjectId)
    ])
      .then(([adherenceRes, fhirRes]) => {
        if (!active) return;
        const merged: PersonalMedItem[] = [];
        const seenNames = new Set<string>();
        const adherenceRows =
          adherenceRes.status === 'fulfilled' && Array.isArray(adherenceRes.value?.data)
            ? adherenceRes.value.data
            : [];
        const adherenceByName = new Map<string, any>();
        for (const row of adherenceRows) {
          const key = String(row.medication_name || '')
            .trim()
            .toLowerCase();
          if (key && !adherenceByName.has(key)) adherenceByName.set(key, row);
        }

        if (fhirRes.status === 'fulfilled' && Array.isArray(fhirRes.value?.entry)) {
          for (const entry of fhirRes.value.entry) {
            const res = entry?.resource;
            if (!res || res.resourceType !== 'MedicationRequest') continue;
            const codingName = String(
              res.medicationCodeableConcept?.coding?.[0]?.display || ''
            ).trim();
            const fullText = String(res.medicationCodeableConcept?.text || 'Medication').trim();
            const medName = codingName || fullText.split(/\s+/)[0] || fullText;
            const doseText =
              codingName && fullText.toLowerCase().startsWith(codingName.toLowerCase())
                ? fullText.slice(codingName.length).trim()
                : fullText.split(/\s+/).slice(1).join(' ');
            const rawSched = String(res.dosageInstruction?.[0]?.text || 'Daily');
            const scheduledTime = rawSched.replace(/^Scheduled:\s*/i, '').trim() || 'Daily';
            const adherence = adherenceByName.get(medName.toLowerCase());
            seenNames.add(medName.toLowerCase());
            merged.push({
              id: String(adherence?.id || res.id || `fhir-${merged.length}`),
              name: medName,
              dose: doseText || String(adherence?.dose || ''),
              scheduledTime,
              status:
                adherence?.status === 'taken'
                  ? 'taken'
                  : adherence?.status === 'missed'
                    ? 'missed'
                    : 'pending',
              source: 'db',
              definitionSource: 'FHIR',
              adherenceSource: 'KinGuardian'
            });
          }
        }

        for (const m of adherenceRows) {
          const medName = String(m.medication_name || 'Medication').trim();
          if (seenNames.has(medName.toLowerCase())) continue;
          seenNames.add(medName.toLowerCase());
          merged.push({
            id: String(m.id),
            name: medName,
            dose: m.dose || '',
            scheduledTime: m.scheduled_time || 'Daily',
            status: m.status === 'taken' ? 'taken' : m.status === 'missed' ? 'missed' : 'pending',
            source: 'db',
            definitionSource: 'KinGuardian',
            adherenceSource: 'KinGuardian'
          });
        }

        setDbMeds(merged);
      })
      .catch(() => {
        if (active) setDbMeds([]);
      });
    return () => {
      active = false;
    };
  }, [targetSubjectId]);

  const localPersonalMeds: PersonalMedItem[] = (context?.medications || [])
    .filter((m) => m.personId === targetPersonId)
    .map((m) => ({
      id: m.id,
      name: m.name,
      dose: m.dose,
      scheduledTime: m.scheduledTime || 'Scheduled',
      status: m.status === 'taken' ? 'taken' : m.status === 'missed' ? 'missed' : 'pending',
      source: 'local'
    }));

  const defaultFallbackMeds: PersonalMedItem[] = [
    {
      id: 'rec-5',
      name: 'Atorvastatin',
      dose: '20 mg',
      scheduledTime: '8:00 PM',
      status: context?.medications.some(
        (m) =>
          (m.id === 'rec-5' || m.name.toLowerCase().includes('atorvastatin')) &&
          m.status === 'taken'
      )
        ? 'taken'
        : 'pending',
      source: 'local',
      definitionSource: 'FHIR',
      adherenceSource: 'KinGuardian'
    },
    {
      id: 'med-amlodipine',
      name: 'Amlodipine',
      dose: '5 mg',
      scheduledTime: '8:00 AM',
      status: context?.medications.some(
        (m) => m.name.toLowerCase().includes('amlodipine') && m.status === 'taken'
      )
        ? 'taken'
        : 'pending',
      source: 'local',
      definitionSource: 'FHIR',
      adherenceSource: 'KinGuardian'
    },
    {
      id: 'med-metformin',
      name: 'Metformin',
      dose: '500 mg',
      scheduledTime: '8:00 AM',
      status: context?.medications.some(
        (m) => m.name.toLowerCase().includes('metformin') && m.status === 'taken'
      )
        ? 'taken'
        : 'pending',
      source: 'local',
      definitionSource: 'FHIR',
      adherenceSource: 'KinGuardian'
    }
  ];

  const items =
    dbMeds && dbMeds.length > 0
      ? dbMeds
      : localPersonalMeds.length > 0
        ? localPersonalMeds
        : context?.isDemoAccount
          ? defaultFallbackMeds
          : [];

  const handleMarkTaken = async (item: PersonalMedItem) => {
    if (confirmingId === item.id) return;
    setConfirmingId(item.id);
    const actorName = parentPerson?.name || 'Parent';
    try {
      await apiClient.medications
        .recordAdherence(
          targetSubjectId,
          {
            medication_name: item.name,
            dose: item.dose,
            scheduled_time: item.scheduledTime,
            status: 'taken',
            confirmed_by: actorName
          },
          `med-${item.id}-${new Date().toISOString().slice(0, 10)}`
        )
        .catch(() => {});

      context?.handleConfirmMedication(item.id, item.name, true);
      setDbMeds((prev) =>
        prev ? prev.map((m) => (m.id === item.id ? { ...m, status: 'taken' } : m)) : prev
      );
      context?.showToast(`${item.name} marked as taken by ${actorName}.`);
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <View className="bg-white rounded-2xl p-5 space-y-3 mb-4">
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-row items-center gap-2 flex-1 pr-2">
          <Pill size={18} color="#007aff" />
          <Text
            accessibilityRole="header"
            className="text-base font-bold text-neutral-900 flex-shrink"
          >
            Your Scheduled Medicines
          </Text>
        </View>
        <Text className="text-[10px] font-bold text-[#007aff] uppercase shrink-0">
          Personal Only
        </Text>
      </View>

      {dbMeds === null ? (
        <ActivityIndicator />
      ) : items.length === 0 ? (
        <Text className="text-sm text-neutral-500">
          No scheduled medications assigned to your profile right now.
        </Text>
      ) : (
        <View className="space-y-3">
          {items.map((item) => {
            const isTaken = item.status === 'taken';
            return (
              <View
                key={item.id}
                className={`p-4 rounded-2xl border ${
                  isTaken
                    ? 'bg-emerald-50/40 border-emerald-200'
                    : 'bg-amber-50/40 border-amber-200'
                } space-y-2.5`}
              >
                <View className="flex-row items-center justify-between">
                  <View className="flex-1 pr-2">
                    <Text className="text-base font-bold text-neutral-900">
                      {item.name}
                      {item.dose ? ` • ${item.dose}` : ''}
                    </Text>
                    <View className="flex-row items-center gap-1 mt-0.5">
                      <Clock size={12} color="#6b7280" />
                      <Text className="text-xs text-neutral-500 font-semibold">
                        {item.scheduledTime}
                        {item.definitionSource
                          ? ` • Rx: ${item.definitionSource} · Adherence: ${item.adherenceSource}`
                          : ''}
                      </Text>
                    </View>
                  </View>
                  <View
                    className={`px-2.5 py-1 rounded-full ${
                      isTaken ? 'bg-emerald-100' : 'bg-amber-100'
                    }`}
                  >
                    <Text
                      className={`text-[10px] font-extrabold uppercase ${
                        isTaken ? 'text-emerald-800' : 'text-amber-800'
                      }`}
                    >
                      {isTaken ? 'Taken' : item.status === 'missed' ? 'Due / Missed' : 'Scheduled'}
                    </Text>
                  </View>
                </View>

                {!isTaken ? (
                  <TouchableOpacity
                    onPress={() => handleMarkTaken(item)}
                    disabled={confirmingId === item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Mark ${item.name}${item.dose ? ` ${item.dose}` : ''} as taken`}
                    accessibilityHint="Records medication adherence and notifies family coordinator"
                    accessibilityState={{ disabled: confirmingId === item.id }}
                    className="bg-[#34c759] py-3 min-h-[44px] rounded-xl items-center justify-center active:scale-95"
                  >
                    <Text className="text-white font-bold text-xs">
                      {confirmingId === item.id ? 'Recording...' : 'Mark Taken'}
                    </Text>
                  </TouchableOpacity>
                ) : (
                  <View
                    accessible
                    accessibilityLabel={`${item.name} adherence confirmed`}
                    className="flex-row items-center gap-1.5"
                  >
                    <CheckCircle2 size={14} color="#059669" />
                    <Text className="text-xs font-semibold text-emerald-700">
                      Adherence confirmed
                    </Text>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

function MedicationLog({ userId }: { userId: string }) {
  const [entries, setEntries] = useState<ManualMedicationEntry[] | null>(null);
  const [name, setName] = useState('');
  const [dose, setDose] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saveInProgress = useRef(false);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    loadMedicationLog(userId)
      .then((saved) => {
        if (active.current) setEntries(saved);
      })
      .catch((err) => {
        console.warn('Failed to load medication log:', err);
        if (active.current)
          setError('Could not load your medication log. Reopen this screen to try again.');
      });
    return () => {
      active.current = false;
    };
  }, [userId]);

  const recordTaken = async () => {
    if (!entries || saveInProgress.current) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Enter the medicine name before recording a dose.');
      return;
    }

    saveInProgress.current = true;
    setSaving(true);
    setError(null);
    const updated = [
      { name: trimmedName, dose: dose.trim(), recordedAt: new Date().toISOString() },
      ...entries
    ];
    try {
      await saveMedicationLog(userId, updated);
      if (active.current) {
        setEntries(updated);
        setName('');
        setDose('');
      }
    } catch (err) {
      console.warn('Failed to save medication log:', err);
      if (active.current) setError('Could not save this entry. Please try again.');
    } finally {
      saveInProgress.current = false;
      if (active.current) setSaving(false);
    }
  };

  return (
    <View className="space-y-4">
      <View className="bg-white rounded-2xl p-5 space-y-3">
        <Text className="text-lg font-bold text-neutral-900">Record a dose</Text>
        <Text className="text-sm text-neutral-600">
          Record only a dose you have taken. This is self-reported, not verified by a device.
        </Text>
        <TextInput
          accessibilityLabel="Medicine name"
          placeholder="Medicine name"
          value={name}
          onChangeText={setName}
          editable={entries !== null && !saving}
          className="border border-neutral-300 rounded-xl p-3 text-neutral-900"
        />
        <TextInput
          accessibilityLabel="Dose, optional"
          placeholder="Dose (optional)"
          value={dose}
          onChangeText={setDose}
          editable={entries !== null && !saving}
          className="border border-neutral-300 rounded-xl p-3 text-neutral-900"
        />
        {error && (
          <Text accessibilityRole="alert" className="text-red-700">
            {error}
          </Text>
        )}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ disabled: entries === null || saving }}
          disabled={entries === null || saving}
          onPress={recordTaken}
          className="bg-[#007aff] py-3.5 rounded-xl items-center disabled:opacity-50"
        >
          <Text className="text-white font-bold">
            {saving ? 'Saving...' : 'Record as taken now'}
          </Text>
        </TouchableOpacity>
        <Text className="text-xs text-neutral-500">
          Saved on this device only. Not shared with your care circle or synced to another device.
        </Text>
      </View>
      <View className="bg-white rounded-2xl p-5 space-y-3">
        <Text className="text-lg font-bold text-neutral-900">Self-reported history</Text>
        {entries === null && !error && <ActivityIndicator />}
        {entries?.length === 0 && <Text className="text-neutral-500">No doses recorded yet.</Text>}
        {entries?.map((entry, index) => (
          <View key={`${entry.recordedAt}-${index}`} className="border-t border-neutral-100 pt-3">
            <Text className="font-bold text-neutral-900">
              {entry.name}
              {entry.dose ? ` - ${entry.dose}` : ''}
            </Text>
            <Text className="text-sm text-neutral-500">
              {new Date(entry.recordedAt).toLocaleString()}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export default function ParentMedicinesRoute() {
  const { user } = useAuth();
  const router = useRouter();

  return (
    <DeviceFrame>
      <View className="flex-1 bg-[#f2f2f7]">
        <View className="bg-white pt-6 pb-5 px-6 border-b border-neutral-100">
          <Text className="text-2xl font-bold text-neutral-900">Medicines</Text>
        </View>
        <ScrollView className="flex-1 p-5">
          {user ? (
            <>
              <ScheduledPersonalMedicines userId={user.id} />
              <MedicationLog key={user.id} userId={user.id} />
            </>
          ) : (
            <Text>Sign in to record your medicines.</Text>
          )}
          <View className="h-28" />
        </ScrollView>
        <ParentBottomNavBar
          activeTab="medicines"
          onTabChange={(tab) => {
            if (tab === 'home') router.push('/(parent)');
            else if (tab === 'profile') router.push('/(parent)/profile');
            else if (tab === 'ask') router.push('/(parent)/ask');
          }}
        />
      </View>
    </DeviceFrame>
  );
}
