# SvelteKit → Next.js App Router (및 Vite/RR7) 매핑 가이드

BFF API 라우트(`+server.ts`), 서버 인증 훅(`hooks.server.ts`), 중첩 레이아웃(`+layout.svelte`)을 포함한 SvelteKit 앱을 Next.js App Router로 이식할 때의 1:1 매핑 기준이다.

---

## 1. 파일 기반 라우팅 매핑

| SvelteKit (`src/routes/`) | Next.js App Router (`src/app/`) | 비고 |
| :--- | :--- | :--- |
| `+layout.svelte` | `layout.tsx` | 루트 `layout.tsx`는 `<html>`, `<body>` 포함 (SvelteKit의 `app.html` 역할 통합) |
| `+layout.ts` (데이터 로드) | Server Component `layout.tsx` 내 `async` fetch | 서버에서 직접 BFF/백엔드 호출 후 Client Provider에 `initialData` 전달 |
| `+page.svelte` | `page.tsx` | 인터랙티브 UI는 Client Component로 분리해 `page.tsx`에서 조합 |
| `+page.ts` (리다이렉트 전용) | `page.tsx` 내 `redirect('/target')` (`next/navigation`) | |
| `+error.svelte` | `error.tsx` (`'use client'`) + `not-found.tsx` | |
| `(shell)/+layout.svelte` | `(shell)/layout.tsx` | Route Group 문법 동일! URL 경로에 포함되지 않음 |
| `detail/[encodedKey]/+page.svelte` | `detail/[encodedKey]/page.tsx` | Next.js 15/16에서 `params`, `searchParams`는 **Promise** (`await params`) |
| `[surface=dashboardSurface]/+page.svelte` | `[surface]/page.tsx` + 상단 allowlist 검증 후 `notFound()` | Next.js에는 param matcher 파일(`src/params/`)이 없으므로 페이지 내부에서 검증 |
| `api/foo/[id]/+server.ts` | `api/foo/[id]/route.ts` | `export async function GET(req, ctx)` 형태 |
| `api/images/[...path]/+server.ts` | `api/images/[...path]/route.ts` | Catch-all 세그먼트 문법 동일 (`params.path`는 `string[]` — `join('/')` 주의!) |

---

## 2. SvelteKit 빌트인 모듈 치환

| SvelteKit | Next.js App Router | React Router v7 / Vite SPA |
| :--- | :--- | :--- |
| `page.url.pathname` (`$app/state`) | `usePathname()` (`next/navigation`) | `useLocation().pathname` |
| `page.url.searchParams` (`$app/state`) | `useSearchParams()` (사용 컴포넌트를 `<Suspense>`로 감싸기) | `useSearchParams()` |
| `page.params` (`$app/state`) | `useParams()` (`next/navigation`) | `useParams()` |
| `goto(url, { replaceState })` (`$app/navigation`) | `router.push(url)` / `router.replace(url)` (`useRouter`) | `navigate(url, { replace })` |
| `beforeNavigate` / `afterNavigate` | `usePathname` 변화 감지 또는 커스텀 Link 래퍼 | `useBlocker` / `useLocation` |
| `browser` (`$app/environment`) | `typeof window !== 'undefined'` (렌더 분기 금지 → `useEffect` 사용) | `typeof window !== 'undefined'` |
| `$env/dynamic/private` | `process.env.ORCHESTRATOR_URL` (서버 코드/Route Handler 전용) | 별도 BFF 서버 `process.env` |
| `$env/dynamic/public` (`PUBLIC_*`) | 런타임 변경 필요 시 `/api/config/bootstrap` API로 전달 (주의: `NEXT_PUBLIC_*`는 **빌드 타임 인라인**!) | `import.meta.env.VITE_*` (빌드 타임) 또는 런타임 bootstrap API |

> **중요 (Docker 런타임 환경변수 함정)**: SvelteKit의 `$env/dynamic/public`은 컨테이너 시작 시 `.env` 값을 런타임에 읽는다. Next.js에서 `NEXT_PUBLIC_*`는 빌드 시점에 번들에 박히므로, Docker 이미지 하나로 여러 사내 환경에 배포한다면 **반드시 서버 bootstrap API(`/api/config/bootstrap`) 또는 Server Component에서 읽어 props로 전달**하는 방식을 유지해야 한다.

---

## 3. `hooks.server.ts` → Next.js 16 `src/proxy.ts` (Next.js 15: `src/middleware.ts`)

Next.js 16부터 기존 `middleware.ts`가 **`src/proxy.ts`**(`export async function proxy`)로 공식 변경되었다. 쿠키 기반 인증 + 무음 `refresh_token` 갱신 패턴의 1:1 이식 포인트:

