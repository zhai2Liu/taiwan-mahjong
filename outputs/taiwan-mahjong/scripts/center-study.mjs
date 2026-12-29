// 凍結實驗 2026-12-29：讀牌候選 R3 對 tw16-read-2 的驗收，加上一個只供探索的同牌策略 A/B。
// 規則在執行前寫死於 STUDY，不依結果改：
//   R3＝只有「恰好亮 3 組、打過至少 13 張」時，讀牌機率取 read2 與舊版 tw16-balance-3 各半；其他與 read2 完全相同（src/tenpai-read.ts 的 estimateTenpaiR3）。
//   holdout 種子 510,000,000～510,003,999（4,000 局，乘法打散同 analytics.mjs）；四家都是牌室原本的電腦；
//   每次有人要打牌，從他的視角讀另外三家，全部收、不抽樣；誤差以局為單位（同局聚類）。380,000,000 段只是發想資料，這裡不用。
//   A/B 種子 520,000,000～520,000,499（500 局）：座 0 照均衡打法，三家原電腦，莊家依種子輪替；
//   base＝正式均衡；read2／r3＝只在普通打牌時，把聽牌率換成 read2／R3 乘同樣的條件聽口，照順位重算立即放槍與存活機會，其他不變。只探索，不改正式攻守。
// 用法（先 npm --prefix outputs/taiwan-mahjong run check）：node outputs/taiwan-mahjong/scripts/center-study.mjs
//   原始逐筆資料分塊存在 research-local/center-study/（不入站）；中斷後重跑只補缺的塊；版本或種子對不上就停下，不覆寫。
//   全部完成後寫 research-local/center-study/summary.json 與 src/center-data.ts（頁面用的精簡結果）。
// 標籤（對手暗手真的聽牌、牌局結果）只在這支離線腳本使用；正式估計只吃公開線索。
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';

const DIST = new URL('../dist/', import.meta.url), OUT = new URL('../research-local/center-study/', import.meta.url);
if (!existsSync(new URL('tenpai-read.js', DIST))) throw new Error('找不到 dist/tenpai-read.js：請先執行 npm --prefix outputs/taiwan-mahjong run check');
const { createGame, legalActions, applyAction, getObservation } = await import(new URL('engine.js', DIST));
const { chooseAction } = await import(new URL('ai.js', DIST));
const { winningTiles } = await import(new URL('hand.js', DIST));
const { kindOf } = await import(new URL('tiles.js', DIST));
const { evaluateStrategy, tenpaiFeatures, STRATEGY_VERSION } = await import(new URL('strategy.js', DIST));
const { chooseBalanced } = await import(new URL('strategy-policy.js', DIST));
const { WEIGHTS } = await import(new URL('strategy-weights.js', DIST));
const { TENPAI_READ } = await import(new URL('tenpai-read-weights.js', DIST));
const { readInput, estimateTenpai, estimateTenpaiR3, isR3Target, cellKey, TENPAI_READ_VERSION, R3_VERSION } = await import(new URL('tenpai-read.js', DIST));

const STUDY = {
  id: 'center-2026-12-29', format: 1, baseline: 'b323e968 + 七頁 tw16-read-2',
  holdout: { from: 510_000_000, hands: 4000, chunk: 100 },
  ab: { from: 520_000_000, hands: 500, chunk: 25, arms: ['base', 'read2', 'r3'] },
  gates: { minTarget: 300, minTargetHands: 100, maxEceIncrease: 0.001 },
};
// 會影響牌局或估計的模組；任何一個變了，舊的分塊就不能接著用。
const MODULES = ['engine', 'ai', 'hand', 'tiles', 'analysis', 'safety', 'scoring', 'validation', 'strategy', 'strategy-weights', 'strategy-policy', 'tenpai-read', 'tenpai-read-weights'];
const sha = s => createHash('sha256').update(s).digest('hex');
const FINGERPRINT = sha(JSON.stringify({ STUDY, STRATEGY_VERSION, TENPAI_READ_VERSION, R3_VERSION, modules: MODULES.map(m => [m, sha(readFileSync(new URL(`${m}.js`, DIST)))]) }));
const sigmoid = z => 1 / (1 + Math.exp(-z));
const spread = seed => (Math.imul(seed, 2654435761) >>> 0) || 1;
const apply = (s, actor, intent) => { const r = applyAction(s, { opId: `${s.version}:${actor}`, matchId: s.matchId, handId: s.handId, version: s.version, actor, intent }); if (!r.ok) throw new Error(r.error); return r.state; };
const legacyOf = (own, melds) => sigmoid(tenpaiFeatures({ own, melds }).reduce((n, v, i) => n + v * WEIGHTS.tenpai[i], 0));
// holdout 每筆：種子、觀察者、被讀的一家、組數、打牌數、標籤、舊版、read2、R3。
const COLS = ['seed', 'observer', 'seat', 'melds', 'discards', 'label', 'balance3', 'read2', 'r3'], W = COLS.length;

