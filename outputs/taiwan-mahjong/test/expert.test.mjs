import assert from 'node:assert/strict';
import test from 'node:test';
import { EXPERT } from '../dist/expert-data.js';
import { SECTIONS, cellOf, span, verdict } from '../dist/expert.js';
import { CLAIM } from '../dist/strategy-claim.js';
import { PUSH } from '../dist/strategy-push.js';

const at = key => { const c = cellOf(key); assert.ok(c, `${key} 樣本不足`); return c; };
/** 兩個獨立估計相差超過合併誤差，才算有差。 */
const apart = (a, b) => Math.abs(a.value - b.value) > Math.hypot(a.margin, b.margin), above = (a, b) => a.value > b.value && apart(a, b);

test('老手數據：每個主題有結論；每張圖有資料、樣本數夠、數字都是有限數', () => {
  assert.equal(new Set(SECTIONS.map(s => s.id)).size, SECTIONS.length); assert.ok(EXPERT.hands >= 60_000);
  for (const s of SECTIONS) {
    assert.ok(s.lesson.length > 8 && !/TODO|NaN|undefined|Infinity/.test(s.lesson + s.notes.join())); assert.ok(s.charts.length);
    for (const c of s.charts) {
      const rows = 'columns' in c ? c.rows.flatMap(r => r.cells).filter(Boolean) : c.groups.flatMap(g => g.rows);
      assert.ok(rows.length > 1, `${s.id}：${c.caption}`); for (const r of rows) assert.ok([r.value, r.margin, r.count].every(Number.isFinite));
      if (!('columns' in c)) { const [lo, hi] = span(rows); assert.ok(lo <= 0 && hi >= 0 && hi > lo); assert.ok(c.groups.every(g => g.rows.length)); }
    }
  }
  assert.deepEqual([[3, 1], [-3, 1], [1, 1], [-0.5, 1]].map(([value, margin]) => verdict({ value, margin })), ['is-better', 'is-worse', 'is-even', 'is-even']);
});

test('老手數據：聽口、聽牌時間的結論由數字撐得住', () => {
  for (const i of [1, 2, 3, 4]) assert.ok(above(at(`live|${i}`), at(`live|${i - 1}`))); // 剩越多張胡越多。
  for (const [a, b] of [['1|1', '2|1'], ['2|2', '3|2'], ['2|3', '3|3']]) assert.ok(!apart(at(`kinds|${a}`), at(`kinds|${b}`))); // 張數一樣，多聽一種分不出。
  assert.ok(above(at('single|2|3'), at('single|3|3'))); assert.ok(!apart(at('single|2|2'), at('single|3|2')));
  for (const k of ['win', 'score']) for (const i of [1, 2, 3, 4, 5]) assert.ok(above(at(`ready|${i - 1}|${k}`), at(`ready|${i}|${k}`)));
  assert.equal(verdict(at('ready|5|score')), 'is-even'); assert.ok(at('never').value < -20);
});

test('老手數據：對手聽牌、危險牌、吃碰的結論由數字撐得住', () => {
  for (const r of [1, 2, 3]) for (const m of [1, 2, 3]) assert.ok(at(`tenpai|${m}|${r}`).value > at(`tenpai|${m - 1}|${r}`).value); assert.ok(at('tenpai|0|3').value < 0.5 && at('tenpai|3|1').value > 0.8);
  const [low, mid, high, top] = PUSH.cells[2]; // 差兩張以上：10% 以下小賺、10～20% 分不出、20% 以上虧。
  for (const c of [low, mid]) assert.ok(c.gain - c.margin > 0 && c.gain < 3); assert.ok(Math.abs(high.gain) < high.margin && top.gain + top.margin < 0);
  const { middle, plain, suji, sameSuit, ownDiscard, fewLeft } = PUSH.danger;
  for (const m of [0, 1, 2, 3]) { assert.ok(suji[m].rate < plain[m].rate && plain[m].rate < middle[m].rate); assert.ok(ownDiscard[m].rate < 0.005 && (fewLeft[m].rate ?? 0) < 0.005); if (m) assert.ok(sameSuit[m].rate < plain[m].rate); }
  assert.ok(ownDiscard.some(x => x.rate > 0)); assert.ok(CLAIM.cells.every(([, same]) => same.gain + same.margin < 0));
  for (const t of [0, 1, 2]) { const closed = at(`claim|0|${t}`), open = at(`claim|1|${t}`); assert.equal(verdict(closed), 'is-better'); assert.ok(above(open, closed)); assert.ok(open.value - closed.value > 2.5 && open.value - closed.value < 4.5); }
});

test('老手數據：大牌、莊家與台數的結論由數字撐得住', () => {
  assert.ok(above(at('role|1|score'), at('role|0|score')) && above(at('role|1|win'), at('role|0|win'))); assert.ok(!apart(at('role|1|dealIn'), at('role|0|dealIn')));
  assert.deepEqual([0, 1, 2, 3].map(i => verdict(at(`big|${i}`))), ['is-even', 'is-worse', 'is-worse', 'is-worse']); assert.ok(above(at('big|2'), at('big|3'))); // 放慢越多虧越多。
  for (const i of [1, 2, 3]) { assert.equal(verdict(at(`streakGain|${i}`)), 'is-better'); if (i > 1) assert.ok(above(at(`streakGain|${i}`), at(`streakGain|${i - 1}`))); }
  const wins = Object.entries(EXPERT.cells).filter(([k]) => k.startsWith('tai|')).reduce((a, [, c]) => a + c[0], 0); assert.equal(wins, EXPERT.cells.selfDraw[0]);
});
