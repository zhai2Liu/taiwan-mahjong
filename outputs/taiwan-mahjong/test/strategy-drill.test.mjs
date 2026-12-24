import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SAME_SCORE } from '../dist/strategy.js';
import { chooseBalanced } from '../dist/strategy-policy.js';
import { winningTiles } from '../dist/hand.js';
import { kindOf } from '../dist/tiles.js';
import { CASES, MAX_SEED, caseOf, drillUrl, endings, findKey, isKeyMoment, optionOf, play, randomSeed, readParams, settle, startHand, summarize, turnOf } from '../dist/strategy-drill.js';

function finish(work, limit = 200_000) {
  for (let i = 0; i < limit; i++) { const step = work.next(); if (step.done) return step.value; }
  assert.fail('推進超過步數上限');
}
/** 用均衡打法替學習者打完，回傳每個決定。 */
function playHand(seed) {
  let session = finish(settle(startHand(seed)));
  const turns = [];
  for (;;) {
    const turn = turnOf(session); turns.push({ turn, session });
    if (turn.kind === 'over') return turns;
    assert.ok(turns.length < 200, `種子 ${seed} 沒有結束`);
    session = finish(play(session, chooseBalanced(turn.observation)));
  }
}

test('多個種子都能走完一局，同種子逐手完全重現', () => {
  for (const seed of [1, 2, 3, 77, 4242, 999_999, MAX_SEED]) {
    const first = playHand(seed), again = playHand(seed);
    assert.equal(first.at(-1).turn.kind, 'over');
    assert.deepEqual(first.map(x => x.turn), again.map(x => x.turn));
    for (const { turn } of first) {
      assert.equal(turn.report === null, turn.kind !== 'decide' || !turn.observation.legalActions.some(a => ['DISCARD', 'CHI', 'PON'].includes(a.type)));
      if (turn.kind === 'win') assert.ok(turn.observation.legalActions.some(a => a.type === 'WIN'));
    }
  }
});

test('給畫面的結果不含他家暗手與牌牆，換掉看不見的牌也不影響', () => {
  for (const { turn, session } of playHand(4242)) {
    const { players, wall } = session.game, others = players.slice(1);
    const hidden = [...others.flatMap(p => [...p.concealed, ...p.melds.filter(m => m.kind === 'concealedKong').flatMap(m => m.tiles)]), ...wall.order.slice(wall.head, wall.tail + 1)];
    const text = JSON.stringify(turn);
    // 結算只公開胡入牌與拆法牌種；其餘實體牌都不得出現。
    for (const id of hidden) assert.ok(!text.includes(`"${id}"`), `洩漏 ${id}`);
    if (turn.kind === 'over') continue;
    const swapped = structuredClone(session), pool = [...others.flatMap(p => p.concealed), ...wall.order.slice(wall.head, wall.tail + 1)].reverse();
    for (const p of swapped.game.players.slice(1)) p.concealed = pool.splice(0, p.concealed.length);
    swapped.game.wall.order.splice(wall.head, pool.length, ...pool);
    assert.deepEqual(turnOf(swapped), turn);
  }
});

test('頁面程式不直接讀取牌局內部狀態', () => {
  for (const file of ['strategy-page', 'strategy-view']) assert.doesNotMatch(fs.readFileSync(new URL(`../src/${file}.ts`, import.meta.url), 'utf8'), /session\.(?!js)|\.game\b|getObservation|\.wall\b|localStorage\.|aiRandom/);
});

test('關鍵手：由種子重現，從找到的種子再找是同一手；搜尋有上限', () => {
  for (const seed of [1, 5000, MAX_SEED]) {
    const found = finish(findKey(seed));
    assert.ok(found, '固定種子應能在上限內找到');
    const turn = turnOf(found.session);
    assert.ok(isKeyMoment(turn.report)); assert.notEqual(turn.report.attacker.id, turn.report.defender.id);
    assert.deepEqual(finish(findKey(found.seed)), found);
    // 前面的手由均衡打法代打，所以與整局代打的第 skipped 個決定相同。
    assert.deepEqual(playHand(found.seed)[found.skipped].turn, turn);
  }
  let asked = 0;
  assert.equal(finish(findKey(1, 2, () => { asked++; return false; })), null);
  assert.ok(asked > 0); assert.equal(finish(findKey(1, 0)), null);
});

