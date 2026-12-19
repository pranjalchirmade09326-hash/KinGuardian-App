import { useContext, useRef, useState } from 'react';
import {
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  ActivityIndicator
} from 'react-native';
import { useRouter } from 'expo-router';
import { CheckCircle2, Heart, ShieldAlert } from 'lucide-react-native';
import { DeviceFrame } from '../../src/components/DeviceFrame';
import { ParentBottomNavBar } from '../../src/components/Navigation';
import { AppContext } from '../../src/store/AppContext';

export default function CheckInRoute() {
  const context = useContext(AppContext);
  const router = useRouter();
  const [selected, setSelected] = useState<'Good' | 'Tired' | 'Unwell'>('Good');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const submissionKeyRef = useRef<string>(
    `chk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );

  if (!context) return null;

  const isUrgentUnwell =
    selected === 'Unwell' &&
    (/chest|breath|dizzy|fall|pain|uncomfortable|faint|heart/i.test(note) ||
      note.trim().length > 0);

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await context.handleParentCheckIn(
        selected,
        note.trim() || undefined,
        submissionKeyRef.current
      );
      if (note.trim()) {
        await context.handleAddContextNote(`Check-in (${selected}): ${note.trim()}`);
      }
      if (selected === 'Unwell') {
        await context
          .createAlert({
            userId: '00000000-0000-4000-8000-000000000001',
            type: 'general_emergency',
            severity: /chest|breath|dizzy|fall|pain|uncomfortable/i.test(note)
              ? 'critical'
              : 'high',
            description: note.trim()
              ? `Parent Not Well check-in: ${note.trim()}`
              : 'Parent reported feeling Not Well.'
          })
          .catch(() => {});
      }
      setSubmitted(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DeviceFrame>
      <View className="flex-1 bg-[#f2f2f7]">
        <View className="bg-white pt-6 pb-5 px-6 border-b border-neutral-100">
          <Text className="text-2xl font-bold text-neutral-900 tracking-tight">Daily Check-in</Text>
          <Text className="text-xs font-semibold text-neutral-400 mt-0.5">
            Let your family know how you are feeling today
          </Text>
        </View>

        <ScrollView className="flex-1 p-5 space-y-5">
          {submitted ? (
            isUrgentUnwell || selected === 'Unwell' ? (
              <View className="bg-white rounded-2xl p-6 items-center space-y-4 border-2 border-[#ff3b30] shadow-sm">
                <View className="w-14 h-14 rounded-full bg-red-50 items-center justify-center">
                  <ShieldAlert size={30} color="#ff3b30" />
                </View>
                <Text className="text-xs font-extrabold text-[#ff3b30] uppercase tracking-wider">
                  High-Priority Safety Guidance
                </Text>
                <Text className="text-lg font-bold text-neutral-900 text-center">
                  This could require urgent medical attention.
                </Text>
                <Text className="text-xs text-neutral-600 text-center leading-relaxed">
                  KinGuardian does not provide a medical diagnosis. Please seek local medical help
                  immediately. {context.coordinatorName?.split(' ')[0] || 'Your family'} has been
                  notified.
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    context.showToast(
                      'Emergency escalation triggered (108) & Care Circle alerted.'
                    );
                    alert('Dialing India Emergency Response: 108');
                  }}
                  className="w-full bg-[#ff3b30] py-3.5 rounded-xl items-center justify-center active:scale-95"
                >
                  <Text className="text-white font-bold text-sm">📞 Call Emergency (108)</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => router.replace('/(parent)')}
                  className="w-full bg-neutral-100 py-3 rounded-xl items-center justify-center active:scale-95"
                >
                  <Text className="text-neutral-700 font-bold text-sm">Back to Home</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View className="bg-white rounded-2xl p-6 items-center space-y-4 border border-emerald-200 shadow-sm">
                <View className="w-14 h-14 rounded-full bg-emerald-50 items-center justify-center">
                  <CheckCircle2 size={30} color="#34c759" />
                </View>
                <Text className="text-xl font-bold text-neutral-900 text-center">
                  Check-in Complete
                </Text>
                <Text className="text-sm font-semibold text-[#34c759] text-center">
                  Thanks! {context.coordinatorName?.split(' ')[0] || 'Your family'} has been
                  updated.
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    submissionKeyRef.current = `chk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                    setSubmitted(false);
                    setNote('');
                  }}
                  className="w-full bg-neutral-100 py-3 rounded-xl items-center justify-center active:scale-95"
                >
                  <Text className="text-neutral-700 font-bold text-sm">Log Another Check-in</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => router.replace('/(parent)')}
                  className="w-full bg-[#007aff] py-3.5 rounded-xl items-center justify-center active:scale-95"
                >
                  <Text className="text-white font-bold text-sm">Back to Home</Text>
                </TouchableOpacity>
              </View>
            )
          ) : (
            <View className="bg-white rounded-2xl p-5 space-y-5 shadow-sm">
              <View className="flex-row items-center gap-2">
                <Heart size={18} color="#059669" />
                <Text className="text-base font-bold text-neutral-900">How are you feeling?</Text>
              </View>

              <View className="flex-row gap-3">
                {(
                  [
                    { key: 'Good', emoji: '😊', label: 'Good' },
                    { key: 'Tired', emoji: '😐', label: 'Okay' },
                    { key: 'Unwell', emoji: '😟', label: 'Not well' }
                  ] as const
                ).map((item) => {
                  const active = selected === item.key;
                  return (
                    <TouchableOpacity
                      key={item.key}
                      onPress={() => setSelected(item.key)}
                      className={`flex-1 py-5 rounded-2xl items-center justify-center border ${
                        active
                          ? 'bg-emerald-50 border-[#34c759]'
                          : 'bg-neutral-50 border-neutral-200'
                      }`}
                    >
                      <Text className="text-3xl">{item.emoji}</Text>
                      <Text
                        className={`text-sm font-bold mt-2 ${
                          active ? 'text-emerald-800' : 'text-neutral-700'
                        }`}
                      >
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View className="space-y-1.5">
                <Text className="text-xs font-bold text-neutral-500 uppercase">
                  Optional Note for Family
                </Text>
                <TextInput
                  value={note}
                  onChangeText={setNote}
                  placeholder="e.g. Slept well and took morning walk"
                  placeholderTextColor="#8e8e93"
                  multiline
                  className="bg-neutral-50 border border-neutral-200 rounded-xl p-3.5 text-sm text-neutral-900 min-h-[80px]"
                />
                <TouchableOpacity
                  onPress={() =>
                    setNote(
                      selected === 'Unwell'
                        ? 'Voice Note: My chest feels uncomfortable and dizzy.'
                        : 'Voice Note: Feeling steady after morning walk.'
                    )
                  }
                  className="bg-blue-50 border border-blue-200 rounded-xl py-2.5 px-3 items-center"
                >
                  <Text className="text-xs font-bold text-[#007aff]">
                    🎤 Add Voice Context (Mock)
                  </Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                onPress={handleSubmit}
                disabled={submitting}
                className="w-full bg-[#34c759] py-4 rounded-2xl items-center justify-center active:scale-95"
              >
                {submitting ? (
                  <ActivityIndicator color="#ffffff" />
                ) : (
                  <Text className="text-white font-bold text-base">Submit Check-in</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
          <View className="h-28" />
        </ScrollView>

        <ParentBottomNavBar
          activeTab="home"
          onTabChange={(tab) => {
            if (tab === 'home') router.push('/(parent)');
            else if (tab === 'medicines') router.push('/(parent)/medicines');
            else if (tab === 'ask') router.push('/(parent)/ask');
            else if (tab === 'profile') router.push('/(parent)/profile');
          }}
        />
      </View>
    </DeviceFrame>
  );
}
