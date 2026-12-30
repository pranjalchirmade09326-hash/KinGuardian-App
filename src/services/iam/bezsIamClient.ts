import { CONFIG } from '../../constants/config';
import { AuthUser, UserRole } from '../../types/auth';

export interface BezsIamSessionResponse {
  session?: {
    id: string;
    userId: string;
    token?: string;
    activeOrganizationId?: string | null;
    expiresAt?: string;
  };
  user?: {
    id: string;
    name: string;
    email: string;
    role?: string;
    image?: string | null;
    [key: string]: unknown;
  };
  activeRole?: string | null;
  organizations?: Array<{ id: string; name: string; slug: string; role?: string }>;
  permissions?: string[];
}

export interface BezsIamAuthResult {
  token: string;
  jwt: string;
  user: AuthUser;
  rawSession?: BezsIamSessionResponse;
}

function mapIamRole(rawRole?: string | null): UserRole {
  const normalized = (rawRole || '').toLowerCase();
  if (normalized === 'parent' || normalized === 'patient') {
    return 'parent';
  }
  return 'coordinator';
}

function toAuthUser(
  rawUser: NonNullable<BezsIamSessionResponse['user']>,
  fallbackRole?: UserRole,
  extra?: Partial<AuthUser>
): AuthUser {
  return {
    id: String(rawUser.id),
    name: String(rawUser.name || rawUser.email || 'User'),
    email: String(rawUser.email || ''),
    role: fallbackRole ?? mapIamRole(rawUser.role),
    city: extra?.city ?? (typeof rawUser.city === 'string' ? rawUser.city : ''),
    country: extra?.country ?? (typeof rawUser.country === 'string' ? rawUser.country : ''),
    phone: extra?.phone ?? (typeof rawUser.phone === 'string' ? rawUser.phone : undefined),
    avatarUrl:
      extra?.avatarUrl ?? (typeof rawUser.image === 'string' ? rawUser.image : undefined)
  };
}

export class BezsIamClient {
  private baseUrl: string;
  private timeoutMs: number;

  constructor(baseUrl = CONFIG.iamUrl, timeoutMs = 3000) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.timeoutMs = timeoutMs;
  }

  private async request<T>(
    path: string,
    options: {
      method?: string;
      body?: unknown;
      token?: string | null;
    } = {}
  ): Promise<{ data: T; headers: Headers }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      };
      if (options.token) {
        headers.Authorization = `Bearer ${options.token}`;
      }

      const res = await fetch(`${this.baseUrl}${path}`, {
        method: options.method || 'GET',
        headers,
        credentials: 'include',
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal
      });

      const data = (await res.json().catch(() => ({}))) as T & {
        message?: string;
        code?: string;
      };

      if (!res.ok) {
        const err = new Error(data?.message || `IAM request failed (${res.status})`) as Error & {
          status?: number;
          code?: string;
        };
        err.status = res.status;
        err.code = data?.code;
        throw err;
      }

      return { data, headers: res.headers };
    } finally {
      clearTimeout(timer);
    }
  }

  public async getJwtToken(sessionToken: string): Promise<string | null> {
    try {
      const { data } = await this.request<{ token?: string }>('/api/auth/token', {
        method: 'GET',
        token: sessionToken
      });
      return data?.token || null;
    } catch {
      return null;
    }
  }

  public async getSession(token: string): Promise<BezsIamSessionResponse | null> {
    const { data } = await this.request<BezsIamSessionResponse>('/api/auth/get-session', {
      method: 'GET',
      token
    });
    return data?.user ? data : null;
  }

  public async signIn(email: string, password: string): Promise<BezsIamAuthResult> {
    const { data, headers } = await this.request<{
      token?: string;
      user?: BezsIamSessionResponse['user'];
    }>('/api/auth/sign-in/email', {
      method: 'POST',
      body: { email, password }
    });

    const sessionToken = headers.get('set-auth-token') || data?.token;
    if (!sessionToken || !data?.user) {
      throw new Error('Invalid response from bezs-iam sign-in');
    }

    const [jwt, session] = await Promise.all([
      this.getJwtToken(sessionToken),
      this.getSession(sessionToken).catch(() => null)
    ]);

    const resolvedRole = mapIamRole(session?.activeRole || data.user.role);
    const authUser = toAuthUser(data.user, resolvedRole);

    return {
      token: sessionToken,
      jwt: jwt || sessionToken,
      user: authUser,
      rawSession: session || undefined
    };
  }

  public async signUp(payload: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
    city?: string;
    country?: string;
    phone?: string;
  }): Promise<BezsIamAuthResult> {
    const { data, headers } = await this.request<{
      token?: string;
      user?: BezsIamSessionResponse['user'];
    }>('/api/auth/sign-up/email', {
      method: 'POST',
      body: {
        name: payload.name,
        email: payload.email,
        password: payload.password
      }
    });

    const sessionToken = headers.get('set-auth-token') || data?.token;
    if (!sessionToken || !data?.user) {
      throw new Error('Invalid response from bezs-iam sign-up');
    }

    const jwt = await this.getJwtToken(sessionToken);
    const authUser = toAuthUser(data.user, payload.role, {
      city: payload.city || '',
      country: payload.country || '',
      phone: payload.phone
    });

    return {
      token: sessionToken,
      jwt: jwt || sessionToken,
      user: authUser
    };
  }

  public async signOut(token: string): Promise<void> {
    await this.request('/api/auth/sign-out', {
      method: 'POST',
      token,
      body: {}
    }).catch(() => undefined);
  }
}

export const bezsIamClient = new BezsIamClient();
