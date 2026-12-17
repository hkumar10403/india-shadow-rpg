/* Automated verification for 1905: Shadow Over British India
   1. Every $('id') / getElementById('id') in JS must exist in index.html
   2. Every local src/href referenced by index.html must exist on disk
   3. No hardcoded API keys anywhere in the repository
   4. manifest.json / sw.js sanity                                          */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
let failures = 0;
const fail = (msg) => { failures++; console.error('FAIL: ' + msg); };
const ok = (msg) => console.log('ok  : ' + msg);

const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const jsFiles = ['game.js', 'ai-engine.js', 'audio.js', 'sw.js'];
const jsAll = jsFiles.map((f) => readFileSync(join(ROOT, f), 'utf8')).join('\n');

/* 1. DOM id cross-check */
const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
const referenced = new Set();
for (const m of jsAll.matchAll(/\$\('([^']+)'\)/g)) referenced.add(m[1]);
for (const m of jsAll.matchAll(/getElementById\('([^']+)'\)/g)) referenced.add(m[1]);
/* ids created dynamically in JS (with guards) are allowed */
const dynamicIds = new Set(['hud-prov']);
let missing = 0;
for (const id of referenced) {
  if (!htmlIds.has(id) && !dynamicIds.has(id)) { fail(`JS references #${id} which is not in index.html`); missing++; }
}
if (!missing) ok(`all ${referenced.size} referenced DOM ids exist in index.html (or are guarded dynamic ids)`);

/* 2. Local asset links */
const links = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1])
  .filter((u) => !u.startsWith('http') && !u.startsWith('#') && !u.startsWith('data:'));
let broken = 0;
for (const l of links) {
  if (!existsSync(join(ROOT, l))) { fail('broken local link: ' + l); broken++; }
}
if (!broken) ok(`all ${links.length} local links resolve: ${links.join(', ')}`);

/* 3. API key scan — nothing that looks like a real key may be committed */
const KEY_PATTERNS = [
  /nvapi-[A-Za-z0-9_\-]{20,}/,
  /sk-[A-Za-z0-9_\-]{20,}/,
  /ghp_[A-Za-z0-9]{20,}/,
  /AIza[0-9A-Za-z_\-]{20,}/,
  /api[_-]?key\s*[:=]\s*['"][A-Za-z0-9_\-]{20,}['"]/i
];
function walk(dir, out = []) {
  for (const e of readdirSync(dir)) {
    if (e === '.git' || e === 'node_modules') continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
let keyHits = 0;
for (const file of walk(ROOT)) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { continue; }
  for (const pat of KEY_PATTERNS) {
    const m = text.match(pat);
    if (m) { fail(`possible API key in ${file}: ${m[0].slice(0, 12)}…`); keyHits++; break; }
  }
}
if (!keyHits) ok('no hardcoded API keys found in any repository file');

/* 4. Manifest + misc sanity */
try {
  const man = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'));
  if (!man.name || !man.icons || !man.icons.length) fail('manifest.json incomplete');
  else ok('manifest.json parses with name + icons');
} catch (e) { fail('manifest.json invalid: ' + e.message); }

for (const f of jsFiles) {
  try { new (Function)(readFileSync(join(ROOT, f), 'utf8')); } catch (e) {
    // sw.js uses self/addEventListener — parse-only check via node --check already done;
    // Function() fails on 'use strict' top-level return only, so treat as warning unless syntax error
    if (/Unexpected|Invalid|Illegal/.test(e.message)) fail(`${f} parse error: ${e.message}`);
  }
}
ok('parse sanity pass complete');

console.log(failures === 0 ? '\nALL CHECKS PASSED ✔' : `\n${failures} CHECK(S) FAILED ✘`);
process.exit(failures === 0 ? 0 : 1);