#!/usr/bin/env node
/**
 * Svelte 5 / SvelteKit codebase auditor for React 19 migration planning.
 * Usage: node audit-svelte.mjs <path-to-svelte-project>
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const targetArg = process.argv[2] ?? '.';
const rootDir = resolve(targetArg);
const srcDir = existsSync(join(rootDir, 'src')) ? join(rootDir, 'src') : rootDir;

if (!existsSync(srcDir)) {
  console.error(`Error: directory not found: ${srcDir}`);
  process.exit(1);
}

const IGNORE_DIRS = new Set(['node_modules', '.svelte-kit', '.git', 'dist', 'build', '.next']);

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    if (IGNORE_DIRS.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, acc);
    else acc.push(full);
  }
  return acc;
}

const allFiles = walk(srcDir);
const rel = (p) => relative(rootDir, p);

const buckets = {
  svelteComponents: [],
  sveltePages: [],
  svelteLayouts: [],
  svelteErrors: [],
  svelteRuneModules: [],
  serverRoutes: [],
  routeLoads: [],
  hooksServer: [],
  pureTs: [],
  tests: [],
  css: [],
};

const SVELTE_IMPORT_RE =
  /from\s+['"](?:svelte(?:\/[^'"]+)?|\$app\/[^'"]+|\$env\/[^'"]+|@sveltejs\/[^'"]+|@lucide\/svelte|@tanstack\/svelte-[^'"]+)['"]|\.svelte(?:['"]|\/)/;

for (const file of allFiles) {
  const r = rel(file);
  if (/\.(test|spec)\.(ts|tsx|js|mjs)$/.test(r)) {
    buckets.tests.push(file);
  } else if (r.endsWith('.css')) {
    buckets.css.push(file);
  } else if (r.endsWith('+page.svelte')) {
    buckets.sveltePages.push(file);
  } else if (r.endsWith('+layout.svelte')) {
    buckets.svelteLayouts.push(file);
  } else if (r.endsWith('+error.svelte')) {
    buckets.svelteErrors.push(file);
  } else if (r.endsWith('.svelte')) {
    buckets.svelteComponents.push(file);
  } else if (r.endsWith('.svelte.ts') || r.endsWith('.svelte.js')) {
    buckets.svelteRuneModules.push(file);
  } else if (r.endsWith('+server.ts') || r.endsWith('+server.js')) {
    buckets.serverRoutes.push(file);
  } else if (/\/hooks\.server\.(ts|js)$/.test(r) || r === 'src/hooks.server.ts') {
    buckets.hooksServer.push(file);
  } else if (/\+(page|layout)(\.server)?\.(ts|js)$/.test(r)) {
    buckets.routeLoads.push(file);
  } else if (/\.(ts|js)$/.test(r) && !r.endsWith('.d.ts')) {
    const content = readFileSync(file, 'utf8');
    if (!SVELTE_IMPORT_RE.test(content)) {
      buckets.pureTs.push(file);
    }
  }
}

const PATTERNS = [
  ['$state', /\$state\b/g],
  ['$state.raw', /\$state\.raw\b/g],
  ['$derived', /\$derived\b/g],
  ['$derived.by', /\$derived\.by\b/g],
  ['$effect', /\$effect\b/g],
  ['$effect.pre', /\$effect\.pre\b/g],
  ['$props', /\$props\b/g],
  ['$bindable', /\$bindable\b/g],
  ['untrack()', /\buntrack\s*\(/g],
  ['tick()', /\btick\s*\(/g],
  ['setContext/getContext', /\b(?:setContext|getContext)\s*\(/g],
  ['svelte/store', /from\s+['"]svelte\/store['"]/g],
  ['svelte/transition|animate|motion', /from\s+['"]svelte\/(?:transition|animate|motion)['"]/g],
  ['<svelte:boundary>', /<svelte:boundary\b/g],
  ['<svelte:window/document/head>', /<svelte:(?:window|document|head|body|element)/g],
  ['{#snippet}', /\{#snippet\b/g],
  ['{@render}', /\{@render\b/g],
  ['{@html}', /\{@html\b/g],
  ['bind:this', /\bbind:this=/g],
  ['bind:<prop>', /\bbind:(?!this\b)[a-zA-Z_]/g],
  ['use:<action>', /\buse:[a-zA-Z_]/g],
  ['animate:<fn>', /\banimate:[a-zA-Z_]/g],
  ['$app/*', /from\s+['"]\$app\//g],
  ['$env/*', /from\s+['"]\$env\//g],
  ['scoped <style>', /<style\b/g],
  ['regl / <canvas>', /\bregl\b|<canvas\b/g],
  ['createQuery/Mutation', /\bcreate(?:Query|Mutation|InfiniteQuery)\b/g],
  ['createVirtualizer', /\bcreateVirtualizer\b/g],
];

const LEGACY4_PATTERNS = [
  ['export let (Svelte 4 prop)', /^\s*export\s+let\b/gm],
  ['$: (Svelte 4 reactive)', /^\s*\$:\s/gm],
  ['on:event (Svelte 4 directive)', /\bon:[a-z]+\s*=/g],
  ['<slot> (Svelte 4 slot)', /<slot\b/g],
  ['createEventDispatcher', /\bcreateEventDispatcher\b/g],
  ['$$props/$$restProps/$$slots', /\$\$(?:props|restProps|slots)\b/g],
  ['<svelte:component>', /<svelte:component\b/g],
];

const codeFiles = allFiles.filter((f) => /\.(svelte|ts|js)$/.test(f) && !f.endsWith('.d.ts'));
const svelteOnlyFiles = allFiles.filter((f) => f.endsWith('.svelte'));
const patternStats = [];
const legacyStats = [];
const hotspotScores = [];

for (const [label, regex] of PATTERNS) {
  let hits = 0;
  let files = 0;
  for (const f of codeFiles) {
    const txt = readFileSync(f, 'utf8');
    const m = txt.match(regex);
    if (m) {
      hits += m.length;
      files += 1;
    }
  }
  if (hits > 0) patternStats.push({ label, hits, files });
}

for (const [label, regex] of LEGACY4_PATTERNS) {
  let hits = 0;
  let files = 0;
  for (const f of svelteOnlyFiles) {
    const txt = readFileSync(f, 'utf8');
    const m = txt.match(regex);
    if (m) {
      hits += m.length;
      files += 1;
    }
  }
  if (hits > 0) legacyStats.push({ label, hits, files });
}

for (const f of [...buckets.svelteComponents, ...buckets.sveltePages, ...buckets.svelteLayouts, ...buckets.svelteRuneModules]) {
  const txt = readFileSync(f, 'utf8');
  const lines = txt.split('\n').length;
  const risks = [];
  if (/\btick\s*\(/.test(txt)) risks.push('tick');
  if (/\buntrack\s*\(/.test(txt)) risks.push('untrack');
  if (/\buse:[a-zA-Z_]/.test(txt)) risks.push('action');
  if (/\bregl\b|<canvas\b/.test(txt)) risks.push('canvas/webgl');
  if (/\{@html\b/.test(txt)) risks.push('@html');
  if (/<style\b/.test(txt)) risks.push('scoped-style');
  if (/EventSource|text\/event-stream|getReader\(\)/.test(txt)) risks.push('stream');
  const score = lines + risks.length * 120;
  hotspotScores.push({ file: rel(f), lines, risks, score });
}
hotspotScores.sort((a, b) => b.score - a.score);

// Package mapping
const PACKAGE_SWAP = {
  '@tanstack/svelte-query': '@tanstack/react-query',
  '@tanstack/svelte-virtual': '@tanstack/react-virtual',
  '@tanstack/svelte-table': '@tanstack/react-table',
  '@lucide/svelte': 'lucide-react',
  'lucide-svelte': 'lucide-react',
  'svelte-sonner': 'sonner',
  'bits-ui': '@radix-ui/react-* or @base-ui-components/react',
  'svelte-dnd-action': '@dnd-kit/core',
  'sveltekit-superforms': 'react-hook-form + @hookform/resolvers',
};

const SVELTE_ONLY_RE = /^(svelte|svelte-check|@sveltejs\/|@lucide\/svelte|@tanstack\/svelte-)/;

let pkgReport = null;
let svelteDeclared = null;
let svelteInstalled = null;
const pkgPath = join(rootDir, 'package.json');
if (existsSync(pkgPath)) {
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  svelteDeclared = deps.svelte ?? null;
  const installedPkg = join(rootDir, 'node_modules', 'svelte', 'package.json');
  if (existsSync(installedPkg)) {
    svelteInstalled = JSON.parse(readFileSync(installedPkg, 'utf8')).version ?? null;
  }
  const swap = [];
  const keep = [];
  const remove = [];
  for (const name of Object.keys(deps).sort()) {
    if (PACKAGE_SWAP[name]) swap.push(`${name} → ${PACKAGE_SWAP[name]}`);
    else if (SVELTE_ONLY_RE.test(name)) remove.push(name);
    else keep.push(name);
  }
  pkgReport = { swap, keep, remove };
}

console.log(`# Svelte → React Migration Audit: ${rootDir}`);
if (svelteDeclared || svelteInstalled) {
  console.log(`Svelte version: declared=${svelteDeclared ?? 'n/a'}, installed=${svelteInstalled ?? 'n/a'}`);
}
console.log('');

console.log('## 1. File Inventory');
console.log(`- Reusable pure TS/JS (no Svelte imports): ${buckets.pureTs.length}`);
console.log(`- Unit test files: ${buckets.tests.length}`);
console.log(`- CSS / token files: ${buckets.css.length}`);
console.log(`- Svelte components (.svelte): ${buckets.svelteComponents.length}`);
console.log(`- Svelte pages (+page.svelte): ${buckets.sveltePages.length}`);
console.log(`- Svelte layouts (+layout.svelte): ${buckets.svelteLayouts.length}`);
console.log(`- Svelte error pages (+error.svelte): ${buckets.svelteErrors.length}`);
console.log(`- Rune modules (.svelte.ts): ${buckets.svelteRuneModules.length}`);
console.log(`- BFF API routes (+server.ts): ${buckets.serverRoutes.length}`);
console.log(`- Route load/redirect files (+page/+layout.ts): ${buckets.routeLoads.length}`);
console.log(`- Server hooks (hooks.server.ts): ${buckets.hooksServer.length}\n`);

console.log('## 2. Recommended Target Stack');
if (buckets.serverRoutes.length > 0 || buckets.hooksServer.length > 0) {
  console.log(
    `- **Next.js App Router (React 19 + TypeScript, output: 'standalone')** — detected ${buckets.serverRoutes.length} BFF +server.ts route(s) and ${buckets.hooksServer.length} server hook(s).`,
  );
  console.log(
    '- Alternative: React Router v7 (Framework Mode) if you want to stay on Vite.',
  );
} else {
  console.log('- **Vite + React 19 + TypeScript** (or Next.js App Router if SSR is desired) — no SvelteKit server routes detected.');
}
console.log('');

console.log('## 3. Svelte 5 / SvelteKit Pattern Survey');
for (const { label, hits, files } of patternStats) {
  console.log(`- ${label.padEnd(34)} ${String(hits).padStart(5)} hits (${files} files)`);
}
if (legacyStats.length > 0) {
  console.log('\n### WARNING: Svelte 4 Legacy Syntax Detected');
  for (const { label, hits, files } of legacyStats) {
    console.log(`- ${label.padEnd(34)} ${String(hits).padStart(5)} hits (${files} files)`);
  }
} else {
  console.log('- Svelte 4 legacy syntax: 0 hits (pure Svelte 5)');
}
console.log('');

if (pkgReport) {
  console.log('## 4. Dependency Migration Map');
  console.log('### Swap 1:1');
  for (const s of pkgReport.swap) console.log(`- ${s}`);
  console.log('### Remove (Svelte-specific)');
  for (const r of pkgReport.remove) console.log(`- ${r}`);
  console.log(`### Keep as-is (${pkgReport.keep.length} packages)`);
  console.log(`- ${pkgReport.keep.join(', ')}\n`);
}

console.log('## 5. Top 15 Migration Hotspots (Size + Risk Signals)');
for (const h of hotspotScores.slice(0, 15)) {
  const tags = h.risks.length ? ` [${h.risks.join(', ')}]` : '';
  console.log(`- ${h.file} (${h.lines} lines)${tags}`);
}
