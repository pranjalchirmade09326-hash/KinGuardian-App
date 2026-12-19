import { useContext, useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { AppContext } from '../../src/store/AppContext';
import { ParentBottomNavBar } from '../../src/components/Navigation';
import { DeviceFrame } from '../../src/components/DeviceFrame';
import { SimulatorControls } from '../../src/components/SimulatorControls';
import { useRouter } from 'expo-router';
import {
  Calendar,
  Clock,
  MapPin,
  Stethoscope,
  CheckCircle2,
  X,
  Sparkles
} from 'lucide-react-native';
import { useAuth } from '../../src/hooks/useAuth';
import { apiClient } from '../../src/services/api-client/client';
import { formatTimeForParent, getTimezoneForLocation } from '../../src/utils/timezone';

export default function AppointmentsRoute() {
  const context = useContext(AppContext);
  const { user } = useAuth();
  const router = useRouter();
  const [dbAppointments, setDbAppointments] = useState<any[] | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({
    id_card: true,
    bp_log: true,
    meds_list: false,
    lab_reports: false
  });

  const parentPerson =
    context?.people.find(
      (p) =>
        p.id === context.currentPersonId ||
        p.id === 'dad' ||
        (p.relationship || '').toLowerCase().includes('father') ||
        (p.relationship || '').toLowerCase().includes('parent')
    ) || context?.people[0];

  const targetSubjectId = parentPerson?.backendSubjectId || user?.id;

  useEffect(() => {
    let active = true;
    if (!targetSubjectId) {
      setDbAppointments([]);
      return;
    }
    Promise.allSettled([
      apiClient.subjects.listAppointments(targetSubjectId),
      apiClient.subjects.getFhirAppointments(targetSubjectId)
    ])
      .then(([dbRes, fhirRes]) => {
        if (!active) return;
        const dbList =
          dbRes.status === 'fulfilled' && Array.isArray(dbRes.value?.data) ? dbRes.value.data : [];
        if (dbList.length > 0) {
          setDbAppointments(dbList);
          return;
        }
        const fhirEntries =
          fhirRes.status === 'fulfilled' && Array.isArray(fhirRes.value?.entry)
            ? fhirRes.value.entry
            : [];
        const mapped = fhirEntries
          .map((e: any) => e?.resource)
          .filter(Boolean)
          .map((r: any) => ({
            id: r.id,
            title: r.specialty?.[0]?.text || r.description || 'Consultation',
            doctor_name:
              r.participant?.find((p: any) => p.actor?.type === 'Practitioner')?.actor?.display ||
              'Dr. Sharma',
            clinic_name:
              r.participant?.find((p: any) => p.actor?.type === 'Location')?.actor?.display ||
              'Apollo Hospital',
            scheduled_at: r.start,
            timezone:
              r.extension?.find((ex: any) => String(ex.url || '').includes('parent-timezone'))
                ?.valueString || 'Asia/Kolkata'
          }));
        setDbAppointments(mapped);
      })
      .catch(() => {
        if (active) setDbAppointments([]);
      });
    return () => {
      active = false;
    };
  }, [targetSubjectId]);

  if (!context) return null;

  const parentFirstName =
    user?.role === 'parent' && user?.name
      ? user.name.split(' ')[0]
      : parentPerson?.name?.split(' ')[0] || context.primaryParentName || 'Parent';
  const parentCity = parentPerson?.city || user?.city || 'Chennai';
  const parentTz =
    parentPerson?.timezone || getTimezoneForLocation(parentCity, parentPerson?.country || 'India');

  const dbAppt = dbAppointments && dbAppointments.length > 0 ? dbAppointments[0] : null;
  const ctxAppt =
    context.appointments.find((a) => !parentPerson || a.personId === parentPerson.id) ||
    context.appointments[0];

  const department = dbAppt?.title || ctxAppt?.specialty || 'Cardiology';
  const doctorName = dbAppt?.doctor_name || ctxAppt?.doctorName || 'Dr. Sharma';
  const clinicLocation =
    dbAppt?.clinic_name || ctxAppt?.location || `Apollo Hospital ${parentCity}`;

  let dateLabel = ctxAppt?.date || 'Tomorrow';
  let timeLabel = ctxAppt?.time
    ? ctxAppt.time.replace(/\s+(IST|GMT|BST|UTC)$/i, '').trim()
    : '4:00 PM';

  if (dbAppt?.scheduled_at) {
    const dt = new Date(dbAppt.scheduled_at);
    if (!Number.isNaN(dt.getTime())) {
      const apptTz = dbAppt.timezone || parentTz;
      dateLabel = dt.toLocaleDateString('en-US', {
        timeZone: apptTz,
        weekday: 'short',
        month: 'short',
        day: 'numeric'
      });
      timeLabel = formatTimeForParent(dbAppt.scheduled_at, apptTz);
    }
  }

  return (
    <DeviceFrame>
      <View className="flex-1 relative bg-[#f2f2f7]">
        {/* Header */}
        <View className="bg-white pt-6 pb-5 px-6 border-b border-neutral-100 space-y-0.5">
          <Text className="text-2xl font-bold text-neutral-900 tracking-tight">
            My next appointment
          </Text>
          <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
            {parentFirstName}'s Clinic Schedule • {parentCity}
          </Text>
        </View>

        <ScrollView className="flex-1 p-5 space-y-5">
          {dbAppointments === null ? (
            <View className="py-10 items-center">
              <ActivityIndicator color="#007aff" />
            </View>
          ) : (
            <View className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-5">
              {/* Simple Local-Time Reminder Banner (APT-002) */}
              <View className="bg-blue-50 border border-blue-200 rounded-2xl p-4 space-y-1">
                <Text className="text-[10px] font-extrabold text-[#007aff] uppercase tracking-wider">
                  Appointment Reminder (Local Time)
                </Text>
                <Text className="text-base font-bold text-neutral-900">
                  Your {department} visit is {dateLabel} at {timeLabel}.
                </Text>
                <Text className="text-xs text-neutral-600">
                  Please arrive 15 minutes early at {clinicLocation}.
                </Text>
              </View>

              <View className="space-y-1">
                <Text className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">
                  Department / Visit
                </Text>
                <Text className="text-2xl font-bold text-neutral-900 tracking-tight">
                  {department}
                </Text>
              </View>

              <View className="space-y-4 pt-2 border-t border-neutral-100">
                <View className="flex-row items-center gap-3.5">
                  <View className="w-9 h-9 rounded-full bg-rose-50 items-center justify-center shrink-0">
                    <Calendar size={16} color="#ff3b30" />
                  </View>
                  <View>
                    <Text className="text-[9px] font-bold text-neutral-400 uppercase">Date</Text>
                    <Text className="text-sm font-semibold text-neutral-800">{dateLabel}</Text>
                  </View>
                </View>

                <View className="flex-row items-center gap-3.5">
                  <View className="w-9 h-9 rounded-full bg-[#eff6ff] items-center justify-center shrink-0">
                    <Clock size={16} color="#007aff" />
                  </View>
                  <View>
                    <Text className="text-[9px] font-bold text-neutral-400 uppercase">
                      Local Time
                    </Text>
                    <Text className="text-sm font-semibold text-neutral-800">{timeLabel}</Text>
                  </View>
                </View>

                <View className="flex-row items-center gap-3.5">
                  <View className="w-9 h-9 rounded-full bg-emerald-50 items-center justify-center shrink-0">
                    <Stethoscope size={16} color="#34c759" />
                  </View>
                  <View>
                    <Text className="text-[9px] font-bold text-neutral-400 uppercase">
                      Physician
                    </Text>
                    <Text className="text-sm font-semibold text-neutral-800">{doctorName}</Text>
                  </View>
                </View>

                <View className="flex-row items-center gap-3.5">
                  <View className="w-9 h-9 rounded-full bg-blue-50 items-center justify-center shrink-0">
                    <MapPin size={16} color="#007aff" />
                  </View>
                  <View>
                    <Text className="text-[9px] font-bold text-neutral-400 uppercase">
                      Clinic location
                    </Text>
                    <Text className="text-xs font-semibold text-neutral-800 leading-snug">
                      {clinicLocation}
                    </Text>
                  </View>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => setShowDetails(true)}
                className="w-full bg-[#007aff] py-3.5 rounded-2xl items-center justify-center active:scale-95 shadow-sm mt-2"
              >
                <Text className="text-white font-bold text-sm">View appointment</Text>
              </TouchableOpacity>
            </View>
          )}
          <View className="h-28" />
        </ScrollView>

        <ParentBottomNavBar
          activeTab="home"
          onTabChange={(tab) => {
            if (tab === 'home') router.push('/(parent)');
            else if (tab === 'medicines') router.push('/(parent)/medicines');
            else if (tab === 'profile') router.push('/(parent)/profile');
            else if (tab === 'ask') router.push('/(parent)/ask');
          }}
        />

        {showDetails && (
          <View
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 50,
              backgroundColor: 'rgba(0,0,0,0.5)',
              justifyContent: 'flex-end'
            }}
          >
            <View
              style={{ maxHeight: '88%', width: '100%' }}
              className="bg-white rounded-t-[28px] p-5 pt-3 space-y-4 shadow-2xl overflow-hidden"
            >
              <View className="w-10 h-1.5 bg-neutral-200 rounded-full self-center" />
              <View className="flex-row items-center justify-between pb-2 border-b border-neutral-100">
                <View>
                  <Text className="text-[10px] font-bold text-[#007aff] uppercase tracking-wider">
                    Visit Preparation
                  </Text>
                  <Text className="text-lg font-bold text-neutral-900">{department}</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowDetails(false)}
                  className="p-1.5 bg-neutral-100 rounded-full"
                >
                  <X size={16} color="#8e8e93" />
                </TouchableOpacity>
              </View>

              <ScrollView className="space-y-4">
                <View className="bg-blue-50/70 border border-blue-100 rounded-2xl p-4 space-y-1.5">
                  <Text className="text-xs font-bold text-neutral-900">
                    {doctorName} · {dateLabel} at {timeLabel}
                  </Text>
                  <Text className="text-xs text-neutral-600">{clinicLocation}</Text>
                  <Text className="text-[11px] text-[#007aff] font-semibold pt-1">
                    Arrive 15 minutes early. Take morning medicines as usual unless advised
                    otherwise.
                  </Text>
                </View>

                <View className="space-y-2">
                  <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider pl-1">
                    What to Bring Checklist
                  </Text>
                  <View className="bg-neutral-50 border border-neutral-100 rounded-2xl divide-y divide-neutral-200/70 overflow-hidden">
                    {[
                      { id: 'id_card', label: 'Photo ID & Insurance Card' },
                      {
                        id: 'bp_log',
                        label: `Latest BP Reading (${context.currentBP || '120/80 mmHg'})`
                      },
                      { id: 'meds_list', label: 'Current Medicines List (Amlodipine, Metformin)' },
                      { id: 'lab_reports', label: 'Recent Blood Panel & EKG Reports' }
                    ].map((item) => {
                      const done = !!checkedItems[item.id];
                      return (
                        <TouchableOpacity
                          key={item.id}
                          onPress={() =>
                            setCheckedItems((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                          }
                          className="p-3.5 flex-row items-center gap-3 active:bg-neutral-100"
                        >
                          <CheckCircle2
                            size={18}
                            color={done ? '#34c759' : '#cbd5e1'}
                            fill={done ? '#dcfce7' : 'transparent'}
                          />
                          <Text
                            className={`text-xs font-semibold flex-1 ${
                              done ? 'text-neutral-900' : 'text-neutral-500'
                            }`}
                          >
                            {item.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View className="space-y-2.5 pt-1 pb-2">
                  <TouchableOpacity
                    onPress={() => {
                      setShowDetails(false);
                      router.push('/(parent)/ask');
                    }}
                    className="w-full bg-purple-50 border border-purple-200 py-3 rounded-xl flex-row items-center justify-center gap-2 active:opacity-80"
                  >
                    <Sparkles size={15} color="#af52de" />
                    <Text className="text-xs font-bold text-[#9333ea]">
                      Ask KinGuardian AI for Doctor Questions
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => {
                      setShowDetails(false);
                      context.showToast(`Visit checklist ready for ${doctorName}!`);
                    }}
                    className="w-full bg-[#007aff] py-3.5 rounded-xl items-center justify-center active:opacity-90"
                  >
                    <Text className="text-white font-bold text-xs">I&apos;m Ready · Done</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          </View>
        )}
      </View>
      <SimulatorControls
        onTriggerNotification={context.handleTriggerSimulation}
        onRefreshData={context.handleWearableSyncRefresh}
        isSyncing={context.isSyncing}
        currentLoopStep={context.currentLoopStep}
        onAdvanceLoop={context.handleAdvanceLoop}
        onResetLoop={context.handleResetLoop}
      />
    </DeviceFrame>
  );
}
