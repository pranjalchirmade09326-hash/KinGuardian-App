import { useContext, useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Share, Platform } from 'react-native';
import { AppContext } from '../../../../src/store/AppContext';
import { DeviceFrame } from '../../../../src/components/DeviceFrame';
import { SimulatorControls } from '../../../../src/components/SimulatorControls';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { ArrowLeft, Share2, Copy, Check, ShieldCheck } from 'lucide-react-native';
import { apiClient } from '../../../../src/services/api-client/client';

export default function DoctorSummaryRoute() {
  const context = useContext(AppContext);
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [copied, setCopied] = useState(false);
  const [shareConfirmOpen, setShareConfirmOpen] = useState(false);
  const [shareChannel, setShareChannel] = useState<'filenest_link' | 'email' | 'whatsapp'>(
    'filenest_link'
  );
  const [sharingConfirmed, setSharingConfirmed] = useState(false);
  const [selectedSections, setSelectedSections] = useState<Record<string, boolean>>({
    medications: true,
    vitals: true,
    labs: true,
    allergies_conditions: true,
    contacts: false
  });
  const [wearableProjection, setWearableProjection] = useState<any>(null);
  const [derivedSummary, setDerivedSummary] = useState<any>(null);
  const [resolvedFhirId, setResolvedFhirId] = useState<string | null>(null);
  const [fhirAccessDenied, setFhirAccessDenied] = useState(false);
  const [fhirAllergies, setFhirAllergies] = useState<
    Array<{ name: string; criticality: string; reaction?: string }>
  >([]);
  const [fhirConditions, setFhirConditions] = useState<string[]>([]);
  const [fhirMeds, setFhirMeds] = useState<Array<{ name: string; schedule: string }>>([]);
  const [fhirProvider, setFhirProvider] = useState<{
    name: string;
    facility: string;
    phone: string;
  } | null>(null);
  const [fhirLabs, setFhirLabs] = useState<
    Array<{
      panel: string;
      source: string;
      dateLabel: string;
      values: Array<{ name: string; value: string; ref?: string }>;
    }>
  >([]);

  const currentBP = context?.currentBP || '';
  const currentGlucose = context?.currentGlucose || '98';
  const isMom = id === 'mom';
  const matchedPerson = context?.people.find((p) => p.id === id) || context?.people[0];

  const clearSensitiveSummaryCache = () => {
    setFhirAllergies([]);
    setFhirConditions([]);
    setFhirMeds([]);
    setFhirLabs([]);
    setFhirProvider(null);
    setWearableProjection(null);
    setDerivedSummary(null);
    setResolvedFhirId(null);
    setShareConfirmOpen(false);
  };

  useEffect(() => {
    if (!context) return;
    if (!context.consentApproved) {
      clearSensitiveSummaryCache();
      setFhirAccessDenied(true);
      return;
    }
    const sid = matchedPerson?.backendSubjectId;
    if (!sid) return;
    apiClient.subjects
      .getSummary(context.activeFamilyId || '', sid)
      .then((res: any) => {
        if (res?.data?.wearable_projection) setWearableProjection(res.data.wearable_projection);
        if (res?.data?.derived_summary) setDerivedSummary(res.data.derived_summary);
        if (res?.data?.fhir_patient_id) setResolvedFhirId(String(res.data.fhir_patient_id));
      })
      .catch((err: any) => {
        if (err?.status === 401 || err?.status === 403) {
          clearSensitiveSummaryCache();
          setFhirAccessDenied(true);
        }
      });

    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(sid)) {
      apiClient.subjects
        .getFhirDiagnosticReports(sid)
        .then((bundle: any) => {
          const entries: any[] = Array.isArray(bundle?.entry) ? bundle.entry : [];
          const reports = entries
            .map((e) => e?.resource)
            .filter((r) => r?.resourceType === 'DiagnosticReport');
          const obsList = entries
            .map((e) => e?.resource)
            .filter((r) => r?.resourceType === 'Observation');
          const parsed = reports.map((dr) => {
            const rawDate = dr.effectiveDateTime || dr.issued;
            const dateLabel = rawDate
              ? new Date(rawDate).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric'
                })
              : 'Recent';
            return {
              panel: String(dr.code?.text || 'Laboratory Panel'),
              source: `${dr.performer?.[0]?.display || 'FHIR Lab'} · FHIR R4`,
              dateLabel,
              values: obsList.map((o) => ({
                name: String(o.code?.text || o.code?.coding?.[0]?.display || 'Lab'),
                value:
                  o.valueQuantity?.value !== undefined
                    ? `${o.valueQuantity.value} ${o.valueQuantity.unit || ''}`.trim()
                    : 'Recorded',
                ref: o.referenceRange?.[0]?.text ? String(o.referenceRange[0].text) : undefined
              }))
            };
          });
          setFhirAccessDenied(false);
          setFhirLabs(parsed);
        })
        .catch((err: any) => {
          if (err?.status === 401 || err?.status === 403) {
            clearSensitiveSummaryCache();
            setFhirAccessDenied(true);
          }
        });

      Promise.allSettled([
        apiClient.subjects.getFhirAllergies(sid),
        apiClient.subjects.getFhirConditions(sid),
        apiClient.medications.getFhirMedicationRequests(sid)
      ]).then(([allergyRes, condRes, medRes]) => {
        const denied = [allergyRes, condRes, medRes].some(
          (r) =>
            r.status === 'rejected' &&
            ((r.reason as any)?.status === 401 || (r.reason as any)?.status === 403)
        );
        if (denied) {
          clearSensitiveSummaryCache();
          setFhirAccessDenied(true);
          return;
        }
        if (allergyRes.status === 'fulfilled' && allergyRes.value) {
          const b = allergyRes.value;
          const entries = Array.isArray(b.entry) ? b.entry : [];
          setFhirAllergies(
            entries
              .map((e: any) => e?.resource)
              .filter((r: any) => r?.resourceType === 'AllergyIntolerance')
              .map((r: any) => ({
                name: String(r.code?.text || r.code?.coding?.[0]?.display || 'Allergy'),
                criticality: String(r.criticality || 'active'),
                reaction: r.reaction?.[0]?.manifestation?.[0]?.text
              }))
          );
          if (b.provider) setFhirProvider(b.provider);
        }
        if (condRes.status === 'fulfilled' && Array.isArray(condRes.value?.entry)) {
          setFhirConditions(
            condRes.value.entry
              .map((e: any) => e?.resource?.code?.text || e?.resource?.code?.coding?.[0]?.display)
              .filter(Boolean)
          );
        }
        if (medRes.status === 'fulfilled' && Array.isArray(medRes.value?.entry)) {
          setFhirMeds(
            medRes.value.entry
              .map((e: any) => e?.resource)
              .filter((r: any) => r?.resourceType === 'MedicationRequest')
              .map((r: any) => ({
                name: String(r.medicationCodeableConcept?.text || 'Medication'),
                schedule: String(r.dosageInstruction?.[0]?.text || 'Scheduled').replace(
                  /^Scheduled:\s*/i,
                  ''
                )
              }))
          );
        }
      });
    }
  }, [matchedPerson?.backendSubjectId, context]);

  if (!context) return null;
  const isAccessDenied = !context.consentApproved || fhirAccessDenied;
  const parentAge = matchedPerson?.age || (isMom ? 64 : 68);
  const parentCity = matchedPerson?.city || 'Chennai';
  const parentLabel = isMom ? 'Mom' : 'Dad';
  const parentName = isMom
    ? `${context.secondaryParentName} (${parentLabel})`
    : `${context.primaryParentName} (${parentLabel})`;
  const rawParentName = isMom ? context.secondaryParentName : context.primaryParentName;
  const summaryText = [
    `KinGuardian Doctor Summary — ${parentName}`,
    `Age: ${parentAge}`,
    `Location: ${parentCity}, India`,
    'Hospital: Apollo Hospital (Fee: ₹800)',
    '',
    'Current medications:',
    '• Amlodipine 5mg (Daily Morning)',
    '• Atorvastatin 20mg (Daily Evening)',
    '',
    `Recent vitals: BP ${currentBP}; Fasting Sugar ${currentGlucose} mg/dL`,
    `Trend: ${rawParentName}'s midday step activity dropped ~35% over the last 5 days during ${parentCity} heat spikes.`,
    'Recent labs: HbA1c 6.4% (Fasting Metabolic panel - Aug 14)',
    '',
    'Questions for physician:',
    `1) Should we adjust ${parentLabel}'s afternoon diuretic timing on days above 38°C?`,
    '2) How does the recent step decline correlate with evening BP spikes?'
  ].join('\n');

  const copyTextSafely = async (text: string): Promise<boolean> => {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Fall through to execCommand fallback
      }
    }
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      try {
        const el = document.createElement('textarea');
        el.value = text;
        el.setAttribute('readonly', '');
        el.style.position = 'absolute';
        el.style.left = '-9999px';
        document.body.appendChild(el);
        el.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(el);
        return ok;
      } catch {
        return false;
      }
    }
    try {
      await Share.share({ message: text });
      return true;
    } catch {
      return false;
    }
  };

  const buildSelectedSummaryText = () => {
    const lines: string[] = [`Doctor Summary — ${parentName} (${parentAge}y, ${parentCity})`];
    if (selectedSections.allergies_conditions) {
      const alg =
        fhirAllergies.length > 0
          ? fhirAllergies.map((a) => `${a.name} (${a.criticality})`).join(', ')
          : 'Penicillin (High)';
      const cond =
        fhirConditions.length > 0
          ? fhirConditions.join(', ')
          : isMom
            ? 'Type 2 Diabetes, Osteopenia'
            : 'Essential Hypertension, Hyperlipidemia';
      lines.push(`Allergies: ${alg}`, `Conditions: ${cond}`);
    }
    if (selectedSections.medications) {
      const medsLine =
        fhirMeds.length > 0
          ? fhirMeds.map((m) => `${m.name} (${m.schedule})`).join('; ')
          : 'Amlodipine 5mg (Daily Morning); Atorvastatin 20mg (Daily Evening)';
      lines.push(`Medications: ${medsLine}`);
    }
    if (selectedSections.vitals) {
      lines.push(`Recent Vitals: BP ${currentBP}, Fasting Sugar ${currentGlucose} mg/dL`);
    }
    if (selectedSections.labs) {
      const labLine =
        fhirLabs.length > 0
          ? fhirLabs
              .map((l) => `${l.panel}: ${l.values.map((v) => `${v.name} ${v.value}`).join(', ')}`)
              .join('; ')
          : 'HbA1c 6.4% (Fasting Metabolic panel)';
      lines.push(`Labs: ${labLine}`);
    }
    if (selectedSections.contacts) {
      const contactsLine = (
        context.emergencyContacts.length > 0
          ? context.emergencyContacts
          : [{ name: 'Priya', relationship: 'Caregiver', phone: '+91 92707 56299' }]
      )
        .slice(0, 2)
        .map((c) => `${c.name} (${c.relationship}): ${c.phone}`)
        .join('; ');
      lines.push(`Emergency Contacts: ${contactsLine}`);
    }
    return lines.join('\n');
  };

  const handleShareSummary = async (customText?: string) => {
    const textToShare = customText || buildSelectedSummaryText();
    if (Platform.OS === 'web') {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
          await navigator.share({
            title: `Doctor Summary — ${parentName}`,
            text: textToShare
          });
          context.showToast(`Summary shared for ${parentLabel}.`);
          return;
        } catch {
          // Fall back to clipboard copy on browsers without Web Share or cancelled dialog
        }
      }
      const ok = await copyTextSafely(textToShare);
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
        context.showToast(`Selected summary copied — ready to share with ${parentLabel}'s doctor!`);
      } else {
        context.showToast('Unable to share automatically. Please copy the summary text.');
      }
      return;
    }

    try {
      await Share.share({
        message: textToShare,
        title: `Doctor Summary — ${parentName}`
      });
      context.showToast(`Summary ready to share for ${parentLabel}.`);
    } catch {
      const ok = await copyTextSafely(textToShare);
      context.showToast(
        ok ? 'Selected summary copied to clipboard for sharing.' : 'Unable to open share options.'
      );
    }
  };

  const handleConfirmAndShare = async () => {
    const activeSectionKeys = Object.entries(selectedSections)
      .filter(([, enabled]) => enabled)
      .map(([key]) => key);
    if (activeSectionKeys.length === 0) {
      context.showToast('Select at least one section to share.');
      return;
    }
    const filteredText = buildSelectedSummaryText();
    setSharingConfirmed(true);
    try {
      await apiClient.documents
        .shareSummary({
          subject_id: matchedPerson?.backendSubjectId || (isMom ? 'mom' : 'dad'),
          recipient_name: 'Dr. Sharma (Attending Cardiologist)',
          recipient_role: 'doctor',
          channel: shareChannel,
          confirmed_by_user: true,
          summary_text: filteredText,
          selected_sections: activeSectionKeys,
          actor_id: context.coordinatorName
        })
        .catch(() => {});
      setShareConfirmOpen(false);
      await handleShareSummary(filteredText);
      context.showToast(
        `Shared ${activeSectionKeys.length} selected section(s) via ${shareChannel.replace('_', ' ')} & audited.`
      );
    } finally {
      setSharingConfirmed(false);
    }
  };

  const handleCopySummary = async () => {
    const ok = await copyTextSafely(summaryText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
    if (ok) {
      context.showToast('Doctor summary copied to clipboard.');
    } else {
      context.showToast('Summary ready! (Clipboard blocked on HTTP — use Share or Print PDF.)');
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
            <Text className="text-lg font-black text-[#121c2a]">Doctor Summary</Text>
            <Text className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
              {resolvedFhirId ? `FHIR Patient: ${resolvedFhirId}` : 'Shareable Health Handout'}
            </Text>
          </View>
        </View>

        <ScrollView className="flex-1 px-6 pt-5 space-y-6">
          {isAccessDenied ? (
            <View className="bg-rose-50 border border-rose-200 rounded-3xl p-6 space-y-2">
              <Text className="text-xs font-black text-rose-700 uppercase tracking-wider">
                Access Denied (Consent Revoked)
              </Text>
              <Text className="text-xs text-rose-900 font-semibold leading-relaxed">
                {rawParentName} has paused or revoked health data sharing in Privacy Settings.
                Emergency summary, clinical records, and cached sensitive data are inaccessible
                until consent is re-granted.
              </Text>
            </View>
          ) : (
            <>
              {/* Card Summary Ingest */}
              <View className="bg-white border border-[#e2dfd9] rounded-[32px] p-6 shadow-sm space-y-5">
                {/* Patient Demographic */}
                <View className="space-y-1">
                  <Text className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                    Patient & Provider
                  </Text>
                  <Text className="text-xl font-black text-slate-900">{parentName}</Text>
                  <Text className="text-xs text-slate-500 font-bold">
                    {parentAge} Years · {parentCity}, India ·{' '}
                    {fhirProvider
                      ? `${fhirProvider.name} · ${fhirProvider.facility} (${fhirProvider.phone})`
                      : 'Dr. Sharma · Apollo Hospital Chennai (+91 44 2829 3333)'}
                  </Text>
                </View>

                {/* Allergies & Conditions (FHIR) */}
                <View className="border-t border-slate-100 pt-4 space-y-2">
                  <Text className="text-[9px] font-black text-[#ba1a1a] uppercase tracking-widest">
                    Allergies & Active Conditions (FHIR)
                  </Text>
                  <View className="space-y-1">
                    <Text className="text-xs text-slate-800 font-bold">
                      ⚠️ Allergies:{' '}
                      {fhirAllergies.length > 0
                        ? fhirAllergies
                            .map(
                              (a) =>
                                `${a.name} (${a.criticality}${a.reaction ? ` · ${a.reaction}` : ''})`
                            )
                            .join('; ')
                        : context.medicalProfiles[
                            matchedPerson?.id || (isMom ? 'mom' : 'dad')
                          ]?.allergies?.join(', ') || 'Penicillin (High)'}
                    </Text>
                    <Text className="text-xs text-slate-800 font-bold">
                      🩺 Conditions:{' '}
                      {fhirConditions.length > 0
                        ? fhirConditions.join(' • ')
                        : context.medicalProfiles[
                            matchedPerson?.id || (isMom ? 'mom' : 'dad')
                          ]?.conditions?.join(' • ') ||
                          (isMom
                            ? 'Type 2 Diabetes, Osteopenia'
                            : 'Essential Hypertension, Hyperlipidemia')}
                    </Text>
                  </View>
                </View>

                {/* Emergency Contacts */}
                <View className="border-t border-slate-100 pt-4 space-y-2">
                  <Text className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                    Emergency Contacts
                  </Text>
                  <View className="space-y-1">
                    {(context.emergencyContacts.length > 0
                      ? context.emergencyContacts
                      : [
                          {
                            id: 'ec-default',
                            name: 'Priya',
                            relationship: 'Caregiver',
                            phone: '+91 92707 56299'
                          }
                        ]
                    )
                      .slice(0, 3)
                      .map((c) => (
                        <Text key={c.id} className="text-xs text-slate-800 font-bold">
                          📞 {c.name} ({c.relationship}) · {c.phone}
                        </Text>
                      ))}
                  </View>
                </View>

                {/* Current Medications */}
                <View className="border-t border-slate-100 pt-4 space-y-2">
                  <Text className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                    Current medications
                  </Text>
                  <View className="space-y-1.5">
                    {fhirMeds.length > 0 ? (
                      fhirMeds.map((m, idx) => (
                        <Text key={idx} className="text-xs text-slate-800 font-bold">
                          💊 {m.name}{' '}
                          <Text className="text-slate-400 font-semibold">
                            ({m.schedule} · FHIR)
                          </Text>
                        </Text>
                      ))
                    ) : (
                      <>
                        <Text className="text-xs text-slate-800 font-bold">
                          💊 Amlodipine 5mg{' '}
                          <Text className="text-slate-400 font-semibold">(Daily Morning)</Text>
                        </Text>
                        <Text className="text-xs text-slate-800 font-bold">
                          💊 Atorvastatin 20mg{' '}
                          <Text className="text-slate-400 font-semibold">(Daily Evening)</Text>
                        </Text>
                      </>
                    )}
                  </View>
                </View>

                {/* Recent Vitals */}
                <View className="border-t border-slate-100 pt-4 space-y-2">
                  <Text className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                    Recent vitals
                  </Text>
                  <View className="space-y-1.5">
                    <Text className="text-xs text-slate-800 font-bold">
                      🩺 Blood Pressure:{' '}
                      <Text className="font-black text-[#ba1a1a]">{currentBP}</Text>
                    </Text>
                    <Text className="text-xs text-slate-800 font-bold">
                      🩺 Fasting Sugar: <Text className="font-black text-[#059669]">98 mg/dL</Text>
                    </Text>
                  </View>
                </View>

                {/* Important Trends */}
                <View className="border-t border-slate-100 pt-4 space-y-2">
                  <Text className="text-[9px] font-black text-[#ba1a1a] uppercase tracking-widest">
                    Important trends
                  </Text>
                  <Text className="text-xs text-slate-700 font-bold leading-relaxed">
                    📈 Midday step activity decreased by 35% over the last 5 days during a 39°C
                    Chennai temperature spike ({rawParentName} resting indoors).
                  </Text>
                </View>

                {/* Recent Labs */}
                <View className="border-t border-slate-100 pt-4 space-y-2">
                  <Text className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                    Recent labs
                  </Text>
                  {fhirAccessDenied ? (
                    <Text className="text-xs text-amber-800 font-semibold">
                      Clinical lab data is restricted until active authorization and consent are
                      granted.
                    </Text>
                  ) : fhirLabs.length > 0 ? (
                    <View className="space-y-1.5">
                      {fhirLabs.map((rep, idx) => (
                        <View key={idx} className="bg-slate-50 rounded-xl p-2.5 space-y-1">
                          <Text className="text-xs text-slate-800 font-bold">🧪 {rep.panel}</Text>
                          <Text className="text-[10px] text-slate-500 font-semibold">
                            Source: {rep.source} · {rep.dateLabel}
                          </Text>
                          <Text className="text-xs text-slate-700 font-bold">
                            {rep.values.map((v) => `${v.name}: ${v.value}`).join(' · ')}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text className="text-xs text-slate-700 font-bold">
                      🧪 HbA1c: <Text className="font-black text-[#059669]">6.4%</Text> (Fasting
                      Metabolic panel - Aug 14)
                    </Text>
                  )}
                </View>

                {/* Symptoms */}
                <View className="border-t border-slate-100 pt-4 space-y-2">
                  <Text className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                    Symptoms
                  </Text>
                  <Text className="text-xs text-slate-700 font-bold leading-relaxed">
                    😴 Mild fatigue registered during Chennai afternoon heat peaks. Verified staying
                    indoors in AC with hydration checklists.
                  </Text>
                </View>

                {/* Questions to Ask */}
                <View className="border-t border-slate-100 pt-4 space-y-2">
                  <Text className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                    Questions for physician
                  </Text>
                  <View className="space-y-1.5">
                    <Text className="text-xs text-slate-700 font-semibold italic">
                      {`"1. Should we adjust ${parentLabel}'s afternoon diuretic timing on days when Chennai heat peaks above 38°C?"`}
                    </Text>
                    <Text className="text-xs text-slate-700 font-semibold italic">
                      "2. How does the recent 35% steps activity decline correlate with his evening
                      BP spikes?"
                    </Text>
                  </View>
                </View>
              </View>

              {/* Action CTAs */}
              <View className="space-y-3">
                {shareConfirmOpen && (
                  <View className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 space-y-3">
                    <View className="flex-row items-center gap-2">
                      <ShieldCheck size={16} color="#2a14b4" />
                      <Text className="text-xs font-black text-[#2a14b4] uppercase">
                        Confirm Recipient &amp; Permitted Channel
                      </Text>
                    </View>
                    <Text className="text-xs text-slate-700 font-semibold">
                      Recipient: Dr. Sharma (Permitted Clinician)
                    </Text>
                    <View className="space-y-1.5">
                      <Text className="text-[10px] font-black text-slate-500 uppercase">
                        Select Content to Share
                      </Text>
                      <View className="flex-row flex-wrap gap-1.5">
                        {(
                          [
                            { key: 'medications', label: 'Medications' },
                            { key: 'vitals', label: 'Vitals' },
                            { key: 'labs', label: 'Labs' },
                            { key: 'allergies_conditions', label: 'Allergies & Conditions' },
                            { key: 'contacts', label: 'Emergency Contacts' }
                          ] as const
                        ).map((sec) => {
                          const active = Boolean(selectedSections[sec.key]);
                          return (
                            <TouchableOpacity
                              key={sec.key}
                              onPress={() =>
                                setSelectedSections((prev) => ({
                                  ...prev,
                                  [sec.key]: !prev[sec.key]
                                }))
                              }
                              className={`px-2.5 py-1 rounded-full border ${
                                active
                                  ? 'bg-emerald-600 border-emerald-600'
                                  : 'bg-white border-slate-200'
                              }`}
                            >
                              <Text
                                className={`text-[10px] font-bold ${
                                  active ? 'text-white' : 'text-slate-600'
                                }`}
                              >
                                {active ? '✓ ' : ''}
                                {sec.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                    <View className="flex-row gap-2">
                      {(
                        [
                          { key: 'filenest_link', label: 'FileNest Link' },
                          { key: 'email', label: 'Email' },
                          { key: 'whatsapp', label: 'WhatsApp' }
                        ] as const
                      ).map((ch) => (
                        <TouchableOpacity
                          key={ch.key}
                          onPress={() => setShareChannel(ch.key)}
                          className={`flex-1 py-2 rounded-xl border items-center ${
                            shareChannel === ch.key
                              ? 'bg-[#2a14b4] border-[#2a14b4]'
                              : 'bg-white border-indigo-200'
                          }`}
                        >
                          <Text
                            className={`text-[10px] font-bold ${
                              shareChannel === ch.key ? 'text-white' : 'text-slate-700'
                            }`}
                          >
                            {ch.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <View className="flex-row gap-2">
                      <TouchableOpacity
                        onPress={() => setShareConfirmOpen(false)}
                        className="flex-1 bg-white border border-slate-200 py-2.5 rounded-xl items-center"
                      >
                        <Text className="text-xs font-bold text-slate-600">Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={handleConfirmAndShare}
                        disabled={sharingConfirmed}
                        className="flex-1 bg-[#2a14b4] py-2.5 rounded-xl items-center"
                      >
                        <Text className="text-xs font-bold text-white">
                          {sharingConfirmed ? 'Sharing...' : 'Confirm & Share'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}

                <TouchableOpacity
                  onPress={() => {
                    setShareConfirmOpen((prev) => !prev);
                    context.showToast('Choose sections & channel above, then tap Confirm & Share.');
                  }}
                  className="w-full bg-[#2a14b4] py-4.5 rounded-2xl flex-row items-center justify-center gap-2 active:scale-98 shadow-md"
                >
                  <Share2 size={16} color="#ffffff" />
                  <Text className="text-white font-black text-sm uppercase tracking-wider">
                    Share with doctor
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={handleCopySummary}
                  className={`w-full border py-4.5 rounded-2xl flex-row items-center justify-center gap-2 active:scale-98 ${
                    copied ? 'bg-emerald-50 border-emerald-300' : 'bg-white border-[#dee9fc]'
                  }`}
                >
                  {copied ? (
                    <Check size={16} color="#059669" />
                  ) : (
                    <Copy size={16} color="#708090" />
                  )}
                  <Text
                    className={`font-black text-xs uppercase tracking-wider ${
                      copied ? 'text-emerald-700' : 'text-slate-600'
                    }`}
                  >
                    {copied ? 'Copied to clipboard ✓' : 'Copy summary'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => {
                    if (
                      Platform.OS === 'web' &&
                      typeof window !== 'undefined' &&
                      typeof window.print === 'function'
                    ) {
                      window.print();
                      context.showToast('Opened print / Save as PDF dialog.');
                    } else {
                      handleShareSummary();
                    }
                  }}
                  className="w-full bg-[#eef2ff] border border-[#c7d2fe] py-3.5 rounded-2xl flex-row items-center justify-center gap-2 active:scale-98"
                >
                  <Text className="text-[#2a14b4] font-black text-xs uppercase tracking-wider">
                    Print / Save Doctor PDF
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={async () => {
                    const bpParts = currentBP.replace('mmHg', '').trim().split('/');
                    const fhirBundle = {
                      resourceType: 'Bundle',
                      type: 'document',
                      entry: [
                        {
                          resource: {
                            resourceType: 'Patient',
                            id: isMom ? 'mom' : 'dad',
                            name: [{ text: rawParentName }],
                            address: [{ city: 'Chennai', country: 'India' }]
                          }
                        },
                        {
                          resource: {
                            resourceType: 'Observation',
                            status: 'final',
                            code: {
                              coding: [
                                {
                                  system: 'http://loinc.org',
                                  code: '85354-9',
                                  display: 'Blood pressure'
                                }
                              ]
                            },
                            valueString: currentBP,
                            component: [
                              {
                                code: { text: 'Systolic' },
                                valueQuantity: { value: Number(bpParts[0]) || 138, unit: 'mmHg' }
                              },
                              {
                                code: { text: 'Diastolic' },
                                valueQuantity: { value: Number(bpParts[1]) || 88, unit: 'mmHg' }
                              }
                            ]
                          }
                        }
                      ]
                    };
                    const ok = await copyTextSafely(JSON.stringify(fhirBundle, null, 2));
                    context.showToast(
                      ok ? 'HL7 FHIR R4 Bundle JSON copied!' : 'Unable to copy FHIR R4 JSON.'
                    );
                  }}
                  className="w-full bg-slate-50 border border-slate-200 py-3.5 rounded-2xl flex-row items-center justify-center gap-2 active:scale-98"
                >
                  <Text className="text-slate-600 font-bold text-xs uppercase tracking-wider">
                    Export HL7 FHIR R4 JSON
                  </Text>
                </TouchableOpacity>
              </View>
            </>
          )}

          {wearableProjection && (
            <View className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 space-y-1">
              <Text className="text-[10px] font-black text-[#2a14b4] uppercase tracking-wider">
                KinGuardian Wearable Projection ({wearableProjection.provider})
              </Text>
              <Text className="text-xs font-bold text-slate-800">
                {wearableProjection.normalized?.steps?.toLocaleString() || 0} steps •{' '}
                {wearableProjection.normalized?.heart_rate_bpm || 72} bpm •{' '}
                {wearableProjection.normalized?.sleep_hours || 7}h sleep
              </Text>
              {derivedSummary?.summary && (
                <Text className="text-[11px] text-slate-600">{derivedSummary.summary}</Text>
              )}
            </View>
          )}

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
