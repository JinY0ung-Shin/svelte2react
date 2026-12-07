# Svelte 5 템플릿·액션·스타일·라이브러리 → React 19 변환 치트시트

---

## 1. 템플릿 문법 → JSX

| Svelte 5 | React JSX | 비고 |
| :--- | :--- | :--- |
| `{#if cond} A {:else if c2} B {:else} C {/if}` | `{cond ? <A /> : c2 ? <B /> : <C />}` | 중첩 삼항이 깊어지면 헬퍼 함수/서브 컴포넌트로 분리 |
| `{#each items as item, i (item.id)} ... {:else} Empty {/each}` | `{items.length ? items.map((item, i) => <Row key={item.id} />) : <Empty />}` | Svelte `(item.id)` 키 표현식을 React `key={item.id}`로 누락 없이 이식 |
| `{#key resetToken}<Comp />{/key}` | `<Comp key={resetToken} />` | 강제 리마운트 패턴 그대로 1:1 대응 |
| `{#snippet header(title)}...{/snippet}` + `{@render header('Hi')}` | `header={(title) => ...}` (render prop) 또는 `ReactNode` prop | 파라미터 없는 snippet은 일반 `ReactNode` prop (`header={<Title />}`)이 더 깔끔 |
| `{@render children?.()}` | `{children}` (`children?: ReactNode`) | |
| `{@html sanitizedHtml}` | `<div dangerouslySetInnerHTML={{ __html: sanitizedHtml }} />` | 반드시 기존 `sanitize()` 파이프라인 유지 |
| `class="base" class:active={isActive}` | `className={cn('base', isActive && 'active')}` | `class` → `className`, `for` → `htmlFor` |
| `style:width="{w}px"` | `style={{ width: `${w}px` }}` | CSS 변수: `style={{ '--ui-scale': scale } as React.CSSProperties}` |
| `onclick={fn}` / `onkeydown={fn}` | `onClick={fn}` / `onKeyDown={fn}` | camelCase 이벤트명, `oninput` → `onChange` (React `<input>`은 `onChange`가 매 입력마다 발화) |
| `tabindex`, `readonly`, `colspan`, `stroke-width` | `tabIndex`, `readOnly`, `colSpan`, `strokeWidth` | HTML/SVG 속성 camelCase 변환 |

---

## 2. 바인딩 (`bind:*`) & 액션 (`use:*`) 변환

### `bind:this` → `useRef` / Callback Ref
```tsx
// 단순 DOM 참조
const containerRef = useRef<HTMLDivElement>(null);
<div ref={containerRef} />

// 조건부 렌더링으로 나중에 마운트되는 요소에 ResizeObserver 등을 붙여야 할 때: Callback Ref 사용
const [canvasEl, setCanvasEl] = useState<HTMLCanvasElement | null>(null);
<canvas ref={setCanvasEl} />
```

### `bind:value` / `bind:checked` → Controlled Input
```tsx
// Svelte: <input bind:value={keyword} />
<input value={keyword} onChange={(e) => setKeyword(e.target.value)} />

// Svelte: <input type="checkbox" bind:checked={enabled} />
<input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
```

### `use:portal={target}` → `createPortal`
Svelte의 `portal(node, target)` 액션은 타깃이 없을 때 제자리 렌더링하는 폴백을 갖는 경우가 많다. React에서도 동일 폴백을 보존한다:
```tsx
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function Portal({
  target,
  children,
}: {
  target?: string | HTMLElement | null;
  children: ReactNode;
}) {
  const [mountEl, setMountEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!target) {
      setMountEl(null);
      return;
    }
    setMountEl(typeof target === 'string' ? document.getElementById(target) : target);
  }, [target]);

  return mountEl ? createPortal(children, mountEl) : <>{children}</>;
}
```

### 루프 내 인라인 `use:*` 액션 (`use:measureGridRow`, `use:infiniteScroll`, `use:lazyVisible`, `use:autostick`, `use:fixedFilterPopover`)
**React 19의 Ref Callback Cleanup 함수**가 Svelte `use:action`의 `{ mount, destroy }`와 1:1 대응된다. `.map()` 내부에서도 훅 규칙 위반 없이 바로 붙일 수 있다:

```tsx
// Svelte: <div use:lazyVisible={onVisible} />
// React 19: ref 콜백이 cleanup 함수를 반환!
<div
  ref={(node) => {
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) onVisible();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }}
/>
```
- 가상 스크롤 행 측정(`use:measureGridRow` / `use:measureItem`) → `ref={virtualizer.measureElement}` + `data-index={virtualRow.index}`
- 전역 포커스 트랩/클릭 외부 감지 → `useRef` + `useEffect` 커스텀 훅(`useClickOutside`, `useFocusTrap`)

