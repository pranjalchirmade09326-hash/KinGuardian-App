import { useContext, useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Image, Switch } from 'react-native';
import { AppContext } from '../../../src/store/AppContext';
import { apiClient } from '../../../src/services/api-client/client';
import { DeviceFrame } from '../../../src/components/DeviceFrame';
import { SimulatorControls } from '../../../src/components/SimulatorControls';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, Phone, MessageSquare, PlusCircle, CheckCircle } from 'lucide-react-native';

export default function CaregiverProfileRoute() {
  const context = useContext(AppContext);
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const [permTasks, setPermTasks] = useState(true);
  const [permMeds, setPermMeds] = useState(true);
  const [permVitals, setPermVitals] = useState(false);
  const [permDocs, setPermDocs] = useState(false);
  const [isAssigning, setIsAssigning] = useState(false);
  const [assignedTasks, setAssignedTasks] = useState<
    Array<{
      id: string;
      title: string;
      due: string;
      status: string;
      parentLabel: string;
      completedBy?: string;
      completedAt?: string;
    }>
  >([]);
  const [openedTask, setOpenedTask] = useState<{
    title: string;
    parentLabel: string;
    due: string;
    status: string;
  } | null>(null);

  const memberId = typeof id === 'string' ? id : 'priya';
  const matchedContact = context?.emergencyContacts.find(
    (c) =>
      c.id === memberId ||
      c.name.toLowerCase().includes(memberId.toLowerCase()) ||
      (memberId === 'priya' && c.name.toLowerCase().includes('priya'))
  );

  const member = context?.familyMembers.find((m) => m.id === memberId) || {
    id: matchedContact?.id || 'priya',
    name: matchedContact?.name || 'Priya',
    relationship: matchedContact?.relationship || 'Family Caregiver',
    avatarUrl:
      'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&q=80&w=256',
    city: 'Bengaluru',
    country: 'India'
  };

  const contactPhone = matchedContact?.phone || '+91 92707 56299';

  useEffect(() => {
    if (!context) return;
    let active = true;
    const famId = context.activeFamilyId;
    const loadFallback = () => {
      const local = context.careTasks
        .filter((t) => (t.assignedTo || '').toLowerCase().includes(member.name.toLowerCase()))
        .map((t) => {
          const p = context.people.find((person) => person.id === t.personId);
          return {
            id: t.id,
            title: t.title,
            due: t.dueAt || 'Today',
            status: t.status || 'pending',
            parentLabel: p ? `${p.name} (${p.city || 'Chennai'})` : context.primaryParentName
          };
        });
      if (active) setAssignedTasks(local);
    };

    if (famId && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(famId)) {
      apiClient.careTasks
        .list(famId, member.name)
        .then((res) => {
          if (!active) return;
          if (Array.isArray(res?.data) && res.data.length > 0) {
            setAssignedTasks(
              res.data.map((row: any) => {
                const p = context.people.find(
                  (person) => person.backendSubjectId === row.subject_id
                );
                return {
                  id: String(row.id),
                  title: String(row.title || 'Care Task'),
                  due: String(row.due_at || 'Today'),
                  status: String(row.status || 'pending'),
                  parentLabel: p ? `${p.name} (${p.city || 'Chennai'})` : context.primaryParentName,
                  completedBy: row.completed_by ? String(row.completed_by) : undefined,
                  completedAt: row.completed_at
                    ? new Date(row.completed_at).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit'
                      })
                    : undefined
                };
              })
            );
          } else {
            loadFallback();
          }
        })
        .catch(() => loadFallback());
    } else {
      loadFallback();
    }
    return () => {
      active = false;
    };
  }, [context, member.name]);

  if (!context) return null;

  const responsibilities = [
    'Doctor visits coordination & transport accompaniment',
    'Medication pickup & refill adherence confirmation',
    'Clinical reports scanning & digital vaults uploads',
    'Routine home safety checks & daily wellbeing logs'
  ];

  return (
    <DeviceFrame>
      <View className="flex-1 relative bg-[#fbfaf7]">
        {/* Header */}
        <View className="px-6 py-5 border-b border-[#e2dfd9] bg-[#fbfaf7] flex-row items-center gap-3">
          <TouchableOpacity
            onPress={() => router.back()}
            className="p-1 hover:bg-slate-100 rounded-full"
          >
            <ArrowLeft size={20} color="#121c2a" />
          </TouchableOpacity>
          <View>
            <Text className="text-lg font-black text-[#121c2a]">Caregiver Profile</Text>
            <Text className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
              Care Circle Network
            </Text>
          </View>
        </View>

        <ScrollView className="flex-1 px-6 pt-6 space-y-6">
          {/* Caregiver Identity Card */}
          <View className="bg-white border border-[#e2dfd9] rounded-[32px] p-6 shadow-sm items-center space-y-4">
            <Image
              source={{ uri: member.avatarUrl }}
              className="w-24 h-24 rounded-full border-4 border-[#dee9fc] shadow-xs"
            />
            <View className="items-center space-y-1">
              <Text className="text-2xl font-black text-slate-900">{member.name}</Text>
              <View className="bg-[#eff4ff] px-3.5 py-0.5 rounded-full">
                <Text className="text-[10px] font-black text-[#2a14b4] uppercase">
                  {member.relationship}
                </Text>
              </View>
              <Text className="text-xs text-slate-400 font-bold mt-0.5">
                📍 {member.city}, {member.country || 'India'}
              </Text>
            </View>
          </View>

          {/* Responsibilities Checklist */}
          <View className="space-y-3">
            <Text className="text-xs font-black uppercase text-slate-400 tracking-wider">
              Core Responsibilities
            </Text>
            <View className="bg-white border border-[#e2dfd9] rounded-3xl p-5 shadow-sm space-y-4.5">
              {responsibilities.map((resp, index) => (
                <View key={index} className="flex-row items-start gap-3">
                  <View className="pt-0.5">
                    <CheckCircle size={14} color="#059669" />
                  </View>
                  <Text className="text-xs text-slate-600 font-bold leading-relaxed flex-1">
                    {resp}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          {/* Limited Caregiver Permissions (FAM-007) */}
          <View className="space-y-3">
            <Text className="text-xs font-black uppercase text-slate-400 tracking-wider">
              Limited Access Permissions ({context.primaryParentName})
            </Text>
            <View className="bg-white border border-[#e2dfd9] rounded-3xl p-5 shadow-sm space-y-3">
              {[
                { label: 'Care Tasks & Checklists', val: permTasks, set: setPermTasks },
                { label: 'Medication Adherence', val: permMeds, set: setPermMeds },
                { label: 'Vitals History (Read-Only)', val: permVitals, set: setPermVitals },
                { label: 'Medical Documents Vault', val: permDocs, set: setPermDocs }
              ].map((item) => (
                <View key={item.label} className="flex-row items-center justify-between">
                  <Text className="text-xs font-bold text-slate-700">{item.label}</Text>
                  <Switch
                    value={item.val}
                    onValueChange={item.set}
                    trackColor={{ false: '#d1d1d6', true: '#34c759' }}
                    thumbColor="#ffffff"
                  />
                </View>
              ))}
            </View>
          </View>

          {/* Assigned Tasks (Permitted Parent Context Only) */}
          <View className="space-y-3">
            <Text className="text-xs font-black text-slate-400 uppercase tracking-widest pl-1">
              Assigned Tasks (Permitted Parent Only)
            </Text>
            <View className="bg-white rounded-3xl p-4 border border-slate-100 shadow-sm space-y-2.5">
              {assignedTasks.length === 0 ? (
                <Text className="text-xs font-semibold text-slate-500">
                  No tasks currently assigned to {member.name}.
                </Text>
              ) : (
                assignedTasks.map((t) => (
                  <TouchableOpacity
                    key={t.id}
                    onPress={async () => {
                      let parentLabel = t.parentLabel;
                      if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(t.id)) {
                        try {
                          const detail = await apiClient.careTasks.getDetail(t.id, member.name);
                          const pp = detail?.data?.permitted_parent;
                          if (pp) {
                            parentLabel = `${pp.name}${pp.city ? ` (${pp.city})` : ''}`;
                          }
                        } catch {
                          // Keep permitted summary if offline
                        }
                      }
                      setOpenedTask({
                        title: t.title,
                        parentLabel,
                        due: t.due,
                        status: t.status
                      });
                    }}
                    className="p-3 rounded-2xl bg-slate-50 border border-slate-100 space-y-2"
                  >
                    <Text className="text-xs font-bold text-slate-900">{t.title}</Text>
                    <Text className="text-[11px] font-semibold text-slate-500">
                      Permitted Parent: {t.parentLabel} · {t.due} · {t.status}
                    </Text>
                    {t.status === 'completed' ? (
                      <Text className="text-[11px] font-bold text-emerald-700">
                        ✓ Completed by {t.completedBy || member.name}
                        {t.completedAt ? ` · ${t.completedAt}` : ''}
                      </Text>
                    ) : (
                      <TouchableOpacity
                        onPress={async () => {
                          const nowLabel = new Date().toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit'
                          });
                          if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(t.id)) {
                            await apiClient.careTasks
                              .complete(t.id, member.id, member.name)
                              .catch(() => {});
                          }
                          setAssignedTasks((prev) =>
                            prev.map((item) =>
                              item.id === t.id
                                ? {
                                    ...item,
                                    status: 'completed',
                                    completedBy: member.name,
                                    completedAt: nowLabel
                                  }
                                : item
                            )
                          );
                          context.showToast(
                            `Task "${t.title}" completed by ${member.name} at ${nowLabel}.`
                          );
                        }}
                        className="bg-emerald-600 py-2 rounded-xl items-center justify-center active:opacity-90"
                      >
                        <Text className="text-[11px] font-bold text-white">Complete Task</Text>
                      </TouchableOpacity>
                    )}
                  </TouchableOpacity>
                ))
              )}
              {openedTask && (
                <View className="p-3 rounded-2xl bg-blue-50 border border-blue-200 space-y-1">
                  <Text className="text-[11px] font-black text-blue-900">
                    Scoped Task View: {openedTask.title}
                  </Text>
                  <Text className="text-[11px] font-semibold text-blue-800">
                    Parent Context: {openedTask.parentLabel} · Due: {openedTask.due} · Status:{' '}
                    {openedTask.status}
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* Action CTAs */}
          <View className="space-y-3 pt-2">
            <View className="flex-row gap-3">
              <TouchableOpacity
                onPress={() => context.showToast(`Dialing ${member.name} (${contactPhone})...`)}
                className="flex-1 bg-[#2a14b4] py-4 rounded-2xl flex-row items-center justify-center gap-2 active:scale-98 shadow-md"
              >
                <Phone size={16} color="#ffffff" />
                <Text className="text-white font-black text-xs uppercase tracking-wider">Call</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  context.setAskAIQuery(
                    `Ask ${member.name} about ${context.primaryParentName}'s medicines`
                  );
                  context.setAskAIOpen(true);
                  router.push('/(coordinator)/ask');
                }}
                className="flex-1 bg-white border border-[#dee9fc] py-4 rounded-2xl flex-row items-center justify-center gap-2 active:scale-98"
              >
                <MessageSquare size={16} color="#2a14b4" />
                <Text className="text-[#2a14b4] font-black text-xs uppercase tracking-wider">
                  Message
                </Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              disabled={isAssigning}
              onPress={async () => {
                setIsAssigning(true);
                const perms: Array<'tasks' | 'medications' | 'vitals' | 'documents'> = [];
                if (permTasks) perms.push('tasks');
                if (permMeds) perms.push('medications');
                if (permVitals) perms.push('vitals');
                if (permDocs) perms.push('documents');
                try {
                  const { apiClient } = await import('../../../src/services/api-client/client');
                  await apiClient.caregivers.assign({
                    subject_id: '22222222-2222-4222-8222-222222222222',
                    caregiver_id: member.id,
                    caregiver_name: member.name,
                    permissions: perms
                  });
                } catch {
                  // Offline fallback preserved
                } finally {
                  setIsAssigning(false);
                }
                context.showToast(
                  `${member.name} assigned to ${context.primaryParentName} (${perms.join(', ') || 'none'}).`
                );
              }}
              className="w-full bg-slate-900 py-4.5 rounded-2xl flex-row items-center justify-center gap-2 active:scale-98"
            >
              <PlusCircle size={16} color="#ffffff" />
              <Text className="text-white font-black text-xs uppercase tracking-wider">
                {isAssigning ? 'Saving Assignment...' : 'Save Caregiver Assignment & Task'}
              </Text>
            </TouchableOpacity>
          </View>

          <View className="h-24" />
        </ScrollView>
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
