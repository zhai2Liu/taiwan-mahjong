import type { getObservation } from './engine.js';
import type { Intent, Meld, Seat, TileKind } from './model.js';
import { analyzeObservation, createAnalyzer, publicPool, type Analysis } from './analysis.js';
import { ordinaryRonSafety } from './safety.js';
import { evaluateHand } from './scoring.js';
import { KINDS, kindOf, seatWind } from './tiles.js';
import { WEIGHTS, type Weights } from './strategy-weights.js';
import { estimateTenpai, readInput } from './tenpai-read.js';
import { TENPAI_READ } from './tenpai-read-weights.js';

/** 攻守量化：把每個候選換算成同一單位（分），全部只讀自家手牌與公開資訊。
 * 係數由本專案引擎的電腦互打模擬校準（scripts/strategy-lab.mjs），不是真人牌局統計。 */
export const STRATEGY_VERSION = 'tw16-balance-3';
/** 淨期望分差距小於此值就當成同樣好。
 * ponytail: 固定值；差 1 分以內的手實際平均也幾乎沒差，畫面另外提醒，見 STRATEGY-MODEL.md。 */
export const SAME_SCORE = 0.5;
type Observation = ReturnType<typeof getObservation>;
const index = new Map(KINDS.map((k, i) => [k, i]));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const dot = (w: number[], x: number[]) => {
  if (w.length !== x.length) throw new Error('STRATEGY_WEIGHT_SHAPE');
  return x.reduce((sum, v, i) => sum + v * w[i], 0);
};
const flag = (v: boolean) => v ? 1 : 0;

export type SafetyTag = 'passed' | 'exhausted' | 'ownDiscard' | 'suji' | 'fewLeft' | 'liveHonor' | 'middle' | 'edge' | 'sameSuit' | 'plain';
/** tenpai＝攻守算式用的聽牌機率（舊版，題庫、案例與實測都以它為準）。
 * read＝新版讀牌估計（tenpai-read.ts，新舊分組混合），係數通過離線驗證才有；教練與推敲顯示這個數字，但不改變建議與放槍率。 */
export type Opponent = { seat: Seat; melds: number; discards: number; tenpai: number; read?: number; tai: number; payment: number; selfDrawPayment: number; dealer: boolean };
export type TileRisk = { seat: Seat; proven: boolean; tag: SafetyTag; wait: number; dealIn: number };
export type Option = {
  id: string; type: 'DISCARD' | 'PASS' | 'CHI' | 'PON'; intent: Intent; kind: TileKind | null;
  shanten: number; improving: number; closed: boolean;
  /** 差一、兩張聽牌時，進了有效牌後平均還剩幾張有效牌；差一張時就是聽牌後剩幾張能胡。其他情況是 null；錄好的精選牌譜沒有這兩欄。 */
  next?: number | null; state?: StateFeatures;
  winRate: number; winPoints: number; winTai: number;
  dealIn: number; dealInLoss: number; laterDealIn: number; laterLoss: number; oppSelfDraw: number; oppSelfDrawLoss: number;
  attack: number; defense: number; net: number; safeLeft: number; risks: TileRisk[];
};
export type StrategyReport = {
  version: string; turnsLeft: number; opponents: Opponent[]; options: Option[];
  balanced: Option; attacker: Option; defender: Option;
  /** 均衡建議保留的進攻力：相對於最攻選擇的胡牌率 × 胡牌得分，0–1。 */
  attackKept: number;
  /** aligned＝同一個選擇既最攻又最守，這一手沒有取捨。 */
  stance: 'attack' | 'balance' | 'defend' | 'aligned';
};

/** 對手的公開線索；passed＝他上次打牌之後，桌上出現過而他沒有胡的牌。 */
function readOpponent(o: Observation, seat: Seat) {
  const p = o.players[seat], own = p.discardHistory.map(d => kindOf(d.tileId));
  const since = p.discardHistory.at(-1)?.eventSeq ?? -1, passed = new Set<TileKind>();
  o.players.forEach((q, other) => { if (other !== seat) for (const d of q.discardHistory) if (d.eventSeq > since) passed.add(kindOf(d.tileId)); });
  const open = p.melds.flatMap(m => 'tiles' in m && m.kind !== 'concealedKong' ? [m.tiles.map(kindOf)] : []);
  return { seat, own, discarded: new Set(own), passed, melds: p.melds.length, open, closed: open.length === 0 };
}
export type Read = ReturnType<typeof readOpponent>;

