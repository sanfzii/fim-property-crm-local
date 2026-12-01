# Pure PostgreSQL Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace all runtime Supabase dependencies with a pure PostgreSQL backend while preserving the existing CRM behavior, PostgreSQL business rules, authorization boundaries, and local private-document workflow.

**Architecture:** Next.js server code will use `pg` with parameterized SQL and a least-privilege runtime role. Local opaque sessions will live in `auth.users`/`auth.sessions`; the existing PostgreSQL RLS/RPC layer will receive the authenticated user through a transaction-local setting. Private files will live outside `public/` and be served only through an authenticated route.

**Tech Stack:** Next.js App Router 16, TypeScript, `pg`, PostgreSQL, Node `crypto.scrypt`, Zod, existing SQL functions/triggers/views/RLS, filesystem storage, `tsx` tests.

**Spec:** `docs/superpowers/specs/2026-11-25-pure-postgresql-backend-design.md`

## Global Constraints

- Runtime database access must use `pg` and parameterized SQL; browser code must never connect directly to PostgreSQL.
- `DATABASE_URL` is for a least-privilege runtime role; migrations and seeding use `DATABASE_ADMIN_URL`.
- Passwords use Node `crypto.scrypt` with random salts; only password hashes are stored.
- Session cookies contain opaque random tokens; only token hashes are stored in `auth.sessions`.
- Existing transactional RPCs remain PostgreSQL functions invoked atomically; they must not be decomposed into separate application updates.
- Private files remain outside `public/`; `STORAGE_ROOT` defaults to `.data/private-documents`.
- The unrelated existing modification in `src/app/(auth)/login/page.tsx` must be preserved.
- Completion requires `npm run test`, `npm run typecheck`, `npm run lint`, `npm run build`, and a PostgreSQL-local smoke test.

## Review Focus

- An invalid, expired, revoked, or malformed session cookie must fail closed and never expose protected data. Test in Task 3.
- A password hash must not be accepted as a plaintext password, and timing-sensitive comparisons must not leak account existence. Test in Task 2.
- A Sales user must not read or mutate another team's or another Sales owner's resource even when a valid UUID is supplied. Test in Tasks 4–6.
- A failed metadata write after a successful upload must remove the orphaned local file, and path traversal must be rejected. Test in Task 7.
- A rerun of the local seeder must be idempotent and must not create duplicate users, teams, or master data. Test in Task 8.

---

### Task 1: PostgreSQL connection, environment, and database execution boundary

**Files:**
- Create: `src/lib/db/types.ts`
- Create: `src/lib/db/pool.ts`
- Create: `src/lib/db/transaction.ts`
- Modify: `src/lib/env/client.ts`
- Modify: `src/lib/env/server.ts`
- Modify: `.env.example`
- Modify: `package.json`
- Test: `src/lib/env/server.test.ts`
- Test: `src/lib/db/transaction.test.ts`

**Interfaces:**
- Produces `DatabaseExecutor`, `getDbPool()`, `withTransaction<T>()`, and `withDatabaseUser<T>(userId, work)` for every later repository task.
- `DatabaseExecutor.query<T extends QueryResultRow>(text: string, values?: readonly unknown[]): Promise<QueryResult<T>>` is the only database call surface exposed to application modules.
- `withDatabaseUser<T>(userId: string, work: (db: DatabaseExecutor) => Promise<T>): Promise<T>` starts a transaction, sets the transaction-local authenticated user, runs `work`, and commits or rolls back.

- [ ] **Step 1: Write failing environment and transaction-boundary tests.**

  Add tests proving that `DATABASE_URL`, `DATABASE_ADMIN_URL`, `AUTH_COOKIE_NAME`, `AUTH_SESSION_TTL_SECONDS`, `STORAGE_ROOT`, and `CRON_SECRET` are parsed; missing database configuration fails with a named configuration error; and `withDatabaseUser()` executes `BEGIN`, sets the user context, invokes the callback, then commits while rolling back on errors.

