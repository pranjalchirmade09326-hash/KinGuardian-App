import React, { useEffect, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MessageSquarePlus, CheckCircle2 } from 'lucide-react-native';

interface FeedbackItem {
  id: string;
  category: 'Bug' | 'Feature Request' | 'UI/UX';
  message: string;
  status: 'Submitted' | 'Tracked';
  createdAt: string;
}

const STORAGE_KEY_FEEDBACK = '@kinguardian_feedback_items';

export const FeedbackTrackerCard: React.FC = () => {
  const [category, setCategory] = useState<FeedbackItem['category']>('Feature Request');
  const [message, setMessage] = useState('');
  const [items, setItems] = useState<FeedbackItem[]>([]);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY_FEEDBACK)
      .then((raw) => {
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) setItems(parsed);
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async () => {
    const clean = message.trim();
    if (!clean) return;
    const next: FeedbackItem[] = [
      {
        id: `fb-${Date.now()}`,
        category,
        message: clean,
        status: 'Tracked' as const,
        createdAt: new Date().toLocaleDateString()
      },
      ...items
    ].slice(0, 10);
    setItems(next);
    setMessage('');
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
    await AsyncStorage.setItem(STORAGE_KEY_FEEDBACK, JSON.stringify(next)).catch(() => {});
  };

  return (
    <View className="bg-white rounded-3xl p-5 border border-slate-100 shadow-sm space-y-3">
      <View className="flex-row items-center gap-2">
        <MessageSquarePlus size={18} color="#007aff" />
        <Text className="text-sm font-extrabold text-slate-900">
          Feedback &amp; Feature Requests
        </Text>
      </View>

      <View className="flex-row gap-2">
        {(['Feature Request', 'Bug', 'UI/UX'] as const).map((cat) => (
          <TouchableOpacity
            key={cat}
            onPress={() => setCategory(cat)}
            className={`px-3 py-1.5 rounded-full border ${
              category === cat ? 'bg-[#007aff] border-[#007aff]' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <Text
              className={`text-[11px] font-bold ${
                category === cat ? 'text-white' : 'text-slate-600'
              }`}
            >
              {cat}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      <TextInput
        value={message}
        onChangeText={setMessage}
        placeholder="Share feedback, a bug, or a feature request..."
        placeholderTextColor="#94a3b8"
        multiline
        className="bg-slate-50 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-xs text-slate-800 min-h-[64px]"
      />

      <TouchableOpacity
        onPress={handleSubmit}
        className="bg-[#007aff] py-2.5 rounded-xl items-center"
      >
        <Text className="text-xs font-bold text-white">Submit Feedback</Text>
      </TouchableOpacity>

      {savedNotice && (
        <View className="flex-row items-center gap-1.5">
          <CheckCircle2 size={14} color="#16a34a" />
          <Text className="text-xs font-semibold text-emerald-700">
            Feedback saved &amp; tracked!
          </Text>
        </View>
      )}

      {items.length > 0 && (
        <View className="pt-2 border-t border-slate-100 space-y-2">
          {items.slice(0, 3).map((item) => (
            <View
              key={item.id}
              className="bg-slate-50 rounded-xl px-3 py-2 flex-row items-center justify-between gap-2"
            >
              <View className="flex-1">
                <Text className="text-[10px] font-extrabold text-[#007aff] uppercase">
                  {item.category} • {item.createdAt}
                </Text>
                <Text className="text-xs text-slate-700 mt-0.5">{item.message}</Text>
              </View>
              <Text className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                {item.status}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
};
