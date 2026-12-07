---
name: svelte-to-react
description: >-
  Svelte 5 / SvelteKit 프로젝트를 React 19 + TypeScript(Next.js App Router 기본,
  React Router v7 / Vite SPA 대안)로 체계적·점진적으로 마이그레이션하기 위한 절차와
  변환 치트시트. 사용자가 Svelte 코드를 React로 전환하거나, Runes(.svelte.ts)·Context·
  +server.ts BFF·hooks.server.ts 이식 계획 수립, 컴포넌트 변환, 패리티 검증을 요청할 때 사용한다.
  Use when migrating a Svelte 5 / SvelteKit codebase to React 19 / Next.js.
---

# Svelte 5 / SvelteKit → React 19 Migration Skill

Svelte 5(Runes + SvelteKit) 기반 앱—특히 다수의 BFF `+server.ts` 프록시, SSE 스트리밍,
쿠키 인증 미들웨어, `.svelte.ts` getter 기반 컨텍스트/훅, 대시보드·차트·WebGL을 포함한
실무 프로젝트—을 React 19 + TypeScript로 안전하게 이식하기 위한 실행 런북이다.

---

## 1. 타깃 React 스택 선택 기준

마이그레이션 시작 전 프로젝트의 서버/BFF 의존도를 먼저 확인한다.

| 타깃 스택 | 권장 상황 | SvelteKit 대응도 |
| :--- | :--- | :--- |
| **Next.js (App Router, React 19 + TS)** *(기본 권장)* | `+server.ts` BFF 프록시/SSE 릴레이, `hooks.server.ts` 쿠키 인증·토큰 리프레시, SSR 초기 부트스트랩, `adapter-node` 단일 컨테이너 배포를 유지해야 할 때 | `+server.ts` ↔ `route.ts`, `hooks.server.ts` ↔ `middleware.ts`/`proxy.ts`, `(group)/+layout.svelte` ↔ `(group)/layout.tsx`, `adapter-node` ↔ `output: 'standalone'` (거의 1:1) |
| **React Router v7 (Framework Mode + Vite)** | Vite 빌드/플러그인 생태계를 그대로 유지하면서 SSR·`loader`·Resource Route가 필요하고, Next.js RSC/캐싱 모델을 피하고 싶을 때 | `+layout.ts` ↔ `loader`, `+server.ts` ↔ Resource Route |
| **Vite + React 19 (순수 SPA)** | 별도 백엔드/게이트웨이가 인증 쿠키·API 프록시를 직접 처리하고 프론트엔드 Node BFF가 거의 없을 때 | BFF 레이어가 있다면 별도 서버 분리 필요 |

> 본 스킬의 기본 매핑은 **Next.js App Router (React 19 + TypeScript)** 기준이며, Vite/RR7 차이점은 참조 문서에 병기한다.

---

## 2. 핵심 마이그레이션 원칙 (Non-Negotiables)

1. **순수 로직 우선 분리 (Zero-Rewrite Lift)**: Svelte import가 없는 순수 `.ts` 파일(도메인 모델, 포매터, 파서, 리듀서, Zod 스키마, 유닛 테스트)은 **수정 없이 그대로 옮겨** 기존 Vitest 스위트부터 녹색으로 만든다. 마이그레이션과 리팩터링을 섞지 않는다.
2. **Bottom-Up + Vertical Slice 진행**:
   `공통 토큰/유틸 → BFF/인증 → 전역 Provider → Leaf 훅/컴포넌트 → 도메인 페이지(슬라이스)` 순서로 옮긴다. 한 번에 전체를 뒤엎지 않고 라우트/기능 슬라이스 단위로 완료·검증한다.
3. **1:1 동작 패리티 우선**: 이식 단계에서 UI 디자인·API 스펙·기능을 임의로 변경하지 않는다. 디자인 토큰 가드(`check-design-tokens` 등)가 있다면 React 쪽에도 그대로 포팅해 시각 회귀를 차단한다.
4. **Fine-Grained Signal → React 리렌더 경계 재설계**: Svelte 5의 getter 기반 Context 객체는 프로퍼티 단위 추적이라 리렌더 비용이 낮지만, React Context는 `value` 참조가 바뀌면 모든 소비자가 리렌더된다. **State/Action 분리, 도메인별 Context 분할(또는 고빈도 상태의 Zustand/외부 스토어화), `useMemo`/`useCallback`** 을 기본 규칙으로 삼는다.
5. **StrictMode & Hydration 안전성**: React 19 개발 모드의 StrictMode 이중 마운트에서 SSE, `AbortController`, `setInterval`, WebGL(`regl`)/Canvas 리소스가 누수되거나 중복 실행되지 않도록 정리(cleanup)를 철저히 작성한다. `window`/`localStorage` 접근은 초기 렌더가 아닌 `useEffect`에서 수행한다.

---

## 3. 단계별 마이그레이션 절차

### Phase 0. 코드베이스 감사 및 인벤토리 산출

