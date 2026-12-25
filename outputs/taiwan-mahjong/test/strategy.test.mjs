import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, createGame, discardBan, getObservation, legalActions } from '../dist/engine.js';
import { isWinningHand, winningTiles } from '../dist/hand.js';
import { evaluateHand, settlePayments } from '../dist/scoring.js';
import { KINDS, isFlower, kindOf, seatWind } from '../dist/tiles.js';
import { breakEvenDealIn, capRetreats, evaluateStrategy, oppTaiFeatures, payment, readTable, stateFeatures, tenpaiFeatures, waitFeatures } from '../dist/strategy.js';
import { chooseBalanced } from '../dist/strategy-policy.js';
import { WEIGHTS } from '../dist/strategy-weights.js';
import { action, choose, discard, fixture, kinds, resolve, run, step, W02, WIN } from './fixtures.mjs';

// 正式係數會重新擬合，所以這裡不比對任何模型輸出值；要固定行為時用這份手寫係數。
const W = {
  tenpai: [-2, 0.5, 1, 1.5, 2, 1, 0, 0],
  waitHonor: [-2, -0.5, 0.5, -0.5, 0.5, -0.5],
  waitSuited: [-2.5, 0.5, -0.3, 0.5, 0.3, 0.4, -0.2, -0.5, -0.5, 0.1, 0.5, 0.3, -0.5],
  oppTai: [1, 0.5, 1, 1, 1, 2, 1, 1],
  win: [0.5, -0.5, -1.5, -2.5, -3.5].map(base => [base, 0.5, 0.3, -0.4, 0.1, -0.3, 0.05, -0.1, 0.1, 0, 0, 0, 0]),
  laterDealIn: [-2, 0.3, 0.2, 0, -0.3, -0.2, 0.1, 0, 0, 0, -0.05, 0.1, 0, 0, 0, 0, 0, 0],
  oppSelfDraw: [-2.2, 0.2, 0.2, 0, -0.1, 0, -0.1, 0, 0, 0, -0.05, -0.05, 0, 0, 0, 0, 0, 0],
  ownTai: [1, 1, 1, 0.5, 1, 3, 0.5, 0.1, 1, 2], selfDrawShare: [0.2, 0.4],
};
const patch = (key, at, delta) => ({ ...W, [key]: W[key].map((v, i) => i === at ? v + delta : v) });
const near = (a, b, message, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b)), `${message ?? ''} ${a} ≠ ${b}`);
const freeze = v => { if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); } return v; };
const rng = seed => { let x = (Math.imul(seed, 2654435761) >>> 0) || 1; return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; };
const report = (state, seat = 0, weights = W) => evaluateStrategy(getObservation(state, seat), weights);
const optionOf = (r, kind) => { const x = r.options.find(x => x.kind === kind); assert.ok(x, `缺少候選 ${kind}`); return x; };
function assertFinite(value, path = 'report') {
  if (typeof value === 'number') assert.ok(Number.isFinite(value), `${path} = ${value}`);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) assertFinite(v, `${path}.${k}`);
}

/** 規則真值：這一家此刻能不能用別人的捨牌一般胡（含過水）。 */
const canRon = (p, kind) => !p.restrictions.passedWin && isWinningHand([...p.concealed.map(kindOf), kind], p.melds);
/** 引擎真值：真的把牌打出去，看這一家有沒有拿到「胡」。 */
function engineOffersRon(state, from, kind, target) {
  const tileId = state.players[from].concealed.find(t => kindOf(t) === kind);
  const r = applyAction(state, action(state, from, { type: 'DISCARD', tileId }));
  assert.equal(r.ok, true, r.error);
  return r.state.pending?.options[target]?.some(a => a.type === 'WIN') ?? false;
}

// ── 真實引擎牌局語料：便宜的打法，刻意常叫牌、常放棄胡牌，讓副露、過水、開槓都出現。 ──
function cheapPolicy(o, random) {
  const legal = o.legalActions, win = legal.find(a => a.type === 'WIN');
  if (win && random() < 0.6) return win;
  const kong = legal.find(a => a.type.startsWith('KAN'));
  if (kong && random() < 0.6) return kong;
  const calls = legal.filter(a => a.type === 'CHI' || a.type === 'PON');
  if (calls.length && random() < 0.45) return calls[Math.floor(random() * calls.length)];
  const pass = legal.find(a => a.type === 'PASS');
  if (pass) return pass;
  const hand = o.self.concealed.map(kindOf), n = new Map();
  hand.forEach(k => n.set(k, (n.get(k) ?? 0) + 1));
  const beside = (k, d) => k[1] === 'z' ? 0 : n.get(`${+k[0] + d}${k[1]}`) ?? 0;
  const worth = k => (n.get(k) - 1) * 3 + (beside(k, 1) + beside(k, -1)) * 2 + beside(k, 2) + beside(k, -2) + random() * 0.5;
  const discards = legal.filter(a => a.type === 'DISCARD').map(a => ({ a, v: worth(kindOf(a.tileId)) })).sort((x, y) => x.v - y.v);
  // 進入後段才查聽牌，省時間又能讓三家真的在等牌。
  if (o.available < 44) for (const { a } of discards.slice(0, 3)) {
    if (winningTiles(o.self.concealed.filter(t => t !== a.tileId).map(kindOf), o.self.melds).length) return a;
  }
  return discards[0].a;
}
function playHand(seed, visit, policy = cheapPolicy) {
  const random = rng(seed);
  let s = createGame({ seed, dealer: seed % 4, matchId: `strategy-${seed}` });
  for (let n = 0; s.phase !== 'handResult'; n++) {
    assert.ok(n < 3000, `牌局卡住 seed=${seed}`);
    let actor = 'engine', intent = legalActions(s, 'engine')[0];
    if (!intent) {
      actor = [0, 1, 2, 3].find(x => legalActions(s, x).length);
      assert.notEqual(actor, undefined, `沒有可行動的人 seed=${seed}`);
      const o = getObservation(s, actor);
      visit?.(s, actor, o);
      intent = policy(o, random);
    }
    const r = applyAction(s, action(s, actor, intent));
    assert.equal(r.ok, true, `seed=${seed} ${JSON.stringify(intent)} ${r.error}`);
    s = r.state;
  }
  return s;
}

