import { useContext, useRef, useState } from 'react';
import { Platform, View, Text, TextInput, TouchableOpacity, ScrollView } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { AppContext } from '../../src/store/AppContext';
import { BottomNavBar } from '../../src/components/Navigation';
import { DeviceFrame } from '../../src/components/DeviceFrame';
import { SimulatorControls } from '../../src/components/SimulatorControls';
import { useRouter } from 'expo-router';
import { formatAIResponse, generateIntelligentHealthcareAnswer } from '../../src/utils/aiFormatter';
import { apiClient } from '../../src/services/api-client/client';
import { useAuth } from '../../src/hooks/useAuth';
import { A2UIMessage, A2UISurfaceRenderer, DraftActionStatus } from '../../src/components/A2UISurfaceRenderer';
import {
  classifyFhirSaveError,
  pickClinicalDocument,
  SUBJECT_UUID_REGEX,
  UploadableDocument
} from '../../src/utils/documentUpload';
import {
  Sparkles,
  Mic,
  Camera,
  Paperclip,
  Send,
  ChevronDown,
  ChevronUp,
  CheckCircle2
} from 'lucide-react-native';

interface ChatSource {
  title:
    'Medication history' | 'Blood pressure readings' | 'Appointment' | 'Uploaded reports' | string;
  detail: string;
}

interface ChatMessageItem {
  id: string;
  sender: 'user' | 'kinguardian';
  text: string;
  sources?: ChatSource[];
  suggestedActions?: string[];
  a2uiMessages?: A2UIMessage[];
  proposedAction?: {
    action_type: string;
    title: string;
    subject_id?: string;
    requires_approval: boolean;
    policy_permitted: boolean;
    status: string;
  };
}

