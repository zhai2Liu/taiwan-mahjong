// 凍結實驗 2026-12-29「亮四組 9～12 捨牌」開發首段：read2 在這一格是否低估聽牌率（y−read2，正為低估）。
// 規則在執行前寫死於 STUDY，不依結果改：
//   基準＝#59 + 七頁 tw16-read-2；舊 510M 段只供發想，這裡不用。
//   開發種子 610,000,000～610,011,999（12,000 局，乘法打散同 center-study.mjs）；四家都是牌室原本的電腦；
//   每次有人要打牌，從他的視角讀另外三家（捨牌前視角），同 center-study.mjs。
//   目標＝恰好亮 4 組、打過 9～12 張。標籤只看牌形（暗手 winningTiles 非空）；被讀的一家處於過水時不收，另記筆數。五組全公開另記不收。
//   主樣本＝每局每家「首次進入目標」那一筆（若那一筆正在過水，這局家不進主樣本，另記）；全部目標觀察只作相依性敏感度。
//   區間：按整局重抽 bootstrap 5,000 次（固定 RNG），95% 百分位區間；全部 12,000 局一起重抽，主樣本、全觀察、全局共用同一批重抽。
//   一次無效早停：主指標 y−read2 下限 ≤ +1 百分點，或全觀察下限 ≤ 0 → 結束此假設、不再抽樣。
//   未早停也只回報「允許擴至 80,000 局」；擴充、保留集（710,000,000 起）與候選都不在這支腳本裡做。
// 用法（先 npm --prefix outputs/taiwan-mahjong run check）：node outputs/taiwan-mahjong/scripts/four-study.mjs
//   分塊存在 research-local/four/（不入站）；中斷後重跑只補缺的塊；版本或種子對不上就停下，不覆寫。
//   每塊保存完整目標逐筆與全局逐局統計；全部完成後寫 research-local/four/summary.json。
// 標籤（對手暗手真的聽牌）只在這支離線腳本使用；被估計的 read2／balance3 只吃公開線索。
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';

const DIST = new URL('../dist/', import.meta.url), OUT = new URL('../research-local/four/', import.meta.url);
if (!existsSync(new URL('tenpai-read.js', DIST))) throw new Error('找不到 dist/tenpai-read.js：請先執行 npm --prefix outputs/taiwan-mahjong run check');
const { createGame, legalActions, applyAction, getObservation } = await import(new URL('engine.js', DIST));
const { chooseAction } = await import(new URL('ai.js', DIST));
const { winningTiles } = await import(new URL('hand.js', DIST));
const { kindOf } = await import(new URL('tiles.js', DIST));
const { tenpaiFeatures, STRATEGY_VERSION } = await import(new URL('strategy.js', DIST));
const { WEIGHTS } = await import(new URL('strategy-weights.js', DIST));
const { TENPAI_READ } = await import(new URL('tenpai-read-weights.js', DIST));
const { readInput, estimateTenpai, TENPAI_READ_VERSION } = await import(new URL('tenpai-read.js', DIST));
// 預先方案綁定的版本；不同就停，不拿別的基準來跑。
if (TENPAI_READ_VERSION !== 'tw16-read-2' || STRATEGY_VERSION !== 'tw16-balance-3') throw new Error(`版本不符：read ${TENPAI_READ_VERSION}、strategy ${STRATEGY_VERSION}；本方案凍結在 tw16-read-2／tw16-balance-3`);

