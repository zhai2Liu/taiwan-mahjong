import assert from 'node:assert/strict';
import test from 'node:test';
import { EXPERT } from '../dist/expert-data.js';
import { RIVALS, SECTIONS, acrossOf, cellOf, span, verdict } from '../dist/expert.js';
import { QUIZ, drawQuiz, leaning } from '../dist/expert-quiz.js';
import { CLAIM } from '../dist/strategy-claim.js';
import { PUSH } from '../dist/strategy-push.js';

const at = key => { const c = cellOf(key); assert.ok(c, `${key} 樣本不足`); return c; };
/** 兩個獨立估計相差超過合併誤差，才算有差。 */
const apart = (a, b) => Math.abs(a.value - b.value) > Math.hypot(a.margin, b.margin), above = (a, b) => a.value > b.value && apart(a, b);

test('老手數據：每個主題有結論；每張圖有資料、樣本數夠、數字都是有限數', () => {
  assert.equal(new Set(SECTIONS.map(s => s.id)).size, SECTIONS.length); assert.ok(EXPERT.hands >= 60_000);
  for (const s of SECTIONS) {
    assert.ok(s.lesson.length > 8 && !/TODO|NaN|undefined|Infinity/.test(s.lesson + s.notes.join())); assert.ok(s.charts.length);
    if (s.across) assert.ok(s.across.note.length > 8 && !/TODO|NaN|undefined/.test(s.across.note)); // 三種對手都要有資料，才談得上「換個對手」。
    if (s.across) for (const g of s.across.chart.groups) assert.deepEqual(g.rows.map(r => r.label), RIVALS.map(r => r[0]), `${s.id}：${g.name}`);
    for (const c of [...s.charts, ...s.across ? [s.across.chart] : []]) {
      const rows = 'columns' in c ? c.rows.flatMap(r => r.cells).filter(Boolean) : c.groups.flatMap(g => g.rows);
      assert.ok(rows.length > 1, `${s.id}：${c.caption}`); for (const r of rows) assert.ok([r.value, r.margin, r.count].every(Number.isFinite)); if ('unit' in c ? c.unit === 'percent' : !('sides' in c)) for (const r of rows) assert.ok(r.value >= 0 && r.value <= 1, `${s.id}：${c.caption} 的比例超出 0～100%`);
      if (!('columns' in c)) { const [lo, hi] = span(rows); assert.ok(lo <= 0 && hi >= 0 && hi > lo); assert.ok(c.groups.every(g => g.rows.length)); }
    }
  }
  assert.deepEqual([[3, 1], [-3, 1], [1, 1], [-0.5, 1]].map(([value, margin]) => verdict({ value, margin })), ['is-better', 'is-worse', 'is-even', 'is-even']);
});

test('老手數據：聽口、聽牌時間的結論由數字撐得住', () => {
  for (const i of [1, 2, 3, 4]) assert.ok(above(at(`live|${i}`), at(`live|${i - 1}`))); // 剩越多張胡越多。
  for (const [a, b] of [['1|1', '2|1'], ['2|2', '3|2'], ['2|3', '3|3']]) assert.ok(!apart(at(`kinds|${a}`), at(`kinds|${b}`))); // 張數一樣，多聽一種分不出。
  for (const k of [1, 2]) assert.ok(above(at(`single|${k}|3`), at('single|3|3')));
  for (const k of ['win', 'score']) for (const i of [1, 2, 3, 4, 5]) assert.ok(above(at(`ready|${i - 1}|${k}`), at(`ready|${i}|${k}`)));
  assert.ok(at('ready|5|score').value > 0 && at('ready|5|score').value < 5); // 「平均只多賺幾分」。
  assert.ok(at('never').value < -20);
});

test('老手數據：對手聽牌、危險牌、吃碰的結論由數字撐得住', () => {
  for (const r of [1, 2, 3]) { for (const m of [1, 3]) assert.ok(above(at(`tenpai|${m}|${r}`), at(`tenpai|${m - 1}|${r}`))); assert.ok(!above(at(`tenpai|1|${r}`), at(`tenpai|2|${r}`))); } // 亮三組不比兩組低。
  assert.ok(at('tenpai|0|3').value < 0.5 && at('tenpai|3|1').value > 0.8);
  const [low, mid, high, top] = PUSH.cells[2]; // 差兩張以上：5% 以下小賺、5～10% 分不出、10% 以上虧。
  assert.ok(low.gain - low.margin > 0 && low.gain < 1.5); assert.ok(Math.abs(mid.gain) < mid.margin); for (const c of [high, top]) assert.ok(c.gain + c.margin < 0);
  const { middle, plain, suji, sameSuit, ownDiscard, fewLeft } = PUSH.danger;
  for (const m of [0, 1, 2, 3]) { assert.ok(suji[m].rate < plain[m].rate && plain[m].rate < middle[m].rate); assert.ok(ownDiscard[m].rate < 0.005 && (fewLeft[m].rate ?? 0) < 0.005); if (m) assert.ok(sameSuit[m].rate < plain[m].rate); }
  assert.ok(ownDiscard.some(x => x.rate > 0)); assert.ok(CLAIM.cells.every(([, same]) => same.gain + same.margin < 0));
  for (const t of [0, 1, 2]) { const closed = at(`claim|0|${t}`), open = at(`claim|1|${t}`); assert.equal(verdict(closed), 'is-better'); assert.ok(above(open, closed)); assert.ok(open.value - closed.value > 2.5 && open.value - closed.value < 7.5); }
});

