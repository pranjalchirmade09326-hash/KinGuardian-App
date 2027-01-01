export type ConsentCategory = 'vitals' | 'medications' | 'labs' | 'documents' | 'wearables';

export const CONSENT_CATEGORIES: readonly ConsentCategory[] = [
  'vitals',
  'medications',
  'labs',
  'documents',
  'wearables'
] as const;

export type ConsentScopesMap = Record<ConsentCategory, boolean>;

export type ConsentGrantStatus = 'active' | 'revoked' | 'expired';

export interface MemberConsentGrant {
  id: string;
  familyId: string;
  subjectId: string;
  granteeId: string;
  granteeName: string;
  granteeRole: string;
  scopes: ConsentScopesMap;
  status: ConsentGrantStatus;
  version: number;
  grantedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export type ConsentAuditAction = 'granted' | 'updated' | 'revoked' | 'expired';

export interface ConsentAuditEntry {
  readonly id: string;
  readonly timestamp: string;
  readonly action: ConsentAuditAction;
  readonly actorId: string;
  readonly actorName: string;
  readonly subjectId: string;
  readonly granteeId: string;
  readonly granteeName: string;
  readonly version: number;
  readonly scopes: Readonly<ConsentScopesMap>;
  readonly expiresAt: string | null;
  readonly reason?: string;
}

export function createDefaultConsentScopes(enabled = true): ConsentScopesMap {
  return {
    vitals: enabled,
    medications: enabled,
    labs: enabled,
    documents: enabled,
    wearables: enabled
  };
}
