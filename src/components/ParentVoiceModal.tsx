import React, { useState, useContext } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator, Modal, ScrollView } from 'react-native';
import { X, Volume2, ArrowRight } from 'lucide-react-native';
import { AppContext } from '../store/AppContext';
import { PARENT_LANGUAGES, ParentLanguageCode } from '../i18n/parentLanguages';
import { getLanguage } from '../i18n';
import { fileNestClient } from '../services/filenest/fileNestClient';

interface ParentVoiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirmTimeline: (msg: string) => void;
}

const REGIONAL_REPLIES: Record<
  ParentLanguageCode,
  { appointment: string; medicine: string; noteSent: string }
> = {
  en: {
    appointment: 'Your next doctor appointment is tomorrow at 10:30 AM IST.',
    medicine: 'Yes, your morning medicine is logged. Next dose is scheduled for 8:00 PM IST.',
    noteSent: 'I have uploaded your voice note and updated your family.'
  },
  hi: {
    appointment: 'आपकी अगली डॉक्टर अपॉइंटमेंट कल सुबह 10:30 बजे (IST) है।',
    medicine: 'हाँ, आपकी सुबह की दवाई दर्ज हो गई है। अगली खुराक रात 8:00 बजे है।',
    noteSent: 'आपका वॉइस नोट सुरक्षित अपलोड हो गया है और परिवार को सूचित कर दिया गया है।'
  },
  ta: {
    appointment: 'உங்கள் அடுத்த மருத்துவர் சந்திப்பு நாளை காலை 10:30 மணிக்கு (IST) உள்ளது.',
    medicine: 'ஆம், உங்கள் காலை மருந்து பதிவாகியுள்ளது. அடுத்த வேளை இரவு 8:00 மணிக்கு.',
    noteSent: 'உங்கள் குரல் பதிவு பதிவேற்றப்பட்டு குடும்பத்தினருக்கு தெரிவிக்கப்பட்டது.'
  },
  te: {
    appointment: 'మీ తదుపరి డాక్టర్ అపాయింట్‌మెంట్ రేపు ఉదయం 10:30 గంటలకు (IST) ఉంది.',
    medicine: 'అవును, మీ ఉదయం మందు నమోదైంది. తదుపరి డోస్ రాత్రి 8:00 గంటలకు.',
    noteSent: 'మీ వాయిస్ నోట్ అప్‌లోడ్ చేయబడింది మరియు కుటుంబానికి తెలియజేయబడింది.'
  },
  kn: {
    appointment: 'ನಿಮ್ಮ ಮುಂದಿನ ವೈದ್ಯರ ಭೇಟಿ ನಾಳೆ ಬೆಳಿಗ್ಗೆ 10:30 ಕ್ಕೆ (IST) ಇದೆ.',
    medicine: 'ಹೌದು, ನಿಮ್ಮ ಬೆಳಗಿನ ಔಷಧಿ ದಾಖಲಾಗಿದೆ. ಮುಂದಿನ ಡೋಸ್ ರಾತ್ರಿ 8:00 ಕ್ಕೆ.',
    noteSent: 'ನಿಮ್ಮ ಧ್ವನಿ ಟಿಪ್ಪಣಿ ಅಪ್‌ಲೋಡ್ ಆಗಿದೆ ಮತ್ತು ಕುಟುಂಬಕ್ಕೆ ತಿಳಿಸಲಾಗಿದೆ.'
  },
  mr: {
    appointment: 'तुमची पुढची डॉक्टरांची भेट उद्या सकाळी 10:30 वाजता (IST) आहे.',
    medicine: 'हो, तुमची सकाळची औषधे नोंदवली आहेत. पुढील डोस रात्री 8:00 वाजता आहे.',
    noteSent: 'तुमची व्हॉइस नोट अपलोड झाली असून कुटुंबाला कळवले आहे.'
  },
  bn: {
    appointment: 'আপনার পরবর্তী ডাক্তারের অ্যাপয়েন্টমেন্ট আগামীকাল সকাল ১০:৩০ টায় (IST)।',
    medicine: 'হ্যাঁ, আপনার সকালের ওষুধ নথিভুক্ত হয়েছে। পরবর্তী ডোজ রাত ৮:০০ টায়।',
    noteSent: 'আপনার ভয়েস নোট আপলোড হয়েছে এবং পরিবারকে জানানো হয়েছে।'
  }
};

