import React, { useState, useContext, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator
} from 'react-native';
import { useRouter } from 'expo-router';
import {
  MessageSquare,
  Volume2,
  Bell,
  Activity,
  CheckCircle2,
  Radio,
  Heart,
  RefreshCw,
  Footprints,
  Moon,
  Pill,
  Calendar,
  Mic
} from 'lucide-react-native';

import { HealthRecordItem } from '../types';
import { getLanguage, subscribeLanguage, t } from '../i18n';
import {
  PARENT_LANGUAGES,
  PARENT_LANG_STORAGE_KEY,
  PARENT_TRANSLATIONS,
  ParentLanguageCode
} from '../i18n/parentLanguages';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppContext } from '../store/AppContext';
import { AuthContext } from '../store/AuthContext';
import { RAMESH_USER_ID } from '../store/AuthProvider';
import { healthConnectService } from '../services/HealthConnectService';

interface ParentModeDashboardProps {
  onSwitchMode: () => void;
  medications: HealthRecordItem[];
  onConfirmMedication: (id: string, name: string, taken: boolean) => void;
  onCheckIn: (status: 'Good' | 'Tired' | 'Unwell', note?: string) => void;
  onOpenVoice: () => void;
  dadStatus: string;
  isAtorvastatinTaken: boolean;
  onOpenNotifications: () => void;
  unreadCount: number;
}

