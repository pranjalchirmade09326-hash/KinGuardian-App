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
});
