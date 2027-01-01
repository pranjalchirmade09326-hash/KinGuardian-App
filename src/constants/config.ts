const hostname =
  typeof window !== 'undefined' && window.location ? window.location.hostname : 'localhost';
const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
const origin =
  typeof window !== 'undefined' && window.location
    ? window.location.origin
    : 'http://localhost:3000';

export const CONFIG = {
  apiUrl:
    process.env.EXPO_PUBLIC_API_URL || (isLocal ? 'http://localhost:4000' : origin),
  iamUrl:
    process.env.EXPO_PUBLIC_IAM_URL || (isLocal ? 'http://localhost:5001' : origin),
  fhirGqlUrl:
    process.env.EXPO_PUBLIC_FHIR_GQL_URL || (isLocal ? 'http://localhost:8005' : origin),
  fhirServerUrl:
    process.env.EXPO_PUBLIC_FHIR_SERVER_URL || (isLocal ? 'http://localhost:8000' : origin),
  fileNestUrl:
    process.env.EXPO_PUBLIC_FILENEST_URL || (isLocal ? 'http://localhost:8010' : origin),
  fileNestProjectId: process.env.EXPO_PUBLIC_FILENEST_PROJECT_ID || 'kinguardian-vault',
  fileNestApiKey: process.env.EXPO_PUBLIC_FILENEST_API_KEY || '',
  openWearablesUrl:
    process.env.EXPO_PUBLIC_OPEN_WEARABLES_URL || (isLocal ? 'http://localhost:8001' : origin),
  openWearablesApiKey: process.env.EXPO_PUBLIC_OPEN_WEARABLES_API_KEY || '',
  kestraUrl:
    process.env.EXPO_PUBLIC_KESTRA_URL || (isLocal ? 'http://localhost:8080' : origin),
  kestraTenant: process.env.EXPO_PUBLIC_KESTRA_TENANT || 'main',
  kestraNamespace: process.env.EXPO_PUBLIC_KESTRA_NAMESPACE || 'kinguardian.pipelines',
  kestraWebhookKey: process.env.EXPO_PUBLIC_KESTRA_WEBHOOK_KEY || 'kinguardian-pipeline-key',
  environment: process.env.EXPO_PUBLIC_ENVIRONMENT || 'development'
};
