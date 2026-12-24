// 建議準不準：每局抽幾手，把均衡的選擇和另一個排前面的候選用同一副牌各打到底，比對「模型說差幾分」和實際差幾分。
// 先跑 npm run check，再執行 node scripts/strategy-gap.mjs <資料夾> [局數=20000]，寫入 src/strategy-gap.ts（9 個程序約 8 分鐘）。
import { fork } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { finishHand, play, settle, startHand, turnOf } from '../dist/strategy-drill.js';
import { chooseBalanced } from '../dist/strategy-policy.js';

const BASE = 3_000_000, EDGES = [0, 1, 3, 6, 12, Infinity], PARTS = Math.max(1, Math.min(9, availableParallelism() - 3)); // 種子和校準、題庫、精選實戰都不重疊。
const [dir, hands = '20000', part] = process.argv.slice(2), run = work => { let step; do step = work.next(); while (!step.done); return step.value; };
if (!dir) throw new Error('用法：node scripts/strategy-gap.mjs <資料夾> [局數]');
function shard(part) {
  let state = part + 1; const rows = [];
  const random = () => { state = (state + 0x6d2b79f5) >>> 0; let x = Math.imul(state ^ state >>> 15, 1 | state); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  for (let seed = BASE + part; seed < BASE + +hands; seed += PARTS) {
    let session = run(settle(startHand(seed))), claimed = false; const picked = [];
    for (;;) {
      const { kind, observation, report } = turnOf(session);
      if (kind === 'over') { for (const { gap, other } of picked) rows.push([seed, gap, observation.settlement.delta[0] - other]); break; }
      const intent = chooseBalanced(observation, undefined, report);
      // 剛吃碰完的打牌已在吃碰時比較過；離聽牌還遠的手很多而且差距小，抽少一點。
      if (report && !claimed && report.options.length > 1 && report.balanced.intent === intent && random() < (report.balanced.shanten >= 4 ? 0.15 : 0.6)) {
        const others = report.options.slice(1, 5), alt = others[Math.floor(random() * others.length)];
        picked.push({ gap: report.balanced.net - alt.net, other: run(finishHand(session, alt.intent)).delta[0] });
      }
      claimed = intent.type === 'CHI' || intent.type === 'PON'; session = run(play(session, intent));
    }
  }
  writeFileSync(`${dir}/gap-${part}.json`, JSON.stringify(rows));
}
if (part !== undefined) shard(+part);
else {
  mkdirSync(dir, { recursive: true });
  await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((resolve, reject) => fork(fileURLToPath(import.meta.url), [dir, hands, String(i)]).on('exit', code => code ? reject(new Error(`第 ${i} 份失敗`)) : resolve()))));
  const rows = Array.from({ length: PARTS }, (_, i) => JSON.parse(readFileSync(`${dir}/gap-${i}.json`, 'utf8'))).flat();
  const measure = list => {
    const mean = i => list.reduce((n, r) => n + r[i], 0) / list.length, actual = mean(2), groups = {};
    for (const [seed, , got] of list) groups[seed] = (groups[seed] ?? 0) + got - actual; // 同一局的多次比較彼此相關，誤差以局為單位。
    return { count: list.length, predicted: +mean(1).toFixed(1), actual: +actual.toFixed(1), margin: +(1.96 * Math.sqrt(Object.values(groups).reduce((n, x) => n + x * x, 0)) / list.length).toFixed(1) };
  };
  const result = { hands: +hands, all: measure(rows), bins: EDGES.slice(1).map((to, i) => ({ from: EDGES[i], ...measure(rows.filter(r => r[1] >= EDGES[i] && r[1] < to)) })) };
  console.table([result.all, ...result.bins]);
  writeFileSync(new URL('../src/strategy-gap.ts', import.meta.url), `// 由 scripts/strategy-gap.mjs 產生，請勿手改。模型說均衡多幾分（predicted），和同一副牌各打到底的實際平均差（actual ± margin，95% 區間）。\ntype Gap = { count: number; predicted: number; actual: number; margin: number };\nexport const GAP: { hands: number; all: Gap; bins: (Gap & { from: number })[] } = ${JSON.stringify(result)};\n`);
}
