# 고빈도 마이그레이션 함정(Pitfalls) & 패리티 검증 체크리스트

Svelte 5 → React 19 이식 시 실제로 가장 자주 터지는 버그 유형과 방지법, 그리고 최종 검증 기준이다.

---

## 1. 고빈도 함정 TOP 8

### 1) Context 리렌더 폭증 (Svelte Signal 착각)
- **증상**: Svelte에서는 멀쩡하던 대시보드 테이블·차트가 React에서 필터/호버/선택만 바꿔도 심각하게 버벅임.
- **원인**: Svelte의 `{ get a() {...}, get b() {...} }` 컨텍스트는 `a`를 읽는 컴포넌트만 갱신되지만, React Context는 `value` 객체 참조가 바뀔 때마다 모든 `useContext` 소비자가 리렌더됨.
- **해결**:
  - 도메인별 Context 유지/분할 (`DataContext`, `FilterContext`, `SelectionContext`, `DetailViewContext`)
  - Provider `value`는 반드시 `useMemo`, 콜백은 `useCallback`
  - 고빈도 변화(호버 좌표, 드래그 리사이즈 폭, 실시간 스트리밍 청크)는 Context 대신 `zustand` selector(`useStore(s => s.hoveredId)`) 또는 ref/DOM 직접 조작 사용

### 2) StrictMode 이중 실행으로 인한 SSE 중복 연결 & WebGL 컨텍스트 고갈
- **증상**: 개발 모드에서 채팅 SSE 스트림이 2개 동시에 열리거나, `WARNING: Too many active WebGL contexts` 발생.
- **원인**: React StrictMode는 마운트 시 `effect → cleanup → effect`를 의도적으로 2회 실행함.
- **해결**:
  - 모든 `fetch`/SSE/타이머/`ResizeObserver`/`IntersectionObserver`/`regl` 초기화 `useEffect`에 동기적 cleanup (`controller.abort()`, `regl.destroy()`, `clearInterval()`) 필수 작성
  - "최초 1회 실행"이 필요한 부트스트랩/자동 리어태치 로직은 `AbortController` 취소 가능하게 설계하거나 idempotent하게 작성

### 3) Stale Closure (SSE 핸들러, 키보드 단축키, `setInterval`)
- **증상**: 스트리밍 완료 시점이나 단축키 입력 시 직전 상태/구버전 `conversationId`가 읽힘.
- **원인**: React `useEffect(..., [])` 내부 클로저는 최초 렌더의 변수를 캡처함.
- **해결**:
  - 상태 갱신은 `setState(prev => ...)` 함수형 업데이터 사용
  - 리스너/스트림에서 최신 상태·콜백을 읽어야 하면 `latestRef.current` 패턴으로 동기화

### 4) 비반응형 변수(`let`)가 매 렌더마다 초기화됨
- **증상**: `frozenTimeout`, `latestDateAbortController`, `snapshots` 캐시가 사라지거나 취소되지 않음.
- **원인**: Svelte `<script>` 최상단 `let`은 컴포넌트 인스턴스당 1회만 실행되지만, React 함수 본문 `let`은 매 리렌더마다 새로 생성됨.
- **해결**: Svelte에서 `$state` 없이 선언된 인스턴스 수명 변수는 모두 `useRef`로 변환.

### 5) SSR Hydration Mismatch (`localStorage`, 테마, 로케일, `new Date()`)
- **증상**: `Hydration failed because the server rendered HTML didn't match the client` 콘솔 에러.
- **원인**: 서버 렌더 중 `localStorage`에서 테마/로케일을 읽거나 `new Date()`로 현재 시각을 초기 렌더에 직접 출력.
- **해결**:
  - `localStorage` 읽기는 `useEffect` 내부로 이동
  - 테마 깜빡임(FOUC) 방지는 `<head>` 내 동기 인라인 `<script>` + `<html suppressHydrationWarning>` 사용
  - 초기 locale/config는 서버 `layout.tsx`에서 조회해 props로 내려 서버·클라이언트 첫 렌더 일치 보장

### 6) Svelte Proxy 직접 변이 습관 잔존
- **증상**: 상태를 바꿨는데 React 화면이 갱신되지 않음.
- **원인**: `state.items.push(x)` 또는 `map.set(k, v)` 후 동일 참조를 `setState`에 전달.
- **해결**: 배열/객체/Map/Set은 항상 새 인스턴스로 복사해 전달 (`setItems(prev => [...prev, x])`, `new Map(prev)`).

### 7) Next.js 빌드 타임 `NEXT_PUBLIC_*` vs SvelteKit `$env/dynamic/public`
- **증상**: 사내 스테이징/프로덕션 배포 시 Docker 환경변수를 바꿨는데 프론트엔드가 옛날 설정을 계속 씀.
- **원인**: `NEXT_PUBLIC_*`는 `next build` 시점에 JS 번들에 하드코딩됨.
- **해결**: 런타임 설정은 서버 라우트(`/api/config/bootstrap`) 또는 Server Component에서 `process.env`를 읽어 전달.

### 8) `useSearchParams()` Suspense 경계 누락
- **증상**: `next build` 시 `useSearchParams() should be wrapped in a suspense boundary` 빌드 실패.
- **원인**: Next.js App Router 정적/프리렌더 분석 제약.
- **해결**: `useSearchParams()`를 사용하는 Client Component를 `<Suspense fallback={...}>`로 감싸거나 동적 라우트로 명시.

---

## 2. 슬라이스 & 최종 패리티 검증 체크리스트

### 정적 검증 (모든 슬라이스 공통)
- [ ] `npx tsc --noEmit` 오류 0건
- [ ] `npm run lint` (`react-hooks/rules-of-hooks`, `react-hooks/exhaustive-deps` 포함) 오류 0건
- [ ] 디자인 토큰 가드 스크립트 통과 (하드코딩 px, 미등록 폰트, `truncate`+`leading-none` 0건)
- [ ] `npx vitest run` 기존 순수 로직 테스트 + 신규 훅 테스트 전체 통과
- [ ] `npm run build` 프로덕션 빌드 성공 (RSC/Client 경계·Suspense·직렬화 오류 없음)

### 런타임 & 기능 패리티 검증
- [ ] **인증/세션**: 미인증 페이지 접근 → `/login?from=<원래경로>` 리다이렉트, `/api/*` → 401, 만료된 `access_token` + 유효 `refresh_token` → 무음 갱신 및 쿠키 재발급
- [ ] **테마/다국어**: 새로고침 시 테마(`data-theme` + `.dark`)·로케일(`ko`/`en`) 깜빡임 및 Hydration 경고 없음
- [ ] **SSE 스트리밍**: 채팅 응답 청크 실시간 출력, 중단 버튼(`stopGeneration`) 시 즉시 abort, 새로고침/대화 전환 후 진행 중 run 재부착(reattach) 정상 동작
- [ ] **BFF 프록시**: `204`, `304 (ETag)`, 대형 payload `stream: true`, 파일/이미지 다운로드 헤더(`Content-Disposition`, `Content-Type`) 일치
- [ ] **대용량 UI**: 가상 스크롤(`@tanstack/react-virtual`), WebGL(`regl`) 맵 줌/브러시 선택/리사이즈, StrictMode 반복 마운트 시 메모리·컨텍스트 누수 없음
- [ ] **반응형/키보드**: 브레이크포인트 전환, 패널 리사이즈/자동 접힘, 전역 단축키 동작 일치
- [ ] **E2E**: 기존 Playwright 테스트 스위트 React 앱 대상 통과
