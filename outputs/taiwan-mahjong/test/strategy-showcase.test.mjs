import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getObservation } from '../dist/engine.js';
import { advance } from '../dist/session.js';
import { finishHand, rehearse, startHand } from '../dist/strategy-drill.js';
import { percent } from '../dist/strategy-view.js';
import { explain, playRecord } from '../dist/strategy-watch.js';
import { SHOWCASE } from '../dist/strategy-showcase.js';

const run = work => { let step; do step = work.next(); while (!step.done); return step.value; };
const records = SHOWCASE.exhibits.map(exhibit => { const frames = run(playRecord(exhibit)); return { exhibit, frames, main: frames.find(f => f.decision?.number === exhibit.main) }; });

test('精選牌譜：照存下的步驟就能重播到同一個結局，每一格不含他家暗手與牌牆', () => {
  assert.equal(records.length, 25); assert.equal(new Set(SHOWCASE.exhibits.map(e => e.seed)).size, 25); assert.equal(new Set(SHOWCASE.exhibits.map(e => e.title)).size, 25);
  for (const { exhibit, frames } of records) {
    let session = startHand(exhibit.seed), at = 0;
    for (const step of [null, ...exhibit.steps]) {
      if (step) session = advance(session, step.actor, step.intent, session.game.version);
      const { players, wall } = session.game, frame = frames[at];
      if (!frame || JSON.stringify(frame.observation) !== JSON.stringify(getObservation(session.game, 0))) continue;
      const text = JSON.stringify(frame); at++;
      const hidden = [...players.slice(1).flatMap(p => [...p.concealed, ...p.melds.filter(m => m.kind === 'concealedKong').flatMap(m => m.tiles)]), ...wall.order.slice(wall.head, wall.tail + 1)];
      for (const id of hidden) assert.ok(!text.includes(`"${id}"`), `種子 ${exhibit.seed} 第 ${at} 格洩漏 ${id}`);
    }
    assert.equal(at, frames.length); assert.ok(frames.at(-1).observation.settlement);
  }
});

test('精選牌譜不依賴電腦打法與量化模型，之後改模型內容也不變', () => {
  const body = fs.readFileSync(new URL('../dist/strategy-watch.js', import.meta.url), 'utf8'), code = body.slice(body.indexOf('function* playRecord'));
  assert.doesNotMatch(code.slice(0, code.indexOf('\n}')), /chooseBalanced|automaticAction|turnOf|evaluateStrategy|markKeys|keyOf/);
  for (const { exhibit, frames } of records) {
    const keys = frames.filter(f => f.key);
    assert.deepEqual(keys.map(f => [f.decision.number, f.key]), exhibit.keys.map(k => [k.number, k.kind])); assert.ok(keys.length >= 1 && keys.length <= 5);
    // 每次停下來都要有成效可看：主題手看 trial，其餘看 effect，而且差距要超過誤差。
    for (const { number, effect, report } of exhibit.keys) { assert.equal(!effect, number === exhibit.main); if (effect) { assert.equal(effect.trial.rounds, 1000); assert.ok(Math.abs(effect.trial.gain) > effect.trial.margin); assert.notEqual(effect.other, report.balanced); assert.ok(report.options.some(o => o.id === effect.other)); } }
    for (const { decision: { report } } of keys) for (const end of ['balanced', 'attacker', 'defender']) assert.ok(report.options.includes(report[end]));
  }
});

