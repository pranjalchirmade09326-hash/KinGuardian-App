import { useContext, useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { AppContext } from '../../../../src/store/AppContext';
import { DeviceFrame } from '../../../../src/components/DeviceFrame';
import { SimulatorControls } from '../../../../src/components/SimulatorControls';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  TrendingUp,
  ShieldCheck,
  Moon,
  Scale,
  Sparkles,
  ShieldAlert
} from 'lucide-react-native';
import { apiClient } from '../../../../src/services/api-client/client';

export default function AppointmentPrepareRoute() {
  const context = useContext(AppContext);
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [loading, setLoading] = useState(false);
  const [consentDenied, setConsentDenied] = useState(false);
  const [fhirUnavailable, setFhirUnavailable] = useState(false);
  const [summaryData, setSummaryData] = useState<{
    granted_scope?: any;
    medications?: any[];
    checkins?: any[];
    vitals?: any;
  } | null>(null);
  const [generatingPrep, setGeneratingPrep] = useState(false);
  const [aiPrep, setAiPrep] = useState<{
    trends: string[];
    meds: string[];
    labs: string[];
    symptoms_checkins: string[];
    questions: string[];
  } | null>(null);

  const personId = id || 'dad';
  const matchedPerson = context?.people.find((p) => p.id === personId) || context?.people[0];
  const targetSubjectId = matchedPerson?.backendSubjectId;

  useEffect(() => {
    let active = true;
    if (!targetSubjectId) return;
    setLoading(true);
    setConsentDenied(false);
    setFhirUnavailable(false);
    Promise.all([
      apiClient.subjects.getSummary(context?.activeFamilyId || '', targetSubjectId),
      apiClient.subjects.getFhirAppointments(targetSubjectId)
    ])
      .then(([sumRes]) => {
        if (!active) return;
        if (sumRes?.data) setSummaryData(sumRes.data);
      })
      .catch((err: any) => {
        if (!active) return;
        if (err?.status === 403) {
          setConsentDenied(true);
        } else {
          setFhirUnavailable(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [targetSubjectId, context?.activeFamilyId]);

  if (!context) return null;

  const parentLabel =
    matchedPerson?.name?.split(' ')[0] ||
    (personId === 'mom' ? context.secondaryParentName : context.primaryParentName);
  const parentCity = matchedPerson?.city || 'Chennai';

  const medsList =
    summaryData?.medications || context.medications.filter((m) => m.personId === personId);
  const takenCount = medsList.filter((m: any) => m.status === 'taken').length;
  const adherencePct = medsList.length > 0 ? Math.round((takenCount / medsList.length) * 100) : 92;
  const latestCheckin = summaryData?.checkins?.[0];

  const mockQuestions = aiPrep?.questions || [
    `Should we adjust ${parentLabel}'s afternoon diuretic timing on days when ${parentCity} heat peaks above 38°C?`,
    `How does ${parentLabel}'s recent activity trend correlate with BP (${context.currentBP})?`,
    'Are there any specific electrolyte or hydration benchmarks we need to track given his stable weight?'
  ];

  const handleGeneratePrep = async () => {
    setGeneratingPrep(true);
    try {
      const res = await apiClient.ai.generateAppointmentPrep({
        subject_id: targetSubjectId,
        patient_name: parentLabel,
        current_bp: context.currentBP,
        city: parentCity
      });
      if (res?.data) {
        setAiPrep(res.data);
        context.showToast('Structured AI appointment preparation generated.');
      }
    } catch {
      setAiPrep({
        trends: [`Blood Pressure: ${context.currentBP}`, 'Steps: 35% decline during peak heat'],
        meds: medsList.map((m: any) => `${m.name || m.medication_name} (${m.status})`),
        labs: ['HbA1c 6.4% (Fasting Metabolic Panel)', 'Lipid Profile — LDL 108 mg/dL'],
        symptoms_checkins: [
          latestCheckin
            ? `Feeling ${latestCheckin.feeling}: ${latestCheckin.note || 'No extra note'}`
            : 'Latest check-in: Good'
        ],
        questions: mockQuestions
      });
      context.showToast('Appointment preparation compiled from local clinical context.');
    } finally {
      setGeneratingPrep(false);
    }
  };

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
            <Text className="text-lg font-black text-[#121c2a]">
              Prepare for {parentLabel}'s appointment
            </Text>
            <Text className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
              Cardiology Consultation Prep
            </Text>
          </View>
        </View>

        <ScrollView className="flex-1 px-6 pt-5 space-y-6">
          {!context.consentApproved || consentDenied ? (
            <View className="bg-rose-50 border border-rose-200 rounded-3xl p-6 space-y-2">
              <View className="flex-row items-center gap-2">
                <ShieldAlert size={18} color="#be123c" />
                <Text className="text-xs font-black text-rose-700 uppercase tracking-wider">
                  Access Restricted (Consent Required)
                </Text>
              </View>
              <Text className="text-xs text-rose-900 font-semibold leading-relaxed">
                Authorized clinical context is currently unavailable because parent consent is
                revoked or expired.
              </Text>
            </View>
          ) : fhirUnavailable ? (
            <View className="bg-amber-50 border border-amber-200 rounded-3xl p-6 space-y-2.5">
              <View className="flex-row items-center gap-2">
                <ShieldAlert size={18} color="#b45309" />
                <Text className="text-xs font-black text-amber-800 uppercase tracking-wider">
                  FHIR Clinical Data Temporarily Unavailable
                </Text>
              </View>
              <Text className="text-xs text-amber-900 font-semibold leading-relaxed">
                Live FHIR health records could not be reached right now. Cached or stale readings
                are hidden so outdated data is not presented as current. Please retry shortly.
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setFhirUnavailable(false);
                  if (targetSubjectId) {
                    setLoading(true);
                    apiClient.subjects
                      .getSummary(context.activeFamilyId || '', targetSubjectId)
                      .then((res) => {
                        if (res?.data) setSummaryData(res.data);
                      })
                      .catch(() => setFhirUnavailable(true))
                      .finally(() => setLoading(false));
                  }
                }}
                className="bg-amber-600 py-2.5 px-4 rounded-xl self-start mt-1"
              >
                <Text className="text-white text-xs font-bold">Retry FHIR Sync</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              {loading && (
                <View className="py-4 items-center">
                  <ActivityIndicator color="#2a14b4" />
                </View>
              )}
              {/* Since Last Appointment Stats Grid */}
              <View className="space-y-3">
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-black uppercase text-slate-400 tracking-wider">
                    Authorized clinical context
                  </Text>
                  <View className="bg-emerald-50 px-2.5 py-0.5 rounded-full">
                    <Text className="text-[9px] font-bold text-emerald-700 uppercase">
                      Consent Active
                    </Text>
                  </View>
                </View>

                <View className="bg-white border border-[#e2dfd9] rounded-3xl p-5 shadow-sm space-y-4">
                  {/* BP Spike */}
                  <View className="flex-row items-center justify-between border-b border-slate-50 pb-3">
                    <View className="flex-row items-center gap-3">
                      <View className="w-8 h-8 rounded-full bg-rose-50 items-center justify-center">
                        <TrendingUp size={14} color="#ba1a1a" />
                      </View>
                      <Text className="text-xs font-bold text-slate-800">Blood pressure</Text>
                    </View>
                    <Text className="text-xs font-black text-[#ba1a1a]">{context.currentBP}</Text>
                  </View>

                  {/* Med Adherence */}
                  <View className="flex-row items-center justify-between border-b border-slate-50 pb-3">
                    <View className="flex-row items-center gap-3">
                      <View className="w-8 h-8 rounded-full bg-[#f4effc] items-center justify-center">
                        <ShieldCheck size={14} color="#2a14b4" />
                      </View>
                      <Text className="text-xs font-bold text-slate-800">Medication adherence</Text>
                    </View>
                    <Text className="text-xs font-black text-slate-700">
                      {adherencePct}% ({medsList.length} meds)
                    </Text>
                  </View>

                  {/* Recent Check-in */}
                  <View className="flex-row items-center justify-between border-b border-slate-50 pb-3">
                    <View className="flex-row items-center gap-3">
                      <View className="w-8 h-8 rounded-full bg-emerald-50 items-center justify-center">
                        <Scale size={14} color="#059669" />
                      </View>
                      <Text className="text-xs font-bold text-slate-800">Latest check-in</Text>
                    </View>
                    <Text className="text-xs font-black text-[#059669]">
                      {latestCheckin?.feeling
                        ? String(latestCheckin.feeling).toUpperCase()
                        : 'Stable'}
                    </Text>
                  </View>

                  {/* Sleep lower */}
                  <View className="flex-row items-center justify-between last:border-0 last:pb-0 pb-3">
                    <View className="flex-row items-center gap-3">
                      <View className="w-8 h-8 rounded-full bg-slate-50 items-center justify-center">
                        <Moon size={14} color="#708090" />
                      </View>
                      <Text className="text-xs font-bold text-slate-800">Sleep</Text>
                    </View>
                    <Text className="text-xs font-black text-slate-500">Slightly lower</Text>
                  </View>
                </View>
              </View>

              {/* AI Structured Appointment Prep (APT-004) */}
              <TouchableOpacity
                onPress={handleGeneratePrep}
                disabled={generatingPrep}
                className="w-full bg-[#2a14b4] py-3.5 rounded-2xl flex-row items-center justify-center gap-2 active:scale-98 shadow-sm"
              >
                {generatingPrep ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <>
                    <Sparkles size={15} color="#ffffff" />
                    <Text className="text-white font-black text-xs uppercase tracking-wider">
                      {aiPrep ? 'Refresh AI Appointment Prep' : 'Generate AI Appointment Prep'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              {aiPrep && (
                <View className="bg-white border border-[#e2dfd9] rounded-3xl p-5 shadow-sm space-y-3">
                  <Text className="text-xs font-black uppercase text-[#2a14b4] tracking-wider">
                    Structured AI Summary (bezs-agent + FHIR)
                  </Text>
                  <View className="space-y-1">
                    <Text className="text-[10px] font-bold text-slate-400 uppercase">Trends</Text>
                    {aiPrep.trends.map((t, i) => (
                      <Text key={i} className="text-xs text-slate-700">
                        • {t}
                      </Text>
                    ))}
                  </View>
                  <View className="space-y-1">
                    <Text className="text-[10px] font-bold text-slate-400 uppercase">
                      Medications
                    </Text>
                    {aiPrep.meds.map((m, i) => (
                      <Text key={i} className="text-xs text-slate-700">
                        • {m}
                      </Text>
                    ))}
                  </View>
                  <View className="space-y-1">
                    <Text className="text-[10px] font-bold text-slate-400 uppercase">Labs</Text>
                    {aiPrep.labs.map((l, i) => (
                      <Text key={i} className="text-xs text-slate-700">
                        • {l}
                      </Text>
                    ))}
                  </View>
                  <View className="space-y-1">
                    <Text className="text-[10px] font-bold text-slate-400 uppercase">
                      Symptoms &amp; Check-ins
                    </Text>
                    {aiPrep.symptoms_checkins.map((s, i) => (
                      <Text key={i} className="text-xs text-slate-700">
                        • {s}
                      </Text>
                    ))}
                  </View>
                </View>
              )}

              {/* Questions to Ask */}
              <View className="space-y-3">
                <View className="flex-row items-center gap-1.5">
                  <Sparkles size={14} color="#2a14b4" fill="#2a14b4" />
                  <Text className="text-xs font-black uppercase text-slate-400 tracking-wider">
                    Questions to ask
                  </Text>
                </View>

                <View className="space-y-2.5">
                  {mockQuestions.map((question, idx) => (
                    <View
                      key={idx}
                      className="bg-white border border-[#e2dfd9] rounded-2xl p-4 shadow-xs"
                    >
                      <Text className="text-xs font-semibold text-slate-700 leading-relaxed">
                        "{question}"
                      </Text>
                    </View>
                  ))}
                </View>
              </View>

              {/* CTA Trigger */}
              <View className="space-y-3.5 pt-2">
                <TouchableOpacity
                  onPress={() => router.push(`/parent/${personId}/summary`)}
                  className="w-full bg-[#2a14b4] py-4.5 rounded-2xl items-center justify-center active:scale-98 shadow-md"
                >
                  <Text className="text-white font-black text-sm uppercase tracking-wider">
                    Create doctor summary
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    context.showToast('Questions compiled to appointment checklist.');
                    router.back();
                  }}
                  className="w-full bg-slate-100 border border-slate-200 py-4.5 rounded-2xl items-center justify-center active:scale-98"
                >
                  <Text className="text-slate-600 font-black text-xs uppercase tracking-wider">
                    Save Checklist
                  </Text>
                </TouchableOpacity>
              </View>

              <View className="h-24" />
            </>
          )}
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
