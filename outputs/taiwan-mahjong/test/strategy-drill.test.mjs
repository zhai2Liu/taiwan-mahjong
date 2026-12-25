import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SAME_SCORE } from '../dist/strategy.js';
import { chooseBalanced } from '../dist/strategy-policy.js';
import { winningTiles } from '../dist/hand.js';
import { kindOf } from '../dist/tiles.js';
import { percent } from '../dist/strategy-view.js';
import { BANK } from '../dist/strategy-bank.js';
import { GAP } from '../dist/strategy-gap.js';
import { PUSH } from '../dist/strategy-push.js';
import { CLAIM } from '../dist/strategy-claim.js';
import { DUEL } from '../dist/strategy-duel.js';
import { CASES, MAX_SEED, bankHand, bankSeed, caseOf, drillUrl, endings, findKey, isKeyMoment, leanOf, optionOf, play, randomSeed, readParams, rehearse, settle, startHand, summarize, turnOf } from '../dist/strategy-drill.js';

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

test('重洗實測：可重現、不改動原牌局；同一個選擇互比沒有差距', () => {
  const { session } = finish(findKey(1)), { report } = turnOf(session), before = JSON.stringify(session), other = report.options.find(o => o !== report.balanced), steps = [];
  const trial = finish(rehearse(session, report.balanced.intent, other.intent, 12, 7, n => steps.push(n)));
  assert.deepEqual(finish(rehearse(session, report.balanced.intent, other.intent, 12, 7)), trial); assert.equal(JSON.stringify(session), before);
  assert.deepEqual(steps, Array.from({ length: 12 }, (_, i) => i + 1)); assert.equal(trial.rounds, 12);
  for (const side of [trial.own, trial.other]) assert.ok(side.win >= 0 && side.win <= 1 && side.dealIn >= 0 && side.dealIn <= 1);
  assert.ok(Math.abs(trial.gain - (trial.own.score - trial.other.score)) <= 0.11);
  const same = finish(rehearse(session, other.intent, other.intent, 5, 7)); assert.deepEqual([same.gain, same.margin], [0, 0]); assert.deepEqual(same.own, same.other);
});

test('建議準不準：頁面說的「差越多實際就差越多、總平均相符」要由數字撐得住', () => {
  const { all, bins } = GAP;
  assert.equal(bins.reduce((n, b) => n + b.count, 0), all.count); assert.ok(all.count > 50_000);
  assert.ok(Math.abs(all.predicted - all.actual) <= all.margin + 0.1); assert.ok(bins[0].predicted < 1 && Math.abs(bins[0].actual) < 1.5);
  for (const [i, b] of bins.entries()) { if (i) { assert.ok(b.predicted > bins[i - 1].predicted && b.actual > bins[i - 1].actual); assert.ok(b.actual > b.margin); } }
  const top = bins.at(-1); assert.equal(top.from, 12); assert.ok(top.predicted - top.actual > top.margin); // 頁面寫明「差 12 分以上的，實際平均少一點」。
});

test('該衝還是該退：頁面的通則由實測撐得住，放槍率越高越不該衝，模型和實測相符', () => {
  const side = c => Math.abs(c.gain) <= c.margin ? 0 : Math.sign(c.gain), { cells, danger, edges, count } = PUSH;
  assert.deepEqual(edges, [0.02, 0.05, 0.1, 0.2]); assert.equal(cells.flat().reduce((n, c) => n + c.count, 0), count); assert.ok(count > 50_000);
  assert.deepEqual(cells.map(row => row.map(side)), [[1, 1, 1, 1], [1, 1, 1, -1], [1, 0, -1, -1]]); assert.ok(cells[1][2].gain < 1.5 && cells[2][0].gain < 1.5); // 頁面說這兩格「衝也只多 1 分左右」。
  const over = cells.map(row => row.reduce((n, c) => n + c.count * (c.predicted - c.gain), 0) / row.reduce((n, c) => n + c.count, 0)); assert.ok(over[1] > 1 && Math.abs(over[0]) < 1 && Math.abs(over[2]) < 1); // 頁面寫明只有差一張聽牌會高估。
  for (const row of cells) row.forEach((c, i) => { assert.ok(c.count >= 200); assert.ok(Math.abs(c.gain - c.predicted) <= c.margin * 2); if (i) assert.ok(c.gain < row[i - 1].gain); });
  // 牌的線索：他打過的、字牌最安全，中張最危險；亮兩組同花色的那一門放槍反而比二～八少。
  for (const m of [0, 1, 2]) { const rate = tag => danger[tag][m].rate; for (const tag of ['ownDiscard', 'fewLeft', 'liveHonor']) assert.ok(rate(tag) < rate('edge')); assert.ok(rate('edge') < rate('plain') && rate('plain') < rate('middle')); if (m) assert.ok(rate('sameSuit') < rate('plain')); }
});

