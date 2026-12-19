import React, { useState, useContext } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, Image, Platform } from 'react-native';
import {
  ArrowLeft,
  TrendingUp,
  CheckCircle2,
  Calendar,
  Pill,
  Sparkles,
  Upload,
  Watch,
  ChevronRight,
  FileText
} from 'lucide-react-native';

import Svg, { Path, Circle, Line, Defs, LinearGradient, Stop } from 'react-native-svg';
import { useRouter } from 'expo-router';
import { AppContext } from '../store/AppContext';
import { validateBloodPressure, validateGlucose } from '../utils/vitalsValidation';

interface VitalsDetailScreenProps {
  personId: string;
  onBack: () => void;
  onLogBP: (vital: { systolic: number; diastolic: number; note: string }) => void;
  onLogGlucose: (value: number, note: string) => void;
  readingsHistory: any[];
}

export const VitalsDetailScreen: React.FC<VitalsDetailScreenProps> = ({
  personId,
  onBack,
  onLogBP,
  onLogGlucose,
  readingsHistory
}) => {
  const context = useContext(AppContext);
  const router = useRouter();
  const [systolicInput, setSystolicInput] = useState('');

  const [diastolicInput, setDiastolicInput] = useState('');
  const [glucoseInput, setGlucoseInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [bpError, setBpError] = useState<string | null>(null);
  const [chartRange, setChartRange] = useState<'7d' | '30d'>('7d');

  if (!context) return null;

  const matchedPerson = context.people.find((p) => p.id === personId);
  const isMom =
    personId === 'mom' || (matchedPerson?.relationship || '').toLowerCase().includes('mother');
  const fallbackPersonKey = isMom ? 'mom' : 'dad';

  const personMeds = context.medications.filter(
    (m) => m.personId === personId || m.personId === fallbackPersonKey
  );
  const displayMeds =
    personMeds.length > 0
      ? personMeds
      : !context.isDemoAccount
        ? []
        : isMom
          ? [
              {
                id: 'mock-m1',
                personId,
                name: 'Metformin',
                dose: '500 mg',
                frequency: 'Daily Morning',
                scheduledTime: '8:00 AM',
                status: 'taken'
              },
              {
                id: 'mock-m2',
                personId,
                name: 'Amlodipine',
                dose: '5 mg',
                frequency: 'Daily Morning',
                scheduledTime: '8:00 AM',
                status: 'taken'
              },
              {
                id: 'mock-m3',
                personId,
                name: 'Calcium + Vitamin D3',
                dose: '500 mg',
                frequency: 'Daily Evening',
                scheduledTime: '9:00 PM',
                status: 'upcoming'
              }
            ]
          : [
              {
                id: 'mock-m1',
                personId,
                name: 'Amlodipine',
                dose: '5 mg',
                frequency: 'Daily Morning',
                scheduledTime: '8:00 AM',
                status: 'taken'
              },
              {
                id: 'mock-m2',
                personId,
                name: 'Atorvastatin',
                dose: '20 mg',
                frequency: 'Daily Evening',
                scheduledTime: '8:00 PM',
                status: 'upcoming'
              },
              {
                id: 'mock-m3',
                personId,
                name: 'Metformin',
                dose: '500 mg',
                frequency: 'Daily Morning',
                scheduledTime: '8:00 AM',
                status: 'taken'
              }
            ];

  const personAppts = context.appointments.filter(
    (a) => a.personId === personId || a.personId === fallbackPersonKey
  );
  const displayAppts =
    personAppts.length > 0
      ? personAppts
      : !context.isDemoAccount
        ? []
        : [
            {
              id: 'mock-a1',
              personId,
              specialty: isMom ? 'Endocrinology' : 'Cardiology',
              doctorName: isMom ? 'Dr. Meera Nair' : 'Dr. Sharma',
              location: 'Apollo Hospital Chennai',
              date: 'Tomorrow',
              time: isMom ? '11:00 AM IST' : '4:00 PM IST'
            }
          ];

  const personEvents = context.healthEvents.filter(
    (r) => r.personId === personId || r.personId === fallbackPersonKey
  );
  const displayEvents =
    personEvents.length > 0
      ? personEvents.slice(0, 3)
      : !context.isDemoAccount
        ? []
        : [
            {
              id: 'mock-e1',
              personId,
              title: isMom ? 'Morning Fasting Sugar Check' : 'Blood Pressure Check-in',
              subtitle: isMom
                ? '104 mg/dL · Within normal range'
                : '138/88 mmHg · Logged via Omron Monitor',
              date: 'Today · 8:30 AM'
            },
            {
              id: 'mock-e2',
              personId,
              title: 'Medication Adherence Confirmed',
              subtitle: isMom ? 'Metformin 500 mg taken on time' : 'Amlodipine 5 mg taken on time',
              date: 'Today · 8:05 AM'
            },
            {
              id: 'mock-e3',
              personId,
              title: 'Wearable Activity Sync',
              subtitle: '3,420 steps · Resting HR 72 bpm',
              date: 'Yesterday · 9:00 PM'
            }
          ];

  const personInsights = context.aiInsights.filter(
    (i) => i.personId === personId || i.personId === fallbackPersonKey
  );
  const displayInsights =
    personInsights.length > 0
      ? personInsights
      : !context.isDemoAccount
        ? []
        : [
            {
              id: 'mock-i1',
              personId,
              title: isMom
                ? 'Steady Glycemic & Morning Routine Pattern'
                : 'Mild Afternoon Step Dip During Heat Advisory',
              summary: isMom
                ? 'Morning medication adherence is 98% over the last 7 days with stable fasting glucose readings.'
                : 'Midday step count dipped ~35% during 39°C Chennai afternoon peaks while evening BP stayed stable.',
              sources: ['Wearable Telemetry', 'Medication Log', 'FHIR R4']
            }
          ];

  const parent =
    context.familyMembers.find((p) => p.id === personId || p.backendSubjectId === personId) ||
    context.familyMembers.find((p) =>
      personId === 'dad'
        ? p.id === 'dad' || p.relationship?.toLowerCase().includes('father')
        : p.id === 'mom' || p.relationship?.toLowerCase().includes('mother')
    ) ||
    context.familyMembers[0];

  if (!parent) {
    return (
      <View className="flex-1 bg-[#fbfaf7] items-center justify-center p-6 space-y-4">
        <Text className="text-base font-bold text-slate-800">Parent profile not found</Text>
        <TouchableOpacity onPress={onBack} className="bg-[#007aff] px-5 py-2.5 rounded-xl">
          <Text className="text-white text-xs font-bold">Back to Dashboard</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const isDad =
    personId === 'dad' ||
    parent.relationship?.toLowerCase().includes('father') ||
    parent.relationship?.toLowerCase().includes('dad') ||
    parent.relation?.toLowerCase().includes('father') ||
    parent.relation?.toLowerCase().includes('dad') ||
    false;

  // Vitals check for real vs demo data (filter out un-cleared initial demo entries on real accounts)
  const DEMO_BP_TIMES = new Set([
    '8:45 PM|138|Omron Monitor',
    '8:30 PM|136|Omron Monitor',
    '9:10 PM|140|Apple Health',
    '8:15 PM|134|Omron Monitor'
  ]);
  const DEMO_GLU_TIMES = new Set([
    '8:00 AM|98|Dexcom G7 CGM',
    '8:15 AM|102|Dexcom G7 CGM',
    '8:00 AM|94|Dexcom G7 CGM',
    '8:30 AM|96|Dexcom G7 CGM'
  ]);
  const rawReadings = Array.isArray(readingsHistory) ? readingsHistory : [];
  const realReadings = context.isDemoAccount
    ? rawReadings
    : rawReadings.filter((r) => {
        const bpKey = `${r.time}|${r.systolic}|${r.source}`;
        const gluKey = `${r.time}|${r.glucose}|${r.source}`;
        return !DEMO_BP_TIMES.has(bpKey) && !DEMO_GLU_TIMES.has(gluKey);
      });
  const hasRealVitals =
    realReadings.length > 0 ||
    (context.isDemoAccount && Boolean(context.currentBP || context.currentGlucose));

  const latestReadingSys =
    realReadings.length > 0
      ? Number(realReadings[0]?.systolic || 0)
      : parseInt((context.currentBP || '0').split('/')[0] || '0', 10);
  const bpSystolic = Number.isFinite(latestReadingSys) ? latestReadingSys : 0;
  const isDadSpiked = bpSystolic >= 140;

  let statusText = 'Doing well';
  if (!context.isDemoAccount && !hasRealVitals && !parent.wellbeingStatus) {
    statusText = 'Setup pending';
  } else if (parent.wellbeingStatus === 'attention' || (hasRealVitals && isDad && isDadSpiked)) {
    statusText = 'Needs attention';
  }

  const statusColor =
    statusText === 'Needs attention'
      ? 'text-rose-600 bg-rose-50 border border-rose-100'
      : statusText === 'Setup pending'
        ? 'text-slate-600 bg-slate-100 border border-slate-200'
        : 'text-emerald-700 bg-emerald-50 border border-emerald-100';

  const handleUploadHistoricalRecord = () => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.accept = 'image/*,.pdf,.txt,.doc,.docx';
      input.onchange = async () => {
        const files = Array.from(input.files || []);
        if (!files.length) return;
        for (let i = 0; i < files.length; i += 1) {
          const file = files[i];
          const sizeLabel =
            file.size > 1024 * 1024
              ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
              : `${Math.max(1, Math.round(file.size / 1024))} KB`;
          await context.handleUploadDocument({
            id: `doc-hist-${Date.now()}-${i}`,
            name: file.name,
            category: file.type.includes('pdf') ? 'Diagnostic Lab' : 'Medical History',
            date: 'Historical',
            status: 'parsed',
            summary: `Historical medical record uploaded for ${parent.name} (${sizeLabel}). Ready for coordinator review and Ask AI Q&A.`,
            findings: [`Historical record uploaded for ${parent.name}.`],
            recommendations: ['Review baseline values with family physician.'],
            uploader: `${context.coordinatorName || 'Coordinator'} (Parent Profile)`,
            fileSize: sizeLabel
          });
        }
        context.showToast?.(
          `Uploaded ${files.length} historical medical record(s) for ${parent.name}.`
        );
      };
      input.click();
      return;
    }
    router.push('/(coordinator)/records' as any);
  };

  const handleLogVital = () => {
    if (isDad) {
      const sys = systolicInput.trim() ? Number(systolicInput.trim()) : NaN;
      const dia = diastolicInput.trim() ? Number(diastolicInput.trim()) : NaN;
      const bpCheck = validateBloodPressure(sys, dia);
      if (!bpCheck.valid) {
        setBpError(bpCheck.error);
        return;
      }

      onLogBP({ systolic: sys, diastolic: dia, note: noteInput });
      setSystolicInput('');
      setDiastolicInput('');
      setNoteInput('');
      setBpError(null);
    } else {
      const glu = glucoseInput.trim() ? Number(glucoseInput.trim()) : NaN;
      const gluCheck = validateGlucose(glu);
      if (!gluCheck.valid) {
        setBpError(gluCheck.error);
        return;
      }
      onLogGlucose(glu, noteInput);
      setGlucoseInput('');
      setNoteInput('');
      setBpError(null);
    }
  };

  // Real readings or demo chart points
  const realSeries = realReadings
    .slice(0, chartRange === '7d' ? 7 : 30)
    .reverse()
    .map((r) => (isDad ? Number(r.systolic) : Number(r.glucose || r.systolic)))
    .filter((n) => Number.isFinite(n) && n > 0);
  const realDiaSeries = realReadings
    .slice(0, chartRange === '7d' ? 7 : 30)
    .map((r) => Number(r.diastolic))
    .filter((n) => Number.isFinite(n) && n > 0);

  const bpData = [132, 134, 137, 139, 134, 140, 136, 138];
  const glucoseData = [94, 96, 102, 98, 92, 104, 98, 99];
  const currentData =
    realSeries.length > 0
      ? realSeries.length === 1
        ? [realSeries[0], realSeries[0]]
        : realSeries
      : context.isDemoAccount
        ? isDad
          ? bpData
          : glucoseData
        : [];

  // SVG Chart Dimensions
  const chartWidth = 360;
  const chartHeight = 120;
  const padding = 20;

  // Calculate points
  const points =
    currentData.length > 1
      ? currentData.map((val, idx) => {
          const x = padding + (idx * (chartWidth - padding * 2)) / (currentData.length - 1);
          const minVal = isDad ? 100 : 70;
          const maxVal = isDad ? 180 : 180;
          const valRange = maxVal - minVal;
          const clamped = Math.max(minVal, Math.min(maxVal, val));
          const y =
            chartHeight - padding - ((clamped - minVal) / valRange) * (chartHeight - padding * 2);
          return `${x},${y}`;
        })
      : [];

  const pathD = points.length > 0 ? `M ${points.map((p) => p).join(' L ')}` : '';
  const areaD =
    points.length > 0 ? `M 20,100 L ${points.map((p) => p).join(' L ')} L 340,100 Z` : '';

  const avgVal =
    currentData.length > 0
      ? Math.round(currentData.reduce((a, b) => a + b, 0) / currentData.length)
      : null;
  const avgDia =
    realDiaSeries.length > 0
      ? Math.round(realDiaSeries.reduce((a, b) => a + b, 0) / realDiaSeries.length)
      : context.isDemoAccount
        ? 85
        : null;

  const parentMetrics = parent as any;
  const weightLabel =
    parentMetrics?.weight && parentMetrics.weight !== '--'
      ? String(parentMetrics.weight)
      : context.isDemoAccount
        ? '72.4 kg'
        : '—';
  const sleepLabel =
    parentMetrics?.sleepHours && Number(parentMetrics.sleepHours) > 0
      ? `${parentMetrics.sleepHours} hrs`
      : context.isDemoAccount
        ? '6.8 hrs'
        : '—';
  const stepsLabel =
    parentMetrics?.steps && Number(parentMetrics.steps) > 0
      ? Number(parentMetrics.steps).toLocaleString()
      : context.isDemoAccount
        ? '3,420'
        : '—';

  const connectedDevices = context.syncLogs || [];

  return (
    <ScrollView className="flex-1 bg-[#fbfaf7]">
      {/* Header Bar */}
      <View className="flex-row items-center justify-between px-5 py-4 border-b border-[#e2dfd9] bg-[#fbfaf7]">
        <TouchableOpacity onPress={onBack} className="p-2 bg-slate-100 rounded-full">
          <ArrowLeft size={16} color="#464554" />
        </TouchableOpacity>
        <Text className="text-sm font-black text-[#2a14b4] uppercase tracking-wider">
          Parent Profile
        </Text>
        <View className="w-9 h-9" />
      </View>

      <View className="p-5 space-y-6">
        {/* Parent Header Card */}
        <View className="bg-white rounded-3xl p-5 border border-[#e2dfd9] shadow-sm flex-row items-center justify-between">
          <View className="flex-row items-center gap-4">
            <Image
              source={{ uri: parent.avatarUrl }}
              className="w-14 h-14 rounded-full border border-slate-100"
            />
            <View className="space-y-0.5">
              <Text className="text-xl font-black text-[#121c2a]">{parent.name}</Text>
              <Text className="text-xs text-slate-500 font-bold">
                {parent.age || 65} ·{' '}
                {parent.relationship || parent.relation || (isDad ? 'Father' : 'Mother')}
              </Text>
              <Text className="text-[10px] text-slate-400 font-semibold">
                {parent.city || 'India'}
                {parent.country ? `, ${parent.country}` : ', India'}
              </Text>
            </View>
          </View>
          <View className={`px-3 py-1 rounded-full ${statusColor}`}>
            <Text className="text-[9px] font-black uppercase">{statusText}</Text>
          </View>
        </View>

        {/* AI Summary Block */}
        <View className="bg-[#f4effc] border border-[#d9d5ff] rounded-3xl p-4.5 space-y-2 shadow-xs">
          <View className="flex-row items-center gap-2">
            <Sparkles size={16} color="#2a14b4" fill="#2a14b4" />
            <Text className="text-xs font-black text-[#2a14b4] uppercase tracking-wider">
              AI Clinical Summary
            </Text>
          </View>
          <Text className="text-xs text-slate-800 font-medium leading-relaxed">
            {displayInsights.length > 0
              ? displayInsights[0].summary
              : !context.isDemoAccount
                ? realReadings.length > 0
                  ? `Latest ${isDad ? 'blood pressure' : 'glucose'} reading for ${parent.name}: ${
                      isDad
                        ? `${realReadings[0].systolic}/${realReadings[0].diastolic} mmHg`
                        : `${realReadings[0].glucose || realReadings[0].systolic} mg/dL`
                    }. Upload past medical records or continue logging vitals for deeper trend insights.`
                  : `No vitals, wearable telemetry, or medical records uploaded for ${parent.name} yet. Log a reading below, connect a wearable, or upload past records to generate an AI clinical summary.`
                : isDad
                  ? "“Dad's blood pressure has been somewhat higher than usual over the last three days.”"
                  : "“Mom's fasting glucose telemetry from Dexcom G7 has been consistent and optimal.”"}
          </Text>
        </View>

        {/* Health Sources: Connected Wearables Section */}
        <View className="space-y-2">
          <Text className="text-sm font-black text-[#121c2a] uppercase tracking-wider">
            Health Sources
          </Text>
          <TouchableOpacity
            onPress={() => router.push(`/(coordinator)/parent/${personId}/wearables` as any)}
            className="bg-white border border-[#e2dfd9] rounded-3xl p-4.5 shadow-sm space-y-3"
          >
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-2.5">
                <View className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-100 items-center justify-center">
                  <Watch size={20} color="#2a14b4" />
                </View>
                <View>
                  <Text className="text-sm font-black text-slate-900">Connected Wearables</Text>
                  <Text className="text-[11px] text-slate-500 font-medium">
                    {connectedDevices.length > 0
                      ? `${connectedDevices.length} wearable source(s) synced`
                      : context.isDemoAccount
                        ? 'Apple Watch & Garmin active'
                        : 'No wearables connected yet — tap Manage to pair'}
                  </Text>
                </View>
              </View>
              <View className="flex-row items-center gap-1">
                <Text className="text-xs font-bold text-[#2a14b4]">Manage</Text>
                <ChevronRight size={14} color="#2a14b4" />
              </View>
            </View>

            {/* Micro status chips */}
            {connectedDevices.length > 0 ? (
              <View className="flex-row flex-wrap items-center gap-2 pt-1 border-t border-slate-100">
                {connectedDevices.slice(0, 3).map((dev: any, idx: number) => (
                  <View
                    key={dev.id || idx}
                    className="flex-row items-center gap-1 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100"
                  >
                    <CheckCircle2 size={10} color="#059669" />
                    <Text className="text-[9px] font-bold text-emerald-700">
                      {dev.device || dev.source || 'Wearable'} ({dev.timestamp || 'Synced'})
                    </Text>
                  </View>
                ))}
              </View>
            ) : context.isDemoAccount ? (
              <View className="flex-row items-center gap-2 pt-1 border-t border-slate-100">
                <View className="flex-row items-center gap-1 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100">
                  <CheckCircle2 size={10} color="#059669" />
                  <Text className="text-[9px] font-bold text-emerald-700">
                    Apple Watch (8m ago)
                  </Text>
                </View>
                <View className="flex-row items-center gap-1 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-100">
                  <CheckCircle2 size={10} color="#059669" />
                  <Text className="text-[9px] font-bold text-emerald-700">Garmin (Today)</Text>
                </View>
              </View>
            ) : null}
          </TouchableOpacity>
        </View>

        {/* Historical Medical Records Upload Section */}
        <View className="space-y-2">
          <View className="flex-row items-center justify-between">
            <Text className="text-sm font-black text-[#121c2a] uppercase tracking-wider">
              Historical Medical Records
            </Text>
            <TouchableOpacity onPress={() => router.push('/(coordinator)/records' as any)}>
              <Text className="text-xs font-bold text-[#2a14b4]">Open Vault</Text>
            </TouchableOpacity>
          </View>
          <View className="bg-white border border-[#e2dfd9] rounded-3xl p-4.5 shadow-sm space-y-3">
            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-row items-center gap-2.5 flex-1">
                <View className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-100 items-center justify-center">
                  <FileText size={18} color="#007aff" />
                </View>
                <View className="flex-1">
                  <Text className="text-sm font-black text-slate-900">
                    Past Reports &amp; Prescriptions
                  </Text>
                  <Text className="text-[11px] text-slate-500 font-medium">
                    {context.documents.length > 0
                      ? `${context.documents.length} medical document(s) in vault`
                      : `No medical records uploaded for ${parent.name} yet`}
                  </Text>
                </View>
              </View>
            </View>
            <TouchableOpacity
              onPress={handleUploadHistoricalRecord}
              activeOpacity={0.85}
              className="w-full bg-[#eff6ff] border border-blue-200 py-2.5 px-4 rounded-xl flex-row items-center justify-center gap-2"
            >
              <Upload size={14} color="#007aff" />
              <Text className="text-xs font-bold text-[#007aff]">
                Upload Historical Medical Records (PDF / Image)
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* SECTION 1: Health Today */}
        <View className="space-y-3">
          <Text className="text-sm font-black text-[#121c2a] uppercase tracking-wider">
            Health today
          </Text>
          <View className="bg-white border border-[#e2dfd9] rounded-3xl p-5 shadow-sm space-y-4">
            <View className="flex-row items-center justify-between">
              <View>
                <Text className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  {isDad ? 'Average Blood Pressure' : 'Average Fasting Glucose'}
                </Text>
                <Text className="text-2xl font-black text-[#121c2a] mt-1">
                  {avgVal !== null
                    ? isDad
                      ? `${avgVal}/${avgDia ?? '--'}`
                      : `${avgVal}`
                    : isDad
                      ? '--/--'
                      : '--'}{' '}
                  <Text className="text-xs font-semibold text-slate-400">
                    {isDad ? 'mmHg' : 'mg/dL'}
                  </Text>
                </Text>
              </View>
              <View className="items-end">
                <View
                  className={`flex-row items-center gap-1 px-3 py-1 rounded-full ${
                    avgVal === null
                      ? 'bg-slate-100'
                      : isDad && isDadSpiked
                        ? 'bg-[#ffdad6]'
                        : 'bg-[#d2f4ef]'
                  }`}
                >
                  {avgVal !== null && isDad && isDadSpiked ? (
                    <TrendingUp size={12} color="#ba1a1a" />
                  ) : (
                    <CheckCircle2 size={12} color={avgVal === null ? '#64748b' : '#006a61'} />
                  )}
                  <Text
                    className={`text-[10px] font-black uppercase ${
                      avgVal === null
                        ? 'text-slate-600'
                        : isDad && isDadSpiked
                          ? 'text-[#ba1a1a]'
                          : 'text-[#006a61]'
                    }`}
                  >
                    {avgVal === null ? 'No Data' : isDad && isDadSpiked ? 'Elevated' : 'Optimal'}
                  </Text>
                </View>
                <Text className="text-[9px] text-slate-400 mt-1">
                  Past {chartRange === '7d' ? '7 days' : '30 days'}
                </Text>
              </View>
            </View>

            {/* SVG Trend Chart */}
            <View className="w-full bg-[#fbfaf7] rounded-2xl p-4 border border-[#e2dfd9]">
              <View className="flex-row justify-between items-center mb-3">
                <Text className="text-[10px] font-black text-slate-500 uppercase">Vital Trend</Text>
                <View className="flex-row bg-[#eff4ff] p-0.5 rounded-full border border-[#dee9fc]">
                  <TouchableOpacity
                    onPress={() => setChartRange('7d')}
                    className={`px-2.5 py-0.5 rounded-full ${chartRange === '7d' ? 'bg-[#4338ca]' : ''}`}
                  >
                    <Text
                      className={`text-[9px] font-black ${chartRange === '7d' ? 'text-white' : 'text-[#464554]'}`}
                    >
                      7D
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setChartRange('30d')}
                    className={`px-2.5 py-0.5 rounded-full ${chartRange === '30d' ? 'bg-[#4338ca]' : ''}`}
                  >
                    <Text
                      className={`text-[9px] font-black ${chartRange === '30d' ? 'text-white' : 'text-[#464554]'}`}
                    >
                      30D
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View className="h-32 justify-center">
                {points.length > 0 ? (
                  <Svg width="100%" height="100%" viewBox={`0 0 ${chartWidth} ${chartHeight}`}>
                    <Defs>
                      <LinearGradient id="grad-bp" x1="0%" y1="0%" x2="0%" y2="100%">
                        <Stop offset="0%" stopColor="#ba1a1a" stopOpacity={0.3} />
                        <Stop offset="100%" stopColor="#ffffff" stopOpacity={0.0} />
                      </LinearGradient>
                      <LinearGradient id="grad-gl" x1="0%" y1="0%" x2="0%" y2="100%">
                        <Stop offset="0%" stopColor="#006a61" stopOpacity={0.3} />
                        <Stop offset="100%" stopColor="#ffffff" stopOpacity={0.0} />
                      </LinearGradient>
                    </Defs>
                    <Line x1="20" y1="20" x2="340" y2="20" stroke="#eff4ff" strokeWidth="1" />
                    <Line x1="20" y1="60" x2="340" y2="60" stroke="#eff4ff" strokeWidth="1" />
                    <Line x1="20" y1="100" x2="340" y2="100" stroke="#eff4ff" strokeWidth="1" />
                    {areaD ? (
                      <Path d={areaD} fill={isDad ? 'url(#grad-bp)' : 'url(#grad-gl)'} />
                    ) : null}
                    {pathD ? (
                      <Path
                        d={pathD}
                        fill="none"
                        stroke={isDad ? '#ba1a1a' : '#006a61'}
                        strokeWidth="2.5"
                      />
                    ) : null}
                    {points.map((pt, idx) => {
                      const [x, y] = pt.split(',').map(parseFloat);
                      return (
                        <Circle
                          key={idx}
                          cx={x}
                          cy={y}
                          r="4.5"
                          fill={isDad ? '#ba1a1a' : '#006a61'}
                          stroke="white"
                          strokeWidth="1.5"
                        />
                      );
                    })}
                  </Svg>
                ) : (
                  <Text className="text-xs text-slate-400 text-center px-4">
                    No readings recorded yet. Log vitals below or connect a wearable to see trends.
                  </Text>
                )}
              </View>
            </View>

            {/* Weight, Sleep and Step cards */}
            {isDad && (
              <View className="flex-row gap-3 pt-2">
                <View className="flex-1 bg-[#fbfaf7] border border-[#e2dfd9] rounded-2xl p-3 items-center">
                  <Text className="text-[8px] font-black text-slate-400 uppercase">Weight</Text>
                  <Text className="text-sm font-black text-slate-800 mt-0.5">{weightLabel}</Text>
                </View>
                <View className="flex-1 bg-[#fbfaf7] border border-[#e2dfd9] rounded-2xl p-3 items-center">
                  <Text className="text-[8px] font-black text-slate-400 uppercase">Sleep</Text>
                  <Text className="text-sm font-black text-slate-800 mt-0.5">{sleepLabel}</Text>
                </View>
                <View className="flex-1 bg-[#fbfaf7] border border-[#e2dfd9] rounded-2xl p-3 items-center">
                  <Text className="text-[8px] font-black text-slate-400 uppercase">Steps</Text>
                  <Text className="text-sm font-black text-slate-800 mt-0.5">{stepsLabel}</Text>
                </View>
              </View>
            )}
          </View>
        </View>

        {/* SECTION 2: Medications */}
        <View className="space-y-3">
          <Text className="text-sm font-black text-[#121c2a] uppercase tracking-wider">
            Medications
          </Text>
          <View className="bg-white border border-[#e2dfd9] rounded-3xl p-4.5 shadow-sm space-y-3">
            {displayMeds.map((m) => (
              <View
                key={m.id}
                className="flex-row items-center justify-between py-2 border-b border-slate-50 last:border-0 last:pb-0"
              >
                <View className="flex-row items-center gap-3">
                  <View className="w-8 h-8 rounded-full bg-[#f4effc] items-center justify-center">
                    <Pill size={14} color="#2a14b4" />
                  </View>
                  <View>
                    <Text className="text-xs font-black text-slate-800">
                      {m.name} {m.dose}
                    </Text>
                    <Text className="text-[9px] text-slate-400 font-semibold">
                      {m.frequency} • {m.scheduledTime}
                    </Text>
                  </View>
                </View>
                <View
                  className={`px-2.5 py-0.5 rounded-full ${m.status === 'taken' ? 'bg-emerald-50' : 'bg-amber-50'}`}
                >
                  <Text
                    className={`text-[8px] font-black uppercase ${m.status === 'taken' ? 'text-emerald-700' : 'text-amber-700'}`}
                  >
                    {m.status}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* SECTION 3: Appointments */}
        <View className="space-y-3">
          <Text className="text-sm font-black text-[#121c2a] uppercase tracking-wider">
            Appointments
          </Text>
          <View className="bg-white border border-[#e2dfd9] rounded-3xl p-4.5 shadow-sm space-y-3">
            {displayAppts.map((a) => (
              <View key={a.id} className="flex-row items-start justify-between py-2">
                <View className="flex-row items-start gap-3">
                  <View className="w-8 h-8 rounded-full bg-rose-50 items-center justify-center shrink-0">
                    <Calendar size={14} color="#ba1a1a" />
                  </View>
                  <View className="space-y-0.5">
                    <Text className="text-xs font-black text-slate-800">{a.specialty} Visit</Text>
                    <Text className="text-[10px] text-slate-400 font-semibold">
                      {a.doctorName} • {a.location}
                    </Text>
                    <Text className="text-[9px] text-[#2a14b4] font-bold">
                      {a.date} at {a.time}
                    </Text>
                  </View>
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* SECTION 4: Recent Activity */}
        <View className="space-y-3">
          <Text className="text-sm font-black text-[#121c2a] uppercase tracking-wider">
            Recent activity
          </Text>
          <View className="bg-white border border-[#e2dfd9] rounded-3xl p-4.5 shadow-sm space-y-4">
            {displayEvents.map((rec) => (
              <View key={rec.id} className="flex-row items-start gap-3">
                <View className="w-2.5 h-2.5 rounded-full bg-[#2a14b4] mt-1.5 shrink-0" />
                <View className="flex-1 space-y-0.5">
                  <Text className="text-xs font-black text-slate-800">{rec.title}</Text>
                  <Text className="text-[10px] text-slate-400 font-medium">{rec.subtitle}</Text>
                  <Text className="text-[8px] text-slate-400 font-bold">{rec.date}</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* SECTION 5: AI Insights */}
        <View className="space-y-3">
          <Text className="text-sm font-black text-[#121c2a] uppercase tracking-wider">
            AI Insights
          </Text>
          <View className="bg-white border border-[#e2dfd9] rounded-3xl p-4.5 shadow-sm space-y-3">
            {displayInsights.map((insight) => (
              <View key={insight.id} className="space-y-1.5">
                <View className="flex-row items-center gap-2">
                  <Sparkles size={14} color="#2a14b4" fill="#2a14b4" />
                  <Text className="text-xs font-black text-slate-800">{insight.title}</Text>
                </View>
                <Text className="text-[10px] text-slate-500 font-medium leading-relaxed">
                  {insight.summary}
                </Text>
                <View className="flex-row gap-1.5 flex-wrap">
                  {insight.sources.map((src, sIdx) => (
                    <View
                      key={sIdx}
                      className="bg-slate-50 px-2 py-0.5 rounded-full border border-slate-100"
                    >
                      <Text className="text-[8px] font-bold text-slate-400">{src}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* SECTION 6: Care Team (Coordinator & Caregivers, not the parents themselves) */}
        <View className="space-y-3">
          <View className="flex-row items-center justify-between">
            <Text className="text-sm font-black text-[#121c2a] uppercase tracking-wider">
              Care team
            </Text>
            <TouchableOpacity onPress={() => router.push('/(coordinator)/family' as any)}>
              <Text className="text-xs font-bold text-[#2a14b4]">Manage</Text>
            </TouchableOpacity>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 12, paddingVertical: 4 }}
          >
            {/* Primary Coordinator */}
            <View className="bg-white rounded-3xl p-4 border border-[#e2dfd9] items-center space-y-1.5 w-28 shrink-0 shadow-sm">
              <View className="w-10 h-10 rounded-full bg-indigo-50 border border-indigo-100 items-center justify-center">
                <Text className="text-xs font-black text-[#2a14b4]">
                  {(context.coordinatorName || 'Y').slice(0, 1).toUpperCase()}
                </Text>
              </View>
              <View className="items-center">
                <Text
                  className="text-[10px] font-black text-slate-800 text-center"
                  numberOfLines={1}
                >
                  {context.coordinatorName || 'You'}
                </Text>
                <Text className="text-[8px] text-[#2a14b4] font-bold text-center">Coordinator</Text>
              </View>
            </View>

            {/* Caregivers / Local Emergency Contacts (excluding the parent themselves) */}
            {(context.emergencyContacts || [])
              .filter(
                (c) =>
                  c.name && c.name.trim().toLowerCase() !== (parent.name || '').trim().toLowerCase()
              )
              .map((contact) => (
                <View
                  key={contact.id}
                  className="bg-white rounded-3xl p-4 border border-[#e2dfd9] items-center space-y-1.5 w-28 shrink-0 shadow-sm"
                >
                  <View className="w-10 h-10 rounded-full bg-emerald-50 border border-emerald-100 items-center justify-center">
                    <Text className="text-xs font-black text-emerald-700">
                      {contact.name.slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                  <View className="items-center">
                    <Text
                      className="text-[10px] font-black text-slate-800 text-center"
                      numberOfLines={1}
                    >
                      {contact.name}
                    </Text>
                    <Text
                      className="text-[8px] text-slate-400 font-bold text-center"
                      numberOfLines={1}
                    >
                      {contact.relationship || 'Caregiver'}
                    </Text>
                  </View>
                </View>
              ))}

            {/* Add Caregiver CTA */}
            <TouchableOpacity
              onPress={() => router.push('/(coordinator)/family' as any)}
              className="bg-[#f8fafc] rounded-3xl p-4 border border-dashed border-indigo-200 items-center justify-center space-y-1 w-28 shrink-0"
            >
              <Text className="text-base font-black text-[#2a14b4]">+</Text>
              <Text className="text-[10px] font-bold text-[#2a14b4] text-center">
                Add Caregiver
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>

        {/* SECTION 7: Recent Documents */}
        <View className="space-y-3">
          <View className="flex-row items-center justify-between">
            <Text className="text-sm font-black text-[#121c2a] uppercase tracking-wider">
              Recent documents
            </Text>
            <TouchableOpacity onPress={handleUploadHistoricalRecord}>
              <Text className="text-xs font-bold text-[#2a14b4]">+ Upload</Text>
            </TouchableOpacity>
          </View>
          <View className="bg-white border border-[#e2dfd9] rounded-3xl p-4.5 shadow-sm space-y-3.5">
            {(() => {
              const DEMO_DOC_IDS = new Set(['doc-1', 'doc-2', 'doc-3']);
              const personDocs = (context.documents || []).filter(
                (d) =>
                  (context.isDemoAccount || !DEMO_DOC_IDS.has(d.id)) &&
                  (d.personId === personId || !d.personId)
              );
              if (personDocs.length === 0) {
                return (
                  <View className="py-3 items-center space-y-2">
                    <Text className="text-xs text-slate-400 text-center">
                      No medical documents uploaded for {parent.name} yet.
                    </Text>
                    <TouchableOpacity
                      onPress={handleUploadHistoricalRecord}
                      className="bg-[#eff6ff] px-3.5 py-2 rounded-xl border border-blue-100"
                    >
                      <Text className="text-[11px] font-bold text-[#007aff]">
                        Upload First Document
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              }
              return personDocs.map((doc) => (
                <View key={doc.id} className="flex-row items-center justify-between py-1">
                  <View className="flex-row items-center gap-3 flex-1 pr-2">
                    <View className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center">
                      <Upload size={14} color="#708090" />
                    </View>
                    <View className="flex-1">
                      <Text className="text-xs font-black text-slate-800" numberOfLines={1}>
                        {doc.name}
                      </Text>
                      <Text className="text-[9px] text-slate-400 font-semibold">
                        {doc.fileSize || 'Medical Record'} • {doc.date}
                      </Text>
                    </View>
                  </View>
                  <View className="bg-slate-100 px-2 py-0.5 rounded-full">
                    <Text className="text-[8px] font-black text-slate-400 uppercase">
                      {doc.status}
                    </Text>
                  </View>
                </View>
              ));
            })()}
          </View>
        </View>

        {/* Input Logger Form */}
        <View className="bg-white border border-[#e2dfd9] rounded-3xl p-5 shadow-sm space-y-4">
          <View>
            <Text className="text-sm font-black text-slate-900">Log New Measurements</Text>
            <Text className="text-xs font-bold text-slate-400 mt-0.5">
              Proxy log on behalf of your parents
            </Text>
          </View>

          <View className="space-y-4">
            {isDad ? (
              <>
                <View className="flex-row gap-3.5">
                  <View className="flex-1 space-y-1.5">
                    <Text className="text-[10px] font-bold text-[#777586] uppercase">Systolic</Text>
                    <TextInput
                      value={systolicInput}
                      onChangeText={(value) => {
                        if (bpError) {
                          setBpError(null);
                        }
                        setSystolicInput(value.replace(/[^0-9]/g, ''));
                      }}
                      maxLength={3}
                      placeholder="120"
                      keyboardType="numeric"
                      className="w-full bg-[#fbfaf7] border border-slate-100 rounded-xl px-4 py-3.5 text-xs text-slate-800"
                    />
                  </View>
                  <View className="flex-1 space-y-1.5">
                    <Text className="text-[10px] font-bold text-[#777586] uppercase">
                      Diastolic
                    </Text>
                    <TextInput
                      value={diastolicInput}
                      onChangeText={(value) => {
                        if (bpError) {
                          setBpError(null);
                        }
                        setDiastolicInput(value.replace(/[^0-9]/g, ''));
                      }}
                      maxLength={3}
                      placeholder="80"
                      keyboardType="numeric"
                      className="w-full bg-[#fbfaf7] border border-slate-100 rounded-xl px-4 py-3.5 text-xs text-slate-800"
                    />
                  </View>
                </View>
                {bpError && (
                  <Text className="text-[11px] text-red-600 font-semibold">{bpError}</Text>
                )}
              </>
            ) : (
              <View className="space-y-1.5">
                <Text className="text-[10px] font-bold text-[#777586] uppercase">
                  Fasting Glucose level
                </Text>
                <TextInput
                  value={glucoseInput}
                  onChangeText={(value) => {
                    if (bpError) setBpError(null);
                    setGlucoseInput(value.replace(/[^0-9]/g, ''));
                  }}
                  maxLength={3}
                  placeholder="95"
                  keyboardType="numeric"
                  className="w-full bg-[#fbfaf7] border border-slate-100 rounded-xl px-4 py-3.5 text-xs text-slate-800"
                />
                {bpError && (
                  <Text className="text-[11px] text-red-600 font-semibold">{bpError}</Text>
                )}
              </View>
            )}

            <View className="space-y-1.5">
              <Text className="text-[10px] font-bold text-[#777586] uppercase">
                Note / Symptoms (Optional)
              </Text>
              <TextInput
                value={noteInput}
                onChangeText={setNoteInput}
                placeholder="e.g., Logged after afternoon rest"
                className="w-full bg-[#fbfaf7] border border-slate-100 rounded-xl px-4 py-3.5 text-xs text-slate-800"
              />
            </View>

            <TouchableOpacity
              onPress={handleLogVital}
              className={`w-full py-4 rounded-2xl items-center justify-center active:scale-98 ${
                isDad ? 'bg-[#ba1a1a]' : 'bg-[#006a61]'
              }`}
            >
              <Text className="text-white font-black text-xs uppercase tracking-wider">
                Confirm and Sync Log
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Readings History Log Table */}
        <View className="bg-white border border-[#e2dfd9] rounded-3xl p-5 shadow-sm space-y-3.5 mb-6">
          <Text className="text-sm font-black text-slate-900 border-b border-slate-100 pb-3">
            Readings Log History
          </Text>
          <View className="space-y-3 pt-1">
            {realReadings && realReadings.length > 0 ? (
              realReadings.map((r, idx) => (
                <View
                  key={idx}
                  className="flex-row justify-between items-center py-2.5 border-b border-slate-50 last:border-0 last:pb-0"
                >
                  <View className="space-y-1">
                    <Text className="text-xs font-black text-slate-900">
                      {isDad
                        ? `${r.systolic}/${r.diastolic} mmHg`
                        : `${r.glucose || r.systolic} mg/dL`}
                    </Text>
                    {r.note ? (
                      <Text className="text-[10px] text-slate-400 font-semibold">{r.note}</Text>
                    ) : null}
                  </View>
                  <View className="items-end">
                    <Text className="text-[9px] font-bold text-slate-500">
                      {r.date} at {r.time || '10:00 AM'}
                    </Text>
                    <Text className="text-[8px] text-slate-400">
                      {r.source || 'Connected Device'}
                    </Text>
                  </View>
                </View>
              ))
            ) : (
              <Text className="text-xs text-slate-400 text-center py-4">
                No recent manual entries stored.
              </Text>
            )}
          </View>
        </View>
        <View className="h-24" />
      </View>
    </ScrollView>
  );
};