/** holdout：四家原電腦打完一局；每次有人要打牌，從他的視角讀另外三家。 */
function holdout(from, to) {
  const rows = []; let fiveMelds = 0, mismatch = 0;
  for (let seed = from; seed < to; seed++) {
    const state = [1, 2, 3, 4].map(n => spread(seed * 4 + n)), waits = new Map();
    let s = createGame({ seed: spread(seed), dealer: seed % 4, matchId: `center-${seed}` });
    for (let step = 0; s.phase !== 'handResult'; step++) {
      if (step > 5000) throw new Error(`CENTER_STUCK ${seed}`);
      let actor = 'engine', intent = legalActions(s, 'engine')[0];
      if (!intent) {
        actor = [0, 1, 2, 3].find(x => legalActions(s, x).length);
        const o = getObservation(s, actor);
        if (o.phase === 'awaitDiscard' && o.legalActions.some(a => a.type === 'DISCARD')) for (const seat of [0, 1, 2, 3]) {
          if (seat === actor) continue;
          const p = s.players[seat];
          if (p.melds.length >= 5) { fiveMelds++; continue; } // 五組全公開必聽，由規則決定，不進模型（同 analytics.mjs）。
          const key = `${seat}:${p.concealed.join()}:${p.melds.length}:${+p.restrictions.passedWin}`;
          if (!waits.has(key)) waits.set(key, !p.restrictions.passedWin && winningTiles(p.concealed.map(kindOf), p.melds).length > 0);
          const own = o.players[seat].discardHistory.map(d => kindOf(d.tileId)), melds = o.players[seat].melds.length, x = readInput(o, seat);
          const b = legacyOf(own, melds), r2 = estimateTenpai(x, b, TENPAI_READ), r3 = estimateTenpaiR3(x, b, TENPAI_READ);
          if (r2 === null || r3 === null) throw new Error('TENPAI_READ 係數缺少');
          if (!isR3Target(melds, own.length) && r3 !== r2) mismatch++;
          rows.push(seed, actor, seat, melds, own.length, +waits.get(key), b, r2, r3);
        }
        const d = chooseAction(o, o.legalActions, state[actor]); state[actor] = d.randomState; intent = d.intent;
      }
      s = apply(s, actor, intent);
    }
  }
  return { rows, fiveMelds, mismatch };
}