test('主題那一手：對照的選擇有列在解說裡，手牌與結局相符；同類統計、重洗結果與實際結局都看得出成效', () => {
  const summary = JSON.parse(fs.readFileSync(new URL('../STRATEGY-SHOWCASE.json', import.meta.url), 'utf8'));
  const bySeed = (x, y) => x[1] - y[1];
  assert.deepEqual(SHOWCASE.exhibits.map(e => [e.theme, e.seed, e.main, e.other.id, e.trial]).sort(bySeed), summary.picks.map(p => [p.theme, p.seed, p.main, p.other, p.trial]).sort(bySeed));
  // 相鄰兩局不同類，看完一局猜不到下一局的答案。
  SHOWCASE.exhibits.forEach((e, i, all) => assert.notEqual(e.theme, all[i + 1]?.theme)); assert.deepEqual(SHOWCASE.themes, summary.themes);
  for (const { gain, margin, count } of Object.values(SHOWCASE.themes)) { assert.ok(gain - margin > 0); assert.ok(count >= 200); }
  for (const { exhibit, frames, main } of records) {
    assert.ok(main.key); assert.deepEqual(exhibit.hand, main.observation.self.concealed);
    assert.ok(explain(main).candidates.some(c => c.option.id === exhibit.other.id)); assert.notEqual(exhibit.other.id, main.decision.report.balanced.id);
    const got = frames.at(-1).observation.settlement.delta[0], other = exhibit.other.result.delta[0], { rounds, gain, margin, own, other: alt } = exhibit.trial, { struck } = SHOWCASE.themes[exhibit.theme];
    assert.equal(rounds, 1000); assert.ok(gain - margin >= 10, `種子 ${exhibit.seed} 差距不清楚`);
    // 防守類看危險牌當場放槍；進攻類要靠胡牌率拉開，不能是另一張剛好必放槍。
    if (struck) { assert.ok(got >= 0 && other < 0); assert.ok(struck[1] >= 0.1 && struck[0] <= 0.01); }
    else { assert.ok(got > 0 && other <= 0); assert.ok(own.win - alt.win >= 0.1 && alt.dealIn < 0.5); }
  }
});

test('主題手的額外選項從原牌譜接著打，重洗與示範家使用相同的牌山', () => {
  for (const { exhibit, main } of records) {
    const { options, balanced } = main.decision.report;
    const ids = [balanced.id, exhibit.other.id, ...(exhibit.extra ?? []).map(x => x.id)];
    assert.deepEqual(ids.sort(), explain(main).candidates.map(c => c.option.id).sort(), `種子 ${exhibit.seed}`);
    if (!exhibit.extra) continue;
    let session = startHand(exhibit.seed);
    for (const { actor, intent } of exhibit.steps.slice(0, main.observation.version)) session = advance(session, actor, intent, session.game.version);
    assert.deepEqual(getObservation(session.game, 0), main.observation);
    const random = Math.imul(exhibit.seed * 64 + exhibit.main, 2654435761) ^ Math.imul(3, 0x9e3779b1);
    for (const { id, side, result } of exhibit.extra) {
      const { intent } = options.find(o => o.id === id);
      const sample = run(rehearse(session, balanced.intent, intent, exhibit.trial.rounds, random));
      assert.deepEqual(sample.own, exhibit.trial.own);
      assert.deepEqual(sample.other, side);
      assert.deepEqual(run(finishHand(session, intent)), result);
    }
  }
});

test('說明文字：數字都出自當時的報告，標題與提示不透露結局', () => {
  for (const { exhibit: { seed, title, look, lesson }, main } of records) {
    const { report: { options, opponents } } = main.decision, { available } = main.observation;
    const rates = new Set(options.flatMap(o => [percent(o.winRate), percent(o.dealIn)])), counts = new Set([available, ...options.map(o => o.improving), ...options.flatMap(a => options.map(b => Math.abs(a.improving - b.improving)))]);
    for (const [rate] of lesson.matchAll(/\d+\.\d%/g)) assert.ok(rates.has(rate), `種子 ${seed}：${rate}`);
    for (const [, n] of `${look}${lesson}`.matchAll(/(\d+) 張/g)) assert.ok(counts.has(Number(n)), `種子 ${seed}：${n} 張`);
    assert.ok(opponents.length === 3); assert.doesNotMatch(title + look, /自摸|放槍|流局|先胡|這局|後來/);
  }
});
