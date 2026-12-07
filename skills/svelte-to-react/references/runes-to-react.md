# Svelte 5 Runes & `.svelte.ts` → React 19 변환 가이드

Svelte 5는 **Fine-Grained Signal(프로퍼티 단위 추적 + 가변 Proxy)** 모델이고,
React 19는 **불변 스냅샷 기반 컴포넌트 재렌더링** 모델이다. 문법 치환보다 **반응성 모델 차이**를 정확히 매핑하는 것이 핵심이다.

---

## 1. Runes 1:1 매핑표

| Svelte 5 | React 19 | 주의사항 |
| :--- | :--- | :--- |
| `let x = $state(init)` | `const [x, setX] = useState(init)` | 객체/배열 직접 변이(`state.a = 1`, `arr.push()`) 금지 → 반드시 새 참조 생성(`setState(prev => ({ ...prev, a: 1 }))`) |
| `let big = $state.raw(data)` | `const [big, setBig] = useState(data)` | React 상태는 기본적으로 깊은 Proxy를 만들지 않으므로 `$state.raw`와 동일하게 얕은 참조 교체로 동작 |
| `let x = $state(...)` (렌더와 무관한 mutable 박스) | `const xRef = useRef(...)` | 타이머 ID, `AbortController`, WebGL 인스턴스, 이전 값 스냅샷 등 UI 렌더를 유발하면 안 되는 값은 `useRef`로 전환 |
| `const y = $derived(expr)` | 렌더 본문 일반 계산 또는 `useMemo(() => expr, [deps])` | 가벼운 계산은 `useMemo` 없이 직접 계산. 큰 배열 필터/정렬, Context value, 메모된 자식에 넘기는 객체만 `useMemo` |
| `const y = $derived.by(() => { ... })` | `useMemo(() => { ... }, [deps])` | 의존성 배열 누락 금지 (`react-hooks/exhaustive-deps` 규칙 강제) |
| `$effect(() => { ... return cleanup; })` | `useEffect(() => { ... return cleanup; }, [deps])` | **주의**: 파생 상태 동기화에 `useEffect` 남용 금지. Svelte에서 표면 전환 시 상태를 리셋하던 `$effect`는 이벤트 핸들러나 `key` prop 리마운트로 단순화 가능 |
| `$effect.pre(() => ...)` | `useLayoutEffect(() => ..., [deps])` | DOM 측정·스크롤 위치 보정용. SSR 환경에서는 `useEffect` 폴백 또는 클라이언트 컴포넌트 전용으로 제한 |
| `let { a, b = 1, ...rest }: Props = $props()` | `function Comp({ a, b = 1, ...rest }: Props)` | React 19에서는 `ref`도 일반 prop으로 직접 전달 가능 (`forwardRef` 불필요) |
| `let { value = $bindable() } = $props()` | `value` + `onValueChange` (Controlled prop) | 양방향 바인딩 대신 단방향 데이터 흐름으로 명시 변환 |
| `untrack(() => expr)` | **React 19.2+ `useEffectEvent`** (권장) 또는 최신 값 Ref (`latestRef.current`) | `useEffect` 의존성에서 의도적으로 제외할 때 `eslint-disable` 대신 `useEffectEvent` 사용 |
| `await tick()` | 보통 불필요 / DOM 측정 필요 시 `useLayoutEffect` 또는 `requestAnimationFrame` | React 상태 업데이트는 비동기 배치된다. DOM 반영 직후 포커스/스크롤은 상태 플래그 + `useEffect` 조합으로 처리 |
| `onMount(fn)` / `onDestroy(fn)` | `useEffect(() => { fn(); return cleanup; }, [])` | StrictMode에서 개발 시 2회 mount→cleanup→mount 됨을 반드시 전제 |

---

## 2. `.svelte.ts` 커스텀 훅 변환 패턴

### A. Accessor 함수 파라미터(`() => value`) 단순화

Svelte 5에서는 훅에 반응형 값을 넘기기 위해 `() => dashboard.rows`처럼 getter 함수로 감싸야 했다.
React 훅은 컴포넌트 리렌더마다 재호출되므로 **일반 값 인자**로 되돌린다.

```ts
// Svelte 5 (.svelte.ts)
const virtual = useVirtualColumns(
  () => dashboard.rows,
  () => dashboard.columns,
  () => virtualFilters,
);

// React 19 (.ts)
const virtual = useVirtualColumns(
  dashboard.rows,
  dashboard.columns,
  virtualFilters,
);
```

### B. Getter-Backed 반환 객체 → 일반 반환 객체 + 안정 콜백

Svelte 5 훅은 `{ get rows() { return state.rows; }, setFilter }` 형태로 반응성을 유지했다.
React에서는 일반 객체 반환으로 바꾸고, 하위 `useEffect`/`memo`에 전달되는 함수는 `useCallback`으로 안정화한다.

```ts
// Svelte 5
export function useCounter() {
  let count = $state(0);
  return {
    get count() { return count; },
    inc: () => { count += 1; },
  };
}

// React 19
export function useCounter() {
  const [count, setCount] = useState(0);
  const inc = useCallback(() => setCount((c) => c + 1), []);
  return { count, inc };
}
```

