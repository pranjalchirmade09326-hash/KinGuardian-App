import { act, render, fireEvent, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AskKinGuardianModal } from './AskKinGuardianModal';
import { AppContext } from '../store/AppContext';
import { useAuth } from '../hooks/useAuth';
import { apiClient } from '../services/api-client/client';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() }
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
    },
    documents: {
      extractCandidates: jest.fn()
    }
  }
}));

const THREAD_UUID = '99999999-9999-4999-8999-999999999991';

const DAD_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const DRAFT_UUID = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';

function buildAppContext(overrides: Record<string, any> = {}) {
  return {
    primaryParentName: 'Ramesh Sharma',
    secondaryParentName: 'Lakshmi Sharma',
    coordinatorName: 'Anjali Sharma',
    currentBP: '120/80 mmHg',
    familyMembers: [
      { id: 'dad', name: 'Ramesh Sharma', backendSubjectId: DAD_UUID }
    ],
    medications: [],
    appointments: [],
    ...overrides
  } as any;
}

const SAMPLE_EXTRACT_RESPONSE = {
  success: true,
  data: {
    answer: 'Extracted 1 unapproved draft(s) for Ramesh Sharma.',
    citations: ['Uploaded Document File (Local Parser)'],
    suggestedFollowUps: [],
    proposed_fhir_drafts: [
      {
        draft_id: DRAFT_UUID,
        resource_type: 'Observation',
        subject_id: DAD_UUID,
        summary_label: 'Observation: HbA1c 6.8 %',
        display_fields: [
          { label: 'Resource Type', value: 'Observation' },
          { label: 'Test / Vital', value: 'HbA1c' },
          { label: 'Value', value: '6.8 %' }
        ],
        can_approve: true
      }
    ],
    a2ui_messages: [
      {
        surfaceUpdate: {
          surfaceId: 'kg-doc-1',
          components: [
            { id: 'root', component: { Card: { child: 'main-col', variant: 'elevated' } } },
            { id: 'main-col', component: { Column: { children: ['fhir-draft-card-0'], gap: 10 } } },
            { id: 'fhir-draft-card-0', component: { Card: { child: 'fhir-draft-col-0', variant: 'outlined' } } },
            {
              id: 'fhir-draft-col-0',
              component: {
                Column: {
                  children: ['fhir-draft-0-field-0', 'fhir-draft-approve-btn-0'],
                  gap: 6
                }
              }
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
          surfaceId: 'kg-doc-1',
          contents: {
            fhirDrafts: [
              {
                draft_id: DRAFT_UUID,
                resource_type: 'Observation',
                fields: { field_0: 'Value: 6.8 %' }
              }
            ]
          }
        }
      },
      { beginRendering: { surfaceId: 'kg-doc-1', root: 'root' } }
    ]
  }
};

beforeEach(() => {
  jest.resetAllMocks();
});

test('coordinator uploads file, sees exact drafted values, saves once with draft_id + approved:true, never calls old /extract', async () => {
  (useAuth as jest.Mock).mockReturnValue({
    authMode: 'backend',
    isDemoSession: false,
    user: { id: 'u-1', name: 'Anjali', role: 'coordinator' }
  });
  (apiClient.ai.extractDocument as jest.Mock).mockResolvedValue(SAMPLE_EXTRACT_RESPONSE);

  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
  (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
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

  const mockFile = { uri: 'file:///lab.pdf', name: 'lab.pdf', type: 'application/pdf' };
  const screen = await render(
    <AppContext.Provider value={buildAppContext()}>
      <AskKinGuardianModal
        isOpen
        onClose={jest.fn()}
        currentSubject="dad"
        pickDocumentFile={async () => mockFile}
      />
    </AppContext.Provider>
  );

  await fireEvent.press(screen.getByTestId('upload-clinical-doc-btn'));

  await waitFor(() => {
    expect(screen.getByText('Value: 6.8 %')).toBeTruthy();
  });
  expect(apiClient.documents.extractCandidates).not.toHaveBeenCalled();

  const saveBtn = screen.getByText('Save to Health Record');
  await act(async () => {
    fireEvent.press(saveBtn);
    fireEvent.press(saveBtn); // double tap ignored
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
  expect(AsyncStorage.setItem).toHaveBeenCalledWith(
    `@kinguardian_hitl_${DAD_UUID}_${DRAFT_UUID}`,
    THREAD_UUID
  );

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

test('shows unconfirmed timeout honestly without allowing blind retry, and blocks demo mode and parent upload', async () => {
  // 1. Demo mode cannot upload real files or save to FHIR
  (useAuth as jest.Mock).mockReturnValue({
    authMode: 'demo',
    isDemoSession: true,
    user: { id: 'demo-1', name: 'Demo', role: 'coordinator' }
  });
  const demoScreen = await render(
    <AppContext.Provider value={buildAppContext()}>
      <AskKinGuardianModal isOpen onClose={jest.fn()} currentSubject="dad" />
    </AppContext.Provider>
  );
  expect(demoScreen.queryByTestId('upload-clinical-doc-btn')).toBeNull();

  // 2. Parent cannot upload/approve
  (useAuth as jest.Mock).mockReturnValue({
    authMode: 'backend',
    isDemoSession: false,
    user: { id: 'u-p', name: 'Ramesh', role: 'parent' }
  });
  const parentScreen = await render(
    <AppContext.Provider value={buildAppContext()}>
      <AskKinGuardianModal isOpen onClose={jest.fn()} currentSubject="dad" />
    </AppContext.Provider>
  );
  expect(parentScreen.queryByTestId('upload-clinical-doc-btn')).toBeNull();

  // 3. Coordinator 504 unconfirmed timeout shows honest message and disables blind retry
  (useAuth as jest.Mock).mockReturnValue({
    authMode: 'backend',
    isDemoSession: false,
    user: { id: 'u-1', name: 'Anjali', role: 'coordinator' }
  });
  (AsyncStorage.getItem as jest.Mock).mockResolvedValue(THREAD_UUID);
  (apiClient.ai.extractDocument as jest.Mock).mockResolvedValue(SAMPLE_EXTRACT_RESPONSE);
  (apiClient.ai.hitlGet as jest.Mock).mockResolvedValue({
    success: true,
    data: { thread_id: THREAD_UUID, status: 'pending' }
  });
  (apiClient.ai.hitlResume as jest.Mock).mockRejectedValue({
    statusCode: 504,
    code: 'FHIR_WRITE_UNCONFIRMED',
    message: 'Save could not be confirmed; marked for checking.'
  });

  const coordScreen = await render(
    <AppContext.Provider value={buildAppContext()}>
      <AskKinGuardianModal
        isOpen
        onClose={jest.fn()}
        currentSubject="dad"
        pickDocumentFile={async () => ({ uri: 'file:///lab.pdf', name: 'lab.pdf', type: 'application/pdf' })}
      />
    </AppContext.Provider>
  );

  await fireEvent.press(coordScreen.getByTestId('upload-clinical-doc-btn'));
  await waitFor(() => expect(coordScreen.getByText('Save to Health Record')).toBeTruthy());
  await fireEvent.press(coordScreen.getByText('Save to Health Record'));

  await waitFor(() => {
    expect(coordScreen.getByText(/Unconfirmed.*marked for checking/i)).toBeTruthy();
  });
  // Reused persisted thread_id (no duplicate start) and did NOT trigger blind retry
  expect(apiClient.ai.hitlStart).not.toHaveBeenCalled();
  expect(apiClient.ai.hitlResume).toHaveBeenCalledTimes(1);
  expect(apiClient.ai.confirmFhirWrite).not.toHaveBeenCalled();
});
