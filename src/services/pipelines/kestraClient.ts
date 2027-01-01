import { CONFIG } from '../../constants/config';

export interface KestraExecutionResponse {
  id: string;
  namespace: string;
  flowId: string;
  state?: {
    current?: string;
  };
}

export class KestraClient {
  private baseUrl: string;
  private tenant: string;
  private namespace: string;
  private webhookKey: string;
  private timeoutMs: number;

  constructor(options?: {
    baseUrl?: string;
    tenant?: string;
    namespace?: string;
    webhookKey?: string;
    timeoutMs?: number;
  }) {
    this.baseUrl = (options?.baseUrl || CONFIG.kestraUrl).replace(/\/+$/, '');
    this.tenant = options?.tenant || CONFIG.kestraTenant;
    this.namespace = options?.namespace || CONFIG.kestraNamespace;
    this.webhookKey = options?.webhookKey || CONFIG.kestraWebhookKey;
    this.timeoutMs = options?.timeoutMs ?? 12000;
  }

  public async triggerWebhook(
    flowId: string,
    payload: Record<string, unknown>,
    options?: { namespace?: string; key?: string }
  ): Promise<KestraExecutionResponse> {
    const ns = options?.namespace || this.namespace;
    const key = options?.key || this.webhookKey;
    const url = `${this.baseUrl}/api/v1/${encodeURIComponent(this.tenant)}/executions/webhook/${encodeURIComponent(ns)}/${encodeURIComponent(flowId)}/${encodeURIComponent(key)}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });
      const json = (await res.json().catch(() => ({}))) as KestraExecutionResponse & {
        message?: string;
      };
      if (!res.ok) {
        const err = new Error(json?.message || `Kestra webhook error (${res.status})`) as Error & {
          status?: number;
        };
        err.status = res.status;
        throw err;
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  }

  public async getExecution(executionId: string): Promise<KestraExecutionResponse> {
    const url = `${this.baseUrl}/api/v1/${encodeURIComponent(this.tenant)}/executions/${encodeURIComponent(executionId)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal
      });
      if (!res.ok) {
        throw new Error(`Kestra execution fetch error (${res.status})`);
      }
      return (await res.json()) as KestraExecutionResponse;
    } finally {
      clearTimeout(timer);
    }
  }

  public triggerWearablesToFhirSync(subjectId: string, provider = 'open_wearables') {
    return this.triggerWebhook('wearables-to-fhir-sync', {
      subject_id: subjectId,
      provider,
      triggered_at: new Date().toISOString()
    });
  }

  public triggerDailyParentCheckin(
    subjectId: string,
    payload: Record<string, unknown> = {}
  ) {
    return this.triggerWebhook('daily-parent-checkin-pipeline', {
      subject_id: subjectId,
      ...payload,
      triggered_at: new Date().toISOString()
    });
  }
}

export const kestraClient = new KestraClient();
