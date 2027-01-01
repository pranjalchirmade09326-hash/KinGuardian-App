import { CONFIG } from '../../constants/config';

const GQL_SEARCH_FIELD_MAP: Record<string, { field: string; selection: string }> = {
  Observation: {
    field: 'searchFhirObservations',
    selection: `
      id
      status
      code { text coding { system code display } }
      effectiveDateTime
      valueQuantity { value unit system code }
      valueString
      component { code { text } valueQuantity { value unit } }
    `
  },
  Condition: {
    field: 'searchFhirConditions',
    selection: `
      id
      clinicalStatus { coding { code display } }
      verificationStatus { coding { code display } }
      code { text coding { system code display } }
      onsetDateTime
      recordedDate
    `
  },
  AllergyIntolerance: {
    field: 'searchFhirAllergyIntolerances',
    selection: `
      id
      clinicalStatus { coding { code display } }
      criticality
      code { text coding { system code display } }
      reaction { manifestation { text } severity }
    `
  },
  MedicationRequest: {
    field: 'searchFhirMedicationRequests',
    selection: `
      id
      status
      intent
      medicationCodeableConcept { text coding { system code display } }
      authoredOn
      dosageInstruction { text }
    `
  },
  DiagnosticReport: {
    field: 'searchFhirDiagnosticReports',
    selection: `
      id
      status
      code { text coding { system code display } }
      effectiveDateTime
      issued
      conclusion
      performer { display }
    `
  },
  Appointment: {
    field: 'searchFhirAppointments',
    selection: `
      id
      status
      description
      start
      end
      participant { actor { display reference } status }
    `
  }
};

export interface FhirBundle<T = any> {
  resourceType: 'Bundle';
  type: 'searchset';
  total?: number;
  provider?: { name: string; facility: string; phone: string };
  entry: Array<{ resource: T }>;
}

export class FhirGatewayClient {
  private gqlUrl: string;
  private restUrl: string;
  private getTokenFn?: () => Promise<string | null>;
  private timeoutMs: number;

  constructor(options?: {
    gqlUrl?: string;
    restUrl?: string;
    getToken?: () => Promise<string | null>;
    timeoutMs?: number;
  }) {
    this.gqlUrl = (options?.gqlUrl || CONFIG.fhirGqlUrl).replace(/\/+$/, '');
    this.restUrl = (options?.restUrl || CONFIG.fhirServerUrl).replace(/\/+$/, '');
    this.getTokenFn = options?.getToken;
    this.timeoutMs = options?.timeoutMs ?? 12000;
  }

  public setTokenProvider(fn: () => Promise<string | null>) {
    this.getTokenFn = fn;
  }