새 React 앱을 만들기 전에 반드시 현재 Svelte 프로젝트의 규모와 패턴을 수치화한다.

```bash
# 스킬 설치 경로에 맞게 실행 (예: ~/.agents/skills/svelte-to-react 또는 .agents/skills/svelte-to-react)
node <skill-dir>/scripts/audit-svelte.mjs <svelte-project-dir>
```

감사 결과를 바탕으로 다음을 결정한다:
- 그대로 복사 가능한 **순수 `.ts` 파일 목록**과 기존 테스트 수
- `+server.ts` BFF/SSE 라우트 수 → Next.js vs SPA 최종 확정
- `.svelte.ts` 컨텍스트/훅 목록 및 의존 그래프
- 고위험 컴포넌트 목록 (WebGL/Canvas, 가상 스크롤, SSE 스트리밍, `use:*` 액션, `{@html}`, `tick()` 다용 컴포넌트)

### Phase 1. 타깃 스캐폴딩 & 프레임워크 무관 자산 이식

1. React 19 + TypeScript 프로젝트 초기화 (`next@16` + `next.config.ts`에 `output: 'standalone'`, `reactCompiler: true` + `babel-plugin-react-compiler` 설정, 또는 선택 스택), 경로 별칭(`@/*` → `src/*`, `$lib/*` 혼용 금지 — `@/`로 통일).
2. 1:1 대응 패키지 교체:
   - `@tanstack/svelte-query` → `@tanstack/react-query`
   - `@tanstack/svelte-virtual` → `@tanstack/react-virtual`
   - `@lucide/svelte` → `lucide-react`
   - `tailwindcss`, `clsx`, `tailwind-merge`, `zod`, `marked`, `highlight.js`, `regl`, `kdbush`, `@fontsource-*` 등은 **동일 유지**
3. CSS/디자인 토큰(`tokens.css`, `app.css`, 테마 CSS, `tailwind.config.ts`) 및 폰트 import를 루트 레이아웃에 이식한다.
4. 디자인 토큰 검증 스크립트(`check-design-tokens.mjs` 등)가 있으면 파일 확장자 검사를 `.svelte` → `.tsx`/`.ts`로 맞춰 즉시 CI/lint에 연결한다.
5. 순수 `.ts` 모듈과 해당 Vitest 테스트를 복사하고 `npx vitest run` 통과를 확인한다.

### Phase 2. BFF 프록시 & 인증 미들웨어 이식

상세 매핑: [references/sveltekit-to-nextjs.md](./references/sveltekit-to-nextjs.md)

1. `src/lib/server/*`의 프레임워크 무관 헬퍼(오케스트레이터 URL, 쿠키 옵션, 파일 보안, 리프레시 분류기)를 이식한다.
2. `proxy.ts`의 `RequestEvent` 의존성을 Web Standard `NextRequest` / `Request` + `cookies()` 기반으로 치환한다.
   - `AbortSignal.any([request.signal, timeout])` 클라이언트 취소 전파 유지
   - `stream: true` 및 SSE 릴레이 라우트는 버퍼링 없이 `new Response(upstream.body, ...)` + `export const dynamic = 'force-dynamic'` + `export const runtime = 'nodejs'` 지정
3. `src/hooks.server.ts` → `src/proxy.ts` (`export async function proxy`, Next.js 15는 `src/middleware.ts`)로 이식:
   - 공개 경로 allowlist, 무음 `refresh_token` 갱신, `/api/*` → 401 JSON vs 페이지 → `302 /login?from=...`
   - 갱신된 `access_token`을 요청 헤더(`Authorization`)와 응답 쿠키(`Set-Cookie`) 양쪽에 반영
4. `+server.ts` 라우트를 도메인 단위로 `src/app/api/**/route.ts`로 옮기고 `curl`/통합 테스트로 상태코드·헤더·SSE 스트림을 검증한다.

### Phase 3. 전역 Provider & Context 계층 구축

상세 매핑: [references/runes-to-react.md](./references/runes-to-react.md)

1. 루트 레이아웃(`app/layout.tsx`)에 전역 스타일·폰트·메타데이터와 Provider 트리를 구성한다:
   - `QueryClientProvider` (클라이언트 경계 내 `useState(() => createQueryClient())`로 SSR 요청 간 누수 방지)
   - `ThemeProvider` (`data-theme` + Tailwind `.dark` 클래스 + `colorScheme` 동기화, FOUC 방지 인라인 스크립트)
   - `I18nProvider` (전역 `i18nState` → React Context 또는 Zustand; 모듈 스코프 mutable 상태의 SSR 오염 차단)
   - `AuthProvider` (`createAuthContext` → `AuthContext`, 12분 주기 리프레시 `useEffect` + 권한 훅 `useIsAdmin`/`usePermission`)
