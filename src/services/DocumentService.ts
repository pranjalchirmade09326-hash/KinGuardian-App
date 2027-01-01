import { HealthDocument } from '../types';
import { INITIAL_DOCUMENTS } from '../data/mockData';
import { delay } from './FamilyService';
import { fileNestClient } from './filenest/fileNestClient';

export interface DocumentService {
  getDocuments(personId: string): Promise<HealthDocument[]>;
  uploadDocument(newDoc: HealthDocument): Promise<HealthDocument>;
}

export class FileNestDocumentService implements DocumentService {
  private fallbackDocs: HealthDocument[] = [...INITIAL_DOCUMENTS];

  async getDocuments(personId: string): Promise<HealthDocument[]> {
    try {
      const res = await fileNestClient.listFiles({
        metadata: JSON.stringify({ personId }),
        limit: 50
      });
      if (Array.isArray(res.items) && res.items.length > 0) {
        return res.items.map((item) => ({
          id: item.id,
          personId,
          name: String(item.metadata?.name || item.filename),
          type: (item.metadata?.type as HealthDocument['type']) || 'lab',
          date: item.created_at || new Date().toISOString(),
          uploadedAt: item.created_at || new Date().toISOString(),
          uploadedBy: String(item.metadata?.uploadedBy || 'Family Vault'),
          status: item.status === 'ready' ? 'parsed' : 'processing',
          summary: typeof item.metadata?.summary === 'string' ? item.metadata.summary : undefined,
          fileUrl: item.id
        }));
      }
    } catch {
      // Fallback to local mock documents when FileNest is offline
    }
    await delay();
    return this.fallbackDocs.filter((d) => d.personId === personId || !d.personId);
  }

  async uploadDocument(newDoc: HealthDocument): Promise<HealthDocument> {
    try {
      const uploaded = await fileNestClient.uploadFile({
        filename: `${newDoc.name.replace(/\s+/g, '_')}.pdf`,
        content_type: 'application/pdf',
        size_bytes: 0,
        tags: newDoc.type ? [newDoc.type] : undefined,
        metadata: {
          personId: newDoc.personId,
          name: newDoc.name,
          type: newDoc.type || 'other',
          summary: newDoc.summary,
          uploadedBy: newDoc.uploadedBy
        }
      });
      return {
        ...newDoc,
        id: uploaded.id,
        status: 'parsed',
        uploadedAt: uploaded.created_at || new Date().toISOString()
      };
    } catch {
      await delay();
      const fallback: HealthDocument = {
        ...newDoc,
        status: 'parsed',
        uploadedAt: new Date().toISOString()
      };
      this.fallbackDocs.unshift(fallback);
      return fallback;
    }
  }
}

export class MockDocumentService extends FileNestDocumentService {}
