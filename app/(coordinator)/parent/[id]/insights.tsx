import { useContext, useEffect, useState } from 'react';
import { View } from 'react-native';
import { AppContext } from '../../../../src/store/AppContext';
import { TransparencyInsightScreen } from '../../../../src/components/TransparencyInsightScreen';
import { DeviceFrame } from '../../../../src/components/DeviceFrame';
import { SimulatorControls } from '../../../../src/components/SimulatorControls';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { apiClient } from '../../../../src/services/api-client/client';

export default function ClinicalInsightsRoute() {
  const context = useContext(AppContext);
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: 'dad' | 'mom' }>();
  const [trendData, setTrendData] = useState<any>(null);
  const [guardianMoment, setGuardianMoment] = useState<any>(null);

  const personId = id || 'dad';
  const matchedPerson = context?.people.find((p) => p.id === personId) || context?.people[0];
  const targetSubjectId = matchedPerson?.backendSubjectId;

  const runTrendCalc = () => {
    if (!targetSubjectId) return;
    apiClient.subjects
      .runInsightEngine(targetSubjectId)
      .then((res) => {
        if (res?.data?.trend) setTrendData(res.data.trend);
        if (res?.data?.guardian_moment && res.data.guardian_moment.status !== 'dismissed') {
          const gm = res.data.guardian_moment;
          setGuardianMoment({
            id: String(gm.id),
            title: gm.title,
            summary: gm.summary,
            timeframe: 'Last 5 days vs 30-day baseline',
            sources: [
              `care_insights (${gm.insight_type || 'guardian_moment'})`,
              `Wearable Telemetry (${res.data.trend?.readings_count ?? 0} readings)`,
              'FHIR Observation'
            ],
            nextSteps: [
              'Check in with parent to confirm energy & hydration.',
              'Review activity & medication adherence trend.'
            ]
          });
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    runTrendCalc();
  }, [targetSubjectId]);

  if (!context) return null;

  const currentObservation = context.observations[personId] || context.observations.dad;

  return (
    <DeviceFrame>
      <View className="flex-1 relative bg-[#f8f9ff]">
        <TransparencyInsightScreen
          observation={{
            ...currentObservation,
            transparency: {
              ...currentObservation.transparency,
              readingsHistory: personId === 'dad' ? context.bpHistory : context.glucoseHistory
            }
          }}
          trendData={trendData}
          guardianMoment={guardianMoment}
          onRecalculateTrends={runTrendCalc}
          onDismissInsight={(insightId) => {
            if (!targetSubjectId) return;
            apiClient.subjects
              .dismissInsight(targetSubjectId, insightId)
              .then(() => {
                setGuardianMoment(null);
                context.showToast('Insight dismissed — duplicate runs will be suppressed.');
              })
              .catch(() => {});
          }}
          onBack={() => router.replace('/(coordinator)')}
          onAskFollowUp={(query) => {
            context.setAskAIQuery(query);
            context.setAskAIOpen(true);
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
