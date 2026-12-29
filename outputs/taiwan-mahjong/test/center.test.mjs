import test from 'node:test';
import assert from 'node:assert/strict';
import { CENTER } from '../dist/center-data.js';
import { bars, barScale, cellRows, gateRows, keyBiases, paired, verdict, versions, LOW_BELOW } from '../dist/center.js';
import { estimateTenpai, estimateTenpaiR3, isR3Target, R3_VERSION, TENPAI_READ_VERSION, TENPAI_READ_WIDTH } from '../dist/tenpai-read.js';
import { TENPAI_READ } from '../dist/tenpai-read-weights.js';
import { TENPAI_REPORT } from '../dist/tenpai-read-report.js';
import { STRATEGY_VERSION } from '../dist/strategy.js';

test('凍結實驗：種子、局數與版本照預先訂好的設定；頁面資料不含逐筆觀察', () => {
  assert.deepEqual(CENTER.holdout.seeds, [510_000_000, 510_003_999]); assert.equal(CENTER.holdout.hands, 4000);
  assert.deepEqual(CENTER.ab.seeds, [520_000_000, 520_000_499]); assert.equal(CENTER.ab.hands, 500);
  assert.deepEqual(CENTER.ab.dealers, [125, 125, 125, 125], '莊家依種子輪替');
  assert.deepEqual(CENTER.versions, { balance3: STRATEGY_VERSION, read2: TENPAI_READ_VERSION, r3: R3_VERSION });
  const m = CENTER.holdout.metrics;
  assert.equal(m.target.n + m.other.n, m.overall.n); assert.equal(m.overall.n, CENTER.holdout.samples);
  assert.ok(m.overall.hands <= 4000 && m.target.hands <= m.target.n);
  assert.ok(!JSON.stringify(CENTER).includes('"rows"'), '逐筆資料只留在 research-local');
  // 舊報告的種子不變：380,000,000 段只是發想資料，不是本輪樣本。
  assert.equal(TENPAI_REPORT.seeds.test, 380_000_000); assert.notEqual(CENTER.holdout.seeds[0], TENPAI_REPORT.seeds.test);
});

test('驗收判定和數字一致；沒全過就不採用，非目標逐筆相同', () => {
  const g = CENTER.gates, t = CENTER.holdout.metrics.target, d = CENTER.holdout.diffs;
  assert.equal(CENTER.adopted, Object.values(g).every(Boolean));
  assert.equal(g.sample, t.n >= 300 && t.hands >= 100);
  assert.equal(g.targetBrierCi, d.target['r3-read2'].brier.hi < 0);
  assert.equal(g.targetAbsBias, t.r3.absBias <= t.read2.absBias);
  assert.equal(g.otherEqual, true);
  for (const k of ['brier', 'logLoss']) assert.deepEqual([d.other['r3-read2'][k].lo, d.other['r3-read2'][k].hi], [0, 0], `其他格 ${k} 逐筆相同`);
  // 判定用未四捨五入的數字；差距大於輸出精度時要對得上。
  for (const [key, group, metric] of [['targetBrier', 'target', 'brier'], ['overallBrier', 'overall', 'brier'], ['targetLogLoss', 'target', 'logLoss'], ['overallLogLoss', 'overall', 'logLoss']]) {
    const diff = d[group]['r3-read2'][metric].mean;
    if (Math.abs(diff) > 1e-8) assert.equal(g[key], diff <= 0, key);
  }
  assert.equal(g.ece, CENTER.holdout.ece.r3 - CENTER.holdout.ece.read2 <= 0.001 + 1e-9);
  const rows = gateRows(); assert.equal(rows.length, Object.keys(g).length);
  for (const r of rows) assert.equal(r.pass, g[r.key], r.key);
});

test('R3 規則：只有恰 3 組且打過 13 張以上取 read2 與舊版各半，其他與 read2 相同；沒係數回傳 null', () => {
  const base = { recentMiddle: 1, outerShare: 0.4, justCalled: false, available: 30, kong: false };
  for (const [melds, discards, target] of [[3, 13, true], [3, 20, true], [3, 12, false], [2, 15, false], [4, 15, false], [5, 15, false]]) {
    assert.equal(isR3Target(melds, discards), target, `${melds} 組 ${discards} 張`);
    const x = { ...base, melds, discards }, r2 = estimateTenpai(x, 0.4), r3 = estimateTenpaiR3(x, 0.4);
    if (target) assert.ok(Math.abs(r3 - (r2 + 0.4) / 2) < 1e-12); else assert.equal(r3, r2);
  }
  assert.equal(estimateTenpaiR3({ ...base, melds: 3, discards: 14 }, 0.4, null), null);
  assert.equal(estimateTenpaiR3({ ...base, melds: 3, discards: 14 }, 0.2, Array(TENPAI_READ_WIDTH).fill(0)), 0.35);
  assert.ok(TENPAI_READ !== null);
});