### C. 모듈 스코프 `$state` 싱글톤 (Theme, i18n, Global Store)

Svelte 5에서 `export const i18nState = $state({ locale: 'ko' })`처럼 모듈 전역 `$state`를 썼다면,
**Next.js SSR 환경에서는 모듈 전역 변수가 서버 요청 간에 공유되어 다른 사용자에게 오염될 수 있다!**

변환 전략:
1. **Context + Provider** (권장: `ThemeProvider`, `I18nProvider`, `AuthProvider`): SSR 요청별 격리 보장.
2. **외부 스토어(`zustand` 또는 `useSyncExternalStore`)**: 고빈도 업데이트(드래그, 리사이즈, 실시간 스트림, 차트 호버)에서 Context 리렌더 폭증을 피할 때 사용. SSR을 쓴다면 요청별 스토어를 Context로 감싸거나 클라이언트 전용으로 제한한다.

---

## 3. Svelte Context (`setContext`/`getContext`) → React Context

Svelte의 `createXContext()` / `setXContext()` 패턴은 React에서 `<XProvider>` 컴포넌트로 바꾼다.

```tsx
// React Context 패턴 (State와 Action 분리 또는 useMemo 안정화)
'use client';

import { createContext, useContext, useMemo, useState, useCallback, type ReactNode } from 'react';

interface SelectionContextValue {
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
}

const SelectionContext = createContext<SelectionContextValue | null>(null);

export function SelectionProvider({ children }: { children: ReactNode }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const value = useMemo(
    () => ({ selectedId, setSelectedId }),
    [selectedId],
  );

  return <SelectionContext.Provider value={value}>{children}</SelectionContext.Provider>;
}

export function useSelection(): SelectionContextValue {
  const ctx = useContext(SelectionContext);
  if (!ctx) throw new Error('useSelection must be used within SelectionProvider');
  return ctx;
}
```

### 중요: 복합 Provider 분할 원칙

Svelte의 `setDashboardContext()`처럼 하나의 factory가 `data / filter / selection / detailView` 4개의 컨텍스트를 등록하는 구조라면:
- React에서도 **반드시 4개의 독립된 Context로 분할** 유지한다 (하나의 거대 Context로 합치면 행 클릭/호버마다 테이블·차트·필터 전체가 리렌더됨).
- Svelte에서 `getAuth()`가 Provider 밖에서 logged-out stub을 반환하는 non-throwing 패턴을 썼다면, React에서도 `useAuthOptional()`(기본값 반환)과 `useAuth()`(strict throw)로 동일한 계약을 유지한다.

---

## 4. `useEffect` 내 Stale Closure & Async Cancellation 패턴

Svelte의 `$effect` 안에서 `state.user`나 `page.url.pathname`을 읽으면 항상 최신 프로퍼티를 보지만,
React `useEffect` / `setInterval` / SSE 콜백은 클로저가 생성 시점의 스냅샷을 붙잡는다.

1. **비동기 요청 취소**: `AbortController`를 `useEffect` cleanup에서 `abort()`한다.
2. **스트리밍/인터벌 내 최신 콜백/상태 참조 (`useEffectEvent` 활용)**:
   - 상태 업데이트는 `setTurns((prev) => reduceTurnEvent(prev, evt))` 형태(함수형 업데이터) 사용
   - Effect 재실행 없이 최신 상태·콜백을 읽어야 하는 Svelte `$effect` + `untrack()` 패턴은 **React 19.2+ `useEffectEvent`**로 깔끔하게 대체한다:
     ```tsx
     import { useEffect, useEffectEvent } from 'react';

     const onTick = useEffectEvent(() => {
       // 항상 최신 user/filters를 읽지만 interval을 재시작하지 않음
       void checkSession(user);
     });

     useEffect(() => {
       if (!isAuthenticated) return;
       const id = setInterval(onTick, REFRESH_INTERVAL_MS);
       return () => clearInterval(id);
     }, [isAuthenticated]);
     ```
3. **Svelte의 "비반응형 ref 변수" 식별**:
   - `.svelte.ts`에서 `$state` 없이 선언된 `let latestDateAbortController`, `let frozenTimeout`, `const snapshots = { ... }`는 React로 옮길 때 **일반 `let`으로 두면 매 렌더마다 초기화된다!** 반드시 `useRef`로 전환한다.

---

## 5. React 19.2~19.3 & React Compiler 활용 팁

- **React Compiler (`reactCompiler: true` + `babel-plugin-react-compiler`)**: Next.js 16에서 안정화됨. 활성화하면 대부분의 `useMemo`/`useCallback`/`React.memo`를 빌드 시 자동 주입하므로 Svelte 5에서 이식할 때 수동 메모이제이션 보일러플레이트를 대폭 줄일 수 있다. 단, **불변성 규칙(render 중 state/props 직접 변이 금지)** 을 지켜야 컴파일러가 정상 최적화한다.
- **`<Activity mode={visible ? 'visible' : 'hidden'}>` (React 19.2+)**: 대시보드 탭, 우측 결과 패널, 사이드바처럼 숨겼다가 다시 열 때 스크롤/폼/로컬 상태를 유지해야 하는 영역에 쓰면 DOM 상태는 보존하면서 숨겨진 동안 Effect는 자동 일시 중지된다.