const STUDY = {
  id: 'four-2026-12-29', format: 1, baseline: '#59 + 七頁 tw16-read-2', phase: 'dev-first',
  target: { melds: 4, discards: [9, 12] },
  dev: { from: 610_000_000, hands: 12000, chunk: 200 },
  bootstrap: { reps: 5000, seed: 20261229, level: 0.95 },
  stop: { primaryLoMax: 0.01, allLoMax: 0 },
  // 以下只記錄預先方案，不在這支腳本執行。
  later: { expandHands: 80000, minSeatHands: 1300, minUntenpai: 40, holdoutFrom: 710_000_000, holdoutHands: 80000 },
};
const MODULES = ['engine', 'ai', 'hand', 'tiles', 'analysis', 'safety', 'scoring', 'validation', 'strategy', 'strategy-weights', 'tenpai-read', 'tenpai-read-weights'];
const sha = s => createHash('sha256').update(s).digest('hex');
const MODULE_SHA = Object.fromEntries(MODULES.map(m => [m, sha(readFileSync(new URL(`${m}.js`, DIST)))]));
const FINGERPRINT = sha(JSON.stringify({ STUDY, STRATEGY_VERSION, TENPAI_READ_VERSION, modules: MODULE_SHA }));
const sigmoid = z => 1 / (1 + Math.exp(-z));
const spread = seed => (Math.imul(seed, 2654435761) >>> 0) || 1;
const apply = (s, actor, intent) => { const r = applyAction(s, { opId: `${s.version}:${actor}`, matchId: s.matchId, handId: s.handId, version: s.version, actor, intent }); if (!r.ok) throw new Error(r.error); return r.state; };
const legacyOf = (own, melds) => sigmoid(tenpaiFeatures({ own, melds }).reduce((n, v, i) => n + v * WEIGHTS.tenpai[i], 0));
const clampLog = (p, y) => -Math.log(Math.min(1 - 1e-12, Math.max(1e-12, y ? p : 1 - p)));
const isTarget = (melds, discards) => melds === STUDY.target.melds && discards >= STUDY.target.discards[0] && discards <= STUDY.target.discards[1];

// 目標逐筆：種子、步序、觀察者、被讀的一家、組數、打牌數、過水、牌形聽牌、balance3、read2。
const TCOLS = ['seed', 'step', 'observer', 'seat', 'melds', 'discards', 'passedWin', 'label', 'balance3', 'read2'], TW = TCOLS.length;
// 全局逐局（不含過水與五組）：筆數、實際聽牌、read2 和、balance3 和、兩版 Brier 和、兩版 logloss 和、過水排除筆數、五組排除筆數。
const GCOLS = ['n', 'y', 'read2', 'balance3', 'brierRead2', 'brierBalance3', 'logRead2', 'logBalance3', 'passedWin', 'fiveMelds'], GW = GCOLS.length;

/** 四家原電腦打完一局；每次有人要打牌，從他的視角讀另外三家。 */
function play(from, to) {
  const target = [], global = [];
  for (let seed = from; seed < to; seed++) {
    const state = [1, 2, 3, 4].map(n => spread(seed * 4 + n)), waits = new Map(), g = new Array(GW).fill(0);
    let s = createGame({ seed: spread(seed), dealer: seed % 4, matchId: `center-${seed}` });
    for (let step = 0; s.phase !== 'handResult'; step++) {
      if (step > 5000) throw new Error(`FOUR_STUCK ${seed}`);
      let actor = 'engine', intent = legalActions(s, 'engine')[0];
      if (!intent) {
        actor = [0, 1, 2, 3].find(x => legalActions(s, x).length);
        const o = getObservation(s, actor);
        if (o.phase === 'awaitDiscard' && o.legalActions.some(a => a.type === 'DISCARD')) for (const seat of [0, 1, 2, 3]) {
          if (seat === actor) continue;
          const p = s.players[seat];
          if (p.melds.length >= 5) { g[9]++; continue; } // 五組全公開必聽，由規則決定，不進模型。
          // 標籤只看牌形；過水與否另存，不混進標籤。
          const key = `${seat}:${p.concealed.join()}:${p.melds.length}`;
          if (!waits.has(key)) waits.set(key, winningTiles(p.concealed.map(kindOf), p.melds).length > 0);
          const y = +waits.get(key), passed = +!!p.restrictions.passedWin;
          const own = o.players[seat].discardHistory.map(d => kindOf(d.tileId)), melds = o.players[seat].melds.length, x = readInput(o, seat);
          const b = legacyOf(own, melds), r2 = estimateTenpai(x, b, TENPAI_READ);
          if (r2 === null) throw new Error('TENPAI_READ 係數缺少');
          if (isTarget(melds, own.length)) target.push(seed, step, actor, seat, melds, own.length, passed, y, b, r2);
          if (passed) { g[8]++; continue; }
          g[0]++; g[1] += y; g[2] += r2; g[3] += b; g[4] += (r2 - y) ** 2; g[5] += (b - y) ** 2; g[6] += clampLog(r2, y); g[7] += clampLog(b, y);
        }
        const d = chooseAction(o, o.legalActions, state[actor]); state[actor] = d.randomState; intent = d.intent;
      }
      s = apply(s, actor, intent);
    }
    global.push(...g);
  }
  return { target, global };
}

