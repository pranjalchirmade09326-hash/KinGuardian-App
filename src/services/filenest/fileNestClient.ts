import { CONFIG } from '../../constants/config';

export interface FileNestFileRecord {
  id: string;
  project_id?: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  status: string;
  category?: string;
  tags?: string[];
  metadata?: Record<string, unknown>;
  created_at?: string;
  updated_at?: string;
}

export interface FileNestUploadInitResponse {
  file_id: string;
  upload_url: string;
  method?: string;
  headers?: Record<string, string>;
  expires_at?: string;
}

export class FileNestClient {
  private baseUrl: string;
  private projectId: string;
  private apiKey: string;
  private getTokenFn?: () => Promise<string | null>;
  private timeoutMs: number;

  constructor(options?: {
    baseUrl?: string;
    projectId?: string;
    apiKey?: string;
    getToken?: () => Promise<string | null>;
    timeoutMs?: number;
  }) {
    this.baseUrl = (options?.baseUrl || CONFIG.fileNestUrl).replace(/\/+$/, '');
    this.projectId = options?.projectId || CONFIG.fileNestProjectId;
    this.apiKey = options?.apiKey || CONFIG.fileNestApiKey;
    this.getTokenFn = options?.getToken;
    this.timeoutMs = options?.timeoutMs ?? 15000;
  }

  public setTokenProvider(fn: () => Promise<string | null>) {
    this.getTokenFn = fn;
  }

  private async getAuthHeader(): Promise<string | null> {
    if (this.apiKey) return `Bearer ${this.apiKey}`;
    const token = this.getTokenFn ? await this.getTokenFn() : null;
    return token ? `Bearer ${token}` : null;
  }

  private async request<T>(
    method: string,
    path: string,
    options?: { body?: unknown; params?: Record<string, string> }
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let url = `${this.baseUrl}/v1${path.startsWith('/') ? path : `/${path}`}`;
    if (options?.params) {
      const qs = new URLSearchParams(options.params).toString();
      if (qs) url += `?${qs}`;
    }

    try {
      const authHeader = await this.getAuthHeader();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(authHeader ? { Authorization: authHeader } : {})
      };

      const res = await fetch(url, {
        method,
        headers,
        body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal
      });

      const json = (await res.json().catch(() => ({}))) as T & {
        error?: { message?: string };
      };

      if (!res.ok) {
        const err = new Error(
          json?.error?.message || `FileNest request failed (${res.status})`
        ) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }

      return json;
    } finally {
      clearTimeout(timer);
    }
  }

  public async initUpload(
    payload: {
      filename: string;
      content_type: string;
      size_bytes: number;
      tags?: string[];
      metadata?: Record<string, unknown>;
    },
    projectId = this.projectId
  ): Promise<FileNestUploadInitResponse> {
    return this.request<FileNestUploadInitResponse>(
      'POST',
      `/projects/${encodeURIComponent(projectId)}/files/upload`,
      { body: payload }
    );
  }

  public async confirmUpload(fileId: string, projectId = this.projectId): Promise<FileNestFileRecord> {
    return this.request<FileNestFileRecord>(
      'POST',
      `/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}/confirm`
    );
  }

  public async uploadFile(
    payload: {
      filename: string;
      content_type: string;
      size_bytes: number;
      body?: Blob | ArrayBuffer | string;
      tags?: string[];
      metadata?: Record<string, unknown>;
    },
    projectId = this.projectId
  ): Promise<FileNestFileRecord> {
    const init = await this.initUpload(
      {
        filename: payload.filename,
        content_type: payload.content_type,
        size_bytes: payload.size_bytes,
        tags: payload.tags,
        metadata: payload.metadata
      },
      projectId
    );

    if (payload.body !== undefined && init.upload_url) {
      const putRes = await fetch(init.upload_url, {
        method: init.method || 'PUT',
        headers: {
          'Content-Type': payload.content_type,
          ...(init.headers || {})
        },
        body: payload.body as any
      });
      if (!putRes.ok) {
        throw new Error(`Presigned upload PUT failed (${putRes.status})`);
      }
    }

    return this.confirmUpload(init.file_id, projectId);
  }

  public async listFiles(
    params?: { q?: string; category?: string; status?: string; limit?: number; metadata?: string },
    projectId = this.projectId
  ): Promise<{ items: FileNestFileRecord[]; total?: number }> {
    const query: Record<string, string> = {};
    if (params?.q) query.q = params.q;
    if (params?.category) query.category = params.category;
    if (params?.status) query.status = params.status;
    if (params?.limit !== undefined) query.limit = String(params.limit);
    if (params?.metadata) query.metadata = params.metadata;

    return this.request<{ items: FileNestFileRecord[]; total?: number }>(
      'GET',
      `/projects/${encodeURIComponent(projectId)}/files`,
      { params: query }
    );
  }

  public async getFile(fileId: string, projectId = this.projectId): Promise<FileNestFileRecord> {
    return this.request<FileNestFileRecord>(
      'GET',
      `/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}`
    );
  }

  public async getDownloadUrl(
    fileId: string,
    options?: { ttl?: number; inline?: boolean },
    projectId = this.projectId
  ): Promise<{ download_url: string; expires_at?: string }> {
    const params: Record<string, string> = {};
    if (options?.ttl !== undefined) params.ttl = String(options.ttl);
    if (options?.inline !== undefined) params.inline = String(options.inline);

    return this.request<{ download_url: string; expires_at?: string }>(
      'GET',
      `/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}/download`,
      { params }
    );
  }

  public async deleteFile(fileId: string, projectId = this.projectId): Promise<void> {
    await this.request(
      'DELETE',
      `/projects/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}`
    );
  }
}

export const fileNestClient = new FileNestClient();