export const ParentVoiceModal: React.FC<ParentVoiceModalProps> = ({
  isOpen,
  onClose,
  onConfirmTimeline
}) => {
  const context = useContext(AppContext);
  const parentName = context?.primaryParentName || 'Parent';
  const coordName = context?.coordinatorName?.split(' ')[0] || 'Coordinator';

  const [language, setLanguage] = useState<ParentLanguageCode>(
    () => (getLanguage() as ParentLanguageCode) || 'en'
  );
  const [stage, setStage] = useState<
    'idle' | 'listening' | 'uploading' | 'processing' | 'answering'
  >('idle');
  const [spokenQuery, setSpokenQuery] = useState('');
  const [aiReply, setAiReply] = useState('');
  const [voiceFileRef, setVoiceFileRef] = useState<string | null>(null);

  const regional = REGIONAL_REPLIES[language] || REGIONAL_REPLIES.en;

  const presetQueries = [
    {
      text: 'When is my next doctor appointment?',
      reply: `${parentName}: ${regional.appointment}`
    },
    {
      text: 'Did I take my morning medicines today?',
      reply: regional.medicine
    },
    {
      text: `Send a note to ${coordName} that I had buttermilk and feel good.`,
      reply: regional.noteSent
    }
  ];

  const handleTriggerSpeech = async (queryText: string) => {
    setSpokenQuery(queryText);
    setVoiceFileRef(null);
    setStage('listening');

    setTimeout(async () => {
      setStage('uploading');
      const fileName = `voice-note-${Date.now()}.m4a`;
      try {
        const uploaded = await fileNestClient.uploadFile({
          filename: fileName,
          content_type: 'audio/mp4',
          size_bytes: 24576,
          tags: ['voice_note', language],
          metadata: { subjectId: context?.currentPersonId || 'parent', language }
        });
        setVoiceFileRef(uploaded?.id ? `filenest://${uploaded.id}` : `filenest://local/${fileName}`);
      } catch {
        setVoiceFileRef(`filenest://local/${fileName}`);
      }

      setStage('processing');
      setTimeout(() => {
        const match = presetQueries.find((q) => q.text === queryText);
        setAiReply(match ? match.reply : `${parentName}: ${regional.noteSent}`);
        setStage('answering');

        if (queryText.includes('Send a note') || queryText.includes('buttermilk')) {
          onConfirmTimeline(
            `${parentName} logged voice check-in (${language.toUpperCase()}): "${queryText}"`
          );
        }
      }, 800);
    }, 900);
  };

  return (
    <Modal visible={isOpen} animationType="slide" transparent={true} onRequestClose={onClose}>
      <View className="flex-1 bg-black/60 justify-end">
        <View className="bg-[#1e293b] rounded-t-[32px] p-6 space-y-5 items-center border-t-2 border-[#3b82f6]">
          {/* Top Notch bar */}
          <View className="w-12 h-1 bg-slate-700 rounded-full" />

          {/* Close button */}
          <View className="flex-row justify-between items-center w-full">
            <Text className="text-base font-black text-slate-300 uppercase tracking-wide">
              KinGuardian Voice Co-Pilot
            </Text>

            <TouchableOpacity
              onPress={() => {
                setStage('idle');
                setSpokenQuery('');
                setAiReply('');
                onClose();
              }}
              className="p-1.5 bg-slate-800 rounded-full"
            >
              <X size={16} color="#ffffff" />
            </TouchableOpacity>
          </View>

          {/* Indian-Language Selector (US-073) */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6 }}
            className="w-full"
          >
            {PARENT_LANGUAGES.map((lang) => {
              const active = language === lang.code;
              return (
                <TouchableOpacity
                  key={lang.code}
                  onPress={() => setLanguage(lang.code)}
                  className={`px-3 py-1.5 rounded-full border ${
                    active ? 'bg-[#3b82f6] border-[#3b82f6]' : 'bg-slate-800 border-slate-700'
                  }`}
                >
                  <Text className={`text-[10px] font-bold ${active ? 'text-white' : 'text-slate-300'}`}>
                    {lang.nativeLabel}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Dynamic display */}
          <View className="w-full min-h-[140px] items-center justify-center text-center px-4 py-2">
            {stage === 'idle' && (
              <View className="space-y-1 items-center">
                <Text className="text-base font-black text-slate-200 text-center">
                  Tap a question below to speak...
                </Text>
                <Text className="text-[10px] text-slate-400 font-bold text-center uppercase tracking-wider">
                  Elderly voice dictation active
                </Text>
              </View>
            )}

            {stage === 'listening' && (
              <View className="space-y-4 items-center">
                <Text className="text-[10px] font-black text-[#3b82f6] uppercase tracking-widest">
                  Listening...
                </Text>
                <Text className="text-lg font-black text-white italic text-center">
                  "{spokenQuery}"
                </Text>
                {/* Audio wave simulation */}
                <View className="flex-row items-center gap-1">
                  <View className="w-1.5 h-6 bg-[#3b82f6] rounded-full" />
                  <View className="w-1.5 h-10 bg-[#3b82f6] rounded-full animate-pulse" />
                  <View className="w-1.5 h-4 bg-[#3b82f6] rounded-full" />
                </View>
              </View>
            )}

            {stage === 'uploading' && (
              <View className="space-y-2 items-center">
                <ActivityIndicator size="small" color="#3b82f6" />
                <Text className="text-xs font-bold text-slate-300">
                  Uploading audio to FileNest &amp; queuing async transcription...
                </Text>
              </View>
            )}

            {stage === 'processing' && (
              <View className="space-y-2 items-center">
                <ActivityIndicator size="small" color="#3b82f6" />
                <Text className="text-xs font-bold text-slate-400">
                  Transcribing &amp; preparing {language.toUpperCase()} response...
                </Text>
              </View>
            )}

            {stage === 'answering' && (
              <View className="w-full bg-slate-800 p-4.5 rounded-2xl border border-slate-700 space-y-2">
                <View className="flex-row items-center gap-1.5">
                  <Volume2 size={14} color="#3b82f6" />
                  <Text className="text-[9px] font-black text-[#3b82f6] uppercase tracking-wider">
                    AI Speech Output ({language.toUpperCase()})
                  </Text>
                </View>
                <Text className="text-sm font-semibold text-slate-100 leading-relaxed">
                  {aiReply}
                </Text>
                <Text className="text-[8px] text-slate-500 font-bold uppercase mt-1">
                  {voiceFileRef ? `Audio stored: ${voiceFileRef}` : 'Audio read-out active'}
                </Text>
              </View>
            )}
          </View>

          {/* Presets */}
          {stage === 'idle' && (
            <View className="w-full space-y-2 pt-2 border-t border-slate-800">
              {presetQueries.map((q) => (
                <TouchableOpacity
                  key={q.text}
                  onPress={() => handleTriggerSpeech(q.text)}
                  className="w-full p-4 bg-slate-800 border border-slate-700 rounded-2xl flex-row items-center justify-between active:scale-98"
                >
                  <Text className="text-xs font-bold text-slate-200 flex-1 pr-2">"{q.text}"</Text>
                  <ArrowRight size={14} color="#3b82f6" />
                </TouchableOpacity>
              ))}
            </View>
          )}

          {stage === 'answering' && (
            <TouchableOpacity
              onPress={() => {
                setStage('idle');
                setSpokenQuery('');
                setAiReply('');
              }}
              className="w-full py-4 bg-[#3b82f6] rounded-2xl items-center justify-center active:scale-95"
            >
              <Text className="text-white font-black text-xs uppercase">Ask Another Question</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Modal>
  );
};