```ts
// src/proxy.ts (Next.js 16 표준; Next.js 15라면 파일명 middleware.ts, 함수명 middleware)
import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC_EXACT_PATHS = new Set(['/login', '/register', '/api/auth/login', /* ... */]);
const PUBLIC_PREFIXES = ['/api/auth/sso/', '/dev/', '/gateway/'];

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isPublicPath(pathname)) return NextResponse.next();

  let accessToken = request.cookies.get('access_token')?.value;
  let refreshed = false;

  if (!accessToken) {
    const refreshToken = request.cookies.get('refresh_token')?.value;
    if (refreshToken) {
      // tryRefreshToken(...) 호출 → 실패 분류 시 쿠키 삭제
      // 성공 시 accessToken 할당, refreshed = true
    }
  }

  if (!accessToken) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ detail: 'Not authenticated' }, { status: 401 });
    }
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('from', `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  // SvelteKit의 event.locals.accessToken 대체: 요청 헤더에 주입하여 하위 Route Handler에 전달
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Authorization', `Bearer ${accessToken}`);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  if (refreshed) {
    response.cookies.set('access_token', accessToken, getAccessTokenCookieOptions());
  }
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
```

### 주의사항
- Next.js 16 `proxy.ts`는 Node.js 런타임에서 실행되지만, Next.js 15 `middleware.ts`를 쓸 경우 Edge Runtime 제약이 있으므로 Web Standard API(`fetch`, `URL`, `Headers`) 중심으로 작성하는 것이 안전하다.
- `matcher`에서 `_next/static`, `_next/image`, 정적 자산을 반드시 제외해야 리소스가 로그인으로 리다이렉트되지 않는다.
- 기존 `hooks.server.ts`가 `transformPageChunk`로 `<html lang>`을 치환하던 로직은 루트 `app/layout.tsx`의 `<html lang="ko">`로 직접 렌더링한다.

---

## 4. `+server.ts` BFF 프록시 & SSE 릴레이 → `app/api/**/route.ts`

SvelteKit의 `proxyFetch` 헬퍼는 Web Standard `Request`/`Response` 기반이므로 **거의 그대로 재사용**할 수 있다.

### 변경 포인트 4가지
1. **시그니처 변경**:
   - SvelteKit: `export const GET: RequestHandler = async (event) => proxyFetch({ event, ... })`
   - Next.js: `export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> })`
2. **동적 라우트 `params`**: Next.js 15+에서는 `const params = await context.params;`로 `await` 필수.
3. **Catch-all 파라미터 타입 차이**:
   - SvelteKit `[...path]` → `event.params.path`는 `string` (`"a/b/c.png"`)
   - Next.js `[...path]` → `params.path`는 `string[]` (`["a", "b", "c.png"]`) → 반드시 `params.path.join('/')` 처리!
4. **캐싱 비활성화 & 스트리밍(SSE) 설정**:
   - 프록시/실시간 API 및 SSE 라우트 상단에 아래를 명시해 정적 캐싱·버퍼링을 방지한다:
     ```ts
     export const dynamic = 'force-dynamic';
     export const runtime = 'nodejs';
     ```
   - SSE 응답 헤더에 `X-Accel-Buffering: no`를 추가하면 사내 Nginx 리버스 프록시 뒤에서도 청크가 버퍼링되지 않고 즉시 스트리밍된다:
     ```ts
     return new Response(upstream.body, {
       status: 200,
       headers: {
         'Content-Type': 'text/event-stream',
         'Cache-Control': 'no-cache, no-transform',
         Connection: 'keep-alive',
         'X-Accel-Buffering': 'no',
       },
     });
     ```
   - 클라이언트 연결 종료 전파(`AbortSignal.any([request.signal, AbortSignal.timeout(timeoutMs)])`)와 `499` 처리 로직을 반드시 유지해 백엔드 DB 커넥션 누수를 막는다.

---

## 5. `next.config.ts` 및 배포 런타임 매핑

```ts
// next.config.ts (Next.js 16)
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  output: 'standalone',
  reactCompiler: true, // babel-plugin-react-compiler 설치 필요
};

export default nextConfig;
```

- SvelteKit `@sveltejs/adapter-node` + `scripts/start.mjs` → `output: 'standalone'` 빌드 후 `scripts/start.mjs`에서 상위 `../.env`를 `process.loadEnvFile`로 로드하고 `.next/standalone/server.js`를 import(또는 `node --env-file=../.env .next/standalone/server.js`)하여 동일하게 기동한다.
