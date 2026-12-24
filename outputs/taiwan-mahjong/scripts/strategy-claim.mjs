// 該不該吃碰：遇到能吃碰的一手，用同一副牌分別叫和過，之後都照均衡打法打完。
// 先跑 npm run check，再執行 node scripts/strategy-claim.mjs <資料夾> [局數=25000]，寫入 src/strategy-claim.ts（9 個程序約 13 分鐘）；重跑時機同 strategy-push.mjs。
import { fork } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { finishHand, play, settle, startHand, turnOf } from '../dist/strategy-drill.js';
import { chooseBalanced } from '../dist/strategy-policy.js';

const BASE = 4_300_000, PARTS = Math.max(1, Math.min(9, availableParallelism() - 3)); // 種子和其他統計、題庫、精選實戰都不重疊。
const [dir, hands = '25000', part] = process.argv.slice(2), run = work => { let step; do step = work.next(); while (!step.done); return step.value; };
if (!dir) throw new Error('用法：node scripts/strategy-claim.mjs <資料夾> [局數]');
function shard(part) {
  let state = part + 1; const rows = [];
  const random = () => { state = (state + 0x6d2b79f5) >>> 0; let x = Math.imul(state ^ state >>> 15, 1 | state); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  for (let seed = BASE + part; seed < BASE + +hands; seed += PARTS) {
    let session = run(settle(startHand(seed))); const picked = {};
    for (;;) {
      const { kind, observation, report } = turnOf(session);
      if (kind === 'over') break;
      const pass = report?.options.find(o => o.type === 'PASS'), claims = report?.options.filter(o => o.type === 'CHI' || o.type === 'PON') ?? [];
      if (pass && claims.length) {
        const claim = claims.reduce((a, b) => b.net > a.net ? b : a), closer = pass.shanten - claim.shanten;
        if (closer >= 0) { // 叫了反而離聽牌更遠的不用比。
          const cell = Math.min(claim.shanten, 3) * 2 + (closer ? 0 : 1), p = picked[cell] ??= { seen: 0 };
          if (random() * ++p.seen < 1) Object.assign(p, { session, claim, pass }); // 每局每格只留一手，避免同一局重複計算。
        }
      }
      session = run(play(session, chooseBalanced(observation, undefined, report)));
    }
    for (const [cell, { session: at, claim, pass }] of Object.entries(picked)) rows.push([+cell, claim.net - pass.net, run(finishHand(at, claim.intent)).delta[0] - run(finishHand(at, pass.intent)).delta[0]]);
  }
  writeFileSync(`${dir}/claim-${part}.json`, JSON.stringify(rows));
}
if (part !== undefined) shard(+part);
else {
  mkdirSync(dir, { recursive: true });
  await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((resolve, reject) => fork(fileURLToPath(import.meta.url), [dir, hands, String(i)]).on('exit', code => code ? reject(new Error(`第 ${i} 份失敗`)) : resolve()))));
  const rows = Array.from({ length: PARTS }, (_, i) => JSON.parse(readFileSync(`${dir}/claim-${i}.json`, 'utf8'))).flat();
  const cells = Array.from({ length: 8 }, (_, c) => { const list = rows.filter(r => r[0] === c), mean = i => list.reduce((n, r) => n + r[i], 0) / list.length, gain = mean(2);
    return { count: list.length, predicted: +mean(1).toFixed(1), gain: +gain.toFixed(1), margin: +(1.96 * Math.sqrt(list.reduce((n, r) => n + (r[2] - gain) ** 2, 0) / list.length / (list.length - 1))).toFixed(1) }; });
  const result = { hands: +hands, count: rows.length, cells: [0, 1, 2, 3].map(s => cells.slice(s * 2, s * 2 + 2)) };
  console.table(cells);
  writeFileSync(new URL('../src/strategy-claim.ts', import.meta.url), `// 由 scripts/strategy-claim.mjs 產生，請勿手改。cells[叫完離聽牌 0／1／2／3 張以上][比過更近一步／沒有更近]：叫比過平均多幾分（95% 區間 ±margin）。\ntype Cell = { count: number; predicted: number; gain: number; margin: number };\nexport const CLAIM: { hands: number; count: number; cells: Cell[][] } = ${JSON.stringify(result)};\n`);
}
