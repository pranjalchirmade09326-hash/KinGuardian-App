import React, { useState, useEffect, useRef, useContext } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform
} from 'react-native';
import { Sparkles, Send, X, FileText, Upload } from 'lucide-react-native';
import { formatAIResponse } from '../utils/aiFormatter';
import { apiClient } from '../services/api-client/client';
import { AppContext } from '../store/AppContext';
import { useAuth } from '../hooks/useAuth';
import { A2UIMessage, A2UISurfaceRenderer, DraftActionStatus } from './A2UISurfaceRenderer';
import {
  classifyFhirSaveError,
  pickClinicalDocument,
  SUBJECT_UUID_REGEX,
  UploadableDocument
} from '../utils/documentUpload';

export type { UploadableDocument };

function buildDemoSampleAiResponse(
  queryText: string,
  subjectName: string,
  currentBP: string
): { answer: string; citations: string[]; suggestedFollowUps: string[] } {
  const qLow = queryText.toLowerCase();
  const emergencyNote =
    'If this is urgent or a medical emergency, please call emergency services (112 or 108) right away.';
  let detail = `Sample check for ${subjectName}: recent fictional demo readings show BP ${currentBP}, resting HR 72 bpm, and morning medication logged on schedule.`;
  if (qLow.includes('medication') || qLow.includes('pill') || qLow.includes('medicine')) {
    detail = `Sample medication view for ${subjectName}: Amlodipine 5mg (morning) is marked taken in fictional demo data; Atorvastatin 20mg is scheduled for 8:00 PM.`;
  } else if (qLow.includes('appointment') || qLow.includes('doctor') || qLow.includes('visit')) {
    detail = `Sample schedule for ${subjectName}: fictional demo calendar lists a Cardiology follow-up with Dr. Rao at Apollo Clinic tomorrow at 10:30 AM IST.`;
  }
  return {
    answer: `Demo Mode Sample (Fictional Data — Offline)\n\n${detail}\n\n${emergencyNote}`,
    citations: ['Demo Mode • Fictional Sample Data (No Server Call)'],
    suggestedFollowUps: [
      `How is ${subjectName}'s blood pressure trending?`,
      `List ${subjectName}'s sample medications`
    ]
  };
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'ai';
  senderName: string;
  text: string;
  timestamp: string;
  citations?: string[];
  suggestedFollowUps?: string[];
  a2uiMessages?: A2UIMessage[];
}

interface AskKinGuardianModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialQuery?: string;
  currentSubject: string;
  pickDocumentFile?: () => Promise<UploadableDocument | null>;
}