- [ ] **Step 2: Run the focused tests and verify the expected failures.**

  Run: `npm test -- src/lib/env/server.test.ts src/lib/db/transaction.test.ts`

  Expected: FAIL because the local database modules and environment contract do not exist yet.

- [ ] **Step 3: Implement the pool and transaction boundary.**

  Use `pg.Pool`; keep the pool server-only; use `SELECT set_config('request.jwt.claim.sub', $1, true)` inside the transaction; reject empty or invalid UUID user IDs before opening a transaction; expose an explicit system transaction helper only for cron/seeder paths.

- [ ] **Step 4: Replace the Supabase environment schema.**

  Remove Supabase URL/key requirements from `src/lib/env/client.ts` and `src/lib/env/server.ts`; keep app URL, cron, KPR policy, and demo-login validation; add the local database/auth/storage variables with safe development defaults only where the existing behavior already has a default.

- [ ] **Step 5: Run the focused tests and typecheck.**

  Run: `npm test -- src/lib/env/server.test.ts src/lib/db/transaction.test.ts` and `npm run typecheck`

  Expected: PASS for the focused tests and no TypeScript errors.

- [ ] **Step 6: Commit the database foundation.**

  Commit message: `feat: add local postgres execution boundary`

### Task 2: Local auth schema, password hashing, and session repository

**Files:**
- Create: `database/bootstrap-local.sql`
- Create: `database/migrations/20260301000000_local_auth.sql`
- Create: `src/lib/auth/password.ts`
- Create: `src/lib/auth/session-repository.ts`
- Create: `src/lib/auth/auth-types.ts`
- Modify: `src/types/database.types.ts`
- Test: `src/lib/auth/password.test.ts`
- Test: `src/lib/auth/session-repository.test.ts`

**Interfaces:**
- Consumes `DatabaseExecutor` from Task 1.
- Produces `hashPassword(password)`, `verifyPassword(password, encodedHash)`, `createSession(db, userId)`, `findSession(db, rawToken)`, `revokeSession(db, rawToken)`, and `AUTH_COOKIE_NAME`/session types for Task 3.
- The encoded password format is versioned and contains algorithm parameters, salt, and derived key; the raw password and raw session token never enter SQL logs.

- [ ] **Step 1: Write failing password and session tests.**

  Test that two hashes of the same password differ, the correct password verifies, the wrong password and a malformed encoded hash fail, session lookup returns a user for a valid unexpired token, and expired/revoked tokens return `null`.

- [ ] **Step 2: Run the focused tests and verify the expected failures.**

  Run: `npm test -- src/lib/auth/password.test.ts src/lib/auth/session-repository.test.ts`

  Expected: FAIL because the auth modules and local tables do not exist yet.

- [ ] **Step 3: Add the local auth migration.**

  First add `database/bootstrap-local.sql` for pgAdmin4. It creates `anon`, `authenticated`, `service_role`, `fim_runtime`, and `fim_admin` roles with no-superuser attributes and grants `fim_runtime` membership in `authenticated` and `fim_admin` membership in `service_role`. Then create `auth.users`, `auth.sessions`, `auth.uid()`, and the required indexes/constraints in `database/migrations/20260301000000_local_auth.sql`, before the existing `profiles` migration; make `auth.uid()` return `NULL` for an absent or invalid request setting; keep password hash and session token hash columns private to the database.

- [ ] **Step 4: Implement scrypt password helpers.**

  Use Node `crypto.scrypt` with a random salt and `timingSafeEqual`; use a constant-time dummy verification path for a missing account at the auth service layer.

- [ ] **Step 5: Implement the session repository.**

  Hash opaque tokens with SHA-256 before storage, set an explicit expiry from `AUTH_SESSION_TTL_SECONDS`, update `last_seen_at` on valid lookup, and revoke by hash. All SQL must use placeholders.

