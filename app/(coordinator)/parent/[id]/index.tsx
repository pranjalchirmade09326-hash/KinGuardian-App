import { useContext, useEffect, useState } from 'react';
import { View } from 'react-native';
import { AppContext } from '../../../../src/store/AppContext';
import { VitalsDetailScreen } from '../../../../src/components/VitalsDetailScreen';
import { BottomNavBar } from '../../../../src/components/Navigation';
import { DeviceFrame } from '../../../../src/components/DeviceFrame';
import { SimulatorControls } from '../../../../src/components/SimulatorControls';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { apiClient } from '../../../../src/services/api-client/client';

export default function ParentDetailRoute() {
  const context = useContext(AppContext);
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [fhirReadings, setFhirReadings] = useState<any[] | null>(null);

  const personId = id || context?.currentPersonId || context?.familyMembers[0]?.id || 'dad';
  const matchedPerson = context?.familyMembers.find(
    (p) => p.id === personId || p.backendSubjectId === personId
  );
  const targetSubjectId = matchedPerson?.backendSubjectId;

  useEffect(() => {
    let active = true;
    if (!targetSubjectId) return;
    apiClient.subjects
      .getFhirObservations(targetSubjectId)
      .then((bundle: any) => {
        if (!active) return;
        const entries = Array.isArray(bundle?.entry) ? bundle.entry : [];
        const mapped: any[] = entries
          .map((e: any) => e?.resource)
          .filter((r: any) => r && r.resourceType === 'Observation')
          .map((obs: any) => {
            const sysComp = obs.component?.find((c: any) =>
              String(c.code?.text || '')
                .toLowerCase()
                .includes('systolic')
            );
            const diaComp = obs.component?.find((c: any) =>
              String(c.code?.text || '')
                .toLowerCase()
                .includes('diastolic')
            );
            const val = sysComp?.valueQuantity?.value
              ? `${sysComp.valueQuantity.value}/${diaComp?.valueQuantity?.value || 80} ${
                  sysComp.valueQuantity.unit || 'mmHg'
                }`
              : obs.valueString ||
                `${obs.valueQuantity?.value ?? ''} ${obs.valueQuantity?.unit || ''}`.trim();
            const dt = obs.effectiveDateTime ? new Date(obs.effectiveDateTime) : new Date();
            const dateStr = !Number.isNaN(dt.getTime())
              ? dt.toLocaleString([], {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit'
                })
              : 'Recent';
            return {
              date: dateStr,
              value: val,
              status: (sysComp?.valueQuantity?.value || 120) >= 140 ? 'elevated' : 'normal',
              source: 'FHIR R4 Observation'
            };
          });
        setFhirReadings(mapped);
      })
      .catch(() => {
        if (active) setFhirReadings(null);
      });
    return () => {
      active = false;
    };
  }, [targetSubjectId]);

  if (!context) return null;

  const isFather =
    personId === 'dad' ||
    matchedPerson?.relationship?.toLowerCase().includes('father') ||
    matchedPerson?.relationship?.toLowerCase().includes('dad') ||
    matchedPerson?.relation?.toLowerCase().includes('father') ||
    false;

  const activeHistory =
    fhirReadings && fhirReadings.length > 0
      ? fhirReadings
      : isFather
        ? context.bpHistory
        : context.glucoseHistory;

  return (
    <DeviceFrame>
      <View className="flex-1 relative bg-[#f8f9ff]">
        <VitalsDetailScreen
          personId={personId}
          onBack={() => router.replace('/(coordinator)')}
          onLogBP={context.handleManualBPLog}
          onLogGlucose={context.handleManualGlucoseLog}
          readingsHistory={activeHistory}
        />
        <BottomNavBar
          activeTab="parents"
          currentScreen="vitals_detail"
          onTabChange={(tab) => {
            if (tab === 'home') router.push('/(coordinator)');
            else if (tab === 'parents') router.push('/(coordinator)/parents');
            else if (tab === 'ask') context.setAskAIOpen(true);
            else if (tab === 'care') router.push('/(coordinator)/care');
            else if (tab === 'profile') router.push('/(coordinator)/profile');
          }}
          onOpenQuickActions={() => context.setQuickActionsOpen(true)}
          onOpenAskAI={() => context.setAskAIOpen(true)}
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
