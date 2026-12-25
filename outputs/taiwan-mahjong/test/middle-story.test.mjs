import test from 'node:test';
import assert from 'node:assert/strict';
import { middleStory } from '../dist/middle-story.js';
import { tilesOf } from '../dist/lesson-sections.js';
import { createAnalyzer, bestDiscards } from '../dist/analysis.js';
import { isWinningHand, winningTiles } from '../dist/hand.js';
import { evaluateHand } from '../dist/scoring.js';
import { discardBan } from '../dist/engine.js';
import { KINDS } from '../dist/tiles.js';

const t = tilesOf, beat = (lesson, step) => middleStory[lesson - 9].beats[step - 1];
const same = (a, b, message) => assert.deepEqual([...a].sort(), [...b].sort(), message);
const without = (hand, used) => { const rest = [...hand]; for (const k of used) { const at = rest.indexOf(k); assert.ok(at >= 0, `少了 ${k}`); rest.splice(at, 1); } return rest; };
const meld = text => { const tiles = t(text); return { meldId: 'm', kind: tiles[0] === tiles[1] ? 'pon' : 'chi', tiles, fromSeat: 3, sourceEvent: 1 }; };
const look = seen => createAnalyzer({ source: 'public', counts: KINDS.map(k => 4 - seen.filter(x => x === k).length) });
const away = (hand, melds = []) => look([...hand, ...melds.flatMap(m => m.tiles)]).analyze(hand, melds).shanten;
/** 手上 17 張（含副露）時，丟掉 kind 之後差幾張。 */
const after = (hand, kind, melds = []) => away(without(hand, [kind]), melds);
const score = (concealed, winningTile, source, melds = [], more = {}) => evaluateHand({ concealed, melds, winningTile, source, seatWind: '2z', roundWind: '1z', flowers: [], ...more });
const pay = (tai, dealer = false, streak = 0) => 30 + 10 * (tai + (dealer ? 1 + 2 * streak : 0));
const sum = b => b.count.items.reduce((n, i) => n + i[1], b.count.base);
const left = b => b.meter.map(m => m === '聽牌！' ? 0 : Number(/\d+/.exec(m)[0]));
/** 吃碰一張之後，挑合法的最好丟法還差幾張。 */
function claim(hand, own, offer) {
  const rest = without(hand, own), m = meld([...own, offer].sort().join(' ')), ban = own[0] === own[1] ? [offer] : discardBan(own, offer);
  return Math.min(...rest.filter(k => !ban.includes(k)).map(k => after(rest, k, [m])));
}