test('實際牌局案例：種子指到同一手，結局與說明一致', () => {
  const expected = [
    [['均衡', '1z', 160], ['最攻', '6m', -30], ['最守', '3p', -50]],
    [['均衡', '8s', 40], ['最攻', '2m', 40], ['最守', '7s', 0]],
    [['均衡＝最守', '6m', -50], ['最攻', '6s', -40]],
    [['均衡＝最攻', '2s', 0], ['最守', null, -50]],
    [['均衡', undefined, 60], ['最攻', undefined, 60], ['最守', undefined, -70], ['原本電腦', undefined, 0]],
  ];
  const results = CASES.map(c => {
    assert.equal(caseOf(c.seed, c.from), c); assert.equal(caseOf(c.seed, c.from === 'key' ? 'start' : 'key'), undefined);
    const found = c.from === 'key' ? finish(findKey(c.seed)) : { seed: c.seed, session: finish(settle(startHand(c.seed))) };
    assert.equal(found.seed, c.seed, '更新模型或規則後，案例的關鍵手已不在這個種子，須重挑');
    return { turn: turnOf(found.session), session: found.session, list: finish(endings(found.session, c.seed, c.from)) };
  });
  assert.deepEqual(results.map(r => r.list.map(e => [e.name, e.option?.kind, e.observation.settlement.delta[0]])), expected);
  // 標題與說明提到的事實：改了模型而不再成立時要重寫文字。
  const melds = i => results[i].turn.observation.players.map(p => p.melds.length), of = (i, k) => results[i].list[k].option;
  assert.deepEqual(melds(0).slice(1), [1, 1, 1]); assert.equal(kindOf(results[0].list[1].observation.settlement.externalTile), '9p');
  assert.ok(Math.abs(of(0, 0).winRate - of(0, 1).winRate) < 0.005); assert.equal(Math.floor(of(0, 1).dealIn / of(0, 0).dealIn), 8);
  assert.equal(results[1].turn.observation.dealer, 0); assert.equal(melds(1)[2], 3); assert.equal(Math.round(of(1, 2).winRate / of(1, 0).winRate * 10), 3);
  assert.equal(melds(2)[0], 4); assert.equal(melds(2)[3], 3);
  for (const i of [2, 3]) { const gap = of(i, 0).net - of(i, 1).net; assert.ok(gap > 1.5 && gap < 2.5, `案例 ${i + 1} 差距 ${gap}`); }
  assert.deepEqual([results[3].turn.observation.lastDiscard.seat, kindOf(results[3].turn.observation.lastDiscard.tileId)], [1, '1z']);
  // 說明不得在標題洩漏；整局對照的均衡與最攻每一手都相同，公開紀錄應完全一樣。
  for (const c of CASES) assert.doesNotMatch(c.title, /胡|放槍|自摸|流局|均衡|最攻|最守/);
  assert.deepEqual(results[4].list[0].observation, results[4].list[1].observation);
});

test('關鍵手門檻：兩端相同、只有一邊有代價、或差距太小都不算', () => {
  const option = (id, attack, defense) => ({ id, attack, defense, net: attack - defense });
  const moment = (balanced, attacker, defender) => isKeyMoment({ balanced, attacker, defender });
  const push = option('push', 20, 12), fold = option('fold', 8, 4), middle = option('middle', 17, 6);
  assert.equal(moment(middle, push, fold), true); assert.equal(moment(push, push, fold), true);
  assert.equal(moment(push, push, push), false);
  assert.equal(moment(push, push, option('same-risk', 8, 12)), false);
  assert.equal(moment(push, push, option('slow', 2, 11)), false);
  assert.equal(moment(push, push, option('close', 19.4, 11.4)), false);
});

test('動作對應量化選項：捨牌同種同選項，吃碰依手牌，槓不對應', () => {
  let discards = 0, claims = 0;
  for (const seed of [1, 2, 3, 77]) for (const { turn } of playHand(seed)) if (turn.report) {
    for (const intent of turn.observation.legalActions) {
      const option = optionOf(turn.report, intent);
      if (intent.type.startsWith('KAN')) { assert.equal(option, null); continue; }
      assert.equal(option.type, intent.type);
      if (intent.type === 'DISCARD') { discards++; assert.equal(option.kind, intent.tileId.split('#')[0]); }
      if (intent.type === 'CHI' || intent.type === 'PON') { claims++; assert.deepEqual(option.intent, intent); }
    }
    assert.equal(optionOf(turn.report, turn.report.balanced.intent), turn.report.balanced);
    assert.equal(optionOf(turn.report, { type: 'KAN_CLOSED', ownTiles: [] }), null);
  }
  assert.ok(discards && claims);
});

test('小計：誤差內當 0，不計分的手不算，最多列三手且由大到小', () => {
  assert.deepEqual(summarize([]), { scored: 0, within: 0, total: 0, worst: [] });
  assert.deepEqual(summarize([null, 0, SAME_SCORE - 0.01]), { scored: 2, within: 2, total: 0, worst: [] });
  assert.deepEqual(summarize([1, null, SAME_SCORE, 4, 0.2, 1, 2]), { scored: 6, within: 1, total: 8.5, worst: [3, 6, 0] });
});

test('網址參數：合法值照用，沒有參數不自動開始，非法值換隨機新局', () => {
  assert.equal(readParams('', 9), null); assert.equal(readParams('?other=1', 9), null);
  for (const from of ['key', 'start', 'watch']) assert.deepEqual(readParams(drillUrl(123, from), 9), { seed: 123, from, valid: true });
  assert.deepEqual(readParams('?seed=123', 9), { seed: 123, from: 'key', valid: true });
  assert.deepEqual(readParams(`?seed=${MAX_SEED}`, 9), { seed: MAX_SEED, from: 'key', valid: true });
  for (const seed of ['', '0', '-1', '1.5', '1e3', '007', 'abc', '%3Cscript%3E', String(MAX_SEED + 1), '99999999999'])
    assert.deepEqual(readParams(`?seed=${seed}&from=start`, 9), { seed: 9, from: 'start', valid: false }, seed);
  assert.deepEqual(readParams('?seed=5&from=middle', 9), { seed: 9, from: 'key', valid: false });
  assert.deepEqual(readParams('?from=start', 9), { seed: 9, from: 'start', valid: false });
  for (let i = 0; i < 50; i++) { const seed = randomSeed(); assert.deepEqual(readParams(drillUrl(seed, 'key'), 9), { seed, from: 'key', valid: true }); }
});
