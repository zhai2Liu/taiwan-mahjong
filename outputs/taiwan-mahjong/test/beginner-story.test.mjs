import test from 'node:test';
import assert from 'node:assert/strict';
import { storyLessons, REWARD_HAND } from '../dist/beginner-story.js';
import { middleStory, MIDDLE_REWARD } from '../dist/middle-story.js';
import { SEATS } from '../dist/story-page.js';
import { tilesOf } from '../dist/lesson-sections.js';
import { replayRound, roundCheckpoint } from '../dist/learning-round.js';
import { isWinningHand, winningTiles } from '../dist/hand.js';
import { evaluateHand } from '../dist/scoring.js';
import { discardBan } from '../dist/engine.js';
import { kindOf } from '../dist/tiles.js';

const same = (a, b, message) => assert.deepEqual([...a].sort(), [...b].sort(), message);
const beat = (lesson, step) => storyLessons[lesson - 1].beats[step - 1];
const without = (hand, used) => { const rest = [...hand]; for (const k of used) { const at = rest.indexOf(k); assert.ok(at >= 0, `少了 ${k}`); rest.splice(at, 1); } return rest; };
const sum = b => b.count.items.reduce((n, i) => n + i[1], b.count.base);
const score = (concealed, winningTile, source, flowers = []) => evaluateHand({ concealed, melds: [], winningTile, source, seatWind: '2z', roundWind: '1z', flowers });

