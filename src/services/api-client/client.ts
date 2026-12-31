/* eslint-disable */
/**
 * DrGodly Typed Mobile API Client.
 * Automatically wraps KinGuardian REST API endpoints with typed contracts,
 * automatic Bearer token injection, correlation tracking, and idempotency support.
 */

import {
  UUID,
  ErrorResponse,
  FamilyMembership,
  CareSubjectResponse,
  MedicationConfirmRequest,
  MedicationAdherenceResponse,
  WellbeingCheckinCreate,
  WellbeingCheckinResponse,
  CareTaskCreate,
  CareTaskResponse,
  ConsentGrantRequest,
  ConsentResponse,
  HealthCheckResponse,
  ApiResponse,
  UserProfile,
  UserCreateInput,
  UserUpdateInput,
  ListUsersQuery,
  EmergencyContact,
  EmergencyContactCreate,
  EmergencyContactUpdate,
  AlertIncident,
  AlertCreateInput,
  ListAlertsQuery,
  AcknowledgeAlertInput,
  ResolveAlertInput
} from './types';
import { CONFIG } from '../../constants/config';

export class DrGodlyApiError extends Error {
  public readonly code: string;
  public readonly requestId: string;
  public readonly statusCode: number;
  public readonly details?: Record<string, any> | null;

  constructor(statusCode: number, error: ErrorResponse['error']) {
    super(error.message);
    this.name = 'DrGodlyApiError';
    this.statusCode = statusCode;
    this.code = error.code;
    this.requestId = error.request_id;
    this.details = error.details;
  }
}

export interface ClientConfig {
  baseUrl: string;
  authToken?: string;
  getAuthToken?: () => Promise<string | null>;
  timeoutMs?: number;
}

export class DrGodlyApiClient {
  private baseUrl: string;
  private authToken: string | null = null;
  private getAuthTokenFn?: () => Promise<string | null>;
  private onUnauthorizedFn?: () => void;
  private timeoutMs: number;

  constructor(config: ClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.authToken = config.authToken || null;
    this.getAuthTokenFn = config.getAuthToken;
    this.timeoutMs = config.timeoutMs || 15000;
  }

  public setAuthToken(token: string | null) {
    this.authToken = token;
  }

  public setOnUnauthorized(cb: (() => void) | undefined) {
    this.onUnauthorizedFn = cb;
  }

  private async getActiveToken(): Promise<string | null> {
    if (this.getAuthTokenFn) {
      return await this.getAuthTokenFn();
    }
    return this.authToken;
  }

  private async request<T>(
    method: string,
    path: string,
    options: {
      body?: any;
      params?: Record<string, string>;
      idempotencyKey?: string;
      customHeaders?: Record<string, string>;
      timeoutMs?: number;
    } = {}
  ): Promise<T> {
    const token = await this.getActiveToken();
    let url = `${this.baseUrl}${path.startsWith('/') ? path : '/' + path}`;

    if (options.params) {
      const searchParams = new URLSearchParams(options.params);
      url += `?${searchParams.toString()}`;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Request-ID': this.generateUUID(),
      ...options.customHeaders
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    if (options.idempotencyKey) {
      headers['Idempotency-Key'] = options.idempotencyKey;
    }

    const requestTimeoutMs = options.timeoutMs ?? this.timeoutMs;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), requestTimeoutMs);