/** A/B 的讀牌版：同一份報告，只把聽牌率換掉，照順位（R07）重算立即放槍、放槍賠分與存活機會（1−放槍率）；胡牌率、後續風險等其他欄位不動。 */
function rerank(o, report, arm) {
  const tenpai = report.opponents.map(p => { const x = readInput(o, p.seat); return (arm === 'r3' ? estimateTenpaiR3(x, p.tenpai, TENPAI_READ) : estimateTenpai(x, p.tenpai, TENPAI_READ)) ?? p.tenpai; });
  const near = i => (report.opponents[i].seat - o.seat + 4) % 4, order = report.opponents.map((_, i) => i).sort((a, b) => near(a) - near(b));
  const scored = report.options.map(x => {
    let dealIn = 0, cost = 0;
    for (const i of order) { const r = x.risks.find(r => r.seat === report.opponents[i].seat), hit = (1 - dealIn) * tenpai[i] * r.wait; dealIn += hit; cost += hit * report.opponents[i].payment; }
    const loss = dealIn ? cost / dealIn : 0, pass = 1 - dealIn;
    const net = pass * x.winRate * x.winPoints - (dealIn * loss + pass * (x.laterDealIn * x.laterLoss + x.oppSelfDraw * x.oppSelfDrawLoss));
    return { x, net };
  });
  scored.sort((a, b) => b.net - a.net || (a.x.id < b.x.id ? -1 : 1));
  return scored[0].x;
}
const label = i => `${i.type}${i.tileId ? `:${kindOf(i.tileId)}` : ''}${i.ownTiles ? `:${i.ownTiles.map(kindOf).join('')}` : ''}`;
/** A/B：同一副牌、同樣的電腦隨機狀態，只換座 0 的普通打牌規則。 */
function abHand(seed) {
  const arms = {};
  for (const arm of STUDY.ab.arms) {
    const state = [1, 2, 3, 4].map(n => spread(seed * 4 + n)), seq = [];
    let s = createGame({ seed: spread(seed), dealer: seed % 4, matchId: `center-${seed}` }), ordinary = 0, changed = 0, would = { read2: 0, r3: 0 };
    for (let step = 0; s.phase !== 'handResult'; step++) {
      if (step > 5000) throw new Error(`CENTER_STUCK ${seed}`);
      let actor = 'engine', intent = legalActions(s, 'engine')[0];
      if (!intent) {
        actor = [0, 1, 2, 3].find(x => legalActions(s, x).length);
        const o = getObservation(s, actor);
        if (actor === 0) {
          const report = evaluateStrategy(o); intent = chooseBalanced(o, undefined, report);
          if (report && o.phase === 'awaitDiscard' && intent.type === 'DISCARD') {
            ordinary++;
            if (arm === 'base') for (const k of ['read2', 'r3']) would[k] += +(rerank(o, report, k).id !== report.balanced.id); // 同一狀態下會不會換牌，不改這一局的走向。
            else { const pick = rerank(o, report, arm); if (pick.id !== report.balanced.id) changed++; intent = pick.intent; }
          }
          seq.push(label(intent));
        } else { const d = chooseAction(o, o.legalActions, state[actor]); state[actor] = d.randomState; intent = d.intent; }
      }
      s = apply(s, actor, intent);
    }
    const end = s.settlement, got = end.delta[0];
    arms[arm] = { score: got, win: +(end.winner === 0), dealIn: +(got < 0 && (end.source === 'ron' || end.source === 'robKong')), ordinary, changed, ...(arm === 'base' ? { would } : {}), seq: seq.join(' ') };
  }
  return { seed, dealer: seed % 4, arms };
}