- [ ] **Step 6: Run the focused tests and typecheck.**

  Run: `npm test -- src/lib/auth/password.test.ts src/lib/auth/session-repository.test.ts` and `npm run typecheck`

  Expected: PASS and no TypeScript errors.

- [ ] **Step 7: Commit local auth primitives.**

  Commit message: `feat: add local auth schema and session primitives`

### Task 3: Login, logout, auth guards, and request proxy

**Files:**
- Create: `src/lib/auth/server.ts`
- Create: `src/modules/identity/auth/local-auth.repository.ts`
- Modify: `src/modules/identity/auth/auth.action-core.ts`
- Modify: `src/modules/identity/auth/auth.actions.ts`
- Modify: `src/modules/identity/auth/auth.guards.ts`
- Modify: `src/proxy.ts`
- Modify: `src/modules/identity/profiles/profiles.service.ts`
- Modify: `src/modules/identity/auth/auth.actions.test.ts`
- Test: `src/lib/auth/server.test.ts`

**Interfaces:**
- Consumes local password/session modules from Task 2.
- Produces `getCurrentSession()`, `requireLocalAuthContext()`, `signInWithEmailPassword()`, and `signOutCurrentSession()` for pages/actions and guards.
- `requirePageAuth()` and `requireActionAuth()` retain their current public signatures and error/redirect behavior.

- [ ] **Step 1: Write failing auth-flow tests.**

  Test successful login creates a cookie-backed session and redirects to the requested safe path; wrong password, missing profile, inactive profile, mismatched demo role, expired session, and logout all return the existing user-facing behavior.

- [ ] **Step 2: Run the auth-flow tests and verify the expected failures.**

  Run: `npm test -- src/modules/identity/auth/auth.actions.test.ts src/lib/auth/server.test.ts`

  Expected: FAIL because the test dependencies still expect Supabase Auth and the local auth service is absent.

- [ ] **Step 3: Implement the local auth service and auth action dependency contract.**

  Replace `LoginSupabaseClient` with a small local auth dependency interface; read the profile through parameterized SQL; set/delete the HTTP-only cookie with secure/same-site options matching the current HTTPS behavior; preserve demo-role resolution and redirect sanitization.

- [ ] **Step 4: Replace the auth guard implementation.**

  Resolve the session cookie, validate it through `auth.sessions`, load `profiles` and active team membership, and retain the existing `AuthenticatedUserContext`, role checks, and redirect messages.

- [ ] **Step 5: Replace the Supabase proxy logic.**

  Remove `@supabase/ssr`; retain cron Bearer validation and public-route handling; perform only cookie-presence routing in proxy, leaving authoritative session validation to the server guard so the proxy remains compatible with the Next.js runtime.

- [ ] **Step 6: Run auth tests, typecheck, and lint.**

  Run: `npm test -- src/modules/identity/auth src/lib/auth` then `npm run typecheck` and `npm run lint`

  Expected: PASS; no Supabase auth import remains in the auth or proxy modules.

- [ ] **Step 7: Commit the local auth flow.**

  Commit message: `feat: replace supabase auth with local sessions`

### Task 4: Identity, catalog, analytics, and protected read models

**Files:**
- Create or modify: `src/modules/identity/teams/teams.service.ts`, `src/modules/identity/profiles/profiles.service.ts`
- Create or modify: `src/modules/catalog/catalog.service.ts`, `src/modules/catalog/pricing-promotions/pricing.orchestrator.ts`
- Create or modify: `src/modules/analytics/metrics.service.ts`
- Modify: `src/app/(protected)/layout.tsx`
- Modify: `src/app/(protected)/dashboard/page.tsx`
- Modify: `src/app/(protected)/catalog/page.tsx`
- Modify: `src/app/(protected)/reports/page.tsx`
- Modify: `src/app/(protected)/admin/teams/page.tsx`
- Modify: `src/app/(protected)/admin/users/page.tsx`
- Test: `src/modules/identity/teams/teams.service.test.ts`, `src/modules/catalog/catalog.service.test.ts`, `src/modules/analytics/metrics.service.test.ts`

