// 「老手數據」頁的統計。自家照均衡打法，另外三家可換：ai＝牌室裡的電腦；careful＝三家也照均衡打法（會防守）；eager＝三家只選最攻的牌（不防守）。
// 先跑 npm run check，再執行 node scripts/expert-data.mjs <資料夾> <ai|careful|eager> <局數>，三種都跑完後執行 node scripts/expert-data.mjs <資料夾> write，寫入 src/expert-data.ts。
// 改了係數、桌規或 ai.ts 就要重跑；頁面結論由 expert 測試核對。
import { fork } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { chooseAction } from '../dist/ai.js';
import { applyAction, createGame, getObservation, legalActions } from '../dist/engine.js';
import { winningTiles } from '../dist/hand.js';
import { evaluateStrategy } from '../dist/strategy.js';
import { chooseBalanced } from '../dist/strategy-policy.js';
import { kindOf } from '../dist/tiles.js';

const BASE = 8_000_000, PARTS = Math.max(1, Math.min(9, availableParallelism() - 3)), SETS = ['ai', 'careful', 'eager']; // 種子和校準、其他統計、題庫、精選實戰都不重疊。
const [dir, mode, hands = '60000', part] = process.argv.slice(2);
if (!dir || ![...SETS, 'write'].includes(mode)) throw new Error('用法：node scripts/expert-data.mjs <資料夾> <ai|careful|eager|write> [局數]');
const band = (x, edges) => edges.findLastIndex(e => x >= e);
const LIVE = [1, 3, 5, 7, 9, 13], TURN = [1, 5, 7, 9, 11, 13], RIVER = [1, 5, 9, 13], MELDS = [0, 2, 3, 4], EARLY = [0, 4, 8], SLOWER = [0, 0.1, 0.15, 0.2], RISK = [0.02, 0.05, 0.1, 0.2], LEFT = [0, 3, 5, 9], LATE = 8;
const TAGS = ['ownDiscard', 'fewLeft', 'liveHonor', 'edge', 'suji', 'plain', 'middle', 'sameSuit'], CLASS = { liveHonor: 0, edge: 1, suji: 1, plain: 2, middle: 2, sameSuit: 2 }; // 速查表：字牌／一九與筋牌／其他二～八。
const ron = r => r.source === 'ron' || r.source === 'robKong', spread = seed => (Math.imul(seed, 2654435761) >>> 0) || 1;

/** 三家的打法；電腦的隨機狀態要跟著分岔點複製，同一副牌的兩種打法才從同樣的起點打完。 */
function rivals(seed, state = [1, 2, 3, 4].map(n => spread(seed * 4 + n))) {
  const act = (o, seat) => {
    if (mode === 'ai') { const d = chooseAction(o, o.legalActions, state[seat]); state[seat] = d.randomState; return d.intent; }
    const report = evaluateStrategy(o), intent = chooseBalanced(o, undefined, report);
    return mode === 'careful' || !report || intent.type === 'WIN' || intent.type.startsWith('KAN') ? intent : report.attacker.intent;
  };
  return { act, copy: () => rivals(seed, [...state]) };
}
const apply = (s, actor, intent) => { const r = applyAction(s, { opId: `${s.version}:${actor}`, matchId: s.matchId, handId: s.handId, version: s.version, actor, intent }); if (!r.ok) throw new Error(r.error); return r.state; };
/** 從 s 打到結束；mine 決定自家每一手。 */
function finish(s, others, mine = (o) => chooseBalanced(o)) {
  while (s.phase !== 'handResult') {
    let actor = 'engine', intent = legalActions(s, 'engine')[0];
    if (!intent) { actor = [0, 1, 2, 3].find(x => legalActions(s, x).length); const o = getObservation(s, actor); intent = actor ? others.act(o, actor) : mine(o, s); }
    s = apply(s, actor, intent);
  }
  return s.settlement;
}

