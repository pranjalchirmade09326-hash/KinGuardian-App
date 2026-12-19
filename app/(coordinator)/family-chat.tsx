import { useContext, useEffect, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput } from 'react-native';
import { AppContext } from '../../src/store/AppContext';
import { apiClient } from '../../src/services/api-client/client';
import { DeviceFrame } from '../../src/components/DeviceFrame';
import { SimulatorControls } from '../../src/components/SimulatorControls';
import { useRouter } from 'expo-router';
import { ArrowLeft, Send, Sparkles, FileText, Calendar, MessageCircle } from 'lucide-react-native';
import { AuthContext } from '../../src/store/AuthContext';
import { ANJALI_USER_ID, RAMESH_USER_ID } from '../../src/store/AuthProvider';

export default function FamilyCommunicationRoute() {
  const context = useContext(AppContext);
  const auth = useContext(AuthContext);
  const authUser = auth?.user;
  const router = useRouter();

  const isDemoAccount =
    !authUser ||
    authUser.id === ANJALI_USER_ID ||
    authUser.id === RAMESH_USER_ID ||
    authUser.email?.toLowerCase() === 'anjali@kinguardian.com' ||
    authUser.email?.toLowerCase() === 'ramesh@kinguardian.com';

  const coordinatorName = context?.coordinatorName || 'Coordinator';
  const primaryParent =
    context?.familyMembers[0]?.name ||
    (isDemoAccount ? context?.primaryParentName || 'Dad' : 'your parent');
  const activeParentId = context?.currentPersonId || context?.familyMembers[0]?.id || 'dad';

  const [chatInput, setChatInput] = useState('');
  const [recipientRole, setRecipientRole] = useState<'family' | 'parent' | 'caregiver'>('family');
  const [messages, setMessages] = useState(() =>
    isDemoAccount
      ? [
          {
            sender: coordinatorName,
            role: 'Primary Coordinator',
            avatarColor: '#007aff',
            message: `${primaryParent} has his cardiology appointment tomorrow.`,
            time: '10:15 AM'
          },
          {
            sender: 'Priya',
            role: 'Caregiver',
            avatarColor: '#34c759',
            message: "I'll take him.",
            time: '10:18 AM'
          },
          {
            sender: 'KinGuardian',
            role: 'System Copilot',
            avatarColor: '#af52de',
            message: `${primaryParent}'s latest medication and BP summary is ready.`,
            time: '10:20 AM',
            isSystem: true
          }
        ]
      : [
          {
            sender: 'Priya',
            role: 'Caregiver',
            avatarColor: '#34c759',
            message:
              context && context.familyMembers.length > 0
                ? `Hi ${coordinatorName.split(' ')[0]}, I checked in on ${primaryParent} today — vitals and lunch are all good.`
                : `Hi ${coordinatorName.split(' ')[0]}, I'm your local caregiver Priya. Add your parents anytime to start coordinating!`,
            time: '10:18 AM'
          },
          {
            sender: 'KinGuardian',
            role: 'System Copilot',
            avatarColor: '#af52de',
            message:
              context && context.familyMembers.length > 0
                ? `${primaryParent}'s care circle chat is ready. Use WhatsApp Hub anytime to send morning digests or pill reminders.`
                : 'Welcome to your Family Chat! Add a parent or open WhatsApp Hub to start coordinating care.',
            time: 'Just now',
            isSystem: true
          }
        ]
  );

  useEffect(() => {
    const famId = context?.activeFamilyId;
    if (!famId || !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(famId)) return;
    let active = true;
    const loadMessages = () => {
      apiClient.conversations
        .listMessages(famId)
        .then((res) => {
          if (!active || !Array.isArray(res?.data?.messages) || res.data.messages.length === 0)
            return;
          setMessages(
            res.data.messages.map((m: any) => ({
              sender: String(m.sender_name || 'Coordinator'),
              role: String(m.sender_role || 'Care Circle'),
              avatarColor: String(m.sender_role || '')
                .toLowerCase()
                .includes('caregiver')
                ? '#34c759'
                : String(m.sender_role || '')
                      .toLowerCase()
                      .includes('copilot')
                  ? '#af52de'
                  : '#007aff',
              message: String(m.body || ''),
              time: m.created_at
                ? new Date(m.created_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  })
                : 'Recent'
            }))
          );
        })
        .catch(() => {});
    };
    loadMessages();
    const timer = setInterval(loadMessages, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [context?.activeFamilyId]);

  if (!context) return null;

  const handleSendMessage = async () => {
    const text = chatInput.trim();
    if (!text) return;
    setChatInput('');
    setMessages((prev) => [
      ...prev,
      {
        sender: coordinatorName,
        role: recipientRole === 'family' ? 'Primary Coordinator' : `To ${recipientRole}`,
        avatarColor: '#007aff',
        message: text,
        time: 'Just now'
      }
    ]);
    const famId = context.activeFamilyId;
    const activeSubject =
      context.people.find((p) => p.id === activeParentId)?.backendSubjectId ||
      context.people[0]?.backendSubjectId;
    if (famId && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(famId)) {
      await apiClient.conversations
        .sendMessage(famId, {
          body: text,
          sender_name: coordinatorName,
          sender_role: 'Primary Coordinator',
          recipient_role: recipientRole,
          subject_id:
            activeSubject && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(activeSubject)
              ? activeSubject
              : undefined
        })
        .catch(() => {});
    }
    context.showToast('Message sent to Family Circle.');
  };

  return (
    <DeviceFrame>
      <View className="flex-1 relative bg-[#f2f2f7]">
        {/* Header with WhatsApp Care Hub Button */}
        <View className="px-6 py-4 border-b border-neutral-100 bg-white flex-row items-center justify-between">
          <View className="flex-row items-center gap-3">
            <TouchableOpacity
              onPress={() => router.back()}
              className="p-1 bg-neutral-100 rounded-full active:scale-90"
            >
              <ArrowLeft size={18} color="#8e8e93" />
            </TouchableOpacity>
            <View>
              <Text className="text-[10px] font-bold text-neutral-400 uppercase tracking-wider">
                Care Circle Chat Log
              </Text>
              <Text className="text-xl font-bold text-neutral-900 tracking-tight mt-0.5">
                Family Chat
              </Text>
            </View>
          </View>

          {/* Direct WhatsApp Hub Page Navigation */}
          <TouchableOpacity
            onPress={() => router.push('/(coordinator)/whatsapp')}
            activeOpacity={0.85}
            className="flex-row items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#25D366] active:opacity-90 shadow-sm"
          >
            <MessageCircle size={15} color="#ffffff" />
            <Text className="text-xs font-bold text-white">WhatsApp Hub</Text>
          </TouchableOpacity>
        </View>

        {/* Chat Feed */}
        <ScrollView className="flex-1 px-5 pt-4 space-y-4">
          <View className="space-y-4 pb-28">
            {messages.map((msg, idx) => {
              if (msg.isSystem) {
                return (
                  <View
                    key={idx}
                    className="bg-purple-50/70 border border-purple-100/50 rounded-2xl p-5 space-y-3 shadow-xs"
                  >
                    <View className="flex-row items-center gap-2">
                      <Sparkles size={14} color="#af52de" fill="#af52de" />
                      <Text className="text-[10px] font-bold text-[#af52de] uppercase tracking-wider">
                        KinGuardian Copilot
                      </Text>
                    </View>

                    <Text className="text-xs font-semibold text-neutral-700 leading-relaxed">
                      {msg.message}
                    </Text>

                    {/* Special In-bubble CTA Buttons */}
                    <View className="flex-row gap-2 pt-1">
                      <TouchableOpacity
                        onPress={() => router.push(`/parent/${activeParentId}/summary` as any)}
                        className="flex-1 bg-white border border-neutral-200 py-2.5 rounded-xl flex-row items-center justify-center gap-1 active:opacity-90 shadow-xs"
                      >
                        <FileText size={10} color="#af52de" />
                        <Text className="text-[9px] font-bold text-[#af52de] uppercase">
                          View Summary
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => router.push(`/parent/${activeParentId}/prepare` as any)}
                        className="flex-1 bg-white border border-neutral-200 py-2.5 rounded-xl flex-row items-center justify-center gap-1 active:opacity-90 shadow-xs"
                      >
                        <Calendar size={10} color="#af52de" />
                        <Text className="text-[9px] font-bold text-[#af52de] uppercase">
                          Prepare Appointment
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              }

              const isMe = msg.sender === coordinatorName;
              return (
                <View
                  key={idx}
                  className={`flex-row gap-3 ${isMe ? 'flex-row-reverse' : ''} items-start`}
                >
                  {/* Avatar Circle */}
                  <View
                    style={{ backgroundColor: msg.avatarColor }}
                    className="w-8 h-8 rounded-full items-center justify-center shrink-0 shadow-xs"
                  >
                    <Text className="text-white text-xs font-bold">{msg.sender.charAt(0)}</Text>
                  </View>

                  <View className={`space-y-1 max-w-[75%] ${isMe ? 'items-end' : ''}`}>
                    <View className="flex-row items-center gap-1.5 px-0.5">
                      <Text className="text-[9px] font-bold text-neutral-800">{msg.sender}</Text>
                      <Text className="text-[8px] text-neutral-400 font-semibold">{msg.time}</Text>
                      {isMe && <Text className="text-[9px] text-[#007aff] font-bold">✓✓</Text>}
                    </View>
                    <View
                      className={`p-3.5 rounded-2xl ${
                        isMe
                          ? 'bg-[#007aff] rounded-tr-none'
                          : 'bg-white border border-neutral-100 rounded-tl-none'
                      }`}
                    >
                      <Text
                        className={`text-xs font-semibold leading-relaxed ${
                          isMe ? 'text-white' : 'text-neutral-700'
                        }`}
                      >
                        {msg.message}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>

        {/* Chat input box at the bottom */}
        <View className="absolute bottom-0 left-0 right-0 bg-white border-t border-neutral-200/80 px-4 pt-2 pb-6 space-y-2">
          <View className="flex-row gap-1.5">
            {(
              [
                { id: 'family', label: 'All Circle' },
                { id: 'parent', label: 'Parent' },
                { id: 'caregiver', label: 'Priya (Caregiver)' }
              ] as const
            ).map((opt) => (
              <TouchableOpacity
                key={opt.id}
                onPress={() => setRecipientRole(opt.id)}
                className={`px-2.5 py-1 rounded-full border ${
                  recipientRole === opt.id
                    ? 'bg-[#007aff] border-[#007aff]'
                    : 'bg-neutral-50 border-neutral-200'
                }`}
              >
                <Text
                  className={`text-[10px] font-bold ${
                    recipientRole === opt.id ? 'text-white' : 'text-neutral-600'
                  }`}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <View className="flex-row items-center gap-2">
            <TextInput
              placeholder="Message Care circle..."
              placeholderTextColor="#8e8e93"
              value={chatInput}
              onChangeText={setChatInput}
              onSubmitEditing={handleSendMessage}
              returnKeyType="send"
              className="flex-1 bg-neutral-100 border border-neutral-200/50 rounded-full px-4 py-2.5 text-xs text-neutral-800 font-semibold"
            />
            <TouchableOpacity
              onPress={handleSendMessage}
              className="w-9 h-9 rounded-full bg-[#007aff] items-center justify-center active:scale-95 shadow-sm"
            >
              <Send size={12} color="#ffffff" />
            </TouchableOpacity>
          </View>
        </View>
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