test('該不該吃碰：更近聽牌一步才值得，沒有更近就放過；離聽牌越遠差距越小', () => {
  const { cells, count } = CLAIM; assert.equal(cells.flat().reduce((n, c) => n + c.count, 0), count); assert.ok(count > 50_000);
  cells.forEach(([closer, same], i) => { assert.ok(closer.gain > closer.margin); assert.ok(-same.gain > same.margin); assert.equal(Math.sign(closer.predicted), 1); assert.equal(Math.sign(same.predicted), -1); if (i) for (const k of [0, 1]) assert.ok(Math.abs(cells[i][k].gain) < Math.abs(cells[i - 1][k].gain)); if (i === 3) for (const c of [closer, same]) assert.ok(Math.abs(c.gain) > 2.5 && Math.abs(c.gain) < 4.5); });
});

test('照著打有多好：頁面數字和 STRATEGY-DUEL.json 一致，結論由數字撐得住', () => {
  const { hands, styles } = JSON.parse(fs.readFileSync(new URL('../STRATEGY-DUEL.json', import.meta.url), 'utf8')), { attacker, defender, legacy } = styles;
  assert.deepEqual(DUEL, { hands, styles });
  assert.ok(legacy.ci95[0] > 0); assert.ok(attacker.ci95[0] >= 0 && attacker.balancedGain < 1); /* 頁面說和最攻「幾乎分不出高下」。 */ assert.ok(attacker.dealIn - styles.balanced.dealIn > 0.01); assert.ok(defender.score < -10 && defender.win < 0.01);
});

test('選錯的方向：太拚、太保守、兩頭吃虧，誤差內不歸類', () => {
  const balanced = { id: 'b', attack: 10, defense: 5, net: 5 }, option = (id, attack, defense) => ({ id, attack, defense, net: attack - defense });
  const report = { balanced, options: [balanced, option('push', 12, 9), option('safe', 6, 3), option('worse', 9, 6), option('same', 10 + SAME_SCORE / 2, 5 + SAME_SCORE)] };
  assert.deepEqual(['b', 'push', 'safe', 'worse', 'same', undefined].map(id => leanOf(report, id)), [null, 'push', 'safe', 'worse', null, null]);
});

test('關鍵手題庫：每一題都指到同一手，重洗結果看得出差別而且原因相符；出題不重複', () => {
  const kinds = new Set(), asked = new Set();
  assert.ok(BANK.length >= 30);
  for (const { seed, others } of BANK) {
    const found = finish(findKey(seed, 1)); assert.ok(found, `種子 ${seed} 已沒有關鍵手：改了模型、規則或電腦打法，題庫要重做`);
    const { report: { balanced, attacker, defender, stance } } = turnOf(found.session); kinds.add(stance);
    assert.deepEqual(others.map(x => x.id), [attacker, defender].filter(x => x !== balanced).map(x => x.id), `種子 ${seed}`);
    for (const { id, trial: { rounds, gain, margin, own, other } } of others) {
      assert.equal(rounds, 1000); assert.ok(gain > margin, `種子 ${seed} 差距不清楚`);
      assert.ok(id === attacker.id ? other.dealIn - own.dealIn >= 0.099 : own.win - other.win >= 0.099 && other.dealIn < 0.5, `種子 ${seed} 的差距不是來自這一手的理由`);
    }
  }
  assert.deepEqual([...kinds].sort(), ['attack', 'balance', 'defend']);
  for (const _ of BANK) { const seed = bankSeed(asked); assert.ok(!asked.has(seed)); asked.add(seed); }
  assert.equal(asked.size, BANK.length); assert.ok(bankHand(bankSeed(asked))); assert.equal(bankHand(MAX_SEED), undefined);
});

