import React, { useContext, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, ScrollView, Image, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Activity,
  Calendar,
  Pill,
  Upload,
  Sparkles,
  Clock,
  AlertTriangle,
  ChevronRight,
  CheckCircle2,
  Bell,
  MessageCircle,
  ShieldAlert
} from 'lucide-react-native';
import { openWhatsApp, WhatsAppTemplates } from '../utils/whatsapp';
import { HealthObservation, Person } from '../types';
import {
  formatTimeForCoordinator,
  formatTimeForParent,
  getTimezoneAbbreviation,
  getTimezoneForLocation
} from '../utils/timezone';
import { AppContext } from '../store/AppContext';
import { AuthContext } from '../store/AuthContext';
import { RAMESH_USER_ID } from '../store/AuthProvider';
import { apiClient } from '../services/api-client/client';

interface HealthDashboardProps {
  observation: HealthObservation;
  people: Person[];
  currentPersonId: string;
  onSelectPerson: (personId: string) => void;
  onViewTransparency: () => void;
  onOpenCheckIn: () => void;
  onAddContext: () => void;
  onTalkToDoctor: () => void;
  onOpenQuickActions: (tab?: 'menu' | 'log_bp' | 'add_med' | 'add_context' | 'add_appt') => void;
  onViewVitalDetail: (type: 'bp' | 'glucose') => void;
  currentBP: string;
  currentGlucose: string;
  isAtorvastatinTaken: boolean;
  onRemindDad: () => void;
  onContactCaregiver: () => void;
  onViewMedication: () => void;
  onOpenNotifications: () => void;
  unreadCount: number;
  currentScenario?: string;
  onCheckInWithDad?: () => void;
}

