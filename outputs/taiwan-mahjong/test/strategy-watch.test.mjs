import test from 'node:test';
import assert from 'node:assert/strict';
import { getObservation } from '../dist/engine.js';
import { advance, automaticAction } from '../dist/session.js';
import { SAME_SCORE } from '../dist/strategy.js';
import { chooseBalanced } from '../dist/strategy-policy.js';
import { kindOf } from '../dist/tiles.js';
import { MAX_SEED, optionOf, startHand } from '../dist/strategy-drill.js';
import { explain, keyOf, watchHand } from '../dist/strategy-watch.js';

function finish(work, limit = 200_000) {
  for (let i = 0; i < limit; i++) { const step = work.next(); if (step.done) return step.value; }
  assert.fail('推進超過步數上限');
}
const seeds = [1, 2, 3, 77, 103, 4242, MAX_SEED], hands = new Map(seeds.map(seed => [seed, finish(watchHand(seed)).frames]));
const keysOf = () => [...hands.values()].flat().filter(f => f.key);
// 係數一改，固定幾局可能剛好缺一類關鍵手；往後補到三類都有。
for (let seed = 4; seed < 40 && !['tradeoff', 'claim', 'efficiency'].every(k => keysOf().some(f => f.key === k)); seed++) hands.set(seed, finish(watchHand(seed)).frames);
const keyFrames = keysOf();

test('範例實戰與獨立重播逐格相同，每一格都不含他家暗手與牌牆', () => {
  for (const [seed, frames] of hands) {
    let session = startHand(seed), at = 0;
    for (;;) {
      const observation = getObservation(session.game, 0), { players, wall } = session.game, frame = frames[at];
      if (frame && JSON.stringify(frame.observation) === JSON.stringify(observation)) {
        const text = JSON.stringify(frame); at++;
        const hidden = [...players.slice(1).flatMap(p => [...p.concealed, ...p.melds.filter(m => m.kind === 'concealedKong').flatMap(m => m.tiles)]), ...wall.order.slice(wall.head, wall.tail + 1)];
        for (const id of hidden) assert.ok(!text.includes(`"${id}"`), `種子 ${seed} 第 ${at} 格洩漏 ${id}`);
      }
      if (observation.settlement) break;
      const next = observation.legalActions.length ? { actor: 0, intent: chooseBalanced(observation) } : automaticAction(session);
      session = advance(session, next.actor, next.intent, session.game.version, next.randomState);
    }
    assert.equal(at, frames.length, `種子 ${seed} 有對不上的格子`);
    assert.deepEqual(finish(watchHand(seed)).frames, frames);
  }
});

test('動作只取公開紀錄：每張捨牌與每組吃碰槓各出現一次，別家摸牌與放棄不顯示', () => {
  for (const [seed, frames] of hands) {
    const { players } = frames.at(-1).observation, moves = frames.flatMap(f => f.move ?? []);
    for (const seat of [0, 1, 2, 3]) {
      assert.deepEqual(moves.filter(m => m.seat === seat && m.type === 'DISCARD').map(m => m.tileId), players[seat].discardHistory.map(d => d.tileId), `種子 ${seed} 座位 ${seat}`);
      assert.equal(moves.filter(m => m.seat === seat && m.type === 'MELD' && m.meld.kind !== 'addedKong').length, players[seat].melds.length);
    }
    assert.ok(moves.every(m => ['DISCARD', 'MELD'].includes(m.type) || m.type === 'DRAW' && m.seat === 0));
    assert.deepEqual(frames.flatMap(f => f.decision?.number ?? []), frames.filter(f => f.decision).map((_, i) => i + 1));
    assert.ok(frames.slice(0, -1).every(f => !f.observation.settlement) && frames.at(-1).observation.settlement);
  }
});