test('實際牌局案例：種子指到同一手，結局與說明一致', () => {
  const expected = [
    [['均衡', '1m', 50], ['最攻', '3m', -40], ['最守', '1p', 0]],
    [['均衡＝最攻', '1p', 60], ['最守', null, -70]],
    [['均衡＝最守', null, 30], ['最攻', '4m', -60]],
    [['均衡', '5p', 0], ['最攻', '6s', -60], ['最守', '5m', 0]],
    [['均衡', undefined, 60], ['最攻', undefined, 60], ['最守', undefined, 0], ['原本電腦', undefined, 0]],
  ];
  const results = CASES.map(c => {
    assert.equal(caseOf(c.seed, c.from), c); assert.equal(caseOf(c.seed, c.from === 'key' ? 'start' : 'key'), undefined);
    const found = c.from === 'key' ? finish(findKey(c.seed)) : { seed: c.seed, session: finish(settle(startHand(c.seed))) };
    assert.equal(found.seed, c.seed, '更新模型或規則後，案例的關鍵手已不在這個種子，須重挑');
    return { turn: turnOf(found.session), session: found.session, list: finish(endings(found.session, c.seed, c.from)) };
  });
  assert.deepEqual(results.map(r => r.list.map(e => [e.name, e.option?.kind, e.observation.settlement.delta[0]])), expected);
  // 標題與說明提到的事實：改了模型而不再成立時要重寫文字。
  const winner = (i, k) => { const { winner, source, externalTile } = results[i].list[k].observation.settlement; return [winner, source, externalTile && kindOf(externalTile)]; };
  const offered = i => { const { seat, tileId } = results[i].turn.observation.lastDiscard; return [seat, kindOf(tileId)]; }, away = i => { const { balanced, attacker, defender } = results[i].turn.report; return [balanced, attacker, defender].map(o => o.shanten); };
  assert.deepEqual([away(0), away(1), away(2), away(3)], [[0, 0, 1], [1, 1, 2], [0, 0, 0], [1, 1, 2]]);
  assert.deepEqual([offered(1), offered(2)], [[3, '7m'], [3, '8m']]);
  assert.deepEqual(winner(0, 1), [2, 'ron', '3m']); assert.deepEqual(winner(1, 1), [3, 'ron', '1p']); assert.deepEqual(winner(2, 0), [0, 'ron', '5s']); assert.deepEqual(winner(2, 1), [1, 'ron', '4m']); assert.deepEqual(winner(3, 1), [2, 'ron', '6s']);
  CASES.forEach(({ from, seed, lesson }, i) => {
    if (from !== 'key') return;
    assert.ok(bankHand(seed), `案例 ${seed} 不在題庫，沒有重洗實測可看`);
    const { options } = results[i].turn.report, rates = new Set(options.flatMap(o => [percent(o.winRate), percent(o.dealIn)])), counts = new Set(options.flatMap(a => [a.improving, ...options.map(b => Math.abs(a.improving - b.improving))]));
    for (const [rate] of lesson.matchAll(/\d+\.\d%/g)) assert.ok(rates.has(rate), `案例 ${seed}：${rate}`);
    for (const [, n] of lesson.matchAll(/(\d+) 張/g)) assert.ok(counts.has(Number(n)), `案例 ${seed}：${n} 張`);
  });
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
