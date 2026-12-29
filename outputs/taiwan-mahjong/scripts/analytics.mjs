// 對手聽牌估算的離線訓練與驗證：牌室原本的電腦四家互打。只讀 dist，不碰存檔、不連網、不上傳。
// 三段不重疊的種子：
//   訓練 200,000,000 起（2 × 局數）→ 擬合新版係數；
//   開發 300,000,000 起（局數）     → 只用來決定哪些格子退回舊版；回退格已固定寫在 src/tenpai-read.ts，這裡只重新列出供揭露；
//   最終測試 380,000,000 起（局數） → 新舊混合後的實際預測，照預先訂好的驗收條件判定，不再依結果調整特徵、回退格或種子。
// 用法（任何目錄皆可，路徑以 import.meta.url 定位；先 npm run check 產生 dist）：
//   node outputs/taiwan-mahjong/scripts/analytics.mjs [--hands 局數] [--write]
//   預設 6,000 局（共模擬 24,000 局，10 執行緒約 3～4 分鐘）。--write 只能用預設局數，且只有通過驗收才改寫
//   src/tenpai-read-weights.ts 與 src/tenpai-read-report.ts 兩個產物。
// 標籤（對手暗手真的聽牌）只在這支離線腳本使用；正式估計只吃公開線索，見 src/tenpai-read.ts。
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { existsSync, writeFileSync } from 'node:fs';

const DIST = new URL('../dist/', import.meta.url);
if (!existsSync(new URL('tenpai-read.js', DIST))) throw new Error('找不到 dist/tenpai-read.js：請先執行 npm --prefix outputs/taiwan-mahjong run check');
const { createGame, legalActions, applyAction, getObservation } = await import(new URL('engine.js', DIST));
const { chooseAction } = await import(new URL('ai.js', DIST));
const { winningTiles } = await import(new URL('hand.js', DIST));
const { kindOf } = await import(new URL('tiles.js', DIST));
const { tenpaiFeatures } = await import(new URL('strategy.js', DIST));
const { WEIGHTS } = await import(new URL('strategy-weights.js', DIST));
const { readInput, tenpaiReadFeatures, usesNew, cellKey, NEW_CELLS, TENPAI_READ_WIDTH, TENPAI_READ_VERSION } = await import(new URL('tenpai-read.js', DIST));

// 和校準（1M～21M）、準度（50M～）、強度（80M～）、老手數據（8M～）、題庫與精選實戰（< 100,000）都不重疊。
const SEEDS = { train: 200_000_000, dev: 300_000_000, test: 380_000_000 };
const DEFAULT_HANDS = 6000, LEGACY_WIDTH = 8, NEW_WIDTH = TENPAI_READ_WIDTH;
// 列：種子、組數、打牌數、舊版機率、舊特徵 ×8、新特徵 ×29、標籤。
const COL = { seed: 0, melds: 1, discards: 2, old: 3, legacy: 4, fresh: 4 + LEGACY_WIDTH, label: 4 + LEGACY_WIDTH + NEW_WIDTH }, WIDTH = COL.label + 1;
// 新特徵裡的公開線索欄位（見 tenpaiReadFeatures）：最近中張/3、么九字牌比例、剛吃碰、牌牆/100、暗槓。
const CLUE = { middle: 22, outer: 25, called: 26, wall: 27, kong: 28 };
const SAMPLE = 0.4; // 同一家同一時刻會從三個視角各收一次；抽樣降低重複。
const MAX_D = 24, MIN_GROUP = 300;
// 報告檔的型別；和 src/tenpai-read-report.ts 現有內容一致。
const REPORT_TYPES = `type Interval = { mean: number; margin: number };
type Metrics = Record<'old' | 'refit' | 'raw' | 'mixed', { brier: number; logLoss: number }>;
/** 格子代號「組數段|打牌數段」，見 tenpai-read.ts 的 cellKey。usesNew＝這一格用新版，否則沿用舊版。 */
export type GroupRow = { melds: number; river: number; n: number; actual: number; old: number; raw: number; mixed: number; marginOld: number; marginRaw: number; marginMixed: number; usesNew: boolean };
/** defaults[組數 0～4][打過 0～24 張] = [訓練樣本數, 最近三張的中張數, 么九字牌比例, 剛吃碰完的比例, 牌牆剩幾張, 有暗槓的比例]，都是訓練集的實測平均。 */
export type TenpaiReport = { version: string; hands: number; seeds: { train: number; dev: number; test: number }; samples: { train: number; dev: number; test: number }; newCells: string[];
  dev: { diff: Record<'raw' | 'mixed' | 'refit', Interval>; metrics: Metrics; worse: string[]; thin: string[] };
  test: { base: number; constant: number; metrics: Metrics; diff: Record<'raw' | 'mixed' | 'refit', Interval>; ece: Record<'old' | 'refit' | 'raw' | 'mixed', number>; bins: Record<'old' | 'mixed', [number, number][]>; groups: GroupRow[] };
  gates: { brier: boolean; logLoss: boolean }; defaults: number[][][] };
`;
const sigmoid = z => 1 / (1 + Math.exp(-z));
const spread = seed => (Math.imul(seed, 2654435761) >>> 0) || 1;
const rng = seed => { let x = spread(seed ^ 0x2c1b3c6d); return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; };