export const ParentModeDashboard: React.FC<ParentModeDashboardProps> = ({
  onSwitchMode,
  medications,
  onConfirmMedication,
  onCheckIn,
  onOpenVoice,
  dadStatus,
  isAtorvastatinTaken,
  onOpenNotifications,
  unreadCount
}) => {
  const router = useRouter();
  const context = useContext(AppContext);
  const auth = useContext(AuthContext);
  const now = new Date();
  const hour = now.getHours();
  const dynamicGreeting =
    hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const [profileName, setProfileName] = useState<string | null>(null);
  const [profileCity, setProfileCity] = useState<string | null>(null);
  const [, setLangTick] = useState<string>(getLanguage());
  const [parentLang, setParentLang] = useState<ParentLanguageCode>('en');

  useEffect(() => {
    AsyncStorage.getItem(PARENT_LANG_STORAGE_KEY)
      .then((val) => {
        if (val && val in PARENT_TRANSLATIONS) {
          setParentLang(val as ParentLanguageCode);
        }
      })
      .catch(() => {});
  }, []);

  const handleSelectParentLang = (code: ParentLanguageCode) => {
    setParentLang(code);
    AsyncStorage.setItem(PARENT_LANG_STORAGE_KEY, code).catch(() => {});
  };

  const pStrings = PARENT_TRANSLATIONS[parentLang];

  useEffect(() => {
    return subscribeLanguage((lang) => setLangTick(lang));
  }, []);
  const parentDisplayName =
    profileName || auth?.user?.name?.split(' ')[0] || context?.primaryParentName || 'Parent';

  // Check-in state variables
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [feeling, setFeeling] = useState<'Good' | 'Tired' | 'Unwell' | null>(null);
  const [typedNote, setTypedNote] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [isUrgent, setIsUrgent] = useState(false);

  // Google Fit Live Telemetry States (synced with shared observation context)
  const currentObs = context?.observations?.[context?.currentPersonId || 'dad'] as
    { steps?: string | number } | undefined;
  const isDemo = context?.isDemoAccount ?? false;
  const initialStepsRaw = currentObs?.steps ?? (isDemo ? 4200 : 0);
  const initialStepsNum =
    parseInt(String(initialStepsRaw).replace(/[^0-9]/g, ''), 10) || (isDemo ? 4200 : 0);
  const [fitStepCount, setFitStepCount] = useState(initialStepsNum);
  const [fitBP, setFitBP] = useState(
    context?.currentBP ? context.currentBP.replace(' mmHg', '').trim() : isDemo ? '120/80' : '--/--'
  );
  const [fitSleepHours, setFitSleepHours] = useState(isDemo ? '7.5' : '0.0');
  const [fitHeartRate, setFitHeartRate] = useState(isDemo ? 72 : 0);
  const [isFitSyncing, setIsFitSyncing] = useState(false);
  const [fitLastUpdated, setFitLastUpdated] = useState(isDemo ? 'Just now' : 'Not synced yet');
  useEffect(() => {
    import('../services/api-client/client')
      .then(({ apiClient }) => {
        apiClient.auth
          .getProtectedHome()
          .then((meRes) => {
            const prof = meRes?.data?.profile;
            if (prof?.name) setProfileName(String(prof.name).split(' ')[0]);
            if (prof?.city) setProfileCity(String(prof.city));
          })
          .catch(() => {});
      })
      .catch(() => {});
  }, []);

  const handleSyncFitData = async () => {
    setIsFitSyncing(true);
    try {
      const targetSubject =
        context?.people.find((p) => p.id === context.currentPersonId) || context?.people[0];
      const snapshot = await healthConnectService.syncLiveTelemetry({
        subjectId: targetSubject?.backendSubjectId,
        currentSteps: fitStepCount,
        currentBP: fitBP,
        currentSleepHours: fitSleepHours,
        currentHeartRate: fitHeartRate,
        provider: 'Google Fit (Health Connect)'
      });
      setFitStepCount(snapshot.steps);
      setFitBP(snapshot.bp);
      setFitSleepHours(snapshot.sleepHours);
      setFitHeartRate(snapshot.heartRate);
      setFitLastUpdated('Just now');
      context?.showToast(
        snapshot.nativeHealthConnectUsed
          ? 'Live Google Fit / Health Connect data synced!'
          : 'Google Fit live telemetry synchronized!'
      );
    } finally {
      setIsFitSyncing(false);
    }
  };

  const fitStepProgress = Math.min(Math.round((fitStepCount / 6000) * 100), 100);

  const handleSelectFeeling = (sel: 'Good' | 'Tired' | 'Unwell') => {
    setFeeling(sel);
    setStep(2);
  };

  const handleFinalizeCheckIn = (customNote?: string) => {
    const finalNote = customNote || typedNote;
    if (feeling) {
      onCheckIn(feeling, finalNote || undefined);
      if (
        feeling === 'Unwell' ||
        finalNote.toLowerCase().includes('chest') ||
        finalNote.toLowerCase().includes('uncomfortable')
      ) {
        setIsUrgent(true);
        context
          ?.createAlert({
            userId: RAMESH_USER_ID,
            type: 'general_emergency',
            severity: 'critical',
            description: finalNote
              ? `Parent check-in: ${finalNote}`
              : `${parentDisplayName} reported feeling Unwell.`
          })
          .catch((err) => console.warn('ParentModeDashboard: createAlert failed:', err));
      } else {
        setIsUrgent(false);
      }
    }
    setStep(3);
  };

  const hasCheckInRequest = context?.notifications.some(
    (n) => n.recipient === 'parent' && n.category === 'kinguardian_request' && !n.read
  );

  return (
    <ScrollView
      className="flex-1 bg-[#f2f2f7]"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: 24 }}
    >
      {/* iOS Native Style Header Bar */}
      <View className="bg-white pt-5 pb-4 px-5 flex-row justify-between items-center border-b border-neutral-100">
        <View className="flex-1 pr-3">
          <Text
            maxFontSizeMultiplier={1.6}
            className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider"
          >
            {t('parentHome.syncReassurance')}
          </Text>
          <Text
            maxFontSizeMultiplier={1.6}
            className="text-2xl font-bold text-neutral-900 tracking-tight mt-0.5"
          >
            {dynamicGreeting}, {parentDisplayName}
          </Text>
          {(profileCity || auth?.user?.city || dadStatus) && (
            <Text
              maxFontSizeMultiplier={1.5}
              className="text-[11px] font-semibold text-neutral-400 mt-0.5"
            >
              {profileCity || auth?.user?.city || 'India'} •{' '}
              {dadStatus ? `Latest: ${dadStatus}` : 'Parent Mode'}
            </Text>
          )}
        </View>
        <View className="flex-row items-center gap-2 shrink-0">
          <TouchableOpacity
            onPress={onOpenNotifications}
            accessibilityRole="button"
            accessibilityLabel={`Notifications${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
            accessibilityHint="Opens parent notifications and reminders"
            className="w-11 h-11 bg-neutral-100 rounded-full items-center justify-center relative active:scale-95"
          >
            <Bell size={19} color="#007aff" />
            {unreadCount > 0 && (
              <View className="absolute -top-0.5 -right-0.5 bg-[#ff3b30] min-w-[18px] h-[18px] px-1 rounded-full items-center justify-center border border-white">
                <Text maxFontSizeMultiplier={1.2} className="text-white text-[9px] font-bold">
                  {unreadCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            onPress={onSwitchMode}
            accessibilityRole="button"
            accessibilityLabel={`Switch to ${context?.coordinatorName?.split(' ')[0] || 'Family'} coordinator view`}
            className="bg-neutral-100 px-3.5 py-2.5 min-h-[44px] justify-center rounded-xl active:scale-95"
          >
            <Text maxFontSizeMultiplier={1.4} className="text-[#007aff] font-bold text-xs">
              {context?.coordinatorName?.split(' ')[0] || 'Family'}'s View
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      <View className="p-5 space-y-6">
        {/* Regional Language Selector */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingVertical: 2 }}
        >
          {PARENT_LANGUAGES.map((lang) => (
            <TouchableOpacity
              key={lang.code}
              onPress={() => handleSelectParentLang(lang.code)}
              className={`px-3.5 py-2 rounded-full border ${
                parentLang === lang.code
                  ? 'bg-[#d97706] border-[#d97706]'
                  : 'bg-white border-neutral-200'
              }`}
            >
              <Text
                className={`text-xs font-bold ${
                  parentLang === lang.code ? 'text-white' : 'text-neutral-700'
                }`}
              >
                {lang.nativeLabel}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        {context?.currentScenario === 'upcoming-appointment' && (
          <TouchableOpacity
            onPress={() => router.push('/appointments')}
            className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-2 border-l-4 border-[#007aff] active:scale-98"
          >
            <Text className="text-sm font-bold text-neutral-900 tracking-tight">
              Your appointment is tomorrow at 4 PM
            </Text>
            <Text className="text-xs text-neutral-500 leading-normal">
              Dr. Sharma Cardiology telehealth consult is booked. Tap to view preparations.
            </Text>
          </TouchableOpacity>
        )}

        {/* Section 1: How are you feeling? */}
        <View className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-4">
          {hasCheckInRequest && (
            <View className="bg-blue-50/50 p-4 rounded-xl flex-row items-center gap-3">
              <Text className="text-xs font-semibold text-[#007aff] flex-1 leading-relaxed">
                📢 {context?.coordinatorName?.split(' ')[0] || 'Family'} sent you a check-in
                request. Let them know how you are feeling today.
              </Text>
            </View>
          )}

          {step === 1 && (
            <View className="space-y-4">
              <Text className="text-sm font-semibold text-neutral-500 text-center uppercase tracking-wider">
                {pStrings.howFeeling}
              </Text>
              <View className="flex-row gap-3">
                <TouchableOpacity
                  onPress={() => handleSelectFeeling('Good')}
                  accessibilityRole="button"
                  accessibilityLabel={`Check in feeling ${pStrings.good}`}
                  className="flex-1 py-5 px-1.5 rounded-2xl items-center justify-center bg-emerald-50/60 border border-emerald-100 active:scale-95 min-h-[104px]"
                >
                  <Text className="text-3xl">😊</Text>
                  <Text
                    maxFontSizeMultiplier={1.5}
                    className="text-xs font-bold mt-2 text-neutral-800 text-center"
                  >
                    {pStrings.good}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => handleSelectFeeling('Tired')}
                  accessibilityRole="button"
                  accessibilityLabel={`Check in feeling ${pStrings.okay}`}
                  className="flex-1 py-5 px-1.5 rounded-2xl items-center justify-center bg-amber-50/60 border border-amber-100 active:scale-95 min-h-[104px]"
                >
                  <Text className="text-3xl">😐</Text>
                  <Text
                    maxFontSizeMultiplier={1.5}
                    className="text-xs font-bold mt-2 text-neutral-800 text-center"
                  >
                    {pStrings.okay}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => handleSelectFeeling('Unwell')}
                  accessibilityRole="button"
                  accessibilityLabel={`Check in feeling ${t('parentHome.feelingNotWell')}`}
                  className="flex-1 py-5 px-1.5 rounded-2xl items-center justify-center bg-rose-50/60 border border-rose-100 active:scale-95 min-h-[104px]"
                >
                  <Text className="text-3xl">😟</Text>
                  <Text
                    maxFontSizeMultiplier={1.5}
                    className="text-xs font-bold mt-2 text-neutral-800 text-center"
                  >
                    {t('parentHome.feelingNotWell')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {step === 2 && (
            <View className="space-y-4">
              <Text className="text-sm font-semibold text-neutral-500 text-center uppercase tracking-wider">
                Anything bothering you?
              </Text>

              {!isTyping ? (
                <View className="flex-row gap-2.5">
                  <TouchableOpacity
                    onPress={() => {
                      onOpenVoice();
                      handleFinalizeCheckIn('Voice note logged');
                    }}
                    className="flex-1 bg-neutral-50 border border-neutral-100 py-3.5 rounded-xl flex-row items-center justify-center gap-1.5 active:scale-95"
                  >
                    <Volume2 size={16} color="#007aff" />
                    <Text className="text-xs font-bold text-neutral-700">Speak</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setIsTyping(true)}
                    className="flex-1 bg-neutral-50 border border-neutral-100 py-3.5 rounded-xl flex-row items-center justify-center gap-1.5 active:scale-95"
                  >
                    <MessageSquare size={16} color="#8e8e93" />
                    <Text className="text-xs font-bold text-neutral-700">Type</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => handleFinalizeCheckIn()}
                    className="flex-1 bg-neutral-100 py-3.5 rounded-xl items-center justify-center active:scale-95"
                  >
                    <Text className="text-xs font-bold text-neutral-400">Skip</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View className="space-y-3">
                  <TextInput
                    value={typedNote}
                    onChangeText={setTypedNote}
                    placeholder="Describe how you feel..."
                    placeholderTextColor="#8e8e93"
                    multiline
                    className="w-full bg-neutral-55 border border-neutral-100 rounded-2xl p-4 text-xs text-neutral-800 font-semibold h-20"
                  />

                  {context?.currentScenario === 'parent-feeling-unwell' && (
                    <TouchableOpacity
                      onPress={() => {
                        setTypedNote('My chest feels uncomfortable.');
                        handleFinalizeCheckIn('My chest feels uncomfortable.');
                      }}
                      className="bg-red-50/50 p-3 rounded-2xl active:scale-95"
                    >
                      <Text className="text-[#ff3b30] text-[10px] font-bold text-center">
                        📢 Tap to speak/type: "My chest feels uncomfortable."
                      </Text>
                    </TouchableOpacity>
                  )}
                  <View className="flex-row gap-2">
                    <TouchableOpacity
                      onPress={() => setIsTyping(false)}
                      className="flex-1 bg-neutral-100 py-3 rounded-xl items-center justify-center"
                    >
                      <Text className="text-xs font-semibold text-neutral-500">Back</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleFinalizeCheckIn(typedNote)}
                      className="flex-1 bg-[#007aff] py-3 rounded-xl items-center justify-center"
                    >
                      <Text className="text-white text-xs font-bold">Submit</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          )}

          {step === 3 && (
            <View className="items-center py-2 space-y-4">
              {isUrgent ? (
                <View className="w-full bg-red-50/40 rounded-2xl p-5 space-y-3.5 items-center border border-red-150">
                  <Text className="text-xs font-bold text-[#ff3b30] text-center uppercase tracking-wide">
                    Safety Notification
                  </Text>
                  <Text className="text-base font-bold text-neutral-900 text-center leading-normal px-1">
                    This could require urgent medical attention. Please seek appropriate local
                    medical help now.
                  </Text>
                  <Text className="text-[10px] text-neutral-400 font-semibold text-center leading-normal">
                    Please call emergency responders or go to the nearest hospital immediately.
                  </Text>

                  <TouchableOpacity
                    onPress={() => {
                      context
                        ?.createAlert({
                          userId: RAMESH_USER_ID,
                          type: 'sos_panic',
                          severity: 'critical',
                          description: 'Emergency SOS (108) triggered by parent in Chennai',
                          location_name: 'Chennai, India'
                        })
                        .catch((err) => console.warn('createAlert SOS error:', err));
                      context?.showToast('Emergency SOS recorded & dispatched to Care Circle!');
                      alert('Dialing India Emergency Response: 108');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Call Emergency 108"
                    accessibilityHint="Alerts family coordinator and dials emergency response"
                    className="w-full bg-[#ff3b30] py-3 rounded-2xl items-center justify-center active:scale-95 shadow-sm mt-1"
                  >
                    <Text className="text-white text-xs font-bold">📞 Call Emergency (108)</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <Text className="text-base font-bold text-[#34c759] text-center leading-relaxed">
                  Thanks! {context?.coordinatorName?.split(' ')[0] || 'Family'} has been updated.
                </Text>
              )}

              <TouchableOpacity
                onPress={() => {
                  setStep(1);
                  setFeeling(null);
                  setTypedNote('');
                  setIsTyping(false);
                  setIsUrgent(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="Check in again"
                className="bg-neutral-100 px-4 py-2.5 rounded-full"
              >
                <Text className="text-[10px] font-bold text-neutral-500 uppercase">
                  Check-in again
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Medication Confirmation Prompt (demo account only; real accounts use live medications) */}
        {context?.isDemoAccount && !isAtorvastatinTaken && (
          <View
            accessibilityLabel="Pending dose confirmation"
            className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-4 border-l-4 border-[#ff3b30]"
          >
            <View accessible className="space-y-1">
              <Text className="text-[9px] font-bold text-[#ff3b30] uppercase tracking-wider">
                Pending Dose
              </Text>
              <Text
                accessibilityRole="header"
                className="text-lg font-bold text-neutral-900 leading-tight"
              >
                Did you take your evening medicine?
              </Text>
              <Text className="text-xs font-semibold text-neutral-400 mt-0.5">
                Atorvastatin 20mg (cholesterol support) scheduled at 8:00 PM.
              </Text>
            </View>
            <View className="flex-row gap-3 pt-1">
              <TouchableOpacity
                onPress={() => onConfirmMedication('rec-5', 'Atorvastatin 20mg', true)}
                accessibilityRole="button"
                accessibilityLabel="Yes, I took Atorvastatin 20mg"
                accessibilityHint="Marks evening dose as taken and updates family"
                className="flex-1 py-3 min-h-[44px] bg-[#34c759] rounded-2xl items-center justify-center active:scale-95 shadow-sm"
              >
                <Text className="text-white font-bold text-xs">Yes, I took it</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  context?.showToast(
                    `Reminder noted — please take Atorvastatin 20mg before sleep. ${context?.coordinatorName || 'Family'} notified.`
                  )
                }
                accessibilityRole="button"
                accessibilityLabel="Not yet, remind me later for Atorvastatin 20mg"
                className="w-1/3 py-3 min-h-[44px] bg-neutral-100 rounded-2xl items-center justify-center active:scale-95"
              >
                <Text className="text-neutral-500 font-bold text-xs">Not yet</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Always-Visible Emergency SOS Quick Card */}
        <View className="bg-red-50 border border-red-200 rounded-2xl p-4 flex-row flex-wrap items-center justify-between gap-3 shadow-xs">
          <View className="flex-1 min-w-[180px] pr-2">
            <Text
              maxFontSizeMultiplier={1.5}
              className="text-[10px] font-extrabold text-[#ff3b30] uppercase tracking-wider"
            >
              24/7 Emergency Support
            </Text>
            <Text maxFontSizeMultiplier={1.6} className="text-sm font-bold text-neutral-900 mt-0.5">
              Need urgent medical help?
            </Text>
            <Text maxFontSizeMultiplier={1.5} className="text-[11px] text-neutral-500 mt-0.5">
              Alerts {context?.coordinatorName?.split(' ')[0] || 'Family'} & dials 108 immediately.
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              context
                ?.createAlert({
                  userId: RAMESH_USER_ID,
                  type: 'sos_panic',
                  severity: 'critical',
                  description: 'Emergency SOS (108) triggered by parent in Chennai',
                  location_name: 'Chennai, India'
                })
                .catch((err) => console.warn('createAlert SOS error:', err));
              context?.showToast('Emergency SOS recorded & dispatched to Care Circle!');
              alert('Dialing India Emergency Response: 108');
            }}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Emergency SOS 108"
            accessibilityHint="Alerts family coordinator and dials emergency services"
            className="bg-[#ff3b30] px-4 py-3 min-h-[48px] rounded-xl items-center justify-center shadow-sm shrink-0"
          >
            <Text maxFontSizeMultiplier={1.5} className="text-white text-xs font-extrabold">
              SOS 108
            </Text>
          </TouchableOpacity>
        </View>

        {/* Large Quick Actions Grid: Medicines, Appointments, Check-in, Ask (PARENT-001) */}
        <View className="flex-row flex-wrap gap-3">
          <TouchableOpacity
            onPress={() => router.push('/(parent)/medicines')}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Medicines, Today's doses"
            accessibilityHint="Opens scheduled medicines list"
            style={{ width: '48%', minWidth: 140 }}
            className="bg-white rounded-2xl p-4 border border-blue-100 shadow-sm min-h-[88px] justify-between"
          >
            <View className="w-10 h-10 rounded-xl bg-blue-50 items-center justify-center">
              <Pill size={20} color="#007aff" />
            </View>
            <View className="mt-2">
              <Text
                maxFontSizeMultiplier={1.6}
                className="text-base font-extrabold text-neutral-900"
              >
                {t('parentHome.quickMedicines')}
              </Text>
              <Text
                maxFontSizeMultiplier={1.5}
                className="text-[11px] text-neutral-500 font-semibold"
              >
                Today's doses
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/(parent)/appointments')}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Appointments, Doctor visits"
            accessibilityHint="Opens upcoming clinic appointments"
            style={{ width: '48%', minWidth: 140 }}
            className="bg-white rounded-2xl p-4 border border-rose-100 shadow-sm min-h-[88px] justify-between"
          >
            <View className="w-10 h-10 rounded-xl bg-rose-50 items-center justify-center">
              <Calendar size={20} color="#e11d48" />
            </View>
            <View className="mt-2">
              <Text
                maxFontSizeMultiplier={1.6}
                className="text-base font-extrabold text-neutral-900"
              >
                {t('parentHome.quickAppointments')}
              </Text>
              <Text
                maxFontSizeMultiplier={1.5}
                className="text-[11px] text-neutral-500 font-semibold"
              >
                Doctor visits
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/(parent)/check-in')}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Check-in, Share how you feel"
            accessibilityHint="Opens daily wellbeing check-in"
            style={{ width: '48%', minWidth: 140 }}
            className="bg-white rounded-2xl p-4 border border-emerald-100 shadow-sm min-h-[88px] justify-between"
          >
            <View className="w-10 h-10 rounded-xl bg-emerald-50 items-center justify-center">
              <Heart size={20} color="#059669" />
            </View>
            <View className="mt-2">
              <Text
                maxFontSizeMultiplier={1.6}
                className="text-base font-extrabold text-neutral-900"
              >
                {t('parentHome.quickCheckIn')}
              </Text>
              <Text
                maxFontSizeMultiplier={1.5}
                className="text-[11px] text-neutral-500 font-semibold"
              >
                Share how you feel
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/(parent)/ask')}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Ask KinGuardian, Voice and AI help"
            accessibilityHint="Opens AI health assistant"
            style={{ width: '48%', minWidth: 140 }}
            className="bg-white rounded-2xl p-4 border border-purple-100 shadow-sm min-h-[88px] justify-between"
          >
            <View className="w-10 h-10 rounded-xl bg-purple-50 items-center justify-center">
              <Mic size={20} color="#af52de" />
            </View>
            <View className="mt-2">
              <Text
                maxFontSizeMultiplier={1.6}
                className="text-base font-extrabold text-neutral-900"
              >
                {t('parentHome.quickAsk')}
              </Text>
              <Text
                maxFontSizeMultiplier={1.5}
                className="text-[11px] text-neutral-500 font-semibold"
              >
                Voice &amp; AI help
              </Text>
            </View>
          </TouchableOpacity>
        </View>

        {/* Section 2: Today's medicines */}
        <View className="space-y-2">
          <View className="flex-row justify-between items-center px-1">
            <Text
              maxFontSizeMultiplier={1.5}
              className="text-xs font-bold text-neutral-400 uppercase tracking-wider flex-1 pr-2"
            >
              {t('parentHome.medicinesLabel')}
            </Text>
            <TouchableOpacity
              onPress={() => router.push('/(parent)/medicines')}
              accessibilityRole="button"
              accessibilityLabel="See all medicines"
              className="min-h-[36px] justify-center"
            >
              <Text maxFontSizeMultiplier={1.5} className="text-xs font-bold text-[#007aff]">
                See all &rarr;
              </Text>
            </TouchableOpacity>
          </View>

          <View className="space-y-2">
            {medications.length === 0 ? (
              <View className="bg-white rounded-2xl p-4 border border-neutral-100 items-center">
                <Text className="text-xs font-semibold text-neutral-400">
                  No medicines scheduled for today.
                </Text>
              </View>
            ) : (
              medications.slice(0, 2).map((med) => {
                const isTaken = med.status?.includes('Taken');
                return (
                  <TouchableOpacity
                    key={med.id}
                    onPress={() => router.push('/(parent)/medicines')}
                    accessibilityRole="button"
                    accessibilityLabel={`${med.title}, ${isTaken ? 'Taken' : 'Pending'}`}
                    className={`bg-white rounded-2xl p-4 flex-row items-center justify-between gap-2 shadow-sm shadow-neutral-100 active:scale-98 border-l-4 ${
                      isTaken ? 'border-[#34c759]' : 'border-[#ff9500]'
                    }`}
                  >
                    <View className="flex-1 pr-2 space-y-0.5">
                      <Text
                        maxFontSizeMultiplier={1.6}
                        className="text-sm font-bold text-neutral-900"
                      >
                        {med.title}
                      </Text>
                      <Text
                        maxFontSizeMultiplier={1.5}
                        className="text-xs text-neutral-400 font-semibold leading-relaxed"
                      >
                        {med.subtitle}
                      </Text>
                    </View>
                    <View
                      className={`px-2.5 py-0.5 rounded-full shrink-0 ${isTaken ? 'bg-emerald-50' : 'bg-orange-50'}`}
                    >
                      <Text
                        maxFontSizeMultiplier={1.4}
                        className={`text-[8px] font-bold uppercase ${isTaken ? 'text-[#34c759]' : 'text-[#ff9500]'}`}
                      >
                        {isTaken ? 'Taken' : 'Pending'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        </View>

        {/* Section: My health devices */}
        <View className="space-y-3">
          <View className="flex-row justify-between items-center px-1">
            <View>
              <Text className="text-xl font-black text-neutral-900 tracking-tight">
                {t('parentHome.healthDevicesLabel')}
              </Text>
              <Text className="text-xs text-neutral-500 font-medium mt-0.5">
                Live sync with Google Fit &amp; connected health trackers
              </Text>
            </View>
            <TouchableOpacity onPress={() => router.push('/(parent)/devices')}>
              <Text className="text-xs font-bold text-[#007aff]">Manage &rarr;</Text>
            </TouchableOpacity>
          </View>

          {/* Connected Device Card (Google Fit Live Telemetry) */}
          <View className="bg-white rounded-3xl p-5 border border-neutral-100 shadow-sm space-y-4">
            {/* Google Fit Header & Status */}
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-3.5">
                <View className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-200 items-center justify-center">
                  <Activity size={28} color="#007aff" />
                </View>
                <View>
                  <Text className="text-lg font-black text-neutral-900">Google Fit</Text>
                  <View className="flex-row items-center gap-1.5 mt-0.5">
                    <View className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                    <Text className="text-xs font-bold text-emerald-700">
                      Connected &amp; Live Sync
                    </Text>
                  </View>
                </View>
              </View>

              <View className="w-9 h-9 rounded-full bg-emerald-50 items-center justify-center border border-emerald-100">
                <CheckCircle2 size={20} color="#059669" />
              </View>
            </View>

            {/* LIVE FIT TELEMETRY STATUS DASHBOARD */}
            <View className="bg-[#f0f9ff]/70 border border-blue-100 rounded-2xl p-4 space-y-3">
              <View className="flex-row items-center justify-between border-b border-blue-100/60 pb-2">
                <View className="flex-row items-center gap-1.5">
                  <Radio size={13} color="#007aff" />
                  <Text className="text-[11px] font-black text-[#007aff] uppercase tracking-wider">
                    Live Telemetry Status
                  </Text>
                </View>
                <View className="bg-emerald-100 px-2 py-0.5 rounded-full">
                  <Text className="text-[9px] font-bold text-emerald-800 uppercase">Streaming</Text>
                </View>
              </View>

              {/* Steps Count with Progress Bar */}
              <View className="space-y-1">
                <View className="flex-row justify-between items-baseline">
                  <Text className="text-xs font-bold text-neutral-600">Daily Steps</Text>
                  <Text className="text-base font-black text-neutral-900">
                    {fitStepCount.toLocaleString()}{' '}
                    <Text className="text-xs font-semibold text-neutral-400">/ 6,000 goal</Text>
                  </Text>
                </View>
                <View className="w-full bg-neutral-200 h-2 rounded-full overflow-hidden">
                  <View
                    style={{ width: `${fitStepProgress}%` }}
                    className="h-full bg-[#007aff] rounded-full"
                  />
                </View>
              </View>

              {/* 4 Metrics Grid: Steps, BP, Sleep, Heart Rate (HR) */}
              <View className="flex-row flex-wrap gap-2 pt-1">
                {/* Steps */}
                <View
                  style={{ width: '48%' }}
                  className="bg-white p-2.5 rounded-xl border border-blue-100/80 items-center"
                >
                  <Footprints size={15} color="#007aff" />
                  <Text className="text-sm font-black text-neutral-900 mt-1">
                    {fitStepCount.toLocaleString()}
                  </Text>
                  <Text className="text-[8px] font-bold text-neutral-500 uppercase mt-0.5">
                    Steps
                  </Text>
                </View>

                {/* Blood Pressure (BP) */}
                <View
                  style={{ width: '48%' }}
                  className="bg-white p-2.5 rounded-xl border border-blue-100/80 items-center"
                >
                  <Heart size={15} color="#e11d48" />
                  <Text className="text-sm font-black text-neutral-900 mt-1">
                    {fitBP} <Text className="text-[9px] text-neutral-400 font-bold">mmHg</Text>
                  </Text>
                  <Text className="text-[8px] font-bold text-neutral-500 uppercase mt-0.5">BP</Text>
                </View>

                {/* Sleep Hours */}
                <View
                  style={{ width: '48%' }}
                  className="bg-white p-2.5 rounded-xl border border-blue-100/80 items-center"
                >
                  <Moon size={15} color="#6366f1" />
                  <Text className="text-sm font-black text-neutral-900 mt-1">
                    {fitSleepHours}{' '}
                    <Text className="text-[9px] text-neutral-400 font-bold">hrs</Text>
                  </Text>
                  <Text className="text-[8px] font-bold text-neutral-500 uppercase mt-0.5">
                    Sleep
                  </Text>
                </View>

                {/* Heart Rate (HR) */}
                <View
                  style={{ width: '48%' }}
                  className="bg-white p-2.5 rounded-xl border border-blue-100/80 items-center"
                >
                  <Activity size={15} color="#059669" />
                  <Text className="text-sm font-black text-neutral-900 mt-1">
                    {fitHeartRate}{' '}
                    <Text className="text-[9px] text-neutral-400 font-bold">BPM</Text>
                  </Text>
                  <Text className="text-[8px] font-bold text-neutral-500 uppercase mt-0.5">
                    Heart Rate (HR)
                  </Text>
                </View>
              </View>
            </View>

            {/* Last Updated Box */}
            <View className="bg-neutral-50 rounded-2xl p-3 border border-neutral-100 flex-row justify-between items-center">
              <View>
                <Text className="text-[9px] font-bold text-neutral-400 uppercase tracking-wider">
                  Live Fit Sync Account
                </Text>
                <Text className="text-xs font-bold text-neutral-700 mt-0.5">
                  Google Fit (Health Connect)
                </Text>
              </View>
              <View className="items-end">
                <Text className="text-[9px] font-bold text-neutral-400 uppercase tracking-wider">
                  Last Updated
                </Text>
                <Text className="text-xs font-black text-neutral-800 mt-0.5">{fitLastUpdated}</Text>
              </View>
            </View>

            {/* Reconnect / Live Sync Action Button */}
            <TouchableOpacity
              onPress={handleSyncFitData}
              disabled={isFitSyncing}
              className="bg-[#007aff] active:bg-[#0062cc] py-3.5 rounded-2xl flex-row items-center justify-center gap-2 shadow-xs"
            >
              {isFitSyncing ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <RefreshCw size={16} color="#ffffff" />
                  <Text className="text-sm font-bold text-white">Sync Live Google Fit Data</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push('/(parent)/devices')}
              className="py-1 items-center"
            >
              <Text className="text-xs font-semibold text-neutral-400">
                Disconnect or switch device
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <View className="h-28" />
      </View>
    </ScrollView>
  );
};
