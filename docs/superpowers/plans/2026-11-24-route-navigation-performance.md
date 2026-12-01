# Route Navigation Performance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mempercepat navigasi antar route protected dengan memulai prefetch pada pointer intent, termasuk klik/tap langsung, tanpa prefetch massal.

**Architecture:** Helper murni `createIntentPrefetcher` menyimpan `href` yang sudah diprefetch dan mencegah request duplikat. `AppSidebar` dan `AppTopbar` membuat satu helper per instance komponen lalu memakainya dari `onPointerEnter`, `onFocus`, dan `onPointerDown`; `prefetch={false}` tetap dipertahankan.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Node test runner melalui `tsx --test`.

**Spec:** `docs/superpowers/specs/2026-11-24-route-navigation-performance-design.md`

## Global Constraints

- Jangan mengubah autentikasi, query Supabase, payload halaman, atau kebijakan cache server.
- Jangan mengaktifkan prefetch otomatis untuk seluruh menu.
- Jangan menambah dependency baru.
- Pertahankan perilaku role-based navigation dan mobile drawer.

## Review Focus

- Event hover/focus/pointerdown yang sama tidak boleh memicu prefetch route lebih dari sekali; dipastikan oleh unit test helper.
- Pointer touch harus memulai prefetch sebelum navigasi; dipastikan oleh pemeriksaan integrasi prop event dan typecheck/build.
- Link yang tersembunyi berdasarkan role tidak boleh berubah menjadi terlihat atau ikut diprefetch; dipastikan oleh test/build existing dan review diff AppSidebar.
- Penutupan mobile drawer setelah navigasi harus tetap berjalan; dipastikan oleh smoke check navigasi dan review diff.
- Prefetch callback yang gagal tidak boleh menghentikan handler klik; helper tidak menunggu hasil callback dan verifikasi build memastikan tipe tetap kompatibel.

---

### Task 1: Intent prefetch helper

**Files:**
- Create: `src/lib/navigation/intent-prefetch.ts`
- Test: `src/lib/navigation/intent-prefetch.test.ts`

**Interfaces:**
- Produces: `createIntentPrefetcher(prefetch: (href: string) => void): (href: string) => void`

- [x] **Step 1: Write the failing test**

  Add a Node test named `prefetches each route only once across repeated intent events` that calls the returned callback with `/leads`, `/leads`, and `/catalog`, then asserts the injected callback received exactly `['/leads', '/catalog']`.

- [x] **Step 2: Run test to verify it fails**

  Run: `npm.cmd test -- src/lib/navigation/intent-prefetch.test.ts`

  Expected: FAIL because `src/lib/navigation/intent-prefetch.ts` does not yet export `createIntentPrefetcher`.

- [x] **Step 3: Implement the minimal helper**

  Implement `createIntentPrefetcher` with a private `Set<string>`; invoke the injected callback only for the first occurrence of each non-duplicated `href`.

- [x] **Step 4: Run test to verify it passes**

  Run: `npm.cmd test -- src/lib/navigation/intent-prefetch.test.ts`

  Expected: PASS.

### Task 2: Integrate pointer-intent prefetch into protected navigation

**Files:**
- Modify: `src/components/layout/AppSidebar.tsx`
- Modify: `src/components/layout/AppTopbar.tsx`
- Modify: `src/lib/navigation/intent-prefetch.ts`
- Modify: `src/lib/navigation/intent-prefetch.test.ts`

**Interfaces:**
- Consumes: `createIntentPrefetcher` from `@/lib/navigation/intent-prefetch`.

- [x] **Step 1: Add the helper to both client components**

  Replace the local `Set`/callback implementation in each component with one memoized `createIntentPrefetcher` instance that delegates to `router.prefetch`.

- [x] **Step 2: Add pointer intent handlers to existing navigational links**

  On every Sidebar and Topbar link that currently has `prefetch={false}` plus mouse/focus intent prefetch, use `onPointerEnter` and add `onPointerDown`, while preserving `onFocus`, `onClick`, `prefetch={false}`, hrefs, role filtering, and drawer close behavior.

- [x] **Step 3: Run focused static verification**

  Run: `npm.cmd run typecheck`

  Expected: exit code 0 with no TypeScript errors.

### Task 3: Full verification and production smoke check

**Files:**
- Modify: `docs/superpowers/specs/2026-11-24-route-navigation-performance-design.md` only if implementation findings require a design correction.
- Modify: `docs/superpowers/plans/2026-11-24-route-navigation-performance.md` to mark completed steps during execution.

- [x] **Step 1: Run the complete test suite**

  Run: `npm.cmd test`

  Expected: all existing and new tests pass with exit code 0.

- [x] **Step 2: Run lint**

  Run: `npm.cmd run lint`

  Expected: exit code 0 with no lint errors.

- [x] **Step 3: Build production output**

  Run: `npm.cmd run build`

  Expected: Next.js production build completes successfully and all existing routes remain listed.

- [x] **Step 4: Smoke check the production server**

  Run the production server on an available local port and request `/login` with `Invoke-WebRequest`; confirm HTTP 200 and that the response is served by the production build. If Lighthouse remains unavailable because the environment cannot install it, report that limitation instead of adding a permanent dependency.

- [x] **Step 5: Inspect the final diff and report evidence**

  Run: `git diff --check` and `git status --short`

  Confirm there are no whitespace errors, only scoped source/test/design/plan changes, and report the exact verification results plus the limitation that authenticated protected-route timing was not measured by Lighthouse if it remains inaccessible.