### `<svelte:window>` / `<svelte:document>` / `<svelte:head>` / `<svelte:boundary>`
- `<svelte:window onkeydown={...} onresize={...} />` → `useEffect`에서 `window.addEventListener` 등록 + cleanup에서 `removeEventListener`
- `<svelte:document ... />` → `useEffect`에서 `document.addEventListener`
- `<svelte:head><title>{title}</title></svelte:head>`:
  - 정적/서버 메타데이터 → Next.js `export const metadata` 또는 `generateMetadata`
  - 동적 클라이언트 타이틀 → React 19 네이티브 `<title>{title}</title>` 호이스팅 또는 `useEffect(() => { document.title = title; }, [title])`
- `<svelte:boundary onerror={(err) => ...}>` → React `ErrorBoundary` 클래스 컴포넌트(또는 `react-error-boundary`)로 감싸 개별 대시보드/합성 요소 렌더 실패가 전체 화면을 깨지 않도록 격리
- `animate:flip` (`svelte/animate`) → 리스트 재정렬 애니메이션은 `motion`(`layout` prop) 또는 경량 FLIP `useLayoutEffect`로 대체

---

## 3. 스타일 & 디자인 토큰 시스템 보존

1. **전역 CSS & Tailwind**: `tokens.css`, `app.css`, `chat-theme.css`, `tailwind.config.ts`는 거의 무수정 이식 가능.
2. **Scoped `<style>` 블록 처리** (우선순위):
   - 간단한 규칙 → Tailwind 유틸리티 클래스로 인라인화
   - 복잡한 키프레임·가상요소·데이터 속성 셀렉터(`&[data-state=...]`) → 인접 `ComponentName.module.css` 생성
   - `:global(...)` → CSS Modules 내 `:global(...)` 문법 동일 지원
3. **디자인 토큰 가드 스크립트(`check-design-tokens.mjs`) 포팅 체크포인트**:
   - 파일 탐색 확장자: `/\.(svelte|ts|css)$/` → `/\.(tsx|ts|css)$/`
   - 클래스 추출 패턴: `class={` → `className={` 추가
   - `style:font-size=` 검사 → `style={{ ... fontSize: ... }}` 검사로 확장
   - `[data-type-scale="detail"]` / `[data-type-scale="app"]` 및 `[data-theme="..."]` 속성은 JSX에서 그대로 `data-type-scale="detail"`로 전달

---

## 4. 핵심 라이브러리 1:1 이식 패턴

### A. `@tanstack/svelte-query` → `@tanstack/react-query`
Svelte 5에서 `@tanstack/svelte-query@5`의 반응형 옵션을 위해 쓰던 `reactiveQueryOptions(() => ...)` 브리지는 **완전히 제거**한다.

```tsx
// Svelte 5
const opts = reactiveQueryOptions(() => ({
  queryKey: ['dashboard-rows', surface, page],
  queryFn: ({ signal }) => fetchRows(surface, page, signal),
  enabled: isReady,
}));
const query = createQuery(opts, queryClient);
// 읽을 때: $query.data

// React 19
const query = useQuery({
  queryKey: ['dashboard-rows', surface, page],
  queryFn: ({ signal }) => fetchRows(surface, page, signal),
  enabled: isReady,
});
// 읽을 때: query.data
```
- `QueryClient`는 Next.js SSR에서 모듈 싱글톤으로 두면 요청 간 캐시가 오염될 수 있으므로 Client Provider 내부에서 `useState(() => new QueryClient(...))`로 생성한다.

### B. `@tanstack/svelte-virtual` → `@tanstack/react-virtual`
- `createVirtualizer(opts)` → `useVirtualizer(opts)`
- `$virtualizer.getVirtualItems()` → `virtualizer.getVirtualItems()`
- `getScrollElement: () => scrollRef.current`

### C. `@lucide/svelte` → `lucide-react`
- 아이콘 컴포넌트명 대부분 동일 (`import { Search, ChevronDown } from 'lucide-react'`).
- props (`size`, `strokeWidth`, `className`) 호환 (`class`만 `className`으로 변경).

### D. WebGL (`regl`) / Canvas / `kdbush` 컴포넌트
`regl`과 `kdbush`는 순수 JS 라이브러리이므로 렌더링 엔진 로직은 100% 재사용한다. 단, **React 생명주기와 StrictMode 대응**이 필수다:

```tsx
useEffect(() => {
  const canvas = canvasRef.current;
  if (!canvas) return;

  const regl = createREGL({ canvas, attributes: { antialias: true, preserveDrawingBuffer: false } });
  reglRef.current = regl;

  return () => {
    // StrictMode 이중 마운트에서 WebGL 컨텍스트 슬롯 고갈(최대 8~16개) 방지!
    regl.destroy();
    reglRef.current = null;
  };
}, []);
```
- 데이터/줌/선택 상태가 바뀔 때 `regl` 인스턴스를 재생성하지 말고, 별도 `useEffect`에서 기존 `reglRef.current`에 버퍼 업로드·`draw()`만 호출한다.
- 고빈도 마우스 무브/브러시 선택은 React `useState` 대신 `useRef` + `requestAnimationFrame`으로 캔버스에 직접 그리고, 선택 확정(`pointerup`) 시점에만 React 상태를 커밋한다.