if (!isMainThread) {
  parentPort.on('message', ({ kind, from, to, file }) => {
    const body = kind === 'holdout' ? holdout(from, to) : { results: Array.from({ length: to - from }, (_, i) => abHand(from + i)) };
    const tmp = `${file}.tmp`; writeFileSync(new URL(tmp, OUT), JSON.stringify({ fingerprint: FINGERPRINT, kind, from, to, ...(kind === 'holdout' ? { cols: COLS } : {}), ...body }));
    renameSync(new URL(tmp, OUT), new URL(file, OUT));
    parentPort.postMessage(file);
  });
} else {
  const started = performance.now(), secs = () => `${((performance.now() - started) / 1000).toFixed(0)}s`;
  mkdirSync(OUT, { recursive: true });
  const manifest = new URL('manifest.json', OUT);
  if (existsSync(manifest)) {
    const m = JSON.parse(readFileSync(manifest, 'utf8'));
    if (m.fingerprint !== FINGERPRINT) throw new Error(`research-local/center-study 裡是另一個版本或種子設定的資料（${m.fingerprint.slice(0, 12)} ≠ ${FINGERPRINT.slice(0, 12)}）；不覆寫，請先移走該資料夾再跑。`);
  } else writeFileSync(manifest, JSON.stringify({ fingerprint: FINGERPRINT, study: STUDY, versions: { STRATEGY_VERSION, TENPAI_READ_VERSION, R3_VERSION }, modules: MODULES }, null, 1));
  const tasks = [];
  for (const kind of ['holdout', 'ab']) {
    const { from, hands, chunk } = STUDY[kind];
    for (let a = from; a < from + hands; a += chunk) tasks.push({ kind, from: a, to: Math.min(from + hands, a + chunk), file: `${kind}-${a}.json` });
  }
  /** 已完成的塊要逐一核對指紋、種類與種子範圍，對不上就停。 */
  const load = t => {
    const d = JSON.parse(readFileSync(new URL(t.file, OUT), 'utf8'));
    if (d.fingerprint !== FINGERPRINT || d.kind !== t.kind || d.from !== t.from || d.to !== t.to) throw new Error(`${t.file} 的版本或種子範圍對不上；不覆寫，請檢查 research-local/center-study。`);
    if (t.kind === 'ab' && (d.results.length !== t.to - t.from || d.results.some((r, i) => r.seed !== t.from + i))) throw new Error(`${t.file} 局數不完整`);
    if (t.kind === 'holdout' && (JSON.stringify(d.cols) !== JSON.stringify(COLS) || d.rows.length % W)) throw new Error(`${t.file} 欄位不對`);
    return d;
  };
  const stray = readdirSync(OUT).filter(f => /\.json$/.test(f) && f !== 'manifest.json' && f !== 'summary.json' && !tasks.some(t => t.file === f));
  if (stray.length) throw new Error(`research-local/center-study 有不認得的檔案：${stray.join('、')}`);
  const todo = tasks.filter(t => !existsSync(new URL(t.file, OUT)) || (load(t), false));
  const threads = Math.max(1, Math.min(4, availableParallelism() - 1, todo.length));
  console.log(`凍結實驗 ${STUDY.id}（指紋 ${FINGERPRINT.slice(0, 12)}）：共 ${tasks.length} 塊，已完成 ${tasks.length - todo.length}，要跑 ${todo.length}，${threads} 個執行緒`);
  if (todo.length) await new Promise((done, fail) => {
    let next = 0, left = todo.length;
    for (let i = 0; i < threads; i++) {
      const worker = new Worker(new URL(import.meta.url)), feed = () => { if (next < todo.length) worker.postMessage(todo[next++]); else worker.terminate(); };
      worker.on('message', file => { console.log(`  完成 ${file}（${todo.length - --left}/${todo.length}，${secs()}）`); if (!left) done(); feed(); });
      worker.once('error', fail); feed();
    }
  });
  const parts = tasks.map(load);

  // ── holdout 指標 ──
  const H = parts.filter(p => p.kind === 'holdout'), all = []; let fiveMelds = 0, mismatch = 0;
  for (const p of H) { fiveMelds += p.fiveMelds; mismatch += p.mismatch; for (let r = 0; r < p.rows.length; r += W) all.push(p.rows.slice(r, r + W)); }
  const C = Object.fromEntries(COLS.map((c, i) => [c, i])), V = ['balance3', 'read2', 'r3'];
  const isTarget = r => isR3Target(r[C.melds], r[C.discards]);
  const groups = { overall: () => true, target: isTarget, other: r => !isTarget(r) };
  const log = (p, y) => -Math.log(Math.min(1 - 1e-12, Math.max(1e-12, y ? p : 1 - p)));
  const metric = { brier: (p, y) => (p - y) ** 2, logLoss: log };
  const round = (v, d = 6) => +v.toFixed(d);
  function stats(list) {
    const seeds = new Set(list.map(r => r[C.seed])), n = list.length, actual = list.reduce((a, r) => a + r[C.label], 0) / n;
    const out = { n, hands: seeds.size, actual: round(actual) };
    for (const v of V) {
      let b = 0, l = 0, m = 0; for (const r of list) { b += metric.brier(r[C[v]], r[C.label]); l += log(r[C[v]], r[C.label]); m += r[C[v]]; }
      out[v] = { brier: b / n, logLoss: l / n, mean: m / n, absBias: Math.abs(m / n - actual) };
    }
    return out;
  }
  /** 按局配對差：同一筆觀察 a 版減 b 版，同一局加總後算比率估計的區間。 */
  function paired(list, a, b, key) {
    const per = new Map(); let total = 0;
    for (const r of list) { const d = metric[key](r[C[a]], r[C.label]) - metric[key](r[C[b]], r[C.label]), s = per.get(r[C.seed]) ?? [0, 0]; s[0]++; s[1] += d; per.set(r[C.seed], s); total += d; }
    const n = list.length, mean = total / n, margin = 1.96 * Math.sqrt([...per.values()].reduce((x, [k, s]) => x + (s - mean * k) ** 2, 0)) / n;
    return { mean, margin, lo: mean - margin, hi: mean + margin };
  }
  function ece(list, v) {
    const sorted = list.map(r => [r[C[v]], r[C.label]]).sort((a, b) => a[0] - b[0]);
    let sum = 0; for (let i = 0; i < 10; i++) { const b = sorted.slice(Math.floor(sorted.length * i / 10), Math.floor(sorted.length * (i + 1) / 10)); sum += Math.abs(b.reduce((a, x) => a + x[0] - x[1], 0) / b.length); }
    return sum / 10;
  }
  const lists = Object.fromEntries(Object.entries(groups).map(([k, f]) => [k, all.filter(f)]));
  const metrics = Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, stats(l)]));
  const pairs = [['r3', 'read2'], ['read2', 'balance3'], ['r3', 'balance3']];
  const diffs = Object.fromEntries(Object.entries(lists).map(([k, l]) => [k, Object.fromEntries(pairs.map(([a, b]) => [`${a}-${b}`, { brier: paired(l, a, b, 'brier'), logLoss: paired(l, a, b, 'logLoss') }]))]));
  const eces = Object.fromEntries(V.map(v => [v, ece(all, v)]));
  // 各格（同 analytics.mjs 的組數段|打牌數段）偏差；margin 以局為單位，下限是逐筆二項誤差。
  const cellMap = new Map();
  for (const r of all) { const k = cellKey(r[C.melds], r[C.discards]), l = cellMap.get(k) ?? []; l.push(r); cellMap.set(k, l); }
  const cells = [...cellMap].sort(([a], [b]) => { const [x, y] = [a, b].map(k => k.split('|').map(Number)); return x[0] - y[0] || x[1] - y[1]; }).map(([key, l]) => {
    const s = stats(l), bin = 1.96 * Math.sqrt(Math.max(s.actual * (1 - s.actual), 1e-4) / l.length), per = new Map();
    for (const r of l) { const c = per.get(r[C.seed]) ?? [0, 0, 0, 0]; c[0]++; V.forEach((v, i) => { c[i + 1] += r[C[v]] - r[C.label]; }); per.set(r[C.seed], c); }
    const margin = i => { const bias = [...per.values()].reduce((a, c) => a + c[i], 0) / l.length; return Math.max(bin, 1.96 * Math.sqrt([...per.values()].reduce((a, c) => a + (c[i] - bias * c[0]) ** 2, 0)) / l.length); };
    return { key, n: s.n, hands: s.hands, actual: round(s.actual, 4), ...Object.fromEntries(V.map((v, i) => [v, { mean: round(s[v].mean, 4), margin: round(margin(i + 1), 4) }])) };
  });
  const t = metrics.target, o = metrics.overall, dT = diffs.target['r3-read2'];
  const gates = {
    sample: t.n >= STUDY.gates.minTarget && t.hands >= STUDY.gates.minTargetHands,
    targetBrierCi: dT.brier.hi < 0,
    targetLogLoss: t.r3.logLoss <= t.read2.logLoss, overallLogLoss: o.r3.logLoss <= o.read2.logLoss,
    targetBrier: t.r3.brier <= t.read2.brier, overallBrier: o.r3.brier <= o.read2.brier,
    targetAbsBias: t.r3.absBias <= t.read2.absBias,
    otherEqual: mismatch === 0 && lists.other.every(r => r[C.r3] === r[C.read2]),
    ece: eces.r3 - eces.read2 <= STUDY.gates.maxEceIncrease,
  };
  const adopted = Object.values(gates).every(Boolean);
  // 輸出保留 9 位：整體的 R3−read2 差只有 10⁻⁷ 量級，6 位會被抹成 0。判定用的是上面未四捨五入的數字。
  const roundAll = x => typeof x === 'number' ? round(x, 9) : Array.isArray(x) ? x.map(roundAll) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, roundAll(v)])) : x;

  // ── A/B ──
  const AB = parts.filter(p => p.kind === 'ab').flatMap(p => p.results), arms = STUDY.ab.arms, n = AB.length;
  const ci = values => { const m = values.reduce((a, b) => a + b, 0) / values.length, sd = Math.sqrt(values.reduce((a, b) => a + (b - m) ** 2, 0) / (values.length - 1)), e = 1.96 * sd / Math.sqrt(values.length); return { mean: m, lo: m - e, hi: m + e }; };
  const ab = {
    hands: n, seeds: [STUDY.ab.from, STUDY.ab.from + STUDY.ab.hands - 1], dealers: [0, 1, 2, 3].map(d => AB.filter(r => r.dealer === d).length),
    arms: Object.fromEntries(arms.map(a => [a, { score: ci(AB.map(r => r.arms[a].score)), win: ci(AB.map(r => r.arms[a].win)), dealIn: ci(AB.map(r => r.arms[a].dealIn)),
      ordinary: AB.reduce((x, r) => x + r.arms[a].ordinary, 0), changed: AB.reduce((x, r) => x + r.arms[a].changed, 0) }])),
    would: Object.fromEntries(['read2', 'r3'].map(k => [k, { decisions: AB.reduce((x, r) => x + r.arms.base.would[k], 0), hands: AB.filter(r => r.arms.base.would[k]).length }])),
    diffs: Object.fromEntries([['read2', 'base'], ['r3', 'base'], ['r3', 'read2']].map(([a, b]) => [`${a}-${b}`, {
      score: ci(AB.map(r => r.arms[a].score - r.arms[b].score)), win: ci(AB.map(r => r.arms[a].win - r.arms[b].win)), dealIn: ci(AB.map(r => r.arms[a].dealIn - r.arms[b].dealIn)),
      differentHands: AB.filter(r => r.arms[a].seq !== r.arms[b].seq).length }])),
  };

  const summary = roundAll({
    id: STUDY.id, fingerprint: FINGERPRINT, baseline: STUDY.baseline, versions: { balance3: STRATEGY_VERSION, read2: TENPAI_READ_VERSION, r3: R3_VERSION },
    rule: '恰好亮 3 組且打過至少 13 張：R3＝(read2＋balance3)÷2；其他＝read2',
    holdout: { seeds: [STUDY.holdout.from, STUDY.holdout.from + STUDY.holdout.hands - 1], hands: STUDY.holdout.hands, samples: all.length, fiveMelds, mismatch, metrics, diffs, ece: eces, cells },
    gates, adopted, ab,
  });
  writeFileSync(new URL('summary.json', OUT), JSON.stringify(summary, null, 1));
  const p4 = (x, d = 5) => x.toFixed(d), show = (name, s) => console.log(`  ${name}：${s.n} 筆、${s.hands} 局，實際 ${p4(s.actual, 4)}；` + V.map(v => `${v} Brier ${p4(s[v].brier)} logloss ${p4(s[v].logLoss)} 平均 ${p4(s[v].mean, 4)}`).join('｜'));
  console.log(`\nholdout ${summary.holdout.seeds.join('～')}：${all.length} 筆；五組全公開另計 ${fiveMelds}；非目標 R3≠read2 ${mismatch} 筆`);
  for (const k of Object.keys(groups)) show(k, metrics[k]);
  for (const k of Object.keys(groups)) console.log(`  ${k} 配對差 R3−read2：Brier ${p4(diffs[k]['r3-read2'].brier.mean * 1e4, 2)}e-4 [${p4(diffs[k]['r3-read2'].brier.lo * 1e4, 2)}, ${p4(diffs[k]['r3-read2'].brier.hi * 1e4, 2)}]；logloss ${p4(diffs[k]['r3-read2'].logLoss.mean * 1e4, 2)}e-4 [${p4(diffs[k]['r3-read2'].logLoss.lo * 1e4, 2)}, ${p4(diffs[k]['r3-read2'].logLoss.hi * 1e4, 2)}]`);
  console.log(`  ECE：${V.map(v => `${v} ${p4(eces[v], 4)}`).join('、')}`);
  console.log('驗收', gates, adopted ? '→ 採用 R3' : '→ 未全數通過，維持 read2');
  console.log(`\nA/B ${ab.seeds.join('～')}（${n} 局，莊家分布 ${ab.dealers.join('/')}，僅探索）`);
  for (const a of arms) { const x = ab.arms[a]; console.log(`  ${a}：每局 ${x.score.mean.toFixed(2)} 分 [${x.score.lo.toFixed(2)}, ${x.score.hi.toFixed(2)}]，胡 ${(x.win.mean * 100).toFixed(1)}%，放槍 ${(x.dealIn.mean * 100).toFixed(1)}%，普通打牌 ${x.ordinary} 手、換牌 ${x.changed} 手`); }
  for (const [k, d] of Object.entries(ab.diffs)) console.log(`  ${k}：分差 ${d.score.mean.toFixed(2)} [${d.score.lo.toFixed(2)}, ${d.score.hi.toFixed(2)}]，胡差 ${(d.win.mean * 100).toFixed(2)}pp，放槍差 ${(d.dealIn.mean * 100).toFixed(2)}pp，出牌不同 ${d.differentHands} 局`);

  // 頁面用的精簡結果：不含逐筆資料。
  const page = { id: summary.id, fingerprint: summary.fingerprint.slice(0, 12), baseline: summary.baseline, versions: summary.versions, rule: summary.rule, adopted, gates,
    holdout: { seeds: summary.holdout.seeds, hands: summary.holdout.hands, samples: summary.holdout.samples, fiveMelds, metrics: summary.holdout.metrics, diffs: summary.holdout.diffs, ece: summary.holdout.ece, cells: summary.holdout.cells },
    ab: summary.ab };
  writeFileSync(new URL('../src/center-data.ts', import.meta.url), `// 由 node scripts/center-study.mjs 產生，請勿手改；原始逐筆資料在 research-local/center-study（不入站）。
type Metric = { brier: number; logLoss: number; mean: number; absBias: number };
type Group = { n: number; hands: number; actual: number; balance3: Metric; read2: Metric; r3: Metric };
type Range = { mean: number; margin: number; lo: number; hi: number };
type Interval = { mean: number; lo: number; hi: number };
type Cell = { key: string; n: number; hands: number; actual: number } & Record<'balance3' | 'read2' | 'r3', { mean: number; margin: number }>;
type Arm = { score: Interval; win: Interval; dealIn: Interval; ordinary: number; changed: number };
export type GroupKey = 'overall' | 'target' | 'other';
export type CenterStudy = { id: string; fingerprint: string; baseline: string; versions: Record<'balance3' | 'read2' | 'r3', string>; rule: string; adopted: boolean; gates: Record<string, boolean>;
  holdout: { seeds: number[]; hands: number; samples: number; fiveMelds: number; metrics: Record<GroupKey, Group>; diffs: Record<GroupKey, Record<'r3-read2' | 'read2-balance3' | 'r3-balance3', { brier: Range; logLoss: Range }>>; ece: Record<'balance3' | 'read2' | 'r3', number>; cells: Cell[] };
  ab: { hands: number; seeds: number[]; dealers: number[]; arms: Record<'base' | 'read2' | 'r3', Arm>; would: Record<'read2' | 'r3', { decisions: number; hands: number }>; diffs: Record<'read2-base' | 'r3-base' | 'r3-read2', { score: Interval; win: Interval; dealIn: Interval; differentHands: number }> } };
export const CENTER: CenterStudy = ${JSON.stringify(page)};
`);
  console.log(`\n已寫入 research-local/center-study/summary.json 與 src/center-data.ts；總耗時 ${secs()}`);
}
