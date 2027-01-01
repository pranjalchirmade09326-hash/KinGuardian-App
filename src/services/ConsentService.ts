import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ConsentAuditAction,
  ConsentAuditEntry,
  ConsentCategory,
  ConsentScopesMap,
  MemberConsentGrant,
  createDefaultConsentScopes
} from '../types/consent';
import { apiClient } from './api-client/client';

const CONSENT_GRANTS_KEY_PREFIX = '@kinguardian_consents_grants_';
const CONSENT_AUDIT_KEY_PREFIX = '@kinguardian_consents_audit_';
const PROJECTION_CACHE_PREFIXES = [
  '@kinguardian_home_cache_',
  '@kinguardian_dashboard_cache_',
  '@kinguardian_fhir_cache_'
];

type CacheInvalidationListener = (event: {
  subjectId: string;
  granteeId: string;
  reason: 'revoked' | 'expired' | 'updated';
  timestamp: string;
}) => void;

const cacheListeners = new Set<CacheInvalidationListener>();

export function onConsentCacheInvalidated(listener: CacheInvalidationListener): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function freezeAuditEntry(entry: Omit<ConsentAuditEntry, 'id'> & { id?: string }): ConsentAuditEntry {
  const frozenScopes = Object.freeze({ ...entry.scopes });
  return Object.freeze({
    id: entry.id || generateId('audit'),
    timestamp: entry.timestamp,
    action: entry.action,
    actorId: entry.actorId,
    actorName: entry.actorName,
    subjectId: entry.subjectId,
    granteeId: entry.granteeId,
    granteeName: entry.granteeName,
    version: entry.version,
    scopes: frozenScopes,
    expiresAt: entry.expiresAt,
    reason: entry.reason
  });
}

export function isGrantActive(grant: MemberConsentGrant, nowMs = Date.now()): boolean {
  if (grant.status !== 'active') return false;
  if (grant.expiresAt) {
    const expiryMs = Date.parse(grant.expiresAt);
    if (!Number.isNaN(expiryMs) && expiryMs <= nowMs) {
      return false;
    }
  }
  return true;
}

/**
 * FR-CON-003: Default deny when consent is absent, expired, or revoked.
 * If no grants have been configured yet for any member (empty array), returns `defaultWhenUnconfigured`.
 */
export function hasConsentScope(
  grants: readonly MemberConsentGrant[],
  granteeId: string,
  category: ConsentCategory,
  nowMs = Date.now(),
  defaultWhenUnconfigured = true
): boolean {
  if (grants.length === 0) {
    return defaultWhenUnconfigured;
  }
  const grant = grants.find((g) => g.granteeId === granteeId);
  if (!grant) {
    return false;
  }
  if (!isGrantActive(grant, nowMs)) {
    return false;
  }
  return Boolean(grant.scopes[category]);
}

export async function invalidateConsentCaches(
  subjectId: string,
  granteeId: string,
  reason: 'revoked' | 'expired' | 'updated'
): Promise<void> {
  const timestamp = new Date().toISOString();
  try {
    const allKeys = await AsyncStorage.getAllKeys();
    const keysToRemove = allKeys.filter(
      (key) =>
        PROJECTION_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix)) &&
        (key.includes(subjectId) || key.includes(granteeId))
    );
    if (keysToRemove.length > 0) {
      await AsyncStorage.multiRemove(keysToRemove);
    }
  } catch {
    // Non-fatal in test/web environments without full AsyncStorage key enumeration
  }
  for (const listener of cacheListeners) {
    try {
      listener({ subjectId, granteeId, reason, timestamp });
    } catch {
      // Isolate listener errors
    }
  }
}

