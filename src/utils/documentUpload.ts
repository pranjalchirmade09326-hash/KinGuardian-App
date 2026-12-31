import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { DraftActionStatus } from '../components/A2UISurfaceRenderer';
import { apiClient } from '../services/api-client/client';

const hitlThreadStorageKey = (subjectId: string, draftId: string) =>
  `@kinguardian_hitl_${subjectId}_${draftId}`;

export async function approveDraftViaHitl(params: {
  draftId: string;
  resourceType: 'Observation' | 'MedicationStatement';
  subjectId: string;
  summary?: string;
}): Promise<DraftActionStatus> {
  const { draftId, resourceType, subjectId, summary } = params;
  const key = hitlThreadStorageKey(subjectId, draftId);

  let threadId: string | null = null;
  try {
    const saved = await AsyncStorage.getItem(key);
    if (saved) {
      threadId = saved;
    }
  } catch {
    threadId = null;
  }

  try {
    if (threadId) {
      const existing = await apiClient.ai.hitlGet(threadId, subjectId);
      const st = String(existing?.data?.status || '');
      if (st === 'committed') {
        return { state: 'committed', message: 'Saved to Health Record.' };
      }
      if (st === 'needs_check') {
        return {
          state: 'needs_check',
          message:
            'Unconfirmed save (timeout/unknown result) — marked for checking. Do not retry blindly.'
        };
      }
      if (st === 'rejected' || st === 'failed') {
        threadId = null;
      }
    }

    if (!threadId) {
      const started = await apiClient.ai.hitlStart({
        action_type: 'fhir_commit',
        subject_id: subjectId,
        draft_id: draftId,
        summary: summary || `Save ${resourceType} draft`
      });
      threadId = String(started?.data?.thread_id || '').trim();
      if (!threadId) {
        return {
          state: 'rejected',
          message: 'Could not start approval workflow; draft was not saved.'
        };
      }
      try {
        await AsyncStorage.setItem(key, threadId);
      } catch {
        // Non-fatal; server still owns the thread
      }
    }

    const resumed = await apiClient.ai.hitlResume(threadId, {
      subject_id: subjectId,
      approved: true
    });
    const status = String(resumed?.data?.status || '');
    if (status === 'share_unavailable') {
      return {
        state: 'rejected',
        message:
          resumed?.data?.message ||
          'Summary delivery is blocked: no external sharing service is configured.'
      };
    }
    if (resumed?.data?.upstream_fhir_committed === true) {
      return { state: 'committed', message: 'Saved to Health Record.' };
    }
    return {
      state: 'rejected',
      message:
        resumed?.data?.message ||
        'Draft was not confirmed as saved to the health record server. Check status before retrying.'
    };
  } catch (err: any) {
    return classifyFhirSaveError(err);
  }
}

export interface UploadableDocument {
  uri?: string;
  name: string;
  type: string;
  file?: Blob;
}

export const SUBJECT_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function pickClinicalDocument(): Promise<UploadableDocument | null> {
  if (Platform.OS === 'web' && typeof document !== 'undefined') {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.pdf,image/png,image/jpeg,application/pdf';
      input.onchange = () => {
        const picked = input.files?.[0];
        if (!picked) {
          resolve(null);
          return;
        }
        resolve({
          name: picked.name,
          type: picked.type || 'application/octet-stream',
          file: picked
        });
      };
      input.click();
    });
  }

  const res = await DocumentPicker.getDocumentAsync({
    type: ['application/pdf', 'image/png', 'image/jpeg'],
    copyToCacheDirectory: true
  });
  if (res.canceled || !res.assets?.length) {
    return null;
  }
  const asset = res.assets[0];
  return {
    uri: asset.uri,
    name: asset.name || 'clinical_upload.pdf',
    type: asset.mimeType || 'application/octet-stream'
  };
}

export function classifyFhirSaveError(err: any): DraftActionStatus {
  const code = String(err?.code || '');
  const status = Number(err?.statusCode || err?.status || 0);
  const msg = String(err?.message || '');

  if (
    status === 504 ||
    code === 'FHIR_WRITE_UNCONFIRMED' ||
    code === 'DRAFT_NEEDS_CHECK' ||
    /timeout/i.test(msg)
  ) {
    return {
      state: 'needs_check',
      message:
        'Unconfirmed save (timeout/unknown result) — marked for checking. Do not retry blindly.'
    };
  }

  if (status === 503 || code === 'FHIR_SERVER_NOT_CONFIGURED') {
    return {
      state: 'rejected',
      message:
        msg ||
        'Health record server is not configured; draft was not saved to the health record.'
    };
  }

  return {
    state: 'rejected',
    message:
      msg ||
      'Save rejected by health record server. Draft remains unconfirmed and available to retry.'
  };
}