**Interfaces:**
- Consumes `withDatabaseUser`, `DatabaseExecutor`, and `requirePageAuth` from Tasks 1 and 3.
- Produces the same service return shapes consumed by existing Server Components and Client Components; no page imports `src/lib/supabase/*` afterward.

- [ ] **Step 1: Inventory each direct Supabase read and write in the listed files.**

  For every `.from()`, `.rpc()`, nested relation, filter, ordering, pagination, and count, record the target SQL and returned shape before editing the file.

- [ ] **Step 2: Write failing tests `lists_active_team_memberships`, `returns_catalog_units_with_promotions`, `returns_dashboard_metrics`, and `denies_sales_access_to_another_team`.**

  Cover catalog unit availability, staff directory/team membership, dashboard aggregate counts, report metrics, admin user/team reads, and a Sales user attempting to access another team’s records.

- [ ] **Step 3: Implement explicit parameterized SQL repositories.**

  Replace Supabase query chains with focused SQL functions using `JOIN`, `COUNT`, `jsonb_agg`, and existing views where appropriate; wrap each user-scoped operation in `withDatabaseUser()` and preserve pagination/order semantics.

- [ ] **Step 4: Update pages and actions to consume the repositories.**

  Remove Supabase client creation from protected pages while preserving existing loading, empty, error, and UI data shapes. Preserve the user’s unrelated login-page modification.

- [ ] **Step 5: Run focused tests, typecheck, and lint.**

  Run the domain tests, `npm run typecheck`, and `npm run lint`.

  Expected: PASS and no `@supabase/*` imports in identity/catalog/analytics/protected read paths.

- [ ] **Step 6: Commit the read-model migration.**

  Commit message: `refactor: migrate identity catalog and analytics reads to postgres`

### Task 5: CRM, notifications, audit, and background jobs

**Files:**
- Modify: `src/modules/crm/leads/leads.service.ts`
- Modify: `src/modules/crm/site-visits/site-visits.service.ts`
- Modify: `src/modules/crm/activities-followup/activities.service.ts`
- Modify: `src/modules/crm/pipeline/pipeline.service.ts`
- Modify: `src/modules/crm/assignment-usecase/assignment.usecase.ts`
- Modify: `src/modules/crm/scoring-usecase/scoring.usecase.ts`
- Modify: `src/modules/notifications-engine/notifications.actions.ts`
- Modify: `src/modules/notifications-engine/reminder-sweep.orchestrator.ts`
- Modify: `src/modules/shared/audit/audit.sink.ts`
- Modify: `src/modules/shared/notifications/notification.sink.ts`
- Modify: `src/app/api/cron/system-sweep/route.ts`
- Test: CRM/notification/audit tests adjacent to each migrated module

**Interfaces:**
- Consumes explicit SQL and transaction helpers from Tasks 1 and 3.
- Produces the same action result and service return contracts as before; cron operations use a dedicated system transaction path and still require `CRON_SECRET`.

- [ ] **Step 1: Write failing tests for CRM ownership, notification deduplication, audit append-only behavior, and cron authorization.**
- [ ] **Step 2: Run the focused tests and verify failure for the missing local repositories.**
- [ ] **Step 3: Migrate CRM queries and mutations to parameterized SQL, preserving team/owner predicates and existing scoring/follow-up behavior.**
- [ ] **Step 4: Migrate notification and audit sinks, preserving deduplication keys and append-only constraints.**
- [ ] **Step 5: Migrate the cron route and sweep orchestrator to the system database context without bypassing the Bearer secret check.**
- [ ] **Step 6: Run focused tests, typecheck, and lint.**

  Expected: PASS with cron requests rejected without the correct Bearer secret.

- [ ] **Step 7: Commit `refactor: migrate crm notifications and audit to postgres`.**

### Task 6: Transactions, KPR, deals, and PostgreSQL RPC callers