export default function CoordinatorAskRoute() {
  const context = useContext(AppContext);
  const { authMode, isDemoSession, user } = useAuth();
  const canUploadAndApprove =
    authMode === 'backend' && !isDemoSession && user?.role === 'coordinator';
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [recording, setRecording] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [draftStates, setDraftStates] = useState<Record<string, DraftActionStatus>>({});
  const savingDraftIdsRef = useRef<Set<string>>(new Set());
  const mediaRecorderRef = useRef<any>(null);
  const speechRecRef = useRef<any>(null);
  const [expandedMessageId, setExpandedMessageId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([
    {
      id: 'msg-welcome',
      sender: 'kinguardian',
      text: "Ask anything about Mom & Dad's health status, wearable sensors, daily checklists, or clinic reports."
    }
  ]);

  if (!context) return null;

  const handleAsk = async (customQuery?: string) => {
    const activeQuery = customQuery || query;
    if (!activeQuery.trim() || loading) return;

    const userMsg: ChatMessageItem = {
      id: `msg-${Date.now()}-user`,
      sender: 'user',
      text: activeQuery
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!customQuery) {
      setQuery('');
    }
    setLoading(true);

    const mentionsMom = /\b(mom|mother|mummy|lakshmi)\b/i.test(activeQuery);
    const momPerson = context.people.find(
      (p) => p.id === 'mom' || (p.relationship || '').toLowerCase().includes('mother')
    );
    const matchedPerson =
      (mentionsMom && momPerson) ||
      context.people.find((p) => p.id === context.currentPersonId) ||
      context.people[0];
    const subjectName = matchedPerson?.name || 'your parent';

    if (!context.consentApproved || (mentionsMom && !momPerson)) {
      setLoading(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}-denied`,
          sender: 'kinguardian',
          text:
            mentionsMom && !momPerson
              ? 'I cannot share information about Mom because you are not authorized for her profile. I can only answer questions about family members you have active permission for.'
              : `Access restricted: Active parent consent is required before AI can summarize ${subjectName}'s health data.`
        }
      ]);
      return;
    }

    const medsList = (context.medications || [])
      .map((m) => `${m.name} ${m.dose || ''} (${m.scheduledTime || 'scheduled'}, ${m.status})`)
      .join('; ');
    const apptsList = (context.appointments || [])
      .map((a) => `${a.specialty} with ${a.doctorName} at ${a.location} (${a.date} ${a.time})`)
      .join('; ');
    const careContextParts: string[] = [];
    if (medsList) careContextParts.push(`Medications: ${medsList}`);
    if (apptsList) careContextParts.push(`Appointments: ${apptsList}`);

    let rawResult: any = null;
    let aiUnavailableFallback = false;
    try {
      const jsonRes = await apiClient.ai.ask({
        query: activeQuery,
        patientName: subjectName,
        currentBP: context.currentBP || '120/80 mmHg',
        provider: 'auto',
        language: 'auto',
        subjectId: matchedPerson?.backendSubjectId || undefined,
        conversationId: conversationId || undefined,
        careContext: careContextParts.length > 0 ? careContextParts.join('\n') : undefined
      });
      if (jsonRes?.data) {
        rawResult = jsonRes.data;
        if (rawResult?.conversation_id) {
          setConversationId(String(rawResult.conversation_id));
        }
      }
    } catch (err: any) {
      if (err?.statusCode === 403 || err?.status === 403) {
        setLoading(false);
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-${Date.now()}-denied`,
            sender: 'kinguardian',
            text: `Access restricted: Active parent consent is required to summarize ${subjectName}'s data.`
          }
        ]);
        return;
      }
      aiUnavailableFallback = true;
    }

    if (!rawResult) {
      aiUnavailableFallback = true;
      rawResult = generateIntelligentHealthcareAnswer(activeQuery, subjectName, context.currentBP);
    }

    const formatted = formatAIResponse(rawResult);
    const aiSources: ChatSource[] = formatted.citations.map((c) => ({
      title: 'Clinical Telemetry',
      detail: c
    }));

    const aiMsg: ChatMessageItem = {
      id: `msg-${Date.now()}-ai`,
      sender: 'kinguardian',
      text: aiUnavailableFallback
        ? `Live AI service is temporarily unavailable — showing safe local fallback:\n\n${formatted.answer}\n\n(Home, Medications, Check-ins, and Appointments remain fully usable.)`
        : formatted.answer,
      sources: aiSources,
      suggestedActions: formatted.suggestedFollowUps,
      a2uiMessages: Array.isArray(rawResult?.a2ui_messages) ? rawResult.a2ui_messages : undefined,
      proposedAction: rawResult?.proposed_action
    };

    setLoading(false);
    setMessages((prev) => [...prev, aiMsg]);
  };

  const handleVoicePress = async () => {
    if (loading) return;
    if (recording) {
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
        speechRecRef.current?.stop?.();
      } catch {
        // ignore stop errors
      }
      setRecording(false);
      return;
    }

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const win = window as any;
      if (win.navigator?.mediaDevices?.getUserMedia && typeof win.MediaRecorder !== 'undefined') {
        try {
          const stream = await win.navigator.mediaDevices.getUserMedia({ audio: true });
          const chunks: any[] = [];
          const recorder = new win.MediaRecorder(stream);
          mediaRecorderRef.current = recorder;
          recorder.ondataavailable = (e: any) => {
            if (e.data && e.data.size > 0) chunks.push(e.data);
          };
          recorder.onstop = () => {
            stream.getTracks().forEach((t: any) => t.stop());
            setRecording(false);
            const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
            const reader = new FileReader();
            reader.onloadend = async () => {
              const b64 = String(reader.result || '').split(',')[1];
              if (!b64) return;
              try {
                const activePerson =
                  context.people.find((p) => p.id === context.currentPersonId) || context.people[0];
                const stt = await apiClient.ai.stt({
                  subject_id: activePerson?.backendSubjectId || context.currentPersonId || 'dad',
                  audio_base64: b64,
                  mime_type: recorder.mimeType || 'audio/webm'
                });
                const spoken = stt?.data?.transcript?.trim();
                if (spoken) handleAsk(spoken);
                else context.showToast('Could not hear clearly. Please try again.');
              } catch {
                context.showToast('Voice transcription unavailable right now.');
              }
            };
            reader.readAsDataURL(blob);
          };
          setRecording(true);
          context.showToast('Listening... Tap Voice again to stop.');
          recorder.start();
          return;
        } catch {
          // fall through to Web Speech API
        }
      }

      const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (SpeechRec) {
        const recognition = new SpeechRec();
        recognition.lang = 'en-IN';
        recognition.interimResults = false;
        speechRecRef.current = recognition;
        recognition.onresult = (event: any) => {
          const spoken = event?.results?.[0]?.[0]?.transcript?.trim();
          setRecording(false);
          if (spoken) handleAsk(spoken);
        };
        recognition.onerror = () => {
          setRecording(false);
          context.showToast('Microphone unavailable. Please type your question.');
        };
        setRecording(true);
        recognition.start();
        return;
      }
    }

    context.showToast('Microphone permission is required for voice input.');
  };

  const uploadClinicalFile = async (picked: UploadableDocument) => {
    if (loading || !canUploadAndApprove) return;
    const matchedPerson =
      context.people.find((p) => p.id === context.currentPersonId) || context.people[0];
    const subjectName = matchedPerson?.name || context.primaryParentName || 'Parent';
    const backendSubjectId = matchedPerson?.backendSubjectId;
    if (!backendSubjectId || !SUBJECT_UUID_REGEX.test(backendSubjectId)) {
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}-nosubj`,
          sender: 'kinguardian',
          text: 'Cannot upload: no valid synced care subject ID is selected.'
        }
      ]);
      return;
    }

    setMessages((prev) => [
      ...prev,
      {
        id: `msg-${Date.now()}-upload`,
        sender: 'user',
        text: `Uploaded document for local extraction: ${picked.name}`
      }
    ]);
    setLoading(true);
    try {
      const jsonRes = await apiClient.ai.extractDocument({
        file: picked,
        subject_id: backendSubjectId,
        patient_name: subjectName,
        current_bp: context.currentBP || '120/80 mmHg',
        conversation_id: conversationId || undefined
      });
      const rawResult = jsonRes?.data || jsonRes;
      if (rawResult?.conversation_id) {
        setConversationId(String(rawResult.conversation_id));
      }
      const formatted = formatAIResponse(rawResult);
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-${Date.now()}-doc`,
          sender: 'kinguardian',
          text: formatted.answer,
          sources: formatted.citations.map((c) => ({ title: 'Document Reader', detail: c })),
          suggestedActions: formatted.suggestedFollowUps,
          a2uiMessages: Array.isArray(rawResult?.a2ui_messages)
            ? rawResult.a2ui_messages
            : undefined
        }
      ]);
    } catch (err: any) {
      const text =
        err?.statusCode === 403 || err?.status === 403
          ? 'Access denied: coordinator role and active document consent are required.'
          : err?.message || 'Unable to process uploaded file locally right now.';
      setMessages((prev) => [
        ...prev,
        { id: `msg-${Date.now()}-doc-err`, sender: 'kinguardian', text }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleA2UIAction = async (actionName: string, actionCtx?: Record<string, any>) => {
    if (actionName !== 'approve_fhir_write' || !canUploadAndApprove) return;

    const draftId = String(actionCtx?.draft_id || '').trim();
    const resourceType = actionCtx?.resource_type as
      | 'Observation'
      | 'MedicationStatement'
      | undefined;
    const subjectId = String(actionCtx?.subject_id || '').trim();
    if (
      !draftId ||
      !subjectId ||
      (resourceType !== 'Observation' && resourceType !== 'MedicationStatement')
    ) {
      return;
    }

    const existingState = draftStates[draftId]?.state;
    if (
      savingDraftIdsRef.current.has(draftId) ||
      existingState === 'saving' ||
      existingState === 'committed' ||
      existingState === 'needs_check'
    ) {
      return;
    }

    savingDraftIdsRef.current.add(draftId);
    setDraftStates((prev) => ({
      ...prev,
      [draftId]: { state: 'saving', message: 'Saving record with coordinator approval...' }
    }));

    try {
      const res = await apiClient.ai.confirmFhirWrite({
        draft_id: draftId,
        resource_type: resourceType,
        subject_id: subjectId,
        approved: true
      });
      const confirmedUpstream = Boolean(res?.data?.upstream_fhir_committed);
      setDraftStates((prev) => ({
        ...prev,
        [draftId]: confirmedUpstream
          ? { state: 'committed', message: 'Saved to Health Record.' }
          : {
              state: 'rejected',
              message:
                'Draft was not confirmed as saved to the health record server. Check status before retrying.'
            }
      }));
    } catch (err: any) {
      setDraftStates((prev) => ({
        ...prev,
        [draftId]: classifyFhirSaveError(err)
      }));
    } finally {
      savingDraftIdsRef.current.delete(draftId);
    }
  };

  const handleCameraPress = async () => {
    if (loading || !canUploadAndApprove) return;
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        context.showToast('Camera permission denied.');
        return;
      }
      const res = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.9
      });
      if (!res.canceled && res.assets?.[0]) {
        const asset = res.assets[0];
        await uploadClinicalFile({
          uri: asset.uri,
          name: asset.fileName || 'captured_medical_photo.jpg',
          type: asset.mimeType || 'image/jpeg'
        });
      }
    } catch {
      context.showToast('Camera is unavailable on this device.');
    }
  };

  const handleAttachPress = async () => {
    if (loading || !canUploadAndApprove) return;
    try {
      const picked = await pickClinicalDocument();
      if (!picked) return;
      await uploadClinicalFile(picked);
    } catch {
      context.showToast('Unable to open file picker.');
    }
  };

  const quickPrompts = [
    'How is Dad doing?',
    'What changed this week?',
    'Did Dad take his evening medication?',
    "What happened at Dad's appointment?",
    'What should I ask the doctor?'
  ];

  return (
    <DeviceFrame>
      <View className="flex-1 relative bg-[#f2f2f7]">
        {/* Header Title */}
        <View className="px-6 py-5 border-b border-neutral-100 bg-white flex-row items-center justify-between">
          <View>
            <Text className="text-xl font-bold text-neutral-900 tracking-tight">
              Ask KinGuardian
            </Text>
            <Text className="text-xs text-neutral-400 font-semibold mt-0.5">
              Ask anything about your family's health &amp; care
            </Text>
          </View>
          <Sparkles size={20} color="#af52de" fill="#af52de" />
        </View>

        <View className="px-5 pt-2">
          <Text className="text-[10px] text-neutral-400 font-semibold text-center">
            AI summaries use authorized family telemetry and are not a clinical diagnosis.
          </Text>
        </View>

        <ScrollView className="flex-1 px-5 pt-4 space-y-5">
          {/* Messages list */}
          <View className="space-y-4 pt-1">
            {messages.map((msg) => {
              const isUser = msg.sender === 'user';
              const isExpanded = expandedMessageId === msg.id;

              return (
                <View
                  key={msg.id}
                  className={`w-full flex-row ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <View
                    className={`max-w-[85%] rounded-2xl p-4 border ${
                      isUser
                        ? 'bg-[#007aff] border-[#007aff] rounded-br-none'
                        : 'bg-white border-neutral-100 rounded-bl-none shadow-sm space-y-2.5'
                    }`}
                  >
                    {!isUser && (
                      <View className="flex-row items-center gap-1.5 mb-0.5">
                        <Sparkles size={12} color="#af52de" fill="#af52de" />
                        <Text className="text-[9px] font-bold uppercase tracking-wider text-[#af52de]">
                          KinGuardian AI
                        </Text>
                      </View>
                    )}

                    <Text
                      className={`text-xs leading-relaxed ${isUser ? 'text-white font-semibold' : 'text-neutral-700 font-semibold'}`}
                    >
                      {isUser ? msg.text : formatAIResponse(msg.text).answer}
                    </Text>

                    {!isUser && msg.a2uiMessages && msg.a2uiMessages.length > 0 && (
                      <A2UISurfaceRenderer
                        messages={msg.a2uiMessages}
                        onAction={handleA2UIAction}
                        draftStates={draftStates}
                        compact
                      />
                    )}

                    {!isUser && msg.proposedAction && (
                      <View className="mt-2 p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                        <Text className="text-[10px] font-extrabold text-amber-800 uppercase tracking-wider">
                          {msg.proposedAction.policy_permitted
                            ? 'AI Action Proposal (Approval Required)'
                            : 'Action Blocked by Policy'}
                        </Text>
                        <Text className="text-xs font-bold text-neutral-800">
                          {msg.proposedAction.title}
                        </Text>
                        {msg.proposedAction.policy_permitted &&
                          msg.proposedAction.status === 'pending_approval' && (
                            <TouchableOpacity
                              onPress={async () => {
                                try {
                                  await apiClient.ai
                                    .executeAction({
                                      action_type: msg.proposedAction!.action_type,
                                      title: msg.proposedAction!.title,
                                      subject_id: msg.proposedAction!.subject_id,
                                      family_id: context.activeFamilyId,
                                      approved: true,
                                      actor_id: context.coordinatorName
                                    })
                                    .catch(() => {});
                                  context.assignCareTask({
                                    id: `task-ai-${Date.now()}`,
                                    personId: context.currentPersonId || 'dad',
                                    title: msg.proposedAction!.title,
                                    status: 'pending',
                                    dueAt: 'Today',
                                    priority: 'medium',
                                    assignedTo: 'Caregiver Priya'
                                  });
                                  setMessages((prev) =>
                                    prev.map((m) =>
                                      m.id === msg.id && m.proposedAction
                                        ? {
                                            ...m,
                                            proposedAction: {
                                              ...m.proposedAction,
                                              status: 'executed'
                                            }
                                          }
                                        : m
                                    )
                                  );
                                  context.showToast('Care task approved & created!');
                                } catch {
                                  context.showToast('Could not execute action.');
                                }
                              }}
                              className="bg-[#34c759] py-2 px-3 rounded-lg self-start"
                            >
                              <Text className="text-white text-[11px] font-bold">
                                Approve &amp; Create Care Task
                              </Text>
                            </TouchableOpacity>
                          )}
                        {msg.proposedAction.status === 'executed' && (
                          <Text className="text-[11px] font-bold text-emerald-700">
                            ✓ Approved &amp; created in Care Tasks
                          </Text>
                        )}
                      </View>
                    )}

                    {/* AI Expandable Sources Transparency */}
                    {!isUser && msg.sources && msg.sources.length > 0 && (
                      <View className="pt-2 border-t border-neutral-100 space-y-2">
                        <TouchableOpacity
                          onPress={() => setExpandedMessageId(isExpanded ? null : msg.id)}
                          className="flex-row items-center justify-between"
                        >
                          <Text className="text-[9px] font-bold text-neutral-400 uppercase tracking-wider">
                            Based on
                          </Text>
                          <View className="flex-row items-center gap-1">
                            <Text className="text-[9px] font-bold text-[#af52de] uppercase">
                              {isExpanded ? 'Hide Sources' : `${msg.sources.length} Sources`}
                            </Text>
                            {isExpanded ? (
                              <ChevronUp size={11} color="#af52de" />
                            ) : (
                              <ChevronDown size={11} color="#af52de" />
                            )}
                          </View>
                        </TouchableOpacity>

                        {isExpanded && (
                          <View className="space-y-1.5 bg-neutral-50 p-2.5 rounded-xl border border-neutral-100/50">
                            {msg.sources.map((src, sIdx) => (
                              <View key={sIdx} className="space-y-0.5">
                                <View className="flex-row items-center gap-1.5">
                                  <CheckCircle2 size={9} color="#34c759" />
                                  <Text className="text-[10px] font-bold text-neutral-800">
                                    {src.title}
                                  </Text>
                                </View>
                                <Text className="text-[9px] text-neutral-400 font-semibold pl-3.5">
                                  {src.detail}
                                </Text>
                              </View>
                            ))}
                          </View>
                        )}
                      </View>
                    )}

                    {msg.suggestedActions && msg.suggestedActions.length > 0 ? (
                      <View className="pt-3 border-t border-neutral-100 flex-row flex-wrap gap-2">
                        {msg.suggestedActions.map((action, aIdx) => (
                          <TouchableOpacity
                            key={aIdx}
                            onPress={() => {
                              if (
                                action === 'Call Dad' ||
                                action === `Call ${context.primaryParentName}` ||
                                action
                                  .toLowerCase()
                                  .includes(context.primaryParentName.toLowerCase())
                              ) {
                                context.setCheckInOpen(true);
                              } else if (
                                action === 'View medication' ||
                                action === 'Review BP trend'
                              ) {
                                router.push('/care');
                              } else if (action === 'View parent profile') {
                                router.push('/parent/dad');
                              } else {
                                context.showToast(`Action triggered: "${action}"`);
                              }
                            }}
                            className="bg-blue-50/60 border border-blue-100/50 px-3 py-1.5 rounded-full active:scale-95"
                          >
                            <Text className="text-[9px] font-bold text-[#007aff] uppercase">
                              {action}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })}

            {loading && (
              <View className="w-full flex-row justify-start">
                <View className="bg-white border border-neutral-100 rounded-2xl rounded-bl-none p-4 shadow-sm flex-row items-center gap-2">
                  <Sparkles size={12} color="#af52de" />
                  <Text className="text-xs text-neutral-400 italic font-semibold">
                    Ingesting device telemetry...
                  </Text>
                </View>
              </View>
            )}
          </View>

          {/* Quick Prompts List */}
          <View className="space-y-2">
            <Text className="text-[10px] font-bold uppercase text-neutral-400 tracking-wider pl-1">
              Quick prompts
            </Text>
            <View className="space-y-2">
              {quickPrompts.map((prompt, idx) => (
                <TouchableOpacity
                  key={idx}
                  onPress={() => handleAsk(prompt)}
                  className="bg-white border border-neutral-100 rounded-xl p-4 shadow-xs flex-row justify-between items-center active:scale-99"
                >
                  <Text className="text-xs font-bold text-neutral-700 flex-1">{prompt}</Text>
                  <Sparkles size={12} color="#8e8e93" />
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Input Box and Actions Panel */}
          <View className="bg-white border border-neutral-100 rounded-2xl p-5 shadow-sm space-y-4">
            <View className="flex-row items-center bg-neutral-100 border border-neutral-200/50 rounded-full px-4 py-0.5">
              <TextInput
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={() => handleAsk()}
                returnKeyType="send"
                placeholder="Ask anything…"
                placeholderTextColor="#8e8e93"
                className="flex-1 py-3 text-xs text-neutral-800 font-semibold"
              />
              <TouchableOpacity
                onPress={() => handleAsk()}
                className="p-1.5 bg-[#007aff] rounded-full"
              >
                <Send size={11} color="#ffffff" />
              </TouchableOpacity>
            </View>

            {/* Bottom Actions grid */}
            <View className="flex-row justify-around gap-2.5 pt-1">
              <TouchableOpacity
                onPress={handleVoicePress}
                className={`flex-row items-center gap-1.5 px-4 py-2.5 border rounded-xl active:scale-95 ${
                  recording ? 'bg-red-50 border-red-200' : 'bg-neutral-50 border-neutral-100'
                }`}
              >
                <Mic size={14} color={recording ? '#dc2626' : '#8e8e93'} />
                <Text
                  className={`text-[10px] font-bold uppercase ${
                    recording ? 'text-red-600' : 'text-neutral-600'
                  }`}
                >
                  {recording ? 'Stop' : 'Voice'}
                </Text>
              </TouchableOpacity>

              {canUploadAndApprove && (
                <TouchableOpacity
                  testID="coordinator-camera-doc-btn"
                  onPress={handleCameraPress}
                  className="flex-row items-center gap-1.5 px-4 py-2.5 bg-neutral-50 border border-neutral-100 rounded-xl active:scale-95"
                >
                  <Camera size={14} color="#8e8e93" />
                  <Text className="text-[10px] font-bold text-neutral-600 uppercase">Camera</Text>
                </TouchableOpacity>
              )}

              {canUploadAndApprove && (
                <TouchableOpacity
                  testID="coordinator-upload-doc-btn"
                  onPress={handleAttachPress}
                  className="flex-row items-center gap-1.5 px-4 py-2.5 bg-neutral-50 border border-neutral-100 rounded-xl active:scale-95"
                >
                  <Paperclip size={14} color="#8e8e93" />
                  <Text className="text-[10px] font-bold text-neutral-600 uppercase">Attach</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          <View className="h-28" />
        </ScrollView>

        <BottomNavBar
          activeTab="ask"
          currentScreen="doctor_consult"
          onTabChange={(tab) => {
            if (tab === 'home') router.push('/(coordinator)');
            else if (tab === 'parents') router.push('/(coordinator)/parents');
            else if (tab === 'care') router.push('/(coordinator)/care');
            else if (tab === 'profile') router.push('/(coordinator)/profile');
          }}
          onOpenQuickActions={() => context.setQuickActionsOpen(true)}
          onOpenAskAI={() => {}}
        />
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
