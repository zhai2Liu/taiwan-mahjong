// 攻守量化的離線實驗室：模擬、擬合係數、另批種子檢查準度、同牌對照。只讀 dist，不碰瀏覽器存檔。
// 用法（先 npm run check）：
//   node scripts/strategy-lab.mjs fit   [基準局數=6000]   重新擬合並改寫 src/strategy-weights.ts；末輪用 3 倍局數
//   node scripts/strategy-lab.mjs check [局數=6000]       另批種子檢查準度，寫入 STRATEGY-CALIBRATION.json
//   node scripts/strategy-lab.mjs duel  [局數=6000]       同一副牌對照均衡、最攻、最守與原本的牌效打法
// 對手一律是正式上線的電腦（ai.ts）；數字是電腦互打結果，不代表真人牌桌。
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { createGame, legalActions, applyAction, getObservation } from '../dist/engine.js';
import { chooseAction } from '../dist/ai.js';
import { winningTiles } from '../dist/hand.js';
import { kindOf, KINDS } from '../dist/tiles.js';
import { evaluateStrategy, stateFeatures, readTable, tenpaiFeatures, waitFeatures, oppTaiFeatures, STRATEGY_VERSION } from '../dist/strategy.js';
import { chooseBalanced } from '../dist/strategy-policy.js';
import { WEIGHTS } from '../dist/strategy-weights.js';

const SEEDS = { fit: 1_000_000, check: 50_000_000, duel: 80_000_000 }; // 三段種子不重疊，準度與強度都不用擬合過的牌局。
const STYLES = ['balanced', 'attacker', 'defender', 'legacy'];
const sigmoid = x => 1 / (1 + Math.exp(-x));

/** 連號種子經 xorshift 後前幾次輸出仍相關（牌牆末張會嚴重不均），先打散才能當成獨立牌局。 */
const spread = seed => (Math.imul(seed, 2654435761) >>> 0) || 1;
/** 打完一局；policy(observation, seat, game) 只在該家可行動時呼叫。 */
function playHand(seed, policy, from) {
  let s = from ?? createGame({ seed: spread(seed), dealer: seed % 4, matchId: `lab-${seed}` });
  for (let step = 0; s.phase !== 'handResult'; step++) {
    if (step > 5000) throw new Error(`LAB_STUCK ${seed}`);
    let actor = 'engine', intent = legalActions(s, 'engine')[0];
    if (!intent) {
      actor = [0, 1, 2, 3].find(x => legalActions(s, x).length);
      intent = policy(getObservation(s, actor), actor, s);
    }
    const r = applyAction(s, { opId: `${s.version}:${actor}`, matchId: s.matchId, handId: s.handId, version: s.version, actor, intent });
    if (!r.ok) throw new Error(r.error);
    s = r.state;
  }
  return s.settlement;
}
const rng = seed => { let x = spread(seed ^ 0x5bd1e995); return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; };
const legacyPolicy = seed => { const random = [1, 2, 3, 4].map(n => spread(seed * 4 + n)); return (o, seat) => { const d = chooseAction(o, o.legalActions, random[seat]); random[seat] = d.randomState; return d.intent; }; };
const waitsOf = p => new Set(p.restrictions.passedWin ? [] : winningTiles(p.concealed.map(kindOf), p.melds));