const HANDS = 60;
let corpusCache;
function corpus() {
  if (corpusCache) return corpusCache;
  const seen = { proofs: 0, passed: 0, exhausted: 0, againstWaiting: 0, neverDiscarded: 0, afterCall: 0, passedWin: 0, openingFlowers: 0, midFlowers: 0, sameTurnCall: 0, fiveMelds: 0, ownDiscardWins: 0, engineChecks: 0 };
  const states = [], claims = [], violations = [];
  for (let seed = 1; seed <= HANDS; seed++) {
    let turn = 0; const waitCache = new Map(); // 手牌沒變就不重算聽口
    playHand(seed, (s, seat, o) => {
      if (o.phase === 'awaitClaims' && o.legalActions.some(a => a.type === 'CHI' || a.type === 'PON') && claims.length < 60 && (seed + s.version) % 3 === 0) claims.push({ state: s, seat });
      if (o.phase !== 'awaitDiscard') return;
      if (turn++ % 13 === seed % 13) states.push({ state: s, seat });
      const table = readTable(o), own = [...new Set(o.self.concealed.map(kindOf))];
      const discardable = new Set(o.legalActions.flatMap(a => a.type === 'DISCARD' ? [kindOf(a.tileId)] : []));
      for (const r of table.reads) {
        const p = s.players[r.seat], key = `${r.seat}:${p.concealed}:${p.melds.length}`;
        if (!waitCache.has(key)) waitCache.set(key, new Set(winningTiles(p.concealed.map(kindOf), p.melds)));
        const waits = waitCache.get(key);
        for (const k of own) {
          const proof = table.proof(r, k);
          if (!proof) { if (r.discarded.has(k) && waits.has(k) && !p.restrictions.passedWin) seen.ownDiscardWins++; continue; }
          seen.proofs++; seen[proof]++;
          seen.againstWaiting += waits.size > 0; seen.neverDiscarded += r.own.length === 0;
          seen.afterCall += p.melds.some(m => m.fromSeat !== null); seen.passedWin += p.restrictions.passedWin && waits.has(k);
          seen.openingFlowers += r.own.length === 0 && p.flowers.length > 0; seen.midFlowers += r.own.length > 0 && p.flowers.length > 0;
          seen.sameTurnCall += s.drawContext.source === 'claim'; seen.fiveMelds += r.melds === 5;
          if (canRon(p, k)) violations.push(`seed=${seed} v=${s.version} 出牌者${seat} 對象${r.seat} ${k} ${proof}`);
          // 對方真的在等牌時，再用引擎把牌打出去核對一次。
          if (waits.size && discardable.has(k) && seen.engineChecks < 300) {
            seen.engineChecks++;
            if (engineOffersRon(s, seat, k, r.seat)) violations.push(`引擎 seed=${seed} v=${s.version} 出牌者${seat} 對象${r.seat} ${k} ${proof}`);
          }
        }
      }
    });
  }
  return corpusCache = { seen, states, claims, violations };
}

// ── 1. 公平性 ──
/** 公開資訊不變，把他家暗手、暗槓牌種、牌牆順序、種子與他家的隱藏限制全部換掉。 */
function reshuffleHidden(state, seat, seed) {
  const s = structuredClone(state), random = rng(seed), others = [0, 1, 2, 3].filter(x => x !== seat);
  const kongs = others.flatMap(x => s.players[x].melds.filter(m => m.kind === 'concealedKong'));
  const pool = [...others.flatMap(x => s.players[x].concealed), ...kongs.flatMap(m => m.tiles), ...s.wall.order.slice(s.wall.head, s.wall.tail + 1)];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const take = test => pool.splice(pool.findIndex(test), 1)[0];
  for (const m of kongs) {
    const whole = KINDS.filter(k => pool.filter(t => kindOf(t) === k).length === 4), kind = whole[Math.floor(random() * whole.length)];
    m.tiles = m.tiles.map(() => take(t => kindOf(t) === kind));
  }
  for (const x of others) {
    s.players[x].concealed = s.players[x].concealed.map(() => take(t => !isFlower(t)));
    s.players[x].restrictions.passedWin = !s.players[x].restrictions.passedWin;
    s.players[x].restrictions.passedPon = ['5z'];
  }
  s.wall.order.splice(s.wall.head, pool.length, ...pool);
  s.wallRandom = 1 + seed;
  if (s.pending?.options) s.pending.options = { [seat]: s.pending.options[seat] };
  return s;
}
const visibleTiles = o => new Set([...o.self.concealed, ...o.self.flowers, ...o.players.flatMap(p => [...p.flowers, ...p.discardHistory.map(d => d.tileId), ...p.melds.flatMap(m => m.tiles ?? [])]), ...(o.lastDiscard ? [o.lastDiscard.tileId] : [])]);