test('關鍵抉擇：每類有上限，示範家照均衡打，剛吃碰完的打牌不重複講', () => {
  for (const frames of hands.values()) {
    const count = kind => frames.filter(f => f.key === kind).length;
    assert.ok(count('tradeoff') <= 2 && count('value') <= 1 && count('claim') <= 1 && count('efficiency') <= 2);
  }
  assert.ok(keyFrames.length > seeds.length);
  for (const { decision: { report, intent }, move, key } of keyFrames) {
    assert.equal(optionOf(report, intent), report.balanced); assert.equal(keyOf(report).kind, key);
    assert.ok(!(move?.type === 'MELD' && move.seat === 0 && ['chi', 'pon'].includes(move.meld.kind)));
  }
});

test('關鍵抉擇門檻：差距不夠就不停', () => {
  const option = (id, type, net, shanten, improving, rest = {}) => ({ id, type, net, shanten, improving, attack: net + 5, defense: 5, ...rest });
  const kind = (balanced, others, attacker = balanced, defender = balanced) => keyOf({ balanced, attacker, defender, options: [balanced, ...others] })?.kind;
  const best = option('a', 'DISCARD', 5, 1, 20);
  assert.equal(kind(best, [option('b', 'DISCARD', 4, 1, 16)]), 'efficiency');
  assert.equal(kind(best, [option('b', 'DISCARD', 4, 1, 17)]), undefined);
  assert.equal(kind(best, [option('b', 'DISCARD', 5 - SAME_SCORE + 0.1, 1, 10)]), undefined);
  assert.equal(kind(best, [option('b', 'DISCARD', 4, 2, 60)]), undefined);
  assert.equal(kind(best, [option('b', 'DISCARD', 4, 1, 24)]), 'value');
  const push = option('b', 'DISCARD', 4, 1, 24); assert.equal(kind(best, [push], push), 'tradeoff');
  const close = option('b', 'DISCARD', 4.8, 1, 24); assert.equal(kind(best, [close], close), undefined);
  assert.equal(kind(option('a', 'CHI', 5, 1, 10), [option('p', 'PASS', 2, 2, 20)]), 'claim');
  assert.equal(kind(option('a', 'CHI', 5, 1, 10), [option('p', 'PASS', 2.1, 2, 20)]), undefined);
  assert.equal(kind(option('p', 'PASS', 5, 1, 10), [option('a', 'PON', 1, 1, 8)]), 'claim');
});

test('解說的牌效與量化報告一致，文字說法都有數字支持', () => {
  const seen = new Set();
  for (const frame of keyFrames) {
    const { decision: { report }, observation: o, key } = frame, { balanced, attacker } = report, { candidates, notes } = explain(frame); seen.add(key);
    assert.equal(candidates[0].option, balanced); assert.match(candidates[0].role, /^示範家的選擇/); assert.ok(candidates.length >= 2 && candidates.length <= 3);
    assert.equal(new Set(candidates.map(c => c.option)).size, candidates.length);
    for (const { option, role, analysis } of candidates) {
      assert.deepEqual([analysis.shanten, analysis.improving], [option.shanten, option.improving]);
      assert.equal(analysis.effectiveTiles.reduce((n, t) => n + t.count, 0), option.improving);
      if (role.includes('牌效最好')) assert.ok(report.options.every(x => x.shanten > option.shanten || x.shanten === option.shanten && x.improving <= option.improving));
      if (role.includes('最攻')) assert.equal(option, attacker);
      if (role.includes('最守')) assert.equal(option, report.defender);
    }
    if (balanced.type === 'DISCARD') {
      const same = o.self.concealed.filter(t => kindOf(t) === balanced.kind).length;
      assert.equal(/拆掉一對/.test(notes[0]), same === 2); assert.equal(/一組刻子/.test(notes[0]), same === 3);
    }
    const text = notes.join('\n');
    if (key === 'tradeoff' && balanced !== attacker) { assert.match(text, /換比較低的風險：(這張的放槍率|打完後相對安全|之後放槍與)/); assert.ok(balanced.defense < attacker.defense); }
    if (key === 'claim') assert.match(text, /拿這張牌/);
    assert.doesNotMatch(text, /undefined|NaN|null/);
  }
  assert.ok(seen.has('tradeoff') && seen.has('claim') && seen.has('efficiency'));
});