function shard(part) {
  let state = part + 1; const all = {};
  const random = () => { state = (state + 0x6d2b79f5) >>> 0; let x = Math.imul(state ^ state >>> 15, 1 | state); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  // 每局先合計再累加：同一局的多次觀察彼此相關，誤差以局為單位算。
  const add = (key, m, k) => { const a = all[key] ??= [0, 0, 0, 0, 0]; a[0] += m; a[1] += k; a[2] += m * m; a[3] += k * k; a[4] += m * k; };
  for (let seed = BASE + part; seed < BASE + +hands; seed += PARTS) {
    const start = streak => { const s = createGame({ seed: spread(seed), dealer: seed % 4, matchId: 'expert' }); return streak === undefined ? s : { ...createGame({ seed: spread(seed), dealer: 0, matchId: 'expert' }), streak }; };
    const others = rivals(seed), picked = {}, seen = {}; let ready = null; const first = start(), dealer = first.dealer === 0;
    const pick = (key, value) => { const p = picked[key] ??= { times: 0 }; if (random() * ++p.times < 1) Object.assign(p, value, { others: others.copy() }); }; // 每局每格只留一手。
    const count = (key, hit) => { const c = seen[key] ??= [0, 0]; c[0]++; c[1] += +hit; };
    const end = finish(first, others, (o, s) => {
      const report = evaluateStrategy(o), intent = chooseBalanced(o, undefined, report), turn = s.players[0].discardHistory.length;
      if (report && intent.type === 'DISCARD') {
        const mine = report.options.find(x => x.kind === kindOf(intent.tileId)), { attacker: go, defender: fold } = report;
        if (!ready && mine.shanten === 0) { const left = o.self.concealed.filter(t => t !== intent.tileId).map(kindOf); ready = { turn: turn + 1, live: mine.improving, waits: winningTiles(left, o.self.melds) }; }
        // 對手真的聽什麼，只用來統計，不影響任何選擇。
        for (const { seat, melds, discards } of report.opponents) if (discards) {
          const p = s.players[seat], waits = new Set(winningTiles(p.concealed.map(kindOf), p.melds)), can = p.restrictions.passedWin ? new Set() : waits, m = band(melds, MELDS);
          count(`tenpai|${m}|${band(discards, RIVER)}`, waits.size > 0);
          if (discards >= LATE) for (const x of report.options) { const tag = x.risks.find(r => r.seat === seat).tag; if (TAGS.includes(tag)) count(`danger|${tag}|${m}`, can.has(x.kind)); }
        }
        // 衝或退：衝＝進攻最好的那張，退＝最安全的那張。最像聽牌的那家＝亮最多組，同組數取模型認為較可能聽牌的。
        const scary = report.opponents.reduce((a, b) => b.melds > a.melds || b.melds === a.melds && b.tenpai > a.tenpai ? b : a), type = CLASS[go.risks.find(r => r.seat === scary.seat).tag];
        if (go.winRate && go !== fold && type !== undefined && fold.dealIn < 0.01 && go.dealIn - fold.dealIn >= 0.005) {
          const away = Math.min(go.shanten, 2), m = band(scary.melds, MELDS);
          pick(`push|${away}|${m}`, { s, a: go.intent, b: fold.intent, keys: [`look|${away}|${m}|${type}`, `time|${away}|${band(o.available / 4, LEFT)}|${+(go.dealIn >= 0.1)}`, ...(go.dealIn >= RISK[0] ? [`risk|${away}|${band(go.dealIn, RISK)}`] : [])] });
        }
        const fast = report.options.reduce((a, b) => b.winRate > a.winRate ? b : a), big = report.options.filter(x => x.winTai >= fast.winTai + 0.999 && x.winRate && Math.abs(x.dealIn - fast.dealIn) < 0.02).sort((a, b) => b.net - a.net)[0];
        if (big) pick(`big|${band(fast.winRate - big.winRate, SLOWER)}`, { s, a: big.intent, b: fast.intent });
      }
      const pass = report?.options.find(x => x.type === 'PASS'), claim = report?.options.find(x => x.type === 'CHI' || x.type === 'PON');
      if (pass && claim && pass.shanten >= claim.shanten) { const closer = pass.shanten > claim.shanten, keys = [`take|${Math.min(3, claim.shanten)}|${+closer}`]; if (closer) keys.push(`claim|${+!pass.closed}|${band(turn, EARLY)}`); pick(`claim|${+closer}|${+!pass.closed}|${band(turn, EARLY)}`, { s, a: claim.intent, b: pass.intent, keys }); }
      return intent;
    });
    const won = +(end.winner === 0), got = end.delta[0];
    for (const [key, [m, k]] of Object.entries(seen)) add(key, m, k);
    add('all|score', 1, got); add('all|win', 1, won); add('all|dealIn', 1, +(got < 0 && ron(end)));
    add(`role|${+dealer}|score`, 1, got); add(`role|${+dealer}|win`, 1, won); add(`role|${+dealer}|dealIn`, 1, +(got < 0 && ron(end)));
    if (won) { add(`tai|${Math.min(8, end.score.tai)}`, 1, got); add('selfDraw', 1, +!ron(end)); }
    if (!ready) add('never', 1, got);
    else {
      const { live, waits, turn } = ready, t = band(turn, TURN), only = waits.length === 1 && live >= 1 ? waits[0] : null;
      add(`ready|${t}|score`, 1, got); add(`ready|${t}|win`, 1, won);
      if (live) { add(`live|${band(live, LIVE)}`, 1, won); add(`kinds|${Math.min(3, waits.length)}|${band(live, LIVE)}`, 1, won); }
      if (only) add(`single|${only[1] === 'z' ? 0 : '19'.includes(only[0]) ? 1 : '28'.includes(only[0]) ? 2 : 3}|${Math.min(live, 3)}`, 1, won);
    }
    for (const [key, { s, a, b, others: at, keys = [key] }] of Object.entries(picked)) {
      const [x, y] = [a, b].map(i => finish(apply(s, 0, i), at.copy()));
      for (const k of keys) { add(k, 1, x.delta[0] - y.delta[0]); if (/^(big|look)/.test(k)) { add(`${k}|a`, 1, +(x.winner === 0)); add(`${k}|b`, 1, +(y.winner === 0)); } }
    }
    // 連莊：同一副牌自家當莊，只改連莊次數。四分之一的局數就夠。
    if (mode === 'ai' && seed % 4 === 0) { const got = [0, 1, 2, 3].map(n => finish(start(n), rivals(seed)).delta[0]); got.forEach((x, i) => { if (i) add(`streakGain|${i}`, 1, x - got[0]); }); }
  }
  writeFileSync(`${dir}/${mode}-${part}.json`, JSON.stringify(all));
}
if (part !== undefined) shard(+part);
else if (mode !== 'write') {
  mkdirSync(dir, { recursive: true });
  await Promise.all(Array.from({ length: PARTS }, (_, i) => new Promise((resolve, reject) => fork(fileURLToPath(import.meta.url), [dir, mode, hands, String(i)]).on('exit', code => code ? reject(new Error(`第 ${i} 份失敗`)) : resolve()))));
  const total = {}; for (let i = 0; i < PARTS; i++) for (const [k, a] of Object.entries(JSON.parse(readFileSync(`${dir}/${mode}-${i}.json`, 'utf8')))) (total[k] ??= [0, 0, 0, 0, 0]).forEach((_, j) => { total[k][j] += a[j]; });
  const digits = k => /score|streak|never|tai\||^(big|claim|take|look|time|risk)\|[\d|]+$/.test(k) ? 1 : 4;
  const cells = Object.fromEntries(Object.entries(total).sort(([a], [b]) => a < b ? -1 : 1).map(([k, [m, s, mm, ss, ms]]) => { const v = s / m; return [k, [m, +v.toFixed(digits(k)), +(1.96 * Math.sqrt(Math.max(0, ss - 2 * v * ms + v * v * mm)) / m).toFixed(digits(k))]]; }));
  writeFileSync(`${dir}/${mode}.json`, JSON.stringify({ hands: +hands, cells })); console.log(Object.entries(cells).map(([k, [n, v, e]]) => `${k} ${v}±${e} n${n}`).join('\n'));
} else {
  const [ai, careful, eager] = SETS.map(s => { const f = `${dir}/${s}.json`; if (!existsSync(f)) throw new Error(`還沒有 ${s} 的結果`); return JSON.parse(readFileSync(f, 'utf8')); });
  writeFileSync(new URL('../src/expert-data.ts', import.meta.url), `// 由 scripts/expert-data.mjs 產生，請勿手改。每格是 [樣本數, 平均, 95% 區間 ±]；鍵的分組界線見 edges。careful／eager＝三家換成會防守／只進攻的打法。\nexport type Cell = readonly [count: number, value: number, margin: number];\nexport type Run = { hands: number; cells: Record<string, Cell> };\nexport const EXPERT: Run & { edges: Record<string, number[]> } = ${JSON.stringify({ ...ai, edges: { LIVE, TURN, RIVER, MELDS, EARLY, SLOWER, RISK, LEFT } })};\nexport const OTHERS: { careful: Run; eager: Run } = ${JSON.stringify({ careful, eager })};\n`);
}