test('版本卡：四個版本、狀態分開，每張都寫來源、條件、樣本、不確定性與限制', () => {
  const list = versions();
  assert.deepEqual(list.map(v => [v.key, v.status]), [['balance3', 'published'], ['read1', 'rejected'], ['read2', 'pending'], ['r3', 'candidate']]);
  for (const v of list) for (const k of ['source', 'conditions', 'sample', 'uncertainty', 'limits']) assert.ok(v[k].length > 4, `${v.key} ${k}`);
  assert.match(list[1].source, /沒有 read1 的獨立報告檔/);
  assert.match(list[3].summary, CENTER.adopted ? /通過/ : /維持 read2/);
});

test('比較圖不混樣本：每批樣本只放自己的版本；舊報告沒有的組合回傳空', () => {
  for (const g of ['overall', 'target', 'other']) for (const m of ['brier', 'logLoss', 'bias']) assert.deepEqual(bars('holdout', g, m).map(b => b.label), [STRATEGY_VERSION, TENPAI_READ_VERSION, R3_VERSION]);
  assert.equal(bars('holdout', 'target', 'ece').length, 0);
  assert.deepEqual(bars('report', 'overall', 'brier').map(b => b.value), [TENPAI_REPORT.test.metrics.old.brier, TENPAI_REPORT.test.metrics.raw.brier, TENPAI_REPORT.test.metrics.mixed.brier]);
  for (const [g, m] of [['target', 'brier'], ['overall', 'bias']]) assert.equal(bars('report', g, m).length, 0);
  const t = CENTER.holdout.metrics.target; assert.equal(bars('holdout', 'target', 'bias')[2].value, t.r3.mean - t.actual);
  assert.equal(paired('holdout', 'target', 'brier')[0].hi, CENTER.holdout.diffs.target['r3-read2'].brier.hi);
  assert.equal(paired('report', 'overall', 'logLoss').length, 0); assert.equal(paired('holdout', 'overall', 'ece').length, 0);
  assert.deepEqual(barScale([{ value: 0.2 }, { value: 0.1 }]), { min: 0, max: 0.2 }); assert.deepEqual(barScale([{ value: -1 }, { value: 2 }]), { min: -1, max: 2 });
});

test('預測誤差：目標格與低樣本標記；重點偏差只列樣本夠又超出區間的', () => {
  for (const v of ['balance3', 'read2', 'r3']) {
    const rows = cellRows(v); assert.equal(rows.reduce((n, r) => n + r.n, 0), CENTER.holdout.samples);
    assert.equal(rows.filter(r => r.target).length, 1); assert.equal(rows.find(r => r.target).key, '2|3');
    for (const r of rows) assert.equal(r.low, r.n < LOW_BELOW);
    const key = keyBiases(v); assert.ok(key.every(r => !r.low && Math.abs(r.bias) > r.margin));
    for (let i = 1; i < key.length; i++) assert.ok(Math.abs(key[i - 1].bias) >= Math.abs(key[i].bias));
  }
  // R3 只改目標格：其他格平均估計與 read2 相同。
  const a = cellRows('read2'), b = cellRows('r3'); a.forEach((r, i) => { if (!r.target) assert.equal(b[i].bias, r.bias, r.key); });
});

test('A/B：零差異不當成等效；區間跨過 0 是看不出差別', () => {
  assert.equal(verdict({ mean: 0, lo: 0, hi: 0 }), 'zero'); assert.equal(verdict({ mean: 1, lo: -1, hi: 3 }), 'unclear');
  assert.equal(verdict({ mean: 2, lo: 1, hi: 3 }), 'better'); assert.equal(verdict({ mean: -2, lo: -3, hi: -1 }), 'worse');
  const ab = CENTER.ab; assert.equal(ab.arms.base.changed, 0);
  for (const k of ['read2-base', 'r3-base', 'r3-read2']) assert.ok(ab.diffs[k].differentHands >= 0 && ab.diffs[k].differentHands <= ab.hands);
  if (ab.diffs['r3-read2'].differentHands === 0) assert.deepEqual([ab.diffs['r3-read2'].score.lo, ab.diffs['r3-read2'].score.hi], [0, 0]);
});