export const AskKinGuardianModal: React.FC<AskKinGuardianModalProps> = ({
  isOpen,
  onClose,
  initialQuery,
  currentSubject,
  pickDocumentFile
}) => {
  const context = useContext(AppContext);
  const { authMode, isDemoSession, user } = useAuth();
  const canUploadAndApprove = authMode === 'backend' && !isDemoSession && user?.role === 'coordinator';
  const primaryParentName = context?.primaryParentName || 'Dad';
  const secondaryParentName = context?.secondaryParentName || 'Mom';
  const coordinatorName = context?.coordinatorName || 'You';
  const coordinatorFirstName = coordinatorName.split(' ')[0] || 'there';

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      sender: 'ai',
      senderName: 'KinGuardian AI',
      text: `Hello ${coordinatorFirstName}! I'm KinGuardian, your family's concierge medical AI. I continuously monitor ${primaryParentName} and ${secondaryParentName}'s vitals, activity data, and care team instructions. What would you like to review today?`,
      timestamp: 'Just now',
      citations: ['Connected Devices: Omron BP, Apple Health, Dexcom G7'],
      suggestedFollowUps: [
        `When was ${primaryParentName}'s last blood test?`,
        `Why is ${primaryParentName}'s blood pressure elevated?`,
        `Did ${secondaryParentName} take her meds today?`,
        'Check upcoming doctor appointments'
      ]
    }
  ]);
  const [inputQuery, setInputQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [draftStates, setDraftStates] = useState<Record<string, DraftActionStatus>>({});
  const savingDraftIdsRef = useRef<Set<string>>(new Set());
  const scrollViewRef = useRef<ScrollView>(null);

  const resolveActiveSubject = () => {
    const matchedParent =
      context?.familyMembers.find(
        (p) => p.id === currentSubject || p.backendSubjectId === currentSubject
      ) || context?.familyMembers[0];
    const subjectName =
      matchedParent?.name ||
      (currentSubject === 'mom'
        ? context?.secondaryParentName || 'Mom'
        : context?.primaryParentName || 'Dad');
    return { matchedParent, subjectName, backendSubjectId: matchedParent?.backendSubjectId };
  };

  const handleUploadDocument = async () => {
    if (loading || !canUploadAndApprove) return;
    const { subjectName, backendSubjectId } = resolveActiveSubject();
    if (!backendSubjectId || !SUBJECT_UUID_REGEX.test(backendSubjectId)) {
      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          sender: 'ai',
          senderName: 'KinGuardian AI',
          text: 'Cannot upload: no valid synced care subject ID is selected.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
      return;
    }

    const picked = await (pickDocumentFile ? pickDocumentFile() : pickClinicalDocument());
    if (!picked) return;

    setMessages((prev) => [
      ...prev,
      {
        id: `user-doc-${Date.now()}`,
        sender: 'user',
        senderName: coordinatorName,
        text: `Uploaded document for local extraction: ${picked.name}`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }
    ]);
    setLoading(true);

    try {
      const jsonRes = await apiClient.ai.extractDocument({
        file: picked,
        subject_id: backendSubjectId,
        patient_name: subjectName,
        current_bp: context?.currentBP || '120/80 mmHg'
      });
      const rawResult = jsonRes?.data || jsonRes;
      const formatted = formatAIResponse(rawResult);
      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          sender: 'ai',
          senderName: 'KinGuardian AI',
          text: formatted.answer,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          citations: formatted.citations,
          suggestedFollowUps: formatted.suggestedFollowUps,
          a2uiMessages: Array.isArray(rawResult?.a2ui_messages)
            ? rawResult.a2ui_messages
            : undefined
        }
      ]);
    } catch (err: any) {
      const detail =
        err?.statusCode === 403 || err?.status === 403
          ? 'Access denied: coordinator role and active document consent are required.'
          : err?.message || 'Unable to process uploaded file locally right now.';
      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          sender: 'ai',
          senderName: 'KinGuardian AI',
          text: detail,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleA2UIAction = async (actionName: string, actionCtx?: Record<string, any>) => {
    if (actionName !== 'approve_fhir_write') return;

    if (!canUploadAndApprove) {
      return;
    }

    const draftId = String(actionCtx?.draft_id || '').trim();
    const resourceType = actionCtx?.resource_type as 'Observation' | 'MedicationStatement' | undefined;
    const subjectId = String(actionCtx?.subject_id || '').trim();
    if (!draftId || !subjectId || (resourceType !== 'Observation' && resourceType !== 'MedicationStatement')) {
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

  useEffect(() => {
    if (initialQuery && isOpen) {
      handleSend(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery, isOpen]);

  const handleSend = async (queryText: string) => {
    const text = queryText.trim();
    if (!text || loading) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      sender: 'user',
      senderName: coordinatorName,
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputQuery('');
    setLoading(true);

    try {
      const matchedParent =
        context?.familyMembers.find(
          (p) => p.id === currentSubject || p.backendSubjectId === currentSubject
        ) || context?.familyMembers[0];
      const subjectName =
        matchedParent?.name ||
        (currentSubject === 'mom'
          ? context?.secondaryParentName || 'Mom'
          : context?.primaryParentName || 'Dad');

      // Build real care context from the active user's medications & appointments
      const medsList = (context?.medications || [])
        .map((m) => `${m.name} ${m.dose || ''} (${m.scheduledTime || 'scheduled'}, ${m.status})`)
        .join('; ');
      const apptsList = (context?.appointments || [])
        .map((a) => `${a.specialty} with ${a.doctorName} at ${a.location} (${a.date} ${a.time})`)
        .join('; ');
      const careContextParts: string[] = [];
      if (medsList) careContextParts.push(`Medications: ${medsList}`);
      if (apptsList) careContextParts.push(`Appointments: ${apptsList}`);

      let rawResult: any = null;
      const backendSubjectId = matchedParent?.backendSubjectId;

      if (isDemoSession || authMode === 'demo') {
        rawResult = buildDemoSampleAiResponse(
          text,
          subjectName,
          context?.currentBP || '120/80 mmHg'
        );
      } else if (authMode !== 'backend') {
        rawResult = {
          answer: 'Reconnect and sign in again to use KinGuardian AI.',
          citations: [],
          suggestedFollowUps: []
        };
      } else if (!backendSubjectId || !SUBJECT_UUID_REGEX.test(backendSubjectId)) {
        rawResult = {
          answer:
            'No synced care profile is linked for this selection (missing subject ID). Please sync or select a parent profile and try again.',
          citations: [],
          suggestedFollowUps: []
        };
      } else {
        try {
          const jsonRes = await apiClient.ai.ask({
            query: text,
            patientName: subjectName,
            currentBP: context?.currentBP || '120/80 mmHg',
            agentRole: 'general',
            provider: 'auto',
            language: 'auto',
            subjectId: backendSubjectId,
            careContext: careContextParts.length > 0 ? careContextParts.join('\n') : undefined
          });
          rawResult = jsonRes?.data || jsonRes;
        } catch (err: any) {
          rawResult = {
            answer:
              err?.statusCode === 403 || err?.status === 403
                ? 'Access restricted: Parent consent is required before AI can summarize this profile.'
                : 'Unable to reach KinGuardian AI right now. Please verify the backend service is running and try again.',
            citations: [],
            suggestedFollowUps: []
          };
        }
      }

      // Format response to guarantee 100% human-readable natural language (ZERO raw JSON)
      const formatted = formatAIResponse(rawResult);

      setTimeout(() => {
        const aiMsg: ChatMessage = {
          id: `ai-${Date.now()}`,
          sender: 'ai',
          senderName: 'KinGuardian AI',
          text: formatted.answer,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          citations: formatted.citations,
          suggestedFollowUps: formatted.suggestedFollowUps,
          a2uiMessages: Array.isArray(rawResult?.a2ui_messages)
            ? rawResult.a2ui_messages
            : undefined
        };

        setMessages((prev) => [...prev, aiMsg]);
        setLoading(false);
      }, 500);
    } catch (err) {
      console.error(err);
      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          sender: 'ai',
          senderName: 'KinGuardian AI',
          text: 'Unable to reach KinGuardian AI right now. Please check your connection and try again.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }
      ]);
      setLoading(false);
    }
  };

  if (Platform.OS === 'web' && !isOpen) {
    return null;
  }

  const sheetContent = (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}
    >
      <View
        style={{ width: '100%', height: '88%', maxHeight: 680 }}
        className="bg-white rounded-t-[28px] px-4 pb-5 pt-3 space-y-3 shadow-xl"
      >
        {/* iOS Grabber Handle */}
        <View className="w-10 h-1.5 bg-neutral-200 rounded-full self-center mb-1.5" />

        {/* Header */}
        <View className="flex-row justify-between items-center pb-2 border-b border-neutral-100">
          <View className="flex-row items-center gap-2">
            <Sparkles size={18} color="#af52de" fill="#af52de" />
            <Text className="text-lg font-bold text-neutral-900 tracking-tight">
              Ask KinGuardian AI
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            className="p-1.5 bg-neutral-100 rounded-full active:scale-90"
          >
            <X size={16} color="#8e8e93" />
          </TouchableOpacity>
        </View>

        {/* Chat Messages */}
        <ScrollView
          ref={scrollViewRef}
          onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
          style={{ flex: 1, minHeight: 0, width: '100%' }}
          contentContainerStyle={{ paddingBottom: 12, gap: 12, width: '100%' }}
          showsVerticalScrollIndicator={false}
        >
          {messages.map((m) => {
            const isAi = m.sender === 'ai';
            const parsed = isAi
              ? formatAIResponse(m.text)
              : { answer: m.text, citations: m.citations };
            const displayText = parsed.answer || m.text;
            const displayCitations =
              m.citations && m.citations.length > 0 ? m.citations : parsed.citations;

            return (
              <View
                key={m.id}
                style={{
                  maxWidth: '88%',
                  alignSelf: isAi ? 'flex-start' : 'flex-end',
                  flexShrink: 1
                }}
                className={`p-3.5 rounded-2xl space-y-1.5 ${
                  isAi ? 'bg-neutral-100 border border-neutral-200/50' : 'bg-[#007aff]'
                }`}
              >
                <Text
                  className={`text-[9px] font-bold uppercase ${isAi ? 'text-[#af52de]' : 'text-blue-200'}`}
                >
                  {m.senderName} • {m.timestamp}
                </Text>
                <Text
                  style={{ flexShrink: 1 }}
                  className={`text-xs md:text-sm leading-relaxed ${isAi ? 'text-neutral-800' : 'text-white'}`}
                >
                  {displayText}
                </Text>

                {isAi && m.a2uiMessages && m.a2uiMessages.length > 0 && (
                  <A2UISurfaceRenderer
                    messages={m.a2uiMessages}
                    onAction={handleA2UIAction}
                    draftStates={draftStates}
                    compact
                  />
                )}

                {/* Citations */}
                {isAi && displayCitations && displayCitations.length > 0 && (
                  <View className="pt-2 border-t border-neutral-200 mt-1.5 space-y-1">
                    <View className="flex-row items-center gap-1">
                      <FileText size={10} color="#8e8e93" />
                      <Text className="text-[9px] font-bold text-neutral-500 uppercase tracking-wider">
                        Citations &amp; Grounding
                      </Text>
                    </View>
                    {displayCitations.map((cit, idx) => (
                      <Text
                        key={idx}
                        style={{ flexShrink: 1 }}
                        className="text-[9px] text-neutral-500 font-semibold"
                      >
                        &#8226; {cit}
                      </Text>
                    ))}
                  </View>
                )}
              </View>
            );
          })}

          {loading && (
            <View className="self-start bg-neutral-100 border border-neutral-200/50 p-4 rounded-2xl flex-row items-center gap-2">
              <ActivityIndicator size="small" color="#af52de" />
              <Text className="text-xs font-semibold text-neutral-500">
                KinGuardian is analyzing clinical logs...
              </Text>
            </View>
          )}
        </ScrollView>

        {/* Suggested follow-up chips */}
        {!loading && messages[messages.length - 1]?.suggestedFollowUps && (
          <View className="py-1 shrink-0">
            <ScrollView
              horizontal={true}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ alignItems: 'center', gap: 8 }}
            >
              {messages[messages.length - 1].suggestedFollowUps?.map((chip) => (
                <TouchableOpacity
                  key={chip}
                  onPress={() => handleSend(chip)}
                  className="bg-neutral-50 border border-neutral-200 rounded-full px-3.5 py-1.5 active:bg-neutral-100 self-center"
                  style={{ alignSelf: 'center', height: 32, justifyContent: 'center' }}
                >
                  <Text className="text-[10px] font-semibold text-[#007aff]">{chip}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Input Bar */}
        <View className="flex-row items-center bg-neutral-50 rounded-full p-1.5 gap-2 border border-neutral-200">
          {canUploadAndApprove && (
            <TouchableOpacity
              testID="upload-clinical-doc-btn"
              accessibilityLabel="Upload clinical PDF or image"
              onPress={handleUploadDocument}
              disabled={loading}
              className="w-9 h-9 rounded-full bg-white border border-neutral-200 items-center justify-center active:scale-95"
            >
              <Upload size={14} color="#007aff" />
            </TouchableOpacity>
          )}
          <TextInput
            value={inputQuery}
            onChangeText={setInputQuery}
            onSubmitEditing={() => handleSend(inputQuery)}
            returnKeyType="send"
            placeholder="Ask KinGuardian medical questions..."
            placeholderTextColor="#8e8e93"
            className="flex-1 px-4 py-2.5 text-xs text-neutral-800 outline-none"
          />
          <TouchableOpacity
            onPress={() => handleSend(inputQuery)}
            className="w-9 h-9 rounded-full bg-[#007aff] items-center justify-center active:scale-95 shadow-sm"
          >
            <Send size={14} color="#ffffff" />
          </TouchableOpacity>
        </View>
      </View>
    </KeyboardAvoidingView>
  );

  if (Platform.OS === 'web') {
    return (
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 999
        }}
      >
        {sheetContent}
      </View>
    );
  }

  if (!isOpen) return null;

  return <View className="absolute inset-0 z-50">{sheetContent}</View>;
};
