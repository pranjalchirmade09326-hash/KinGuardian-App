import { act, render, fireEvent, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import CoordinatorAskRoute from '../../app/(coordinator)/ask';
import { AppContext } from '../store/AppContext';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../services/api-client/client';
import * as DocumentPicker from 'expo-document-picker';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() }
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('../components/DeviceFrame', () => ({
  DeviceFrame: ({ children }: any) => children
}));
jest.mock('../components/SimulatorControls', () => ({
  SimulatorControls: () => null
}));
jest.mock('../components/Navigation', () => ({
  BottomNavBar: () => null
}));
jest.mock('../hooks/useAuth');
jest.mock('../services/api-client/client', () => ({
  apiClient: {
    ai: {
      ask: jest.fn(),
      extractDocument: jest.fn(),
      confirmFhirWrite: jest.fn(),
      hitlStart: jest.fn(),
      hitlGet: jest.fn(),
      hitlResume: jest.fn()
    }
  }
}));

const THREAD_UUID = '99999999-9999-4999-8999-999999999992';

const DAD_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const DRAFT_UUID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd9';

function buildContext() {
  return {
    people: [{ id: 'dad', name: 'Ramesh Sharma', relationship: 'Father', backendSubjectId: DAD_UUID }],
    currentPersonId: 'dad',
    primaryParentName: 'Ramesh Sharma',
    coordinatorName: 'Anjali Sharma',
    currentBP: '120/80 mmHg',
    consentApproved: true,
    medications: [],
    appointments: [],
    showToast: jest.fn()
  } as any;
}

const EXTRACT_RES = {
  success: true,
  data: {
    answer: 'Extracted 1 unapproved draft(s).',
    citations: ['Uploaded File (application/pdf, Local Reader)'],
    proposed_fhir_drafts: [
      {
        draft_id: DRAFT_UUID,
        resource_type: 'Observation',
        subject_id: DAD_UUID,
        summary_label: 'Observation: HbA1c 6.8 %',
        display_fields: [{ label: 'Value', value: '6.8 %' }],
        can_approve: true
      }
    ],
    a2ui_messages: [
      {
        surfaceUpdate: {
          surfaceId: 'kg-coord-doc',
          components: [
            { id: 'root', component: { Card: { child: 'main-col', variant: 'elevated' } } },
            { id: 'main-col', component: { Column: { children: ['fhir-draft-card-0'], gap: 10 } } },
            { id: 'fhir-draft-card-0', component: { Card: { child: 'fhir-draft-col-0', variant: 'outlined' } } },
            {
              id: 'fhir-draft-col-0',
              component: { Column: { children: ['fhir-draft-0-field-0', 'fhir-draft-approve-btn-0'], gap: 6 } }
            },
            {
              id: 'fhir-draft-0-field-0',
              component: { Text: { text: { path: '/fhirDrafts/0/fields/field_0' }, usageHint: 'body' } }
            },
            {
              id: 'fhir-draft-approve-btn-0',
              component: {
                Button: {
                  label: { literalString: 'Save to Health Record' },
                  action: {
                    name: 'approve_fhir_write',
                    context: {
                      draft_id: DRAFT_UUID,
                      resource_type: 'Observation',
                      subject_id: DAD_UUID
                    }
                  }
                }
              }
            }
          ]
        }
      },
      {
        dataModelUpdate: {
          surfaceId: 'kg-coord-doc',
          contents: {
            fhirDrafts: [
              { draft_id: DRAFT_UUID, resource_type: 'Observation', fields: { field_0: 'Value: 6.8 %' } }
            ]
          }
        }
      },
      { beginRendering: { surfaceId: 'kg-coord-doc', root: 'root' } }
    ]
  }
};

beforeEach(() => {
  jest.resetAllMocks();
});

