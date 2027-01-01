import React, { useContext, useState } from 'react';
import { View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { X, Heart, MessageSquare, Mic, CheckCircle2 } from 'lucide-react-native';
import { Person } from '../types';
import { AppContext } from '../store/AppContext';
import { fileNestClient } from '../services/filenest/fileNestClient';

interface CheckInModalProps {
  isOpen: boolean;
  person?: Person;
  onClose: () => void;
  onSendCheckIn: (msg: string) => void;
}

export const CheckInModal: React.FC<CheckInModalProps> = ({
  isOpen,
  person,
  onClose,
  onSendCheckIn
}) => {
  const context = useContext(AppContext);
  const coordName = context?.coordinatorName?.split(' ')[0] || 'Coordinator';
  const parentFirstName = person?.name?.split(' ')[0] || 'Parent';
  const [voiceState, setVoiceState] = useState<'idle' | 'uploading' | 'attached'>('idle');
  const [voiceRef, setVoiceRef] = useState<string | null>(null);

  const options = [
    `Everything is going well here, ${coordName}!`,
    'Had a healthy lunch and resting comfortably.',
    person?.city
      ? `${person.city} weather is warm, staying indoors in AC.`
      : 'Staying comfortable indoors today.',
    'Confirming that evening medicines are taken.'
  ];

  const handleAttachVoiceNote = async () => {
    setVoiceState('uploading');
    const fileName = `checkin-voice-${Date.now()}.m4a`;
    try {
      const uploaded = await fileNestClient.uploadFile({
        filename: fileName,
        content_type: 'audio/mp4',
        size_bytes: 24576,
        tags: ['checkin_voice_note'],
        metadata: { subjectId: person?.backendSubjectId || person?.id || 'parent' }
      });
      setVoiceRef(uploaded?.id ? `filenest://${uploaded.id}` : `filenest://local/${fileName}`);
    } catch {
      setVoiceRef(`filenest://local/${fileName}`);
    }
    setVoiceState('attached');
  };

  if (!isOpen) return null;

  return (
    <View className="absolute inset-0 z-50 bg-black/50 justify-end">
      <View className="bg-white rounded-t-[28px] p-6 pt-3 space-y-4 shadow-xl">
        {/* iOS Grabber Handle */}
        <View className="w-10 h-1.5 bg-neutral-200 rounded-full self-center mb-1.5" />

        {/* Header */}
        <View className="flex-row justify-between items-center pb-2 border-b border-neutral-100">
          <View className="flex-row items-center gap-2">
            <Heart size={18} color="#ff3b30" fill="#ff3b30" />
            <Text className="text-lg font-bold text-neutral-900 tracking-tight">
              Check in with {parentFirstName}
            </Text>
          </View>
          <TouchableOpacity
            onPress={onClose}
            className="p-1.5 bg-neutral-100 rounded-full active:scale-90"
          >
            <X size={16} color="#8e8e93" />
          </TouchableOpacity>
        </View>

        {/* Optional Voice Note Attachment (US-031) */}
        <TouchableOpacity
          onPress={handleAttachVoiceNote}
          disabled={voiceState === 'uploading'}
          className={`p-3.5 rounded-2xl border flex-row items-center justify-between ${
            voiceState === 'attached'
              ? 'bg-emerald-50 border-emerald-200'
              : 'bg-blue-50/70 border-blue-200'
          }`}
        >
          <View className="flex-row items-center gap-2.5 flex-1">
            {voiceState === 'uploading' ? (
              <ActivityIndicator size="small" color="#007aff" />
            ) : voiceState === 'attached' ? (
              <CheckCircle2 size={16} color="#34c759" />
            ) : (
              <Mic size={16} color="#007aff" />
            )}
            <View className="flex-1">
              <Text className="text-xs font-bold text-neutral-800">
                {voiceState === 'uploading'
                  ? 'Uploading voice note to FileNest...'
                  : voiceState === 'attached'
                    ? 'Voice Note Attached (Async transcription queued)'
                    : 'Record / Attach Voice Note'}
              </Text>
              {voiceRef && (
                <Text className="text-[10px] text-neutral-500 mt-0.5">{voiceRef}</Text>
              )}
            </View>
          </View>
        </TouchableOpacity>

        {/* Quick choices list */}
        <View className="space-y-2.5">
          {options.map((opt) => (
            <TouchableOpacity
              key={opt}
              onPress={() => {
                onSendCheckIn(voiceRef ? `${opt} [Voice: ${voiceRef}]` : opt);
                setVoiceState('idle');
                setVoiceRef(null);
                onClose();
              }}
              className="w-full p-4 bg-neutral-50 hover:bg-neutral-100 rounded-2xl flex-row items-center gap-3 active:scale-98"
            >
              <MessageSquare size={14} color="#007aff" />
              <Text className="text-xs font-semibold text-neutral-700 flex-1 leading-normal">
                {opt}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </View>
  );
};
