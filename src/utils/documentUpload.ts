import { Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { DraftActionStatus } from '../components/A2UISurfaceRenderer';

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
