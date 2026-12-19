import { useContext, useEffect, useState } from 'react';
import { View } from 'react-native';
import { AppContext } from '../../src/store/AppContext';
import { HealthDashboard } from '../../src/components/HealthDashboard';
import { BottomNavBar } from '../../src/components/Navigation';
import { QuickActionsModal } from '../../src/components/QuickActionsModal';
import { AskKinGuardianModal } from '../../src/components/AskKinGuardianModal';
import { CheckInModal } from '../../src/components/CheckInModal';

import { NotificationCenter } from '../../src/components/NotificationCenter';
import { DeviceFrame } from '../../src/components/DeviceFrame';
import { SimulatorControls } from '../../src/components/SimulatorControls';
import { useRouter } from 'expo-router';
import { apiClient } from '../../src/services/api-client/client';
import { AppNotification } from '../../src/types';

export default function CoordinatorDashboardRoute() {
  const context = useContext(AppContext);
  const router = useRouter();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [dbNotifications, setDbNotifications] = useState<AppNotification[]>([]);
  const [dbAtorvastatinTaken, setDbAtorvastatinTaken] = useState<boolean | null>(null);
  const [quickActionsTab, setQuickActionsTab] = useState<
    'menu' | 'log_bp' | 'add_med' | 'add_context' | 'add_appt'
  >('menu');

  const fetchDbNotifications = () => {
    const famId = context?.activeFamilyId;
    if (!famId || !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(famId)) return;
    apiClient.notifications
      .list(famId)
      .then((res) => {
        if (!Array.isArray(res?.data)) return;
        setDbNotifications(
          res.data
            .filter((n: any) => n.recipient !== 'parent')
            .map((n: any) => ({
              id: String(n.id),
              title: String(n.title || 'Notification'),
              message: String(n.message || ''),
              type: n.notif_type === 'alert' ? 'alert' : 'info',
              time: n.created_at
                ? new Date(n.created_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  })
                : 'Recent',
              read: Boolean(n.is_read),
              recipient: 'coordinator' as const
            }))
        );
      })
      .catch(() => {});
  };

  useEffect(() => {
    fetchDbNotifications();
    const dadSid = context?.people.find(
      (p) => p.id === 'dad' || (p.relationship || '').toLowerCase().includes('father')
    )?.backendSubjectId;
    if (dadSid && /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(dadSid)) {
      apiClient.medications
        .listBySubject(dadSid)
        .then((res) => {
          if (!Array.isArray(res?.data)) return;
          const atorv = res.data.find((m: any) =>
            String(m.medication_name || '')
              .toLowerCase()
              .includes('atorvastatin')
          );
          if (atorv) {
            setDbAtorvastatinTaken(atorv.status === 'taken');
          }
        })
        .catch(() => {});
    }
  }, [context?.activeFamilyId, context?.medications]);

  if (!context) return null;

  const openQuickActionsWithTab = (
    tab: 'menu' | 'log_bp' | 'add_med' | 'add_context' | 'add_appt'
  ) => {
    setQuickActionsTab(tab);
    context.setQuickActionsOpen(true);
  };

  const currentObservation =
    context.observations[context.currentPersonId] || context.observations.dad;
  const currentPerson =
    context.people.find((p) => p.id === context.currentPersonId) || context.people[0];
  const isAtorvastatinTaken =
    dbAtorvastatinTaken !== null
      ? dbAtorvastatinTaken
      : context.medications.find((m) => m.id === 'rec-5')?.status === 'taken';

  const localCoordinatorNotifications = context.notifications.filter(
    (n) => n.recipient !== 'parent'
  );
  const seenNotifKeys = new Set(
    dbNotifications.map((n) => `${n.title.toLowerCase()}::${n.message.toLowerCase()}`)
  );
  const coordinatorNotifications = [
    ...dbNotifications,
    ...localCoordinatorNotifications.filter(
      (n) => !seenNotifKeys.has(`${n.title.toLowerCase()}::${n.message.toLowerCase()}`)
    )
  ];
  const unreadCount = coordinatorNotifications.filter((n) => !n.read).length;

  return (
    <DeviceFrame>
      <View className="flex-1 relative bg-[#f8f9ff]">
        <HealthDashboard
          observation={currentObservation}
          people={context.people}
          currentPersonId={context.currentPersonId}
          onSelectPerson={context.setCurrentPersonId}
          onViewTransparency={() => router.push(`/parent/${context.currentPersonId}/insights`)}
          onOpenCheckIn={() => context.setCheckInOpen(true)}
          onAddContext={() => openQuickActionsWithTab('add_context')}
          onTalkToDoctor={() => {
            context.setAskAIQuery(
              `I'd like to consult with Dr. Sharma regarding Dad's BP pattern of ${context.currentBP} and active steps drop.`
            );
            context.setAskAIOpen(true);
          }}
          onOpenQuickActions={(tab) => openQuickActionsWithTab(tab || 'menu')}
          onViewVitalDetail={(type) => {
            context.setCurrentPersonId(type === 'bp' ? 'dad' : 'mom');
            router.push(`/parent/${type === 'bp' ? 'dad' : 'mom'}`);
          }}
          currentBP={context.currentBP}
          currentGlucose={context.currentGlucose}
          isAtorvastatinTaken={isAtorvastatinTaken}
          onRemindDad={() => {
            context.sendMedicationReminder('rec-5');
          }}
          onContactCaregiver={() => router.push('/care')}
          onViewMedication={() => router.push('/care')}
          onOpenNotifications={() => {
            fetchDbNotifications();
            setNotificationsOpen(true);
          }}
          unreadCount={unreadCount}
          currentScenario={context.currentScenario}
          onCheckInWithDad={context.sendCheckInRequest}
        />

        <BottomNavBar
          activeTab="home"
          currentScreen="health_dashboard"
          onTabChange={(tab) => {
            if (tab === 'home') router.push('/(coordinator)');
            else if (tab === 'parents') router.push('/(coordinator)/parents');
            else if (tab === 'ask') context.setAskAIOpen(true);
            else if (tab === 'care') router.push('/(coordinator)/care');
            else if (tab === 'profile') router.push('/(coordinator)/profile');
          }}
          onOpenQuickActions={() => openQuickActionsWithTab('menu')}
          onOpenAskAI={() => context.setAskAIOpen(true)}
        />

        {/* Overlays */}
        <QuickActionsModal
          isOpen={context.quickActionsOpen}
          initialTab={quickActionsTab}
          onClose={() => context.setQuickActionsOpen(false)}
          onSelectAction={(actionType) => {
            if (actionType === 'ask') context.setAskAIOpen(true);
            else if (actionType === 'family') router.push('/chat');
            else if (actionType === 'report') router.push('/records');
          }}
          onLogVitalSuccess={context.handleManualBPLog}
          onAddMedicationSuccess={context.handleAddMedication}
          onAddAppointmentSuccess={context.handleAddAppointment}
          onAddContextSuccess={context.handleAddContextNote}
        />

        <AskKinGuardianModal
          isOpen={context.askAIOpen}
          onClose={() => context.setAskAIOpen(false)}
          initialQuery={context.askAIQuery}
          currentSubject={context.currentPersonId}
        />

        <CheckInModal
          isOpen={context.checkInOpen}
          person={currentPerson}
          onClose={() => context.setCheckInOpen(false)}
          onSendCheckIn={(msg) => context.showToast(`Delivered message: "${msg}"`)}
        />

        <NotificationCenter
          isOpen={notificationsOpen}
          onClose={() => setNotificationsOpen(false)}
          notifications={coordinatorNotifications}
          onMarkRead={(nid) => {
            setDbNotifications((prev) =>
              prev.map((n) => (n.id === nid ? { ...n, read: true } : n))
            );
            context.handleMarkRead(nid);
          }}
          onDismiss={(nid) => {
            setDbNotifications((prev) => prev.filter((n) => n.id !== nid));
            context.handleDismissNotification(nid);
          }}
          onNavigateScreen={(screen) => {
            if (screen === 'vitals_detail') {
              router.push('/(coordinator)/parent/dad');
            } else if (screen === 'chat_view') {
              router.push('/(coordinator)/family-chat');
            } else if (screen === 'search_records') {
              router.push('/(coordinator)/records');
            } else if (screen === 'care_view') {
              router.push('/(coordinator)/care');
            } else if (screen === 'transparency_insight') {
              router.push('/(coordinator)/parent/dad/insights');
            }
          }}
          onClearAll={context.handleClearAllNotifications}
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