2. 중첩 레이아웃(`(shell)/layout.tsx`, `admin/layout.tsx`)의 도메인 Context를 이식한다.
   - Svelte의 `setContext` 순서 의존성(예: Conversation → Chat → Dashboard)을 JSX Provider 중첩 순서로 명시한다.
   - getter 기반 컨트롤러 객체는 `useMemo`로 안정화하거나 State Context / Dispatch Context로 분리한다.

### Phase 4. 커스텀 훅(`use*.svelte.ts`) 및 컴포넌트 슬라이스 변환

상세 매핑:
- Runes & 훅 변환: [references/runes-to-react.md](./references/runes-to-react.md)
- 템플릿·액션·라이브러리 변환: [references/templates-and-patterns.md](./references/templates-and-patterns.md)

각 슬라이스(예: 로그인/인증 → 공용 UI/네비게이션 → 어드민 → 문서/지식 → 대시보드 목록 → 상세/차트/맵 → 채팅/SSE)별로 아래 순서를 따른다:

1. **훅 먼저 변환 (`use*.svelte.ts` → `use*.ts`)**:
   - Svelte 5에서 반응성을 유지하려고 썼던 **getter 인자 패턴**(`() => value`)은 React에서는 일반 값 파라미터(`value`)로 단순화한다.
   - `reactiveQueryOptions(() => ...)` 브리지 래퍼는 삭제하고 `@tanstack/react-query`의 `useQuery({ ... })`에 직접 옵션을 넘긴다.
   - getter 반환 객체는 React 상태/메모 값 객체로 변환하고, 이벤트 핸들러/콜백 내 최신 상태 참조는 `useRef` 또는 함수형 `setState(prev => ...)`로 stale closure를 방지한다.
2. **Leaf 컴포넌트 → Composite 컴포넌트 → Page 순서로 변환**:
   - 모든 인터랙티브 컴포넌트 최상단에 `'use client'` 선언 (Next.js App Router)
   - `use:portal` → `createPortal` (`document.getElementById(target)` 가드 포함), 루프 내 `use:measure*`/`use:infiniteScroll` 액션 → **React 19 Ref Callback Cleanup**
   - `<svelte:boundary>` → `ErrorBoundary`
   - `{#snippet}` / `{@render}` → `ReactNode` prop 또는 render prop 함수
   - `bind:this` → `useRef` / React 19 ref-as-prop
   - `<style>` scoped CSS → Tailwind 유틸리티 또는 `*.module.css`
3. **슬라이스 검증 게이트 통과 후 다음 슬라이스로 이동**.

### Phase 5. 병행 검증 & 컷오버

상세 체크리스트: [references/pitfalls-and-verification.md](./references/pitfalls-and-verification.md)

1. 기존 Svelte 앱과 새 React 앱이 동일 백엔드/오케스트레이터를 바라보도록 두고 주요 플로우를 병행 비교한다.
2. 기존 Playwright E2E / 시각 회귀 테스트를 새 포트에 실행해 패리티를 확인한다.
3. Docker / `start.mjs` / 환경변수(`PUBLIC_*` → `NEXT_PUBLIC_*` 또는 런타임 `/api/config/bootstrap`) 및 배포 스크립트를 전환한다.

---

## 4. 매 슬라이스 완료 시 필수 검증 명령

슬라이스 작업이 끝날 때마다 아래 검증을 순서대로 실행하고 모두 통과해야 완료로 간주한다:

1. **타입 체크**: `npx tsc --noEmit`
2. **린트 & 디자인 토큰**: `npm run lint` (및 토큰 가드 스크립트)
3. **유닛 테스트**: `npx vitest run`
4. **프로덕션 빌드 확인**: `npm run build` (Next.js Server/Client 경계 오류 및 SSR 직렬화 오류 조기 발견)
5. **실행 검증**: 주요 라우트 렌더링, 콘솔 Hydration 경고 0건, StrictMode에서 중복 API/SSE 호출 없음 확인

---

## 5. 상세 참조 문서 (필요 시 읽기)

- [references/runes-to-react.md](./references/runes-to-react.md) — `$state`/`$derived`/`$effect`/`$props`/`untrack`/`tick`, `.svelte.ts` getter 컨트롤러·accessor 훅·Context 변환
- [references/sveltekit-to-nextjs.md](./references/sveltekit-to-nextjs.md) — 라우팅, `$app/*`, `$env/*`, `hooks.server.ts` → `middleware.ts`, `+server.ts` BFF/SSE 릴레이
- [references/templates-and-patterns.md](./references/templates-and-patterns.md) — 템플릿 문법, `{#snippet}`, `bind:*`, `use:*` 액션/포탈, `<style>`, TanStack Query/Virtual, `regl`/Canvas
- [references/pitfalls-and-verification.md](./references/pitfalls-and-verification.md) — 고빈도 버그 패턴(stale closure, StrictMode, 리렌더 폭증, SSR hydration)과 최종 패리티 체크리스트
- [scripts/audit-svelte.mjs](./scripts/audit-svelte.mjs) — Svelte 프로젝트 파일·패턴·의존성 자동 감사 스크립트