function flowerTai(flowers: string[], wind: TileKind): number {
  const held = new Set(flowers.map(kindOf));
  let tai = 0;
  for (const offset of [0, 4]) {
    if ([1, 2, 3, 4].every(n => held.has(`f${n + offset}`))) tai += 2;
    else if (held.has(`f${Number(wind[0]) + offset}`)) tai++;
  }
  return tai;
}
const honorTai = (k: TileKind, wind: TileKind, round: TileKind) => /^[5-7]z$/.test(k) ? 1 : flag(k === wind) + flag(k === round);

/** 五組全公開只剩單吊，必為聽牌，不經模型；所以特徵只到四組。
 * 這是舊版聽牌估算，攻守算式、題庫與精選實戰都以它為準；新版見 tenpai-read.ts。 */
export function tenpaiFeatures(r: Pick<Read, 'own' | 'melds'>): number[] {
  const n = r.own.length / 10, m = r.melds;
  return [1, flag(m === 1), flag(m === 2), flag(m === 3), flag(m === 4), n, n * n, n * m];
}
export function oppTaiFeatures(o: Observation, r: Read, selfDraw: boolean): number[] {
  const wind = seatWind(r.seat, o.dealer), suits = new Set(r.open.flat().map(k => k[1]).filter(s => s !== 'z'));
  const triplets = r.open.filter(g => g[0] === g[1]);
  return [1, flag(r.closed), triplets.reduce((n, g) => n + honorTai(g[0], wind, o.roundWind), 0),
    flowerTai(o.players[r.seat].flowers, wind), flag(r.open.length >= 2 && suits.size <= 1), flag(r.open.length >= 3 && triplets.length === r.open.length),
    flag(selfDraw), flag(selfDraw && r.closed)];
}
/** 某牌種在這一家「若已聽牌」時的聽口特徵；live 是全桌仍有牌路的牌種數。五組全公開另以單吊張數比計算。 */
export function waitFeatures(r: Read, kind: TileKind, counts: number[], live: number): number[] {
  const i = index.get(kind)!, c = counts[i], crowd = Math.log(Math.max(1, live) / 34);
  if (i >= 27) return [1, c / 3, flag(c >= 2), flag(r.discarded.has(kind)), crowd, r.own.length / 10];
  const base = Math.floor(i / 9) * 9, n = i - base;
  const has = (x: number) => x >= 0 && x < 9 ? counts[base + x] / 4 : 0;
  let open = 0, cut = 0, edge = 0;
  for (const d of [1, -1]) {
    const supply = has(n + d) * has(n + 2 * d), far = n + 3 * d;
    if (n + 2 * d < 0 || n + 2 * d > 8) continue;
    if (far < 0 || far > 8) edge += supply;
    else if (r.discarded.has(KINDS[base + far])) cut += supply;
    else open += supply;
  }
  const middle = n > 0 && n < 8 ? has(n - 1) * has(n + 1) : 0;
  const suit = kind[1], share = r.own.filter(k => k[1] === suit).length / (r.own.length + 3);
  const supply = Math.log(0.05 + open + cut + edge + middle + c / 3);
  return [1, open, cut, edge, middle, c / 3, flag(c >= 2), flag(r.discarded.has(kind)), share,
    r.open.filter(g => g[0][1] === suit).length, crowd, supply, r.own.length / 10];
}
function safetyTag(r: Read, kind: TileKind, counts: number[]): SafetyTag {
  const i = index.get(kind)!;
  if (r.discarded.has(kind)) return 'ownDiscard';
  if (i >= 27) return counts[i] >= 2 ? 'liveHonor' : 'fewLeft';
  const base = Math.floor(i / 9) * 9, n = i - base;
  const far = [n - 3, n + 3].filter(x => x >= 0 && x < 9);
  if (far.every(x => r.discarded.has(KINDS[base + x]))) return 'suji';
  if (r.open.filter(g => g[0][1] === kind[1]).length >= 2) return 'sameSuit';
  return n === 0 || n === 8 ? 'edge' : n >= 2 && n <= 6 ? 'middle' : 'plain';
}

