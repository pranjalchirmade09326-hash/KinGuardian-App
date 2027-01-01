import { apiClient } from './api-client/client';

export interface NormalizedWearableActivity {
  subjectId: string;
  provider: string;
  steps: number;
  activeMinutes: number;
  bpSystolic: number;
  bpDiastolic: number;
  sleepHours: number;
  heartRateBpm: number;
  syncedAt: string;
  gateway: 'WearableDataGateway';
  contributingSources: string[];
  deduplicated: boolean;
}

export interface BaselineEvaluationResult {
  kind: 'data_availability' | 'health_change' | 'normal';
  isHealthAlert: boolean;
  dataStatus: 'fresh' | 'stale' | 'disconnected';
  staleHours?: number;
  title: string;
  summary: string;
}

export class WearableDataGateway {
  /**
   * US-077, US-081, US-091: Deterministic baseline & data-quality evaluation.
   * Disconnected or stale wearables always return a data-availability status
   * and never trigger false health-change alerts.
   */
  static evaluateWearableBaseline(params: {
    reading: NormalizedWearableActivity | null;
    connected: boolean;
    baselineSteps?: number;
    staleThresholdHours?: number;
    nowMs?: number;
  }): BaselineEvaluationResult {
    const nowMs = params.nowMs ?? Date.now();
    const staleThreshold = params.staleThresholdHours ?? 12;

    if (!params.connected || !params.reading) {
      return {
        kind: 'data_availability',
        isHealthAlert: false,
        dataStatus: 'disconnected',
        title: 'Wearable Disconnected (Data Availability)',
        summary: 'No active wearable connection. Missing telemetry is not treated as a health alarm.'
      };
    }

    const syncedMs = Date.parse(params.reading.syncedAt);
    const staleHours = Number.isNaN(syncedMs)
      ? staleThreshold + 1
      : Math.max(0, Math.round((nowMs - syncedMs) / (1000 * 60 * 60)));

    if (staleHours >= staleThreshold) {
      return {
        kind: 'data_availability',
        isHealthAlert: false,
        dataStatus: 'stale',
        staleHours,
        title: `Wearable Sync Delayed (${staleHours}h ago)`,
        summary:
          'Wearable data is stale. Excluded from health-change alert logic until fresh sync arrives.'
      };
    }

    const baselineSteps = params.baselineSteps ?? 4000;
    if (params.reading.bpSystolic >= 140) {
      return {
        kind: 'health_change',
        isHealthAlert: true,
        dataStatus: 'fresh',
        title: `Elevated Blood Pressure (${params.reading.bpSystolic}/${params.reading.bpDiastolic} mmHg)`,
        summary: `Observed BP is above baseline (< 140 mmHg) from ${params.reading.provider}.`
      };
    }

    if (params.reading.steps > 0 && params.reading.steps < baselineSteps * 0.65) {
      return {
        kind: 'health_change',
        isHealthAlert: true,
        dataStatus: 'fresh',
        title: `Activity Below Baseline (${params.reading.steps} steps)`,
        summary: `Daily steps dropped more than 35% below the ${baselineSteps} step baseline.`
      };
    }

    return {
      kind: 'normal',
      isHealthAlert: false,
      dataStatus: 'fresh',
      title: 'Within Expected Baseline',
      summary: 'Recent wearable readings are fresh and within expected baseline ranges.'
    };
  }

  static normalizeReading(raw: any, subjectId: string): NormalizedWearableActivity {
    const bpRaw = String(raw?.bp || raw?.normalized?.bp || '120/80');
    const [sysStr, diaStr] = bpRaw.replace(/mmhg/i, '').trim().split('/');
    const steps = Number(raw?.normalized?.steps ?? raw?.steps ?? 0);
    const provider = String(raw?.provider || 'open_wearables');
    const sources: string[] = Array.isArray(raw?.provenance?.contributing_sources)
      ? raw.provenance.contributing_sources
      : [provider];
    return {
      subjectId,
      provider,
      steps,
      activeMinutes: Number(raw?.normalized?.active_minutes ?? Math.round(steps / 100)),
      bpSystolic: Number(raw?.normalized?.bp_systolic ?? sysStr) || 120,
      bpDiastolic: Number(raw?.normalized?.bp_diastolic ?? diaStr) || 80,
      sleepHours: Number(raw?.normalized?.sleep_hours ?? raw?.sleep_hours ?? 7.2),
      heartRateBpm: Number(raw?.normalized?.heart_rate_bpm ?? raw?.heart_rate ?? 72),
      syncedAt: String(raw?.synced_at || new Date().toISOString()),
      gateway: 'WearableDataGateway',
      contributingSources: sources,
      deduplicated: Boolean(raw?.provenance?.deduplicated || sources.length > 1)
    };
  }

  static async getRecentActivity(subjectId: string): Promise<NormalizedWearableActivity[]> {
    const res = await apiClient.subjects.getWearableActivity(subjectId);
    const rows = Array.isArray(res?.data) ? res.data : [];
    return rows.map((r) => WearableDataGateway.normalizeReading(r, subjectId));
  }
}