test('倒數的數字：收完牌、摸進、吃碰後，都和正式引擎算的一樣', () => {
  for (const [lesson, step] of [[9, 2], [18, 1]]) { const b = beat(lesson, step), hand = t(b.hand); assert.equal(hand.length, 16); assert.equal(left(b).at(-1), away(hand));
    left(b).slice(1).forEach((n, i) => assert.equal(left(b)[i] - n, t(b.tap[i]).length === 3 ? 2 : 1)); }
  for (const [lesson, step] of [[9, 4], [11, 6], [16, 4]]) { const b = beat(lesson, step), hand = [...t(b.hand), ...t(b.flip)]; assert.equal(hand.length, 17); assert.deepEqual(left(b), [away(t(b.hand)), Math.min(...hand.map(k => after(hand, k)))], `第${lesson}課`); }
  for (const [lesson, step] of [[13, 1], [13, 4], [14, 3], [18, 6]]) { const b = beat(lesson, step), hand = t(b.hand); assert.equal(hand.length, 16); assert.deepEqual(left(b), [away(hand), claim(hand, t(b.tap[0]), b.from[1])], `第${lesson}課第${step}步`); }
});
test('張數倒數：搭子、字牌剩幾張與牌牆張數', () => {
  const two = beat(10, 4), waits = t('36s'); left(two).forEach((n, i) => assert.equal(n, 8 - t(two.flip).slice(0, i).filter(k => waits.includes(k)).length));
  const wind = beat(15, 5); left(wind).forEach((n, i) => assert.equal(n, 3 - i)); same([...t(wind.show[0][1]), ...t(wind.flip)], t('444z'));
  assert.deepEqual(left(beat(17, 3)), [8, 7, 6, 5, 4]);
});
test('第9課：進張與丟完的聽口', () => {
  const almost = t(beat(9, 4).hand); same(look(almost).analyze(almost).effectiveTiles.map(e => e.kind), t(beat(9, 3).flip));
  same(winningTiles(without(t(beat(9, 5).hand), t(beat(9, 5).tap[0]))), t('47s'));
});
test('第10–11課：該丟的牌確實是最好的丟法；拆眼睛會退、丟九條不會', () => {
  const best = (hand, seen = []) => bestDiscards(look([...hand, ...seen]).discards(hand, [], hand)).map(d => d.kind);
  const ten = beat(10, 5); assert.ok(best(t(ten.hand), t(ten.show[0][1])).includes(t(ten.tap[0])[0]));
  const sweep = beat(11, 1), rest = without(t(sweep.hand), sweep.tap.flatMap(t)); same(rest, t('3z 9m 1s')); same(new Set(best(t(sweep.hand))), rest);
  assert.ok(rest.includes(t(beat(11, 3).tap[0])[0])); same(t(beat(11, 3).hand), t(sweep.hand));
  same(without(t(beat(11, 4).hand), beat(11, 4).tap.flatMap(t)), t('89s'));
  const hand = t(beat(11, 5).hand); assert.equal(after(hand, '5z'), 2); assert.equal(after(hand, '9s'), 1); same(t(beat(11, 6).hand), without(hand, ['9s']));
  assert.deepEqual(winningTiles(without([...t(beat(11, 6).hand), '8m'], ['8s'])), ['2p']);
});
test('第12課：每個聽口與最多張數', () => {
  same(winningTiles(t(beat(12, 1).hand)), t(beat(12, 2).flip)); same(winningTiles(t(beat(12, 3).hand)), t(beat(12, 3).flip));
  const b = beat(12, 4), hand = t(b.hand);
  for (const [i, kind, most] of [[0, '4s', 4], [1, '1s', 11]]) { const rest = without(hand, [kind]), waits = winningTiles(rest); same(waits, t(b.peek[i][2])); assert.equal(waits.reduce((n, w) => n + 4 - hand.filter(k => k === w).length, 0), most); assert.ok(b.peek[i][1].includes(`最多 ${most} 張`)); }
  const last = beat(12, 7); same(t(last.hand), without(hand, ['1s'])); assert.ok(winningTiles(t(last.hand)).includes(last.flip));
});
test('第13課：白吃與碰掉唯一眼睛都沒有更近；吃完丟的牌合法', () => {
  const b = beat(13, 3); assert.equal(claim(t(b.hand), t('34m'), '5m'), away(t(b.hand)));
  const aunt = beat(13, 5); assert.equal(t(aunt.hand).length, 16); assert.equal(away(t(aunt.hand)), 1); assert.equal(claim(t(aunt.hand), t('99p'), '9p'), 1);
  const two = beat(13, 2); assert.ok(!discardBan(t('78m'), '9m').includes('1z')); same(winningTiles(without(t(two.hand), ['1z']), [meld('789m')]), t('47s'));
});
test('第14課：台數與收分', () => {
  const plain = beat(14, 2); assert.equal(score([...t(plain.hand), '9m'], '9m', 'selfDraw').tai, 3);
  const red = beat(14, 3), kept = without(t(red.hand), t('55z 1z')); same(kept, t(beat(14, 5).hand)); same(winningTiles(kept, [meld('555z')]), t('69m'));
  assert.equal(pay(score([...kept, '9m'], '9m', 'ron', [meld('555z')]).tai), 40);
  const flush = beat(14, 6); assert.equal(t(flush.hand).length, 16); assert.equal(score([...t(flush.hand), '5m'], '5m', 'selfDraw').items.find(i => i.reason.includes('混一色')).tai, 4);
});
test('第16課：衝完還是聽三種；兩種退法都沒有變遠；東風四張全現', () => {
  const push = beat(16, 2); same(winningTiles(without(t(push.hand), ['7m'])), t(push.show[0][1]));
  const fold = beat(16, 3), hand = t(fold.hand); assert.equal(hand.length, 17); assert.equal(after(hand, '3z'), 2); assert.equal(Math.min(...hand.map(k => after(hand, k))), 2); same(t(beat(16, 4).hand), without(hand, ['3z']));
  const both = beat(16, 5), all = t(both.hand); assert.equal(after(all, '4p'), 1); assert.equal(after(all, '1z'), 1); assert.equal([...all, ...t(both.show[0][1])].filter(k => k === '1z').length, 4);
});
test('第17課：連莊加成、零台胡牌與海底撈月', () => {
  assert.equal(sum(beat(17, 1)), pay(2, true, 2)); assert.equal(beat(17, 1).count.base, pay(2));
  const small = beat(17, 2), melds = [meld(small.show[0][1])]; assert.equal(score([...t(small.hand), '9m'], '9m', 'ron', melds).tai, 0); assert.equal(pay(0, true, 2), 80); assert.ok(small.cheer.includes('80 分'));
  const last = beat(17, 5); assert.ok(score([...t(last.hand), last.flip], last.flip, 'selfDraw', [], { lastAvailable: true }).items.some(i => i.reason.includes('海底撈月') && i.tai === 1));
});
test('第18課：一整局前後手牌接得上，每種牌不超過四張，胡牌與收付正確', () => {
  const start = t(beat(18, 1).hand), hand = step => t(beat(18, step).hand); same(start, hand(3));
  same([...start, '4z'], hand(4)); same(without(hand(4), ['4z']), hand(6));
  const ate = [meld('456m')], rest = without(hand(6), t(beat(18, 6).tap[0])); same(rest, hand(7)); assert.ok(!discardBan(t('45m'), '6m').includes('9m'));
  const waiting = without(rest, ['9m']); same(winningTiles(waiting, ate), t('58s')); same([...waiting, '2p'], hand(8)); same(without(hand(8), ['2p']), hand(9));
  const won = [...hand(9), beat(18, 9).flip]; assert.ok(isWinningHand(won, ate));
  const { tai } = score(won, '8s', 'selfDraw', ate); assert.equal(tai, 1); assert.deepEqual(beat(18, 10).count.items.map(i => i[1]), [pay(tai, true), pay(tai), pay(tai)]); assert.ok(beat(18, 10).cheer.includes(`${sum(beat(18, 10))} 分`));
  const seen = [...won, ...t('456m 4z 9m 2p'), ...[2, 5].flatMap(s => t(beat(18, s).drops)), ...[8, 9].flatMap(s => t(beat(18, s).show.at(-1)[1]))];
  for (const k of new Set(seen)) assert.ok(seen.filter(x => x === k).length <= 4, k);
});