    try {
      const res = await fetch(url, {
        method,
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 401 && !path.includes('/auth/sign-in') && this.onUnauthorizedFn) {
          this.onUnauthorizedFn();
        }
        if (json && json.error) {
          throw new DrGodlyApiError(res.status, json.error);
        }
        throw new Error(`HTTP Error ${res.status}: ${res.statusText}`);
      }

      return json as T;
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        throw new Error(`Request timeout after ${requestTimeoutMs}ms`);
      }
      throw err;
    }
  }

  private async uploadFormData<T>(path: string, formData: FormData, timeoutMs = 45000): Promise<T> {
    const token = await this.getActiveToken();
    const url = `${this.baseUrl}${path.startsWith('/') ? path : '/' + path}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Request-ID': this.generateUUID()
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers,
        body: formData,
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 && this.onUnauthorizedFn) {
          this.onUnauthorizedFn();
        }
        if (json && json.error) {
          throw new DrGodlyApiError(res.status, json.error);
        }
        throw new Error(`HTTP Error ${res.status}: ${res.statusText}`);
      }
      return json as T;
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        throw new Error(`Request timeout after ${timeoutMs}ms`);
      }
      throw err;
    }
  }

  private generateUUID(): string {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  // Domain API Modules

  public readonly system = {
    liveness: () => this.request<HealthCheckResponse>('GET', '/health'),
    readiness: () => this.request<HealthCheckResponse>('GET', '/health/ready')
  };

  public readonly families = {
    list: () =>
      this.request<
        ApiResponse<
          Array<{ id: string; name: string; invite_code?: string; coordinator_name?: string }>
        >
      >('GET', '/api/v1/families'),
    create: (name: string, primaryCoordinatorProfileId?: string) =>
      this.request<
        ApiResponse<{ id: string; name: string; invite_code?: string; membership?: any }>
      >('POST', '/api/v1/families', {
        body: {
          name,
          primary_coordinator_profile_id: primaryCoordinatorProfileId || null
        }
      }),
    joinByCode: (code: string) =>
      this.request<
        ApiResponse<{
          family: { id: string; name: string; invite_code?: string; coordinator_name?: string };
          subjects: any[];
          subject_id?: string | null;
          coordinator_name?: string | null;
        }>
      >('POST', '/api/v1/families/join-by-code', { body: { code } }),
    getDashboard: (familyId: UUID) =>
      this.request<any>('GET', `/api/v1/families/${familyId}/dashboard`),
    getHome: (familyId: UUID) => this.request<any>('GET', `/api/v1/families/${familyId}/home`),
    listMembers: (familyId: UUID) =>
      this.request<ApiResponse<FamilyMembership[]>>('GET', `/api/v1/families/${familyId}/members`),

    createInvitation: (payload: {
      family_id: string;
      invited_name: string;
      invited_email?: string;
      invited_phone?: string;
      role?: 'parent' | 'coordinator' | 'caregiver';
      invited_by?: string;
    }) => this.request<ApiResponse<any>>('POST', '/api/v1/invitations', { body: payload }),

    listInvitations: (params?: { status_filter?: string; email?: string }) =>
      this.request<ApiResponse<any[]>>('GET', '/api/v1/invitations', {
        params: params as Record<string, string> | undefined
      }),

    acceptInvitation: (invitationId: string, userId?: string) =>
      this.request<ApiResponse<{ invitation: any; membership: any; care_grant: any }>>(
        'POST',
        `/api/v1/invitations/${invitationId}/accept`,
        { body: { user_id: userId || null } }
      )
  };

  public readonly subjects = {
    getSummary: (familyId: UUID, subjectId: UUID) =>
      this.request<any>('GET', `/api/v1/families/${familyId}/subjects/${subjectId}/summary`),
    getScopedSummary: (subjectId: string) =>
      this.request<
        ApiResponse<{
          subject_id: string;
          name: string;
          granted_scopes: string[];
          vitals: any;
          medications: any[];
          checkins: any[];
        }>
      >('GET', `/api/v1/subjects/${subjectId}/summary`),
    list: (familyId: UUID) =>
      this.request<CareSubjectResponse[]>('GET', `/api/v1/families/${familyId}/subjects`),
    listAppointments: (subjectId: UUID) =>
      this.request<ApiResponse<any[]>>('GET', `/api/v1/subjects/${subjectId}/appointments`),
    getFhirAppointments: (subjectId: UUID) =>
      this.request<any>('GET', '/api/v1/fhir/Appointment', { params: { patient: subjectId } }),
    getFhirObservations: (subjectId: UUID) =>
      this.request<any>('GET', '/api/v1/fhir/Observation', { params: { patient: subjectId } }),
    getFhirConditions: (subjectId: UUID) =>
      this.request<any>('GET', '/api/v1/fhir/Condition', { params: { patient: subjectId } }),
    getFhirAllergies: (subjectId: UUID) =>
      this.request<any>('GET', '/api/v1/fhir/AllergyIntolerance', {
        params: { patient: subjectId }
      }),
    getFhirDiagnosticReports: (subjectId: UUID) =>
      this.request<any>('GET', '/api/v1/fhir/DiagnosticReport', { params: { patient: subjectId } }),
    calculateTrends: (subjectId: UUID) =>
      this.request<ApiResponse<any>>('POST', `/api/v1/subjects/${subjectId}/insights/trends`),
    runInsightEngine: (subjectId: UUID) =>
      this.request<ApiResponse<any>>('POST', `/api/v1/subjects/${subjectId}/insights/run-engine`),
    dismissInsight: (subjectId: UUID, insightId: UUID) =>
      this.request<ApiResponse<any>>(
        'POST',
        `/api/v1/subjects/${subjectId}/insights/${insightId}/dismiss`
      ),
    checkWearableStale: (subjectId: UUID, forceStale: boolean = false) =>
      this.request<ApiResponse<any>>(
        'POST',
        `/api/v1/subjects/${subjectId}/wearables/stale-check`,
        { params: { force_stale: String(forceStale) } }
      ),
    connectWearable: (subjectId: UUID, payload: { provider: string; scopes?: string[] }) =>
      this.request<ApiResponse<any>>('POST', `/api/v1/subjects/${subjectId}/wearables/connect`, {
        body: payload
      }),
    listWearableConnections: (subjectId: UUID) =>
      this.request<ApiResponse<any[]>>(
        'GET',
        `/api/v1/subjects/${subjectId}/wearables/connections`
      ),
    getWearableActivity: (subjectId: UUID) =>
      this.request<ApiResponse<any[]>>('GET', `/api/v1/subjects/${subjectId}/wearables/activity`),
    getWearableLatest: (subjectId: UUID) =>
      this.request<ApiResponse<any> & { is_stale?: boolean; stale_hours?: number }>(
        'GET',
        `/api/v1/subjects/${subjectId}/wearables/latest`
      ),
    disconnectWearable: (subjectId: UUID, provider: string) =>
      this.request<ApiResponse<any>>('POST', `/api/v1/subjects/${subjectId}/wearables/disconnect`, {
        params: { provider }
      }),
    create: (familyId: UUID, data: any, idempotencyKey?: string) =>
      this.request<CareSubjectResponse>('POST', `/api/v1/circles/${familyId}/subjects`, {
        body: data,
        idempotencyKey
      })
  };

  public readonly medications = {
    confirm: (req: MedicationConfirmRequest, idempotencyKey?: string) =>
      this.request<MedicationAdherenceResponse>('POST', '/api/v1/parent/medication/confirm', {
        body: req,
        idempotencyKey
      }),
    listBySubject: (subjectId: UUID) =>
      this.request<ApiResponse<any[]>>(
        'GET',
        `/api/v1/subjects/${subjectId}/medications/adherence`
      ),
    recordAdherence: (
      subjectId: UUID,
      payload: {
        medication_name: string;
        dose?: string;
        scheduled_time?: string;
        status: 'taken' | 'missed' | 'pending';
        confirmed_by?: string;
      },
      idempotencyKey?: string
    ) =>
      this.request<ApiResponse<any>>(
        'POST',
        `/api/v1/subjects/${subjectId}/medications/adherence`,
        {
          body: { ...payload, ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}) },
          idempotencyKey
        }
      ),
    getFhirMedicationRequests: (subjectId: UUID) =>
      this.request<any>('GET', '/api/v1/fhir/MedicationRequest', {
        params: { patient: subjectId }
      }),
    sendReminder: (
      subjectId: UUID,
      payload: {
        medication_name: string;
        channel?: 'sms' | 'whatsapp' | 'in_app';
        actor_id?: string;
      }
    ) =>
      this.request<ApiResponse<any>>('POST', `/api/v1/subjects/${subjectId}/medications/remind`, {
        body: payload
      }),
    updateDefinition: (
      subjectId: UUID,
      payload: {
        medication_name: string;
        dose?: string;
        scheduled_time?: string;
        action?: 'create' | 'update' | 'delete';
      }
    ) =>
      this.request<ApiResponse<any>>(
        'POST',
        `/api/v1/subjects/${subjectId}/medications/definition`,
        {
          body: payload
        }
      )
  };

  public readonly checkins = {
    submit: (req: WellbeingCheckinCreate, idempotencyKey?: string) =>
      this.request<WellbeingCheckinResponse>(
        'POST',
        `/api/v1/subjects/${req.subject_id}/check-ins`,
        {
          body: {
            feeling: req.feeling,
            notes: req.notes
          },
          idempotencyKey
        }
      )
  };

  public readonly careTasks = {
    list: (familyId?: UUID, assignedTo?: string) => {
      const params: Record<string, string> = {};
      if (familyId) params.family_id = familyId;
      if (assignedTo) params.assigned_to = assignedTo;
      return this.request<ApiResponse<any[]>>('GET', '/api/v1/care/tasks', {
        params: Object.keys(params).length > 0 ? params : undefined
      });
    },
    getDetail: (taskId: UUID, caregiverName?: string) =>
      this.request<ApiResponse<any>>('GET', `/api/v1/care/tasks/${taskId}`, {
        params: caregiverName ? { caregiver_name: caregiverName } : undefined
      }),
    create: (req: CareTaskCreate, idempotencyKey?: string) =>
      this.request<CareTaskResponse>('POST', '/api/v1/care/tasks', {
        body: req,
        idempotencyKey
      }),
    complete: (taskId: UUID, actorId: UUID, completedBy?: string, idempotencyKey?: string) =>
      this.request<CareTaskResponse>('PATCH', `/api/v1/care/tasks/${taskId}/complete`, {
        body: { actor_id: actorId, completed_by: completedBy },
        idempotencyKey
      }),
    evaluateOverdue: (req?: { family_id?: string; task_id?: string; advance_hours?: number }) =>
      this.request<ApiResponse<any>>('POST', '/api/v1/care/tasks/evaluate-overdue', {
        body: req || {}
      })
  };

  public readonly consents = {
    grant: (req: ConsentGrantRequest, idempotencyKey?: string) =>
      this.request<ConsentResponse>('POST', '/api/v1/consents', {
        body: req,
        idempotencyKey
      }),
    revoke: (consentId: UUID, idempotencyKey?: string) =>
      this.request<ConsentResponse>('POST', `/api/v1/consents/${consentId}/revoke`, {
        idempotencyKey
      }),
    list: (subjectId?: string) =>
      this.request<ApiResponse<any[]>>('GET', '/api/v1/consents', {
        params: subjectId ? { subject_id: subjectId } : undefined
      })
  };

  public readonly timeline = {
    list: (params: {
      subject_id?: string;
      family_id?: string;
      category?: string;
      cursor?: string;
      limit?: number;
    }) => {
      const cleanParams: Record<string, string> = {};
      if (params.subject_id) cleanParams.subject_id = params.subject_id;
      if (params.family_id) cleanParams.family_id = params.family_id;
      if (params.category) cleanParams.category = params.category;
      if (params.cursor) cleanParams.cursor = params.cursor;
      if (params.limit) cleanParams.limit = String(params.limit);
      return this.request<
        ApiResponse<{ items: any[]; next_cursor: string | null; has_more: boolean }>
      >('GET', '/api/v1/timeline', { params: cleanParams });
    }
  };

  public readonly search = {
    query: (q: string, familyId?: UUID) =>
      this.request<
        ApiResponse<{ query: string; authorized_subject_count?: number; results: any[] }>
      >('GET', '/api/v1/search', { params: familyId ? { q, family_id: familyId } : { q } })
  };

  public readonly notifications = {
    list: (familyId?: UUID) =>
      this.request<ApiResponse<any[]>>('GET', '/api/v1/notifications', {
        params: familyId ? { family_id: familyId } : undefined
      }),
    markRead: (notificationId: UUID) =>
      this.request<ApiResponse<any>>('POST', `/api/v1/notifications/${notificationId}/read`),
    dismiss: (notificationId: UUID) =>
      this.request<ApiResponse<any>>('POST', `/api/v1/notifications/${notificationId}/dismiss`)
  };

  public readonly conversations = {
    listMessages: (familyId: UUID, channel: string = 'family_circle') =>
      this.request<ApiResponse<{ conversation: any; messages: any[] }>>(
        'GET',
        `/api/v1/conversations/${familyId}/messages`,
        { params: { channel } }
      ),
    sendMessage: (
      familyId: UUID,
      payload: {
        body: string;
        sender_name: string;
        sender_role?: string;
        recipient_role?: string;
        subject_id?: string;
        channel?: string;
      }
    ) =>
      this.request<ApiResponse<{ conversation: any; message: any }>>(
        'POST',
        `/api/v1/conversations/${familyId}/messages`,
        { body: payload }
      )
  };

  // Milestone M2: Users Profile Endpoints
  public readonly users = {
    get: (id: UUID) => this.request<ApiResponse<UserProfile>>('GET', `/api/v1/users/${id}`),
    updateLanguage: (id: UUID, preferredLanguage: string) =>
      this.request<ApiResponse<{ user_id: string; preferred_language: string }>>(
        'PATCH',
        `/api/v1/users/${id}/language`,
        { body: { preferred_language: preferredLanguage } }
      ),

    update: (id: UUID, data: UserUpdateInput) =>
      this.request<ApiResponse<UserProfile>>('PATCH', `/api/v1/users/${id}`, {
        body: data
      }),

    create: (data: UserCreateInput, idempotencyKey?: string) =>
      this.request<ApiResponse<UserProfile>>('POST', '/api/v1/users', {
        body: data,
        idempotencyKey
      }),

    list: (query?: ListUsersQuery) => {
      const params: Record<string, string> = {};
      if (query) {
        if (query.role) params.role = query.role;
        if (query.limit !== undefined) params.limit = String(query.limit);
        if (query.offset !== undefined) params.offset = String(query.offset);
      }
      return this.request<ApiResponse<UserProfile[]>>('GET', '/api/v1/users', {
        params
      });
    },

    delete: (id: UUID) => this.request<void>('DELETE', `/api/v1/users/${id}`)
  };

  // Milestone M2: Emergency Contacts Endpoints
  public readonly contacts = {
    listByUser: (userId: UUID) =>
      this.request<ApiResponse<EmergencyContact[]>>('GET', `/api/v1/users/${userId}/contacts`),

    create: (userId: UUID, data: EmergencyContactCreate, idempotencyKey?: string) =>
      this.request<ApiResponse<EmergencyContact>>('POST', `/api/v1/users/${userId}/contacts`, {
        body: data,
        idempotencyKey
      }),

    get: (id: UUID) => this.request<ApiResponse<EmergencyContact>>('GET', `/api/v1/contacts/${id}`),

    update: (id: UUID, data: EmergencyContactUpdate) =>
      this.request<ApiResponse<EmergencyContact>>('PATCH', `/api/v1/contacts/${id}`, {
        body: data
      }),

    delete: (id: UUID) => this.request<void>('DELETE', `/api/v1/contacts/${id}`)
  };

  // Milestone M2: Alerts & Incidents Endpoints
  public readonly alerts = {
    list: (query?: ListAlertsQuery) => {
      const params: Record<string, string> = {};
      if (query) {
        if (query.userId) params.userId = query.userId;
        if (query.status) params.status = query.status;
        if (query.severity) params.severity = query.severity;
        if (query.limit !== undefined) params.limit = String(query.limit);
        if (query.offset !== undefined) params.offset = String(query.offset);
      }
      return this.request<ApiResponse<AlertIncident[]>>('GET', '/api/v1/alerts', {
        params
      });
    },

    listForUser: (userId: UUID, query?: Omit<ListAlertsQuery, 'userId'>) => {
      const params: Record<string, string> = {};
      if (query) {
        if (query.status) params.status = query.status;
        if (query.severity) params.severity = query.severity;
        if (query.limit !== undefined) params.limit = String(query.limit);
        if (query.offset !== undefined) params.offset = String(query.offset);
      }
      return this.request<ApiResponse<AlertIncident[]>>('GET', `/api/v1/users/${userId}/alerts`, {
        params
      });
    },

    create: (data: AlertCreateInput, idempotencyKey?: string) =>
      this.request<ApiResponse<AlertIncident>>('POST', '/api/v1/alerts', {
        body: data,
        idempotencyKey
      }),

    get: (id: UUID) => this.request<ApiResponse<AlertIncident>>('GET', `/api/v1/alerts/${id}`),

    acknowledge: (id: UUID, data: AcknowledgeAlertInput) =>
      this.request<ApiResponse<AlertIncident>>('PATCH', `/api/v1/alerts/${id}/acknowledge`, {
        body: data
      }),

    resolve: (id: UUID, data: ResolveAlertInput) =>
      this.request<ApiResponse<AlertIncident>>('PATCH', `/api/v1/alerts/${id}/resolve`, {
        body: data
      }),

    delete: (id: UUID) => this.request<void>('DELETE', `/api/v1/alerts/${id}`)
  };

  // Authentication & Protected Home Endpoints (AUTH-001 / bezs-iam)
  public readonly auth = {
    signUp: (payload: {
      name: string;
      email: string;
      password: string;
      role: 'coordinator' | 'parent';
      city?: string;
      country?: string;
      phone?: string;
    }) => this.request<ApiResponse<any>>('POST', '/api/v1/auth/sign-up', { body: payload }),

    signIn: (email: string, password: string) =>
      this.request<
        ApiResponse<{
          access_token: string;
          token_type: string;
          provider: string;
          user: {
            id: string;
            name: string;
            email: string;
            role: 'coordinator' | 'parent';
            city?: string;
            country?: string;
            phone?: string;
          };
          memberships: Array<{ organization_id: string; role: string; status: string }>;
        }>
      >('POST', '/api/v1/auth/sign-in', { body: { email, password } }),

    getProtectedHome: () =>
      this.request<
        ApiResponse<{
          authenticated: boolean;
          provider: string;
          profile: any;
          memberships: Array<{ organization_id: string; role: string; status: string }>;
          landingRoute: string;
        }>
      >('GET', '/api/v1/auth/home'),

    revoke: () => this.request<ApiResponse<{ revoked: boolean }>>('POST', '/api/v1/auth/revoke'),

    revokeAll: () =>
      this.request<ApiResponse<{ revokedAll: boolean; userId: string }>>(
        'POST',
        '/api/v1/auth/revoke-all'
      )
  };

  // Caregiver Assignment & Limited Permissions (FAM-007)
  public readonly caregivers = {
    assign: (payload: {
      subject_id: string;
      family_id?: string;
      caregiver_id: string;
      caregiver_name: string;
      permissions: Array<'tasks' | 'medications' | 'vitals' | 'documents'>;
      granted_by?: string;
    }) => this.request<ApiResponse<any>>('POST', '/api/v1/caregivers/assign', { body: payload }),

    getAuthorizedData: (caregiverId: string, subjectId?: string) =>
      this.request<ApiResponse<any>>('GET', `/api/v1/caregivers/${caregiverId}/authorized-data`, {
        params: subjectId ? { subject_id: subjectId } : undefined
      })
  };

  // HL7 FHIR R4 Clinical Interoperability Endpoints (bezs-emr-core / fhir)
  public readonly fhir = {
    getMetadata: () => this.request<any>('GET', '/api/v1/fhir/metadata'),
    getPatient: (subjectId: string) =>
      this.request<any>('GET', `/api/v1/fhir/Patient/${subjectId}`, {
        customHeaders: { Accept: 'application/fhir+json' }
      }),
    getObservations: (subjectId: string, limit = 20) =>
      this.request<any>('GET', '/api/v1/fhir/Observation', {
        params: { patient: subjectId, limit: String(limit) },
        customHeaders: { Accept: 'application/fhir+json' }
      }),
    createObservation: (payload: {
      subject_id: string;
      systolic?: number;
      diastolic?: number;
      heart_rate?: number;
      steps?: number;
      sleep_hours?: number;
      provider?: string;
    }) => this.request<any>('POST', '/api/v1/fhir/Observation', { body: payload }),
    getMedicationRequests: (subjectId: string) =>
      this.request<any>('GET', '/api/v1/fhir/MedicationRequest', {
        params: { patient: subjectId },
        customHeaders: { Accept: 'application/fhir+json' }
      })
  };

  // FileNest-style Clinical Document Upload Validation
  public readonly documents = {
    validateUpload: (payload: {
      subject_id: string;
      filename: string;
      mime_type: string;
      size_bytes: number;
      category?: string;
      actor_id?: string;
    }) =>
      this.request<
        ApiResponse<{ validated: boolean; document_token: string; sanitized_filename: string }>
      >('POST', '/api/v1/documents/validate-upload', { body: payload }),

    createReference: (payload: {
      subject_id: string;
      family_id?: string | null;
      title: string;
      category?: string;
      filename: string;
      mime_type?: string;
      size_bytes?: number;
      summary?: string;
      uploaded_by?: string;
      shared_with_coordinator?: boolean;
    }) => this.request<ApiResponse<any>>('POST', '/api/v1/documents/references', { body: payload }),

    listReferences: (params?: { subject_id?: string; family_id?: string }) =>
      this.request<ApiResponse<any[]>>('GET', '/api/v1/documents/references', {
        params: params as Record<string, string> | undefined
      }),

    processReference: (docId: string, targetStatus: 'ready' | 'error' = 'ready') =>
      this.request<ApiResponse<any>>('POST', `/api/v1/documents/references/${docId}/process`, {
        body: { target_status: targetStatus }
      }),

    getReference: (docId: string) =>
      this.request<ApiResponse<any>>('GET', `/api/v1/documents/references/${docId}`),

    openReference: (docId: string) =>
      this.request<ApiResponse<any>>('GET', `/api/v1/documents/references/${docId}/open`),

    extractCandidates: (docId: string) =>
      this.request<ApiResponse<any>>('POST', `/api/v1/documents/references/${docId}/extract`),

    approveCandidates: (docId: string, payload: { approved_markers: string[]; actor_id: string }) =>
      this.request<ApiResponse<any>>(
        'POST',
        `/api/v1/documents/references/${docId}/approve-candidates`,
        { body: payload }
      ),

    shareSummary: (payload: {
      subject_id: string;
      recipient_name: string;
      recipient_role?: 'doctor' | 'clinician' | 'physician';
      channel: 'filenest_link' | 'email' | 'whatsapp';
      confirmed_by_user: boolean;
      summary_text: string;
      selected_sections?: string[];
      actor_id?: string;
    }) =>
      this.request<ApiResponse<any>>('POST', '/api/v1/documents/share-summary', { body: payload })
  };

  // Clinical Multi-Agent AI Endpoints (bezs-agent + Sarvam AI)
  public readonly ai = {
    ask: (payload: {
      query: string;
      patientName: string;
      currentBP: string;
      agentRole?: 'general' | 'intake' | 'consult' | 'previsit' | 'report';
      provider?: 'auto' | 'gemini' | 'sarvam';
      language?: string;
      subjectId?: string;
      conversationId?: string;
      careContext?: string;
    }) =>
      this.request<ApiResponse<any>>('POST', '/api/v1/ai/ask', {
        body: payload,
        timeoutMs: 45000
      }),

    stt: (payload: {
      subject_id: string;
      audio_base64: string;
      mime_type?: string;
      language_code?: string;
    }) =>
      this.request<ApiResponse<{ transcript: string; language_code?: string }>>(
        'POST',
        '/api/v1/ai/stt',
        { body: payload, timeoutMs: 45000 }
      ),

    generateAppointmentPrep: (payload: {
      subject_id?: string;
      patient_name: string;
      current_bp: string;
      city?: string;
    }) =>
      this.request<ApiResponse<any>>('POST', '/api/v1/ai/appointment-prep', {
        body: payload,
        timeoutMs: 45000
      }),

    executeAction: (payload: {
      action_type: string;
      title: string;
      subject_id?: string;
      family_id?: string | null;
      approved: boolean;
      actor_id?: string;
    }) => this.request<ApiResponse<any>>('POST', '/api/v1/ai/execute-action', { body: payload }),

    extractDocument: (payload: {
      file: Blob | { uri?: string; name: string; type: string; file?: Blob };
      subject_id: string;
      patient_name?: string;
      current_bp?: string;
      conversation_id?: string;
      query_text?: string;
    }) => {
      const formData = new FormData();
      const candidate = payload.file as { uri?: string; name?: string; type?: string; file?: Blob };
      if (typeof Blob !== 'undefined' && payload.file instanceof Blob) {
        formData.append('file', payload.file, candidate.name || 'document.pdf');
      } else if (candidate.file && typeof Blob !== 'undefined' && candidate.file instanceof Blob) {
        formData.append('file', candidate.file, candidate.name || 'document.pdf');
      } else {
        formData.append('file', payload.file as any);
      }
      formData.append('subject_id', payload.subject_id);
      if (payload.patient_name) formData.append('patient_name', payload.patient_name);
      if (payload.current_bp) formData.append('current_bp', payload.current_bp);
      if (payload.conversation_id) formData.append('conversation_id', payload.conversation_id);
      if (payload.query_text) formData.append('query_text', payload.query_text);
      return this.uploadFormData<ApiResponse<any>>('/api/v1/ai/extract-document', formData, 60000);
    },

    confirmFhirWrite: (payload: {
      draft_id: string;
      resource_type: 'Observation' | 'MedicationStatement';
      subject_id: string;
      approved: true;
    }) =>
      this.request<ApiResponse<any>>('POST', '/api/v1/ai/confirm-fhir-write', {
        body: payload,
        timeoutMs: 30000
      }),

    hitlStart: (payload: {
      action_type: 'fhir_commit' | 'doctor_summary_share';
      subject_id: string;
      draft_id?: string;
      summary: string;
      query?: string;
    }) =>
      this.request<ApiResponse<any>>('POST', '/api/v1/ai/hitl/start', {
        body: payload,
        timeoutMs: 30000
      }),

    hitlGet: (threadId: string, subjectId: string) =>
      this.request<ApiResponse<any>>('GET', `/api/v1/ai/hitl/${threadId}`, {
        params: { subject_id: subjectId },
        timeoutMs: 15000
      }),

    hitlResume: (
      threadId: string,
      payload: {
        subject_id: string;
        approved: boolean;
        query?: string;
      }
    ) =>
      this.request<ApiResponse<any>>('POST', `/api/v1/ai/hitl/${threadId}/resume`, {
        body: payload,
        timeoutMs: 30000
      })
  };

  // IoT Devices & Smart Pillbox Medication Intake
  public readonly iot = {
    registerDevice: (payload: {
      subject_id: string;
      device_name: string;
      device_type: 'smart_pillbox' | 'ble_bp_cuff' | 'cgm_sensor' | 'smartwatch' | 'fall_pendant';
      mac_or_serial?: string;
      protocol?: 'ble' | 'wifi_mqtt' | 'health_connect' | 'webhook';
    }) => this.request<ApiResponse<any>>('POST', '/api/v1/iot/devices/register', { body: payload }),

    logMedicationIntake: (payload: {
      device_id: string;
      subject_id: string;
      medication_name: string;
      dose?: string;
      compartment?: string;
      battery_pct?: number;
    }) => this.request<ApiResponse<any>>('POST', '/api/v1/iot/medication-intake', { body: payload })
  };
}

export const apiClient = new DrGodlyApiClient({ baseUrl: CONFIG.apiUrl });