test('老手數據：牌桌速查與剩餘巡數的結論由數字撐得住', () => {
  const sign = SECTIONS.find(s => s.id === 'table').charts.map(g => g.rows.map(r => r.cells.map(c => c && verdict(c)))), column = (a, m) => sign[a].map(r => r[m]).filter(Boolean);
  for (const m of [0, 1, 2]) assert.ok(column(0, m).length && column(0, m).every(v => v === 'is-better')); // 打完就聽牌，一律衝。
  for (const m of [0, 1]) assert.ok(column(1, m).every(v => v === 'is-better')); assert.ok(column(1, 2).includes('is-even')); // 差一張：沒有人亮三組就衝，有人亮三組就不一定。
  assert.ok([0, 1].every(m => column(2, m).includes('is-better') && !column(2, m).includes('is-worse')) && column(2, 2).length && column(2, 2).every(v => v === 'is-even')); // 差兩張以上：亮三組就沒有好處。
  for (const row of SECTIONS.find(s => s.id === 'table').charts[2].rows) for (const c of row.cells) if (c) assert.ok(c.value < 7);
  for (const i of [2, 3]) assert.ok(at(`time|1|${i}|0`).value > at(`time|1|${i - 1}|0`).value); assert.ok(above(at('time|1|3|0'), at('time|1|1|0'))); assert.equal(verdict(at('time|1|1|0')), 'is-better');
});

test('老手數據：「換個對手」的說明由三種對手的數字撐得住', () => {
  const signs = key => acrossOf(key).map(verdict), all = (key, v) => assert.deepEqual(signs(key), [v, v, v], key);
  const [few, many] = ['live|1', 'live|3'].map(acrossOf); many.forEach((r, i) => assert.ok(above(r, few[i])));
  for (const list of [few, many]) for (const r of list.slice(1)) { const drop = Math.round((list[0].value - r.value) * 100); assert.ok(drop >= 2 && drop <= 8, String(drop)); }
  for (const key of ['risk|0|2', 'risk|1|1', 'risk|2|0', 'take|1|1', 'take|2|1']) all(key, 'is-better'); all('risk|1|2', 'is-even'); all('take|2|0', 'is-worse'); all('big|3', 'is-worse');
  for (const r of acrossOf('risk|2|0')) assert.ok(r.value > 1.5 && r.value <= 2.5);
  for (const r of acrossOf('tenpai|2|2')) assert.ok(Math.abs(r.value - 0.7) < 0.03);
  const [room, ...others] = acrossOf('tenpai|1|2'); assert.ok(Math.abs(room.value - 2 / 3) < 0.03); for (const r of others) assert.ok(Math.abs(r.value - 0.5) < 0.03);
  assert.deepEqual(signs('big|2'), ['is-worse', 'is-even', 'is-worse']); assert.deepEqual(signs('big|0'), ['is-even', 'is-even', 'is-better']);
});

test('老手數據：大牌、莊家與台數的結論由數字撐得住', () => {
  assert.ok(above(at('role|1|score'), at('role|0|score')) && above(at('role|1|win'), at('role|0|win'))); assert.ok(!apart(at('role|1|dealIn'), at('role|0|dealIn')));
  assert.deepEqual([0, 1, 2, 3].map(i => verdict(at(`big|${i}`))), ['is-even', 'is-even', 'is-worse', 'is-worse']);
  for (const i of [1, 2, 3]) { assert.equal(verdict(at(`streakGain|${i}`)), 'is-better'); if (i > 1) assert.ok(above(at(`streakGain|${i}`), at(`streakGain|${i - 1}`))); }
  const wins = Object.entries(EXPERT.cells).filter(([k]) => k.startsWith('tai|')).reduce((a, [, c]) => a + c[0], 0); assert.equal(wins, EXPERT.cells.selfDraw[0]);
});

test('先猜再看：答案只由統計決定，三個主題都有題目，一輪不會只有同一種答案', () => {
  assert.equal(new Set(QUIZ.map(q => q.key)).size, QUIZ.length); assert.equal(new Set(QUIZ.map(q => q.prompt)).size, QUIZ.length);
  for (const q of QUIZ) { const c = at(q.key); assert.equal(q.answer, verdict(c)); assert.deepEqual([q.value, q.margin, q.count], [c.value, c.margin, c.count]); assert.deepEqual(q.choices.map(x => x[0]).sort(), ['is-better', 'is-even', 'is-worse']); assert.doesNotMatch(q.prompt, /undefined|NaN/); }
  let x = 7; const random = () => { x = Math.imul(x, 48271) % 2147483647; return Math.abs(x) / 2147483647; };
  for (let i = 0; i < 50; i++) {
    const round = drawQuiz(10, random), times = key => Object.values(Object.groupBy(round, q => q[key])).map(a => a.length);
    assert.equal(new Set(round.map(q => q.key)).size, 10); assert.equal(times('topic').length, 3); assert.equal(times('answer').length, 3); assert.ok(Math.max(...times('answer')) <= 5, times('answer').join());
  }
  assert.equal(drawQuiz(QUIZ.length + 5, random).length, QUIZ.length);
});

test('先猜再看：分得出太衝和太保守', () => {
  const [good, bad, even] = ['is-better', 'is-worse', 'is-even'].map(a => QUIZ.find(q => q.answer === a)), pick = (quiz, chosen) => ({ quiz, chosen });
  assert.deepEqual(leaning([pick(good, 'is-better'), pick(bad, 'is-better'), pick(bad, 'is-even'), pick(good, 'is-worse'), pick(even, 'is-even')]), { right: 2, bold: 2, timid: 1 });
});
