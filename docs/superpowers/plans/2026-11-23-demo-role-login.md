# Demo Role Login Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a safe demo-login mode where users choose Admin, Supervisor, or Sales and enter one shared demo password, while preserving ordinary email/password login and server-side role verification.

**Architecture:** The client submits only a validated demo role and password. A server-only environment mapping resolves that role to one existing seeded email, then the existing Supabase password flow authenticates it. After authentication, the server compares the selected demo role with `profiles.system_role` and signs out on mismatch; the browser never controls the granted role.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Zod, Supabase SSR, Node test runner through `tsx`.

**Spec:** `docs/superpowers/specs/2026-11-23-demo-role-login-design.md`

## Global Constraints

- The three demo roles are exactly `ADMIN`, `SUPERVISOR`, and `SALES`.
- Demo login is enabled by default in non-production and disabled by default when `NODE_ENV=production`.
- Demo email defaults match the primary seed accounts: `ichsan.admin@fimproperty.local`, `muzayin.spv@fimproperty.local`, and `fariz.sales@fimproperty.local`.
- The shared password is entered by the user and is never hard-coded in application login code.
- `profiles.system_role` and `profiles.is_active` remain the server-side source of truth.
- Existing email/password login remains available through an explicit toggle on the login page.

## Review Focus

- Demo login disabled: the UI hides demo controls and a direct `demoRole` submission is rejected by the server — covered in Task 2 tests.
- Unknown or empty role: the server rejects it instead of falling back to an arbitrary account — covered in Task 1 tests.
- Role/profile mismatch: the session is signed out and login returns an error — covered in Task 2 tests/helper assertions.
- Inactive selected account: existing inactive-profile rejection remains unchanged — covered by the existing auth flow and Task 2 regression checks.
- Regular email login: selecting the regular mode still submits the typed email and password — covered in Task 2 schema tests and Task 3 verification.

### Task 1: Add the pure demo-role mapping contract and tests

**Files:**
- Create: `src/modules/identity/auth/demo-login.ts`
- Create: `src/modules/identity/auth/demo-login.test.ts`
- Modify: `package.json`
- Modify: `package-lock.json`

**Interfaces:**
- Produces `DemoLoginRole`, `DemoLoginEmails`, `isDemoLoginRole(value: unknown): value is DemoLoginRole`, `resolveDemoLoginEmail(role: unknown, emails: DemoLoginEmails): string | null`, and `demoRoleMatchesProfile(selectedRole: DemoLoginRole, profileRole: string): boolean`.

- [ ] **Step 1: Add the test runner dependency and script**

  Add `tsx` as a dev dependency and a `test` script using `tsx --test` so the existing TypeScript tests and new auth tests can run without changing production behavior.

- [ ] **Step 2: Write failing tests in `demo-login.test.ts`**

  Use `node:test` and `node:assert/strict` to assert that each of the three roles resolves to its configured email, an unknown/empty role resolves to `null`, and `demoRoleMatchesProfile` returns true only for the matching profile role.

- [ ] **Step 3: Run the focused test and verify it fails for the missing module**

  Run: `npm test -- src/modules/identity/auth/demo-login.test.ts`

  Expected: FAIL because `demo-login.ts` and its exported functions do not exist yet.

- [ ] **Step 4: Implement the pure mapping helpers**

  Define the exact role union from `SystemRole`, use an explicit role list for runtime validation, and resolve only keys present in `DemoLoginEmails`; do not read environment variables in this pure module.

- [ ] **Step 5: Run the focused test and verify it passes**

  Run: `npm test -- src/modules/identity/auth/demo-login.test.ts`

  Expected: PASS with all mapping and mismatch cases green.

- [ ] **Step 6: Commit the mapping contract**

  ```bash
  git add package.json package-lock.json src/modules/identity/auth/demo-login.ts src/modules/identity/auth/demo-login.test.ts
  git commit -m "test: add demo role login contract"
  ```

### Task 2: Wire server configuration, schema validation, and Supabase authentication

**Files:**
- Modify: `src/lib/env/server.ts`
- Modify: `src/modules/identity/auth/auth.schemas.ts`
- Modify: `src/modules/identity/auth/auth.actions.ts`
- Create: `src/modules/identity/auth/auth.schemas.test.ts`
- Modify: `.env.example`