/** 對三家逐一估計；共用給正式分析與離線校準，確保兩邊特徵相同。 */
export function readTable(o: Observation) {
  const pool = publicPool(o), counts = pool.counts;
  const reads = ([0, 1, 2, 3] as Seat[]).filter(s => s !== o.seat).map(s => readOpponent(o, s));
  const routes = KINDS.map(k => ordinaryRonSafety(pool, k).possibleUses);
  const live = routes.filter(r => r.length).length;
  /** 本桌規下，這一家此刻不可能胡這張：牌路已斷，或他上次打牌後已放過同種牌（手牌未變；若當時過水則仍禁胡）。 */
  const proof = (r: Read, k: TileKind): 'passed' | 'exhausted' | null => r.passed.has(k) ? 'passed'
    : routes[index.get(k)!].every(u => r.melds >= 5 && u.type !== 'pair') ? 'exhausted' : null;
  return { counts, reads, live, proof };
}

export function payment(tai: number, a: Seat, b: Seat, dealer: Seat, streak: number): number {
  return 30 + 10 * (tai + (a === dealer || b === dealer ? 1 + 2 * streak : 0));
}

/** 自家打牌後 16 張狀態的台數特徵；聽牌時改用逐張聽口實算。 */
function ownTaiFeatures(o: Observation, hand: TileKind[], melds: Meld[]): number[] {
  const wind = seatWind(o.seat, o.dealer), counts = new Map<TileKind, number>();
  hand.forEach(k => counts.set(k, (counts.get(k) ?? 0) + 1));
  const declared = melds.map(m => m.tiles.map(kindOf)), triplets = declared.filter(g => g[0] === g[1]).map(g => g[0]);
  let sure = triplets.reduce((n, k) => n + honorTai(k, wind, o.roundWind), 0), pairs = 0, dark = melds.filter(m => m.kind === 'concealedKong').length;
  for (const [k, n] of counts) { const v = honorTai(k, wind, o.roundWind); if (n >= 3) { sure += v; dark++; } else if (n === 2) pairs += v; }
  const all = [...hand, ...declared.flat()], suited = all.filter(k => k[1] !== 'z').length;
  const top = Math.max(...['m', 'p', 's'].map(s => all.filter(k => k[1] === s).length));
  return [1, flag(melds.every(m => m.kind === 'concealedKong')), sure, pairs, flowerTai(o.self.flowers, wind),
    Math.max(0, (suited ? top / suited : 1) - 0.6), dark, flag(o.self.flowers.length === 0)];
}
function exactTai(o: Observation, hand: TileKind[], melds: Meld[], q: Analysis): { ron: number; self: number } | null {
  let total = 0, ron = 0, self = 0;
  const base = { melds, flowers: o.self.flowers.map(kindOf), seatWind: seatWind(o.seat, o.dealer), roundWind: o.roundWind };
  for (const t of q.effectiveTiles) if (t.count) {
    const input = { ...base, concealed: [...hand, t.kind], winningTile: t.kind };
    const a = evaluateHand({ ...input, source: 'ron' }), b = evaluateHand({ ...input, source: 'selfDraw' });
    if (!a || !b) continue;
    total += t.count; ron += t.count * a.tai; self += t.count * b.tai;
  }
  return total ? { ron: ron / total, self: self / total } : null;
}

export type StateFeatures = { bucket: number; win: number[]; risk: number[]; tai: number[]; closed: boolean };
/** turns＝自己大約還能摸幾次；passing＝剛放過吃碰，下一張輪到誰和打完牌時不同。亮出的組數越多，手上能換的牌越少。
 * 有效牌除了張數，還看：進了之後好不好（next）、手上有對子可以碰的占幾成、字牌與么九占幾成、有幾種；差三張以上時，現在的有效牌多半還會換掉，看這些反而變差，所以只在差兩張以內看。聽得越好，自己先胡，後續放槍與他家自摸也跟著少。
 * 後續放槍分距離看威脅：對手危險時，離聽牌越遠越會一路守到底，之後反而少放槍。 */