/** 四家都用牌室的電腦（ai.ts）打一局；每次有人要打牌時，從他的視角讀另外三家。 */
function sample({ from, to }) {
  const rows = []; let fiveMelds = 0;
  for (let seed = from; seed < to; seed++) {
    const random = rng(seed), state = [1, 2, 3, 4].map(n => spread(seed * 4 + n)), waits = new Map();
    let s = createGame({ seed: spread(seed), dealer: seed % 4, matchId: `analytics-${seed}` });
    for (let step = 0; s.phase !== 'handResult'; step++) {
      if (step > 5000) throw new Error(`ANALYTICS_STUCK ${seed}`);
      let actor = 'engine', intent = legalActions(s, 'engine')[0];
      if (!intent) {
        actor = [0, 1, 2, 3].find(x => legalActions(s, x).length);
        const o = getObservation(s, actor);
        if (o.phase === 'awaitDiscard' && o.legalActions.some(a => a.type === 'DISCARD')) for (const seat of [0, 1, 2, 3]) {
          if (seat === actor || random() >= SAMPLE) continue;
          const p = s.players[seat];
          if (p.melds.length >= 5) { fiveMelds++; continue; } // 五組全公開必聽，由規則決定，不進模型。
          const key = `${seat}:${p.concealed.join()}:${p.melds.length}:${+p.restrictions.passedWin}`;
          // 與 strategy-lab 相同的標籤：過水中此刻不能胡，視同未聽。
          if (!waits.has(key)) waits.set(key, !p.restrictions.passedWin && winningTiles(p.concealed.map(kindOf), p.melds).length > 0);
          const own = o.players[seat].discardHistory.map(d => kindOf(d.tileId)), legacy = tenpaiFeatures({ own, melds: o.players[seat].melds.length });
          const old = sigmoid(legacy.reduce((n, v, i) => n + v * WEIGHTS.tenpai[i], 0));
          rows.push(seed, p.melds.length, own.length, old, ...legacy, ...tenpaiReadFeatures(readInput(o, seat)), +waits.get(key));
        }
        const d = chooseAction(o, o.legalActions, state[actor]); state[actor] = d.randomState; intent = d.intent;
      }
      const r = applyAction(s, { opId: `${s.version}:${actor}`, matchId: s.matchId, handId: s.handId, version: s.version, actor, intent });
      if (!r.ok) throw new Error(r.error);
      s = r.state;
    }
  }
  return { rows, fiveMelds };
}

