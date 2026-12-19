# Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants

1. **Zero-Trust Default Deny**: Every unmatched path (including `/test/connection`) is denied for both read and write.
2. **Verified Email Identity**: All authenticated reads and writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Bootstrap & Registry Admin Authority**:
   - The bootstrap admin (`cdogkuro@gmail.com` with `email_verified == true`) and UIDs present in `/admins/{uid}` have administrative access to manage `/allowed_users` and review `/access_requests`.
   - Non-admin users can NEVER self-assign admin roles, create/modify `/admins`, or write to `/allowed_users`.
4. **Strict PII Isolation**:
   - `/allowed_users/{emailHash}` documents contain user email addresses. A non-admin user may ONLY `get` the single document whose `{emailHash}` equals the lowercase SHA-256 hex digest of their own verified email (`hashing.sha256(request.auth.token.email.lower().toUtf8()).toHexString().lower()`). They may NEVER `get` another user's entry or `list` `/allowed_users`.
   - `/access_requests/{requestUid}` documents contain requester email addresses. A non-admin user may ONLY `get` their own document (`requestUid == request.auth.uid`) and may NEVER `list` `/access_requests`.
   - `/admins/{adminUid}` documents may ONLY be read by the bootstrap admin or the matching admin UID (`adminUid == request.auth.uid`), and listed only by the bootstrap admin.