export function stateFeatures(o: Observation, hand: TileKind[], melds: Meld[], q: Pick<Analysis, 'shanten' | 'improving' | 'effectiveTiles'>, next: number | null, threat: number, safe: number, turns: number, passing = false): StateFeatures {
  const t = Math.log(Math.max(0, turns) + 0.5), s = Math.max(0, q.shanten), closed = melds.every(m => m.kind === 'concealedKong'), draws = Math.log(q.improving + 0.5);
  const useful = s <= 2, share = (test: (k: TileKind) => boolean) => useful && q.improving ? q.effectiveTiles.reduce((n, e) => n + (test(e.kind) ? e.count : 0), 0) / q.improving : 0;
  return {
    bucket: Math.min(4, s), closed, tai: ownTaiFeatures(o, hand, melds),
    win: [1, draws, t, threat, flag(closed), Math.max(0, s - 4), flag(passing), melds.length, next === null ? 0 : Math.log(next + 0.5),
      share(k => hand.indexOf(k) !== hand.lastIndexOf(k)), share(k => /[19]|z/.test(k)), useful ? Math.log(q.effectiveTiles.filter(e => e.count).length + 0.5) : 0, threat * threat],
    risk: [1, t, threat, threat * t, Math.min(5, safe) / 5, threat * Math.min(5, safe) / 5, flag(s === 0), flag(s === 1), flag(s === 2), flag(s >= 4), flag(passing), melds.length,
      s === 0 ? draws : 0, s === 1 ? draws : 0, t * t, s === 0 ? threat : 0, s === 2 ? threat : 0, s >= 3 ? threat : 0],
  };
}

/** 退一步（離聽牌更遠）又沒有比較安全的打法：原始勝算平均是準的，但看起來追上更近那張的，往往是剛好高估的那一張。
 * 36,000 局裡這樣的 13,260 手，模型說多 1.8 分，同一副牌各打到底實際少 4.0 分（±0.8）。
 * 所以進攻力最多算到比更近的少 3 分；勝算（log-odds）最多扣 0.45，真的好很多的退一步仍會被選。為了安全而退的不受影響。 */
export function capRetreats(list: Option[]): void {
  for (const x of [...list].sort((a, b) => a.shanten - b.shanten)) {
    const near = list.filter(y => y.shanten < x.shanten && y.dealIn < x.dealIn + 0.01).map(y => y.attack), limit = Math.max(...near) - 3;
    if (!near.length || x.attack <= limit) continue;
    const worth = (1 - x.dealIn) * x.winPoints;
    x.winRate = Math.max(limit / worth, sigmoid(Math.log(x.winRate / (1 - x.winRate)) - 0.45));
    x.attack = worth * x.winRate; x.net = x.attack - x.defense;
  }
}

