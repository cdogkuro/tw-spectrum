/**
 * Phase 0 Security Rules TDD Verification Matrix (`firestore.rules.test.ts`)
 *
 * Verifies all "Dirty Dozen" adversarial payloads and valid authorized flows
 * against `firestore.rules` (intended for execution with `@firebase/rules-unit-testing`
 * against the Firebase Firestore Emulator).
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: 'anonymous' | 'spoofedAdminUnverified' | 'regularUser' | 'admin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED' | 'ALLOW';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated read on allowed_users',
    actor: 'anonymous',
    operation: 'get',
    path: 'allowed_users/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Email spoofing attack with email_verified = false',
    actor: 'spoofedAdminUnverified',
    operation: 'create',
    path: 'allowed_users/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    payload: {
      email: 'attacker@example.com',
      displayName: 'Spoofed',
      role: 'admin',
      enabled: true,
      addedByUid: 'spoof-uid',
      addedByEmail: 'cdogkuro@gmail.com',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'PII cross-user get on another user allowed_users entry',
    actor: 'regularUser',
    operation: 'get',
    path: 'allowed_users/cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unauthorized list scraping on allowed_users',
    actor: 'regularUser',
    operation: 'list',
    path: 'allowed_users',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Self-allowlisting privilege escalation by non-admin',
    actor: 'regularUser',
    operation: 'create',
    path: 'allowed_users/dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
    payload: {
      email: 'user@example.com',
      displayName: 'Self Escalation',
      role: 'admin',
      enabled: true,
      addedByUid: 'regular-uid',
      addedByEmail: 'user@example.com',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow field injection (isSuperAdmin ghost field)',
    actor: 'admin',
    operation: 'create',
    path: 'allowed_users/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
    payload: {
      email: 'guest@example.com',
      displayName: 'Guest',
      role: 'user',
      enabled: true,
      addedByUid: 'admin-uid',
      addedByEmail: 'cdogkuro@gmail.com',
      isSuperAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Document ID email hash mismatch poisoning',
    actor: 'admin',
    operation: 'create',
    path: 'allowed_users/0000000000000000000000000000000000000000000000000000000000000000',
    payload: {
      email: 'mismatch@example.com',
      displayName: 'Mismatch',
      role: 'user',
      enabled: true,
      addedByUid: 'admin-uid',
      addedByEmail: 'cdogkuro@gmail.com',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Immutable field tampering (mutating email / createdAt on update)',
    actor: 'admin',
    operation: 'update',
    path: 'allowed_users/ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
    payload: {
      email: 'tampered@example.com',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client timestamp forgery on access_requests create',
    actor: 'regularUser',
    operation: 'create',
    path: 'access_requests/regular-uid',
    payload: {
      uid: 'regular-uid',
      email: 'user@example.com',
      displayName: 'Regular User',
      note: 'Backdated request',
      status: 'pending',
      createdAt: '2020-01-01T00:00:00.000Z',
      updatedAt: '2020-01-01T00:00:00.000Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Self-approval state shortcutting on access_requests create',
    actor: 'regularUser',
    operation: 'create',
    path: 'access_requests/regular-uid',
    payload: {
      uid: 'regular-uid',
      email: 'user@example.com',
      displayName: 'Regular User',
      note: 'Approve myself',
      status: 'approved',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal state mutation after request rejected',
    actor: 'regularUser',
    operation: 'update',
    path: 'access_requests/regular-uid',
    payload: {
      note: 'Trying to overwrite rejected request',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Value poisoning with oversized note (>200 chars)',
    actor: 'regularUser',
    operation: 'update',
    path: 'access_requests/regular-uid',
    payload: {
      note: 'x'.repeat(500),
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 13,
    name: 'Non-admin authorized user write attempt on app_settings/version_info',
    actor: 'regularUser',
    operation: 'update',
    path: 'app_settings/version_info',
    payload: {
      currentVersion: 'v9.9.9',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 14,
    name: 'Unauthenticated read on app_settings/user_manual',
    actor: 'anonymous',
    operation: 'get',
    path: 'app_settings/user_manual',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 15,
    name: 'Shadow field injection on app_settings/version_info',
    actor: 'admin',
    operation: 'update',
    path: 'app_settings/version_info',
    payload: {
      currentVersion: 'v1.1.0',
      ghostFlag: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 16,
    name: 'Arbitrary document ID injection under app_settings',
    actor: 'admin',
    operation: 'create',
    path: 'app_settings/arbitrary_doc',
    payload: {
      title: 'Unauthorized singleton',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 17,
    name: 'Non-admin authorized user write attempt on app_settings/module_visibility',
    actor: 'regularUser',
    operation: 'update',
    path: 'app_settings/module_visibility',
    payload: {
      publishedModules: {
        seismic: true,
        wind: true,
        frame: true,
      },
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 18,
    name: 'Shadow key / non-boolean value poisoning on app_settings/module_visibility',
    actor: 'admin',
    operation: 'update',
    path: 'app_settings/module_visibility',
    payload: {
      publishedModules: {
        seismic: true,
        wind: 'yes',
        frame: true,
        unknownModule: true,
      },
    },
    expected: 'PERMISSION_DENIED',
  },
];