if (!isMainThread) {
  parentPort.on('message', ({ from, to, file }) => {
    const body = play(from, to), tmp = `${file}.tmp`;
    writeFileSync(new URL(tmp, OUT), JSON.stringify({ fingerprint: FINGERPRINT, from, to, tcols: TCOLS, gcols: GCOLS, ...body }));
    renameSync(new URL(tmp, OUT), new URL(file, OUT));
    parentPort.postMessage(file);
  });
} else {
  const started = performance.now(), secs = () => `${((performance.now() - started) / 1000).toFixed(0)}s`;
  mkdirSync(OUT, { recursive: true });
  const manifest = new URL('manifest.json', OUT);
  if (existsSync(manifest)) {
    const m = JSON.parse(readFileSync(manifest, 'utf8'));
    if (m.fingerprint !== FINGERPRINT) throw new Error(`research-local/four 裡是另一個版本或種子設定的資料（${m.fingerprint.slice(0, 12)} ≠ ${FINGERPRINT.slice(0, 12)}）；不覆寫，請先移走該資料夾再跑。`);
  } else writeFileSync(manifest, JSON.stringify({ fingerprint: FINGERPRINT, study: STUDY, versions: { STRATEGY_VERSION, TENPAI_READ_VERSION }, modules: MODULE_SHA, node: process.version }, null, 1));
  const { from: D0, hands: N, chunk } = STUDY.dev, tasks = [];
  for (let a = D0; a < D0 + N; a += chunk) tasks.push({ from: a, to: Math.min(D0 + N, a + chunk), file: `dev-${a}.json` });
  /** 已完成的塊要逐一核對指紋、種子範圍、欄位與局數，對不上就停。 */
  const load = t => {
    const d = JSON.parse(readFileSync(new URL(t.file, OUT), 'utf8'));
    if (d.fingerprint !== FINGERPRINT || d.from !== t.from || d.to !== t.to) throw new Error(`${t.file} 的版本或種子範圍對不上；不覆寫，請檢查 research-local/four。`);
    if (JSON.stringify(d.tcols) !== JSON.stringify(TCOLS) || JSON.stringify(d.gcols) !== JSON.stringify(GCOLS) || d.target.length % TW || d.global.length !== (t.to - t.from) * GW) throw new Error(`${t.file} 欄位或局數不對`);
    for (let r = 0; r < d.target.length; r += TW) if (d.target[r] < t.from || d.target[r] >= t.to) throw new Error(`${t.file} 有範圍外的種子`);
    return d;
  };
  const stray = readdirSync(OUT).filter(f => f !== 'manifest.json' && f !== 'summary.json' && !tasks.some(t => t.file === f));
  if (stray.length) throw new Error(`research-local/four 有不認得的檔案：${stray.join('、')}`);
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

  // ── 逐局累計：每局一列，三組（主樣本、全目標觀察、全局）各 8 個和 ──
  // 和的欄位：n、y、read2、balance3、Brier read2、Brier balance3、logloss read2、logloss balance3。
  const K = 8, groups = ['primary', 'allTarget', 'global'], acc = Object.fromEntries(groups.map(g => [g, new Float64Array(N * K)]));
  const add = (g, h, y, r2, b) => { const a = acc[g], o = h * K; a[o]++; a[o + 1] += y; a[o + 2] += r2; a[o + 3] += b; a[o + 4] += (r2 - y) ** 2; a[o + 5] += (b - y) ** 2; a[o + 6] += clampLog(r2, y); a[o + 7] += clampLog(b, y); };
  const C = Object.fromEntries(TCOLS.map((c, i) => [c, i]));
  let targetRows = 0, targetPassed = 0, firstPassed = 0, globalPassed = 0, fiveMelds = 0;
  const seatHands = { primary: 0, primaryUntenpai: 0, allTarget: new Set(), allTargetUntenpai: new Set() };
  for (const p of parts) {
    for (let h = 0; h < p.to - p.from; h++) {
      const g = p.global.slice(h * GW, (h + 1) * GW), o = (p.from - D0 + h) * K;
      for (let k = 0; k < K; k++) acc.global[o + k] = g[k];
      globalPassed += g[8]; fiveMelds += g[9];
    }
    const seen = new Set();
    for (let r = 0; r < p.target.length; r += TW) {
      const row = p.target.slice(r, r + TW), h = row[C.seed] - D0, sh = `${row[C.seed]}:${row[C.seat]}`, first = !seen.has(sh);
      seen.add(sh); targetRows++;
      if (first && row[C.passedWin]) firstPassed++;
      if (row[C.passedWin]) { targetPassed++; continue; }
      add('allTarget', h, row[C.label], row[C.read2], row[C.balance3]);
      seatHands.allTarget.add(sh); if (!row[C.label]) seatHands.allTargetUntenpai.add(sh);
      if (first) { add('primary', h, row[C.label], row[C.read2], row[C.balance3]); seatHands.primary++; if (!row[C.label]) seatHands.primaryUntenpai++; }
    }
  }

  // ── 指標與按整局重抽的 bootstrap ──
  const METRICS = {
    'y-read2': s => (s[1] - s[2]) / s[0], 'y-balance3': s => (s[1] - s[3]) / s[0], actual: s => s[1] / s[0],
    'read2.mean': s => s[2] / s[0], 'balance3.mean': s => s[3] / s[0],
    'read2.brier': s => s[4] / s[0], 'balance3.brier': s => s[5] / s[0], 'read2.logLoss': s => s[6] / s[0], 'balance3.logLoss': s => s[7] / s[0],
  };
  const total = g => { const s = new Float64Array(K), a = acc[g]; for (let h = 0; h < N; h++) for (let k = 0; k < K; k++) s[k] += a[h * K + k]; return s; };
  const point = Object.fromEntries(groups.map(g => { const s = total(g); return [g, { n: s[0], ...Object.fromEntries(Object.entries(METRICS).map(([k, f]) => [k, f(s)])) }]; }));
  const hands = Object.fromEntries(groups.map(g => { let c = 0; for (let h = 0; h < N; h++) if (acc[g][h * K]) c++; return [g, c]; }));
  // mulberry32：固定種子，可重現。
  let rs = STUDY.bootstrap.seed >>> 0;
  const rand = () => { rs = (rs + 0x6D2B79F5) >>> 0; let t = rs; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const B = STUDY.bootstrap.reps, reps = Object.fromEntries(groups.map(g => [g, Object.fromEntries(Object.keys(METRICS).map(k => [k, new Float64Array(B)]))]));
  const s = Object.fromEntries(groups.map(g => [g, new Float64Array(K)]));
  for (let b = 0; b < B; b++) {
    for (const g of groups) s[g].fill(0);
    for (let i = 0; i < N; i++) { const o = Math.floor(rand() * N) * K; for (const g of groups) { const a = acc[g], t = s[g]; for (let k = 0; k < K; k++) t[k] += a[o + k]; } }
    for (const g of groups) for (const [k, f] of Object.entries(METRICS)) reps[g][k][b] = f(s[g]);
  }
  const q = (sorted, p) => { const x = (sorted.length - 1) * p, i = Math.floor(x); return sorted[i] + (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * (x - i); };
  const alpha = (1 - STUDY.bootstrap.level) / 2;
  const interval = (g, k) => { const v = Float64Array.from(reps[g][k]).sort(); return { est: point[g][k], lo: q(v, alpha), hi: q(v, 1 - alpha), sd: Math.sqrt(v.reduce((a, x) => a + x * x, 0) / B - (v.reduce((a, x) => a + x, 0) / B) ** 2) }; };
  const report = Object.fromEntries(groups.map(g => [g, { n: point[g].n, hands: hands[g], ...Object.fromEntries(Object.keys(METRICS).map(k => [k, interval(g, k)])) }]));
  report.primary.seatHands = seatHands.primary; report.primary.untenpaiSeatHands = seatHands.primaryUntenpai;
  report.allTarget.seatHands = seatHands.allTarget.size; report.allTarget.untenpaiSeatHands = seatHands.allTargetUntenpai.size;

  // ── 相依性對照：主樣本（一局家一筆）對全目標觀察；全觀察的逐筆獨立假設區間 vs 按局重抽區間 ──
  let sq = 0; const mAll = point.allTarget['y-read2'];
  for (const p of parts) for (let r = 0; r < p.target.length; r += TW) if (!p.target[r + C.passedWin]) sq += ((p.target[r + C.label] - p.target[r + C.read2]) - mAll) ** 2;
  const nAll = point.allTarget.n, naiveHalf = 1.96 * Math.sqrt(sq / (nAll - 1) / nAll), bootHalf = (report.allTarget['y-read2'].hi - report.allTarget['y-read2'].lo) / 2;
  const dependence = {
    primary: { n: point.primary.n, seatHands: seatHands.primary, hands: hands.primary, 'y-read2': report.primary['y-read2'] },
    allTarget: { n: nAll, seatHands: seatHands.allTarget.size, hands: hands.allTarget, obsPerSeatHand: nAll / seatHands.allTarget.size, 'y-read2': report.allTarget['y-read2'] },
    allTargetNaiveHalfWidth: naiveHalf, allTargetBootstrapHalfWidth: bootHalf, designEffect: (bootHalf / naiveHalf) ** 2,
    primaryMinusAll: point.primary['y-read2'] - mAll,
    note: '全觀察同一局家在多個觀察者／多個時點重複出現；按局重抽與逐筆獨立假設的區間寬度比平方即近似設計效應。',
  };

  // ── 早停判定（只看預先訂的兩個下限） ──
  const pLo = report.primary['y-read2'].lo, aLo = report.allTarget['y-read2'].lo;
  const stopReasons = [...(pLo <= STUDY.stop.primaryLoMax ? [`主樣本 y−read2 下限 ${(pLo * 100).toFixed(2)}pp ≤ +1pp`] : []), ...(aLo <= STUDY.stop.allLoMax ? [`全觀察 y−read2 下限 ${(aLo * 100).toFixed(2)}pp ≤ 0`] : [])];
  const earlyStop = stopReasons.length > 0;
  const decision = earlyStop ? '早停：結束此假設，不再抽樣，不擴充、不開保留集、無候選' : `未早停：依預先方案允許同段擴至 ${STUDY.later.expandHands} 局（本腳本不執行）`;

  const round = x => typeof x === 'number' ? +x.toFixed(9) : Array.isArray(x) ? x.map(round) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, round(v)])) : x;
  const summary = round({
    id: STUDY.id, phase: STUDY.phase, fingerprint: FINGERPRINT, baseline: STUDY.baseline, versions: { read2: TENPAI_READ_VERSION, balance3: STRATEGY_VERSION }, modules: MODULE_SHA, node: process.version,
    target: '恰好亮 4 組、打過 9～12 張；標籤＝暗手牌形聽牌（winningTiles 非空），過水不收、另記',
    seeds: [D0, D0 + N - 1], hands: N, bootstrap: { ...STUDY.bootstrap, unit: '整局（全部 12000 局一起重抽）', interval: '百分位' },
    counts: { targetRows, targetPassedWinExcluded: targetPassed, firstEntryPassedWinExcluded: firstPassed, globalPassedWinExcluded: globalPassed, fiveMeldsExcluded: fiveMelds },
    primary: report.primary, allTarget: report.allTarget, global: report.global, dependence,
    stopRule: STUDY.stop, earlyStop, stopReasons, decision, later: STUDY.later,
  });
  writeFileSync(new URL('summary.json', OUT), JSON.stringify(summary, null, 1));
  const pp = x => `${(x * 100).toFixed(2)}pp`, iv = (x, f = pp) => `${f(x.est)} [${f(x.lo)}, ${f(x.hi)}]`, f5 = x => x.toFixed(5);
  console.log(`\n開發 ${summary.seeds.join('～')}（${N} 局）：目標逐筆 ${targetRows}（過水排除 ${targetPassed}，首次進入即過水 ${firstPassed}）；全局過水排除 ${globalPassed}、五組排除 ${fiveMelds}`);
  for (const g of groups) {
    const r = report[g];
    console.log(`  ${g}：${r.n} 筆、${r.hands} 局${r.seatHands !== undefined ? `、${r.seatHands} 局家（未聽 ${r.untenpaiSeatHands}）` : ''}；實際 ${iv(r.actual)}`);
    console.log(`    y−read2 ${iv(r['y-read2'])}｜y−balance3 ${iv(r['y-balance3'])}`);
    console.log(`    Brier read2 ${iv(r['read2.brier'], f5)} balance3 ${iv(r['balance3.brier'], f5)}｜logloss read2 ${iv(r['read2.logLoss'], f5)} balance3 ${iv(r['balance3.logLoss'], f5)}`);
  }
  console.log(`  相依性：全觀察每局家 ${dependence.allTarget.obsPerSeatHand.toFixed(2)} 筆，逐筆半寬 ${pp(naiveHalf)} vs 按局 ${pp(bootHalf)}，設計效應 ${dependence.designEffect.toFixed(2)}；主−全 ${pp(dependence.primaryMinusAll)}`);
  console.log(`判定：${decision}${earlyStop ? `（${stopReasons.join('；')}）` : ''}`);
  console.log(`\n已寫入 research-local/four/summary.json；總耗時 ${secs()}`);
}