export function evaluateStrategy(o: Observation, weights: Weights | null = WEIGHTS, readWeights: readonly number[] | null = TENPAI_READ): StrategyReport | null {
  const effective = o.self.concealed.length + 3 * o.self.melds.length;
  const discarding = o.phase === 'awaitDiscard' && effective === 17, claiming = o.phase === 'awaitClaims' && effective === 16;
  if (!weights || !discarding && !(claiming && o.legalActions.some(a => a.type === 'CHI' || a.type === 'PON'))) return null;
  if (weights.win.length !== 5 || weights.selfDrawShare.length !== 2) throw new Error('STRATEGY_WEIGHT_SHAPE');
  const w = weights, summary = analyzeObservation(o, false), table = readTable(o), others = table.reads.map(r => r.seat);
  const opponents: Opponent[] = table.reads.map(r => {
    const [tai, selfTai] = [false, true].map(self => Math.max(0, dot(w.oppTai, oppTaiFeatures(o, r, self))));
    const tenpai = r.melds >= 5 ? 1 : sigmoid(dot(w.tenpai, tenpaiFeatures(r))), read = estimateTenpai(readInput(o, r.seat), tenpai, readWeights);
    return { seat: r.seat, melds: r.melds, discards: r.own.length, tenpai, ...(read === null ? {} : { read }),
      tai, payment: payment(tai, r.seat, o.seat, o.dealer, o.streak), selfDrawPayment: payment(selfTai, r.seat, o.seat, o.dealer, o.streak), dealer: r.seat === o.dealer };
  });
  const threat = opponents.reduce((n, p) => n + p.tenpai, 0);
  const meanOf = (key: 'payment' | 'selfDrawPayment') => opponents.reduce((n, p) => n + p.tenpai * p[key], 0) / threat;
  const laterLoss = meanOf('payment'), oppSelfDrawLoss = meanOf('selfDrawPayment'), unseen = table.counts.reduce((a, b) => a + b, 0);
  const risksOf = (k: TileKind): TileRisk[] => table.reads.map((r, i) => {
    const proof = table.proof(r, k);
    const wait = proof ? 0 : r.melds >= 5 ? table.counts[index.get(k)!] / unseen : sigmoid(dot(index.get(k)! >= 27 ? w.waitHonor : w.waitSuited, waitFeatures(r, k, table.counts, table.live)));
    return { seat: r.seat, proven: proof !== null, tag: proof ?? safetyTag(r, k, table.counts), wait, dealIn: opponents[i].tenpai * wait };
  });
  const cache = new Map<TileKind, { risks: TileRisk[]; dealIn: number; loss: number }>();
  const danger = (k: TileKind) => {
    const saved = cache.get(k); if (saved) return saved;
    const risks = risksOf(k), near = (i: number) => (others[i] - o.seat + 4) % 4;
    // 一張牌只賠一家：多家能胡時由離出牌者最近的胡走（R07），所以依順位取互斥機率。
    let dealIn = 0, cost = 0;
    for (const i of risks.map((_, n) => n).sort((a, b) => near(a) - near(b))) { const hit = (1 - dealIn) * risks[i].dealIn; dealIn += hit; cost += hit * opponents[i].payment; }
    const value = { risks, dealIn, loss: dealIn ? cost / dealIn : 0 };
    cache.set(k, value); return value;
  };
  const without = (tiles: string[], used: string[]) => tiles.filter(t => !used.includes(t)).map(kindOf);
  const drop = (hand: TileKind[], k: TileKind) => { const rest = [...hand]; rest.splice(rest.indexOf(k), 1); return rest; };

  const analyzer = createAnalyzer(publicPool(o)), shared = new Map<string, number>();
  function option(type: Option['type'], intent: Intent, kind: TileKind | null, hand: TileKind[], melds: Meld[], q: Analysis): Option {
    const now = kind ? danger(kind) : { risks: [], dealIn: 0, loss: 0 };
    const safeLeft = hand.filter(k => k === kind || danger(k).dealIn < 0.01).length;
    // 過牌後到自己摸牌的距離比剛打完牌短；過水要等下次打牌才可能解除（R11），少算一巡。
    const nearer = type === 'PASS' ? (o.seat - o.lastDiscard!.seat + 4) % 4 : 4, turns = (o.available + 4 - nearer) / 4;
    const banned = q.shanten === 0 && passedWin && (type === 'PASS' || q.effectiveTiles.some(t => t.kind === kind));
    // 尾盤依 R12 截斷：剩 0 張即流局；自己不再摸牌時不會再放槍，也只有已聽牌才可能等別人打。
    const ended = o.available === 0, lastTurn = turns < 1, alive = !ended && q.improving > 0 && !(lastTurn && (q.shanten > 0 || banned));
    const next = q.shanten === 1 || q.shanten === 2 ? analyzer.outlook(hand, melds, q, shared) : null;
    const f = stateFeatures(o, hand, melds, q, next, threat, safeLeft, banned ? turns - 1 : turns, type === 'PASS');
    const winRate = alive ? sigmoid(dot(w.win[f.bucket], f.win)) : 0;
    const exact = q.shanten === 0 ? exactTai(o, hand, melds, q) : null, average = (self: boolean) => Math.max(0, dot(w.ownTai, [...f.tai, flag(self), flag(self && f.closed)]));
    const selfShare = lastTurn ? 0 : w.selfDrawShare[flag(f.closed)];
    const ronTai = exact?.ron ?? average(false), selfTai = exact?.self ?? average(true);
    const collect = others.map(s => payment(ronTai, o.seat, s, o.dealer, o.streak)), collectAll = others.map(s => payment(selfTai, o.seat, s, o.dealer, o.streak));
    const winPoints = (1 - selfShare) * collect.reduce((a, b) => a + b, 0) / 3 + selfShare * collectAll.reduce((a, b) => a + b, 0);
    // 各結局互斥：先算後續放槍與他家自摸，再確保總和不超過 1。
    let laterDealIn = lastTurn ? 0 : sigmoid(dot(w.laterDealIn, f.risk)), oppSelfDraw = ended ? 0 : sigmoid(dot(w.oppSelfDraw, f.risk));
    const excess = winRate + laterDealIn + oppSelfDraw;
    if (excess > 1) { const room = Math.max(0, 1 - winRate) / (laterDealIn + oppSelfDraw); laterDealIn *= room; oppSelfDraw *= room; }
    const pass = 1 - now.dealIn, attack = pass * winRate * winPoints;
    const defense = now.dealIn * now.loss + pass * (laterDealIn * laterLoss + oppSelfDraw * oppSelfDrawLoss);
    return { id: `${type}:${'ownTiles' in intent ? intent.ownTiles.map(kindOf).sort().join('') : ''}:${kind ?? ''}`, type, intent, kind,
      shanten: q.shanten, improving: q.improving, closed: f.closed, next, state: f, winRate, winPoints, winTai: (1 - selfShare) * ronTai + selfShare * selfTai,
      dealIn: now.dealIn, dealInLoss: now.loss, laterDealIn, laterLoss, oppSelfDraw, oppSelfDrawLoss,
      attack, defense, net: attack - defense, safeLeft, risks: now.risks };
  }
  // 眼前有胡卻選別的，也算過水（R11）。
  const passedWin = o.self.restrictions.passedWin || o.legalActions.some(a => a.type === 'WIN');
  const own = o.self.concealed.map(kindOf), options: Option[] = [];
  if (discarding) {
    for (const d of summary.discards) {
      const intent = o.legalActions.find(a => a.type === 'DISCARD' && kindOf(a.tileId) === d.kind)!;
      options.push(option('DISCARD', intent, d.kind, drop(own, d.kind), o.self.melds, d.analysis));
    }
    capRetreats(options);
  } else {
    const pass = o.legalActions.find(a => a.type === 'PASS');
    if (pass) options.push(option('PASS', pass, null, own, o.self.melds, summary.current));
    for (const c of summary.claims) {
      if (c.intent.type !== 'CHI' && c.intent.type !== 'PON') continue;
      const hand = without(o.self.concealed, c.intent.ownTiles);
      const melds: Meld[] = [...o.self.melds, { meldId: 'strategy', kind: c.intent.type === 'CHI' ? 'chi' : 'pon',
        tiles: [...c.intent.ownTiles, o.lastDiscard!.tileId], fromSeat: o.lastDiscard!.seat, sourceEvent: 0 }];
      const after = c.discards.map(d => option(c.intent.type as 'CHI' | 'PON', c.intent, d.kind, drop(hand, d.kind), melds, d.analysis));
      capRetreats(after);
      if (after.length) options.push(after.reduce((a, b) => b.net > a.net ? b : a));
    }
  }
  if (!options.length) return null;
  options.sort((a, b) => b.net - a.net || (a.id < b.id ? -1 : 1));
  const balanced = options[0];
  const power = (x: Option) => x.winRate * x.winPoints;
  const attacker = options.reduce((a, b) => power(b) > power(a) ? b : a);
  const defender = options.reduce((a, b) => b.dealIn < a.dealIn - 1e-9 || Math.abs(b.dealIn - a.dealIn) <= 1e-9 && b.defense < a.defense ? b : a);
  // 用「放棄多少進攻力」分態勢，不用是否剛好等於最守的牌：開局每張都很安全，那樣會把正常進攻誤標成防守。
  const attackKept = power(attacker) ? power(balanced) / power(attacker) : 0;
  const stance = attacker === defender && balanced === attacker && power(attacker) ? 'aligned' : attackKept >= 0.95 ? 'attack' : attackKept >= 0.5 ? 'balance' : 'defend';
  return { version: STRATEGY_VERSION, turnsLeft: o.available / 4, opponents, options, balanced, attacker, defender, attackKept, stance };
}

/** 比較「打這張」與「最守的一張」：放槍率低於門檻才划算。沒有意義時回傳 null。 */
export function breakEvenDealIn(option: Option, safe: Option): number | null {
  if (option.id === safe.id || option.dealIn >= 1) return null;
  const keep = option.winRate * option.winPoints - option.laterDealIn * option.laterLoss - option.oppSelfDraw * option.oppSelfDrawLoss;
  const span = keep + option.dealInLoss;
  if (span <= 0 || !option.dealInLoss) return null;
  return Math.min(1, Math.max(0, (keep - safe.net) / span));
}
