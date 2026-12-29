import test from 'node:test';
import assert from 'node:assert/strict';
import { getObservation } from '../dist/engine.js';
import { breakEvenDealIn, evaluateStrategy } from '../dist/strategy.js';
import { estimateTenpai, rawTenpai, readInput, tenpaiReadFeatures, usesNew, NEW_CELLS, TENPAI_READ_WIDTH } from '../dist/tenpai-read.js';
import { TENPAI_READ } from '../dist/tenpai-read-weights.js';
import { TENPAI_REPORT } from '../dist/tenpai-read-report.js';
import { EXPERT } from '../dist/expert-data.js';
import {
  READ_ACTIVE, MAX_DISCARDS, MELD_BANDS, RIVER_BANDS, bandAverage, breakEven, brier, curve, defaultClues, drawChance, inputOf, isExtrapolated, isNewCell,
  legacyTenpai, measured, meldBandOf, observed, roughly, singleDealIn, spreadLabels, stakeOf, tableDealIn, tenpaiNow, tenpaiOf,
} from '../dist/analytics.js';
import { fixture, W02 } from './fixtures.mjs';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≠ ${b}`);
/** 下家亮兩組、上家打過很多張：三家的組數與張數都不同。 */
const table = () => getObservation(fixture({ hands: { 0: [...W02, '7z'] }, melds: { 1: [{ tiles: '999m' }, { tiles: '111p' }], 2: [{ tiles: '999s' }] }, available: 40 }), 0);

test('新版已生效：係數與驗證報告一起產生、驗收通過，回退格就是開發集定下的固定規則', () => {
  assert.equal(READ_ACTIVE, true);
  assert.ok(TENPAI_READ !== null && TENPAI_REPORT !== null, '係數與驗證報告必須一起由 analytics.mjs --write 產生');
  assert.equal(TENPAI_READ.length, TENPAI_READ_WIDTH);
  const r = TENPAI_REPORT;
  assert.deepEqual(r.gates, { brier: true, logLoss: true });
  assert.ok(r.test.diff.mixed.mean + r.test.diff.mixed.margin < 0, '混合模型配對 Brier 差的 95% 上界小於 0');
  assert.ok(r.test.metrics.mixed.logLoss <= r.test.metrics.old.logLoss, 'log loss 不劣於舊版');
  assert.deepEqual(r.seeds, { train: 200_000_000, dev: 300_000_000, test: 380_000_000 });
  assert.deepEqual(r.newCells, [...NEW_CELLS]);
  // 指定退回的四格：0～1 組 5～8 張、2 組 1～4 張、2 組 9～12 張、3 組 9～12 張；加上開發集樣本不足的格子。
  const fallback = ['0|1', '1|0', '1|2', '2|2'];
  assert.deepEqual([...r.dev.worse].sort(), fallback);
  for (const k of [...fallback, ...r.dev.thin]) assert.ok(!NEW_CELLS.includes(k), k);
  for (const [m, d] of [[0, 6], [1, 8], [2, 1], [2, 4], [3, 9], [3, 12], [3, 3], [4, 20]]) assert.equal(usesNew(m, d), false, `${m} 組 ${d} 張`);
  for (const [m, d] of [[0, 0], [1, 3], [0, 10], [2, 6], [2, 13], [3, 6], [4, 10]]) assert.equal(usesNew(m, d), true, `${m} 組 ${d} 張`);
  for (const g of r.test.groups) assert.equal(g.usesNew, NEW_CELLS.includes(`${g.melds}|${g.river}`));
});

test('共用模型：教練／推敲顯示的 read 就是頁面試算的混合估計；攻守用的 tenpai 仍是舊版', () => {
  const o = table(), r = evaluateStrategy(o);
  assert.ok(r.opponents.some(p => p.discards > 10) && r.opponents.some(p => p.melds === 2));
  for (const p of r.opponents) {
    near(legacyTenpai(p.melds, p.discards), p.tenpai);
    const x = readInput(o, p.seat);
    near(p.read, tenpaiOf(x));
    if (usesNew(p.melds, p.discards)) near(p.read, rawTenpai(x, TENPAI_READ)); else assert.equal(p.read, p.tenpai, '回退格沿用舊版');
  }
});

test('新版只改顯示：選項、建議與放槍率和沒有新版時完全相同（題庫、案例與實測都以舊版為準）', () => {
  const o = table(), a = evaluateStrategy(o, undefined, null), b = evaluateStrategy(o);
  assert.ok(a.opponents.every(p => !('read' in p)));
  assert.deepEqual(b.options, a.options);
  assert.deepEqual(b.opponents.map(({ read, ...rest }) => rest), a.opponents);
  for (const p of b.opponents) assert.ok(p.read > 0 && p.read <= 1);
});

test('新版讀牌只讀公開資訊：讀到他家暗手就丟錯', () => {
  const o = table(), allowed = new Set(['discardHistory', 'melds']);
  const guard = (value, path) => new Proxy(value, { get(target, key) {
    if (path === 'players' && /^\d$/.test(String(key))) return guard(target[key], 'player');
    if (path === 'player' && typeof key === 'string' && !allowed.has(key)) throw new Error(`讀到 ${key}`);
    return target[key];
  } });
  const watched = new Proxy(o, { get(target, key) {
    if (key === 'players') return guard(target.players, 'players');
    if (key !== 'available') throw new Error(`讀到 ${String(key)}`);
    return target[key];
  } });
  for (const seat of [1, 2, 3]) assert.deepEqual(readInput(watched, seat), readInput(o, seat));
});

test('新版估計：形狀不對丟 TENPAI_READ_SHAPE；五組全公開必聽給 1；回退格回傳舊版；沒係數回傳 null', () => {
  const zero = Array(TENPAI_READ_WIDTH).fill(0);
  const x = { melds: 2, discards: 6, recentMiddle: 2, outerShare: 0.4, justCalled: false, available: 40, kong: false };
  assert.equal(tenpaiReadFeatures(x).length, TENPAI_READ_WIDTH);
  assert.throws(() => estimateTenpai(x, 0.3, [0, 1]), /TENPAI_READ_SHAPE/);
  assert.equal(estimateTenpai(x, 0.3, null), null); assert.equal(estimateTenpai({ ...x, melds: 5 }, 1, null), null);
  assert.equal(estimateTenpai({ ...x, melds: 5 }, 0.3, zero), 1);
  assert.equal(estimateTenpai(x, 0.3, zero), 0.5, '2 組 5～8 張用新版');
  assert.equal(estimateTenpai({ ...x, discards: 10 }, 0.3, zero), 0.3, '2 組 9～12 張回退舊版');
  for (const v of tenpaiReadFeatures(x)) assert.ok(Number.isFinite(v));
});

test('試算線索和張數一致：手動設定會被夾回可能的範圍；預設線索就是實測平均', () => {
  const clues = { recentMiddle: 3, outerShare: 0.8, justCalled: true, kong: false };
  assert.equal(inputOf(2, 1, clues).recentMiddle, 1); assert.equal(inputOf(2, 2, clues).recentMiddle, 2); assert.equal(inputOf(2, 9, clues).recentMiddle, 3);
  assert.equal(inputOf(0, 0, clues).outerShare, 0); assert.equal(inputOf(0, 0, clues).recentMiddle, 0);
  for (let m = 0; m <= 4; m++) for (let d = 0; d <= MAX_DISCARDS; d++) {
    const x = inputOf(m, d), s = measured(m, d);
    assert.ok(x.recentMiddle <= Math.min(3, d) && x.outerShare >= 0 && x.outerShare <= 1, `${m} 組 ${d} 張`);
    assert.equal(x.available, s.available);
    near(tenpaiNow(m, d), tenpaiOf(inputOf(m, d, defaultClues(m, d))));
  }
  // 回退格不看線索；新版格線索會改變結果。
  assert.equal(tenpaiNow(0, 6, clues), legacyTenpai(0, 6)); assert.equal(tenpaiNow(0, 6), legacyTenpai(0, 6));
  assert.notEqual(tenpaiNow(0, 10, { ...clues, recentMiddle: 0 }), tenpaiNow(0, 10, clues));
  assert.equal(isNewCell(0, 6), false); assert.equal(isNewCell(0, 10), true);
  assert.equal(isExtrapolated(0, 5), false); assert.equal(isExtrapolated(0, 20), true); assert.equal(isExtrapolated(5, 20), false);
});

test('曲線右端標籤不重疊：彼此至少隔 gap，且都在上下緣之內', () => {
  for (const ys of [[100, 101, 102, 103, 104], [10, 10, 10, 200, 200], [290, 291, 292, 293, 294], [50, 120, 30, 30, 260]]) {
    const out = spreadLabels(ys, 14, 20, 296), sorted = [...out].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i] - sorted[i - 1] >= 14 - 1e-9, `${ys} → ${out}`);
    assert.ok(out.every(y => y >= 20 && y <= 296), `${ys} → ${out}`);
  }
});

test('試算曲線：機率在 0～1、五組必聽、打越多張越可能聽牌；分組對得上老手數據的鍵', () => {
  for (let m = 0; m <= 4; m++) { const c = curve(m); assert.equal(c.length, MAX_DISCARDS + 1); assert.ok(c.every(p => p > 0 && p < 1)); assert.ok(c.at(-1) > c[0], `${m} 組`); }
  assert.equal(tenpaiNow(5, 3), 1);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(meldBandOf), [0, 0, 1, 2, 3, -1]);
  for (let m = 0; m < MELD_BANDS.length; m++) {
    for (const o of observed(EXPERT, m)) { const c = EXPERT.cells[`tenpai|${m}|${o.river}`]; assert.deepEqual([o.count, o.value, o.margin], [c[0], c[1], c[2]]); assert.ok(o.count >= 200); }
    for (let r = 0; r < RIVER_BANDS.length; r++) { const v = bandAverage(m, r); assert.ok(v > 0 && v <= 1); }
  }
  assert.ok(observed(EXPERT, 0).length === 4, '亮 0～1 組四段張數都有足夠樣本');
});

test('有效進牌率：和逐張相乘的超幾何機率一致，邊界正確', () => {
  near(drawChance(4, 10, 1), 0.4); near(drawChance(4, 10, 2), 1 - 6 / 10 * 5 / 9);
  assert.equal(drawChance(0, 80, 5), 0); assert.equal(drawChance(5, 80, 0), 0); assert.equal(drawChance(8, 10, 3), 1);
  for (let t = 1; t < 10; t++) assert.ok(drawChance(12, 80, t + 1) > drawChance(12, 80, t));
});

test('放槍率：單家＝聽牌×聽口；全桌＝至少一家要，比三家相加小', () => {
  const list = [{ tenpai: 0.5, wait: 0.1 }, { tenpai: 0.2, wait: 0.5 }, { tenpai: 0, wait: 1 }];
  near(singleDealIn(list[0]), 0.05); near(tableDealIn(list), 1 - 0.95 * 0.9);
  assert.ok(tableDealIn(list) < list.reduce((n, r) => n + singleDealIn(r), 0));
  assert.equal(tableDealIn([]), 0);
});

test('攻守期望：和 strategy.ts 同一條算式，門檻和 breakEvenDealIn 相同，剛好在門檻時兩邊一樣好', () => {
  const s = { win: 0.3, points: 80, dealIn: 0.08, loss: 50, laterRisk: 0.2, laterLoss: 40 }, r = stakeOf(s);
  near(r.attack, 0.92 * 0.3 * 80); near(r.defense, 0.08 * 50 + 0.92 * 0.2 * 40); near(r.net, r.attack - r.defense);
  const option = { id: 'a', dealIn: s.dealIn, winRate: s.win, winPoints: s.points, laterDealIn: s.laterRisk, laterLoss: s.laterLoss, oppSelfDraw: 0, oppSelfDrawLoss: 0, dealInLoss: s.loss };
  for (const safe of [-10, -2, 0, 5]) {
    const gate = breakEven(s, safe); near(gate, breakEvenDealIn(option, { id: 'b', net: safe }));
    if (gate > 0 && gate < 1) near(stakeOf({ ...s, dealIn: gate }).net, safe, 1e-9);
  }
});

test('白話機率不假裝精確；Brier 分數', () => {
  assert.equal(roughly(0.374), '約 37%，大約 3 家裡有 1 家'); assert.equal(roughly(0.68), '約 68%，十家裡約 7 家');
  assert.equal(roughly(0.001), '幾乎不會'); assert.equal(roughly(0.999), '幾乎一定');
  near(brier(0.3, 1), 0.49); near(brier(0.3, 0), 0.09); near(brier(0.5, 1), 0.25);
});
