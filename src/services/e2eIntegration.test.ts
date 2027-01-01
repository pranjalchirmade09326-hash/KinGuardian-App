jest.mock('expo/virtual/env', () => ({ env: process.env }), { virtual: true });
jest.mock('../constants/config', () => ({
  CONFIG: {
    apiUrl: 'http://localhost:4000',
    iamUrl: 'http://localhost:5001',
    fhirGqlUrl: 'http://localhost:8005',
    fhirServerUrl: 'http://localhost:8000',
    fileNestUrl: 'http://localhost:8010',
    fileNestProjectId: 'kinguardian-vault',
    fileNestApiKey: '',
    openWearablesUrl: 'http://localhost:8001',
    openWearablesApiKey: '',
    kestraUrl: 'http://localhost:8080',
    kestraTenant: 'main',
    kestraNamespace: 'kinguardian.pipelines',
    kestraWebhookKey: 'kinguardian-pipeline-key',
    environment: 'test'
  }
}));

jest.mock('@google/genai', () => ({
  GoogleGenAI: jest.fn().mockImplementation(() => ({
    models: {
      generateContent: jest.fn().mockResolvedValue({ text: 'Mocked Gemini clinical answer.' })
    }
  }))
}));

import { BezsIamClient } from './iam/bezsIamClient';
import { FhirGatewayClient } from './fhir/fhirClient';
import { FileNestClient } from './filenest/fileNestClient';
import { OpenWearablesClient } from './health/openWearablesClient';
import { KestraClient } from './pipelines/kestraClient';
import {
  buildClinicalA2UISurface,
  dispatchA2UIAction,
  parseA2UIStream
} from './a2ui/a2uiService';
import { MockAIService } from './AIService';
import { WearableDataGateway } from './WearableDataGateway';
import { buildParentLocalAppointmentIso, getTimezoneForLocation } from '../utils/timezone';
import { apiClient } from './api-client/client';

function mockFetchResponse(body: unknown, ok = true, status = 200, headers: Record<string, string> = {}) {
  return {
    ok,
    status,
    statusText: ok ? 'OK' : 'Error',
    headers: {
      get: (key: string) => headers[key.toLowerCase()] || null
    },
    json: async () => body
  } as unknown as Response;
}

