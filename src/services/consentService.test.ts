import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  expireStaleConsents,
  hasConsentScope,
  onConsentCacheInvalidated,
  revokeMemberConsent,
  upsertMemberConsent
} from './ConsentService';
import { ConsentAuditEntry, MemberConsentGrant, createDefaultConsentScopes } from '../types/consent';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

describe('ConsentService (FR-CON-001..006)', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('grants per-member granular scopes with versioning and immutable audit entry', async () => {
    const nowMs = Date.parse('2027-01-01T10:00:00.000Z');
    const scopes = {
      ...createDefaultConsentScopes(false),
      vitals: true,
      medications: true,
      wearables: false
    };

    const res1 = await upsertMemberConsent([], Object.freeze([]), {
      familyId: 'fam-1',
      subjectId: 'parent-1',
      actorId: 'parent-1',
      actorName: 'Ramesh',
      granteeId: 'coord-1',
      granteeName: 'Anjali',
      granteeRole: 'Primary Coordinator',
      scopes,
      expiresInSeconds: 3600,
      nowMs
    });

    expect(res1.grant.version).toBe(1);
    expect(res1.grant.status).toBe('active');
    expect(res1.grant.expiresAt).toBe('2027-01-01T11:00:00.000Z');
    expect(hasConsentScope(res1.grants, 'coord-1', 'vitals', nowMs)).toBe(true);
    expect(hasConsentScope(res1.grants, 'coord-1', 'medications', nowMs)).toBe(true);
    expect(hasConsentScope(res1.grants, 'coord-1', 'labs', nowMs)).toBe(false);
    expect(hasConsentScope(res1.grants, 'coord-1', 'documents', nowMs)).toBe(false);
    expect(hasConsentScope(res1.grants, 'coord-1', 'wearables', nowMs)).toBe(false);

    // Unconfigured sibling defaults to deny once grants exist (FR-CON-003)
    expect(hasConsentScope(res1.grants, 'sibling-1', 'vitals', nowMs)).toBe(false);

    // Audit log is immutable (FR-CON-004)
    expect(Object.isFrozen(res1.auditLog)).toBe(true);
    expect(Object.isFrozen(res1.auditLog[0])).toBe(true);
    expect(Object.isFrozen(res1.auditLog[0].scopes)).toBe(true);
    expect(res1.auditLog[0].action).toBe('granted');
    expect(res1.auditLog[0].version).toBe(1);

    // Updating bumps version to v2 and records 'updated'
    const res2 = await upsertMemberConsent(res1.grants, res1.auditLog, {
      familyId: 'fam-1',
      subjectId: 'parent-1',
      actorId: 'parent-1',
      actorName: 'Ramesh',
      granteeId: 'coord-1',
      granteeName: 'Anjali',
      granteeRole: 'Primary Coordinator',
      scopes: { ...scopes, wearables: true },
      nowMs: nowMs + 60_000
    });

    expect(res2.grant.version).toBe(2);
    expect(hasConsentScope(res2.grants, 'coord-1', 'wearables', nowMs + 60_000)).toBe(true);
    expect(res2.auditLog.length).toBe(2);
    expect(res2.auditLog[0].action).toBe('updated');
  });

  it('immediately invalidates cached projections and denies access on revoke', async () => {
    const nowMs = Date.parse('2027-01-01T10:00:00.000Z');
    await AsyncStorage.setItem('@kinguardian_home_cache_parent-1', '{"cached":true}');
    await AsyncStorage.setItem('@kinguardian_fhir_cache_coord-1', '{"cached":true}');

    const events: Array<{ reason: string; granteeId: string }> = [];
    const unsubscribe = onConsentCacheInvalidated((ev) => {
      events.push({ reason: ev.reason, granteeId: ev.granteeId });
    });

    const initial = await upsertMemberConsent([], Object.freeze([]), {
      familyId: 'fam-1',
      subjectId: 'parent-1',
      actorId: 'parent-1',
      actorName: 'Ramesh',
      granteeId: 'coord-1',
      granteeName: 'Anjali',
      granteeRole: 'Primary Coordinator',
      scopes: createDefaultConsentScopes(true),
      nowMs
    });

    const revoked = await revokeMemberConsent(initial.grants, initial.auditLog, {
      familyId: 'fam-1',
      subjectId: 'parent-1',
      actorId: 'parent-1',
      actorName: 'Ramesh',
      granteeId: 'coord-1',
      granteeName: 'Anjali',
      reason: 'User revoked access',
      nowMs: nowMs + 5000
    });

    unsubscribe();

    expect(revoked.grant.status).toBe('revoked');
    expect(revoked.grant.revokedAt).toBe('2027-01-01T10:00:05.000Z');
    expect(hasConsentScope(revoked.grants, 'coord-1', 'vitals', nowMs + 5000)).toBe(false);
    expect(hasConsentScope(revoked.grants, 'coord-1', 'documents', nowMs + 5000)).toBe(false);
    expect(await AsyncStorage.getItem('@kinguardian_home_cache_parent-1')).toBeNull();
    expect(await AsyncStorage.getItem('@kinguardian_fhir_cache_coord-1')).toBeNull();
    expect(events.some((e) => e.reason === 'revoked' && e.granteeId === 'coord-1')).toBe(true);
    expect(revoked.auditLog[0].action).toBe('revoked');
  });

  it('expires stale consents and denies access after expiry window', async () => {
    const startMs = Date.parse('2027-01-01T10:00:00.000Z');
    const grants: MemberConsentGrant[] = [
      {
        id: 'c-1',
        familyId: 'fam-1',
        subjectId: 'parent-1',
        granteeId: 'coord-1',
        granteeName: 'Anjali',
        granteeRole: 'Coordinator',
        scopes: createDefaultConsentScopes(true),
        status: 'active',
        version: 1,
        grantedAt: '2027-01-01T10:00:00.000Z',
        expiresAt: '2027-01-01T11:00:00.000Z',
        revokedAt: null
      }
    ];
    const audit: readonly ConsentAuditEntry[] = Object.freeze([]);

    const afterExpiryMs = startMs + 3600_000;
    expect(hasConsentScope(grants, 'coord-1', 'vitals', afterExpiryMs)).toBe(false);

    const expiredRes = expireStaleConsents(grants, audit, 'system', 'System', afterExpiryMs);
    expect(expiredRes.expiredGrantIds).toEqual(['c-1']);
    expect(expiredRes.grants[0].status).toBe('expired');
    expect(expiredRes.grants[0].version).toBe(2);
    expect(expiredRes.auditLog[0].action).toBe('expired');
  });
});
