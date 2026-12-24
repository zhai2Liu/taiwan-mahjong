// 該衝還是該退：遇到「最攻的打法比較危險」的一手，用同一副牌分別衝和退，之後都照均衡打法打完；順便統計各種牌真的放槍給一家的比例。
// 先跑 npm run check，再執行 node scripts/strategy-push.mjs <資料夾> [局數=60000]，寫入 src/strategy-push.ts（9 個程序約 15 分鐘）；改了模型或 ai.ts 要重跑，頁面結論由 strategy-drill 測試核對。
import { fork } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { winningTiles } from '../dist/hand.js';
import { finishHand, play, settle, startHand, turnOf } from '../dist/strategy-drill.js';
import { chooseBalanced } from '../dist/strategy-policy.js';
import { kindOf } from '../dist/tiles.js';

const BASE = 4_000_000, RISK = [0.02, 0.05, 0.1, 0.2, 1.01], LATE = 8, PARTS = Math.max(1, Math.min(9, availableParallelism() - 3)); // 種子和校準、準確度、題庫、精選實戰都不重疊。
const TAGS = ['ownDiscard', 'fewLeft', 'liveHonor', 'edge', 'suji', 'plain', 'middle', 'sameSuit'], meldCol = n => Math.max(0, Math.min(3, n - 1));
const [dir, hands = '60000', part] = process.argv.slice(2), run = work => { let step; do step = work.next(); while (!step.done); return step.value; };
if (!dir) throw new Error('用法：node scripts/strategy-push.mjs <資料夾> [局數]');
function shard(part) {
  let state = part + 1; const rows = [], danger = TAGS.map(() => Array.from({ length: 4 }, () => [0, 0]));
  const random = () => { state = (state + 0x6d2b79f5) >>> 0; let x = Math.imul(state ^ state >>> 15, 1 | state); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  for (let seed = BASE + part; seed < BASE + +hands; seed += PARTS) {
    let session = run(settle(startHand(seed))); const picked = {};
    for (;;) {
      const { kind, observation, report } = turnOf(session);
      if (kind === 'over') break;
      const intent = chooseBalanced(observation, undefined, report);
      if (report && intent.type === 'DISCARD') {
        const { attacker: go, defender: fold } = report;
        // 真實聽牌只用來統計結果，不影響任何選擇。
        for (const { seat, melds, discards } of report.opponents) if (discards >= LATE) {
          const p = session.game.players[seat], waits = new Set(p.restrictions.passedWin ? [] : winningTiles(p.concealed.map(kindOf), p.melds));
          for (const x of report.options) { const row = danger[TAGS.indexOf(x.risks.find(r => r.seat === seat).tag)]; if (row) { const cell = row[meldCol(melds)]; cell[0]++; cell[1] += +waits.has(x.kind); } }
        }
        if (go.winRate && go.dealIn >= RISK[0] && go.dealIn - fold.dealIn >= RISK[0]) {
          const cell = Math.min(go.shanten, 2) * 4 + RISK.findIndex((x, i) => go.dealIn < RISK[i + 1]), p = picked[cell] ??= { seen: 0 };
          if (random() * ++p.seen < 1) Object.assign(p, { session, go, fold, own: report.balanced.id }); // 每局每格只留一手，避免同一局重複計算。
        }
      }
      session = run(play(session, intent));
    }
    for (const [cell, { session: at, go, fold, own }] of Object.entries(picked)) rows.push([+cell, go.net - fold.net, run(finishHand(at, go.intent)).delta[0] - run(finishHand(at, fold.intent)).delta[0], own === go.id ? 1 : own === fold.id ? -1 : 0]);
  }
  writeFileSync(`${dir}/push-${part}.json`, JSON.stringify({ rows, danger }));
}
if (part !== undefined) shard(+part);
else {
  mkdirSync(dir, { recursive: true });
  await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((resolve, reject) => fork(fileURLToPath(import.meta.url), [dir, hands, String(i)]).on('exit', code => code ? reject(new Error(`第 ${i} 份失敗`)) : resolve()))));
  const parts = Array.from({ length: PARTS }, (_, i) => JSON.parse(readFileSync(`${dir}/push-${i}.json`, 'utf8'))), rows = parts.flatMap(p => p.rows);
  const cells = Array.from({ length: 12 }, (_, c) => { const list = rows.filter(r => r[0] === c), mean = i => list.reduce((n, r) => n + r[i], 0) / list.length, gain = mean(2);
    return { count: list.length, predicted: +mean(1).toFixed(1), gain: +gain.toFixed(1), margin: +(1.96 * Math.sqrt(list.reduce((n, r) => n + (r[2] - gain) ** 2, 0) / list.length / (list.length - 1))).toFixed(1) }; });
  const danger = Object.fromEntries(TAGS.map((tag, t) => [tag, Array.from({ length: 4 }, (_, m) => { const [n, hit] = parts.reduce((a, p) => [a[0] + p.danger[t][m][0], a[1] + p.danger[t][m][1]], [0, 0]); return { count: n, rate: n < 300 ? null : +(hit / n).toFixed(4) }; })])); // 次數太少的不列。
  const result = { hands: +hands, count: rows.length, edges: RISK.slice(0, 4), cells: [0, 1, 2].map(s => cells.slice(s * 4, s * 4 + 4)), danger };
  console.table(cells); console.table(Object.fromEntries(Object.entries(danger).map(([k, v]) => [k, v.map(x => `${x.rate === null ? '—' : (x.rate * 100).toFixed(1) + '%'} /${x.count}`)])));
  writeFileSync(new URL('../src/strategy-push.ts', import.meta.url), `// 由 scripts/strategy-push.mjs 產生，請勿手改。cells[離聽牌 0／1／2 張以上][放槍率 2–5／5–10／10–20／20% 以上]：衝比退平均多幾分（95% 區間 ±margin）。\n// danger[牌的線索][那家亮 0–1／2／3／4 組以上]：牌河 8 張以後，那張牌真的會放槍給那一家的比例。\ntype Cell = { count: number; predicted: number; gain: number; margin: number };\nexport const PUSH: { hands: number; count: number; edges: number[]; cells: Cell[][]; danger: Record<${TAGS.map(t => `'${t}'`).join(' | ')}, { count: number; rate: number | null }[]> } = ${JSON.stringify(result)};\n`);
}