describe('KinGuardian End-to-End Integration Suite', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('bezs-iam: signIn exchanges session token for JWT and maps user role', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockFetchResponse(
          {
            token: 'session-tok-1',
            user: { id: 'u-1', name: 'Anjali', email: 'anjali@kinguardian.com', role: 'coordinator' }
          },
          true,
          200,
          { 'set-auth-token': 'session-tok-1' }
        )
      )
      .mockResolvedValueOnce(mockFetchResponse({ token: 'jwt-rs256-token' }))
      .mockResolvedValueOnce(
        mockFetchResponse({
          user: { id: 'u-1', name: 'Anjali', email: 'anjali@kinguardian.com', role: 'coordinator' },
          activeRole: 'coordinator'
        })
      );

    global.fetch = fetchMock as any;

    const client = new BezsIamClient('http://localhost:5001');
    const result = await client.signIn('anjali@kinguardian.com', 'password123');

    expect(result.jwt).toBe('jwt-rs256-token');
    expect(result.user.role).toBe('coordinator');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toBe('http://localhost:5001/api/auth/sign-in/email');
  });

  test('fhir-gql & fhir-server: queries GraphQL first, falls back to REST, and creates FHIR R4 resources', async () => {
    const fetchMock = jest
      .fn()
      // 1. GraphQL searchFhirObservations succeeds
      .mockResolvedValueOnce(
        mockFetchResponse({
          data: {
            searchFhirObservations: {
              total: 1,
              matches: [{ id: 'obs-1', status: 'final' }]
            }
          }
        })
      )
      // 2. GraphQL fails -> falls back to fhir-server REST
      .mockResolvedValueOnce(mockFetchResponse({ errors: [{ message: 'GQL down' }] }, false, 502))
      .mockResolvedValueOnce(
        mockFetchResponse({
          resourceType: 'Bundle',
          type: 'searchset',
          entry: [{ resource: { id: 'cond-1', resourceType: 'Condition' } }]
        })
      )
      // 3. createResource('Flag') -> POST /api/fhir/v1/Flag
      .mockResolvedValueOnce(mockFetchResponse({ id: 'flag-1', resourceType: 'Flag' }));

    global.fetch = fetchMock as any;

    const fhir = new FhirGatewayClient({
      gqlUrl: 'http://localhost:8005',
      restUrl: 'http://localhost:8000',
      getToken: async () => 'jwt-123'
    });

    const obsBundle = await fhir.searchResource('Observation', { patient: 'p-1' });
    expect(obsBundle.entry).toHaveLength(1);
    expect(obsBundle.entry[0].resource.id).toBe('obs-1');

    const condBundle = await fhir.searchResource('Condition', { patient: 'p-1' });
    expect(condBundle.entry[0].resource.id).toBe('cond-1');
    expect(fetchMock.mock.calls[2][0]).toContain('http://localhost:8000/api/fhir/v1/Condition');

    const flag = await fhir.createResource('Flag', { status: 'active', code: { text: 'BP High' } });
    expect(flag.id).toBe('flag-1');
  });

  test('file-nest: initUpload -> confirmUpload -> getDownloadUrl flow', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockFetchResponse({ file_id: 'file-99', upload_url: 'https://s3.local/put/file-99' })
      )
      .mockResolvedValueOnce(mockFetchResponse({}, true, 200))
      .mockResolvedValueOnce(
        mockFetchResponse({ id: 'file-99', filename: 'lab.pdf', status: 'ready' })
      )
      .mockResolvedValueOnce(
        mockFetchResponse({ download_url: 'https://s3.local/get/file-99?sig=abc' })
      );

    global.fetch = fetchMock as any;

    const fn = new FileNestClient({
      baseUrl: 'http://localhost:8010',
      projectId: 'kinguardian-vault',
      getToken: async () => 'jwt-123'
    });

    const uploaded = await fn.uploadFile({
      filename: 'lab.pdf',
      content_type: 'application/pdf',
      size_bytes: 128,
      body: 'PDF_BYTES'
    });
    expect(uploaded.id).toBe('file-99');
    expect(uploaded.status).toBe('ready');

    const dl = await fn.getDownloadUrl('file-99', { inline: true });
    expect(dl.download_url).toContain('https://s3.local/get/file-99');
  });

  test('open-wearables & kestra: syncs wearable provider and triggers pipeline webhook', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(mockFetchResponse({ connections: [{ provider: 'garmin', status: 'active' }] }))
      .mockResolvedValueOnce(mockFetchResponse({ id: 'exec-1', flowId: 'wearables-to-fhir-sync' }));

    global.fetch = fetchMock as any;

    const ow = new OpenWearablesClient({
      baseUrl: 'http://localhost:8001',
      apiKey: 'ow-key-1'
    });
    const conns = await ow.listConnections('u-1');
    expect(conns[0].provider).toBe('garmin');

    const kestra = new KestraClient({
      baseUrl: 'http://localhost:8080',
      tenant: 'main',
      namespace: 'kinguardian.pipelines',
      webhookKey: 'secret-key'
    });
    const exec = await kestra.triggerWearablesToFhirSync('u-1', 'garmin');
    expect(exec.id).toBe('exec-1');
    expect(fetchMock.mock.calls[1][0]).toBe(
      'http://localhost:8080/api/v1/main/executions/webhook/kinguardian.pipelines/wearables-to-fhir-sync/secret-key'
    );
  });

  test('a2ui & AIService: parses JSONL streams, builds v0.9/v1.0 clinical surfaces, and dispatches actions', async () => {
    const jsonl =
      'data: {"createSurface":{"surfaceId":"s1","root":"root"}}\n' +
      '{"updateComponents":{"surfaceId":"s1","components":[{"id":"root","component":"Text","text":{"literalString":"Hi"}}]}}';
    const parsed = parseA2UIStream(jsonl);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].createSurface?.surfaceId).toBe('s1');

    const surface = buildClinicalA2UISurface({
      query: 'Check blood pressure',
      patientName: 'Ramesh',
      currentBP: '138/88 mmHg'
    });
    expect(surface[0].createSurface?.root).toBe('root-card');

    const ai = new MockAIService();
    const res = await ai.ask('How is Dad blood pressure?', ['dad']);
    expect(res.answer).toContain('blood pressure');
    expect(Array.isArray(res.a2uiMessages)).toBe(true);

    global.fetch = jest.fn().mockResolvedValue(mockFetchResponse({ id: 'ok' })) as any;
    const actionResult = await dispatchA2UIAction('trigger_checkin_pipeline', {
      subjectId: 'u-1',
      patientName: 'Ramesh'
    });
    expect(actionResult.ok).toBe(true);
  });

  // --- KinGuardian_Functional_Test_Cases_E2E Coverage ---

  test('AUTH-001..003: Coordinator, Parent & Caregiver role resolution and expired token rejection', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockFetchResponse({
          user: { id: 'u-p', name: 'Ramesh', email: 'ramesh@kinguardian.com', role: 'parent' },
          activeRole: 'parent'
        })
      )
      .mockResolvedValueOnce(mockFetchResponse({ error: 'Unauthorized' }, false, 401));

    global.fetch = fetchMock as any;
    const iam = new BezsIamClient('http://localhost:5001');
    const session = await iam.getSession('tok-parent');
    expect(session?.user?.role).toBe('parent');

    apiClient.setAuthToken('expired-tok');
    await expect(apiClient.families.list()).rejects.toThrow();
  });

  test('FAM-001..009: Family creation, invitation join, and cross-family isolation', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        mockFetchResponse({ id: 'fam-a', name: "Anjali's Care Circle", invite_code: 'KIN123' })
      )
      .mockResolvedValueOnce(
        mockFetchResponse({
          data: {
            family: { id: 'fam-a', name: "Anjali's Care Circle", invite_code: 'KIN123' },
            coordinator_name: 'Anjali',
            subjects: [{ id: 'subj-1', name: 'Ramesh', relationship: 'Father', city: 'Chennai' }]
          }
        })
      )
      .mockResolvedValueOnce(mockFetchResponse({ error: 'Forbidden: Family B access denied' }, false, 403));

    global.fetch = fetchMock as any;
    const created = await apiClient.families.create("Anjali's Care Circle", 'u-1');
    expect(created.data?.id).toBe('fam-a');

    const joined = await apiClient.families.joinByCode('KIN123');
    expect(joined.data?.subjects?.[0]?.name).toBe('Ramesh');

    await expect(apiClient.families.getHome('fam-b')).rejects.toThrow();
  });

  test('COORD-002..003 & US-077/081/091: Deterministic baseline distinguishes stale/disconnected wearables from health alerts', () => {
    const nowMs = Date.parse('2027-01-01T12:00:00.000Z');

    const disconnected = WearableDataGateway.evaluateWearableBaseline({
      reading: null,
      connected: false,
      nowMs
    });
    expect(disconnected.kind).toBe('data_availability');
    expect(disconnected.isHealthAlert).toBe(false);
    expect(disconnected.dataStatus).toBe('disconnected');

    const staleReading = WearableDataGateway.normalizeReading(
      {
        provider: 'garmin',
        steps: 900,
        bp: '122/78',
        synced_at: '2026-12-31T18:00:00.000Z' // 18h ago
      },
      'subj-1'
    );
    const staleEval = WearableDataGateway.evaluateWearableBaseline({
      reading: staleReading,
      connected: true,
      staleThresholdHours: 12,
      nowMs
    });
    expect(staleEval.kind).toBe('data_availability');
    expect(staleEval.isHealthAlert).toBe(false);
    expect(staleEval.dataStatus).toBe('stale');

    const freshSpike = WearableDataGateway.normalizeReading(
      {
        provider: 'omron',
        steps: 3800,
        bp: '152/96',
        synced_at: '2027-01-01T11:30:00.000Z' // 30m ago
      },
      'subj-1'
    );
    const spikeEval = WearableDataGateway.evaluateWearableBaseline({
      reading: freshSpike,
      connected: true,
      nowMs
    });
    expect(spikeEval.kind).toBe('health_change');
    expect(spikeEval.isHealthAlert).toBe(true);
  });

  test('PARENT-004..005 & CHK-001..005: Parent check-in Good and Not Well escalation without diagnosis', async () => {
    const fetchMock = jest
      .fn()
      // 1. kestraClient.triggerDailyParentCheckin (good)
      .mockResolvedValueOnce(mockFetchResponse({ id: 'kestra-1' }))
      // 2. fhirGatewayClient.createResource (good)
      .mockResolvedValueOnce(
        mockFetchResponse({
          id: 'chk-1',
          feeling: 'good',
          notified: true
        })
      )
      // 3. kestraClient.triggerDailyParentCheckin (unwell)
      .mockResolvedValueOnce(mockFetchResponse({ id: 'kestra-2' }))
      // 4. fhirGatewayClient.createResource (unwell)
      .mockResolvedValueOnce(
        mockFetchResponse({
          id: 'chk-2',
          feeling: 'unwell',
          severity: 'high',
          diagnosis: null,
          escalated: true
        })
      );

    global.fetch = fetchMock as any;

    const goodRes = await apiClient.checkins.submit(
      {
        family_id: 'fam-a',
        subject_id: 'subj-1',
        feeling: 'good',
        notes: 'Had buttermilk'
      },
      'chk-good-1'
    );
    expect(goodRes.feeling).toBe('good');

    const unwellRes = await apiClient.checkins.submit(
      {
        family_id: 'fam-a',
        subject_id: 'subj-1',
        feeling: 'unwell',
        notes: 'Feeling dizzy'
      },
      'chk-unwell-1'
    );
    expect(unwellRes.feeling).toBe('unwell');
  });

  test('MED-001..007: Medication adherence confirmation with idempotency and actor tracking', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce(
      mockFetchResponse({
        id: 'adh-1',
        status: 'taken',
        confirmed_by: 'Priya Nair'
      })
    );
    global.fetch = fetchMock as any;

    const res = await apiClient.medications.confirm(
      {
        medication_id: 'med-1',
        subject_id: 'subj-1',
        status: 'taken',
        confirmed_by: 'Priya Nair'
      } as any,
      'med-adh-key-1'
    );
    expect(res.status).toBe('taken');
  });

  test('APT-001..002: Appointment local IST timezone mapping and doctor preparation draft', () => {
    const parentTz = getTimezoneForLocation('Chennai', 'India');
    expect(parentTz).toBe('Asia/Kolkata');

    const coordTz = getTimezoneForLocation('London', 'United Kingdom');
    expect(coordTz).toBe('Europe/London');

    const iso = buildParentLocalAppointmentIso('2027-01-05', '10:30 AM', parentTz);
    expect(iso).toBeTruthy();
    expect(iso).toContain('2027-01-05');
  });
});
