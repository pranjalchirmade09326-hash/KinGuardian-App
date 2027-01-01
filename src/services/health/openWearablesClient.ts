import { CONFIG } from '../../constants/config';

export interface OpenWearablesConnection {
  provider: string;
  status: string;
  connected_at?: string;
  last_synced_at?: string;
  scopes?: string[];
}

export interface OpenWearablesSyncStatus {
  user_id: string;
  last_synced_at?: string;
  status?: string;
  providers?: OpenWearablesConnection[];
  latest?: Record<string, unknown>;
}

export class OpenWearablesClient {
  private baseUrl: string;
  private apiKey: string;
  private timeoutMs: number;

  constructor(options?: { baseUrl?: string; apiKey?: string; timeoutMs?: number }) {
    this.baseUrl = (options?.baseUrl || CONFIG.openWearablesUrl).replace(/\/+$/, '');
    this.apiKey = options?.apiKey || CONFIG.openWearablesApiKey;
    this.timeoutMs = options?.timeoutMs ?? 12000;
  }

  private async request<T>(
    method: string,
    path: string,
    options?: { body?: unknown }
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      };
      if (this.apiKey) {
        headers['X-Open-Wearables-API-Key'] = this.apiKey;
      }

      const res = await fetch(`${this.baseUrl}/api/v1${path}`, {
        method,
        headers,
        body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal
      });

      const json = (await res.json().catch(() => ({}))) as T & { detail?: string; message?: string };
      if (!res.ok) {
        const err = new Error(
          json?.detail || json?.message || `Open Wearables error (${res.status})`
        ) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  }

  public async ensureUser(payload: {
    email?: string;
    first_name?: string;
    last_name?: string;
  }): Promise<{ id: string }> {
    return this.request<{ id: string }>('POST', '/users', { body: payload });
  }

  public async listConnections(userId: string): Promise<OpenWearablesConnection[]> {
    const res = await this.request<{ connections?: OpenWearablesConnection[] } | OpenWearablesConnection[]>(
      'GET',
      `/users/${encodeURIComponent(userId)}/connections`
    );
    if (Array.isArray(res)) return res;
    return res.connections || [];
  }

  public async disconnectProvider(userId: string, provider: string): Promise<void> {
    await this.request(
      'DELETE',
      `/users/${encodeURIComponent(userId)}/connections/${encodeURIComponent(provider)}`
    );
  }

  public async syncProvider(provider: string, userId: string): Promise<any> {
    return this.request(
      'POST',
      `/providers/${encodeURIComponent(provider)}/users/${encodeURIComponent(userId)}/sync`
    );
  }

  public async syncSdkPayload(
    userId: string,
    payload: {
      provider: string;
      sdkVersion?: string;
      syncTimestamp?: string;
      readings?: unknown[];
    }
  ): Promise<any> {
    return this.request('POST', `/sdk/users/${encodeURIComponent(userId)}/sync`, {
      body: {
        sdkVersion: '1.0.0',
        syncTimestamp: new Date().toISOString(),
        ...payload
      }
    });
  }

  public async getSdkSyncStatus(userId: string): Promise<OpenWearablesSyncStatus> {
    return this.request<OpenWearablesSyncStatus>(
      'GET',
      `/sdk/users/${encodeURIComponent(userId)}/sync/status`
    );
  }
}

export const openWearablesClient = new OpenWearablesClient();
