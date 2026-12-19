import React, { useContext, useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, TextInput, TouchableOpacity } from 'react-native';
import { Droplet, ShieldAlert, Stethoscope, FileText, Plus, X, Trash2 } from 'lucide-react-native';
import { AppContext } from '../store/AppContext';
import {
  BLOOD_GROUPS,
  MEDICAL_RECORD_CATEGORY,
  MEDICAL_RECORD_TYPES,
  MedicalProfile,
  MedicalRecordType,
  createEmptyMedicalProfile
} from '../types';

const TagListEditor: React.FC<{
  label: string;
  placeholder: string;
  items: string[];
  onChange: (items: string[]) => void;
}> = ({ label, placeholder, items, onChange }) => {
  const [draft, setDraft] = useState('');

  const add = () => {
    const value = draft.trim();
    if (!value || items.some((i) => i.toLowerCase() === value.toLowerCase())) {
      setDraft('');
      return;
    }
    onChange([...items, value]);
    setDraft('');
  };

  return (
    <View className="space-y-2">
      <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">
        {label}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {items.length === 0 && (
          <Text className="text-[11px] text-neutral-400 font-semibold">None recorded</Text>
        )}
        {items.map((item) => (
          <View
            key={item}
            className="flex-row items-center gap-1.5 bg-[#eff6ff] pl-3 pr-2 py-1.5 rounded-full"
          >
            <Text className="text-[11px] font-bold text-[#007aff]">{item}</Text>
            <TouchableOpacity
              onPress={() => onChange(items.filter((i) => i !== item))}
              accessibilityLabel={`Remove ${item}`}
            >
              <X size={12} color="#007aff" />
            </TouchableOpacity>
          </View>
        ))}
      </View>
      <View className="flex-row items-center bg-neutral-50 border border-neutral-200 rounded-xl pl-3 pr-1 py-0.5">
        <TextInput
          value={draft}
          onChangeText={setDraft}
          onSubmitEditing={add}
          placeholder={placeholder}
          placeholderTextColor="#8e8e93"
          className="flex-1 py-2.5 text-xs text-neutral-800 font-semibold"
        />
        <TouchableOpacity
          onPress={add}
          className="w-8 h-8 rounded-lg bg-[#007aff] items-center justify-center"
          accessibilityLabel={`Add ${label}`}
        >
          <Plus size={14} color="#ffffff" />
        </TouchableOpacity>
      </View>
    </View>
  );
};

const Field: React.FC<{
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
}> = ({ label, value, onChangeText, placeholder, multiline }) => (
  <View className="space-y-1.5">
    <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">
      {label}
    </Text>
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor="#8e8e93"
      multiline={multiline}
      className="bg-neutral-50 border border-neutral-200 rounded-xl px-3 py-2.5 text-xs text-neutral-800 font-semibold"
      style={multiline ? { minHeight: 64, textAlignVertical: 'top' } : undefined}
    />
  </View>
);