**Files:**
- Modify: `src/modules/transactions/transactions.service.ts`
- Modify: `src/modules/transactions/transactions.actions.ts`
- Modify: `src/modules/transactions/documents/documents.actions.ts`
- Modify: `src/app/(protected)/bookings/page.tsx`
- Modify: `src/app/(protected)/bookings/[id]/page.tsx`
- Modify: `src/app/(protected)/payments/page.tsx`
- Modify: `src/app/(protected)/kpr/page.tsx`
- Modify: `src/app/(protected)/kpr/[id]/page.tsx`
- Modify: `src/app/(protected)/deals/page.tsx`
- Test: `src/modules/transactions/transactions.service.test.ts`, `src/modules/transactions/documents/documents.actions.test.ts`, and local PostgreSQL RPC smoke tests

**Interfaces:**
- Consumes `withDatabaseUser()` and `DatabaseExecutor` from Task 1 plus local auth context from Task 3.
- Produces the existing transaction/action result contracts and calls the existing PostgreSQL functions with `SELECT public.rpc_name(...)`.

- [ ] **Step 1: Write failing tests for each RPC caller and transaction read path.**

  Cover booking creation, payment verification, KPR stage/approval/cancellation/disbursement, deal transition, booking/deal cancellation, document reads, row-locking error translation, and ownership denial.

- [ ] **Step 2: Run the focused transaction tests and verify expected failures.**
- [ ] **Step 3: Replace direct `.rpc()` calls with parameterized `SELECT public.rpc_*` calls inside `withDatabaseUser()`.**
- [ ] **Step 4: Replace transaction/KPR/deal Supabase relation reads and updates with explicit SQL while preserving current response shapes.**
- [ ] **Step 5: Keep multi-table business operations inside the existing PostgreSQL RPCs; do not reimplement their logic in TypeScript.**
- [ ] **Step 6: Run transaction tests, typecheck, lint, and a local PostgreSQL RPC smoke test.**

  Expected: RPC calls execute under the authenticated database role and preserve business error codes.

- [ ] **Step 7: Commit `refactor: migrate transactional services to postgres`.**

### Task 7: Local private document storage and secure file route

**Files:**
- Create: `src/app/api/private-documents/[...path]/route.ts`
- Create: `src/lib/storage/local-storage.ts`
- Create: `src/lib/storage/signed-url.ts`
- Modify: `src/modules/shared/storage/storage.service.ts`
- Modify: `src/modules/transactions/documents/documents.actions.ts`
- Modify: `src/components/transactions/DocumentPreviewModal.tsx`
- Modify: `src/components/transactions/DownloadDocumentButton.tsx`
- Modify: `.gitignore`
- Test: `src/lib/storage/local-storage.test.ts`
- Test: `src/lib/storage/signed-url.test.ts`

**Interfaces:**
- Consumes local auth context and storage environment from Tasks 1 and 3.
- Produces the existing `UploadedStorageObject` and signed URL return shape; signed URLs point to the local route and expire after `SIGNED_URL_EXPIRES_IN_SECONDS`.

- [ ] **Step 1: Write failing tests for path traversal, magic-byte/file validation, upload, signed URL expiry, authorized download, and rollback cleanup.**
- [ ] **Step 2: Run the focused storage tests and verify expected failures.**
- [ ] **Step 3: Implement safe local filesystem upload/delete and HMAC signed URL helpers under `STORAGE_ROOT`.**
- [ ] **Step 4: Replace Supabase Storage calls in `PrivateStorageService` and preserve compensating cleanup behavior.**
- [ ] **Step 5: Implement the authenticated streaming route; validate the token, current session, file path, and resource authorization before reading bytes.**
- [ ] **Step 6: Update preview/download consumers.**
- [ ] **Step 7: Run storage tests, typecheck, and lint.**
- [ ] **Step 8: Commit `feat: add local private document storage`.**

### Task 8: Local idempotent seeder and migration command

