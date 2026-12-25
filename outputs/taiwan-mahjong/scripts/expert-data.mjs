// 「老手數據」頁的統計。自家照均衡打法，其他三家是正式電腦。
// 先跑 npm run check，再執行 node scripts/expert-data.mjs <資料夾> [局數=60000]，寫入 src/expert-data.ts（9 個程序約 25 分鐘）；改了係數、桌規或 ai.ts 就要重跑，頁面結論由 expert 測試核對。
import { fork } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createGame } from '../dist/engine.js';
import { winningTiles } from '../dist/hand.js';
import { finishHand, play, settle, startHand, turnOf } from '../dist/strategy-drill.js';
import { chooseBalanced } from '../dist/strategy-policy.js';
import { kindOf } from '../dist/tiles.js';

const BASE = 8_000_000, PARTS = Math.max(1, Math.min(9, availableParallelism() - 3)); // 種子和校準、其他統計、題庫、精選實戰都不重疊。
const [dir, hands = '60000', part] = process.argv.slice(2), run = work => { let step; do step = work.next(); while (!step.done); return step.value; };
if (!dir) throw new Error('用法：node scripts/expert-data.mjs <資料夾> [局數]');
const band = (x, edges) => edges.findLastIndex(e => x >= e);
const LIVE = [1, 3, 5, 7, 9, 13], TURN = [1, 5, 7, 9, 11, 13], RIVER = [1, 5, 9, 13], MELDS = [0, 2, 3, 4], EARLY = [0, 4, 8], SLOWER = [0, 0.1, 0.15, 0.2];
const ron = r => r.source === 'ron' || r.source === 'robKong';

