# svelte2react

Svelte 5 (Runes) / SvelteKit 프로젝트를 **React 19 + TypeScript (Next.js 16 App Router 기본, React Router v7 / Vite SPA 대안)** 로 체계적·점진적으로 마이그레이션하기 위한 AI Agent 스킬 패키지입니다.

## 구성

```text
skills/svelte-to-react/
├── SKILL.md                                  # 6단계 Bottom-Up + Vertical Slice 마이그레이션 런북
├── references/
│   ├── runes-to-react.md                     # Runes(.svelte.ts), Context, useEffectEvent, Activity, React Compiler
│   ├── sveltekit-to-nextjs.md                # 라우팅, $app/*, $env/*, hooks.server.ts → proxy.ts, +server.ts BFF/SSE
│   ├── templates-and-patterns.md             # {#snippet}, bind:*, use:* → Ref Cleanup, <svelte:boundary>, TanStack, regl
│   └── pitfalls-and-verification.md          # 고빈도 버그 TOP 8 및 패리티 검증 체크리스트
└── scripts/
    └── audit-svelte.mjs                      # 프로젝트 파일·Svelte 5/4 패턴·의존성·핫스팟 자동 감사 스크립트
```

## 설치 방법

### 1) `skills` CLI로 설치 (권장)

```bash
npx skills add JinY0ung-Shin/svelte2react
```

### 2) 수동 설치 (Antigravity / Claude Code / 사내 환경)

레포를 클론한 뒤 `skills/svelte-to-react` 폴더를 전역 또는 대상 프로젝트의 스킬 경로에 복사합니다.

```bash
# 전역 설치 (모든 프로젝트에서 사용)
mkdir -p ~/.agents/skills
cp -r skills/svelte-to-react ~/.agents/skills/

# 프로젝트 단위 설치 (팀원과 Git 공유)
mkdir -p <project-root>/.agents/skills
cp -r skills/svelte-to-react <project-root>/.agents/skills/
```

> Claude Code를 사용 중이라면 `~/.claude/skills/` 또는 `<project-root>/.claude/skills/`에 복사해도 동일하게 동작합니다.

## 사용 예시

### 감사 스크립트 단독 실행

```bash
node skills/svelte-to-react/scripts/audit-svelte.mjs <path-to-svelte-project>
```

출력 항목:
- Svelte 선언/설치 버전 및 Svelte 4 레거시 문법 잔존 여부
- 수정 없이 바로 옮길 수 있는 순수 `.ts` 파일 및 유닛 테스트 수
- `+server.ts` BFF / `hooks.server.ts` 감지 기반 타깃 스택 추천
- 패키지 1:1 교체 / 유지 / 제거 매핑
- 크기 + 위험 신호(`tick`, `untrack`, `action`, `canvas/webgl`, `stream`, `scoped-style`) 기반 Top 15 핫스팟

### 에이전트 프롬프트 예시

- `"svelte-to-react 스킬로 이 Svelte 프로젝트 감사하고 마이그레이션 계획 세워줘"`
- `"svelte-to-react 스킬 기준으로 hooks.server.ts랑 api 프록시부터 Next.js 16으로 옮겨줘"`
- `"svelte-to-react 스킬 참고해서 이 대시보드 Context랑 훅을 React 19로 변환해줘"`
