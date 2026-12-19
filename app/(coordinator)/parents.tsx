import { useContext, useState } from 'react';
import { View, Text, TouchableOpacity, Image, ScrollView, TextInput, Platform } from 'react-native';
import { AppContext } from '../../src/store/AppContext';
import { BottomNavBar } from '../../src/components/Navigation';
import { DeviceFrame } from '../../src/components/DeviceFrame';
import { SimulatorControls } from '../../src/components/SimulatorControls';
import { useRouter } from 'expo-router';
import {
  ChevronRight,
  Clock,
  Pill,
  Calendar,
  Plus,
  X,
  UserPlus,
  Upload,
  FileText,
  Copy,
  Share2
} from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';
import { openWhatsApp } from '../../src/utils/whatsapp';
import { RAMESH_USER_ID } from '../../src/store/AuthProvider';
import { AuthContext } from '../../src/store/AuthContext';
import { DocumentItem } from '../../src/types';

export default function CoordinatorParentsRoute() {
  const context = useContext(AppContext);
  const auth = useContext(AuthContext);
  const router = useRouter();

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRelationship, setNewRelationship] = useState('Father');
  const [newCity, setNewCity] = useState('Chennai');
  const [newAge, setNewAge] = useState('68');
  const [newPhone, setNewPhone] = useState('');
  const [pendingRecords, setPendingRecords] = useState<
    { name: string; sizeLabel: string; category: string }[]
  >([]);

  if (!context) return null;

  const handlePickHistoricalRecords = () => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.accept = 'image/*,.pdf,.txt,.doc,.docx';
      input.onchange = () => {
        const files = Array.from(input.files || []);
        if (!files.length) return;
        const mapped = files.map((file) => ({
          name: file.name,
          sizeLabel:
            file.size > 1024 * 1024
              ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
              : `${Math.max(1, Math.round(file.size / 1024))} KB`,
          category: file.type.includes('pdf') ? 'Diagnostic Lab' : 'Medical History'
        }));
        setPendingRecords((prev) => [...prev, ...mapped]);
      };
      input.click();
      return;
    }
    setAddModalOpen(false);
    router.push('/(coordinator)/records');
  };

  const handleCreateParent = async () => {
    const cleanName = newName.replace(/\\/g, '').trim();
    if (!cleanName) return;
    await context.addParent({
      name: cleanName,
      relationship: newRelationship,
      city: newCity.trim() || 'Chennai',
      age: parseInt(newAge, 10) || 65,
      phone: newPhone.trim() || undefined
    });

    if (newPhone.trim()) {
      await context.addEmergencyContact(auth?.user?.id || RAMESH_USER_ID, {
        name: cleanName,
        relationship: newRelationship,
        phone: newPhone.trim(),
        is_primary: false,
        priority: context.emergencyContacts.length + 1
      });
    }

    if (pendingRecords.length > 0) {
      const coordinatorName = auth?.user?.name || 'Coordinator';
      for (let i = 0; i < pendingRecords.length; i += 1) {
        const rec = pendingRecords[i];
        const newDoc: DocumentItem = {
          id: `doc-hist-${Date.now()}-${i}`,
          name: rec.name,
          category: rec.category,
          date: 'Historical',
          status: 'parsed',
          summary: `Historical medical record uploaded for ${cleanName} (${rec.sizeLabel}). Ready for coordinator review and Ask AI Q&A.`,
          findings: [`Historical document attached during ${cleanName}'s profile setup.`],
          recommendations: ['Review baseline values with family physician.'],
          uploader: `${coordinatorName} (Parent Onboarding)`,
          fileSize: rec.sizeLabel
        };
        await context.handleUploadDocument(newDoc);
      }
      context.showToast?.(
        `Saved ${cleanName} with ${pendingRecords.length} historical medical record(s).`
      );
    }

    setNewName('');
    setNewPhone('');
    setPendingRecords([]);
    setAddModalOpen(false);
  };

  return (
    <DeviceFrame>
      <View className="flex-1 relative bg-[#f2f2f7]">
        {/* Header */}
        <View className="px-6 py-5 border-b border-neutral-100 bg-white flex-row items-center justify-between">
          <View>
            <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
              Connected Profiles
            </Text>
            <Text className="text-2xl font-bold text-neutral-900 tracking-tight mt-0.5">
              Parents
            </Text>
          </View>

          <TouchableOpacity
            onPress={() => setAddModalOpen(true)}
            activeOpacity={0.8}
            className="flex-row items-center gap-1.5 bg-[#007aff] px-3.5 py-2 rounded-xl shadow-xs"
          >
            <Plus size={14} color="#ffffff" strokeWidth={2.5} />
            <Text className="text-white text-xs font-bold">Add Parent</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          className="flex-1 px-5 pt-4"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 100, gap: 16 }}
        >
          {context.activeFamilyInviteCode && (
            <View className="bg-white rounded-2xl p-4 border border-blue-100 shadow-xs space-y-2.5">
              <View className="flex-row items-center justify-between">
                <View>
                  <Text className="text-[10px] font-bold text-[#007aff] uppercase tracking-wider">
                    Family Invite Code
                  </Text>
                  <Text className="text-base font-black text-neutral-900 tracking-widest mt-0.5">
                    {context.activeFamilyInviteCode}
                  </Text>
                </View>
                <View className="flex-row items-center gap-2">
                  <TouchableOpacity
                    onPress={async () => {
                      await Clipboard.setStringAsync(context.activeFamilyInviteCode || '');
                      context.showToast('Family invite code copied!');
                    }}
                    className="bg-blue-50 px-3 py-2 rounded-xl flex-row items-center gap-1.5"
                  >
                    <Copy size={13} color="#007aff" />
                    <Text className="text-[11px] font-bold text-[#007aff]">Copy</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() =>
                      openWhatsApp({
                        text: `Join my KinGuardian Care Circle! Open My Profile -> My Family in KinGuardian and enter code: ${context.activeFamilyInviteCode}`
                      })
                    }
                    className="bg-[#25D366] px-3 py-2 rounded-xl flex-row items-center gap-1.5"
                  >
                    <Share2 size={13} color="#ffffff" />
                    <Text className="text-[11px] font-bold text-white">Share</Text>
                  </TouchableOpacity>
                </View>
              </View>
              <Text className="text-[11px] text-neutral-500">
                Share this code with your parent so their account &amp; wearable readings sync with
                you automatically.
              </Text>
            </View>
          )}
          {(() => {
            const parentMembers = context.people.filter((p) => {
              const rel = (p.relationship || p.relation || '').toLowerCase();
              return (
                p.id === 'dad' ||
                p.id === 'mom' ||
                [
                  'father',
                  'mother',
                  'dad',
                  'mom',
                  'parent',
                  'papa',
                  'mummy',
                  'grandfather',
                  'grandmother'
                ].some((role) => rel.includes(role))
              );
            });
            return parentMembers.length === 0 ? (
              <View className="bg-white rounded-2xl p-6 border border-neutral-100 items-center space-y-3 mt-2">
                <View className="w-12 h-12 rounded-full bg-blue-50 items-center justify-center">
                  <UserPlus size={22} color="#007aff" />
                </View>
                <Text className="text-base font-bold text-neutral-900 text-center">
                  No Parents Connected Yet
                </Text>
                <Text className="text-xs text-neutral-500 text-center leading-relaxed">
                  Add your father or mother in India to start monitoring vitals, medications, and
                  WhatsApp check-ins.
                </Text>
                <TouchableOpacity
                  onPress={() => setAddModalOpen(true)}
                  activeOpacity={0.85}
                  className="bg-[#007aff] px-5 py-2.5 rounded-xl flex-row items-center gap-1.5 mt-1"
                >
                  <Plus size={14} color="#ffffff" strokeWidth={2.5} />
                  <Text className="text-white text-xs font-bold">Add Your First Parent</Text>
                </TouchableOpacity>
              </View>
            ) : (
              parentMembers.map((p) => {
                const isActive = context.currentPersonId === p.id;
                const isDad =
                  p.id === 'dad' ||
                  p.relation?.toLowerCase() === 'father' ||
                  p.relationship?.toLowerCase() === 'father';

                const personMeds = (context.medications || []).filter(
                  (m) => m.personId === p.id || m.personId === p.backendSubjectId
                );
                const personAppts = (context.appointments || []).filter(
                  (a) => a.personId === p.id || a.personId === p.backendSubjectId
                );
                const hasActivity =
                  context.isDemoAccount ||
                  Boolean(p.lastCheckIn) ||
                  Boolean(p.wellbeingStatus) ||
                  personMeds.length > 0 ||
                  personAppts.length > 0;

                // Vitals check for alert status
                const bpSystolic = parseInt(context.currentBP.split('/')[0] || '120', 10);
                const isDadSpiked = context.isDemoAccount && bpSystolic >= 140;
                const statusText = !hasActivity
                  ? 'Setup pending'
                  : p.wellbeingStatus === 'attention' || (isDad && isDadSpiked)
                    ? 'Needs attention'
                    : 'Doing well';
                const statusColor =
                  statusText === 'Needs attention'
                    ? 'text-[#ff3b30] bg-red-50'
                    : statusText === 'Setup pending'
                      ? 'text-neutral-500 bg-neutral-100'
                      : 'text-[#34c759] bg-emerald-50';

                // Meds check (from live medications store; demo fallback only for demo account)
                const isAtorvastatinTaken =
                  context.records
                    .find((r) => r.id === 'rec-5')
                    ?.status?.toLowerCase()
                    .includes('taken') || false;
                const pendingMedsCount = personMeds.filter((m) => m.status !== 'taken').length;
                const medStatus =
                  personMeds.length > 0
                    ? pendingMedsCount > 0
                      ? `${pendingMedsCount} pending`
                      : 'All taken'
                    : context.isDemoAccount
                      ? isDad
                        ? isAtorvastatinTaken
                          ? 'Taken'
                          : '1 pending'
                        : 'Taken'
                      : 'None added';

                // Appointment check (from live appointments store; demo fallback only for demo account)
                const nextAppt =
                  personAppts.length > 0
                    ? `${personAppts[0].specialty}, ${personAppts[0].date} ${personAppts[0].time}`
                    : context.isDemoAccount
                      ? isDad
                        ? 'Cardiology, Tomorrow 10:30 AM'
                        : 'Endocrinology, Next Monday 4:00 PM'
                      : 'No upcoming appointments';

                // Last check-in (from live check-in state; demo fallback only for demo account)
                const lastCheckInText = p.lastCheckIn
                  ? p.lastCheckIn
                  : context.isDemoAccount
                    ? isDad
                      ? '1 hour ago'
                      : 'Yesterday 6:30 PM'
                    : 'No check-in yet';

                return (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => {
                      context.setCurrentPersonId(p.id);
                      router.push(`/(coordinator)/parent/${p.id}`);
                    }}
                    activeOpacity={0.8}
                    className={`bg-white rounded-2xl p-5 border ${
                      isActive ? 'border-[#007aff]' : 'border-neutral-100'
                    } shadow-sm flex-row items-start gap-4`}
                  >
                    <View className="relative">
                      <Image source={{ uri: p.avatarUrl }} className="w-12 h-12 rounded-full" />
                      {hasActivity && (
                        <View
                          className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-white ${
                            statusText === 'Needs attention' ? 'bg-[#ff3b30]' : 'bg-[#34c759]'
                          }`}
                        />
                      )}
                    </View>

                    <View className="flex-1 space-y-2">
                      <View className="flex-row items-center justify-between flex-wrap gap-1">
                        <View className="space-y-0.5">
                          <Text className="text-base font-bold text-neutral-900 leading-none">
                            {p.name}
                          </Text>
                          <Text className="text-[10px] text-neutral-400 font-semibold mt-0.5">
                            {p.age || 65} • {p.relation || p.relationship || 'Parent'} •{' '}
                            {p.city || 'India'}
                          </Text>
                        </View>

                        <View className={`px-2 py-0.5 rounded-full ${statusColor}`}>
                          <Text className="text-[8px] font-bold uppercase">{statusText}</Text>
                        </View>
                      </View>

                      {/* Vitals detail list stubs */}
                      <View className="space-y-1.5 pt-2 border-t border-neutral-100">
                        <View className="flex-row items-center gap-1.5">
                          <Clock size={11} color="#8e8e93" />
                          <Text className="text-[10px] text-neutral-500 font-semibold">
                            Last check-in: {lastCheckInText}
                          </Text>
                        </View>

                        <View className="flex-row items-center gap-1.5">
                          <Pill size={11} color="#8e8e93" />
                          <Text className="text-[10px] text-neutral-500 font-semibold">
                            Medication status:{' '}
                            <Text
                              className={
                                medStatus === 'Taken' || medStatus === 'All taken'
                                  ? 'text-[#34c759] font-bold'
                                  : medStatus === 'None added'
                                    ? 'text-neutral-400 font-semibold'
                                    : 'text-[#ff9500] font-bold'
                              }
                            >
                              {medStatus}
                            </Text>
                          </Text>
                        </View>

                        <View className="flex-row items-center gap-1.5">
                          <Calendar size={11} color="#8e8e93" />
                          <Text className="text-[10px] text-neutral-500 font-semibold">
                            Next: {nextAppt}
                          </Text>
                        </View>

                        <View className="pt-2 flex-row justify-between items-center">
                          <Text className="text-[10px] font-bold text-[#007aff]">
                            View Parent Profile &rarr;
                          </Text>
                        </View>
                      </View>
                    </View>

                    <View className="self-center pl-1">
                      <ChevronRight size={16} color={isActive ? '#007aff' : '#8e8e93'} />
                    </View>
                  </TouchableOpacity>
                );
              })
            );
          })()}

          <TouchableOpacity
            onPress={() => router.push('/(coordinator)/records')}
            activeOpacity={0.85}
            className="bg-white border border-blue-100 rounded-2xl p-4 flex-row items-center justify-between shadow-xs"
          >
            <View className="flex-row items-center gap-3 flex-1 pr-2">
              <View className="w-10 h-10 rounded-xl bg-blue-50 items-center justify-center">
                <Calendar size={18} color="#007aff" />
              </View>
              <View className="flex-1">
                <Text className="text-xs font-black text-neutral-900">
                  Parent Medical Records &amp; History
                </Text>
                <Text className="text-[10px] text-neutral-500 font-semibold mt-0.5">
                  Upload past lab PDFs, prescriptions, blood group &amp; medical history
                </Text>
              </View>
            </View>
            <View className="flex-row items-center gap-1.5">
              <Text className="text-[10px] font-bold text-[#007aff]">Upload</Text>
              <ChevronRight size={16} color="#007aff" />
            </View>
          </TouchableOpacity>

          <View className="h-24" />
        </ScrollView>

        <BottomNavBar
          activeTab="parents"
          currentScreen="health_dashboard"
          onTabChange={(tab) => {
            if (tab === 'home') router.push('/(coordinator)');
            else if (tab === 'parents') router.push('/(coordinator)/parents');
            else if (tab === 'ask') context.setAskAIOpen(true);
            else if (tab === 'care') router.push('/(coordinator)/care');
            else if (tab === 'profile') router.push('/(coordinator)/profile');
          }}
          onOpenQuickActions={() => context.setQuickActionsOpen(true)}
          onOpenAskAI={() => context.setAskAIOpen(true)}
        />

        {/* Add Parent Modal (confined inside mobile DeviceFrame) */}
        {addModalOpen && (
          <View className="absolute inset-0 z-50 justify-center items-center bg-black/60 px-4">
            <View className="w-full bg-white rounded-3xl p-5 shadow-2xl border border-neutral-100 space-y-4 max-h-[88%]">
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center gap-2">
                  <UserPlus size={18} color="#007aff" />
                  <Text className="text-base font-bold text-neutral-900">Add Parent Profile</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setAddModalOpen(false)}
                  className="w-7 h-7 rounded-full bg-neutral-100 items-center justify-center"
                >
                  <X size={14} color="#64748b" />
                </TouchableOpacity>
              </View>

              <ScrollView showsVerticalScrollIndicator={false} className="space-y-3">
                <View className="space-y-1">
                  <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                    Full Name
                  </Text>
                  <TextInput
                    value={newName}
                    onChangeText={setNewName}
                    placeholder="e.g. Rajesh Kumar"
                    placeholderTextColor="#8e8e93"
                    className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-2.5 text-xs text-neutral-800 focus:border-[#007aff]"
                  />
                </View>

                <View className="space-y-1">
                  <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                    Relationship
                  </Text>
                  <View className="flex-row gap-2">
                    {['Father', 'Mother', 'Grandparent'].map((rel) => (
                      <TouchableOpacity
                        key={rel}
                        onPress={() => setNewRelationship(rel)}
                        className={`flex-1 py-2 rounded-xl items-center border ${
                          newRelationship === rel
                            ? 'bg-[#eff6ff] border-[#007aff]'
                            : 'bg-neutral-50 border-neutral-200'
                        }`}
                      >
                        <Text
                          className={`text-xs font-semibold ${
                            newRelationship === rel ? 'text-[#007aff]' : 'text-neutral-600'
                          }`}
                        >
                          {rel}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                <View className="flex-row gap-3">
                  <View className="flex-1 space-y-1">
                    <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                      Age
                    </Text>
                    <TextInput
                      value={newAge}
                      onChangeText={setNewAge}
                      placeholder="68"
                      keyboardType="numeric"
                      placeholderTextColor="#8e8e93"
                      className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-2.5 text-xs text-neutral-800 focus:border-[#007aff]"
                    />
                  </View>

                  <View className="flex-1 space-y-1">
                    <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                      City (India)
                    </Text>
                    <TextInput
                      value={newCity}
                      onChangeText={setNewCity}
                      placeholder="Chennai"
                      placeholderTextColor="#8e8e93"
                      className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-2.5 text-xs text-neutral-800 focus:border-[#007aff]"
                    />
                  </View>
                </View>

                <View className="space-y-1">
                  <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                    Parent / Local Emergency Phone (Optional)
                  </Text>
                  <TextInput
                    value={newPhone}
                    onChangeText={setNewPhone}
                    placeholder="+91 92707 56299"
                    placeholderTextColor="#8e8e93"
                    keyboardType="phone-pad"
                    className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-2.5 text-xs text-neutral-800 focus:border-[#007aff]"
                  />
                  <Text className="text-[10px] text-neutral-400 leading-snug">
                    Used for one-tap SOS alerts, WhatsApp check-ins, and local emergency calls.
                  </Text>
                </View>

                <View className="space-y-1.5 pt-1">
                  <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                    Historical Medical Records (Optional)
                  </Text>
                  <TouchableOpacity
                    onPress={handlePickHistoricalRecords}
                    activeOpacity={0.85}
                    className="bg-[#f8fafc] border border-dashed border-blue-200 rounded-xl px-4 py-3 flex-row items-center justify-center gap-2"
                  >
                    <Upload size={14} color="#007aff" />
                    <Text className="text-xs font-semibold text-[#007aff]">
                      Upload Past Lab PDFs / Prescriptions
                    </Text>
                  </TouchableOpacity>
                  {pendingRecords.length > 0 && (
                    <View className="space-y-1.5 pt-1">
                      {pendingRecords.map((rec, idx) => (
                        <View
                          key={`${rec.name}-${idx}`}
                          className="flex-row items-center justify-between bg-blue-50/70 border border-blue-100 rounded-lg px-3 py-1.5"
                        >
                          <View className="flex-row items-center gap-2 flex-1 pr-2">
                            <FileText size={12} color="#007aff" />
                            <Text
                              className="text-[11px] font-semibold text-neutral-800 flex-1"
                              numberOfLines={1}
                            >
                              {rec.name} ({rec.sizeLabel})
                            </Text>
                          </View>
                          <TouchableOpacity
                            onPress={() =>
                              setPendingRecords((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <X size={13} color="#64748b" />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}
                </View>

                <TouchableOpacity
                  onPress={handleCreateParent}
                  className="w-full bg-[#007aff] py-3 rounded-xl items-center justify-center mt-2 active:scale-95 shadow-sm"
                >
                  <Text className="text-white font-bold text-xs">Save Parent Profile</Text>
                </TouchableOpacity>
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