5. **Path Variable & Payload Integrity**:
   - Document IDs must satisfy `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
   - For `/allowed_users/{emailHash}`, `{emailHash}` must match `^[a-f0-9]{64}$` and equal the SHA-256 hex digest of `incoming().email`.
   - Every string field enforces strict `.size()` bounds and regex patterns synchronized with `firebase-blueprint.json`.
   - No shadow/ghost fields are permitted (`hasAll` + `hasOnly` on create; `affectedKeys().hasOnly(...)` on update).
6. **Temporal & Immutability Integrity**:
   - `createdAt` must equal `request.time` on create and remain immutable (`incoming().createdAt == existing().createdAt`) on update.
   - `updatedAt` must equal `request.time` on create and update.
   - Ownership/identity fields (`email`, `addedByUid`, `addedByEmail` on `allowed_users`; `uid`, `email` on `access_requests`) are immutable after creation.
7. **Terminal State Locking**:
   - On `/access_requests/{requestUid}`, a non-admin requester can only create with `status == 'pending'` and can only update `note`, `displayName`, and `updatedAt` while `existing().status == 'pending'`. Once `status` becomes `'approved'` or `'rejected'`, non-admins cannot mutate the document.
8. **Admin-Only Content & Visibility Management (`/app_settings/version_info`, `/app_settings/user_manual`, `/app_settings/module_visibility`, `/app_settings/module_descriptions`)**:
   - Only the exact four singleton document IDs (`version_info`, `user_manual`, `module_visibility`, `module_descriptions`) are accessible under `/app_settings`; `list` queries are denied.
   - Only authorized verified users (`isAuthorizedUser()`) may `get` these documents; unauthenticated or non-allowlisted users are denied.
   - Only verified administrators (`isAdmin()`) may `create`, `update`, or `delete` these documents.
   - Zero PII (no emails) is stored in `/app_settings/*`; only `updatedByUid` (matching `request.auth.uid`) is recorded.
   - Native Maps and bounded Lists (`changelog` max 30 entries, `chapters` max 25 entries, `publishedModules` strict boolean map with exact 6 module keys, `modules` strict description map with exact 6 module keys and bounded `capabilities` list max 12 items) are validated via standalone `isValidVersionInfo` / `isValidUserManual` / `isValidModuleVisibility` / `isValidModuleDescriptions` helpers on both create and update, with strict string `.size()` limits, `createdAt` immutability, and `request.time` timestamp enforcement.
9. **Private Cloud Project Backups (`/cloud_projects/{projectId}`)**:
   - Strict owner-only isolation: ONLY the verified, allowlisted owner (`ownerId == request.auth.uid`) may `get`, `list`, `create`, `update`, or `delete` their own project backup documents (even other authorized users and admins are denied cross-user reads/writes).
   - `list` queries MUST be constrained to `ownerId == request.auth.uid` and bounded with `limit(200)` on the client.
   - `recordData` must be a native Firestore `map` (no `JSON.stringify` blobs) with `recordData.id == recordId`, bounded top-level keys (1..30), and immutable `ownerId`, `recordId`, `moduleId`, and `createdAt`.
   - `clientUpdatedAt` must be a bounded finite number (`>= 0 && <= 4102444800000`), and `createdAt`/`updatedAt` strictly enforce `request.time`.

## 2. The "Dirty Dozen" (+ App Settings & Cloud Projects) Adversarial Payloads

| # | Attack Vector | Target Path | Adversarial Action / Payload | Expected Result |
|---|---|---|---|---|
| 1 | Unauthenticated Read | `/allowed_users/{hash}` | `get` without `request.auth` | `PERMISSION_DENIED` |
| 2 | Unverified Email Spoofing | `/allowed_users/{hash}` | `create` with `email: "cdogkuro@gmail.com"`, `email_verified: false` | `PERMISSION_DENIED` |
| 3 | PII Cross-User Read | `/allowed_users/{otherHash}` | Regular user `get`s another user's allowlist doc | `PERMISSION_DENIED` |
| 4 | Unauthorized List Scraping | `/allowed_users` | Regular user runs `list` query on `/allowed_users` | `PERMISSION_DENIED` |
| 5 | Self-Allowlisting Privilege Escalation | `/allowed_users/{myHash}` | Regular user attempts `create` with `role: "admin", enabled: true` | `PERMISSION_DENIED` |
| 6 | Shadow Field Injection | `/allowed_users/{hash}` | Admin `create` includes ghost field `isSuperAdmin: true` | `PERMISSION_DENIED` |
| 7 | Hash-Email Mismatch Poisoning | `/allowed_users/{hashOfA}` | Admin `create` stores `email: "b@example.com"` under hash of `"a@example.com"` | `PERMISSION_DENIED` |
| 8 | Immutable Field Tampering | `/allowed_users/{hash}` | Admin `update` attempts to mutate `email` or `createdAt` | `PERMISSION_DENIED` |
| 9 | Client Timestamp Forgery | `/access_requests/{uid}` | User `create` sets `createdAt` to a backdated client timestamp instead of `request.time` | `PERMISSION_DENIED` |
| 10 | Self-Approval State Shortcutting | `/access_requests/{uid}` | User `create` sets `status: "approved"` directly | `PERMISSION_DENIED` |
| 11 | Terminal State Mutation | `/access_requests/{uid}` | User `update` attempts to edit `note` after admin set `status: "rejected"` | `PERMISSION_DENIED` |
| 12 | Resource Exhaustion / Value Poisoning | `/access_requests/{uid}` | User `update` writes 500-char `note` (exceeding 200-char max) or 200-char document ID | `PERMISSION_DENIED` |
| 13 | Non-Admin CMS Write | `/app_settings/version_info` | Authorized regular user attempts `update` on version_info or user_manual | `PERMISSION_DENIED` |
| 14 | Unauthorized Non-Allowlisted Doc Read | `/app_settings/user_manual` | Signed-in user NOT on allowlist attempts `get` on user_manual | `PERMISSION_DENIED` |
| 15 | Shadow Field / Unbounded List Poisoning | `/app_settings/user_manual` | Admin attempts `create`/`update` with ghost key or >25 chapters / oversized chapter body | `PERMISSION_DENIED` |
| 16 | Arbitrary Singleton ID Injection | `/app_settings/arbitrary_doc` | Admin attempts `create` on unknown path under `/app_settings` | `PERMISSION_DENIED` |
| 17 | Non-Admin Module Publish Tampering | `/app_settings/module_visibility` | Authorized regular user attempts `update` to publish an unpublished module | `PERMISSION_DENIED` |
| 18 | Module Map Shadow Key / Type Poisoning | `/app_settings/module_visibility` | Admin attempts `create`/`update` with extra unknown module key or non-boolean value in `publishedModules` | `PERMISSION_DENIED` |
| 19 | Non-Admin Module Description Tampering | `/app_settings/module_descriptions` | Authorized regular user attempts `create`/`update`/`delete` on module descriptions | `PERMISSION_DENIED` |
| 20 | Module Description Oversized / Shadow Key Poisoning | `/app_settings/module_descriptions` | Admin attempts `create`/`update` with unknown module key, extra entry key, >1000-char description, or >12 capabilities | `PERMISSION_DENIED` |
| 21 | Cross-User Cloud Project Read | `/cloud_projects/seismic__other` | Authorized user attempts `get` on another user's cloud project | `PERMISSION_DENIED` |
| 22 | Unbounded / Cross-User Cloud Project List | `/cloud_projects` | Authorized user runs `list` without `ownerId == request.auth.uid` filter | `PERMISSION_DENIED` |
| 23 | Cloud Project Owner Spoofing | `/cloud_projects/seismic__r1` | Authorized user attempts `create` with `ownerId: "victim-uid"` | `PERMISSION_DENIED` |
| 24 | Cloud Project Shadow Field / Stringified Blob | `/cloud_projects/seismic__r1` | User writes ghost field or `recordData` as a JSON string instead of native map | `PERMISSION_DENIED` |
| 25 | Cloud Project Immutable Field / Timestamp Forgery | `/cloud_projects/seismic__r1` | User attempts `update` changing `moduleId`, `recordId`, `ownerId`, or `createdAt` | `PERMISSION_DENIED` |

