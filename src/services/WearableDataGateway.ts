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

export class WearableDataGateway {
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
