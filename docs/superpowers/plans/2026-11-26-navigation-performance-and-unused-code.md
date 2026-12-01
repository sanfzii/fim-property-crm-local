# Navigation Performance and Unused Code Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make authenticated page navigation feel faster and remove only code/dependencies proven to be unused, without changing CRM behavior or authorization.

**Architecture:** Keep Next.js App Router and Server Components as the default. Share one intent-prefetch coordinator across the protected app shell so Sidebar and Topbar cannot prefetch the same route independently, then use static reference/build evidence before deleting anything. Measure before and after with a production build and local Lighthouse.

**Tech Stack:** Next.js 16.4.6, React 19.3.0, TypeScript, Tailwind CSS 4, `next/navigation`, Node test runner via `tsx`, ESLint, Lighthouse.

**Spec:** `docs/superpowers/specs/2026-11-26-navigation-performance-and-unused-code-design.md`

## Global Constraints

- Do not remove CRM, transaction, audit, notification, authentication, or role-specific features.
- Do not enable eager prefetching for every route on initial load.
- Do not change database policy, auth, RLS, or Server Action contracts.
- Do not add a heavy dependency just for optimization.
- Every deleted file/import/dependency must have no valid runtime, test, build, or documented compatibility reference.
- Preserve unrelated local work already present in the working tree.

## Review Focus

- Repeated intent events from Sidebar and Topbar must produce one prefetch request per route: covered by the shared-prefetch unit test in Task 2.
- The current route must not trigger a pointless self-prefetch: covered by the coordinator test in Task 2.
- Role-filtered navigation must remain unchanged for Admin, Supervisor, and Sales: covered by the final production build and manual route smoke check in Task 4.
- Removing a compatibility script or legacy migration must not break documented commands: covered by the reference audit in Task 3.
- Local Lighthouse/tooling failure must not be mistaken for an application regression: covered by the baseline/final evidence collection in Task 1 and Task 4.

### Task 1: Establish measurement baseline

**Files:**
- Modify: `.gitignore` (add generated `.pagespeed/` reports)
- Read-only measurement: `package.json`, `next.config.ts`, protected app shell, Lighthouse output

**Interfaces:**
- Produces: baseline production-build result, Lighthouse scores/metrics where the local Lighthouse runner is available, and a list of observed warnings/audits for later comparison.

- [ ] **Step 1: Record the production baseline**

Run:

```powershell
npm.cmd run build
```

Record whether the build passes, the route table, and any warnings. Do not change source code in this step.

- [ ] **Step 2: Make generated Lighthouse reports untracked**

Add `/.pagespeed/` to `.gitignore`. This only ignores generated measurement artifacts and does not affect runtime.

- [ ] **Step 3: Run local Lighthouse against the production server**

Start the already-built app with `npm.cmd run start -- -p 3100`, then run the skill's Lighthouse command. If the skill script cannot spawn `npx` on Windows, use the equivalent `npx.cmd` invocation or the locally available Lighthouse executable and record the limitation rather than changing application code to game the score.

Expected: baseline output for mobile and desktop, or an explicit tooling blocker with the build result preserved.

- [ ] **Step 4: Inspect the baseline bundle and navigation path**

Review `.next/static/chunks`, the protected layout, `AppShell`, `AppSidebar`, `AppTopbar`, and current intent-prefetch tests. Identify whether the main measurable issue is duplicate prefetch, hydration, route payload, or server response time.

### Task 2: Share intent-prefetch coordination across the app shell

**Files:**
- Modify: `src/lib/navigation/intent-prefetch.test.ts`
- Modify: `src/components/layout/AppShell.tsx`
- Modify: `src/components/layout/AppSidebar.tsx`
- Modify: `src/components/layout/AppTopbar.tsx`

**Interfaces:**
- Consumes: existing `createIntentPrefetcher` and `createIntentPrefetchHandlers` from `src/lib/navigation/intent-prefetch.ts`.
- Produces: `AppShell` owns one `prefetchRoute: (href: string) => void` coordinator and passes it to both navigation surfaces.

- [ ] **Step 1: Write the failing deduplication test**

