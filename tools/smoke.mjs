/* Headless smoke test: loads ai-engine.js with stubbed browser globals and
   exercises the offline Game Master, butler planner, and save-code codec. */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
let failures = 0;
const check = (cond, msg) => { if (cond) console.log('ok  : ' + msg); else { failures++; console.error('FAIL: ' + msg); } };

/* --- stubs --- */
const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k)
};
const windowStub = {};
const fetchStub = async () => { throw new Error('network disabled in smoke test'); };

const code = readFileSync(join(ROOT, 'ai-engine.js'), 'utf8');
new Function('window', 'localStorage', 'fetch', code)(windowStub, localStorage, fetchStub);
const AI = windowStub.AIEngine;
check(!!AI, 'ai-engine.js loads and exposes AIEngine');
check(!AI.hasKey(), 'no key configured -> offline mode');
check(AI.settings.model === 'qwen/qwen4-35b-a3b', 'default model is qwen/qwen4-35b-a3b');

const state = {
  char: { name: 'Test', city: 'calcutta', identity: 'Anonymous Commoner', powers: 'x' },
  dateLabel: '4 June 1905', heat: 10, myth: 5, treasury: 1500,
  control: { calcutta: 30 }, log: []
};

/* offline turn resolution for several action types */
const cases = [
  ['Raid the garrison armoury', ['raid']],
  ['Sabotage the railway and ambush the supply train', ['sabotage']],
  ['Quietly grow our wealth through the mills', ['wealth']],
  ['Print leaflets and spread the legend', ['propaganda']],
  ['Do something completely unparsable zzz', ['observe']]
];
for (const [text, expected] of cases) {
  const r = await AI.processTurn(state, text);
  check(r && r.ok && r.source === 'offline', `offline turn ok for "${text.slice(0, 34)}…"`);
  check(typeof r.heat === 'undefined' && Number.isFinite(r.effects.heat) && Number.isFinite(r.effects.myth) && Number.isFinite(r.effects.treasury), 'effects numeric');
  check(r.effects.days >= 1 && r.effects.days <= 3, 'days within 1..3');
  check(!!r.headline && r.headline.length < 140, 'headline present');
  check(!!r.telegraph, 'telegraph present');
  check(r.arena === null || (r.arena && ['raid', 'ambush', 'clash'].includes(r.arena.type)), 'arena field valid');
}

/* key configured but network fails -> must still fall back, never throw */
localStorage.setItem('osi_nim_key', 'placeholder-not-a-real-key');
check(AI.hasKey(), 'key detected when stored');
const r2 = await AI.processTurn(state, 'Raid the garrison');
check(r2.ok && r2.source === 'offline', 'NIM failure falls back to offline engine gracefully');

/* butler planner offline */
const plan = await AI.butlerPlan(state, 'Expand our secret wealth quietly');
check(typeof plan === 'string' && plan.length > 5 && plan.length < 220, 'butler plans an action offline: "' + plan + '"');
const plan2 = await AI.butlerPlan(state, 'Sabotage British railways in Bengal');
check(/rail|train|supply|line/i.test(plan2), 'butler targets railways for rail goal: "' + plan2 + '"');

/* save-code codec round trip (mirrors game.js implementation) */
const encodeSave = (o) => Buffer.from(JSON.stringify(o), 'utf8').toString('base64');
const decodeSave = (c) => JSON.parse(Buffer.from(c, 'base64').toString('utf8'));
const payload = { savedAt: Date.now(), state: { char: { name: 'Kabir «the Smoke» Sen ✓' }, heat: 42 } };
const round = decodeSave(encodeSave(payload));
check(round.state.char.name === payload.state.char.name, 'save code round-trips unicode payload');

/* key storage is never written into files by the engine itself */
check(!code.includes('nvapi-') || !/nvapi-[A-Za-z0-9]{16,}/.test(code), 'ai-engine.js contains no literal key');

console.log(failures === 0 ? '\nSMOKE TEST PASSED ✔' : `\n${failures} SMOKE CHECK(S) FAILED ✘`);
process.exit(failures === 0 ? 0 : 1);