**Files:**
- Create: `scripts/migrate-local.ts`
- Create: `scripts/seed-local.ts`
- Create: `database/migrations/` as the canonical migration directory
- Modify: `scripts/seed-master.ts` or replace it with a local implementation while preserving its data payloads
- Modify: `package.json`
- Modify: `.env.example`
- Test: `scripts/seed-local.test.ts`

**Interfaces:**
- Consumes `DATABASE_ADMIN_URL`, local password hashing, and the ordered SQL migration directory.
- Produces `npm run db:migrate` and `npm run db:seed:local`; both commands are safe to rerun against a local database.

- [ ] **Step 1: Write failing seeder tests for user/profile linkage, duplicate-safe upserts, and two consecutive runs producing stable counts.**
- [ ] **Step 2: Run the focused seeder tests and verify expected failures.**
- [ ] **Step 3: Move the existing ten `supabase/migrations/*.sql` files verbatim into `database/migrations/`, add `20260301000000_local_auth.sql` as the first migration, and keep the original numeric ordering for the remaining files.**
- [ ] **Step 4: Implement ordered migration execution with an explicit migration history table and transaction per migration file.**
- [ ] **Step 5: Convert auth/account seeding to local `auth.users` inserts with scrypt hashes, then preserve existing master/CRM/transaction payloads using parameterized `pg` operations.**
- [ ] **Step 6: Add package scripts and document required local database roles.**
- [ ] **Step 7: Run migration and seed twice against PostgreSQL, assert stable counts, and commit `feat: add local postgres migration and seeder`.**

### Task 9: Remove Supabase runtime dependencies and document pgAdmin4 setup

**Files:**
- Delete: `src/lib/supabase/client.ts`, `src/lib/supabase/server.ts`, `src/lib/supabase/admin.ts` after all imports are removed
- Delete: `supabase/config.toml` and the `supabase` CLI dependency/scripts after migrations are moved
- Modify: every remaining file reported by `rg -n "@supabase|createSupabase|NEXT_PUBLIC_SUPABASE|SUPABASE_SERVICE_ROLE" src scripts package.json .env.example`
- Modify: `README.md`
- Create: `docs/local-postgresql-pgadmin4.md`
- Modify: `package.json`, `package-lock.json`
- Test: full existing suite plus local smoke-test checklist

**Interfaces:**
- Consumes all migrated modules from Tasks 1–8.
- Produces a repository with no runtime Supabase dependency and a repeatable pgAdmin4 setup guide.

- [ ] **Step 1: Write a failing verification test/script that reports any Supabase runtime import or environment key.**
- [ ] **Step 2: Run the verification and record every remaining reference before deleting anything.**
- [ ] **Step 3: Remove Supabase packages/scripts/config only after all references are migrated; keep the SQL content under `database/migrations/` and remove the obsolete `supabase/` directory.**
- [ ] **Step 4: Write the pgAdmin4 guide with database creation, role grants, ordered migration execution, `.env.local`, storage folder permissions, seeding, startup, and troubleshooting commands.**
- [ ] **Step 5: Run `npm run test`, `npm run typecheck`, `npm run lint`, `npm run build`, and the complete local PostgreSQL smoke test.**
- [ ] **Step 6: Commit `refactor: remove supabase runtime dependencies`.**

### Task 10: Final review and handoff

**Files:**
- Review: all files changed by Tasks 1–9
- Update if needed: `docs/superpowers/specs/2026-11-25-pure-postgresql-backend-design.md`, `docs/local-postgresql-pgadmin4.md`

- [ ] **Step 1: Run `git diff --check` and inspect the complete diff for accidental changes to the unrelated login page modification.**
- [ ] **Step 2: Run the full verification commands again from a clean local database.**
- [ ] **Step 3: Confirm the acceptance criteria from the design document one by one, including session invalidation, ownership isolation, RPC atomicity, storage rollback, and idempotent seeding.**
- [ ] **Step 4: Record any known limitations, especially that this phase does not migrate existing Supabase Cloud data automatically.**