if (!isMainThread) {
  const { rows, fiveMelds } = sample(workerData), data = Float64Array.from(rows);
  parentPort.postMessage({ data, fiveMelds }, [data.buffer]);
} else {
  const args = process.argv.slice(2), at = args.indexOf('--hands'), hands = at >= 0 ? Number(args[at + 1]) : DEFAULT_HANDS, write = args.includes('--write');
  const threads = Math.max(1, Math.min(10, availableParallelism() - 2));
  if (!Number.isSafeInteger(hands) || hands < threads || hands > 200_000) throw new Error(`用法：analytics.mjs [--hands 局數（${threads}～200000）] [--write]`);
  if (write && hands !== DEFAULT_HANDS) throw new Error(`--write 只能用預設的 ${DEFAULT_HANDS} 局：回退格與驗收條件是依這個設定預先訂好的`);
  const started = performance.now(), secs = () => `${((performance.now() - started) / 1000).toFixed(0)}s`;

  async function run(from, total) {
    const parts = await Promise.all(Array.from({ length: threads }, (_, i) => new Promise((ok, fail) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: { from: from + Math.floor(total * i / threads), to: from + Math.floor(total * (i + 1) / threads) } });
      worker.once('message', ok); worker.once('error', fail);
    })));
    const data = new Float64Array(parts.reduce((n, p) => n + p.data.length, 0)); let offset = 0;
    for (const p of parts) { data.set(p.data, offset); offset += p.data.length; }
    return { data, n: data.length / WIDTH, fiveMelds: parts.reduce((n, p) => n + p.fiveMelds, 0) };
  }
  function solve(A, b) { // 高斯消去；特徵只有幾十個，不需要線性代數套件。
    const n = b.length, m = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
      [m[c], m[p]] = [m[p], m[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const f = m[r][c] / m[c][c]; if (f) for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k]; }
    }
    return m.map((r, i) => r[n] / r[i]);
  }
  /** 小型 logistic 迴歸：Newton 法加輕微 ridge，避免稀少特徵（三、四組）發散。 */
  function fit(data, offset, width) {
    let w = Array(width).fill(0);
    for (let round = 0; round < 25; round++) {
      const A = Array.from({ length: width }, (_, i) => Array.from({ length: width }, (_, j) => i === j ? 1 : 0)), g = w.map(v => -v);
      for (let r = 0; r < data.length; r += WIDTH) {
        let z = 0; for (let i = 0; i < width; i++) z += w[i] * data[r + offset + i];
        const p = sigmoid(z), h = p * (1 - p), e = data[r + COL.label] - p;
        for (let i = 0; i < width; i++) { const x = data[r + offset + i]; if (!x) continue; g[i] += x * e; for (let j = 0; j <= i; j++) A[i][j] += h * x * data[r + offset + j]; }
      }
      for (let i = 0; i < width; i++) for (let j = 0; j < i; j++) A[j][i] = A[i][j];
      const step = solve(A, g); w = w.map((v, i) => v + step[i]);
      if (Math.max(...step.map(Math.abs)) < 1e-7) break;
    }
    return w.map(v => Number(v.toFixed(5)));
  }
  const predictor = (offset, w) => (data, r) => { let z = 0; for (let i = 0; i < w.length; i++) z += w[i] * data[r + offset + i]; return sigmoid(z); };

  console.log(`對手聽牌估算 ${TENPAI_READ_VERSION}：訓練 ${SEEDS.train}～ ${hands * 2} 局、開發 ${SEEDS.dev}～ ${hands} 局、最終測試 ${SEEDS.test}～ ${hands} 局，${threads} 個執行緒`);
  const train = await run(SEEDS.train, hands * 2), dev = await run(SEEDS.dev, hands), final = await run(SEEDS.test, hands);
  console.log(`模擬完成 ${secs()}；訓練 ${train.n}、開發 ${dev.n}、最終測試 ${final.n} 筆；五組全公開（規則判定必聽，不進模型）${train.fiveMelds + dev.fiveMelds + final.fiveMelds} 筆`);
  const wRefit = fit(train.data, COL.legacy, LEGACY_WIDTH), wNew = fit(train.data, COL.fresh, NEW_WIDTH), raw = predictor(COL.fresh, wNew);
  // 混合＝正式估計：回退規則和 src/tenpai-read.ts 的 usesNew 是同一個函式。
  const models = { old: (data, r) => data[r + COL.old], refit: predictor(COL.legacy, wRefit), raw, mixed: (data, r) => usesNew(data[r + COL.melds], data[r + COL.discards]) ? raw(data, r) : data[r + COL.old] };
  const names = Object.keys(models);

  /** 指標；誤差以局為單位（同一局的觀察彼此相關）。 */
  function score({ data }) {
    const sum = Object.fromEntries(names.map(k => [k, { brier: 0, log: 0 }])), perSeed = new Map(), groups = new Map(), deciles = Object.fromEntries(names.map(k => [k, []]));
    let n = 0, positives = 0;
    for (let r = 0; r < data.length; r += WIDTH) {
      const y = data[r + COL.label], p = Object.fromEntries(names.map(k => [k, models[k](data, r)]));
      n++; positives += y;
      for (const k of names) { sum[k].brier += (p[k] - y) ** 2; sum[k].log -= Math.log(Math.min(1 - 1e-12, Math.max(1e-12, y ? p[k] : 1 - p[k]))); deciles[k].push([p[k], y]); }
      const s = perSeed.get(data[r]) ?? { n: 0, raw: 0, mixed: 0, refit: 0 }; s.n++; for (const k of ['raw', 'mixed', 'refit']) s[k] += (p[k] - y) ** 2 - (p.old - y) ** 2; perSeed.set(data[r], s);
      const key = cellKey(data[r + COL.melds], data[r + COL.discards]), g = groups.get(key) ?? { n: 0, y: 0, old: 0, raw: 0, mixed: 0, seeds: new Map() };
      g.n++; g.y += y; g.old += p.old; g.raw += p.raw; g.mixed += p.mixed; groups.set(key, g);
      const c = g.seeds.get(data[r]) ?? [0, 0, 0, 0]; c[0]++; c[1] += p.old - y; c[2] += p.raw - y; c[3] += p.mixed - y; g.seeds.set(data[r], c);
    }
    const ci = field => { const list = [...perSeed.values()], mean = list.reduce((a, s) => a + s[field], 0) / n; return { mean: +mean.toFixed(6), margin: +(1.96 * Math.sqrt(list.reduce((a, s) => a + (s[field] - mean * s.n) ** 2, 0)) / n).toFixed(6) }; };
    const metrics = Object.fromEntries(names.map(k => [k, { brier: +(sum[k].brier / n).toFixed(5), logLoss: +(sum[k].log / n).toFixed(5) }]));
    const base = positives / n;
    const bins = Object.fromEntries(Object.entries(deciles).map(([k, list]) => { list.sort((a, b) => a[0] - b[0]); return [k, Array.from({ length: 10 }, (_, i) => { const b = list.slice(Math.floor(list.length * i / 10), Math.floor(list.length * (i + 1) / 10)); return [+(b.reduce((a, x) => a + x[0], 0) / b.length).toFixed(4), +(b.reduce((a, x) => a + x[1], 0) / b.length).toFixed(4)]; })]; }));
    const ece = Object.fromEntries(names.map(k => [k, +(bins[k].reduce((a, [p, y]) => a + Math.abs(p - y), 0) / 10).toFixed(4)]));
    // 分組偏差＝平均預測−實際；margin 以局為單位（下限是逐筆獨立的二項誤差）。
    const table = [...groups].sort(([a], [b]) => { const [x, y] = [a, b].map(k => k.split('|').map(Number)); return x[0] - y[0] || x[1] - y[1]; }).map(([key, g]) => {
      const [melds, river] = key.split('|').map(Number), actual = g.y / g.n, binomial = 1.96 * Math.sqrt(Math.max(actual * (1 - actual), 1e-4) / g.n), list = [...g.seeds.values()];
      const margin = i => { const bias = list.reduce((a, c) => a + c[i], 0) / g.n; return Math.max(binomial, 1.96 * Math.sqrt(list.reduce((a, c) => a + (c[i] - bias * c[0]) ** 2, 0)) / g.n); };
      return { melds, river, n: g.n, actual: +actual.toFixed(4), old: +(g.old / g.n).toFixed(4), raw: +(g.raw / g.n).toFixed(4), mixed: +(g.mixed / g.n).toFixed(4),
        marginOld: +margin(1).toFixed(4), marginRaw: +margin(2).toFixed(4), marginMixed: +margin(3).toFixed(4), usesNew: NEW_CELLS.includes(key) };
    });
    return { samples: n, hands: perSeed.size, base: +base.toFixed(4), constant: +(base * (1 - base)).toFixed(5), metrics, diff: { raw: ci('raw'), mixed: ci('mixed'), refit: ci('refit') }, bins, ece, groups: table };
  }
  const fmt = x => `${(x.mean * 1e4).toFixed(2)}（±${(x.margin * 1e4).toFixed(2)}）×10⁻⁴`, signed = v => `${v >= 0 ? '+' : ''}${v.toFixed(3)}`;
  const show = (title, v) => {
    console.log(`\n${title}：${v.samples} 筆、${v.hands} 局；聽牌比例 ${(v.base * 100).toFixed(1)}%，只猜平均的 Brier ${v.constant}`);
    console.log('  Brier／log loss／ECE：', names.map(k => `${k} ${v.metrics[k].brier}／${v.metrics[k].logLoss}／${v.ece[k]}`).join('；'));
    console.log(`  與舊版配對的 Brier 差：未回退新版 ${fmt(v.diff.raw)}；混合 ${fmt(v.diff.mixed)}；同式重擬 ${fmt(v.diff.refit)}`);
    for (const g of v.groups) console.log(`  格 ${g.melds}|${g.river} ${g.usesNew ? '新版' : '回退'} n=${g.n} 實際 ${g.actual}  偏差：舊 ${signed(g.old - g.actual)}±${g.marginOld}  未回退 ${signed(g.raw - g.actual)}±${g.marginRaw}  混合 ${signed(g.mixed - g.actual)}±${g.marginMixed}`);
  };
  const d = score(dev), t = score(final);
  console.log(`\n格子代號：組數段（0＝0～1 組、1＝2 組、2＝3 組、3＝4 組以上）|打牌數段（-1＝0 張、0＝1～4、1＝5～8、2＝9～12、3＝13 以上）。用新版的格子：${NEW_CELLS.join('、')}`);
  show('開發集（只供揭露回退依據；回退格已固定）', d);
  // 開發集上的回退依據，重新列出核對：偏差超出誤差又比舊版大，或樣本不足。
  const devWorse = d.groups.filter(g => g.n >= MIN_GROUP && Math.abs(g.raw - g.actual) > g.marginRaw && Math.abs(g.raw - g.actual) > Math.abs(g.old - g.actual)).map(g => `${g.melds}|${g.river}`);
  const devThin = d.groups.filter(g => g.n < MIN_GROUP).map(g => `${g.melds}|${g.river}`);
  console.log(`  開發集偏差變大的格：${devWorse.join('、') || '無'}；樣本不足 ${MIN_GROUP} 的格：${devThin.join('、') || '無'}`);
  show('最終測試集（從沒看過的種子，驗收用）', t);

  // 預先訂好的驗收：混合模型與舊版配對的 Brier 差，95% 區間整段小於 0；log loss 不比舊版差。ECE 與各格偏差只揭露、不當門檻。
  const gates = { brier: t.diff.mixed.mean + t.diff.mixed.margin < 0, logLoss: t.metrics.mixed.logLoss <= t.metrics.old.logLoss };
  const pass = gates.brier && gates.logLoss;
  console.log('\n驗收', gates, pass ? '→ 通過' : '→ 未通過，維持舊版');
  console.log('新版係數', JSON.stringify(wNew));

  // 頁面的「預設線索」：訓練集裡同組數、同打牌張數時，各公開線索的實測平均；n 也用來標出外推範圍。
  const clues = Array.from({ length: 5 }, () => Array.from({ length: MAX_D + 1 }, () => ({ n: 0, middle: 0, outer: 0, called: 0, wall: 0, kong: 0 })));
  for (let r = 0; r < train.data.length; r += WIDTH) {
    const c = clues[Math.min(4, train.data[r + COL.melds])][Math.min(MAX_D, train.data[r + COL.discards])], f = i => train.data[r + COL.fresh + i];
    c.n++; c.middle += f(CLUE.middle) * 3; c.outer += f(CLUE.outer); c.called += f(CLUE.called); c.wall += f(CLUE.wall) * 100; c.kong += f(CLUE.kong);
  }
  const defaults = clues.map(row => row.map(c => c.n ? [c.n, +(c.middle / c.n).toFixed(3), +(c.outer / c.n).toFixed(3), +(c.called / c.n).toFixed(3), +(c.wall / c.n).toFixed(1), +(c.kong / c.n).toFixed(3)] : [0, 0, 0, 0, 0, 0]));

  const report = { version: TENPAI_READ_VERSION, hands, seeds: SEEDS, samples: { train: train.n, dev: d.samples, test: t.samples }, newCells: NEW_CELLS,
    dev: { diff: d.diff, metrics: d.metrics, worse: devWorse, thin: devThin },
    test: { base: t.base, constant: t.constant, metrics: t.metrics, diff: t.diff, ece: t.ece, bins: { old: t.bins.old, mixed: t.bins.mixed }, groups: t.groups },
    gates, defaults };
  // 雲端（GitHub Actions）只看日誌：完整報告與係數都印出來，不上傳任何檔案。
  console.log(`REPORT ${JSON.stringify(report)}`);
  console.log(`總耗時 ${secs()}`);

  if (write) {
    if (!pass) { console.error('未通過驗收，不寫入係數。'); process.exitCode = 1; }
    else {
      const head = '// 由 node scripts/analytics.mjs --write 產生，請勿手改；只有通過驗收才會寫入。\n';
      writeFileSync(new URL('../src/tenpai-read-weights.ts', import.meta.url), `${head}export const TENPAI_READ: readonly number[] | null = ${JSON.stringify(wNew)};\n`);
      writeFileSync(new URL('../src/tenpai-read-report.ts', import.meta.url), `${head}${REPORT_TYPES}export const TENPAI_REPORT: TenpaiReport | null = ${JSON.stringify(report)};\n`);
      console.log('已寫入 src/tenpai-read-weights.ts 與 src/tenpai-read-report.ts；請重跑 npm run check。');
    }
  }
}