export const HealthDashboard: React.FC<HealthDashboardProps> = ({
  people,
  onViewTransparency,
  onOpenCheckIn,
  onTalkToDoctor,
  onOpenQuickActions,
  onViewVitalDetail,
  currentBP,
  isAtorvastatinTaken,
  onRemindDad,
  onViewMedication,
  onOpenNotifications,
  unreadCount,
  currentScenario = 'normal',
  onCheckInWithDad
}) => {
  const router = useRouter();
  const context = useContext(AppContext);
  const auth = useContext(AuthContext);
  const authUser = auth?.user;
  const [actingAlertId, setActingAlertId] = useState<string | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const coordinatorTz = getTimezoneForLocation(authUser?.city, authUser?.country);
  const parentTz = getTimezoneForLocation(people[0]?.city, people[0]?.country || 'India');
  const rawCoordinatorHour = Number(
    now.toLocaleString('en-US', { timeZone: coordinatorTz, hour: '2-digit', hour12: false })
  );
  const coordinatorHour = Number.isFinite(rawCoordinatorHour)
    ? rawCoordinatorHour % 24
    : now.getHours();
  const greeting =
    coordinatorHour < 12
      ? 'Good morning'
      : coordinatorHour < 17
        ? 'Good afternoon'
        : 'Good evening';

  const rawParentMembers = people.filter((p) => {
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
  const seenParentKeys = new Set<string>();
  const parentMembers = rawParentMembers.filter((p) => {
    const key = `${(p.backendSubjectId || p.id || '').toLowerCase()}::${(p.name || '').trim().toLowerCase()}`;
    if (seenParentKeys.has(key)) return false;
    seenParentKeys.add(key);
    return true;
  });
  const bpSystolic = parseInt(currentBP.split('/')[0] || '120', 10);
  const needsAttention = bpSystolic >= 140 && parentMembers.length > 0;
  const dad = parentMembers.find((p) => p.id === 'dad') || parentMembers[0];
  const primaryParentName = context?.primaryParentName?.trim() || dad?.name || 'Parent';
  const primaryParentFirstName = primaryParentName.split(' ')[0] || 'Parent';

  // Automatic vital spike detection and persistence to POST /api/v1/alerts
  useEffect(() => {
    if (bpSystolic >= 140 && context && people.length > 0) {
      const alreadyTriggered = context.activeAlerts?.some(
        (a) => a.type === 'bp_spike' && a.status !== 'resolved'
      );
      if (!alreadyTriggered) {
        context
          .createAlert({
            userId: RAMESH_USER_ID,
            type: 'bp_spike',
            severity: 'high',
            description: `Blood pressure systolic spike detected: ${currentBP} mmHg`,
            metadata: { systolic: bpSystolic, currentBP }
          })
          .catch((err) => {
            console.warn('HealthDashboard: Automatic alert logging offline fallback:', err);
          });
      }
    }
  }, [bpSystolic, currentBP, context]);

  const handleAcknowledge = async (alertId: string) => {
    if (!context) return;
    setActingAlertId(alertId);
    try {
      await context.acknowledgeAlert(alertId, `${context.coordinatorName} (Coordinator)`);
    } catch (err: any) {
      context.showToast(`Acknowledge saved locally: ${err?.message || 'offline'}`);
    } finally {
      setActingAlertId(null);
    }
  };

  const handleResolve = async (alertId: string) => {
    if (!context) return;
    setActingAlertId(alertId);
    try {
      await context.resolveAlert(alertId, 'Vitals re-checked by Caregiver Priya; normalized.');
    } catch (err: any) {
      context.showToast(`Resolved locally: ${err?.message || 'offline'}`);
    } finally {
      setActingAlertId(null);
    }
  };

  // Dynamic feeling mapping
  let feelingText = 'Good';
  if (dad?.currentStatus?.toLowerCase().includes('tired')) {
    feelingText = 'Okay';
  } else if (dad?.currentStatus?.toLowerCase().includes('unwell')) {
    feelingText = 'Not well';
  }

  const unresolvedAlerts = context?.activeAlerts?.filter((a) => a.status !== 'resolved') || [];
  const [homeDataStatus, setHomeDataStatus] = useState<'reassurance' | 'no_recent_data' | null>(
    null
  );
  const [homeGuardianMoment, setHomeGuardianMoment] = useState<{
    id: string;
    subject_name?: string;
    title: string;
    summary: string;
    severity?: string;
    evidence?: Record<string, any>;
  } | null>(null);

  const [homeMedications, setHomeMedications] = useState<
    Array<{
      id: string;
      medication_name: string;
      dose?: string;
      scheduled_time?: string;
      status: string;
    }>
  >([]);
  const [homeAppointments, setHomeAppointments] = useState<
    Array<{
      id: string;
      title: string;
      doctor_name?: string;
      clinic_name?: string;
      scheduled_at: string;
      subject_timezone?: string;
      subject_city?: string;
      status?: string;
    }>
  >([]);
  const [homeCheckins, setHomeCheckins] = useState<
    Array<{
      id: string;
      feeling: string;
      note?: string;
      recorded_at?: string;
      restricted?: boolean;
    }>
  >([]);

  useEffect(() => {
    let active = true;
    if (!context?.activeFamilyId) return;
    apiClient.families
      .getHome(context.activeFamilyId)
      .then((res) => {
        if (!active || !res?.data) return;
        setHomeGuardianMoment(res.data.guardian_moment || null);
        if (Array.isArray(res.data.medications)) {
          setHomeMedications(res.data.medications);
        }
        if (Array.isArray(res.data.appointments)) {
          setHomeAppointments(res.data.appointments);
        }
        if (Array.isArray(res.data.checkins)) {
          setHomeCheckins(res.data.checkins);
        }
        if (res.data.attention_state === 'no_recent_data') {
          setHomeDataStatus('no_recent_data');
        } else if (res.data.attention_state === 'reassurance') {
          setHomeDataStatus('reassurance');
        } else {
          setHomeDataStatus(null);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [context?.activeFamilyId]);

  const contextInsight = context?.aiInsights?.find(
    (ins) =>
      ins.title?.toLowerCase().includes('step') ||
      ins.title?.toLowerCase().includes('guardian') ||
      ins.title?.toLowerCase().includes('pattern') ||
      ins.severity === 'attention'
  );
  const obsSummary = context?.observations?.[dad?.id || 'dad'];
  const activeGuardianMoment =
    homeGuardianMoment ||
    (currentScenario === 'guardian-moment'
      ? {
          id: 'scenario-gm',
          subject_name: primaryParentFirstName,
          title: 'Step activity decrease detected',
          summary: `I noticed ${primaryParentFirstName}'s daily step count decreased to 1,200. This is different from ${primaryParentFirstName}'s usual pattern. You may want to check in.`,
          severity: 'medium',
          evidence: {
            source: 'Wearable / FHIR Observation',
            steps: '1,200',
            bp: currentBP,
            sleep_hours: '6h 10m'
          }
        }
      : contextInsight
        ? {
            id: contextInsight.id,
            subject_name: primaryParentFirstName,
            title: contextInsight.title,
            summary: contextInsight.summary,
            severity: contextInsight.severity || 'medium',
            evidence: {
              source: obsSummary?.badge || 'AI Insight + Wearable / FHIR',
              bp: currentBP,
              steps: '1,200',
              sleep_hours: '6h 40m'
            }
          }
        : null);

  const hasLocalEvents =
    (context?.healthEvents?.length || 0) > 0 ||
    context?.syncLogs?.some((s) => s.status === 'success') ||
    false ||
    (context?.bpHistory?.length || 0) > 0 ||
    (context?.glucoseHistory?.length || 0) > 0 ||
    homeCheckins.length > 0;
  const hasRecentEvents = context?.isDemoAccount
    ? homeDataStatus
      ? homeDataStatus === 'reassurance'
      : hasLocalEvents
    : hasLocalEvents;

  return (
    <View className="flex-1 bg-[#f2f2f7]">
      {/* Header Profile / Timezone translation */}
      <View className="w-full bg-white border-b border-neutral-100 pt-6 pb-5 px-6 space-y-3.5">
        <View className="flex-row items-center justify-between">
          <View>
            <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
              Coordinator Portal
            </Text>
            <Text className="text-2xl font-bold text-neutral-900 tracking-tight mt-0.5">
              {greeting}, {context?.coordinatorName?.split(' ')[0] || 'Coordinator'}
            </Text>
          </View>
          <View className="flex-row items-center gap-2">
            <TouchableOpacity
              onPress={onOpenNotifications}
              className="w-10 h-10 bg-neutral-100 rounded-full items-center justify-center relative active:scale-95"
            >
              <Bell size={18} color="#007aff" />
              {unreadCount > 0 && (
                <View className="absolute -top-0.5 -right-0.5 bg-[#ff3b30] min-w-[18px] h-[18px] px-1 rounded-full items-center justify-center border border-white">
                  <Text className="text-white text-[9px] font-bold">{unreadCount}</Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => onOpenQuickActions('menu')}
              className="w-10 h-10 bg-neutral-100 rounded-full items-center justify-center active:scale-95"
            >
              <Clock size={18} color="#007aff" />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <ScrollView
        className="flex-1 px-4 pt-4"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 112, gap: 20 }}
      >
        {/* Today's Attention Alert Section */}
        <View className="space-y-2">
          <Text className="text-xs font-bold text-neutral-400 uppercase tracking-wider pl-1">
            Today's Attention
          </Text>

          {unresolvedAlerts.length > 0 ? (
            <View className="space-y-3">
              {unresolvedAlerts.map((alertItem) => {
                const isCritical = alertItem.severity === 'critical';
                const isHigh = alertItem.severity === 'high';
                const borderColor = isCritical
                  ? 'border-[#ff3b30]'
                  : isHigh
                    ? 'border-[#ff9500]'
                    : 'border-[#007aff]';
                const isTriggered = alertItem.status === 'triggered';
                const isActing = actingAlertId === alertItem.id;

                return (
                  <View
                    key={alertItem.id}
                    className={`bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-3.5 border-l-4 ${borderColor}`}
                  >
                    <View className="flex-row justify-between items-start">
                      <View className="flex-row items-center gap-2">
                        <ShieldAlert
                          size={16}
                          color={isCritical ? '#ff3b30' : isHigh ? '#ff9500' : '#007aff'}
                        />
                        <Text className="text-xs font-bold text-neutral-800 uppercase tracking-wide">
                          {alertItem.type.replace(/_/g, ' ')}
                        </Text>
                      </View>
                      <View className="flex-row gap-1.5 items-center">
                        <View
                          className={`px-2.5 py-0.5 rounded-full ${
                            isTriggered ? 'bg-red-50' : 'bg-blue-50'
                          }`}
                        >
                          <Text
                            className={`text-[8px] font-bold uppercase ${
                              isTriggered ? 'text-[#ff3b30]' : 'text-[#007aff]'
                            }`}
                          >
                            {alertItem.status}
                          </Text>
                        </View>
                        <View className="bg-neutral-100 px-2 py-0.5 rounded-full">
                          <Text className="text-[8px] font-bold uppercase text-neutral-600">
                            {alertItem.severity}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <View className="space-y-1">
                      <Text className="text-sm font-bold text-neutral-900 leading-snug">
                        {alertItem.description}
                      </Text>
                      {alertItem.acknowledged_by ? (
                        <Text className="text-[10px] text-neutral-400 font-semibold">
                          Acknowledged by: {alertItem.acknowledged_by}
                        </Text>
                      ) : null}
                    </View>

                    <View className="flex-row gap-2 pt-1">
                      {isTriggered && (
                        <TouchableOpacity
                          onPress={() => handleAcknowledge(alertItem.id)}
                          disabled={isActing}
                          className="flex-1 bg-amber-500 py-2.5 rounded-xl items-center justify-center active:scale-95 flex-row gap-1"
                        >
                          {isActing && <ActivityIndicator size="small" color="#ffffff" />}
                          <Text className="text-white text-xs font-bold">Acknowledge</Text>
                        </TouchableOpacity>
                      )}

                      <TouchableOpacity
                        onPress={() => handleResolve(alertItem.id)}
                        disabled={isActing}
                        className="flex-1 bg-[#34c759] py-2.5 rounded-xl items-center justify-center active:scale-95 flex-row gap-1"
                      >
                        {isActing && <ActivityIndicator size="small" color="#ffffff" />}
                        <Text className="text-white text-xs font-bold">Resolve</Text>
                      </TouchableOpacity>
                    </View>

                    {alertItem.type === 'bp_spike' && (
                      <View className="pt-1 flex-row gap-2">
                        <TouchableOpacity
                          onPress={() => onViewVitalDetail('bp')}
                          className="flex-1 bg-neutral-100 py-2 rounded-xl items-center justify-center active:scale-95"
                        >
                          <Text className="text-neutral-700 text-[10px] font-bold">
                            Review Vitals
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => {
                            openWhatsApp({
                              phone: '9270756299',
                              text: WhatsAppTemplates.emergencyAlert(
                                context?.primaryParentName || 'Dad',
                                'Blood Pressure',
                                `${currentBP} mmHg`
                              )
                            });
                          }}
                          className="flex-1 bg-[#25D366] py-2 rounded-xl flex-row items-center justify-center gap-1.5 active:opacity-90"
                        >
                          <MessageCircle size={12} color="#ffffff" />
                          <Text className="text-white text-[10px] font-bold">WhatsApp Family</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>
          ) : currentScenario === 'parent-feeling-unwell' ? (
            /* Parent Feeling Unwell Urgent Card */
            <View className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-3.5 border-l-4 border-[#ff3b30]">
              <View className="flex-row justify-between items-start">
                <View className="flex-row items-center gap-2">
                  <AlertTriangle size={15} color="#ff3b30" />
                  <Text className="text-xs font-bold text-neutral-800">
                    Dad reported feeling unwell
                  </Text>
                </View>
                <View className="bg-red-50 px-2.5 py-0.5 rounded-full">
                  <Text className="text-[8px] font-bold text-[#ff3b30] uppercase">
                    Urgent Alert
                  </Text>
                </View>
              </View>

              <View className="space-y-1">
                <Text className="text-base font-bold text-neutral-900 tracking-tight">
                  Chest discomfort reported
                </Text>
                <Text className="text-xs text-neutral-500 leading-normal mt-0.5">
                  “Dad logged a check-in feeling Unwell: 'My chest feels uncomfortable.' (Today at
                  11:15 AM). Action advised.”
                </Text>
              </View>

              <View className="space-y-2 pt-1">
                {(() => {
                  const primaryContact =
                    context?.emergencyContacts?.find((c) => c.is_primary) ||
                    context?.emergencyContacts?.[0];
                  const caregiverFirstName = primaryContact?.name?.split(' ')[0] || 'Caregiver';
                  return (
                    <>
                      <TouchableOpacity
                        onPress={() =>
                          alert(
                            primaryContact?.phone
                              ? `Dialing ${primaryContact.name}: ${primaryContact.phone}`
                              : 'No emergency caregiver phone configured yet. Add one in Family Coordination.'
                          )
                        }
                        className="w-full bg-[#ff3b30] py-3 rounded-2xl items-center justify-center active:scale-95"
                      >
                        <Text className="text-white text-xs font-bold">
                          📞 Call {primaryContact ? primaryContact.name : 'Caregiver'}
                        </Text>
                      </TouchableOpacity>

                      <View className="flex-row gap-2">
                        <TouchableOpacity
                          onPress={() =>
                            router.push(`/parent/${dad?.id || 'dad'}/summary` as any)
                          }
                          className="flex-1 bg-neutral-100 py-3 rounded-2xl items-center justify-center active:scale-95"
                        >
                          <Text className="text-neutral-700 text-[10px] font-bold">
                            Emergency Summary
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          onPress={() => router.push('/family-chat')}
                          className="flex-1 bg-neutral-100 py-3 rounded-2xl items-center justify-center active:scale-95"
                        >
                          <Text className="text-neutral-700 text-[10px] font-bold">
                            Message {caregiverFirstName}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </>
                  );
                })()}
              </View>
            </View>
          ) : activeGuardianMoment ? (
            /* Guardian Moment Alert Card (COORD-003: Prominent, Actionable & Cites Underlying Data) */
            <View className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-3 border-l-4 border-[#ff9500]">
              <View className="flex-row justify-between items-start">
                <View className="flex-row items-center gap-2">
                  <AlertTriangle size={15} color="#ff9500" />
                  <Text className="text-xs font-bold text-neutral-800">
                    Something changed with{' '}
                    {activeGuardianMoment.subject_name || primaryParentFirstName}
                  </Text>
                </View>
                <View className="bg-orange-50 px-2.5 py-0.5 rounded-full">
                  <Text className="text-[8px] font-bold text-[#ff9500] uppercase">
                    Guardian Moment
                  </Text>
                </View>
              </View>

              <View className="space-y-1.5">
                <Text className="text-base font-bold text-neutral-900 tracking-tight">
                  {activeGuardianMoment.title}
                </Text>
                <Text className="text-xs text-neutral-500 leading-normal mt-0.5">
                  {activeGuardianMoment.summary}
                </Text>
                {activeGuardianMoment.evidence && (
                  <View className="mt-1.5 bg-amber-50/70 border border-amber-200/80 rounded-xl px-3 py-2">
                    <Text className="text-[10px] font-bold text-amber-800 uppercase tracking-wider">
                      Cited Data ({activeGuardianMoment.evidence.source || 'Wearable / FHIR'})
                    </Text>
                    <Text className="text-[11px] font-semibold text-amber-900 mt-0.5">
                      {[
                        activeGuardianMoment.evidence.steps !== undefined
                          ? `Steps: ${activeGuardianMoment.evidence.steps}`
                          : null,
                        activeGuardianMoment.evidence.bp
                          ? `BP: ${activeGuardianMoment.evidence.bp}`
                          : null,
                        activeGuardianMoment.evidence.sleep_hours !== undefined
                          ? `Sleep: ${activeGuardianMoment.evidence.sleep_hours}`
                          : null,
                        activeGuardianMoment.evidence.heart_rate
                          ? `HR: ${activeGuardianMoment.evidence.heart_rate} bpm`
                          : null
                      ]
                        .filter(Boolean)
                        .join('  •  ')}
                    </Text>
                  </View>
                )}
              </View>

              <View className="space-y-2 pt-1">
                <TouchableOpacity
                  onPress={onCheckInWithDad}
                  className="w-full bg-[#ff9500] py-3 rounded-2xl items-center justify-center active:scale-95"
                >
                  <Text className="text-white text-xs font-bold uppercase tracking-wider">
                    Check in with {activeGuardianMoment.subject_name || primaryParentFirstName}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    openWhatsApp({
                      phone: dad?.phone || (context?.isDemoAccount ? '9270756299' : ''),
                      text: WhatsAppTemplates.checkInRequest(
                        activeGuardianMoment.subject_name || context?.primaryParentName || 'Dad'
                      )
                    });
                  }}
                  className="w-full bg-[#25D366] py-2.5 rounded-2xl flex-row items-center justify-center gap-2 active:opacity-90"
                >
                  <MessageCircle size={14} color="#ffffff" />
                  <Text className="text-white text-xs font-bold uppercase tracking-wider">
                    WhatsApp {activeGuardianMoment.subject_name || primaryParentFirstName}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={onViewTransparency}
                  className="w-full bg-neutral-50 py-3 rounded-2xl items-center justify-center border border-neutral-100 active:scale-95"
                >
                  <Text className="text-neutral-600 text-xs font-semibold">
                    Review Activity Trend & Evidence
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : needsAttention ? (
            /* Traditional BP Alert Card */
            <View className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-3.5 border-l-4 border-[#ff3b30]">
              <View className="flex-row justify-between items-start">
                <View className="flex-row items-center gap-2">
                  <AlertTriangle size={15} color="#ff3b30" />
                  <Text className="text-xs font-bold text-neutral-800">Vitals threshold alert</Text>
                </View>
                <View className="bg-red-50 px-2.5 py-0.5 rounded-full">
                  <Text className="text-[8px] font-bold text-[#ff3b30] uppercase">Attention</Text>
                </View>
              </View>

              <View className="space-y-1">
                <Text className="text-base font-bold text-neutral-900 tracking-tight">
                  Blood pressure is {currentBP} mmHg
                </Text>
                <Text className="text-xs text-neutral-500 leading-normal">
                  “His recent readings have been above his usual range.”
                </Text>
              </View>

              <TouchableOpacity
                onPress={() => onViewVitalDetail('bp')}
                className="w-full bg-[#ff3b30] py-3 rounded-2xl items-center justify-center active:scale-95"
              >
                <Text className="text-white text-xs font-bold uppercase tracking-wider">
                  Review Vitals
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => {
                  openWhatsApp({
                    phone: dad?.phone || (context?.isDemoAccount ? '9270756299' : ''),
                    text: WhatsAppTemplates.emergencyAlert(
                      context?.primaryParentName || 'Dad',
                      'Blood Pressure',
                      `${currentBP} mmHg`
                    )
                  });
                }}
                className="w-full bg-[#25D366] py-2.5 rounded-2xl flex-row items-center justify-center gap-2 active:opacity-90"
              >
                <MessageCircle size={14} color="#ffffff" />
                <Text className="text-white text-xs font-bold uppercase tracking-wider">
                  Notify Family via WhatsApp
                </Text>
              </TouchableOpacity>
            </View>
          ) : parentMembers.length === 0 ? (
            /* New Account Onboarding / Empty State Card */
            <View className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-3 border-l-4 border-[#007aff]">
              <View className="flex-row items-center gap-2">
                <Sparkles size={15} color="#007aff" />
                <Text className="text-xs font-bold text-[#007aff]">Ready to Get Started</Text>
              </View>
              <View className="space-y-1">
                <Text className="text-sm font-bold text-neutral-900">
                  Connect your parents to start monitoring.
                </Text>
                <Text className="text-xs text-neutral-500 leading-normal">
                  Add your father or mother's profile in India to track vitals, medications, and
                  WhatsApp check-ins.
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => router.push('/(coordinator)/parents')}
                activeOpacity={0.85}
                className="bg-[#007aff] py-2.5 px-4 rounded-xl self-start"
              >
                <Text className="text-white text-xs font-bold">+ Add Your First Parent</Text>
              </TouchableOpacity>
            </View>
          ) : (
            /* Anxiety-reducing Calming Reassurance / No-Recent-Events Card (COORD-002) */
            <View className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-3 border-l-4 border-[#34c759]">
              <View className="flex-row items-center gap-2">
                <CheckCircle2 size={15} color="#34c759" />
                <Text className="text-xs font-bold text-[#34c759]">
                  {hasRecentEvents ? 'All Statuses Optimal' : 'No Recent Events'}
                </Text>
              </View>

              <View className="space-y-1">
                <Text className="text-sm font-bold text-neutral-900">
                  “Nothing needs your attention right now.”
                </Text>
                <Text className="text-xs text-neutral-400 leading-normal">
                  {hasRecentEvents
                    ? `${parentMembers.map((p) => p.name.split(' ')[0]).join(' and ')}'s recent information looks consistent with their usual patterns.`
                    : `No recent health events, check-ins, or alerts recorded for ${parentMembers.map((p) => p.name.split(' ')[0]).join(' and ')} yet.`}
                </Text>
              </View>

              <View className="pt-2 border-t border-neutral-100 flex-row items-center justify-between">
                <Text className="text-[9px] font-bold text-neutral-400">
                  {hasRecentEvents
                    ? 'Connected devices synced'
                    : 'Awaiting first check-in or wearable sync'}
                </Text>
                <Text className="text-[9px] font-bold text-neutral-400">
                  {hasRecentEvents ? 'Last updated: Just now' : 'No active alerts'}
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* Parents Profiles Focus Switcher */}
        {parentMembers.length > 0 && (
          <View className="space-y-2">
            <View className="flex-row items-center justify-between px-1">
              <Text className="text-xs font-bold text-neutral-400 uppercase tracking-wider">
                Family Members
              </Text>
              <TouchableOpacity onPress={() => router.push('/(coordinator)/parents')}>
                <Text className="text-xs font-bold text-[#007aff]">+ Add Parent</Text>
              </TouchableOpacity>
            </View>
            <View className="space-y-2">
              {parentMembers.map((person) => (
                <TouchableOpacity
                  key={person.id}
                  onPress={() => {
                    context?.setCurrentPersonId(person.id);
                    router.push(`/(coordinator)/parent/${person.id}`);
                  }}
                  className="bg-white rounded-2xl p-4 flex-row items-center justify-between shadow-sm shadow-neutral-100 active:scale-98"
                >
                  <View className="flex-row items-center gap-3.5">
                    <Image
                      source={{
                        uri:
                          person.avatarUrl ||
                          'https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&q=80&w=256'
                      }}
                      className="w-10 h-10 rounded-full"
                    />
                    <View className="space-y-0.5">
                      <Text className="text-sm font-bold text-neutral-900">{person.name}</Text>
                      {(() => {
                        const hasParentActivity =
                          context?.isDemoAccount ||
                          Boolean(person.lastCheckIn) ||
                          Boolean(person.wellbeingStatus) ||
                          context?.medications?.some(
                            (m) =>
                              m.personId === person.id || m.personId === person.backendSubjectId
                          ) ||
                          false;
                        const statusColorClass =
                          person.wellbeingStatus === 'attention'
                            ? 'text-[#ff3b30]'
                            : hasParentActivity
                              ? 'text-[#34c759]'
                              : 'text-neutral-500';
                        const statusLabel = !hasParentActivity
                          ? 'Setup pending'
                          : person.wellbeingStatus === 'attention'
                            ? 'Needs attention'
                            : 'Doing well • Vitals stable';
                        return (
                          <Text className={`text-[10px] font-semibold ${statusColorClass}`}>
                            {statusLabel}
                            {person.city ? ` • ${person.city}` : ''}
                          </Text>
                        );
                      })()}
                    </View>
                  </View>
                  <ChevronRight size={16} color="#8e8e93" />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* Today's Care Checklist */}
        {people.length > 0 && (
          <>
            <View className="space-y-2">
              <Text className="text-xs font-bold text-neutral-400 uppercase tracking-wider pl-1">
                Today's Care tasks
              </Text>

              <View className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-4">
                {/* Meds task (COORD-004: Medication status & next action on Home) */}
                {(() => {
                  const dbPendingMed =
                    homeMedications.find((m) => m.status === 'pending' || m.status === 'missed') ||
                    homeMedications[0];
                  const ctxPendingMed =
                    context?.medications?.find(
                      (m) => m.status === 'upcoming' || m.status === 'missed'
                    ) || context?.medications?.[0];
                  if (!dbPendingMed && !ctxPendingMed && !context?.isDemoAccount) {
                    return (
                      <View className="flex-row items-center justify-between">
                        <View className="flex-row items-center gap-3 flex-1 pr-2">
                          <View className="w-8 h-8 rounded-full bg-[#eff6ff] items-center justify-center shrink-0">
                            <Pill size={14} color="#007aff" />
                          </View>
                          <View className="flex-1">
                            <Text className="text-xs font-bold text-neutral-800">
                              Medication ({primaryParentFirstName})
                            </Text>
                            <Text className="text-[10px] text-neutral-400 font-semibold">
                              No prescriptions added yet
                            </Text>
                          </View>
                        </View>
                        <TouchableOpacity
                          onPress={() => onOpenQuickActions('add_med')}
                          className="bg-blue-50 px-3 py-1.5 rounded-lg"
                        >
                          <Text className="text-[10px] font-bold text-[#007aff]">+ Add</Text>
                        </TouchableOpacity>
                      </View>
                    );
                  }
                  const medBaseName =
                    dbPendingMed?.medication_name || ctxPendingMed?.name || 'Atorvastatin';
                  const medDose = dbPendingMed?.dose || ctxPendingMed?.dose || '20mg';
                  const medName = `${medBaseName}${medDose ? ` ${medDose}` : ''}`;
                  const medSchedule =
                    dbPendingMed?.scheduled_time ||
                    ctxPendingMed?.scheduledTime ||
                    'Evening dosage';
                  const medStatus = dbPendingMed
                    ? dbPendingMed.status
                    : ctxPendingMed
                      ? ctxPendingMed.status
                      : isAtorvastatinTaken
                        ? 'taken'
                        : 'pending';
                  const isMedTaken = medStatus === 'taken';
                  const isMedMissed = medStatus === 'missed';

                  return (
                    <View className="space-y-2.5">
                      <View className="flex-row items-start gap-3">
                        <View className="w-8 h-8 rounded-full bg-[#eff6ff] items-center justify-center shrink-0">
                          <Pill size={14} color="#007aff" />
                        </View>
                        <View className="flex-1 space-y-0.5">
                          <Text className="text-xs font-bold text-neutral-800">
                            Medication ({primaryParentFirstName})
                          </Text>
                          <Text className="text-[10px] text-neutral-500 font-semibold">
                            {medName} • {medSchedule}
                          </Text>
                        </View>
                        <View
                          className={`px-2.5 py-0.5 rounded-full ${
                            isMedTaken
                              ? 'bg-emerald-50'
                              : isMedMissed
                                ? 'bg-red-50'
                                : 'bg-orange-50'
                          }`}
                        >
                          <Text
                            className={`text-[8px] font-bold uppercase ${
                              isMedTaken
                                ? 'text-[#34c759]'
                                : isMedMissed
                                  ? 'text-[#ff3b30]'
                                  : 'text-[#ff9500]'
                            }`}
                          >
                            {isMedTaken ? 'Taken' : isMedMissed ? 'Due / Missed' : 'Due Today'}
                          </Text>
                        </View>
                      </View>

                      {!isMedTaken && (
                        <View className="flex-row gap-2 pl-11">
                          <TouchableOpacity
                            onPress={() => {
                              if (ctxPendingMed && context?.sendMedicationReminder) {
                                context.sendMedicationReminder(ctxPendingMed.id);
                              } else {
                                onRemindDad();
                              }
                            }}
                            className="bg-[#007aff] px-3 py-1.5 rounded-lg active:scale-95"
                          >
                            <Text className="text-white text-[10px] font-bold">
                              Remind {primaryParentFirstName}
                            </Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            onPress={() => {
                              openWhatsApp({
                                phone: '9270756299',
                                text: WhatsAppTemplates.medicationReminder(
                                  primaryParentFirstName,
                                  medBaseName,
                                  medDose,
                                  medSchedule
                                )
                              });
                            }}
                            className="bg-[#25D366] px-3 py-1.5 rounded-lg active:opacity-90"
                          >
                            <Text className="text-white text-[10px] font-bold">WhatsApp</Text>
                          </TouchableOpacity>

                          <TouchableOpacity
                            onPress={onViewMedication}
                            className="bg-neutral-100 px-3 py-1.5 rounded-lg active:scale-95"
                          >
                            <Text className="text-neutral-700 text-[10px] font-bold">
                              Care Plan
                            </Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  );
                })()}

                {/* Appointment task (COORD-005: Local parent time & timezone context) */}
                {(() => {
                  const dbAppt = homeAppointments[0];
                  const ctxAppt = context?.appointments?.[0];
                  if (!dbAppt && !ctxAppt && !context?.isDemoAccount) {
                    return (
                      <View className="flex-row items-center justify-between border-t border-neutral-100 pt-3.5">
                        <View className="flex-row items-center gap-3 flex-1 pr-2">
                          <View className="w-8 h-8 rounded-full bg-rose-50 items-center justify-center shrink-0">
                            <Calendar size={14} color="#ff3b30" />
                          </View>
                          <View className="flex-1">
                            <Text className="text-xs font-bold text-neutral-800">Appointment</Text>
                            <Text className="text-[10px] text-neutral-400 font-semibold">
                              No upcoming appointments scheduled
                            </Text>
                          </View>
                        </View>
                        <TouchableOpacity
                          onPress={() => onOpenQuickActions('add_appt')}
                          className="bg-blue-50 px-3 py-1.5 rounded-lg"
                        >
                          <Text className="text-[10px] font-bold text-[#007aff]">+ Add</Text>
                        </TouchableOpacity>
                      </View>
                    );
                  }
                  const apptTitle =
                    dbAppt?.title ||
                    (ctxAppt
                      ? `${ctxAppt.specialty} (${ctxAppt.doctorName})`
                      : 'Cardiology Video Visit');
                  const apptTimeZone =
                    dbAppt?.subject_timezone ||
                    dad?.timezone ||
                    getTimezoneForLocation(
                      dbAppt?.subject_city || dad?.city,
                      dad?.country || 'India'
                    );
                  const apptCity = dbAppt?.subject_city || dad?.city || 'Chennai';
                  const parentZoneAbbr = getTimezoneAbbreviation(now, apptTimeZone) || 'IST';
                  const coordZoneAbbr = getTimezoneAbbreviation(now, coordinatorTz) || 'Local';

                  let parentTimeLabel =
                    currentScenario === 'upcoming-appointment'
                      ? `Tomorrow 4:00 PM ${parentZoneAbbr}`
                      : `Tomorrow 10:30 AM ${parentZoneAbbr}`;
                  let coordTimeLabel: string | null = null;

                  if (dbAppt?.scheduled_at) {
                    const apptDate = new Date(dbAppt.scheduled_at);
                    if (!Number.isNaN(apptDate.getTime())) {
                      const formattedParent = formatTimeForParent(
                        dbAppt.scheduled_at,
                        apptTimeZone
                      );
                      const dateLabel = apptDate.toLocaleDateString('en-US', {
                        timeZone: apptTimeZone,
                        month: 'short',
                        day: 'numeric'
                      });
                      parentTimeLabel = `${dateLabel}, ${formattedParent} ${parentZoneAbbr}`;
                      if (coordinatorTz !== apptTimeZone) {
                        const formattedCoord = formatTimeForParent(
                          dbAppt.scheduled_at,
                          coordinatorTz
                        );
                        coordTimeLabel = `Your time: ${formattedCoord} ${coordZoneAbbr}`;
                      }
                    }
                  } else if (ctxAppt?.date || ctxAppt?.time) {
                    parentTimeLabel = `${[ctxAppt.date, ctxAppt.time].filter(Boolean).join(', ')} ${parentZoneAbbr}`;
                  }

                  return (
                    <View className="flex-row items-start gap-3 border-t border-neutral-100 pt-3.5">
                      <View className="w-8 h-8 rounded-full bg-rose-50 items-center justify-center shrink-0">
                        <Calendar size={14} color="#ff3b30" />
                      </View>
                      <View className="flex-1 space-y-0.5">
                        <Text className="text-xs font-bold text-neutral-800">Appointment</Text>
                        <Text className="text-[10px] text-neutral-600 font-semibold">
                          {apptTitle} • {parentTimeLabel}
                        </Text>
                        <Text className="text-[10px] text-[#007aff] font-semibold">
                          Parent local time ({apptCity}, {apptTimeZone})
                          {coordTimeLabel ? ` • ${coordTimeLabel}` : ''}
                        </Text>
                        {(currentScenario === 'upcoming-appointment' ||
                          Boolean(dbAppt || ctxAppt)) && (
                          <TouchableOpacity
                            onPress={() => router.push(`/parent/${dad?.id || 'dad'}/prepare`)}
                            className="bg-[#007aff] px-3.5 py-2 rounded-xl self-start mt-2 active:scale-95"
                          >
                            <Text className="text-white text-[10px] font-bold uppercase">
                              Prepare for appointment
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                      <View className="bg-blue-50 px-2 py-0.5 rounded-full">
                        <Text className="text-[8px] font-bold text-[#007aff] uppercase">
                          Scheduled
                        </Text>
                      </View>
                    </View>
                  );
                })()}

                {/* Care Task item */}
                {(() => {
                  const activeTask = context?.careTasks?.[0];
                  if (!activeTask && !context?.isDemoAccount) {
                    return (
                      <View className="flex-row items-center justify-between border-t border-neutral-100 pt-3.5">
                        <View className="flex-row items-center gap-3 flex-1 pr-2">
                          <View className="w-8 h-8 rounded-full bg-emerald-50 items-center justify-center shrink-0">
                            <Activity size={14} color="#34c759" />
                          </View>
                          <View className="flex-1">
                            <Text className="text-xs font-bold text-neutral-800">Care task</Text>
                            <Text className="text-[10px] text-neutral-400 font-semibold">
                              No care tasks assigned yet
                            </Text>
                          </View>
                        </View>
                        <TouchableOpacity
                          onPress={() => router.push('/(coordinator)/care')}
                          className="bg-emerald-50 px-3 py-1.5 rounded-lg"
                        >
                          <Text className="text-[10px] font-bold text-[#34c759]">Open Care</Text>
                        </TouchableOpacity>
                      </View>
                    );
                  }
                  return (
                    <View className="flex-row items-start gap-3 border-t border-neutral-100 pt-3.5">
                      <View className="w-8 h-8 rounded-full bg-emerald-50 items-center justify-center shrink-0">
                        <Activity size={14} color="#34c759" />
                      </View>
                      <View className="flex-1 space-y-0.5">
                        <Text className="text-xs font-bold text-neutral-800">Care task</Text>
                        <Text className="text-[10px] text-neutral-400 font-semibold">
                          {activeTask?.title || 'Verify afternoon hydration checklist'}
                        </Text>
                      </View>
                      <View className="bg-emerald-50 px-2 py-0.5 rounded-full">
                        <Text className="text-[8px] font-bold text-[#34c759] uppercase">
                          {activeTask?.assignedTo || 'Suresh'}
                        </Text>
                      </View>
                    </View>
                  );
                })()}
              </View>
            </View>

            {/* Recent Updates History Log */}
            <View className="space-y-2">
              <Text className="text-xs font-bold text-neutral-400 uppercase tracking-wider pl-1">
                Recent updates
              </Text>

              <View className="bg-white rounded-2xl p-5 shadow-sm shadow-neutral-100 space-y-4">
                {/* Update 1: Parent Checked In */}
                <View className="space-y-3">
                  <View className="flex-row justify-between items-start">
                    <View className="flex-row items-center gap-2">
                      <View className="w-1.5 h-1.5 rounded-full bg-[#007aff] shrink-0" />
                      <Text className="text-xs font-bold text-neutral-850">
                        {primaryParentFirstName} checked in
                      </Text>
                    </View>
                    <Text className="text-[10px] text-neutral-400 font-bold uppercase">
                      {homeCheckins[0]?.recorded_at
                        ? formatTimeForCoordinator(
                            homeCheckins[0].recorded_at,
                            primaryParentFirstName,
                            dad?.city || 'Chennai',
                            coordinatorTz
                          )
                        : 'No check-in yet'}
                    </Text>
                  </View>

                  <View className="bg-neutral-50 p-3 rounded-xl border border-neutral-100 space-y-1">
                    <Text className="text-xs text-neutral-700">
                      Feeling:{' '}
                      <Text className="font-bold text-[#34c759]">
                        {homeCheckins[0]?.feeling === 'okay'
                          ? 'Okay'
                          : homeCheckins[0]?.feeling === 'not_well'
                            ? 'Not well'
                            : homeCheckins[0]?.feeling === 'good'
                              ? 'Good'
                              : feelingText}
                      </Text>
                    </Text>
                    {homeCheckins[0]?.recorded_at && coordinatorTz !== parentTz ? (
                      <Text className="text-[10px] text-[#007aff] font-semibold">
                        Parent local time:{' '}
                        {formatTimeForParent(homeCheckins[0].recorded_at, parentTz)}{' '}
                        {getTimezoneAbbreviation(new Date(homeCheckins[0].recorded_at), parentTz)} (
                        {parentTz})
                      </Text>
                    ) : null}
                    {homeCheckins[0]?.note ? (
                      <Text className="text-xs text-neutral-500">
                        Context: {homeCheckins[0].note}
                      </Text>
                    ) : null}
                  </View>

                  <View className="flex-row gap-2.5 pt-0.5">
                    <TouchableOpacity
                      onPress={onOpenCheckIn}
                      className="flex-1 bg-[#eff6ff] py-2 rounded-xl items-center justify-center active:scale-95"
                    >
                      <Text className="text-[10px] font-bold text-[#007aff] uppercase">
                        Call {primaryParentFirstName}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => router.push('/ask')}
                      className="flex-1 bg-[#eff6ff] py-2 rounded-xl items-center justify-center active:scale-95"
                    >
                      <Text className="text-[10px] font-bold text-[#007aff] uppercase">
                        Message {primaryParentFirstName}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => router.push('/records')}
                      className="flex-1 bg-[#eff6ff] py-2 rounded-xl items-center justify-center active:scale-95"
                    >
                      <Text className="text-[10px] font-bold text-[#007aff] uppercase">
                        History
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Update 2 & 3: Demo-only placeholders, or live uploaded doc / completed task */}
                {context?.documents &&
                context.documents.length > 0 &&
                (context.isDemoAccount ||
                  !['doc-1', 'doc-2', 'doc-3'].includes(context.documents[0].id)) ? (
                  <View className="flex-row items-start gap-3 border-t border-neutral-100 pt-3.5">
                    <View className="w-1.5 h-1.5 rounded-full bg-[#34c759] mt-1.5 shrink-0" />
                    <View className="flex-1 space-y-0.5">
                      <Text className="text-xs font-bold text-neutral-850">Document uploaded</Text>
                      <Text className="text-[10px] text-neutral-400 font-semibold">
                        {context.documents[0].name} • {context.documents[0].date}
                      </Text>
                    </View>
                  </View>
                ) : context?.isDemoAccount ? (
                  <View className="flex-row items-start gap-3 border-t border-neutral-100 pt-3.5">
                    <View className="w-1.5 h-1.5 rounded-full bg-[#34c759] mt-1.5 shrink-0" />
                    <View className="flex-1 space-y-0.5">
                      <Text className="text-xs font-bold text-neutral-850">
                        Mom uploaded report
                      </Text>
                      <Text className="text-[10px] text-neutral-400 font-semibold">
                        Fasting metabolic profile panel uploaded • Yesterday
                      </Text>
                    </View>
                  </View>
                ) : null}

                {context?.isDemoAccount && (
                  <View className="flex-row items-start gap-3 border-t border-neutral-100 pt-3.5">
                    <View className="w-1.5 h-1.5 rounded-full bg-[#ff9500] mt-1.5 shrink-0" />
                    <View className="flex-1 space-y-0.5">
                      <Text className="text-xs font-bold text-neutral-850">
                        Caregiver confirmed appointment
                      </Text>
                      <Text className="text-[10px] text-neutral-400 font-semibold">
                        Suresh Kumar verified hydration &amp; indoor walking path • Today
                      </Text>
                    </View>
                  </View>
                )}
              </View>
            </View>
          </>
        )}

        {/* Quick Actions Action Grid (only when at least one parent exists) */}
        {parentMembers.length > 0 && (
          <View className="space-y-2">
            <Text className="text-xs font-bold text-neutral-400 uppercase tracking-wider pl-1">
              Quick Actions
            </Text>

            <View className="flex-row flex-wrap gap-2.5">
              {/* Ask AI */}
              <TouchableOpacity
                onPress={onTalkToDoctor}
                className="bg-white rounded-2xl p-4 items-center justify-center flex-1 min-w-[130px] shadow-sm shadow-neutral-100 active:scale-95 space-y-1.5"
              >
                <Sparkles size={16} color="#af52de" />
                <Text className="text-xs font-bold text-neutral-800 text-center">Ask AI</Text>
              </TouchableOpacity>

              {/* Upload report */}
              <TouchableOpacity
                onPress={() => onOpenQuickActions('menu')}
                className="bg-white rounded-2xl p-4 items-center justify-center flex-1 min-w-[130px] shadow-sm shadow-neutral-100 active:scale-95 space-y-1.5"
              >
                <Upload size={16} color="#34c759" />
                <Text className="text-xs font-bold text-neutral-800 text-center">Upload Lab</Text>
              </TouchableOpacity>

              {/* Add Appt */}
              <TouchableOpacity
                onPress={() => onOpenQuickActions('add_appt')}
                className="bg-white rounded-2xl p-4 items-center justify-center flex-1 min-w-[130px] shadow-sm shadow-neutral-100 active:scale-95 space-y-1.5"
              >
                <Calendar size={16} color="#ff3b30" />
                <Text className="text-xs font-bold text-neutral-800 text-center">Add Appt</Text>
              </TouchableOpacity>

              {/* Add Med */}
              <TouchableOpacity
                onPress={() => onOpenQuickActions('add_med')}
                className="bg-white rounded-2xl p-4 items-center justify-center flex-1 min-w-[130px] shadow-sm shadow-neutral-100 active:scale-95 space-y-1.5"
              >
                <Pill size={16} color="#ff9500" />
                <Text className="text-xs font-bold text-neutral-800 text-center">Add Med</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
};