Add a test that creates one prefetch coordinator, attaches intent handlers for the same route as two separate navigation surfaces, fires their pointer/focus events, and asserts the route appears exactly once in the recorded prefetch list. Add a test that records the intended behavior for a self-route if the baseline confirms it is passed into the coordinator.

- [ ] **Step 2: Run the focused test and verify the new assertion fails**

Run:

```powershell
npm.cmd test -- src/lib/navigation/intent-prefetch.test.ts
```

Expected: the new shared-surface assertion fails before the shell is changed, or the test demonstrates the current helper contract that the implementation must preserve.

- [ ] **Step 3: Move ownership of the coordinator to `AppShell`**

In `AppShell`, call `useRouter()` once, create one memoized `createIntentPrefetcher` instance, and pass its callback to `AppSidebar` and `AppTopbar`. Add the exact prop `prefetchRoute: (href: string) => void` to both prop interfaces. Remove each child component's local `useRouter()` and local prefetcher construction. Keep all existing `Link` `prefetch={false}` and intent handlers.

- [ ] **Step 4: Run the focused test and verify it passes**

Run:

```powershell
npm.cmd test -- src/lib/navigation/intent-prefetch.test.ts
```

Expected: PASS, with existing helper tests unchanged except for the new shared-coordinator coverage.

### Task 3: Perform conservative unused-code and dependency cleanup

**Files:**
- Inspect: `src`, `scripts`, `public`, `supabase`, `database`, `package.json`, `package-lock.json`, `README.md`, and `docs`
- Modify/Delete: only files confirmed unused by the audit

**Interfaces:**
- Consumes: all runtime/test/build/documentation references in the repository.
- Produces: a smaller or unchanged source/dependency graph with an explicit audit record; compatibility aliases such as `scripts/seed-master.ts` remain if documented or intentionally retained.

- [ ] **Step 1: Build the reference inventory**

Use `rg --files` and `rg` to trace every candidate file and package. Treat Next route files, migration SQL, seed scripts, compatibility wrappers, and files loaded by configuration as entry points even if they have few importers.

- [ ] **Step 2: Run static checks for unused locals/imports**

Run:

```powershell
npm.cmd run lint
```

Use reported unused imports/locals as cleanup candidates. Do not delete a public export or a route solely because a simple basename search finds one reference.

- [ ] **Step 3: Remove only proven dead code**

For each candidate, first add or update a focused test if behavior is involved, then remove the unused import/file/dependency with `apply_patch`. Update `package-lock.json` only when an actual package dependency is removed. If no file or dependency meets the proof threshold, make no speculative deletion and record that result in the final report.

- [ ] **Step 4: Re-run build and checks after cleanup**

Run:

```powershell
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run build
```

Expected: all commands pass; no route, auth, or storage build error appears.

### Task 4: Re-measure and verify navigation behavior

**Files:**
- Modify: none unless a measured regression requires a focused fix
- Read: `.pagespeed/` reports, build output, git diff, route files

**Interfaces:**
- Consumes: the changed shell and cleanup from Tasks 2–3.
- Produces: before/after performance report and verified handoff.

- [ ] **Step 1: Rebuild and start the production server**

Run the production build and start command again. Confirm the server serves `/login` and redirects unauthenticated protected routes as before.

- [ ] **Step 2: Re-run Lighthouse**

Run mobile and desktop local Lighthouse against the production server. Compare Performance, Accessibility, Best Practices, SEO, FCP, LCP, TBT, CLS, and Speed Index with the baseline. Do not claim a score improvement if the runner could not produce comparable output.

- [ ] **Step 3: Verify the navigation/auth smoke path**

With the local seeded demo account, verify login, Dashboard → Leads, Leads → detail, Dashboard → Catalog, and a role-restricted admin route. Confirm the shell still shows the correct role-specific menu and that clicking a menu does not issue duplicate prefetches in the browser network log when observable.

- [ ] **Step 4: Inspect the final diff and report limitations**

Run `git diff --check` and `git status --short`. Preserve unrelated user changes. Report any remaining Lighthouse or build warnings, especially issues caused by PostgreSQL latency, filesystem tracing, or local tooling rather than page code.