const jobs = {
  /** 對手讀牌樣本：四家都用正式電腦打法。標籤用完整牌局真值，只存在離線腳本。 */
  read({ from, to }) {
    const out = { tenpai: [], waitHonor: [], waitSuited: [], oppTai: [] }; let proofs = 0;
    for (let seed = from; seed < to; seed++) {
      const legacy = legacyPolicy(seed), random = rng(seed), later = [];
      const end = playHand(seed, (o, seat, s) => {
        if (o.phase === 'awaitDiscard' && o.legalActions.some(a => a.type === 'DISCARD')) {
          const table = readTable(o), own = new Set(o.self.concealed.map(kindOf)), sample = random() < 0.4;
          for (const r of table.reads) {
            const waits = waitsOf(s.players[r.seat]);
            for (const k of own) if (table.proof(r, k)) { proofs++; if (waits.has(k)) throw new Error(`PROOF_VIOLATED ${seed} ${s.version} ${k}`); }
            if (!sample) continue;
            later.push([r.seat, self => oppTaiFeatures(o, r, self)]);
            if (r.melds >= 5) continue; // 必聽單吊，由規則直接計算。
            out.tenpai.push(...tenpaiFeatures(r), +(waits.size > 0));
            if (waits.size) for (const k of own) if (!table.proof(r, k)) {
              (KINDS.indexOf(k) >= 27 ? out.waitHonor : out.waitSuited).push(...waitFeatures(r, k, table.counts, table.live), +waits.has(k));
            }
          }
        }
        return legacy(o, seat);
      });
      if (end.winner !== null && end.score && ['ron', 'selfDraw', 'robKong'].includes(end.source)) for (const [seat, x] of later) if (seat === end.winner) out.oppTai.push(...x(end.source === 'selfDraw'), end.score.tai);
    }
    return { ...out, counters: { proofs } };
  },
  /** 自家局面 → 結局樣本。explore 是「這局有一手隨機打」的比例，涵蓋退守與偏離牌效的局面；
   * 隨機手之前的局面不收，否則它們的結局會被之後的亂打拖累，胡牌率就會系統性低估。 */
  value({ from, to, weights, policy, explore }) {
    const out = { win: [], risk: [], ownTai: [], selfDraw: [] };
    for (let seed = from; seed < to; seed++) {
      const legacy = legacyPolicy(seed), random = rng(seed), rows = [], odd = random() < explore ? Math.floor(random() * 18) : -1; let turn = 0;
      const end = playHand(seed, (o, seat) => {
        if (seat !== 0) return legacy(o, seat);
        const report = evaluateStrategy(o, weights);
        let intent = policy === 'balanced' ? chooseBalanced(o, weights, report) : legacy(o, seat);
        // 吃碰也要探索：該叫卻過的局面平常幾乎不會出現，不收就學不到過牌的真實結果。
        if (report && ['DISCARD', 'PASS', 'CHI', 'PON'].includes(intent.type) && turn++ === odd) { intent = report.options[Math.floor(random() * report.options.length)].intent; rows.length = 0; }
        if (!report || !['DISCARD', 'PASS'].includes(intent.type)) return intent;
        const option = report.options.find(x => x.type === intent.type && (!x.kind || x.kind === kindOf(intent.tileId)));
        if (!option) return intent;
        const hand = o.self.concealed.filter(t => t !== intent.tileId).map(kindOf), nearer = option.kind ? 4 : (4 - o.lastDiscard.seat) % 4;
        rows.push([intent.tileId, option, stateFeatures(o, hand, o.self.melds, option, report.opponents.reduce((n, p) => n + p.tenpai, 0), option.safeLeft, (o.available + 4 - nearer) / 4, !option.kind), o.available]);
        return intent;
      });
      const won = end.winner === 0, lost = end.delta[0] < 0, ron = end.source === 'ron' || end.source === 'robKong';
      if (odd >= 0 && turn <= odd) continue; // 抽到要探索卻提早結束的局整局不收，避免偏向短局。
      for (const [tile, option, f, available] of rows) {
        if (available < 4 || tile && lost && ron && end.externalTile === tile) continue; // 尾盤由規則截斷；當下放槍另由讀牌模型負責。
        if (option.improving) out.win.push(f.bucket, ...f.win, +won);
        out.risk.push(...f.risk, +(lost && ron), +(lost && !ron));
        if (won && (ron || end.source === 'selfDraw')) { out.ownTai.push(...f.tai, +!ron, +(!ron && f.closed), end.score.tai); out.selfDraw.push(+f.closed, +!ron); }
      }
    }
    return out;
  },
  /** 準度：預測值對照真值。放槍率對手上每一種可打牌逐一核對，不只看實際打出的那張。 */
  check({ from, to, weights }) {
    const out = { dealIn: [], win: [], later: [], self: [], net: [], claim: [], points: [], loss: [] }, stances = {};
    for (let seed = from; seed < to; seed++) {
      const legacy = legacyPolicy(seed), rows = [], claims = [];
      const end = playHand(seed, (o, seat, s) => {
        if (seat !== 0) return legacy(o, seat);
        const report = evaluateStrategy(o, weights), intent = chooseBalanced(o, weights, report);
        if (report) { const k = report.attacker.winRate ? report.stance : 'hopeless'; stances[k] = (stances[k] ?? 0) + 1; }
        if (report && ['PASS', 'CHI', 'PON'].includes(intent.type)) claims.push(report.balanced.net);
        if (intent.type !== 'DISCARD') return intent;
        const waits = [1, 2, 3].map(i => waitsOf(s.players[i]));
        for (const x of report.options) out.dealIn.push(x.dealIn, +waits.some(w => w.has(x.kind)));
        rows.push([intent.tileId, report.options.find(x => x.kind === kindOf(intent.tileId))]);
        return intent;
      });
      const won = end.winner === 0, lost = end.delta[0] < 0, ron = end.source === 'ron' || end.source === 'robKong';
      for (const net of claims) out.claim.push(net, end.delta[0]);
      for (const [tile, x] of rows) {
        out.net.push(x.net, end.delta[0]);
        if (won) out.points.push(x.winPoints, end.delta[0]);
        if (lost && ron && end.externalTile === tile) { out.loss.push(x.dealInLoss, -end.delta[0]); continue; }
        out.win.push(x.winRate, +won); out.later.push(x.laterDealIn, +(lost && ron)); out.self.push(x.oppSelfDraw, +(lost && !ron));
      }
    }
    return { ...out, counters: stances };
  },
  /** 選擇差距：在同一個真實局面分別走兩種選擇，之後都照均衡打法打完，核對「模型說差幾分」。 */
  gap({ from, to, weights }) {
    const out = { rows: [] };
    for (let seed = from; seed < to; seed++) {
      const legacy = legacyPolicy(seed), random = rng(seed), target = Math.floor(random() * 18); let turn = 0, fork = null;
      const balanced = (o, seat) => seat === 0 ? chooseBalanced(o, weights) : legacy(o, seat);
      playHand(seed, (o, seat, s) => {
        if (seat !== 0) return legacy(o, seat);
        const report = evaluateStrategy(o, weights), intent = chooseBalanced(o, weights, report);
        if (report?.options.length > 1 && !fork && report.balanced.intent === intent && turn++ >= target) {
          const others = report.options.slice(1), pick = random(); // 一半抽最攻或最守，一半抽任意候選。
          const other = pick < 0.35 && report.attacker !== report.balanced ? report.attacker : pick < 0.5 && report.defender !== report.balanced ? report.defender : others[Math.floor(random() * others.length)];
          fork = { s, a: report.balanced, b: other };
        }
        return intent;
      });
      if (!fork) continue;
      const [a, b] = [fork.a, fork.b].map(x => {
        const r = applyAction(fork.s, { opId: `${fork.s.version}:0`, matchId: fork.s.matchId, handId: fork.s.handId, version: fork.s.version, actor: 0, intent: x.intent });
        if (!r.ok) throw new Error(r.error);
        return r.state.settlement ? r.state.settlement.delta[0] : playHand(seed, balanced, r.state).delta[0];
      });
      out.rows.push(fork.a.net - fork.b.net, a - b, +(fork.b.dealIn > fork.a.dealIn + 0.02), +(fork.b.dealIn < fork.a.dealIn - 0.02), +(fork.a.type !== 'DISCARD' || fork.b.type !== 'DISCARD'));
    }
    return out;
  },
  /** 同一副牌、同一組電腦，只換 0 號位的打法。 */
  duel({ from, to, weights }) {
    const out = { rows: [] };
    for (let seed = from; seed < to; seed++) for (const style of STYLES) {
      const legacy = legacyPolicy(seed);
      const end = playHand(seed, (o, seat) => {
        if (seat !== 0 || style === 'legacy') return legacy(o, seat);
        const report = evaluateStrategy(o, weights), intent = chooseBalanced(o, weights, report);
        return !report || intent.type === 'WIN' || intent.type.startsWith('KAN') ? intent : report[style].intent;
      });
      out.rows.push(end.delta[0], +(end.winner === 0), +((end.source === 'ron' || end.source === 'robKong') && end.delta[0] < 0));
    }
    return out;
  },
};