for (const [first, lessons, total] of [[1, storyLessons, 8], [9, middleStory, 10]]) test(`第${first}課起都沒有題目：每步最多一種互動、要點的牌都在手上、有反應，同種牌不超過四張`, () => {
  assert.equal(lessons.length, total);
  for (const [i, lesson] of lessons.entries()) {
    assert.ok(lesson.hook && lesson.teaser && lesson.learned.length === 3 && lesson.beats.length >= 5);
    for (const [j, b] of lesson.beats.entries()) {
      const name = `第${i + first}課第${j + 1}步`, kinds = ['tap', 'flip', 'order', 'count', 'peek'].filter(k => b[k]);
      assert.ok(kinds.length <= 1, name); assert.ok(b.say.length && b.say.every(Boolean), name);
      if (kinds.length) assert.ok(b.cheer, name);
      if (b.peek) assert.ok(b.peek.length > 1 && b.peek.every(([label, text]) => label && text), name);
      if (b.meter) assert.equal(b.meter.length, 1 + (b.tap?.length ?? b.order?.length ?? tilesOf(b.flip).length), name);
      if (b.tap) { assert.ok(b.into?.length, name); without(tilesOf(b.hand), b.tap.flatMap(tilesOf)); }
      if (b.drops) { assert.equal(tilesOf(b.drops).length, b.order.length, name); assert.ok(b.order.every(s => SEATS.includes(s)), name); }
      // 攤在桌上的牌也算；`from` 是同一張牌的來源，不重複計入。
      const all = tilesOf([b.hand, b.flip].filter(Boolean).join(' '));
      for (const k of new Set(all)) assert.ok(all.filter(t => t === k).length <= (k[0] === 'f' ? 1 : 4), `${name} ${k}`);
    }
  }
});
for (const [lessons, hand, name] of [[storyLessons, REWARD_HAND, '大三元'], [middleStory, MIDDLE_REWARD, '大四喜']]) test(`送的牌剛好 17 張，正式規則判定是${name}`, () => {
  const tiles = lessons.flatMap(l => tilesOf(l.reward)); same(tiles, tilesOf(hand)); assert.equal(tiles.length, 17);
  assert.ok(score(tiles, tiles.at(-1), 'ron').items.some(i => i.reason.includes(name)));
});
test('第2課：16 摸 17 丟 16，補到五萬真的胡牌；第3課拆的是同一副', () => {
  const start = tilesOf(beat(2, 1).hand); assert.equal(start.length, 16);
  same([...start, ...tilesOf(beat(2, 1).flip)], tilesOf(beat(2, 2).hand));
  const after = without(tilesOf(beat(2, 2).hand), tilesOf(beat(2, 2).tap[0]));
  for (const step of [4, 5]) same(tilesOf(beat(2, step).hand), after);
  const won = [...after, ...tilesOf(beat(2, 5).flip)]; assert.ok(isWinningHand(won));
  same(beat(3, 1).show.flatMap(s => tilesOf(s[1])), won);
  const full = beat(3, 6); assert.equal(tilesOf(full.hand).length, 17); assert.ok(isWinningHand(tilesOf(full.hand))); same(full.tap.flatMap(tilesOf), tilesOf(full.hand));
});
test('第4課：吃上家成順子，吃完丟的牌不違反禁打', () => {
  const own = tilesOf(beat(4, 3).tap[0]); assert.equal(beat(4, 3).from[0], '上家'); same([...own, beat(4, 3).from[1]], tilesOf('234m')); same(tilesOf(beat(4, 4).show[0][1]), tilesOf('234m'));
  same(tilesOf(beat(4, 4).hand), without(tilesOf(beat(4, 3).hand), own)); assert.ok(!discardBan(own, '2m').includes(tilesOf(beat(4, 4).tap[0])[0]));
});
test('第5課：聽口、過水解除用的牌與正式牌型一致', () => {
  const hand = tilesOf(beat(5, 1).hand), waits = winningTiles(hand); assert.equal(hand.length, 16);
  same(waits, tilesOf(beat(5, 2).flip)); same(without(hand, beat(5, 1).tap.flatMap(tilesOf)), tilesOf(beat(5, 2).show[0][1]));
  assert.ok(waits.includes(beat(5, 3).from[1])); assert.ok(waits.includes(beat(5, 4).flip));
  assert.deepEqual(winningTiles(tilesOf('456p 234p 345s 789s 11z 24m')), tilesOf(beat(5, 5).flip));
  const cleared = tilesOf(beat(5, 7).tap[0]); same(without(tilesOf(beat(5, 7).hand), cleared), hand); assert.ok(!waits.includes(cleared[0]));
});
test('第6課：台數與三家付款', () => {
  const tiles = tilesOf(beat(6, 1).show[0][1]), result = score(tiles, '4m', 'selfDraw', tilesOf(beat(6, 1).show[1][1]));
  assert.equal(tiles.length, 17); assert.equal(sum(beat(6, 1)), 30 + 10 * result.tai); same(result.items.map(i => i.tai * 10), beat(6, 1).count.items.map(i => i[1]));
  assert.deepEqual(beat(6, 2).count.items.map(i => i[1]), [80, 80, 90]);
  const ron = score(tiles, '4m', 'ron', tilesOf(beat(6, 1).show[1][1])); assert.equal(sum(beat(6, 3)), 30 + 10 * ron.tai); same(ron.items.map(i => i.tai * 10), beat(6, 3).count.items.map(i => i[1]));
});
for (const lesson of [7, 8]) test(`第${lesson}課：整局的手牌、各家丟牌、胡牌與收付都和正式引擎重播相同`, () => {
  const l7 = lesson === 7, chi = l7 ? '34' : '13';
  const state = point => { const late = ['afterClaim', 'afterDiscard', 'win', 'result', 'nextHand'].includes(point), end = ['result', 'nextHand'].includes(point); return replayRound(roundCheckpoint({ lesson, point, chi: late ? chi : null, outcome: end ? 'selfDraw' : null, assisted: true })); };
  const hand = point => state(point).players[0].concealed.map(kindOf), beats = storyLessons[lesson - 1].beats;
  const steps = beats.filter(b => b.hand).map(b => tilesOf(b.hand));
  const points = l7 ? ['opening', 'opening', 'flower', 'discard', 'claim', 'afterClaim', 'afterDiscard'] : ['opening', 'claim', 'afterClaim', 'afterDiscard'];
  points.forEach((p, i) => same(steps[i], hand(p), p)); assert.equal(steps.length, points.length);
  // 丟牌順序：下家、對家、上家，每圈各一張。
  const seas = state('win').players.slice(1).map(p => p.discardHistory.map(d => kindOf(d.tileId))), rounds = beats.flatMap(b => b.drops ? [tilesOf(b.drops)] : (b.show ?? []).filter(([label]) => label === '這一圈三家丟的').map(([, tiles]) => tilesOf(tiles)));
  rounds.forEach((r, i) => assert.deepEqual(r, seas.map(s => s[i]))); assert.equal(rounds.length, seas[0].length);
  const mine = state('win').players[0].discardHistory.map(d => kindOf(d.tileId)); assert.deepEqual(beats.filter(b => b.into?.[0] === '丟出去').map(b => b.tap[0]), mine);
  same([...steps.at(-1), beats.findLast(b => b.flip).flip], hand('win'));
  const result = state('result'), delta = result.settlement.delta, pay = beats.filter(b => b.count).at(-1);
  assert.deepEqual(pay.count.items.map(i => -i[1]), delta.slice(1)); assert.equal(sum(pay), delta[0]);
  if (l7) assert.equal(sum(beats.find(b => b.count)), 30 + 10 * result.settlement.score.tai);
  assert.equal(state('nextHand').dealer, l7 ? 2 : 0);
  if (!l7) { const lost = replayRound(roundCheckpoint({ lesson, point: 'result', chi, outcome: 'ron', assisted: true })).settlement; assert.equal(lost.winner, 1); assert.equal(lost.delta[0], -50); }
});