export const MedicalRecordsPanel: React.FC = () => {
  const context = useContext(AppContext);

  const parents = context?.people || [];
  const [selectedId, setSelectedId] = useState<string>(
    context?.currentPersonId || parents[0]?.id || ''
  );
  const activeId = parents.some((p) => p.id === selectedId) ? selectedId : parents[0]?.id || '';
  const person = parents.find((p) => p.id === activeId);

  const [recordType, setRecordType] = useState<MedicalRecordType>('Diagnosis');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [provider, setProvider] = useState('');
  const [notes, setNotes] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [doctorSpecialty, setDoctorSpecialty] = useState('');
  const [doctorPhone, setDoctorPhone] = useState('');
  const [typeFilter, setTypeFilter] = useState<'All' | MedicalRecordType>('All');
  const [fhirConditions, setFhirConditions] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    const sid = person?.backendSubjectId;
    if (!sid || !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(sid)) {
      setFhirConditions([]);
      return;
    }
    import('../services/api-client/client')
      .then(({ apiClient }) => apiClient.subjects.getFhirConditions(sid))
      .then((bundle: any) => {
        if (!active) return;
        const entries = Array.isArray(bundle?.entry) ? bundle.entry : [];
        const names = entries
          .map((e: any) => e?.resource?.code?.text || e?.resource?.code?.coding?.[0]?.display)
          .filter(Boolean);
        setFhirConditions(names);
      })
      .catch(() => {
        if (active) setFhirConditions([]);
      });
    return () => {
      active = false;
    };
  }, [person?.backendSubjectId]);

  const profile: MedicalProfile = useMemo(
    () =>
      context?.medicalProfiles?.[activeId] ||
      createEmptyMedicalProfile(activeId, person?.conditions || []),
    [context?.medicalProfiles, activeId, person?.conditions]
  );

  const records = useMemo(
    () =>
      (context?.records || []).filter(
        (r) =>
          r.category === MEDICAL_RECORD_CATEGORY &&
          r.personId === activeId &&
          (typeFilter === 'All' || r.tag === typeFilter)
      ),
    [context?.records, activeId, typeFilter]
  );

  if (!context) return null;

  if (parents.length === 0) {
    return (
      <View className="p-5">
        <View className="bg-white rounded-2xl p-6 border border-neutral-100 items-center">
          <Text className="text-xs font-semibold text-neutral-400 text-center">
            Add a parent profile first to keep their medical records.
          </Text>
        </View>
      </View>
    );
  }

  const update = (patch: Partial<MedicalProfile>) => context.updateMedicalProfile(activeId, patch);

  const saveRecord = () => {
    const saved = context.addMedicalRecord({
      personId: activeId,
      type: recordType,
      title,
      date: date.trim() || new Date().toLocaleDateString(),
      provider,
      notes
    });
    if (saved) {
      setTitle('');
      setDate('');
      setProvider('');
      setNotes('');
    }
  };

  const addDoctor = () => {
    const name = doctorName.trim();
    if (!name) {
      context.showToast("Enter the doctor's name first.");
      return;
    }
    update({
      doctors: [
        ...profile.doctors,
        {
          id: `doc-${Date.now()}`,
          name,
          specialty: doctorSpecialty.trim(),
          phone: doctorPhone.trim() || undefined
        }
      ]
    });
    setDoctorName('');
    setDoctorSpecialty('');
    setDoctorPhone('');
    context.showToast(`Dr. ${name.replace(/^dr\.?\s*/i, '')} added to care team.`);
  };

  return (
    <ScrollView className="flex-1 bg-[#f2f2f7]" keyboardShouldPersistTaps="handled">
      <View className="p-5 space-y-5 pb-28">
        {/* Parent selector */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View className="flex-row gap-2.5">
            {parents.map((p) => (
              <TouchableOpacity
                key={p.id}
                onPress={() => setSelectedId(p.id)}
                className={`px-4 py-2 rounded-full border ${
                  activeId === p.id
                    ? 'bg-[#007aff] border-[#007aff]'
                    : 'bg-white border-neutral-200'
                }`}
              >
                <Text
                  className={`text-xs font-bold ${activeId === p.id ? 'text-white' : 'text-neutral-700'}`}
                >
                  {p.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>

        {/* Medical profile */}
        <View className="bg-white rounded-2xl p-5 border border-neutral-100 space-y-5">
          <View className="flex-row items-center gap-2">
            <ShieldAlert size={16} color="#ff3b30" />
            <Text className="text-sm font-bold text-neutral-900">
              {person?.name}&apos;s Medical Profile
            </Text>
          </View>

          <View className="space-y-2">
            <View className="flex-row items-center gap-1.5">
              <Droplet size={12} color="#ff3b30" />
              <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">
                Blood group
              </Text>
            </View>
            <View className="flex-row flex-wrap gap-2">
              {BLOOD_GROUPS.map((bg) => (
                <TouchableOpacity
                  key={bg}
                  onPress={() => update({ bloodGroup: profile.bloodGroup === bg ? '' : bg })}
                  className={`px-3.5 py-1.5 rounded-full border ${
                    profile.bloodGroup === bg
                      ? 'bg-[#ff3b30] border-[#ff3b30]'
                      : 'bg-white border-neutral-200'
                  }`}
                >
                  <Text
                    className={`text-xs font-bold ${profile.bloodGroup === bg ? 'text-white' : 'text-neutral-700'}`}
                  >
                    {bg}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {fhirConditions.length > 0 && (
            <View
              style={{
                backgroundColor: '#EFF6FF',
                borderColor: '#BFDBFE',
                borderWidth: 1,
                borderRadius: 10,
                padding: 12,
                marginBottom: 10
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#1E3A8A', marginBottom: 4 }}>
                FHIR Conditions (Direct Source of Truth)
              </Text>
              <Text style={{ fontSize: 13, color: '#1E40AF' }}>{fhirConditions.join(' • ')}</Text>
            </View>
          )}

          <TagListEditor
            label="Chronic conditions"
            placeholder="e.g. Hypertension, Type 2 Diabetes"
            items={profile.conditions}
            onChange={(conditions) => update({ conditions })}
          />
          <TagListEditor
            label="Allergies"
            placeholder="e.g. Penicillin, Peanuts"
            items={profile.allergies}
            onChange={(allergies) => update({ allergies })}
          />
          <TagListEditor
            label="Past surgeries"
            placeholder="e.g. Appendectomy (2015)"
            items={profile.surgeries}
            onChange={(surgeries) => update({ surgeries })}
          />

          <Field
            label="Insurance provider"
            value={profile.insuranceProvider}
            onChangeText={(insuranceProvider) => update({ insuranceProvider })}
            placeholder="e.g. Star Health"
          />
          <Field
            label="Policy number"
            value={profile.insurancePolicyNumber}
            onChangeText={(insurancePolicyNumber) => update({ insurancePolicyNumber })}
            placeholder="Policy / member ID"
          />
          <Field
            label="Notes for doctors"
            value={profile.notes}
            onChangeText={(n) => update({ notes: n })}
            placeholder="Anything a new doctor should know"
            multiline
          />
        </View>

        {/* Care team */}
        <View className="bg-white rounded-2xl p-5 border border-neutral-100 space-y-4">
          <View className="flex-row items-center gap-2">
            <Stethoscope size={16} color="#007aff" />
            <Text className="text-sm font-bold text-neutral-900">Doctors</Text>
          </View>
          {profile.doctors.length === 0 && (
            <Text className="text-[11px] text-neutral-400 font-semibold">
              No doctors added yet.
            </Text>
          )}
          {profile.doctors.map((d) => (
            <View
              key={d.id}
              className="flex-row items-center justify-between bg-neutral-50 rounded-xl px-3.5 py-2.5"
            >
              <View className="flex-1">
                <Text className="text-xs font-bold text-neutral-800">{d.name}</Text>
                <Text className="text-[10px] text-neutral-400 font-semibold">
                  {[d.specialty, d.phone].filter(Boolean).join(' • ') || 'No details'}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => update({ doctors: profile.doctors.filter((x) => x.id !== d.id) })}
                accessibilityLabel={`Remove ${d.name}`}
              >
                <Trash2 size={14} color="#ff3b30" />
              </TouchableOpacity>
            </View>
          ))}
          <Field
            label="Doctor name"
            value={doctorName}
            onChangeText={setDoctorName}
            placeholder="Dr. Sharma"
          />
          <Field
            label="Specialty"
            value={doctorSpecialty}
            onChangeText={setDoctorSpecialty}
            placeholder="Cardiology"
          />
          <Field
            label="Phone"
            value={doctorPhone}
            onChangeText={setDoctorPhone}
            placeholder="+91 ..."
          />
          <TouchableOpacity
            onPress={addDoctor}
            className="bg-[#007aff] py-3 rounded-xl items-center active:scale-95"
          >
            <Text className="text-xs font-bold text-white">Add doctor</Text>
          </TouchableOpacity>
        </View>

        {/* Add record */}
        <View className="bg-white rounded-2xl p-5 border border-neutral-100 space-y-4">
          <View className="flex-row items-center gap-2">
            <FileText size={16} color="#34c759" />
            <Text className="text-sm font-bold text-neutral-900">Add medical record</Text>
          </View>
          <View className="flex-row flex-wrap gap-2">
            {MEDICAL_RECORD_TYPES.map((t) => (
              <TouchableOpacity
                key={t}
                onPress={() => setRecordType(t)}
                className={`px-3.5 py-1.5 rounded-full border ${
                  recordType === t ? 'bg-[#34c759] border-[#34c759]' : 'bg-white border-neutral-200'
                }`}
              >
                <Text
                  className={`text-xs font-bold ${recordType === t ? 'text-white' : 'text-neutral-700'}`}
                >
                  {t}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <Field
            label="Title"
            value={title}
            onChangeText={setTitle}
            placeholder="e.g. HbA1c 6.4%"
          />
          <Field label="Date" value={date} onChangeText={setDate} placeholder="e.g. 14 Aug 2026" />
          <Field
            label="Doctor / hospital"
            value={provider}
            onChangeText={setProvider}
            placeholder="e.g. Apollo Hospital"
          />
          <Field
            label="Notes"
            value={notes}
            onChangeText={setNotes}
            placeholder="Findings, dosage, follow-up"
            multiline
          />
          <TouchableOpacity
            onPress={saveRecord}
            className="bg-[#34c759] py-3 rounded-xl items-center active:scale-95"
          >
            <Text className="text-xs font-bold text-white">Save record</Text>
          </TouchableOpacity>
        </View>

        {/* Records list */}
        <View className="space-y-3">
          <Text className="text-xs font-bold text-neutral-400 uppercase tracking-widest pl-1">
            Saved records ({records.length})
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View className="flex-row gap-2">
              {(['All', ...MEDICAL_RECORD_TYPES] as const).map((t) => (
                <TouchableOpacity
                  key={t}
                  onPress={() => setTypeFilter(t)}
                  className={`px-3.5 py-1.5 rounded-full border ${
                    typeFilter === t
                      ? 'bg-[#007aff] border-[#007aff]'
                      : 'bg-white border-neutral-200'
                  }`}
                >
                  <Text
                    className={`text-xs font-bold ${typeFilter === t ? 'text-white' : 'text-neutral-700'}`}
                  >
                    {t}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
          {records.length === 0 ? (
            <View className="bg-white rounded-2xl p-6 border border-neutral-100 items-center">
              <Text className="text-xs font-semibold text-neutral-400">
                No medical records yet.
              </Text>
            </View>
          ) : (
            records.map((r) => (
              <View
                key={r.id}
                className="bg-white rounded-2xl p-4 border border-neutral-100 flex-row items-start justify-between gap-3"
              >
                <View className="flex-1 space-y-1">
                  <View className="flex-row items-center gap-2">
                    <View className="bg-[#eff4ff] px-2 py-0.5 rounded-full">
                      <Text className="text-[8px] font-black text-[#4338ca] uppercase">
                        {r.tag}
                      </Text>
                    </View>
                    <Text className="text-xs font-bold text-neutral-900 flex-1">{r.title}</Text>
                  </View>
                  {!!r.subtitle && (
                    <Text className="text-[10px] text-neutral-400 font-semibold">{r.subtitle}</Text>
                  )}
                  {!!r.details && (
                    <Text className="text-[11px] text-neutral-600 leading-relaxed">
                      {r.details}
                    </Text>
                  )}
                </View>
                <TouchableOpacity
                  onPress={() => context.removeMedicalRecord(r.id)}
                  accessibilityLabel={`Delete ${r.title}`}
                >
                  <Trash2 size={14} color="#ff3b30" />
                </TouchableOpacity>
              </View>
            ))
          )}
        </View>
      </View>
    </ScrollView>
  );
};