if (!isMainThread) {
  const result = jobs[workerData.job](workerData), transfer = [], packed = { counters: result.counters };
  for (const [k, v] of Object.entries(result)) if (Array.isArray(v)) { packed[k] = Float32Array.from(v); transfer.push(packed[k].buffer); }
  parentPort.postMessage(packed, transfer);
} else {
  // 留兩個執行緒給系統，避免把電腦吃滿。
  const threads = Math.max(1, Math.min(10, availableParallelism() - 2));
  async function run(job, from, hands, extra = {}) {
    const parts = await Promise.all(Array.from({ length: threads }, (_, i) => new Promise((ok, fail) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { job, from: from + Math.floor(hands * i / threads), to: from + Math.floor(hands * (i + 1) / threads), ...extra } });
      worker.once('message', ok); worker.once('error', fail);
    })));
    const out = { counters: {} };
    for (const p of parts) for (const [k, v] of Object.entries(p)) if (k === 'counters') for (const [c, n] of Object.entries(v ?? {})) out.counters[c] = (out.counters[c] ?? 0) + n; else (out[k] ??= []).push(v);
    for (const [k, v] of Object.entries(out)) if (k !== 'counters') { const all = new Float32Array(v.reduce((n, a) => n + a.length, 0)); let at = 0; for (const a of v) { all.set(a, at); at += a.length; } out[k] = all; }
    return out;
  }
  function solve(A, b) { // 高斯消去；特徵不到二十個，不需要線性代數套件。
    const n = b.length, m = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
      [m[c], m[p]] = [m[p], m[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const f = m[r][c] / m[c][c]; if (f) for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k]; }
    }
    return m.map((r, i) => r[n] / r[i]);
  }
  /** 列 = width 個特徵 + 標籤（在 label 欄）。logistic 用 Newton 法，否則為最小平方法；ridge 避免稀少特徵發散。 */
  function fit(data, stride, offset, width, label, logistic, keep = () => true, drop = new Set()) {
    let w = Array(width).fill(0), rows = 0;
    for (let round = 0; round < (logistic ? 12 : 1); round++) {
      const A = Array.from({ length: width }, (_, i) => Array.from({ length: width }, (_, j) => i === j ? 2 : 0)), g = w.map(v => -2 * v); rows = 0;
      for (let at = 0; at < data.length; at += stride) {
        if (!keep(at)) continue; rows++;
        let z = 0; for (let i = 0; i < width; i++) z += w[i] * data[at + offset + i];
        const p = logistic ? sigmoid(z) : z, h = logistic ? p * (1 - p) : 1, e = data[at + label] - p;
        for (let i = 0; i < width; i++) { const x = data[at + offset + i]; if (!x || drop.has(i)) continue; g[i] += x * e; for (let j = 0; j <= i; j++) if (!drop.has(j)) A[i][j] += h * x * data[at + offset + j]; }
      }
      for (let i = 0; i < width; i++) for (let j = 0; j < i; j++) A[j][i] = A[i][j];
      const step = solve(A, g); w = w.map((v, i) => v + step[i]);
      if (Math.max(...step.map(Math.abs)) < 1e-6) break;
    }
    return { w: w.map(v => Number(v.toFixed(5))), rows };
  }
  const simple = (data, width, logistic) => fit(data, width + 1, 0, width, width, logistic);
  const ms = start => `${((performance.now() - start) / 1000).toFixed(0)}s`;

  const [command, amount] = process.argv.slice(2), hands = Number(amount ?? 6000);
  if (!['fit', 'check', 'duel'].includes(command) || !Number.isSafeInteger(hands) || hands < threads || hands > 1_000_000) throw new Error('用法：strategy-lab.mjs fit|check|duel [局數，至少等於執行緒數]');
  let start = performance.now();
  if (command === 'fit') {
    const read = await run('read', SEEDS.fit, hands);
    const widths = { tenpai: 8, waitHonor: 6, waitSuited: 13, oppTai: 8 }, W = {}, rows = {};
    for (const [k, n] of Object.entries(widths)) { const f = simple(read[k], n, k !== 'oppTai'); W[k] = f.w; rows[k] = f.rows; }
    console.log(`讀牌模型 ${ms(start)}；硬安全證明核對 ${read.counters.proofs} 次，反例 0`, rows);
    Object.assign(W, { win: Array.from({ length: 5 }, () => Array(8).fill(0)), laterDealIn: Array(12).fill(0), oppSelfDraw: Array(12).fill(0), ownTai: Array(10).fill(0), selfDrawShare: [0.25, 0.25] });
    // 第 0 輪以牌效打法起步，之後用均衡打法自己的牌局重擬，讓「後續」對應實際建議的打法。
    for (let round = 0; round < 3; round++) {
      start = performance.now();
      const v = await run('value', SEEDS.fit + (round + 1) * 5_000_000, Math.max(threads, Math.round(hands * [0.5, 1, 3][round])), { weights: W, policy: round ? 'balanced' : 'legacy', explore: 0.5 });
      // 進牌多、剩餘巡數多不應降低胡牌率；樣本若因相關性擬出負號，就拿掉該特徵重擬。
      W.win = Array.from({ length: 5 }, (_, b) => {
        const drop = new Set();
        for (;;) { const { w } = fit(v.win, 10, 1, 8, 9, true, at => v.win[at] === b, drop), bad = [1, 2].find(i => w[i] < 0); if (bad === undefined) return w; drop.add(bad); }
      });
      W.laterDealIn = fit(v.risk, 14, 0, 12, 12, true).w; W.oppSelfDraw = fit(v.risk, 14, 0, 12, 13, true).w;
      const tai = simple(v.ownTai, 10, false); W.ownTai = tai.w; rows.value = v.risk.length / 14; rows.ownTai = tai.rows;
      W.selfDrawShare = [0, 1].map(c => { let n = 0, k = 0; for (let i = 0; i < v.selfDraw.length; i += 2) if (v.selfDraw[i] === c) { n++; k += v.selfDraw[i + 1]; } return Number((k / n).toFixed(4)); });
      console.log(`局面價值第 ${round + 1} 輪 ${ms(start)}`, { rows: rows.value, wins: rows.ownTai });
    }
    const target = new URL('../src/strategy-weights.ts', import.meta.url), source = readFileSync(target, 'utf8');
    writeFileSync(target, source.replace(/export const WEIGHTS[\s\S]*$/, `export const WEIGHTS: Weights | null = ${JSON.stringify(W, null, 1).replace(/\n\s{2,}/g, ' ').replace(/ ?\n ?\]/g, ']')};\n`));
    console.log(W);
  } else if (command === 'check') {
    const c = await run('check', SEEDS.check, hands, { weights: WEIGHTS });
    const report = { version: STRATEGY_VERSION, hands, firstSeed: SEEDS.check, opponents: '正式電腦 ×3', stances: c.counters, metrics: {} };
    console.log('態勢手數', c.counters);
    const names = { dealIn: '當下放槍率', win: '胡牌率', later: '後續放槍率', self: '他家自摸率', net: '淨期望分（打牌）', claim: '淨期望分（吃碰過）', points: '胡牌得分', loss: '放槍賠分' };
    for (const [k, title] of Object.entries(names)) {
      const pairs = []; for (let i = 0; i < c[k].length; i += 2) pairs.push([c[k][i], c[k][i + 1]]);
      pairs.sort((a, b) => a[0] - b[0]);
      const bins = Array.from({ length: 10 }, (_, i) => pairs.slice(Math.floor(pairs.length * i / 10), Math.floor(pairs.length * (i + 1) / 10)))
        .map(b => ({ n: b.length, predicted: +(b.reduce((n, x) => n + x[0], 0) / b.length).toFixed(4), actual: +(b.reduce((n, x) => n + x[1], 0) / b.length).toFixed(4) }));
      report.metrics[k] = { title, samples: pairs.length, bins };
      console.log(title, pairs.length, bins.map(b => `${b.predicted}→${b.actual}`).join('  '));
    }
    const { rows } = await run('gap', SEEDS.check + 10_000_000, hands * 4, { weights: WEIGHTS }), all = [];
    for (let i = 0; i < rows.length; i += 5) all.push(rows.slice(i, i + 5));
    all.sort((a, b) => a[0] - b[0]);
    const gap = list => { const m = i => list.reduce((n, r) => n + r[i], 0) / list.length, actual = m(1); return { n: list.length, predicted: +m(0).toFixed(2), actual: +actual.toFixed(2), se: +Math.sqrt(list.reduce((n, r) => n + (r[1] - actual) ** 2, 0) / list.length / list.length).toFixed(2) }; };
    report.choiceGap = { title: '選擇差距（分）', all: gap(all), riskier: gap(all.filter(r => r[2])), safer: gap(all.filter(r => r[3])), claims: gap(all.filter(r => r[4])), bins: Array.from({ length: 5 }, (_, i) => gap(all.slice(Math.floor(all.length * i / 5), Math.floor(all.length * (i + 1) / 5)))) };
    console.dir(report.choiceGap, { depth: 3 });
    if (process.argv.includes('--write')) writeFileSync(new URL('../STRATEGY-CALIBRATION.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
    console.log(ms(start));
  } else {
    const { rows } = await run('duel', SEEDS.duel, hands, { weights: WEIGHTS }), width = STYLES.length * 3, n = rows.length / width, f = (x, d = 2) => Number(x.toFixed(d));
    const mean = pick => { let t = 0; for (let at = 0; at < rows.length; at += width) t += pick(at); return t / n; };
    const result = { hands: n, firstSeed: SEEDS.duel, opponents: '正式電腦 ×3', styles: {} };
    STYLES.forEach((style, i) => {
      const col = c => mean(at => rows[at + i * 3 + c]), diff = at => rows[at] - rows[at + i * 3], gain = mean(diff);
      const se = Math.sqrt(mean(at => (diff(at) - gain) ** 2) / (n - 1));
      result.styles[style] = { score: f(col(0)), win: f(col(1), 4), dealIn: f(col(2), 4), ...(i ? { balancedGain: f(gain), ci95: [f(gain - 1.96 * se), f(gain + 1.96 * se)] } : {}) };
    });
    const page = ({ hands, styles }) => `// 由 scripts/strategy-lab.mjs duel --write 產生，請勿手改。同一副牌只換自己這一家的打法；balancedGain＝均衡平均每局多幾分。\ntype Style = { score: number; win: number; dealIn: number; balancedGain?: number; ci95?: number[] };\nexport const DUEL: { hands: number; styles: Record<'balanced' | 'attacker' | 'defender' | 'legacy', Style> } = ${JSON.stringify({ hands, styles })};\n`;
    if (process.argv.includes('--write')) {
      writeFileSync(new URL('../STRATEGY-DUEL.json', import.meta.url), JSON.stringify({ version: STRATEGY_VERSION, ...result }, null, 2) + '\n');
      writeFileSync(new URL('../src/strategy-duel.ts', import.meta.url), page(result));
    }
    console.dir(result, { depth: 4 }); console.log(ms(start));
  }
}