**Interfaces:**
- Consumes the pure helpers from Task 1.
- Produces server environment fields `DEMO_LOGIN_ENABLED`, `DEMO_ADMIN_EMAIL`, `DEMO_SUPERVISOR_EMAIL`, and `DEMO_SALES_EMAIL`, plus parsed login input with optional `email` and optional `demoRole` where exactly one identity method is required.

- [ ] **Step 1: Write failing schema tests**

  Assert that demo input `{ demoRole: 'ADMIN', password: 'FimDemo2026!' }` parses, regular input `{ email: 'staff@example.com', password: 'secret123' }` parses, empty identity input fails, and an unknown role fails.

- [ ] **Step 2: Run the focused schema test and verify it fails**

  Run: `npm test -- src/modules/identity/auth/auth.schemas.test.ts`

  Expected: FAIL because `demoRole` is not currently part of `loginFormSchema`.

- [ ] **Step 3: Add environment validation and role-aware input schema**

  In `server.ts`, parse the boolean flag as the strings `true`/`false`, defaulting to enabled outside production and disabled in production, and provide the three seed email defaults. In `auth.schemas.ts`, add `DemoLoginRole` validation and a refinement that requires either a non-empty email or a valid demo role.

- [ ] **Step 4: Update the server action**

  Read `demoRole` from `FormData`. If demo login is disabled, reject the request. Otherwise resolve the selected role to the configured server-side email and pass only that resolved email to `signInWithPassword`. After loading the profile, use `demoRoleMatchesProfile`; on mismatch call `signOut()` and return an error without redirecting. Keep the existing active-profile and redirect handling intact.

- [ ] **Step 5: Run schema and type checks**

  Run: `npm test -- src/modules/identity/auth/auth.schemas.test.ts` and `npm run typecheck`

  Expected: all focused tests pass and TypeScript reports no errors.

- [ ] **Step 6: Commit the server auth wiring**

  ```bash
  git add .env.example src/lib/env/server.ts src/modules/identity/auth/auth.schemas.ts src/modules/identity/auth/auth.actions.ts src/modules/identity/auth/auth.schemas.test.ts
  git commit -m "feat: support server-side demo role login"
  ```

### Task 3: Build the role-choice login experience

**Files:**
- Modify: `src/app/(auth)/login/page.tsx`
- Modify: `src/components/auth/LoginForm.tsx`

**Interfaces:**
- Consumes `enableDemoLogin` from the server page and the `demoRole` field expected by the server action.
- Produces accessible role choices, a demo/regular-login toggle, and a single shared password field in demo mode.

- [ ] **Step 1: Implement the demo-mode UI**

  Add an `enableDemoLogin` prop, default demo mode when enabled, three buttons in a labeled `radiogroup` using `role="radio"`/`aria-checked`, a hidden `demoRole` input, and a visible password field. Require a role selection before submit and preserve the existing alert and pending state.

- [ ] **Step 2: Preserve regular login mode**

  Add a clearly labeled button to switch to email login. In that mode render the existing email field and omit the demo role field; add a button to return to demo role selection when demo login is enabled.

- [ ] **Step 3: Pass the server feature flag from the page**

  Read the validated server environment in the login page and pass `enableDemoLogin` to `LoginForm`. The flag is authoritative for rendering only; the server action remains authoritative for access.

- [ ] **Step 4: Run lint and type checks**

  Run: `npm run typecheck` and `npm run lint`

  Expected: both commands pass with no new warnings.

- [ ] **Step 5: Commit the login UI**

  ```bash
  git add "src/app/(auth)/login/page.tsx" src/components/auth/LoginForm.tsx
  git commit -m "feat: add demo role selection login UI"
  ```

### Task 4: Full verification and handoff

**Files:**
- No new source files; review all files from Tasks 1–3.

- [ ] **Step 1: Run the auth tests**

  Run: `npm test`

  Expected: existing utility tests and all new auth tests pass.

- [ ] **Step 2: Run project validation**

  Run: `npm run typecheck`, `npm run lint`, and `npm run build`

  Expected: all pass and the build includes `/login` without server environment errors.

- [ ] **Step 3: Perform a local browser smoke test**

  With `DEMO_LOGIN_ENABLED=true` and seeded accounts, verify each role button accepts the shared seed password and lands on the matching role dashboard; verify regular email login still works; verify an invalid password shows the existing alert.

- [ ] **Step 4: Review the final diff and status**

  Run: `git diff --check` and `git status --short`

  Expected: no whitespace errors and only intended files changed.

- [ ] **Step 5: Commit the verified implementation**

  ```bash
  git add .
  git commit -m "test: verify demo role login flow"
  ```
