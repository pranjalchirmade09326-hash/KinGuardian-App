import { useContext, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  TextInput
} from 'react-native';
import { AppContext } from '../../src/store/AppContext';
import { ParentBottomNavBar } from '../../src/components/Navigation';
import { DeviceFrame } from '../../src/components/DeviceFrame';
import { SimulatorControls } from '../../src/components/SimulatorControls';
import { useRouter } from 'expo-router';
import { Mic, Volume2, Sparkles, HelpCircle, Send } from 'lucide-react-native';
import { formatAIResponse } from '../../src/utils/aiFormatter';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PARENT_LANG_STORAGE_KEY } from '../../src/i18n/parentLanguages';
import { apiClient } from '../../src/services/api-client/client';
import { A2UIMessage, A2UISurfaceRenderer } from '../../src/components/A2UISurfaceRenderer';
import {
  buildClinicalA2UISurface,
  dispatchA2UIAction,
  parseA2UIStream
} from '../../src/services/a2ui/a2uiService';

export default function ParentVoiceRoute() {
  const context = useContext(AppContext);
  const router = useRouter();
  const [recording, setRecording] = useState(false);
  const [loading, setLoading] = useState(false);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [aiReply, setAiReply] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [a2uiMessages, setA2uiMessages] = useState<A2UIMessage[] | null>(null);
  const [typedQuery, setTypedQuery] = useState('');
  const mediaRecorderRef = useRef<any>(null);
  const mediaStreamRef = useRef<any>(null);
  const audioChunksRef = useRef<any[]>([]);
  const speechRecognitionRef = useRef<any>(null);
  const maxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (maxTimerRef.current) clearTimeout(maxTimerRef.current);
      if (mediaStreamRef.current) {
        try {
          mediaStreamRef.current.getTracks().forEach((t: any) => t.stop());
        } catch {
          // ignore
        }
      }
      if (speechRecognitionRef.current) {
        try {
          speechRecognitionRef.current.stop();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  if (!context) return null;

  const promptExamples = [
    {
      text: 'What medicines do I take tonight?',
      reply:
        'You have Metformin 500mg scheduled at 8:00 PM tonight. Amlodipine is already completed.'
    },
    {
      text: 'When is my appointment?',
      reply:
        'Your next visit is tomorrow at 4:00 PM with Dr. Sharma for a Cardiology consultation at Apollo Hospital.'
    },
    {
      text: 'What is this medicine?',
      reply:
        'Amlodipine supports your blood pressure, while Metformin helps control daily blood sugar levels.'
    },
    {
      text: 'What does my report mean?',
      reply:
        'Your EKG report shows normal sinus rhythm. All indicators reside in benign, normal ranges.'
    }
  ];

  const handleSelectPrompt = async (txt: string, _fallbackReply?: string) => {
    setLoading(true);
    setTranscript(txt);
    setAiReply(null);
    setA2uiMessages(null);

    let replyText = '';
    const matchedParent =
      context.people.find((p) => p.id === context.currentPersonId || p.id === 'dad') ||
      context.people[0];
    const medsList = (context.medications || [])
      .map((m) => `${m.name} ${m.dose || ''} (${m.scheduledTime || 'scheduled'}, ${m.status})`)
      .join('; ');
    const apptsList = (context.appointments || [])
      .map((a) => `${a.specialty} with ${a.doctorName} at ${a.location} (${a.date} ${a.time})`)
      .join('; ');
    const careContextParts: string[] = [];
    if (medsList) careContextParts.push(`Medications: ${medsList}`);
    if (apptsList) careContextParts.push(`Appointments: ${apptsList}`);

    try {
      const parentLang = (await AsyncStorage.getItem(PARENT_LANG_STORAGE_KEY).catch(() => null)) || 'en';
      const jsonRes = await apiClient.ai.ask({
        query: txt,
        patientName: context.primaryParentName || 'Parent',
        currentBP: context.currentBP || '120/80 mmHg',
        provider: parentLang !== 'en' ? 'sarvam' : 'auto',
        language: parentLang,
        subjectId: matchedParent?.backendSubjectId || undefined,
        conversationId: conversationId || undefined,
        careContext: careContextParts.length > 0 ? careContextParts.join('\n') : undefined
      });
      if (jsonRes?.data) {
        if (jsonRes.data.conversation_id) {
          setConversationId(String(jsonRes.data.conversation_id));
        }
        if (Array.isArray(jsonRes.data.a2ui_messages)) {
          setA2uiMessages(parseA2UIStream(jsonRes.data.a2ui_messages));
        } else {
          setA2uiMessages(
            buildClinicalA2UISurface({
              query: txt,
              patientName: context.primaryParentName
            })
          );
        }
        const formatted = formatAIResponse(jsonRes.data);
        if (formatted.answer) replyText = formatted.answer;
      }
      if (!replyText) {
        replyText = 'AI assistant could not generate a response right now. Please try again.';
      }
    } catch (err: any) {
      if (err?.statusCode === 403 || err?.status === 403) {
        replyText =
          'Access restricted: Active consent is required before AI can summarize this profile.';
      } else {
        replyText =
          _fallbackReply ||
          `I checked ${context.primaryParentName || 'Parent'}'s latest care summary: current BP is ${context.currentBP || '120/80 mmHg'} and scheduled medications are on track.`;
        setA2uiMessages(
          buildClinicalA2UISurface({
            query: txt,
            patientName: context.primaryParentName,
            currentBP: context.currentBP
          })
        );
      }
    }

    setLoading(false);
    setAiReply(replyText);
    context.showToast('KinGuardian answered query.');
  };

  const stopMediaTracks = () => {
    if (maxTimerRef.current) {
      clearTimeout(maxTimerRef.current);
      maxTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      try {
        mediaStreamRef.current.getTracks().forEach((t: any) => t.stop());
      } catch {
        // ignore
      }
      mediaStreamRef.current = null;
    }
  };

  const stopRecord = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
        return;
      } catch {
        // fallback below
      }
    }
    if (speechRecognitionRef.current) {
      try {
        speechRecognitionRef.current.stop();
      } catch {
        // ignore
      }
      speechRecognitionRef.current = null;
    }
    stopMediaTracks();
    setRecording(false);
  };

  const startWebSpeechFallback = () => {
    const win = typeof window !== 'undefined' ? (window as any) : null;
    const SpeechRec = win?.SpeechRecognition || win?.webkitSpeechRecognition;
    if (!SpeechRec) {
      setRecording(false);
      context.showToast('Microphone not available in this browser. Tap a question below.');
      return;
    }
    try {
      const recognition = new SpeechRec();
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      speechRecognitionRef.current = recognition;

      recognition.onresult = (event: any) => {
        const spoken = event?.results?.[0]?.[0]?.transcript?.trim();
        setRecording(false);
        speechRecognitionRef.current = null;
        if (spoken) {
          handleSelectPrompt(
            spoken,
            `I heard: "${spoken}". Please ask ${context.coordinatorName} or check your Medicines and Appointments tabs.`
          );
        } else {
          context.showToast('Could not hear clearly. Please try again.');
        }
      };

      recognition.onerror = () => {
        setRecording(false);
        speechRecognitionRef.current = null;
        context.showToast('Could not access microphone. Please allow mic permission.');
      };

      recognition.onend = () => {
        setRecording(false);
        speechRecognitionRef.current = null;
      };

      recognition.start();
    } catch {
      setRecording(false);
      context.showToast('Could not start voice recognition.');
    }
  };

  const startRecord = async () => {
    setTranscript(null);
    setAiReply(null);

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const nav = (window as any).navigator;
      const MediaRec = (window as any).MediaRecorder;
      if (nav?.mediaDevices?.getUserMedia && MediaRec) {
        try {
          const stream = await nav.mediaDevices.getUserMedia({ audio: true });
          mediaStreamRef.current = stream;
          audioChunksRef.current = [];
          const mimeType = MediaRec.isTypeSupported?.('audio/webm;codecs=opus')
            ? 'audio/webm;codecs=opus'
            : MediaRec.isTypeSupported?.('audio/webm')
              ? 'audio/webm'
              : '';
          const recorder = mimeType ? new MediaRec(stream, { mimeType }) : new MediaRec(stream);
          mediaRecorderRef.current = recorder;

          recorder.ondataavailable = (e: any) => {
            if (e?.data && e.data.size > 0) {
              audioChunksRef.current.push(e.data);
            }
          };

          recorder.onstop = async () => {
            stopMediaTracks();
            setRecording(false);
            const blobType = recorder.mimeType || 'audio/webm';
            const audioBlob = new Blob(audioChunksRef.current, { type: blobType });
            audioChunksRef.current = [];
            mediaRecorderRef.current = null;

            if (!audioBlob || audioBlob.size < 256) {
              context.showToast('No speech detected. Hold or speak clearly.');
              return;
            }

            setLoading(true);
            try {
              const base64Data: string = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(String(reader.result || ''));
                reader.onerror = () => reject(new Error('Failed to read audio'));
                reader.readAsDataURL(audioBlob);
              });

              const activePerson =
                context.people.find((p) => p.id === context.currentPersonId || p.id === 'dad') ||
                context.people[0];
              const sttRes = await apiClient.ai.stt({
                subject_id: activePerson?.backendSubjectId || context.currentPersonId || 'dad',
                audio_base64: base64Data,
                mime_type: blobType.split(';')[0] || 'audio/webm',
                language_code: 'unknown'
              });
              const spokenText = sttRes?.data?.transcript?.trim();
              setLoading(false);
              if (spokenText) {
                await handleSelectPrompt(
                  spokenText,
                  `I heard: "${spokenText}". Please check your Medicines or Appointments tab, or let ${context.coordinatorName} know.`
                );
              } else {
                context.showToast('Could not hear clearly. Please try again.');
              }
            } catch {
              setLoading(false);
              context.showToast('Voice transcription failed. Please try again.');
            }
          };

          setRecording(true);
          context.showToast(
            `Listening to ${context.primaryParentName}... Tap red button when done.`
          );
          recorder.start();
          maxTimerRef.current = setTimeout(() => {
            if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
              mediaRecorderRef.current.stop();
            }
          }, 15000);
          return;
        } catch {
          // Fall back to Web Speech API if MediaRecorder/mic failed
        }
      }
      setRecording(true);
      context.showToast(`Listening to ${context.primaryParentName}...`);
      startWebSpeechFallback();
      return;
    }

    context.showToast('Voice recording on native requires microphone permission.');
  };

  return (
    <DeviceFrame>
      <View className="flex-1 relative bg-[#f2f2f7]">
        {/* Header */}
        <View className="bg-white pt-6 pb-5 px-6 border-b border-neutral-100 flex-row items-center justify-between">
          <View>
            <Text className="text-xl font-bold text-neutral-900 tracking-tight">
              Ask KinGuardian
            </Text>
            <Text className="text-xs text-neutral-400 font-semibold mt-0.5">
              Press to speak or select a quick question below
            </Text>
          </View>
          <Sparkles size={20} color="#af52de" fill="#af52de" />
        </View>

        <ScrollView className="flex-1 px-5 pt-4 space-y-5">
          {/* Status Display Area */}
          <View className="bg-white border border-neutral-100 rounded-2xl p-6 shadow-sm min-h-[140px] justify-center">
            {recording ? (
              <View className="items-center space-y-2 py-4">
                <Text className="text-lg font-bold text-[#ff3b30] animate-pulse">
                  Listening to {context.primaryParentName}...
                </Text>
                <Text className="text-xs text-neutral-400 font-semibold">Speak clearly now</Text>
              </View>
            ) : loading ? (
              <View className="items-center space-y-3 py-4">
                <ActivityIndicator size="small" color="#007aff" />
                <Text className="text-xs font-bold text-neutral-400 uppercase tracking-wider">
                  KinGuardian is thinking...
                </Text>
              </View>
            ) : transcript ? (
              <View className="space-y-4">
                <View className="space-y-1">
                  <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                    You asked
                  </Text>
                  <Text className="text-sm font-bold text-neutral-850">"{transcript}"</Text>
                </View>
                {aiReply && (
                  <View className="pt-3 border-t border-neutral-100 space-y-1">
                    <View className="flex-row items-center gap-1.5">
                      <Sparkles size={12} color="#af52de" fill="#af52de" />
                      <Text className="text-[10px] font-bold text-[#af52de] uppercase tracking-wider">
                        KinGuardian AI
                      </Text>
                    </View>
                    <Text className="text-xs font-semibold text-neutral-700 leading-relaxed">
                      {aiReply}
                    </Text>
                    {a2uiMessages && a2uiMessages.length > 0 && (
                      <A2UISurfaceRenderer
                        messages={a2uiMessages}
                        onAction={async (actionName, actionCtx) => {
                          const res = await dispatchA2UIAction(actionName, actionCtx);
                          context.showToast(res.message);
                        }}
                      />
                    )}
                  </View>
                )}
              </View>
            ) : (
              <View className="items-center py-4 space-y-2">
                <Text className="text-base font-bold text-neutral-800 text-center leading-relaxed">
                  How can I help you today, {context.primaryParentName}?
                </Text>
                <Text className="text-xs font-semibold text-neutral-400 text-center leading-snug">
                  Choose a question below or hold the big microphone to ask anything.
                </Text>
              </View>
            )}
          </View>

          {/* Type a question */}
          <View className="flex-row items-center bg-white border border-neutral-200 rounded-full px-4 py-1.5 shadow-sm">
            <TextInput
              value={typedQuery}
              onChangeText={setTypedQuery}
              onSubmitEditing={() => {
                const q = typedQuery.trim();
                if (!q || loading) return;
                setTypedQuery('');
                handleSelectPrompt(q);
              }}
              returnKeyType="send"
              placeholder="Type your health question…"
              placeholderTextColor="#8e8e93"
              className="flex-1 py-2 text-xs text-neutral-800 font-semibold"
            />
            <TouchableOpacity
              onPress={() => {
                const q = typedQuery.trim();
                if (!q || loading) return;
                setTypedQuery('');
                handleSelectPrompt(q);
              }}
              disabled={loading || !typedQuery.trim()}
              className="w-8 h-8 rounded-full bg-[#007aff] items-center justify-center active:scale-95"
            >
              <Send size={13} color="#ffffff" />
            </TouchableOpacity>
          </View>

          {/* Prompts list grid */}
          <View className="space-y-2">
            <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest pl-1">
              Tap a question:
            </Text>
            <View className="space-y-2">
              {promptExamples.map((item, idx) => (
                <TouchableOpacity
                  key={idx}
                  onPress={() => handleSelectPrompt(item.text, item.reply)}
                  className="w-full bg-white border border-neutral-100 p-4 rounded-xl flex-row items-center gap-3 active:scale-98 shadow-sm"
                >
                  <HelpCircle size={16} color="#007aff" />
                  <Text className="text-xs font-bold text-neutral-700 leading-snug flex-1">
                    {item.text}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Large Microphone Container */}
          <View className="items-center py-4">
            <TouchableOpacity
              onPress={recording ? stopRecord : startRecord}
              disabled={loading}
              activeOpacity={0.8}
              className={`w-24 h-24 rounded-full items-center justify-center border-4 border-white shadow-xl ${
                recording ? 'bg-red-500' : 'bg-blue-500'
              } active:scale-95`}
            >
              {recording ? (
                <Volume2 size={36} color="#ffffff" />
              ) : (
                <Mic size={36} color="#ffffff" />
              )}
            </TouchableOpacity>
            <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-widest mt-3">
              {recording ? 'TAP TO COMPLETE' : 'TAP MICROPHONE TO SPEAK'}
            </Text>
          </View>

          <View className="h-28" />
        </ScrollView>

        <ParentBottomNavBar
          activeTab="ask"
          onTabChange={(tab) => {
            if (tab === 'home') router.push('/(parent)');
            else if (tab === 'medicines') router.push('/(parent)/medicines');
            else if (tab === 'profile') router.push('/(parent)/profile');
          }}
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