test('公平性：只換他家暗手、牌牆、種子與隱藏限制，報告逐欄相同，也不外洩看不到的牌', () => {
  const { states, claims } = corpus();
  let different = 0;
  for (const [i, { state, seat }] of [...states.slice(0, 40), ...claims.slice(0, 15)].entries()) {
    const other = reshuffleHidden(state, seat, i + 1);
    different += JSON.stringify(other.players.filter((_, x) => x !== seat).map(p => p.concealed)) !== JSON.stringify(state.players.filter((_, x) => x !== seat).map(p => p.concealed));
    const o = getObservation(state, seat), before = JSON.stringify(o), a = evaluateStrategy(o, W);
    assert.equal(JSON.stringify(o), before, '輸入被改動');
    assert.ok(a);
    assert.deepEqual(evaluateStrategy(getObservation(other, seat), W), a);
    const visible = visibleTiles(o), text = JSON.stringify(a);
    for (const id of text.match(/[1-9][mpsz]#[0-3]|f[1-8]#0/g) ?? []) assert.ok(visible.has(id), `外洩 ${id}`);
  }
  assert.ok(different > 40, '對照組必須真的換過暗手');
});

test('公平性：他家暗槓換牌種，報告相同；深度凍結的輸入可用', () => {
  const build = tiles => fixture({ hands: { 0: '123m 456m 789m 1122p 3z 4z 5z 6z' }, melds: { 1: [{ kind: 'concealedKong', tiles }] } });
  const a = build('9999s'), b = build('8888p');
  const x = freeze(getObservation(a, 0)), y = freeze(getObservation(b, 0));
  assert.notDeepEqual(a.players[1].melds, b.players[1].melds);
  assert.deepEqual(x.players, y.players);
  assert.deepEqual(evaluateStrategy(x, W), evaluateStrategy(y, W));
  assert.deepEqual(evaluateStrategy(x), evaluateStrategy(y));
  assert.equal(JSON.stringify(evaluateStrategy(x, W)).includes('9s#'), false);
});

// ── 2. 硬安全證明 ──
test(`硬安全：真實引擎 ${HANDS} 局，每張 proven 牌此刻都不能被該家放槍胡`, () => {
  const { seen, violations } = corpus();
  assert.deepEqual(violations.slice(0, 5), []);
  // 沒有走到的邊界不能當成已驗證。
  for (const key of ['passed', 'exhausted', 'neverDiscarded', 'openingFlowers', 'midFlowers', 'afterCall', 'sameTurnCall', 'passedWin']) assert.ok(seen[key] > 0, `語料沒有走到 ${key}`);
  assert.ok(seen.againstWaiting > 300, `對方聽牌時的核對太少 ${seen.againstWaiting}`);
  assert.ok(seen.engineChecks > 100, `引擎核對太少 ${seen.engineChecks}`);
  assert.ok(seen.ownDiscardWins > 0, '語料應出現「他自己打過、現在卻能胡」的反例');
});

test('硬安全：放過同種牌後此刻安全（他還沒打過牌、過水），等他再打過一張就失效', () => {
  let s = fixture({ turn: 3, hands: { 0: '2m 9m 1234567z 147p 147s 5m', 1: W02, 3: '2m' }, head: '9s 9p 8p 6s 3p' });
  s = resolve(discard(s, 3, '2m')); // 1 號聽 2、5 萬，放棄胡 → 過水
  assert.equal(s.players[1].restrictions.passedWin, true);
  s = run(s, 'engine', 'DRAW');
  let r = report(s), risk = k => optionOf(r, k).risks.find(x => x.seat === 1);
  assert.equal(r.opponents.find(p => p.seat === 1).discards, 0);
  assert.deepEqual([risk('2m').proven, risk('2m').tag, risk('2m').dealIn], [true, 'passed', 0]);
  assert.equal(engineOffersRon(s, 0, '2m', 1), false);
  assert.equal(risk('5m').proven, false, '沒有被放過的聽口不能宣稱安全');
  s = resolve(discard(s, 0, '9s'));
  for (const [seat, kind] of [[1, '9p'], [2, '8p'], [3, '6s']]) s = resolve(discard(run(s, 'engine', 'DRAW'), seat, kind));
  s = run(s, 'engine', 'DRAW'); r = report(s);
  assert.equal(risk('2m').proven, false, '他打過新的一張後，舊的放過不再算數');
  assert.equal(engineOffersRon(s, 0, '2m', 1), true);
});

test('硬安全：對方碰牌換張後，先前放過的牌重新變危險', () => {
  let s = fixture({ turn: 2, hands: { 0: '99s 2m 147p 14s 123456z 9p 9m', 1: '34m 456p 234p 345s 11z 77z 9s', 2: '2m', 3: '7z' }, head: '8p' });
  s = run(resolve(discard(s, 2, '2m')), 'engine', 'DRAW');
  const seat1 = o => readTable(o).reads.find(r => r.seat === 1);
  const before = getObservation(s, 3);
  assert.equal(readTable(before).proof(seat1(before), '2m'), 'passed');
  s = resolve(discard(s, 3, '7z'), { 1: 'PON' });
  s = resolve(discard(s, 1, '9s'), { 0: 'PON' });
  assert.deepEqual([s.phase, s.turn], ['awaitDiscard', 0]);
  const risks = optionOf(report(s), '2m').risks;
  assert.deepEqual(risks.map(x => x.proven), [false, false, false]);
  assert.equal(risks.find(x => x.seat === 2).tag, 'ownDiscard');
  assert.equal(engineOffersRon(s, 0, '2m', 1), true);
});

test('本桌規沒有振聽：他自己打過的牌仍可能放槍，只能標 ownDiscard', () => {
  const s = fixture({ hands: { 0: '2m 147p 147s 1234567z 9m 9p 9s', 1: W02 }, restrictions: { 1: { lastDiscard: '2m' } } });
  const risk = optionOf(report(s), '2m').risks.find(x => x.seat === 1);
  assert.deepEqual([risk.proven, risk.tag], [false, 'ownDiscard']);
  assert.ok(risk.dealIn > 0);
  assert.equal(engineOffersRon(s, 0, '2m', 1), true);
});

test('硬安全：五組已公開只剩單吊，第四張即安全；同一張對其他家仍可能中洞', () => {
  const s = fixture({
    hands: { 0: '5s 1z 147p 14m 234567z 9m 9p 9s 8m', 1: '1z', 3: '46s 789m 789p 123s 777z 22z' },
    melds: { 1: ['123m', '456m', '123p', '456p', '789s'].map(tiles => ({ kind: 'chi', tiles })), 2: [{ tiles: '555s' }] },
    restrictions: { 1: { lastDiscard: '8s' }, 2: { lastDiscard: '9p' }, 3: { lastDiscard: '9m' } }, // 都在 5 索出現之後又打過牌
  });
  const r = report(s), five = optionOf(r, '5s').risks, honor = optionOf(r, '1z').risks;
  assert.deepEqual(five.map(x => [x.seat, x.proven]), [[1, true], [2, false], [3, false]]);
  assert.equal(five[0].tag, 'exhausted');
  assert.equal(engineOffersRon(s, 0, '5s', 1), false);
  assert.equal(engineOffersRon(s, 0, '5s', 3), true);
  assert.equal(honor[0].proven, false);
  assert.equal(engineOffersRon(s, 0, '1z', 1), true);
});

// ── 3. 恆等式與範圍 ──
function assertReport(r, o) {
  assertFinite(r);
  assert.equal(r.turnsLeft, o.available / 4);
  assert.deepEqual(r.opponents.map(p => p.seat), [0, 1, 2, 3].filter(x => x !== o.seat));
  for (const p of r.opponents) {
    assert.ok(p.tenpai >= 0 && p.tenpai <= 1 && p.tai >= 0);
    assert.equal(p.dealer, p.seat === o.dealer); assert.equal(p.melds, o.players[p.seat].melds.length); assert.equal(p.discards, o.players[p.seat].discardHistory.length);
    near(p.payment, 30 + 10 * (p.tai + (p.seat === o.dealer || o.seat === o.dealer ? 1 + 2 * o.streak : 0)), 'payment');
    assert.ok(p.selfDrawPayment >= 30);
    if (p.melds === 5) assert.equal(p.tenpai, 1);
  }
  assert.equal(new Set(r.options.map(x => x.id)).size, r.options.length, 'id 重複');
  for (const x of r.options) {
    for (const key of ['winRate', 'dealIn', 'laterDealIn', 'oppSelfDraw']) assert.ok(x[key] >= 0 && x[key] <= 1, `${key} ${x[key]}`);
    assert.ok(x.winRate + x.laterDealIn + x.oppSelfDraw <= 1 + 1e-12);
    assert.ok(x.winPoints >= 30 && x.winTai >= 0);
    near(x.attack, (1 - x.dealIn) * x.winRate * x.winPoints, 'attack');
    near(x.defense, x.dealIn * x.dealInLoss + (1 - x.dealIn) * (x.laterDealIn * x.laterLoss + x.oppSelfDraw * x.oppSelfDrawLoss), 'defense');
    near(x.net, x.attack - x.defense, 'net');
    assert.ok(o.legalActions.some(a => JSON.stringify(a) === JSON.stringify(x.intent)), '不是引擎認可的動作');
    assert.ok(Number.isInteger(x.safeLeft) && x.safeLeft >= 0 && x.safeLeft <= o.self.concealed.length);
    if (x.kind === null) { assert.deepEqual(x.risks, []); assert.equal(x.dealIn, 0); continue; }
    assert.deepEqual(x.risks.map(k => k.seat), r.opponents.map(p => p.seat));
    x.risks.forEach((k, i) => {
      assert.ok(k.wait >= 0 && k.wait <= 1); near(k.dealIn, r.opponents[i].tenpai * k.wait);
      assert.equal(k.proven, k.tag === 'passed' || k.tag === 'exhausted');
      if (k.proven) assert.equal(k.dealIn, 0);
    });
    near(x.dealIn, 1 - x.risks.reduce((n, k) => n * (1 - k.dealIn), 1), 'dealIn');
    if (x.risks.every(k => k.proven)) assert.equal(x.dealIn, 0);
    // R07：同一張多家能胡時只由離出牌者最近的胡，逐家展開互斥事件核對賠分。
    let missed = 1, cost = 0;
    for (let step = 1; step < 4; step++) { const i = r.opponents.findIndex(p => p.seat === (o.seat + step) % 4); cost += missed * x.risks[i].dealIn * r.opponents[i].payment; missed *= 1 - x.risks[i].dealIn; }
    near(x.dealIn * x.dealInLoss, cost, '放槍賠分');
  }
  for (let i = 1; i < r.options.length; i++) assert.ok(r.options[i - 1].net >= r.options[i].net, '排序');
  assert.equal(r.balanced, r.options[0]);
  assert.ok(r.options.includes(r.attacker) && r.options.includes(r.defender));
  assert.equal(r.attacker.winRate * r.attacker.winPoints, Math.max(...r.options.map(x => x.winRate * x.winPoints)));
  const lowest = Math.min(...r.options.map(x => x.dealIn));
  assert.ok(r.defender.dealIn <= lowest + 1e-9);
  assert.ok(r.options.every(x => x.dealIn > lowest + 1e-9 || r.defender.defense <= x.defense + 1e-9), 'defender 同放槍率時須取防守成本最低');
  const best = r.attacker.winRate * r.attacker.winPoints, kept = best ? r.balanced.winRate * r.balanced.winPoints / best : 0;
  near(r.attackKept, kept, 'attackKept');
  const same = r.balanced === r.attacker && r.balanced === r.defender && best > 0;
  assert.equal(r.stance, same ? 'aligned' : kept >= 0.95 ? 'attack' : kept >= 0.5 ? 'balance' : 'defend');
}

test('恆等式與範圍：真實局面的每個候選都對得起來，手寫與正式係數皆然', () => {
  const { states } = corpus();
  assert.ok(states.length > 100);
  for (const { state, seat } of states) {
    const o = getObservation(state, seat), legal = [...new Set(o.legalActions.flatMap(a => a.type === 'DISCARD' ? [kindOf(a.tileId)] : []))].sort();
    for (const weights of [W, WEIGHTS]) {
      const r = evaluateStrategy(o, weights);
      assertReport(r, o);
      assert.deepEqual(r.options.map(x => x.kind).sort(), legal, '合法捨牌種須恰好各出現一次');
      for (const x of r.options) assert.equal(kindOf(x.intent.tileId), x.kind);
    }
  }
});

test('機率總和超過 1 時只壓縮失分事件，不改胡牌率', () => {
  const s = fixture({ hands: { 0: [...W02, '7z'] } });
  const heavy = { ...W, laterDealIn: [3, ...Array(17).fill(0)], oppSelfDraw: [1, ...Array(17).fill(0)] };
  const a = report(s), b = report(s, 0, heavy);
  assertReport(b, getObservation(s, 0));
  for (const x of b.options) {
    assert.equal(x.winRate, a.options.find(y => y.id === x.id).winRate);
    // 先壓縮、後套退一步的上限；被上限修掉的胡牌率留給流局，所以只有沒被修過的總和剛好是 1。
    const full = 1 / (1 + Math.exp(-x.state.win.reduce((n, v, i) => n + v * W.win[x.state.bucket][i], 0)));
    if (x.winRate > full - 1e-9) near(x.winRate + x.laterDealIn + x.oppSelfDraw, 1);
    near(x.laterDealIn / x.oppSelfDraw, (1 / (1 + Math.exp(-3))) / (1 / (1 + Math.exp(-1))));
  }
});

test('單調性：對手更可能聽牌、牌更大，或自己更容易胡，數字往對的方向走', () => {
  const s = fixture({ hands: { 0: [...W02, '7z'] }, melds: { 1: [{ tiles: '999m' }, { tiles: '666z' }] } });
  const o = getObservation(s, 0), base = evaluateStrategy(o, W), by = (r, x) => r.options.find(y => y.id === x.id);
  const threat = evaluateStrategy(o, patch('tenpai', 0, 1)), big = evaluateStrategy(o, patch('oppTai', 0, 3));
  const easy = evaluateStrategy(o, { ...W, win: W.win.map(row => [row[0] + 0.5, ...row.slice(1)]) });
  for (const x of base.options) {
    const t = by(threat, x), g = by(big, x), e = by(easy, x);
    if (x.risks.some(k => !k.proven)) assert.ok(t.dealIn > x.dealIn); else assert.equal(t.dealIn, 0);
    if (x.dealIn) near(g.dealInLoss, x.dealInLoss + 30, '多 3 台＝多 30 分');
    near(g.laterLoss, x.laterLoss + 30); near(g.oppSelfDrawLoss, x.oppSelfDrawLoss + 30); assert.equal(g.attack, x.attack); assert.ok(g.net < x.net);
    assert.ok(e.winRate >= x.winRate && e.attack >= x.attack);
  }
  const riskier = by(evaluateStrategy(o, patch('waitHonor', 0, 1)), optionOf(base, '7z'));
  assert.ok(riskier.dealIn > optionOf(base, '7z').dealIn);
});

// ── 4. 計分真值 ──
test('payment() 與 settlePayments 單筆逐一相同', () => {
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) if (a !== b) for (let dealer = 0; dealer < 4; dealer++) for (const streak of [0, 1, 4]) for (const tai of [0, 1, 7, 24]) {
    const delta = settlePayments(a, [b], tai, dealer, streak);
    assert.equal(payment(tai, a, b, dealer, streak), delta[a]);
    assert.equal(payment(tai, a, b, dealer, streak), -delta[b]);
  }
});

test('聽牌的胡牌分：手算真值（門清 1 台、門清一摸三 3 台、莊連只加相關那筆）', () => {
  const at = options => optionOf(report(fixture({ hands: { 0: [...W02, '7z'] }, ...options })), '7z');
  // 自己是莊、連 2：每筆 +5 台。榮胡 90；自摸三家各 110。門清自摸占比 W=0.4。
  const dealer = at({ dealer: 0, streak: 2 });
  assert.deepEqual([dealer.shanten, dealer.improving, dealer.closed], [0, 8, true]);
  near(dealer.winTai, 0.6 * 1 + 0.4 * 3); near(dealer.winPoints, 0.6 * 90 + 0.4 * 330);
  // 1 號是莊、連 1：只有他那筆 +3 台。榮胡平均 (70+40+40)/3；自摸 90+60+60。
  const other = at({ dealer: 1, streak: 1 });
  near(other.winTai, 1.8); near(other.winPoints, 0.6 * 50 + 0.4 * 210);
  // 春（東家正花）再 +1 台。
  const flower = at({ dealer: 0, streak: 0, flowers: { 0: 'f1 f2' } });
  near(flower.winTai, 2.8); near(flower.winPoints, 0.6 * (30 + 10 * 3) + 0.4 * 3 * (30 + 10 * 5));
});

test('聽牌的胡牌分：多種牌型 × 莊位 × 連莊 × 花牌，與 evaluateHand＋settlePayments 逐張加權一致', () => {
  const chi = tiles => ({ kind: 'chi', tiles }), cases = [
    { hands: { 0: [...W02, '7z'] }, out: '7z' },
    { hands: { 0: '34m 456p 234p 345s 789s 99p 7z' }, out: '7z' }, // 無字：榮胡另有平胡
    { hands: { 0: '1112223334445m 567p 7z' }, out: '7z' },
    { hands: { 0: '34m 456p 234p 11z 7z' }, melds: { 0: [chi('345s'), { tiles: '555z' }] }, out: '7z' },
    { hands: { 0: '1z 7z' }, melds: { 0: [chi('123m'), chi('456m'), chi('123p'), chi('456p'), chi('789s')] }, out: '7z' },
    { hands: { 0: '34m 456p 234p 789s 11z 7z' }, melds: { 0: [{ kind: 'concealedKong', tiles: '6666z' }] }, out: '7z' },
  ];
  for (const { out, ...options } of cases) for (const dealer of [0, 2]) for (const streak of [0, 3]) for (const flowers of [{}, { 0: 'f1 f3' }, { 0: 'f5 f6 f7 f8' }]) {
    const s = fixture({ ...options, dealer, streak, flowers }), o = getObservation(s, 0), x = optionOf(evaluateStrategy(o, W), out);
    assert.equal(x.shanten, 0);
    const hand = o.self.concealed.map(kindOf); hand.splice(hand.indexOf(out), 1);
    const seen = [...visibleTiles(o)].map(kindOf), others = [1, 2, 3], share = W.selfDrawShare[+o.self.melds.every(m => m.kind === 'concealedKong')];
    let total = 0, tai = 0, points = 0;
    for (const kind of winningTiles(hand, o.self.melds)) {
      const left = 4 - seen.filter(k => k === kind).length; if (!left) continue;
      const input = { concealed: [...hand, kind], winningTile: kind, melds: o.self.melds, flowers: o.self.flowers.map(kindOf), seatWind: seatWind(0, dealer), roundWind: '1z' };
      const ron = evaluateHand({ ...input, source: 'ron' }).tai, self = evaluateHand({ ...input, source: 'selfDraw' }).tai;
      total += left; tai += left * ((1 - share) * ron + share * self);
      points += left * ((1 - share) * others.reduce((n, p) => n + settlePayments(0, [p], ron, dealer, streak)[0], 0) / 3 + share * settlePayments(0, others, self, dealer, streak)[0]);
    }
    assert.equal(x.improving, total);
    near(x.winTai, tai / total, 'winTai'); near(x.winPoints, points / total, 'winPoints');
  }
});

// ── 5. 吃碰 ──
test('吃碰：過、碰、兩種吃各一個候選；後打牌遵守禁打；動作可直接交給引擎', () => {
  const s = discard(fixture({ turn: 3, hands: { 0: '22m 134m 147p 147s 12345z', 3: '2m' } }), 3, '2m'), o = getObservation(s, 0), r = evaluateStrategy(o, W);
  assertReport(r, o);
  assert.deepEqual(r.options.map(x => x.type).sort(), ['CHI', 'CHI', 'PASS', 'PON']);
  const ban = x => x.type === 'CHI' ? discardBan(x.intent.ownTiles, o.lastDiscard.tileId) : ['2m'];
  for (const x of r.options) {
    step(s, 0, x.intent);
    if (x.type !== 'PASS') { assert.ok(!ban(x).includes(x.kind)); assert.equal(x.closed, false); }
  }
  const three = r.options.find(x => x.type === 'CHI' && x.intent.ownTiles.map(kindOf).includes('4m'));
  assert.deepEqual(ban(three).sort(), ['2m', '5m']);
});

test('吃碰：「過」的係數只改變過，「亮出組數」的係數只改變吃碰；少了這兩項會高估吃碰', () => {
  const s = discard(fixture({ turn: 3, hands: { 0: '22m 134m 147p 147s 12345z', 3: '2m' } }), 3, '2m'), o = getObservation(s, 0);
  const rates = (at, by) => new Map(evaluateStrategy(o, { ...W, win: W.win.map(row => row.map((x, i) => i === at ? x + by : x)) }).options.map(x => [x.type + x.id, x.winRate])), base = rates(0, 0);
  for (const [at, by, hit] of [[6, 0.5, k => k.startsWith('PASS')], [7, -0.5, k => !k.startsWith('PASS')]]) for (const [k, x] of rates(at, by)) if (base.has(k)) assert.equal(Math.sign(+(x - base.get(k)).toFixed(9)), hit(k) ? Math.sign(by) : 0, `${at} ${k}`);
});

test('退一步的上限：追上更近的打法才修到少 3 分，最多扣 0.45；差得遠、比較安全、真的好很多的都照原始勝算', () => {
  const make = (shanten, winRate, dealIn) => { const winPoints = 80, attack = (1 - dealIn) * winRate * winPoints; return { shanten, winRate, winPoints, dealIn, attack, defense: 15, net: attack - 15 }; };
  const logit = p => Math.log(p / (1 - p)), after = (...list) => { capRetreats(list); return list; };
  for (const [name, far, test] of [
    ['追上', make(2, 0.26, 0.02), x => near(x.attack, make(1, 0.25, 0.02).attack - 3)],
    ['差得遠', make(2, 0.2, 0.02), x => assert.equal(x.winRate, 0.2)],
    ['比較安全', make(2, 0.26, 0), x => assert.equal(x.winRate, 0.26)],
    ['好很多', make(2, 0.6, 0.02), x => near(x.winRate, 1 / (1 + Math.exp(0.45 - logit(0.6))))],
    ['沒勝算', make(2, 0, 0.02), x => assert.equal(x.winRate, 0)],
  ]) { const [x, y] = after(far, make(1, 0.25, 0.02)); test(x); assert.equal(y.winRate, 0.25, name); near(x.attack, (1 - x.dealIn) * x.winRate * x.winPoints, name); near(x.net, x.attack - x.defense, name); }
  assert.equal(after(make(1, 0.25, 0.02), make(1, 0.24, 0.02))[1].winRate, 0.24); // 一樣近的互不影響
  let hit = 0; // 真實牌局：修過之後，沒有比較安全的退一步若還排在前面，一定已經扣滿。
  for (const seed of [901, 902, 903]) playHand(seed, null, o => {
    const r = evaluateStrategy(o, WEIGHTS);
    if (r && o.phase === 'awaitDiscard') { assertReport(r, o); for (const x of r.options) { const full = 1 / (1 + Math.exp(-x.state.win.reduce((n, v, i) => n + v * WEIGHTS.win[x.state.bucket][i], 0))); if (x.winRate && x.winRate < full - 1e-9) { hit++; assert.ok(r.options.some(y => y.shanten < x.shanten && y.dealIn < x.dealIn + 0.01)); assert.ok(logit(full) - logit(x.winRate) <= 0.45 + 1e-9); } } }
    return chooseBalanced(o, WEIGHTS, r);
  });
  assert.ok(hit > 0);
});

test('吃碰：叫牌當下算的數字，等於真的叫成後站在出牌點重算的最佳值；過不含立即放槍', () => {
  const { claims } = corpus(); let compared = 0;
  assert.ok(claims.length >= 30);
  for (const { state, seat } of claims) {
    const o = getObservation(state, seat), r = evaluateStrategy(o, W), calls = o.legalActions.filter(a => a.type === 'CHI' || a.type === 'PON');
    assertReport(r, o);
    assert.equal(r.options.length, calls.length + 1);
    assert.equal(r.options.filter(x => x.type === 'PASS').length, 1);
    for (const call of calls) {
      const x = r.options.find(y => JSON.stringify(y.intent) === JSON.stringify(call));
      assert.ok(x);
      let s = step(state, seat, call);
      for (let other = 0; other < 4; other++) if (legalActions(s, other).length) s = step(s, other, choose(s, other, 'PASS'));
      s = run(s, 'engine', 'RESOLVE');
      if (s.phase !== 'awaitDiscard' || s.turn !== seat) continue; // 先前已有人回應碰或胡
      const after = report(s, seat);
      assert.ok(!s.players[seat].restrictions.forbiddenDiscards.includes(x.kind));
      assert.deepEqual(after.options.map(y => y.kind).sort(), [...new Set(legalActions(s, seat).filter(a => a.type === 'DISCARD').map(a => kindOf(a.tileId)))].sort(), '禁打牌不可出現');
      near(after.balanced.net, x.net, '叫後最佳淨分');
      for (const key of ['shanten', 'improving', 'safeLeft']) assert.equal(optionOf(after, x.kind)[key], x[key], key);
      compared++;
    }
  }
  assert.ok(compared >= 25, `真的叫成的樣本太少 ${compared}`);
});

test('非決策點回傳 null：待摸、別人的回合、只能過或胡的回應、搶槓', () => {
  assert.equal(report(fixture({ phase: 'awaitDraw' })), null);
  assert.equal(report(fixture({ turn: 1 })), null);
  const ron = discard(fixture({ hands: { 0: '2m', 1: W02 } }), 0, '2m');
  const own = getObservation(ron, 1);
  if (!own.legalActions.some(a => a.type === 'CHI' || a.type === 'PON')) assert.equal(evaluateStrategy(own, W), null);
  let kong = fixture({ hands: { 0: '2m', 1: W02 }, melds: { 0: [{ tiles: '222m' }] } });
  kong = step(kong, 0, choose(kong, 0, 'KAN_ADDED'));
  assert.equal(report(kong, 1), null);
});

// ── 6. 放槍門檻 ──
test('breakEvenDealIn：站在門檻上，兩個選擇淨分相等；高於門檻就輸、低於就贏', () => {
  let checked = 0;
  const netAt = (x, p) => (1 - p) * (x.winRate * x.winPoints - x.laterDealIn * x.laterLoss - x.oppSelfDraw * x.oppSelfDrawLoss) - p * x.dealInLoss;
  for (const { state, seat } of corpus().states) {
    const r = report(state, seat);
    for (const x of r.options) {
      near(netAt(x, x.dealIn), x.net);
      const p = breakEvenDealIn(x, r.defender);
      if (p === null) { assert.ok(x === r.defender || !x.dealInLoss || x.dealIn >= 1); continue; }
      assert.ok(p >= 0 && p <= 1);
      if (p > 0 && p < 1) { near(netAt(x, p), r.defender.net, '門檻'); checked++; }
      if (Math.abs(x.dealIn - p) > 1e-9) assert.equal(x.net > r.defender.net, x.dealIn < p, '門檻與淨分排序必須一致');
    }
  }
  assert.ok(checked > 100);
});

test('breakEvenDealIn：單調，且沒有意義時為 null', () => {
  const x = { id: 'a', winRate: 0.4, winPoints: 100, laterDealIn: 0.1, oppSelfDraw: 0.1, laterLoss: 60, oppSelfDrawLoss: 60, dealIn: 0.1, dealInLoss: 60, net: 0 }, safe = { ...x, id: 'b', net: -5 };
  const p = breakEvenDealIn(x, safe);
  near(p, (40 - 12 + 5) / (40 - 12 + 60));
  assert.ok(breakEvenDealIn({ ...x, winRate: 0.5 }, safe) > p);
  assert.ok(breakEvenDealIn({ ...x, dealInLoss: 90 }, safe) < p);
  assert.ok(breakEvenDealIn(x, { ...safe, net: 5 }) < p);
  assert.equal(breakEvenDealIn(x, { ...safe, net: 1000 }), 0);
  assert.equal(breakEvenDealIn(x, x), null);
  assert.equal(breakEvenDealIn({ ...x, dealIn: 1 }, safe), null);
  assert.equal(breakEvenDealIn({ ...x, dealInLoss: 0 }, safe), null, '沒有放槍可能就沒有門檻');
  assert.equal(breakEvenDealIn({ ...x, winRate: 0, laterDealIn: 0.9, oppSelfDraw: 0.1, laterLoss: 80, dealInLoss: 60 }, safe), null);
});

// ── 7. chooseBalanced ──
test('chooseBalanced：自摸、放槍、搶槓有合法胡必胡', () => {
  const pick = (s, seat) => chooseBalanced(getObservation(s, seat));
  assert.deepEqual(pick(fixture({ hands: { 0: WIN } }), 0), { type: 'WIN', source: 'selfDraw' });
  assert.equal(pick(discard(fixture({ hands: { 0: '2m', 1: W02 } }), 0, '2m'), 1).source, 'ron');
  let kong = fixture({ hands: { 0: '2m', 1: W02 }, melds: { 0: [{ tiles: '222m' }] } });
  kong = step(kong, 0, choose(kong, 0, 'KAN_ADDED'));
  assert.equal(pick(kong, 1).source, 'robKong');
});

test('chooseBalanced：四家同打法整局走完，每一步合法、輸入凍結也能用；沒有係數時退回牌效打法', () => {
  for (const [seed, weights] of [[901, WEIGHTS], [902, WEIGHTS], [903, W], [904, null]]) {
    const end = playHand(seed, null, o => {
      const intent = chooseBalanced(freeze(o), weights);
      assert.ok(o.legalActions.some(a => JSON.stringify(a) === JSON.stringify(intent)));
      if (o.legalActions.some(a => a.type === 'WIN')) assert.equal(intent.type, 'WIN');
      return intent;
    });
    assert.equal(end.phase, 'handResult');
    assert.equal(end.settlement.delta.reduce((a, b) => a + b, 0), 0);
  }
});

// ── 8. 係數形狀 ──
test('係數檔：形狀與特徵長度一致，全是有限數；null 時沒有報告', () => {
  const s = fixture({ hands: { 0: [...W02, '7z'] }, melds: { 1: [{ tiles: '999m' }] } }), o = getObservation(s, 0), table = readTable(o), read = table.reads[0];
  const q = { shanten: 0, improving: 8, effectiveTiles: [{ kind: '1m', count: 4 }, { kind: '4m', count: 4 }] }, f = stateFeatures(o, kinds(W02), [], q, null, 1, 3, 10);
  assert.ok(WEIGHTS, '正式版必須帶係數');
  assert.deepEqual(Object.keys(WEIGHTS).sort(), Object.keys(W).sort());
  const lengths = { tenpai: tenpaiFeatures(read), waitHonor: waitFeatures(read, '1z', table.counts, table.live), waitSuited: waitFeatures(read, '5m', table.counts, table.live), oppTai: oppTaiFeatures(o, read, true), laterDealIn: f.risk, oppSelfDraw: f.risk, ownTai: [...f.tai, 0, 0] };
  for (const weights of [W, WEIGHTS]) {
    for (const [key, features] of Object.entries(lengths)) assert.equal(weights[key].length, features.length, key);
    assert.equal(weights.win.length, 5);
    for (const row of weights.win) assert.equal(row.length, f.win.length);
    assert.ok(weights.selfDrawShare.length === 2 && weights.selfDrawShare.every(v => v >= 0 && v <= 1));
    assertFinite(weights, 'weights');
  }
  assertFinite(f, 'features');
  assert.equal(evaluateStrategy(o, null), null);
});

test('係數長度不對直接丟 STRATEGY_WEIGHT_SHAPE，不默默算出錯的數字', () => {
  const o = getObservation(fixture({ hands: { 0: [...W02, '7z'] } }), 0);
  for (const key of ['tenpai', 'waitHonor', 'waitSuited', 'oppTai', 'laterDealIn', 'oppSelfDraw', 'ownTai']) {
    for (const bad of [W[key].slice(1), [...W[key], 0]]) assert.throws(() => evaluateStrategy(o, { ...W, [key]: bad }), /STRATEGY_WEIGHT_SHAPE/, key);
  }
  for (const bad of [{ win: W.win.map(row => row.slice(1)) }, { win: W.win.slice(1) }, { selfDrawShare: [0.2] }]) assert.throws(() => evaluateStrategy(o, { ...W, ...bad }), /STRATEGY_WEIGHT_SHAPE/);
});

// ── 9. 退化局面 ──
const fiveOpen = ['123m', '456m', '123p', '456p', '789s'].map(tiles => ({ kind: 'chi', tiles }));
/** 五副露單騎，兩張候選都已出盡：有效進牌 0。 */
function deadObservation() {
  const o = getObservation(fixture({ hands: { 0: '12z' }, melds: { 0: fiveOpen } }), 0);
  o.players[1].discardHistory.push(...[1, 2, 3].flatMap(n => [`1z#${n}`, `2z#${n}`]).map((tileId, i) => ({ tileId, eventSeq: 100 + i, claimedBy: null })));
  return o;
}
test('退化局面：牌牆見底、進牌 0、高向聽、五組公開都沒有 NaN／Infinity', () => {
  const far = '147m 147p 147s 1234567z 9m', cases = [];
  for (const available of [0, 1, 2, 3, 4]) for (const hand of [[...W02, '7z'], far]) cases.push(getObservation(fixture({ hands: { 0: hand }, available }), 0));
  cases.push(getObservation(fixture({ hands: { 0: '12z' }, melds: { 0: fiveOpen } }), 0), getObservation(fixture({ hands: { 0: far }, melds: { 1: fiveOpen } }), 0));
  cases.push(getObservation(fixture({ hands: { 0: '12z' }, melds: { 0: fiveOpen }, available: 0 }), 0), deadObservation());
  for (const o of cases) for (const weights of [W, WEIGHTS]) assertReport(evaluateStrategy(o, weights), o);
  assert.ok(evaluateStrategy(cases[1], W).options.some(x => x.shanten >= 5));
  assert.ok(evaluateStrategy(deadObservation(), W).options.every(x => x.improving === 0 && x.winRate === 0));
});

// ── 10. 曾經算錯的規則邊界（回歸） ──
test('尾盤規則真值：自己打完後剩 0 張即流局，之後不可能再有胡牌、放槍或他家自摸', () => {
  const o = getObservation(fixture({ hands: { 0: [...W02, '7z'] }, available: 0 }), 0);
  for (const x of evaluateStrategy(o, W).options) assert.deepEqual([x.winRate, x.laterDealIn, x.oppSelfDraw], [0, 0, 0], x.id);
});

test('尾盤規則真值：剩 3 張以下自己不會再摸牌（也不能吃碰），後續放槍 0、未聽牌胡牌率 0', () => {
  for (const available of [1, 2, 3]) for (const x of evaluateStrategy(getObservation(fixture({ hands: { 0: [...W02, '7z'] }, available }), 0), W).options) {
    assert.equal(x.laterDealIn, 0, `${available} ${x.id}`);
    if (x.shanten > 0) assert.equal(x.winRate, 0, `${available} ${x.id}`);
  }
});

test('同一張可能中兩家：賠分按最近者胡的順位算，不是平均', () => {
  // 1、3 號都五組公開單吊，都必聽；3 號是莊、連 2 莊，賠得多。打 7z 兩家各有 3／未見張數的機率。
  const o = getObservation(fixture({ hands: { 0: '147m 147p 147s 1234567z 9m' }, dealer: 3, streak: 2, melds: { 1: fiveOpen, 3: ['234m', '567m', '234p', '567p', '234s'].map(tiles => ({ kind: 'chi', tiles })) } }), 0);
  const calm = { ...W, tenpai: [-60, ...Array(7).fill(0)] }, x = optionOf(evaluateStrategy(o, calm), '7z'), [first, , last] = evaluateStrategy(o, calm).opponents;
  const p = 3 / readTable(o).counts.reduce((a, b) => a + b, 0);
  assert.equal(last.payment - first.payment, 50);
  near(x.dealIn, p + (1 - p) * p); near(x.dealInLoss, (p * first.payment + (1 - p) * p * last.payment) / (p + (1 - p) * p));
  assert.ok(x.dealInLoss < (first.payment + last.payment) / 2);
});

test('對手五組全公開只剩單吊，聽牌機率不可低於四組公開', () => {
  const tenpai = n => evaluateStrategy(getObservation(fixture({ hands: { 0: '147m 147p 147s 1234567z 9m' }, melds: { 1: fiveOpen.slice(0, n) } }), 0), WEIGHTS).opponents[0].tenpai;
  const [four, five] = [tenpai(4), tenpai(5)];
  assert.ok(five >= four, `五組 ${five} < 四組 ${four}`);
  assert.equal(five, 1);
});

test('對手五組全公開：聽口機率就是單吊張數比，不經回歸', () => {
  const o = getObservation(fixture({ hands: { 0: '147m 147p 147s 1234567z 9m' }, melds: { 1: fiveOpen } }), 0), { counts } = readTable(o);
  const unseen = counts.reduce((a, b) => a + b, 0), risk = optionOf(evaluateStrategy(o, WEIGHTS), '7z').risks[0];
  assert.equal(counts[KINDS.indexOf('7z')], 3);
  near(risk.wait, 3 / unseen); near(risk.dealIn, 3 / unseen);
});

test('過水中（或放棄眼前自摸）又打出仍在聽口內的牌，禁胡延續，胡牌率要比沒過水低；引擎同步核對', () => {
  const at = (options, offered) => {
    const s = fixture({ hands: { 0: [...W02, '2m'] }, ...options }), o = getObservation(s, 0);
    assert.equal(o.legalActions.some(a => a.type === 'WIN'), offered);
    return { rate: optionOf(evaluateStrategy(o, W), '2m').winRate, still: discard(s, 0, '2m').players[0].restrictions.passedWin };
  };
  const passed = at({ restrictions: { 0: { passedWin: true } } }, false), declined = at({}, true), free = at({ drawContext: { selfDrawForbidden: true } }, false);
  assert.deepEqual([passed.still, declined.still, free.still], [true, true, false]);
  assert.ok(passed.rate < free.rate, `${passed.rate} / ${free.rate}`);
  assert.equal(declined.rate, passed.rate);
});

test('放棄胡牌改選「過」會過水，胡牌率比沒有胡可放棄時低', () => {
  // 同一手牌聽 2、5 萬：他家打 2 萬可胡，選過就過水；引擎沒給胡（已過水）時也一樣算禁胡。
  const s = discard(fixture({ turn: 3, hands: { 0: W02, 3: '2m' } }), 3, '2m'), o = getObservation(s, 0);
  assert.ok(o.legalActions.some(a => a.type === 'WIN'));
  const pass = x => evaluateStrategy(x, W)?.options.find(y => y.type === 'PASS').winRate;
  const free = structuredClone(o); free.legalActions = free.legalActions.filter(a => a.type !== 'WIN');
  assert.ok(o.legalActions.some(a => a.type === 'CHI' || a.type === 'PON'), '這一手必須也能吃碰才會有報告');
  assert.ok(pass(o) < pass(free), `${pass(o)} / ${pass(free)}`);
});

test('所有候選都沒有胡牌機會時，立場不應標示為進攻', () => {
  assert.notEqual(evaluateStrategy(deadObservation(), W).stance, 'attack');
});
