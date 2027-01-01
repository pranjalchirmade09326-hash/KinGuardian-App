import { useContext, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Platform
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  CheckCircle2,
  ClipboardCheck,
  Pill,
  Calendar,
  LogOut,
  Shield,
  Lock,
  UserCheck
} from 'lucide-react-native';
import { AppContext } from '../../src/store/AppContext';
import { useAuth } from '../../src/hooks/useAuth';
import { DeviceFrame } from '../../src/components/DeviceFrame';

export default function CaregiverDashboardRoute() {
  const context = useContext(AppContext);
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [inviteCode, setInviteCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [accompanyingIds, setAccompanyingIds] = useState<Record<string, boolean>>({});
  const [taskActors, setTaskActors] = useState<Record<string, { actor: string; at: string }>>({});

  if (!context) return null;

  const caregiverName = user?.name || 'Caregiver';
  const caregiverFirst = caregiverName.split(' ')[0];
  const canViewMeds = context.hasConsentFor ? context.hasConsentFor('medications', user?.id) : true;

  // Scope tasks to those assigned to this caregiver (or all tasks in demo/assigned circle)
  const assignedTasks = (context.careTasks || []).filter((t) => {
    const assignee = (t.assignedTo || '').toLowerCase();
    return (
      !assignee ||
      assignee.includes(caregiverFirst.toLowerCase()) ||
      assignee.includes('caregiver') ||
      context.isDemoAccount
    );
  });

  const handleCompleteTask = (taskId: string, currentStatus: string) => {
    if (currentStatus === 'completed') return;
    context.completeCareTask(taskId);
    setTaskActors((prev) => ({
      ...prev,
      [taskId]: {
        actor: caregiverName,
        at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    }));
    context.showToast(`Task completed by ${caregiverFirst}`);
  };

  const handleToggleAccompaniment = (apptId: string, title: string) => {
    const nextVal = !accompanyingIds[apptId];
    setAccompanyingIds((prev) => ({ ...prev, [apptId]: nextVal }));
    context.showToast(
      nextVal
        ? `${caregiverFirst} confirmed accompanying parent for ${title}`
        : `Accompaniment unmarked for ${title}`
    );
  };

  return (
    <DeviceFrame>
      <View className="flex-1 bg-[#f2f2f7]">
        {/* Header */}
        <View className="bg-white border-b border-neutral-100 px-6 py-5 flex-row items-center justify-between">
          <View className="flex-1 pr-3">
            <Text className="text-[10px] font-bold text-[#34c759] uppercase tracking-wider">
              Caregiver Workspace · Scoped Access
            </Text>
            <Text className="text-xl font-bold text-neutral-900 tracking-tight mt-0.5">
              Hello, {caregiverFirst}
            </Text>
            <Text className="text-xs text-neutral-400 font-semibold mt-0.5">
              {user?.city ? `${user.city}, ${user.country || 'India'}` : 'Local Care Circle'} ·
              Caring for {context.primaryParentName}
            </Text>
          </View>

          <TouchableOpacity
            onPress={async () => {
              await signOut();
              router.replace(Platform.OS === 'web' ? '/(auth)/landing' : '/(auth)/sign-in');
            }}
            className="px-3 py-2 bg-red-50 border border-red-100 rounded-xl flex-row items-center gap-1.5"
          >
            <LogOut size={14} color="#ff3b30" />
            <Text className="text-xs font-bold text-[#ff3b30]">Sign Out</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          className="flex-1 px-5 pt-4"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 60, gap: 18 }}
        >
          {/* Scoped Access Notice */}
          <View className="bg-emerald-50 border border-emerald-200/80 rounded-2xl p-3.5 flex-row items-center gap-3">
            <Shield size={18} color="#34c759" />
            <Text className="flex-1 text-[11px] font-semibold text-emerald-950 leading-snug">
              You have scoped local caregiver access: assigned care tasks, medication confirmation,
              and appointment accompaniment.
            </Text>
          </View>

          {/* Join Family via Invite Code if no parent linked */}
          {context.people.length === 0 && (
            <View className="bg-white rounded-2xl p-4 border border-blue-100 space-y-2.5">
              <Text className="text-xs font-bold text-neutral-900">
                Connect to Family Care Circle
              </Text>
              <Text className="text-[11px] text-neutral-500">
                Enter the Family Invite Code shared by your coordinator to view assigned tasks.
              </Text>
              <View className="flex-row gap-2">
                <TextInput
                  value={inviteCode}
                  onChangeText={setInviteCode}
                  placeholder="Enter invite code..."
                  placeholderTextColor="#8e8e93"
                  autoCapitalize="characters"
                  className="flex-1 bg-neutral-50 border border-neutral-200 rounded-xl px-3 py-2 text-xs text-neutral-900"
                />
                <TouchableOpacity
                  disabled={joining}
                  onPress={async () => {
                    setJoining(true);
                    await context.joinFamilyByCode(inviteCode);
                    setJoining(false);
                  }}
                  className="bg-[#007aff] px-4 py-2 rounded-xl items-center justify-center"
                >
                  <Text className="text-white text-xs font-bold">
                    {joining ? 'Joining...' : 'Join'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Section 1: Assigned Local Care Tasks (US-094, US-095) */}
          <View className="space-y-2.5">
            <View className="flex-row items-center gap-2 px-1">
              <ClipboardCheck size={15} color="#007aff" />
              <Text className="text-xs font-bold text-neutral-500 uppercase tracking-wider">
                Assigned Care Tasks ({assignedTasks.length})
              </Text>
            </View>

            {assignedTasks.length === 0 ? (
              <View className="bg-white rounded-2xl p-5 border border-neutral-100 items-center">
                <Text className="text-xs font-semibold text-neutral-500">
                  No local care tasks assigned right now.
                </Text>
              </View>
            ) : (
              assignedTasks.map((task) => {
                const isDone = task.status === 'completed';
                const actorInfo = taskActors[task.id];
                return (
                  <View
                    key={task.id}
                    className="bg-white rounded-2xl p-4 border border-neutral-100 shadow-xs space-y-2.5"
                  >
                    <View className="flex-row justify-between items-start">
                      <View className="flex-1 pr-3">
                        <Text
                          className={`text-sm font-bold ${
                            isDone ? 'text-neutral-400 line-through' : 'text-neutral-900'
                          }`}
                        >
                          {task.title}
                        </Text>
                        <Text className="text-[11px] text-neutral-400 font-semibold mt-0.5">
                          Due: {task.dueAt} · Assigned to {task.assignedTo || caregiverFirst}
                        </Text>
                        {isDone && actorInfo && (
                          <Text className="text-[10px] font-bold text-[#34c759] mt-1">
                            Completed by {actorInfo.actor} at {actorInfo.at}
                          </Text>
                        )}
                      </View>

                      <TouchableOpacity
                        onPress={() => handleCompleteTask(task.id, task.status)}
                        className={`px-3 py-2 rounded-xl flex-row items-center gap-1.5 ${
                          isDone ? 'bg-emerald-50 border border-emerald-200' : 'bg-[#007aff]'
                        }`}
                      >
                        <CheckCircle2 size={14} color={isDone ? '#34c759' : '#ffffff'} />
                        <Text
                          className={`text-[11px] font-bold ${
                            isDone ? 'text-[#34c759]' : 'text-white'
                          }`}
                        >
                          {isDone ? 'Completed' : 'Mark Complete'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </View>

          {/* Section 2: Medication Administration Confirmation (US-048) */}
          <View className="space-y-2.5">
            <View className="flex-row items-center gap-2 px-1">
              <Pill size={15} color="#ff9500" />
              <Text className="text-xs font-bold text-neutral-500 uppercase tracking-wider">
                Medication Administration ({context.primaryParentName})
              </Text>
            </View>

            {!canViewMeds ? (
              <View className="bg-white rounded-2xl p-5 border border-red-100 flex-row items-center gap-3">
                <Lock size={18} color="#ff3b30" />
                <Text className="flex-1 text-xs font-semibold text-neutral-600">
                  Medication access is currently restricted by parent consent settings.
                </Text>
              </View>
            ) : (context.medications || []).length === 0 ? (
              <View className="bg-white rounded-2xl p-5 border border-neutral-100 items-center">
                <Text className="text-xs font-semibold text-neutral-500">
                  No scheduled medications for {context.primaryParentName}.
                </Text>
              </View>
            ) : (
              (context.medications || []).map((med) => {
                const isTaken = med.status === 'taken';
                return (
                  <View
                    key={med.id}
                    className="bg-white rounded-2xl p-4 border border-neutral-100 shadow-xs flex-row items-center justify-between"
                  >
                    <View className="flex-1 pr-3">
                      <Text className="text-sm font-bold text-neutral-900">
                        {med.name} {med.dose ? `(${med.dose})` : ''}
                      </Text>
                      <Text className="text-[11px] text-neutral-400 font-semibold mt-0.5">
                        {med.scheduledTime} · {med.frequency}
                      </Text>
                      {isTaken && (
                        <Text className="text-[10px] font-bold text-[#34c759] mt-0.5">
                          Administration confirmed
                        </Text>
                      )}
                    </View>

                    <TouchableOpacity
                      disabled={isTaken}
                      onPress={() => context.handleConfirmMedication(med.id, med.name, true)}
                      className={`px-3.5 py-2 rounded-xl ${
                        isTaken ? 'bg-emerald-50 border border-emerald-200' : 'bg-[#34c759]'
                      }`}
                    >
                      <Text
                        className={`text-[11px] font-bold ${
                          isTaken ? 'text-[#34c759]' : 'text-white'
                        }`}
                      >
                        {isTaken ? 'Administered' : 'Confirm Administered'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })
            )}
          </View>

          {/* Section 3: Appointment Accompaniment (US-056, US-013) */}
          <View className="space-y-2.5">
            <View className="flex-row items-center gap-2 px-1">
              <Calendar size={15} color="#af52de" />
              <Text className="text-xs font-bold text-neutral-500 uppercase tracking-wider">
                Appointment Accompaniment
              </Text>
            </View>

            {(context.appointments || []).length === 0 ? (
              <View className="bg-white rounded-2xl p-5 border border-neutral-100 items-center">
                <Text className="text-xs font-semibold text-neutral-500">
                  No upcoming appointments scheduled.
                </Text>
              </View>
            ) : (
              (context.appointments || []).map((appt) => {
                const isAccompanying = Boolean(accompanyingIds[appt.id]);
                return (
                  <View
                    key={appt.id}
                    className="bg-white rounded-2xl p-4 border border-neutral-100 shadow-xs space-y-2.5"
                  >
                    <View className="flex-row justify-between items-start">
                      <View className="flex-1 pr-3">
                        <Text className="text-sm font-bold text-neutral-900">
                          {appt.specialty} — {appt.doctorName}
                        </Text>
                        <Text className="text-[11px] text-neutral-500 font-semibold mt-0.5">
                          {appt.date} at {appt.time}
                        </Text>
                        {appt.location ? (
                          <Text className="text-[10px] text-neutral-400 mt-0.5">
                            {appt.location}
                          </Text>
                        ) : null}
                      </View>
                      <TouchableOpacity
                        onPress={() => handleToggleAccompaniment(appt.id, appt.specialty)}
                        className={`px-3 py-2 rounded-xl flex-row items-center gap-1.5 ${
                          isAccompanying
                            ? 'bg-purple-50 border border-purple-200'
                            : 'bg-[#af52de]'
                        }`}
                      >
                        <UserCheck size={14} color={isAccompanying ? '#af52de' : '#ffffff'} />
                        <Text
                          className={`text-[11px] font-bold ${
                            isAccompanying ? 'text-[#af52de]' : 'text-white'
                          }`}
                        >
                          {isAccompanying ? 'Accompanying' : 'Accompany'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        </ScrollView>
      </View>
    </DeviceFrame>
  );
}