export function expireStaleConsents(
  grants: readonly MemberConsentGrant[],
  auditLog: readonly ConsentAuditEntry[],
  actorId: string,
  actorName: string,
  nowMs = Date.now()
): {
  grants: MemberConsentGrant[];
  auditLog: readonly ConsentAuditEntry[];
  expiredGrantIds: string[];
} {
  const expiredGrantIds: string[] = [];
  const newAuditEntries: ConsentAuditEntry[] = [];
  const nowIso = new Date(nowMs).toISOString();

  const nextGrants = grants.map((grant) => {
    if (grant.status === 'active' && grant.expiresAt) {
      const expiryMs = Date.parse(grant.expiresAt);
      if (!Number.isNaN(expiryMs) && expiryMs <= nowMs) {
        expiredGrantIds.push(grant.id);
        const nextVersion = grant.version + 1;
        newAuditEntries.push(
          freezeAuditEntry({
            timestamp: nowIso,
            action: 'expired',
            actorId,
            actorName,
            subjectId: grant.subjectId,
            granteeId: grant.granteeId,
            granteeName: grant.granteeName,
            version: nextVersion,
            scopes: createDefaultConsentScopes(false),
            expiresAt: grant.expiresAt,
            reason: 'Consent expiry window elapsed'
          })
        );
        return {
          ...grant,
          status: 'expired' as const,
          version: nextVersion,
          scopes: createDefaultConsentScopes(false)
        };
      }
    }
    return grant;
  });

  if (expiredGrantIds.length === 0) {
    return {
      grants: [...grants],
      auditLog,
      expiredGrantIds: []
    };
  }

  return {
    grants: nextGrants,
    auditLog: Object.freeze([...newAuditEntries, ...auditLog]),
    expiredGrantIds
  };
}

export interface UpsertConsentParams {
  familyId: string;
  subjectId: string;
  actorId: string;
  actorName: string;
  granteeId: string;
  granteeName: string;
  granteeRole: string;
  scopes: ConsentScopesMap;
  expiresInSeconds?: number | null;
  nowMs?: number;
}

export async function upsertMemberConsent(
  currentGrants: readonly MemberConsentGrant[],
  currentAuditLog: readonly ConsentAuditEntry[],
  params: UpsertConsentParams
): Promise<{
  grant: MemberConsentGrant;
  grants: MemberConsentGrant[];
  auditLog: readonly ConsentAuditEntry[];
}> {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const existing = currentGrants.find((g) => g.granteeId === params.granteeId);
  const nextVersion = existing ? existing.version + 1 : 1;
  const action: ConsentAuditAction = existing ? 'updated' : 'granted';
  const expiresAt =
    params.expiresInSeconds && params.expiresInSeconds > 0
      ? new Date(nowMs + params.expiresInSeconds * 1000).toISOString()
      : null;

  const nextGrant: MemberConsentGrant = {
    id: existing?.id || generateId('consent'),
    familyId: params.familyId,
    subjectId: params.subjectId,
    granteeId: params.granteeId,
    granteeName: params.granteeName,
    granteeRole: params.granteeRole,
    scopes: { ...params.scopes },
    status: 'active',
    version: nextVersion,
    grantedAt: nowIso,
    expiresAt,
    revokedAt: null
  };

  const nextGrants = existing
    ? currentGrants.map((g) => (g.granteeId === params.granteeId ? nextGrant : g))
    : [...currentGrants, nextGrant];

  const auditEntry = freezeAuditEntry({
    timestamp: nowIso,
    action,
    actorId: params.actorId,
    actorName: params.actorName,
    subjectId: params.subjectId,
    granteeId: params.granteeId,
    granteeName: params.granteeName,
    version: nextVersion,
    scopes: nextGrant.scopes,
    expiresAt
  });

  const nextAuditLog = Object.freeze([auditEntry, ...currentAuditLog]);

  await invalidateConsentCaches(params.subjectId, params.granteeId, 'updated');

  // Best-effort backend sync (non-blocking)
  apiClient.consents
    .grant({
      family_id: params.familyId,
      subject_id: params.subjectId,
      grantee_profile_id: params.granteeId,
      scope: {
        vitals: nextGrant.scopes.vitals,
        medications: nextGrant.scopes.medications,
        labs: nextGrant.scopes.labs,
        documents: nextGrant.scopes.documents,
        wearables: nextGrant.scopes.wearables,
        ai_insights: nextGrant.scopes.vitals || nextGrant.scopes.labs,
        appointments: nextGrant.scopes.vitals
      },
      expires_in_seconds: params.expiresInSeconds ?? null
    })
    .catch(() => {});

  return {
    grant: nextGrant,
    grants: nextGrants,
    auditLog: nextAuditLog
  };
}