test('coordinator ask screen picks PDF via expo-document-picker, uploads via extractDocument, and saves once only when upstream FHIR confirms', async () => {
  (useAuth as jest.Mock).mockReturnValue({
    authMode: 'backend',
    isDemoSession: false,
    user: { id: 'u-1', name: 'Anjali', role: 'coordinator' }
  });
  (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///lab.pdf', name: 'lab.pdf', mimeType: 'application/pdf' }]
  });
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
  (apiClient.ai.extractDocument as jest.Mock).mockResolvedValue(EXTRACT_RES);
  (apiClient.ai.hitlStart as jest.Mock).mockResolvedValue({
    success: true,
    data: { thread_id: THREAD_UUID, status: 'pending' }
  });

  let resolveConfirm!: (v: any) => void;
  (apiClient.ai.hitlResume as jest.Mock).mockReturnValue(
    new Promise((res) => {
      resolveConfirm = res;
    })
  );

  const screen = await render(
    <AppContext.Provider value={buildContext()}>
      <CoordinatorAskRoute />
    </AppContext.Provider>
  );

  await fireEvent.press(screen.getByTestId('coordinator-upload-doc-btn'));

  await waitFor(() => {
    expect(screen.getByText('Value: 6.8 %')).toBeTruthy();
  });
  expect(apiClient.ai.ask).not.toHaveBeenCalled();
  expect(apiClient.ai.extractDocument).toHaveBeenCalledTimes(1);

  const saveBtn = screen.getByText('Save to Health Record');
  await act(async () => {
    fireEvent.press(saveBtn);
    fireEvent.press(saveBtn);
  });

  await waitFor(() => {
    expect(apiClient.ai.hitlStart).toHaveBeenCalledTimes(1);
    expect(apiClient.ai.hitlResume).toHaveBeenCalledTimes(1);
  });
  expect(apiClient.ai.confirmFhirWrite).not.toHaveBeenCalled();
  expect(apiClient.ai.hitlResume).toHaveBeenCalledWith(THREAD_UUID, {
    subject_id: DAD_UUID,
    approved: true
  });

  await act(async () => {
    resolveConfirm({
      success: true,
      data: {
        thread_id: THREAD_UUID,
        status: 'committed',
        committed: true,
        confirmed: true,
        upstream_fhir_committed: true
      }
    });
  });

  await waitFor(() => {
    expect(screen.getAllByText(/Saved to Health Record/i).length).toBeGreaterThanOrEqual(1);
  });
});

test('coordinator ask screen never claims saved when FHIR server is not configured (503)', async () => {
  (useAuth as jest.Mock).mockReturnValue({
    authMode: 'backend',
    isDemoSession: false,
    user: { id: 'u-1', name: 'Anjali', role: 'coordinator' }
  });
  (DocumentPicker.getDocumentAsync as jest.Mock).mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///lab.pdf', name: 'lab.pdf', mimeType: 'application/pdf' }]
  });
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
  (apiClient.ai.extractDocument as jest.Mock).mockResolvedValue(EXTRACT_RES);
  (apiClient.ai.hitlStart as jest.Mock).mockResolvedValue({
    success: true,
    data: { thread_id: THREAD_UUID, status: 'pending' }
  });
  (apiClient.ai.hitlResume as jest.Mock).mockRejectedValue({
    statusCode: 503,
    code: 'FHIR_SERVER_NOT_CONFIGURED',
    message: 'Health record server is not configured; draft was not saved.'
  });

  const screen = await render(
    <AppContext.Provider value={buildContext()}>
      <CoordinatorAskRoute />
    </AppContext.Provider>
  );

  await fireEvent.press(screen.getByTestId('coordinator-upload-doc-btn'));
  await waitFor(() => expect(screen.getByText('Save to Health Record')).toBeTruthy());
  await fireEvent.press(screen.getByText('Save to Health Record'));

  await waitFor(() => {
    expect(screen.getByText(/not configured|was not saved/i)).toBeTruthy();
  });
  expect(screen.queryByText(/^Saved to Health Record$/i)).toBeNull();
});
