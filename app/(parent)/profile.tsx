import { useContext, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Switch,
  TextInput,
  ActivityIndicator,
  Platform,
  Linking
} from 'react-native';
import { AppContext } from '../../src/store/AppContext';
import { openWhatsApp } from '../../src/utils/whatsapp';
import { ParentBottomNavBar } from '../../src/components/Navigation';
import { DeviceFrame } from '../../src/components/DeviceFrame';
import { SimulatorControls } from '../../src/components/SimulatorControls';
import { FeedbackTrackerCard } from '../../src/components/FeedbackTrackerCard';
import { useRouter } from 'expo-router';
import {
  User,
  PhoneCall,
  Globe,
  KeyRound,
  Users,
  Stethoscope,
  Shield,
  X,
  MessageCircle,
  AlertTriangle,
  ChevronRight,
  LogOut
} from 'lucide-react-native';
import { useAuth } from '../../src/hooks/useAuth';
import { getLanguage, setLanguage } from '../../src/i18n';
import { apiClient } from '../../src/services/api-client/client';
import {
  CONSENT_CATEGORIES,
  ConsentCategory,
  createDefaultConsentScopes
} from '../../src/types/consent';
import { ANJALI_USER_ID } from '../../src/store/AuthProvider';

export default function ParentProfileRoute() {
  const context = useContext(AppContext);
  const { user, updateProfile, signOut } = useAuth();
  const router = useRouter();
  const [showPrivacyModal, setShowPrivacyModal] = useState<boolean>(false);
  const [showInfoModal, setShowInfoModal] = useState<boolean>(false);
  const [showLanguageModal, setShowLanguageModal] = useState<boolean>(false);
  const [showDoctorModal, setShowDoctorModal] = useState<boolean>(false);
  const [showFamilyModal, setShowFamilyModal] = useState<boolean>(false);
  const [showHelpModal, setShowHelpModal] = useState<boolean>(false);
  const [inviteCodeInput, setInviteCodeInput] = useState<string>('');
  const [joiningFamily, setJoiningFamily] = useState<boolean>(false);
  const [selectedLang, setSelectedLang] = useState<string>(getLanguage());
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [selectedGranteeId, setSelectedGranteeId] = useState<string>(ANJALI_USER_ID);
  const [consentExpirySecs, setConsentExpirySecs] = useState<number | null>(null);

  // Parent profile form fields
  const [parentName, setParentName] = useState(
    user?.name || context?.primaryParentName || 'Parent'
  );
  const [parentPhone, setParentPhone] = useState(
    user?.phone || (context?.isDemoAccount ? '919270756299' : '')
  );
  const [parentCity, setParentCity] = useState(user?.city || '');
  const [parentCountry, setParentCountry] = useState(user?.country || 'India');
  const [parentBloodGroup, setParentBloodGroup] = useState(
    user?.blood_group || (context?.isDemoAccount ? 'B+' : '')
  );
  const [parentNotes, setParentNotes] = useState(
    user?.emergency_notes ||
      (context?.isDemoAccount
        ? 'Hypertension history; on Amlodipine 5mg and Atorvastatin 20mg.'
        : '')
  );

  if (!context) return null;

  const handleOpenInfo = () => {
    setParentName(user?.name || context.primaryParentName || 'Parent');
    setParentPhone(user?.phone || (context.isDemoAccount ? '919270756299' : ''));
    setParentCity(user?.city || '');
    setParentCountry(user?.country || 'India');
    setParentBloodGroup(user?.blood_group || (context.isDemoAccount ? 'B+' : ''));
    setParentNotes(
      user?.emergency_notes ||
        (context.isDemoAccount
          ? 'Hypertension history; on Amlodipine 5mg and Atorvastatin 20mg.'
          : '')
    );
    setShowInfoModal(true);
  };

  const handleSaveParentProfile = async () => {
    if (!parentName.trim()) {
      context.showToast('Name is required');
      return;
    }
    setIsSaving(true);
    try {
      const res = await updateProfile({
        name: parentName.trim(),
        phone: parentPhone.trim(),
        city: parentCity.trim(),
        country: parentCountry.trim(),
        blood_group: parentBloodGroup.trim(),
        emergency_notes: parentNotes.trim()
      });
      if (res.success) {
        context.showToast('Parent profile saved & synced with database!');
        setShowInfoModal(false);
      } else {
        context.showToast(res.error || 'Profile updated in offline cache');
        setShowInfoModal(false);
      }
    } catch (e: any) {
      context.showToast(`Saved locally: ${e?.message || 'offline'}`);
      setShowInfoModal(false);
    } finally {
      setIsSaving(false);
    }
  };

  const profileOptions = [
    {
      title: 'My information',
      description: `${user?.name || context.primaryParentName} · Age 68 · ${user?.city || 'Chennai'}, ${user?.country || 'India'}`,
      icon: User,
      color: '#ff9500',
      bgColor: '#fff9e6'
    },
    {
      title: 'My doctors',
      description: context.appointments[0]
        ? `${context.appointments[0].doctorName} · ${context.appointments[0].specialty} · ${context.appointments[0].location}`
        : context.isDemoAccount
          ? 'Dr. Sharma · Cardiology · Apollo Hospital'
          : 'No doctors added yet',
      icon: Stethoscope,
      color: '#34c759',
      bgColor: '#eefdf4'
    },
    {
      title: 'My family',
      description:
        context.userFamilies[0]?.name || `${context.coordinatorName} · Family Care Circle`,
      icon: Users,
      color: '#007aff',
      bgColor: '#eff6ff'
    },
    {
      title: 'Privacy settings',
      description: context.consentApproved
        ? 'Active consent sharing enabled'
        : 'Access paused (Telemetry blocked)',
      icon: KeyRound,
      color: '#af52de',
      bgColor: '#fbf5ff'
    },
    {
      title: 'Language',
      description:
        selectedLang === 'ta'
          ? 'Tamil (தமிழ்) · Active'
          : selectedLang === 'hi'
            ? 'Hindi (हिन्दी) · Active'
            : 'English (US) · Tap to switch to Tamil',
      icon: Globe,
      color: '#007aff',
      bgColor: '#eff6ff'
    },
    {
      title: 'Help & support',
      description: `Call ${context.coordinatorName} or reach your Care Circle`,
      icon: PhoneCall,
      color: '#ff3b30',
      bgColor: '#fff5f5'
    }
  ];

  return (
    <DeviceFrame>
      <View className="flex-1 relative bg-[#f2f2f7]">
        {/* Header */}
        <View className="bg-white pt-6 pb-5 px-6 border-b border-neutral-100 space-y-1">
          <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
            Settings Console
          </Text>
          <Text className="text-2xl font-bold text-neutral-900 tracking-tight">My Profile</Text>
        </View>

        <ScrollView className="flex-1 p-5 space-y-5">
          {/* Options List Inset Grouped */}
          <View className="bg-white border border-neutral-100 rounded-2xl shadow-sm divide-y divide-neutral-200/80 overflow-hidden">
            {profileOptions.map((opt, idx) => {
              const IconComponent = opt.icon;
              return (
                <TouchableOpacity
                  key={idx}
                  onPress={() => {
                    if (opt.title.includes('Privacy')) {
                      setShowPrivacyModal(true);
                    } else if (opt.title === 'My information') {
                      handleOpenInfo();
                    } else if (opt.title === 'Language') {
                      setShowLanguageModal(true);
                    } else if (opt.title === 'My doctors') {
                      setShowDoctorModal(true);
                    } else if (opt.title === 'My family') {
                      setShowFamilyModal(true);
                    } else if (opt.title === 'Help & support') {
                      setShowHelpModal(true);
                    } else {
                      context.showToast(`Opening ${opt.title}...`);
                    }
                  }}
                  className="p-4 flex-row items-center justify-between active:bg-neutral-55"
                >
                  <View className="flex-row items-center gap-4">
                    <View
                      className="w-10 h-10 rounded-xl items-center justify-center shrink-0"
                      style={{ backgroundColor: opt.bgColor }}
                    >
                      <IconComponent size={18} color={opt.color} />
                    </View>
                    <View>
                      <Text className="text-sm font-bold text-neutral-800 leading-tight">
                        {opt.title}
                      </Text>
                      <Text className="text-xs text-neutral-400 font-semibold mt-1 leading-snug">
                        {opt.description}
                      </Text>
                    </View>
                  </View>
                  <ChevronRight size={14} color="#8e8e93" />
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Sign Out CTA */}
          <TouchableOpacity
            onPress={async () => {
              await signOut();
              context.showToast('Signed out of KinGuardian');
              router.replace(Platform.OS === 'web' ? '/(auth)/landing' : '/(auth)/sign-in');
            }}
            className="w-full bg-red-50 border border-red-200 py-3.5 rounded-2xl flex-row items-center justify-center gap-2 active:opacity-95 shadow-xs"
          >
            <LogOut size={16} color="#ff3b30" />
            <Text className="text-xs font-bold text-[#ff3b30]">Sign Out of Account</Text>
          </TouchableOpacity>

          <View className="h-28" />
        </ScrollView>

        <ParentBottomNavBar
          activeTab="profile"
          onTabChange={(tab) => {
            if (tab === 'home') router.push('/(parent)');
            else if (tab === 'medicines') router.push('/(parent)/medicines');
            else if (tab === 'ask') router.push('/(parent)/ask');
          }}
        />

        {/* Explicit Privacy & Consent Modal */}
        {showPrivacyModal && (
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
              style={{ maxHeight: '85%', width: '100%' }}
              className="bg-white rounded-t-[28px] p-4 sm:p-5 pt-3 space-y-3 shadow-xl overflow-hidden"
            >
              {/* iOS Grabber Handle */}
              <View className="w-10 h-1.5 bg-neutral-200 rounded-full self-center mb-1.5" />

              {/* Header */}
              <View className="flex-row justify-between items-center pb-2 border-b border-neutral-100">
                <View className="flex-row items-center gap-2">
                  <Shield size={18} color="#af52de" />
                  <Text className="text-lg font-bold text-neutral-900 tracking-tight">
                    Privacy &amp; Access
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowPrivacyModal(false)}
                  className="p-1.5 bg-neutral-100 rounded-full"
                >
                  <X size={16} color="#8e8e93" />
                </TouchableOpacity>
              </View>

              <ScrollView className="space-y-4">
                {/* Permissions Explanation */}
                <View className="bg-neutral-50 border border-neutral-200/50 p-4 rounded-2xl space-y-2">
                  <Text className="text-xs font-bold text-neutral-800 uppercase tracking-wide">
                    Simple permissions explanation
                  </Text>
                  <Text className="text-xs text-neutral-500 font-semibold leading-relaxed">
                    Sharing lets {context.coordinatorName} look out for your health remotely, and
                    lets your trusted caregivers check off your daily medication logs. We encrypt
                    all documents and telemetry. You are always in control of who sees what.
                  </Text>
                </View>

                {/* Explicit Toggle */}
                {/* Master Sharing Toggle */}
                <View className="border border-neutral-100 bg-neutral-50 rounded-2xl p-4.5 flex-row justify-between items-center">
                  <View className="flex-1 pr-4 space-y-1">
                    <Text className="text-sm font-bold text-neutral-800">Consent Status</Text>
                    <Text className="text-xs text-neutral-400 font-semibold leading-snug">
                      I consent to sharing my health &amp; care data with selected family members
                    </Text>
                  </View>
                  <Switch
                    value={context.consentApproved}
                    onValueChange={async (val) => {
                      context.setConsentApproved(val);
                      if (!val) {
                        for (const g of context.memberConsents) {
                          if (g.status === 'active') {
                            await context.revokeMemberConsent(
                              g.granteeId,
                              g.granteeName,
                              'Paused all sharing'
                            );
                          }
                        }
                      }
                      context.showToast(
                        val
                          ? 'Sharing enabled. Configure per-member scopes below.'
                          : 'All sharing paused & cached projections invalidated.'
                      );
                    }}
                    trackColor={{ false: '#d1d1d6', true: '#34c759' }}
                    thumbColor="#ffffff"
                  />
                </View>

                {/* Per-Member Granular Scope Matrix (FR-CON-001..006) */}
                {(() => {
                  const granteeMembers = [
                    {
                      id: ANJALI_USER_ID,
                      name: `${context.coordinatorName}`,
                      role: 'Primary Coordinator'
                    },
                    ...(context.isDemoAccount
                      ? [
                          {
                            id: '33333333-3333-4333-8333-333333333333',
                            name: 'Rahul Sharma',
                            role: 'Sibling Coordinator'
                          }
                        ]
                      : []),
                    ...(context.emergencyContacts || []).map((c) => ({
                      id: c.id,
                      name: c.name,
                      role: c.relationship || 'Caregiver'
                    }))
                  ];
                  const activeGrantee =
                    granteeMembers.find((m) => m.id === selectedGranteeId) || granteeMembers[0];
                  const existingGrant = context.memberConsents.find(
                    (g) => g.granteeId === activeGrantee.id
                  );
                  const currentScopes =
                    existingGrant?.scopes || createDefaultConsentScopes(context.consentApproved);
                  const grantStatus = existingGrant?.status || (context.consentApproved ? 'active' : 'revoked');

                  const categoryLabels: Record<
                    ConsentCategory,
                    { title: string; desc: string }
                  > = {
                    vitals: {
                      title: 'Vitals & Check-ins',
                      desc: 'Blood pressure, glucose & daily wellbeing check-ins'
                    },
                    medications: {
                      title: 'Medications',
                      desc: 'Medication schedule & dose confirmation logs'
                    },
                    labs: {
                      title: 'Labs & Diagnostics',
                      desc: 'Lab panels, HbA1c & diagnostic observations'
                    },
                    documents: {
                      title: 'Clinical Documents',
                      desc: 'Uploaded prescriptions & medical reports'
                    },
                    wearables: {
                      title: 'Wearables Telemetry',
                      desc: 'Independent scope for Apple Health, Garmin, Fitbit & Oura'
                    }
                  };

                  return (
                    <View className="border border-neutral-100 bg-white rounded-2xl p-4 space-y-3.5">
                      <View className="flex-row items-center justify-between">
                        <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">
                          Per-Member Permissions
                        </Text>
                        <View
                          className={`px-2.5 py-0.5 rounded-full ${
                            grantStatus === 'active'
                              ? 'bg-emerald-50'
                              : grantStatus === 'expired'
                                ? 'bg-amber-50'
                                : 'bg-red-50'
                          }`}
                        >
                          <Text
                            className={`text-[9px] font-bold uppercase ${
                              grantStatus === 'active'
                                ? 'text-[#34c759]'
                                : grantStatus === 'expired'
                                  ? 'text-[#ff9500]'
                                  : 'text-[#ff3b30]'
                            }`}
                          >
                            {grantStatus}
                            {existingGrant ? ` · v${existingGrant.version}` : ''}
                          </Text>
                        </View>
                      </View>

                      {/* Member Selector Pills */}
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 8 }}
                      >
                        {granteeMembers.map((m) => {
                          const isSelected = m.id === activeGrantee.id;
                          return (
                            <TouchableOpacity
                              key={m.id}
                              onPress={() => setSelectedGranteeId(m.id)}
                              className={`px-3 py-2 rounded-xl border ${
                                isSelected
                                  ? 'bg-[#007aff] border-[#007aff]'
                                  : 'bg-neutral-50 border-neutral-200'
                              }`}
                            >
                              <Text
                                className={`text-xs font-bold ${
                                  isSelected ? 'text-white' : 'text-neutral-800'
                                }`}
                              >
                                {m.name}
                              </Text>
                              <Text
                                className={`text-[9px] font-semibold ${
                                  isSelected ? 'text-blue-100' : 'text-neutral-400'
                                }`}
                              >
                                {m.role}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>

                      {existingGrant?.expiresAt && grantStatus === 'active' && (
                        <Text className="text-[10px] font-semibold text-amber-700 bg-amber-50 px-3 py-1.5 rounded-lg">
                          Expires: {new Date(existingGrant.expiresAt).toLocaleString()}
                        </Text>
                      )}

                      {/* 5 Granular Category Switches */}
                      {CONSENT_CATEGORIES.map((category, idx) => {
                        const meta = categoryLabels[category];
                        const enabled = grantStatus === 'active' && Boolean(currentScopes[category]);
                        return (
                          <View
                            key={category}
                            className={`flex-row justify-between items-center ${
                              idx > 0 ? 'border-t border-neutral-100 pt-2.5' : ''
                            }`}
                          >
                            <View className="flex-1 pr-3">
                              <Text className="text-xs font-bold text-neutral-800">
                                {meta.title}
                              </Text>
                              <Text className="text-[10px] text-neutral-400">{meta.desc}</Text>
                            </View>
                            <Switch
                              value={enabled}
                              onValueChange={async (nextVal) => {
                                const nextScopes = {
                                  ...currentScopes,
                                  [category]: nextVal
                                };
                                await context.grantOrUpdateMemberConsent({
                                  granteeId: activeGrantee.id,
                                  granteeName: activeGrantee.name,
                                  granteeRole: activeGrantee.role,
                                  scopes: nextScopes,
                                  expiresInSeconds: consentExpirySecs
                                });
                                context.showToast(
                                  `${activeGrantee.name}: ${meta.title} ${nextVal ? 'granted' : 'revoked'}.`
                                );
                              }}
                              trackColor={{ false: '#d1d1d6', true: '#34c759' }}
                              thumbColor="#ffffff"
                            />
                          </View>
                        );
                      })}

                      {/* Consent Expiry Window Selector (FR-CON-002) */}
                      <View className="border-t border-neutral-100 pt-3 space-y-2">
                        <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest">
                          Expiry Window for {activeGrantee.name}
                        </Text>
                        <View className="flex-row gap-1.5">
                          {[
                            { label: 'No Expiry', secs: null },
                            { label: '24 Hours', secs: 86400 },
                            { label: '7 Days', secs: 604800 },
                            { label: '30 Days', secs: 2592000 }
                          ].map((opt) => {
                            const active = consentExpirySecs === opt.secs;
                            return (
                              <TouchableOpacity
                                key={opt.label}
                                onPress={async () => {
                                  setConsentExpirySecs(opt.secs);
                                  await context.grantOrUpdateMemberConsent({
                                    granteeId: activeGrantee.id,
                                    granteeName: activeGrantee.name,
                                    granteeRole: activeGrantee.role,
                                    scopes: currentScopes,
                                    expiresInSeconds: opt.secs
                                  });
                                  context.showToast(
                                    `Expiry for ${activeGrantee.name}: ${opt.label}`
                                  );
                                }}
                                className={`flex-1 py-2 rounded-xl items-center border ${
                                  active
                                    ? 'bg-[#007aff] border-[#007aff]'
                                    : 'bg-neutral-50 border-neutral-200'
                                }`}
                              >
                                <Text
                                  className={`text-[10px] font-bold ${
                                    active ? 'text-white' : 'text-neutral-700'
                                  }`}
                                >
                                  {opt.label}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>

                      {/* Immediate Revoke Button (FR-CON-003 + Cache Invalidation) */}
                      <TouchableOpacity
                        onPress={async () => {
                          await context.revokeMemberConsent(
                            activeGrantee.id,
                            activeGrantee.name,
                            'Revoked by parent in Privacy Controls'
                          );
                          context.showToast(
                            `Revoked all access for ${activeGrantee.name}. Cache invalidated.`
                          );
                        }}
                        className="w-full bg-red-50 border border-red-200 py-2.5 rounded-xl items-center justify-center active:opacity-80"
                      >
                        <Text className="text-xs font-bold text-[#ff3b30]">
                          Revoke All Access for {activeGrantee.name}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  );
                })()}

                {/* Immutable Consent Audit Log (FR-CON-004) */}
                <View className="space-y-2.5 pt-2">
                  <Text className="text-xs font-bold text-neutral-400 uppercase tracking-widest">
                    Immutable Consent Audit Log ({context.consentAuditLog.length})
                  </Text>
                  {context.consentAuditLog.length === 0 ? (
                    <View className="bg-neutral-50 border border-neutral-100 rounded-xl p-3.5">
                      <Text className="text-[11px] text-neutral-500 font-medium">
                        No consent changes recorded yet. Every grant, update, revocation, or expiry
                        is permanently logged here.
                      </Text>
                    </View>
                  ) : (
                    context.consentAuditLog.slice(0, 8).map((entry) => (
                      <View
                        key={entry.id}
                        className="bg-white border border-neutral-100 rounded-xl p-3 space-y-1"
                      >
                        <View className="flex-row justify-between items-center">
                          <Text className="text-xs font-bold text-neutral-800">
                            {entry.granteeName} ·{' '}
                            <Text className="uppercase text-[#007aff]">
                              {entry.action} (v{entry.version})
                            </Text>
                          </Text>
                          <Text className="text-[9px] text-neutral-400 font-semibold">
                            {new Date(entry.timestamp).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </Text>
                        </View>
                        <Text className="text-[10px] text-neutral-500">
                          Actor: {entry.actorName}
                          {entry.reason ? ` · ${entry.reason}` : ''}
                        </Text>
                      </View>
                    ))
                  )}
                </View>

                <TouchableOpacity
                  onPress={() => setShowPrivacyModal(false)}
                  className="w-full bg-[#007aff] py-3.5 rounded-xl items-center justify-center mt-3 active:opacity-90"
                >
                  <Text className="text-white text-xs font-bold">Close Permissions</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        )}

        {/* Parent Information Edit & View Modal */}
        {showInfoModal && (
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
              style={{ maxHeight: '85%', width: '100%' }}
              className="bg-white rounded-t-[28px] p-4 sm:p-5 pt-3 space-y-3 shadow-xl overflow-hidden"
            >
              <View className="w-10 h-1.5 bg-neutral-200 rounded-full self-center mb-1.5" />

              <View className="flex-row justify-between items-center pb-2 border-b border-neutral-100">
                <View className="flex-row items-center gap-2">
                  <User size={18} color="#ff9500" />
                  <Text className="text-lg font-bold text-neutral-900 tracking-tight">
                    My Information
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowInfoModal(false)}
                  className="p-1.5 bg-neutral-100 rounded-full"
                >
                  <X size={16} color="#8e8e93" />
                </TouchableOpacity>
              </View>

              <ScrollView className="space-y-3 pb-4">
                <View className="space-y-1">
                  <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                    Full Name
                  </Text>
                  <TextInput
                    value={parentName}
                    onChangeText={setParentName}
                    placeholder="Full name"
                    placeholderTextColor="#8e8e93"
                    className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-2.5 text-xs text-neutral-800 focus:border-[#007aff]"
                  />
                </View>

                <View className="space-y-1">
                  <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                    Phone Number
                  </Text>
                  <TextInput
                    value={parentPhone}
                    onChangeText={setParentPhone}
                    placeholder="Phone number"
                    placeholderTextColor="#8e8e93"
                    keyboardType="phone-pad"
                    className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-2.5 text-xs text-neutral-800 focus:border-[#007aff]"
                  />
                </View>

                <View className="flex-row gap-3">
                  <View className="flex-1 space-y-1">
                    <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                      City
                    </Text>
                    <TextInput
                      value={parentCity}
                      onChangeText={setParentCity}
                      placeholder="City"
                      placeholderTextColor="#8e8e93"
                      className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-2.5 text-xs text-neutral-800 focus:border-[#007aff]"
                    />
                  </View>
                  <View className="flex-1 space-y-1">
                    <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                      Country
                    </Text>
                    <TextInput
                      value={parentCountry}
                      onChangeText={setParentCountry}
                      placeholder="Country"
                      placeholderTextColor="#8e8e93"
                      className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-2.5 text-xs text-neutral-800 focus:border-[#007aff]"
                    />
                  </View>
                  <View className="w-20 space-y-1">
                    <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                      Blood
                    </Text>
                    <TextInput
                      value={parentBloodGroup}
                      onChangeText={setParentBloodGroup}
                      placeholder="B+"
                      placeholderTextColor="#8e8e93"
                      className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-2.5 text-xs text-neutral-800 focus:border-[#007aff]"
                    />
                  </View>
                </View>

                <View className="space-y-1">
                  <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                    Medical &amp; Emergency Notes
                  </Text>
                  <TextInput
                    value={parentNotes}
                    onChangeText={setParentNotes}
                    placeholder="Medical history, allergies, notes..."
                    placeholderTextColor="#8e8e93"
                    multiline
                    numberOfLines={3}
                    className="bg-neutral-50 border border-neutral-200 rounded-xl px-4 py-2.5 text-xs text-neutral-800 focus:border-[#007aff] h-20"
                  />
                </View>

                <TouchableOpacity
                  onPress={handleSaveParentProfile}
                  disabled={isSaving}
                  className="w-full bg-[#007aff] py-3.5 rounded-xl items-center justify-center mt-3 active:opacity-90 shadow-sm flex-row gap-2"
                >
                  {isSaving && <ActivityIndicator size="small" color="#ffffff" />}
                  <Text className="text-white text-xs font-bold">
                    {isSaving ? 'Syncing with Database...' : 'Save & Sync with Database'}
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        )}

        {/* Language Switcher Modal (UX-003) */}
        {showLanguageModal && (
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
              style={{ maxHeight: '85%', width: '100%' }}
              className="bg-white rounded-t-[28px] p-4 sm:p-5 space-y-3 shadow-xl overflow-hidden"
            >
              <View className="flex-row items-center justify-between">
                <Text className="text-lg font-bold text-neutral-900">Select Language</Text>
                <TouchableOpacity onPress={() => setShowLanguageModal(false)} className="p-1">
                  <X size={20} color="#8e8e93" />
                </TouchableOpacity>
              </View>
              <ScrollView
                className="space-y-2.5"
                contentContainerStyle={{ gap: 8, paddingBottom: 16 }}
              >
                {[
                  { code: 'en', label: 'English (US)', native: 'English' },
                  { code: 'hi', label: 'Hindi', native: 'हिन्दी' },
                  { code: 'ta', label: 'Tamil', native: 'தமிழ்' },
                  { code: 'mr', label: 'Marathi', native: 'मराठी' },
                  { code: 'te', label: 'Telugu', native: 'తెలుగు' },
                  { code: 'bn', label: 'Bengali', native: 'বাংলা' },
                  { code: 'gu', label: 'Gujarati', native: 'ગુજરાતી' },
                  { code: 'kn', label: 'Kannada', native: 'ಕನ್ನಡ' },
                  { code: 'ml', label: 'Malayalam', native: 'മലയാളം' },
                  { code: 'pa', label: 'Punjabi', native: 'ਪੰਜਾਬੀ' }
                ].map((lang) => {
                  const active = selectedLang === lang.code;
                  return (
                    <TouchableOpacity
                      key={lang.code}
                      onPress={async () => {
                        setLanguage(lang.code);
                        setSelectedLang(lang.code);
                        const targetUid =
                          context.people.find((p) => p.id === context.currentPersonId)
                            ?.backendSubjectId || user?.id;
                        if (targetUid && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(targetUid)) {
                          await apiClient.users
                            .updateLanguage(targetUid, lang.code)
                            .catch(() => {});
                        }
                        setShowLanguageModal(false);
                        context.showToast(`Language switched to ${lang.label} (${lang.native}).`);
                      }}
                      className={`p-4 rounded-2xl border flex-row items-center justify-between ${
                        active ? 'bg-blue-50 border-[#007aff]' : 'bg-neutral-50 border-neutral-200'
                      }`}
                    >
                      <View>
                        <Text className="text-sm font-bold text-neutral-900">{lang.label}</Text>
                        <Text className="text-xs font-semibold text-neutral-500">
                          {lang.native}
                        </Text>
                      </View>
                      {active && <Text className="text-xs font-bold text-[#007aff]">✓ Active</Text>}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        )}

        {/* My Doctors Modal */}
        {showDoctorModal && (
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
              style={{ maxHeight: '85%', width: '100%' }}
              className="bg-white rounded-t-[28px] p-5 space-y-4 shadow-xl overflow-hidden"
            >
              <View className="flex-row items-center justify-between border-b border-neutral-100 pb-3">
                <View className="flex-row items-center gap-2">
                  <Stethoscope size={18} color="#34c759" />
                  <Text className="text-lg font-bold text-neutral-900">My Doctors</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowDoctorModal(false)}
                  className="p-1.5 bg-neutral-100 rounded-full"
                >
                  <X size={16} color="#8e8e93" />
                </TouchableOpacity>
              </View>
              <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
                {context.appointments.length === 0 ? (
                  <View className="bg-neutral-50 border border-neutral-100 rounded-2xl p-5 items-center space-y-2">
                    <Text className="text-xs font-bold text-neutral-700">
                      No doctors or appointments added yet
                    </Text>
                    <Text className="text-[11px] text-neutral-400 text-center">
                      Your family coordinator can add your specialists and upcoming clinic visits.
                    </Text>
                  </View>
                ) : (
                  context.appointments.map((appt) => (
                    <View
                      key={appt.id}
                      className="bg-neutral-50 border border-neutral-100 rounded-2xl p-4 space-y-1"
                    >
                      <Text className="text-sm font-bold text-neutral-900">{appt.doctorName}</Text>
                      <Text className="text-xs font-semibold text-[#34c759]">{appt.specialty}</Text>
                      <Text className="text-[11px] text-neutral-500">
                        {appt.location} • {appt.date} {appt.time}
                      </Text>
                    </View>
                  ))
                )}
              </ScrollView>
            </View>
          </View>
        )}

        {/* My Family & Care Circle Modal */}
        {showFamilyModal && (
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
              style={{ maxHeight: '85%', width: '100%' }}
              className="bg-white rounded-t-[28px] p-5 space-y-4 shadow-xl overflow-hidden"
            >
              <View className="flex-row items-center justify-between border-b border-neutral-100 pb-3">
                <View className="flex-row items-center gap-2">
                  <Users size={18} color="#007aff" />
                  <Text className="text-lg font-bold text-neutral-900">My Family</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowFamilyModal(false)}
                  className="p-1.5 bg-neutral-100 rounded-full"
                >
                  <X size={16} color="#8e8e93" />
                </TouchableOpacity>
              </View>
              <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
                <View className="bg-blue-50 border border-blue-100 rounded-2xl p-4 space-y-1">
                  <Text className="text-[10px] font-bold text-[#007aff] uppercase tracking-wider">
                    Care Circle
                  </Text>
                  <Text className="text-sm font-bold text-neutral-900">
                    {context.userFamilies[0]?.name || `${context.coordinatorName}'s Care Circle`}
                  </Text>
                  <Text className="text-xs text-neutral-600">
                    Coordinator: {context.coordinatorName}
                  </Text>
                </View>

                {/* Join Coordinator via Family Invite Code */}
                <View className="bg-neutral-50 border border-neutral-200 rounded-2xl p-4 space-y-2.5">
                  <Text className="text-xs font-bold text-neutral-900">
                    {context.userFamilies.length > 0
                      ? 'Join Another Care Circle'
                      : 'Connect to Your Coordinator'}
                  </Text>
                  <Text className="text-[11px] text-neutral-500">
                    Enter the 6-character Family Invite Code shared by your coordinator (e.g.
                    KG-A1B2C3).
                  </Text>
                  <View className="flex-row gap-2">
                    <TextInput
                      value={inviteCodeInput}
                      onChangeText={setInviteCodeInput}
                      placeholder="KG-XXXXXX"
                      autoCapitalize="characters"
                      placeholderTextColor="#8e8e93"
                      className="flex-1 bg-white border border-neutral-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-neutral-900"
                    />
                    <TouchableOpacity
                      disabled={joiningFamily}
                      onPress={async () => {
                        setJoiningFamily(true);
                        const ok = await context.joinFamilyByCode(inviteCodeInput);
                        setJoiningFamily(false);
                        if (ok) {
                          setInviteCodeInput('');
                        }
                      }}
                      className="bg-[#007aff] px-4 py-2.5 rounded-xl items-center justify-center"
                    >
                      <Text className="text-white text-xs font-bold">
                        {joiningFamily ? 'Joining...' : 'Connect'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {context.people.map((person) => (
                  <View
                    key={person.id}
                    className="bg-neutral-50 border border-neutral-100 rounded-2xl p-4 flex-row items-center justify-between"
                  >
                    <View className="space-y-0.5">
                      <Text className="text-xs font-bold text-neutral-900">{person.name}</Text>
                      <Text className="text-[11px] text-neutral-500">
                        {person.relationship || person.relation || 'Family Member'} •{' '}
                        {person.city || 'India'}
                      </Text>
                    </View>
                    <View className="bg-blue-50 px-2.5 py-1 rounded-full">
                      <Text className="text-[9px] font-bold text-[#007aff] uppercase">Member</Text>
                    </View>
                  </View>
                ))}

                {(context.emergencyContacts || []).map((contact) => (
                  <View
                    key={contact.id}
                    className="bg-neutral-50 border border-neutral-100 rounded-2xl p-4 flex-row items-center justify-between"
                  >
                    <View className="space-y-0.5">
                      <Text className="text-xs font-bold text-neutral-900">{contact.name}</Text>
                      <Text className="text-[11px] text-neutral-500">
                        {contact.relationship || 'Caregiver'} • {contact.phone || 'Connected'}
                      </Text>
                    </View>
                    <View className="bg-emerald-50 px-2.5 py-1 rounded-full">
                      <Text className="text-[9px] font-bold text-[#34c759] uppercase">
                        Caregiver
                      </Text>
                    </View>
                  </View>
                ))}

                {context.people.length === 0 && (context.emergencyContacts || []).length === 0 && (
                  <Text className="text-xs text-neutral-400 text-center py-4">
                    No other family members or caregivers added yet.
                  </Text>
                )}
              </ScrollView>
            </View>
          </View>
        )}

        {/* Help & Support Modal */}
        {showHelpModal && (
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
              style={{ maxHeight: '85%', width: '100%' }}
              className="bg-white rounded-t-[28px] p-5 space-y-4 shadow-xl overflow-hidden"
            >
              <View className="flex-row items-center justify-between border-b border-neutral-100 pb-3">
                <View className="flex-row items-center gap-2">
                  <PhoneCall size={18} color="#ff3b30" />
                  <Text className="text-lg font-bold text-neutral-900">Help &amp; Support</Text>
                </View>
                <TouchableOpacity
                  onPress={() => setShowHelpModal(false)}
                  className="p-1.5 bg-neutral-100 rounded-full"
                >
                  <X size={16} color="#8e8e93" />
                </TouchableOpacity>
              </View>
              <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
                <TouchableOpacity
                  onPress={async () => {
                    await context.createAlert({
                      userId: user?.id || 'parent',
                      type: 'sos_panic',
                      severity: 'critical',
                      description: `${parentName || 'Parent'} requested immediate help from Help & Support.`
                    });
                    setShowHelpModal(false);
                    context.showToast('SOS alert sent to your Care Circle.');
                  }}
                  className="bg-red-50 border border-red-200 rounded-2xl p-4 flex-row items-center gap-3"
                >
                  <AlertTriangle size={20} color="#ff3b30" />
                  <View className="flex-1">
                    <Text className="text-xs font-bold text-[#ff3b30]">
                      Send Emergency SOS to Family
                    </Text>
                    <Text className="text-[11px] text-neutral-600 mt-0.5">
                      Instantly notifies {context.coordinatorName} and your Care Circle.
                    </Text>
                  </View>
                </TouchableOpacity>

                {(context.emergencyContacts || []).length > 0 ? (
                  context.emergencyContacts.map((contact) => (
                    <View
                      key={contact.id}
                      className="bg-neutral-50 border border-neutral-100 rounded-2xl p-4 space-y-2.5"
                    >
                      <View>
                        <Text className="text-xs font-bold text-neutral-900">
                          {contact.name} ({contact.relationship || 'Caregiver'})
                        </Text>
                        <Text className="text-[11px] text-neutral-500">{contact.phone}</Text>
                      </View>
                      {contact.phone ? (
                        <View className="flex-row gap-2">
                          <TouchableOpacity
                            onPress={() => Linking.openURL(`tel:${contact.phone}`)}
                            className="flex-1 bg-[#007aff] py-2 rounded-xl flex-row items-center justify-center gap-1.5"
                          >
                            <PhoneCall size={13} color="#ffffff" />
                            <Text className="text-white text-xs font-bold">Call</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() =>
                              openWhatsApp({
                                phone: contact.phone,
                                text: `Hi ${contact.name}, I need assistance from KinGuardian.`
                              })
                            }
                            className="flex-1 bg-[#25D366] py-2 rounded-xl flex-row items-center justify-center gap-1.5"
                          >
                            <MessageCircle size={13} color="#ffffff" />
                            <Text className="text-white text-xs font-bold">WhatsApp</Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}
                    </View>
                  ))
                ) : (
                  <View className="bg-neutral-50 border border-neutral-100 rounded-2xl p-4">
                    <Text className="text-xs font-semibold text-neutral-600">
                      No emergency contacts saved yet. Ask {context.coordinatorName} to add your
                      local emergency phone number.
                    </Text>
                  </View>
                )}

                <View className="bg-blue-50/60 border border-blue-100 rounded-2xl p-4 space-y-1">
                  <Text className="text-xs font-bold text-neutral-900">KinGuardian Support</Text>
                  <Text className="text-[11px] text-neutral-600">
                    For account or device help, email support@kinguardian.com.
                  </Text>
                </View>

                <FeedbackTrackerCard />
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