export async function revokeMemberConsent(
  currentGrants: readonly MemberConsentGrant[],
  currentAuditLog: readonly ConsentAuditEntry[],
  params: {
    familyId: string;
    subjectId: string;
    actorId: string;
    actorName: string;
    granteeId: string;
    granteeName: string;
    granteeRole?: string;
    reason?: string;
    nowMs?: number;
  }
): Promise<{
  grant: MemberConsentGrant;
  grants: MemberConsentGrant[];
  auditLog: readonly ConsentAuditEntry[];
}> {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const existing = currentGrants.find((g) => g.granteeId === params.granteeId);
  const nextVersion = existing ? existing.version + 1 : 1;
  const revokedScopes = createDefaultConsentScopes(false);

  const revokedGrant: MemberConsentGrant = {
    id: existing?.id || generateId('consent'),
    familyId: existing?.familyId || params.familyId,
    subjectId: existing?.subjectId || params.subjectId,
    granteeId: params.granteeId,
    granteeName: existing?.granteeName || params.granteeName,
    granteeRole: existing?.granteeRole || params.granteeRole || 'Family Member',
    scopes: revokedScopes,
    status: 'revoked',
    version: nextVersion,
    grantedAt: existing?.grantedAt || nowIso,
    expiresAt: existing?.expiresAt || null,
    revokedAt: nowIso
  };

  const nextGrants = existing
    ? currentGrants.map((g) => (g.granteeId === params.granteeId ? revokedGrant : g))
    : [...currentGrants, revokedGrant];

  const auditEntry = freezeAuditEntry({
    timestamp: nowIso,
    action: 'revoked',
    actorId: params.actorId,
    actorName: params.actorName,
    subjectId: params.subjectId,
    granteeId: params.granteeId,
    granteeName: revokedGrant.granteeName,
    version: nextVersion,
    scopes: revokedScopes,
    expiresAt: revokedGrant.expiresAt,
    reason: params.reason || 'Revoked by parent'
  });

  const nextAuditLog = Object.freeze([auditEntry, ...currentAuditLog]);

  // US-017: Immediately invalidate cached projections on revocation
  await invalidateConsentCaches(params.subjectId, params.granteeId, 'revoked');

  // Best-effort backend revoke
  if (existing?.id) {
    apiClient.consents.revoke(existing.id).catch(() => {});
  }

  return {
    grant: revokedGrant,
    grants: nextGrants,
    auditLog: nextAuditLog
  };
}

export async function loadConsentState(scopeKey: string): Promise<{
  grants: MemberConsentGrant[];
  auditLog: readonly ConsentAuditEntry[];
}> {
  try {
    const [grantsJson, auditJson] = await Promise.all([
      AsyncStorage.getItem(`${CONSENT_GRANTS_KEY_PREFIX}${scopeKey}`),
      AsyncStorage.getItem(`${CONSENT_AUDIT_KEY_PREFIX}${scopeKey}`)
    ]);
    const grants = grantsJson ? (JSON.parse(grantsJson) as MemberConsentGrant[]) : [];
    const rawAudit = auditJson ? (JSON.parse(auditJson) as ConsentAuditEntry[]) : [];
    const frozenAudit = Object.freeze(rawAudit.map((entry) => freezeAuditEntry(entry)));
    return {
      grants: Array.isArray(grants) ? grants : [],
      auditLog: frozenAudit
    };
  } catch {
    return { grants: [], auditLog: Object.freeze([]) };
  }
}

export async function saveConsentState(
  scopeKey: string,
  grants: readonly MemberConsentGrant[],
  auditLog: readonly ConsentAuditEntry[]
): Promise<void> {
  try {
    await Promise.all([
      AsyncStorage.setItem(`${CONSENT_GRANTS_KEY_PREFIX}${scopeKey}`, JSON.stringify(grants)),
      AsyncStorage.setItem(`${CONSENT_AUDIT_KEY_PREFIX}${scopeKey}`, JSON.stringify(auditLog))
    ]);
  } catch {
    // Non-fatal persistence fallback
  }
}