function shard(part) {
  let state = part + 1; const all = {};
  const random = () => { state = (state + 0x6d2b79f5) >>> 0; let x = Math.imul(state ^ state >>> 15, 1 | state); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  // 每局先合計再累加：同一局的多次觀察彼此相關，誤差以局為單位算。
  const add = (key, m, k) => { const a = all[key] ??= [0, 0, 0, 0, 0]; a[0] += m; a[1] += k; a[2] += m * m; a[3] += k * k; a[4] += m * k; };
  for (let seed = BASE + part; seed < BASE + +hands; seed += PARTS) {
    let session = run(settle(startHand(seed))), ready = null, end; const picked = {}, seen = {}, dealer = session.game.dealer === 0;
    const pick = (key, value) => { const p = picked[key] ??= { times: 0 }; if (random() * ++p.times < 1) Object.assign(p, value); }; // 每局每格只留一手。
    for (;;) {
      const { kind, observation: o, report } = turnOf(session);
      if (kind === 'over') { end = o.settlement; break; }
      const intent = chooseBalanced(o, undefined, report), turn = session.game.players[0].discardHistory.length;
      if (report && intent.type === 'DISCARD') {
        const mine = report.options.find(x => x.kind === kindOf(intent.tileId));
        if (!ready && mine.shanten === 0) { const left = o.self.concealed.filter(t => t !== intent.tileId).map(kindOf), waits = winningTiles(left, o.self.melds); ready = { turn: turn + 1, live: mine.improving, waits, open: o.self.melds.length }; }
        // 對手真的聽牌沒有，只用來統計，不影響任何選擇。
        for (const { seat, melds, discards } of report.opponents) if (discards) { const p = session.game.players[seat], key = `tenpai|${band(melds, MELDS)}|${band(discards, RIVER)}`, s = seen[key] ??= [0, 0]; s[0]++; s[1] += +(winningTiles(p.concealed.map(kindOf), p.melds).length > 0); }
        const fast = report.options.reduce((a, b) => b.winRate > a.winRate ? b : a), big = report.options.filter(x => x.winTai >= fast.winTai + 0.999 && x.winRate && Math.abs(x.dealIn - fast.dealIn) < 0.02).sort((a, b) => b.net - a.net)[0];
        if (big) pick(`big|${band(fast.winRate - big.winRate, SLOWER)}`, { session, a: big.intent, b: fast.intent });
      }
      const pass = report?.options.find(x => x.type === 'PASS'), claim = report?.options.find(x => x.type === 'CHI' || x.type === 'PON');
      if (pass && claim && pass.shanten > claim.shanten) pick(`claim|${+!pass.closed}|${band(turn, EARLY)}`, { session, a: claim.intent, b: pass.intent });
      session = run(play(session, intent));
    }
    const won = +(end.winner === 0), got = end.delta[0];
    for (const [key, [m, k]] of Object.entries(seen)) add(key, m, k);
    add(`role|${+dealer}|score`, 1, got); add(`role|${+dealer}|win`, 1, won); add(`role|${+dealer}|dealIn`, 1, +(got < 0 && ron(end)));
    if (won) { add(`role|${+dealer}|points`, 1, got); add(`tai|${Math.min(8, end.score.tai)}`, 1, got); add('selfDraw', 1, +!ron(end)); }
    if (!ready) add('never', 1, got);
    else {
      const { live, waits, turn } = ready, t = band(turn, TURN), only = waits.length === 1 && live >= 1 ? waits[0] : null;
      add(`ready|${t}|score`, 1, got); add(`ready|${t}|win`, 1, won);
      if (live) { add(`live|${band(live, LIVE)}`, 1, won); add(`kinds|${Math.min(3, waits.length)}|${band(live, LIVE)}`, 1, won); }
      if (only) add(`single|${only[1] === 'z' ? 0 : '19'.includes(only[0]) ? 1 : '28'.includes(only[0]) ? 2 : 3}|${Math.min(live, 3)}`, 1, won);
    }
    for (const [key, { session: at, a, b }] of Object.entries(picked)) { const [x, y] = [a, b].map(i => run(finishHand(at, i))); add(key, 1, x.delta[0] - y.delta[0]); add(`${key}|a`, 1, +(x.winner === 0)); add(`${key}|b`, 1, +(y.winner === 0)); }
    // 連莊：同一副牌自家當莊，只改連莊次數。四分之一的局數就夠。
    if (seed % 4 === 0) { const got = [0, 1, 2, 3].map(streak => { let s = startHand(seed); s = run(settle({ ...s, game: { ...createGame({ seed: s.game.wallRandom || 1, dealer: 0, matchId: 'expert' }), streak } })); for (;;) { const { kind, observation, report } = turnOf(s); if (kind === 'over') return observation.settlement.delta[0]; s = run(play(s, chooseBalanced(observation, undefined, report))); } }); got.forEach((x, i) => { add(`streak|${i}`, 1, x); if (i) add(`streakGain|${i}`, 1, x - got[0]); }); }
  }
  writeFileSync(`${dir}/expert-${part}.json`, JSON.stringify(all));
}
if (part !== undefined) shard(+part);
else {
  mkdirSync(dir, { recursive: true });
  await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((resolve, reject) => fork(fileURLToPath(import.meta.url), [dir, hands, String(i)]).on('exit', code => code ? reject(new Error(`第 ${i} 份失敗`)) : resolve()))));
  const total = {}; for (let i = 0; i < PARTS; i++) for (const [k, a] of Object.entries(JSON.parse(readFileSync(`${dir}/expert-${i}.json`, 'utf8')))) (total[k] ??= [0, 0, 0, 0, 0]).forEach((_, j) => { total[k][j] += a[j]; });
  const digits = k => /score|points|streak|never|tai\||^(big|claim)\|[\d|]+$/.test(k) ? 1 : 4;
  const cells = Object.fromEntries(Object.entries(total).sort(([a], [b]) => a < b ? -1 : 1).map(([k, [m, s, mm, ss, ms]]) => { const v = s / m; return [k, [m, +v.toFixed(digits(k)), +(1.96 * Math.sqrt(Math.max(0, ss - 2 * v * ms + v * v * mm)) / m).toFixed(digits(k))]]; }));
  console.log(Object.entries(cells).map(([k, [n, v, e]]) => `${k} ${v}±${e} n${n}`).join('\n'));
  writeFileSync(new URL('../src/expert-data.ts', import.meta.url), `// 由 scripts/expert-data.mjs 產生，請勿手改。每格是 [樣本數, 平均, 95% 區間 ±]；鍵的分組界線見 edges。\nexport type Cell = readonly [count: number, value: number, margin: number];\nexport const EXPERT: { hands: number; edges: Record<string, number[]>; cells: Record<string, Cell> } = ${JSON.stringify({ hands: +hands, edges: { LIVE, TURN, RIVER, MELDS, EARLY, SLOWER }, cells })};\n`);
}
