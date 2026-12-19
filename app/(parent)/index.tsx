import { useContext, useEffect, useState } from 'react';
import { View } from 'react-native';
import { AppContext } from '../../src/store/AppContext';
import { apiClient } from '../../src/services/api-client/client';
import { AppNotification } from '../../src/types';
import { ParentModeDashboard } from '../../src/components/ParentModeDashboard';
import { ParentBottomNavBar } from '../../src/components/Navigation';
import { ParentVoiceModal } from '../../src/components/ParentVoiceModal';
import { ParentCameraModal } from '../../src/components/ParentCameraModal';
import { NotificationCenter } from '../../src/components/NotificationCenter';
import { DeviceFrame } from '../../src/components/DeviceFrame';
import { SimulatorControls } from '../../src/components/SimulatorControls';
import { useRouter } from 'expo-router';

export default function ParentDashboardRoute() {
  const context = useContext(AppContext);
  const router = useRouter();

  const [parentVoiceOpen, setParentVoiceOpen] = useState(false);
  const [parentCameraOpen, setParentCameraOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [dbParentMessages, setDbParentMessages] = useState<AppNotification[]>([]);

  const fetchParentConversation = () => {
    const famId = context?.activeFamilyId;
    if (!famId || !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(famId)) return;
    Promise.allSettled([
      apiClient.notifications.list(famId),
      apiClient.conversations.listMessages(famId)
    ]).then(([notifRes, msgRes]) => {
      const collected: AppNotification[] = [];
      if (notifRes.status === 'fulfilled' && Array.isArray(notifRes.value?.data)) {
        for (const n of notifRes.value.data) {
          if (n.recipient === 'parent' || n.notif_type === 'reminder') {
            collected.push({
              id: String(n.id),
              title: String(n.title || 'Medication Reminder'),
              message: String(n.message || ''),
              type: 'reminder',
              time: n.created_at
                ? new Date(n.created_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  })
                : 'Recent',
              read: Boolean(n.is_read),
              recipient: 'parent'
            });
          }
        }
      }
      if (msgRes.status === 'fulfilled' && Array.isArray(msgRes.value?.data?.messages)) {
        const incoming = msgRes.value.data.messages
          .filter((m: any) => m.recipient_role === 'parent' || m.recipient_role === 'family')
          .map((m: any) => ({
            id: `msg-${m.id}`,
            title: `Message from ${m.sender_name || 'Coordinator'}`,
            message: String(m.body || ''),
            type: 'info' as const,
            time: m.created_at
              ? new Date(m.created_at).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit'
                })
              : 'Recent',
            read: false,
            recipient: 'parent' as const
          }))
          .reverse();
        collected.push(...incoming);
      }
      setDbParentMessages(collected);
    });
  };

  useEffect(() => {
    fetchParentConversation();
  }, [context?.activeFamilyId]);

  if (!context) return null;

  const isAtorvastatinTaken =
    context.records
      .find((r) => r.id === 'rec-5' || r.title.toLowerCase().includes('atorvastatin'))
      ?.status?.toLowerCase()
      .includes('taken') ||
    context.medications.some(
      (m) =>
        (m.id === 'rec-5' || m.name.toLowerCase().includes('atorvastatin')) && m.status === 'taken'
    ) ||
    false;

  const localParentNotifications = context.notifications.filter((n) => n.recipient === 'parent');
  const seenMsgIds = new Set(dbParentMessages.map((m) => m.id));
  const parentNotifications = [
    ...dbParentMessages,
    ...localParentNotifications.filter((n) => !seenMsgIds.has(n.id))
  ];
  const unreadCount = parentNotifications.filter((n) => !n.read).length;

  return (
    <DeviceFrame>
      <View className="flex-1 relative bg-[#f2f2f7]">
        <ParentModeDashboard
          onSwitchMode={() => {
            context.setAppMode('coordinator');
            router.replace('/(coordinator)');
          }}
          medications={context.records.filter(
            (r) => r.category === 'medications' && r.personId === 'dad'
          )}
          onConfirmMedication={context.handleConfirmMedication}
          onCheckIn={context.handleParentCheckIn}
          onOpenVoice={() => setParentVoiceOpen(true)}
          dadStatus={context.people.find((p) => p.id === 'dad')?.currentStatus || ''}
          isAtorvastatinTaken={isAtorvastatinTaken}
          onOpenNotifications={() => {
            fetchParentConversation();
            setNotificationsOpen(true);
          }}
          unreadCount={unreadCount}
        />

        <ParentVoiceModal
          isOpen={parentVoiceOpen}
          onClose={() => setParentVoiceOpen(false)}
          onConfirmTimeline={(msg) => {
            context.handleAddContextNote(`Voice Check-in: ${msg}`);
          }}
        />

        <ParentCameraModal
          isOpen={parentCameraOpen}
          onClose={() => setParentCameraOpen(false)}
          onUploadDocument={context.handleUploadDocument}
        />

        <NotificationCenter
          isOpen={notificationsOpen}
          onClose={() => setNotificationsOpen(false)}
          notifications={parentNotifications}
          onMarkRead={(nid) => {
            setDbParentMessages((prev) =>
              prev.map((n) => (n.id === nid ? { ...n, read: true } : n))
            );
            context.handleMarkRead(nid);
          }}
          onDismiss={(nid) => {
            setDbParentMessages((prev) => prev.filter((n) => n.id !== nid));
            context.handleDismissNotification(nid);
          }}
          onNavigateScreen={(screen) => {
            if (screen === 'chat_view') {
              router.push('/(parent)/ask');
            } else if (screen === 'care_view') {
              router.push('/(parent)/medicines');
            }
          }}
          onClearAll={context.handleClearAllNotifications}
        />

        <ParentBottomNavBar
          activeTab="home"
          onTabChange={(tab) => {
            if (tab === 'medicines') router.push('/(parent)/medicines');
            else if (tab === 'ask') router.push('/(parent)/ask');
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