  private async getHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
    const token = this.getTokenFn ? await this.getTokenFn() : null;
    return {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extra
    };
  }

  public async gql<T = any>(query: string, variables?: Record<string, unknown>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.gqlUrl}/gql/fhir`, {
        method: 'POST',
        headers: await this.getHeaders(),
        body: JSON.stringify({ query, variables }),
        signal: controller.signal
      });
      const json = (await res.json().catch(() => ({}))) as {
        data?: T;
        errors?: Array<{ message: string }>;
      };

      if (!res.ok || (json.errors && json.errors.length > 0)) {
        const msg = json.errors?.[0]?.message || `FHIR GraphQL error (${res.status})`;
        const err = new Error(msg) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      return json.data as T;
    } finally {
      clearTimeout(timer);
    }
  }

  public async rest<T = any>(
    method: string,
    path: string,
    options?: { params?: Record<string, string>; body?: unknown; headers?: Record<string, string> }
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let url = `${this.restUrl}/api/fhir/v1${path.startsWith('/') ? path : `/${path}`}`;
    if (options?.params) {
      const qs = new URLSearchParams(options.params).toString();
      if (qs) url += `?${qs}`;
    }

    try {
      const res = await fetch(url, {
        method,
        headers: await this.getHeaders({
          Accept: 'application/fhir+json',
          ...options?.headers
        }),
        body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(`FHIR REST error (${res.status})`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      return json as T;
    } finally {
      clearTimeout(timer);
    }
  }

  public async getMetadata(): Promise<any> {
    return this.rest('GET', '/metadata');
  }

  public async getPatient(patientId: string): Promise<any> {
    try {
      const data = await this.gql<{ getFhirPatient?: any }>(
        `query GetPatient($id: ID!) {
          getFhirPatient(id: $id) {
            id
            active
            gender
            birthDate
            name { text given family }
            telecom { system value use }
          }
        }`,
        { id: patientId }
      );
      if (data?.getFhirPatient) return data.getFhirPatient;
    } catch {
      // Fallback to fhir-server REST
    }
    return this.rest('GET', `/Patient/${encodeURIComponent(patientId)}`);
  }

  public async searchResource(
    resourceType: string,
    params: { patient?: string; count?: number } = {}
  ): Promise<FhirBundle> {
    const gqlSpec = GQL_SEARCH_FIELD_MAP[resourceType];
    if (gqlSpec) {
      try {
        const data = await this.gql<Record<string, { total?: number; matches?: any[] }>>(
          `query SearchFhir($patient: String, $count: Int) {
            ${gqlSpec.field}(patient: $patient, count: $count) {
              total
              matches {
                ${gqlSpec.selection}
              }
            }
          }`,
          {
            patient: params.patient,
            count: params.count ?? 20
          }
        );
        const result = data?.[gqlSpec.field];
        if (result) {
          return {
            resourceType: 'Bundle',
            type: 'searchset',
            total: result.total ?? result.matches?.length ?? 0,
            entry: (result.matches || []).map((resource) => ({ resource }))
          };
        }
      } catch {
        // Fallback to fhir-server REST
      }
    }

    const queryParams: Record<string, string> = {};
    if (params.patient) queryParams.patient = params.patient;
    if (params.count !== undefined) queryParams._count = String(params.count);

    return this.rest<FhirBundle>('GET', `/${resourceType}`, { params: queryParams });
  }

  public async createResource<T = any>(resourceType: string, body: Record<string, unknown>): Promise<T> {
    return this.rest<T>('POST', `/${resourceType}`, {
      body: { resourceType, ...body }
    });
  }

  public async patchResource<T = any>(
    resourceType: string,
    id: string,
    body: Record<string, unknown>
  ): Promise<T> {
    return this.rest<T>('PATCH', `/${resourceType}/${encodeURIComponent(id)}`, { body });
  }

  public async createObservation(payload: {
    subject_id: string;
    systolic?: number;
    diastolic?: number;
    heart_rate?: number;
    steps?: number;
    sleep_hours?: number;
    provider?: string;
  }): Promise<any> {
    const components: Array<{
      code: { text: string };
      valueQuantity: { value: number; unit: string };
    }> = [];

    if (payload.systolic !== undefined) {
      components.push({
        code: { text: 'Systolic Blood Pressure' },
        valueQuantity: { value: payload.systolic, unit: 'mmHg' }
      });
    }
    if (payload.diastolic !== undefined) {
      components.push({
        code: { text: 'Diastolic Blood Pressure' },
        valueQuantity: { value: payload.diastolic, unit: 'mmHg' }
      });
    }
    if (payload.heart_rate !== undefined) {
      components.push({
        code: { text: 'Heart Rate' },
        valueQuantity: { value: payload.heart_rate, unit: 'bpm' }
      });
    }

    const fhirObs = {
      resourceType: 'Observation',
      status: 'final',
      code: { text: payload.provider ? `Vitals (${payload.provider})` : 'Vital Signs' },
      subject: { reference: `Patient/${payload.subject_id}` },
      effectiveDateTime: new Date().toISOString(),
      ...(components.length > 0 ? { component: components } : {})
    };

    try {
      const data = await this.gql<{ createFhirObservation?: any }>(
        `mutation CreateObservation($input: ObservationInput!) {
          createFhirObservation(input: $input) {
            id
            status
            effectiveDateTime
          }
        }`,
        { input: fhirObs }
      );
      if (data?.createFhirObservation) return data.createFhirObservation;
    } catch {
      // Fallback to fhir-server REST
    }

    return this.rest('POST', '/Observation', { body: fhirObs });
  }
}

export const fhirGatewayClient = new FhirGatewayClient();
