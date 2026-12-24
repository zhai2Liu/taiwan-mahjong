import test from 'node:test';
import assert from 'node:assert/strict';
import { beginnerSections } from '../dist/beginner-content.js';
import { middleLessons } from '../dist/middle-content.js';
import { tilesOf } from '../dist/lesson-sections.js';
import { lessons } from '../dist/learning-model.js';
import { createAnalyzer, bestDiscards } from '../dist/analysis.js';
import { winningTiles } from '../dist/hand.js';
import { evaluateHand } from '../dist/scoring.js';
import { discardBan } from '../dist/engine.js';
import { KINDS } from '../dist/tiles.js';

const sorted = kinds => [...new Set(kinds)].sort();
const poolOf = tiles => ({ source: 'public', counts: KINDS.map(k => 4 - tiles.filter(t => t === k).length) });
const meldOf = (tiles, i = 0) => ({ meldId: `m${i}`, kind: tiles[0] === tiles[1] ? 'pon' : 'chi', tiles, fromSeat: 3, sourceEvent: i + 1 });
const legalCount = tiles => { for (const k of new Set(tiles)) assert.ok(tiles.filter(t => t === k).length <= (k[0] === 'f' ? 1 : 4), k); };

test('教材結構：八課圖解對應八課任務，中手十課都有教學與兩輪練習；牌例張數合法', () => {
  assert.equal(beginnerSections.length, lessons.length); assert.equal(middleLessons.length, 10);
  for (const sections of [...beginnerSections, ...middleLessons.map(l => l.sections)]) {
    assert.ok(sections.length >= 5);
    for (const s of sections) { assert.ok(s.title && s.text.length); for (const [label, tiles] of s.tiles ?? []) { assert.ok(label && tilesOf(tiles).length); legalCount(tilesOf(tiles)); } }
  }
});
test('新手圖解裡的聽口與完成牌型，和正式牌型程式一致', () => {
  const at = (lesson, section) => tilesOf(beginnerSections[lesson][section].tiles.map(t => t[1]).join(' '));
  assert.ok(winningTiles(at(2, 0).slice(0, -1)).includes('2s'));
  const waiting = beginnerSections[4][0].tiles;
  assert.deepEqual(winningTiles(tilesOf(waiting.slice(0, 3).map(t => t[1]).join(' '))), tilesOf(waiting[3][1]));
});
for (const [i, lesson] of middleLessons.entries()) test(`第${i + 9}課：每題都有唯一作答方式與說明，可計算的答案由正式引擎核對`, () => {
  assert.equal(lesson.demo.length, 3); assert.equal(lesson.again.length, 3);
  for (const q of [...lesson.demo, ...lesson.again]) {
    const name = q.prompt, hand = tilesOf(q.hand ?? ''), seen = tilesOf(q.seen ?? ''), shown = tilesOf(q.melds ?? ''), offer = tilesOf(q.offer ?? '');
    assert.equal([q.choices, q.pick, q.discard].filter(Boolean).length, 1, name); assert.ok(q.why, name);
    if (q.choices) assert.ok(q.answer >= 0 && q.answer < q.choices.length, name);
    if (q.pick) assert.ok(tilesOf(q.picks).length && tilesOf(q.picks).every(k => tilesOf(q.pick).includes(k)), name);
    if (q.discard) { assert.equal(hand.length, 17, name); assert.equal(q.check?.kind, 'best', name); }
    if (q.hand) assert.ok(q.check, `${name} 需要核對`);
    legalCount([...hand, ...shown, ...seen, ...offer]);
    const c = q.check; if (!c) continue;
    const analyzer = createAnalyzer(poolOf([...hand, ...seen]));
    if (c.kind === 'distance') { assert.equal(analyzer.analyze(hand).shanten, c.value, name); assert.equal(q.answer, c.value, name); }
    if (c.kind === 'draws') assert.deepEqual(sorted(analyzer.analyze(hand).effectiveTiles.map(t => t.kind)), sorted(tilesOf(q.picks)), name);
    if (c.kind === 'best') assert.deepEqual(sorted(bestDiscards(analyzer.discards(hand, [], hand)).map(d => d.kind)), sorted(tilesOf(q.discard ?? q.picks)), name);
    if (c.kind === 'break') { const all = analyzer.discards(hand, [], hand); assert.ok(all.find(d => d.kind === c.tile).analysis.shanten > bestDiscards(all)[0].analysis.shanten, name); }
    if (c.kind === 'waits') assert.deepEqual(sorted(winningTiles(hand)), sorted(tilesOf(q.picks)), name);
    if (c.kind === 'claim') {
      const own = tilesOf(c.own), rest = [...hand]; own.forEach(k => rest.splice(rest.indexOf(k), 1));
      const meld = meldOf([...own, ...offer].sort()), ban = meld.kind === 'chi' ? discardBan(own, offer[0]) : offer;
      const after = createAnalyzer(poolOf([...hand, ...offer])), best = bestDiscards(after.discards(rest, [meld], rest.filter(k => !ban.includes(k))))[0].analysis;
      assert.equal(best.shanten < analyzer.analyze(hand).shanten, c.closer, name); assert.equal(q.answer === 0, c.closer, name);
    }
    if (c.kind === 'tai') {
      const melds = shown.reduce((all, k, n) => (n % 3 ? all.at(-1).push(k) : all.push([k]), all), []).map(meldOf);
      const score = evaluateHand({ concealed: [...hand, c.win], melds, winningTile: c.win, source: c.source, seatWind: '2z', roundWind: '1z', flowers: [] });
      assert.equal(score?.tai, c.value, name); assert.equal(q.choices[q.answer], `${c.value} 台`, name);
    }
    if (c.kind === 'pay') { assert.equal(30 + 10 * (c.tai + (c.dealer ? 1 + 2 * c.streak : 0)), c.value, name); assert.equal(q.choices[q.answer], `${c.value} 分`, name); }
  }
});
test('第14課的胡牌例子都是完整 17 張，正式規則也判定能胡', () => {
  const shown = middleLessons[5].sections.filter(s => /^(平胡|碰碰胡|混一色)/.test(s.title)); assert.equal(shown.length, 3);
  for (const s of shown) { const tiles = tilesOf(s.tiles.map(t => t[1]).join(' ')); assert.equal(tiles.length, 17, s.title); const name = s.title.slice(0, 3), score = evaluateHand({ concealed: tiles, melds: [], winningTile: tiles.at(-1), source: 'ron', seatWind: '2z', roundWind: '1z', flowers: [] }); assert.ok(score, s.title); assert.ok(score.tai >= { 平胡: 2, 碰碰胡: 4, 混一色: 4 }[name.replace('：', '')], s.title); }
});
