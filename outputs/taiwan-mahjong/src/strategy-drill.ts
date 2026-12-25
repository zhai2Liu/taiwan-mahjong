import type { Intent, Seat } from './model.js';
import { createGame, getObservation } from './engine.js';
import { advance, automaticAction, type Session } from './session.js';
import { chooseAction } from './ai.js';
import { chooseBalanced } from './strategy-policy.js';
import { SAME_SCORE, evaluateStrategy, type Option, type StrategyReport } from './strategy.js';
import { kindOf } from './tiles.js';
import { BANK } from './strategy-bank.js';

/** 每手推敲的純邏輯：推進牌局、找關鍵手、計分，不碰 DOM。
 * Session 含暗手與牌牆，只用來推進；畫面與分析一律只拿 turnOf() 的結果。 */
/** watch＝看四家電腦打的範例實戰，不用自己決定。 */
export type From = 'key' | 'start' | 'watch';
export type Turn = {
  kind: 'decide' | 'win' | 'over';
  observation: ReturnType<typeof getObservation>;
  /** null＝量化模型沒有可比較的選項（例如只能明槓或過）。 */
  report: StrategyReport | null;
};
/** 關鍵手：選錯邊至少差這麼多分。 */
const KEY_GAP = 1;
export const SEARCH_HANDS = 40;
export const MAX_SEED = 0xffffffff;

export const randomSeed = (): number => crypto.getRandomValues(new Uint32Array(1))[0] % 999_999 + 1;
export const drillUrl = (seed: number, from: From): string => `?seed=${seed}&from=${from}`;
/** 停在那一手，各家手牌不變，把還沒摸的牌重洗 rounds 次；兩種打法之後都照均衡打完。gain＝均衡平均多幾分。 */
export type Side = { win: number; dealIn: number; score: number };
export type Trial = { rounds: number; gain: number; margin: number; own: Side; other: Side };
/** 只換 intent 這一手，之後都照均衡打完，回傳結算。 */
export function* finishHand(session: Session, intent: Intent): Generator<void, NonNullable<Turn['observation']['settlement']>> {
  session = yield* play(session, intent);
  for (let turn = turnOf(session); ; turn = turnOf(session)) {
    if (turn.kind === 'over') return turn.observation.settlement!;
    session = yield* play(session, chooseBalanced(turn.observation, undefined, turn.report));
  }
}
/** 重洗實測：只重排還沒摸的牌與電腦的亂數，兩種打法用同一批牌山。會用到看不見的牌，結果只能在學習者決定之後才顯示。 */
export function* rehearse(session: Session, own: Intent, other: Intent, rounds: number, seed: number, onRound: (done: number) => void = () => {}): Generator<void, Trial> {
  const { wall } = session.game, tally = (): Side => ({ win: 0, dealIn: 0, score: 0 }), sides = [tally(), tally()], gaps: number[] = [];
  let state = seed >>> 0;
  const random = () => { state = (state + 0x6d2b79f5) >>> 0; let x = Math.imul(state ^ state >>> 15, 1 | state); x = x + Math.imul(x ^ x >>> 7, 61 | x) ^ x; return ((x ^ x >>> 14) >>> 0) / 4294967296; };
  while (gaps.length < rounds) {
    const order = [...wall.order], scores: number[] = [];
    for (let i = wall.tail; i > wall.head; i--) { const j = wall.head + Math.floor(random() * (i - wall.head + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const aiRandom = session.aiRandom.map(() => 1 + Math.floor(random() * 0xfffffffe)), shuffled = { ...session, aiRandom, game: { ...session.game, wall: { ...wall, order } } };
    for (const [i, intent] of [own, other].entries()) {
      const { winner, source, delta } = yield* finishHand(shuffled, intent), side = sides[i];
      side.win += Number(winner === 0); side.dealIn += Number(source === 'ron' && delta[0] < 0); side.score += delta[0]; scores.push(delta[0]);
    }
    gaps.push(scores[0] - scores[1]); onRound(gaps.length);
  }
  const gain = gaps.reduce((a, b) => a + b, 0) / rounds, spread = Math.sqrt(gaps.reduce((n, g) => n + (g - gain) ** 2, 0) / (rounds - 1));
  const [mine, alt] = sides.map(({ win, dealIn, score }) => ({ win: +(win / rounds).toFixed(3), dealIn: +(dealIn / rounds).toFixed(3), score: +(score / rounds).toFixed(1) }));
  return { rounds, gain: +gain.toFixed(1), margin: +(1.96 * spread / Math.sqrt(rounds)).toFixed(1), own: mine, other: alt };
}
/** 題庫的一題：種子的第一個關鍵手，均衡對最攻、最守的重洗結果（均衡就是其中一端時只有一筆）。 */
export type BankHand = { seed: number; others: { id: string; trial: Trial }[] };
export const bankHand = (seed: number): BankHand | undefined => BANK.find(b => b.seed === seed);
/** 從題庫隨機出一題，避開這次已出過的；全部出完就重新開始。 */
export function bankSeed(asked: ReadonlySet<number>): number {
  const left = BANK.filter(b => !asked.has(b.seed)), pool = left.length ? left : BANK;
  return pool[randomSeed() % pool.length].seed;
}
/** 沒有參數回傳 null；任一參數不合法就改用 fallback 種子開新局。 */
export function readParams(search: string, fallback: number): { seed: number; from: From; valid: boolean } | null {
  const query = new URLSearchParams(search), seed = query.get('seed'), from = query.get('from');
  if (seed === null && from === null) return null;
  const goodFrom = from === 'key' || from === 'start' || from === 'watch';
  const valid = /^[1-9]\d{0,9}$/.test(seed ?? '') && Number(seed) <= MAX_SEED && (goodFrom || from === null);
  return { seed: valid ? Number(seed) : fallback, from: goodFrom ? from : 'key', valid };
}

/** 小種子直接餵進亂數，前幾次輸出彼此相關、牌牆會不均；先打散。 */
const spread = (n: number) => (Math.imul(n, 2654435761) >>> 0) || 1;
/** 種子決定牌牆、莊家與電腦的亂數，所以同一種子可以完整重練。
 * ponytail: 一個種子只打一局，固定東圈、不連莊；要練圈風與連莊須另接整將流程。 */
export function startHand(seed: number): Session {
  return {
    schemaVersion: 1, game: createGame({ seed: spread(seed), dealer: seed % 4 as Seat, matchId: 'strategy-drill' }),
    aiRandom: [1, 2, 3].map(n => spread(seed * 4 + n)),
  };
}
/** 推進到學習者要決定，或本局結束。每走一步 yield 一次，讓畫面決定何時讓出主執行緒。 */
export function* settle(session: Session): Generator<void, Session> {
  for (let next = automaticAction(session); next; next = automaticAction(session)) {
    session = advance(session, next.actor, next.intent, session.game.version, next.randomState);
    yield;
  }
  return session;
}
export function* play(session: Session, intent: Intent): Generator<void, Session> {
  return yield* settle(advance(session, 0, intent, session.game.version));
}
export function turnOf(session: Session): Turn {
  const observation = getObservation(session.game, 0);
  if (observation.settlement) return { kind: 'over', observation, report: null };
  if (!observation.legalActions.length) throw new Error('DRILL_STUCK');
  if (observation.legalActions.some(a => a.type === 'WIN')) return { kind: 'win', observation, report: null };
  return { kind: 'decide', observation, report: evaluateStrategy(observation) };
}

/** 攻守真的有取捨：最攻與最守是不同選擇、選錯邊差距夠大，而且改守損失的進攻分與省下的失分在同一量級；
 * 少了最後一項，找到的多半是「顯然該攻」的前幾手。 */
export function isKeyMoment({ balanced, attacker, defender }: StrategyReport): boolean {
  const price = attacker.attack - defender.attack, relief = attacker.defense - defender.defense;
  return attacker.id !== defender.id
    && Math.max(balanced.net - attacker.net, balanced.net - defender.net) >= KEY_GAP
    && Math.min(price, relief) >= Math.max(SAME_SCORE, Math.max(price, relief) / 3);
}
/** 從 seed 往後逐局找第一個關鍵手，前面由均衡打法代打；最多找 hands 局，找不到回傳 null。 */
export function* findKey(seed: number, hands = SEARCH_HANDS, wanted = isKeyMoment): Generator<void, { seed: number; session: Session; skipped: number } | null> {
  for (let n = 0; n < hands; n++) {
    const current = (seed - 1 + n) % MAX_SEED + 1;
    let session = yield* settle(startHand(current));
    for (let skipped = 0; ; skipped++) {
      const turn = turnOf(session);
      if (turn.kind === 'over') break;
      if (turn.report && wanted(turn.report)) return { seed: current, session, skipped };
      session = yield* play(session, chooseBalanced(turn.observation));
    }
  }
  return null;
}

/** 實際牌局案例：除了整局對照，都從題庫裡挑結局也看得懂的，所以不代表一般勝率。
 * title 只寫當時看得到的局面；lesson 會透露結局，打完或選擇看結局後才能顯示。 */
export type Case = { seed: number; from: From; title: string; lesson: string };
export const CASES: readonly Case[] = [
  { seed: 1210, from: 'key', title: '已經聽牌，左席亮了四組', lesson: '打二筒能胡的牌最多，有 10 張，放槍率也最高（34.3%），這局對席就在等二筒。打白最安全，卻拆掉聽牌，胡牌率只剩 2.6%。打八筒少聽 6 張，放槍率降到 18.9%，還保有 21.0% 的胡牌率，所以最划算。' },
  { seed: 3548, from: 'key', title: '手上對子很多，右席打出一條', lesson: '碰一條，離聽牌從差三張變成差兩張，胡牌率估計從 3.3% 升到 9.2%。碰完打的二萬放槍率只有 6.0%，代價不大。能往前一步、要打的牌又不危險，這種碰就值得。' },
  { seed: 34433, from: 'key', title: '已經聽牌，左席打出八萬', lesson: '吃了再打四萬，能胡的牌從 4 張變成 7 張，胡牌率估計從 30.7% 升到 45.9%。但四萬的放槍率有 21.4%，這局右席就在等四萬。放過不用冒險，原本的聽牌也還在，這局後來等到了五條。' },
  { seed: 37140, from: 'key', title: '差一張聽牌，六條和五筒要丟一張', lesson: '打六條，能讓你聽牌的牌最多，有 18 張，胡牌率 19.4%；放槍率也有 15.3%，這局對席就在等六條。打五筒少 7 張，胡牌率 14.6%，放槍率只有 2.4%。打八萬最安全，但離聽牌又遠一步，胡牌率只剩 4.2%。還沒聽牌，不值得為了多幾張牌冒這個險。' },
  { seed: 1, from: 'start', title: '從第一手打完整局', lesson: '均衡和最攻每一手都選一樣，結果也一樣：這局沒有遇到要取捨的牌。最守一路拆牌，雖然沒有賠分，但也胡不了。牌順的時候一直躲，反而少拿分。' },
];
export const caseOf = (seed: number, from: From): Case | undefined => CASES.find(c => c.seed === seed && c.from === from);

/** option＝這一手的選擇；整局對照沒有單一選擇，為 null。 */
export type Ending = { name: string; option: Option | null; observation: Turn['observation'] };
/** 同一副牌分別打到結束。key：只換眼前這一手，之後都照均衡；start：整局都用同一種打法，另加原本的電腦。 */
export function* endings(session: Session, seed: number, from: From): Generator<void, Ending[]> {
  const { report } = turnOf(session), found: Ending[] = [];
  for (const [style, name] of [['balanced', '均衡'], ['attacker', '最攻'], ['defender', '最守'], ['legacy', '原本電腦']] as const) {
    if (from === 'key' && (style === 'legacy' || !report)) continue;
    const option = from === 'key' && style !== 'legacy' ? report![style] : null, same = option && found.find(e => e.option === option);
    if (same) { same.name += `＝${name}`; continue; }
    let now = session, turn = turnOf(now), random = spread(seed * 4);
    for (let first = option; turn.kind !== 'over'; first = null, turn = turnOf(now)) {
      const o = turn.observation, base = chooseBalanced(o, undefined, turn.report);
      let intent = first?.intent ?? base;
      if (style === 'legacy') { const d = chooseAction(o, o.legalActions, random); random = d.randomState; intent = d.intent; }
      else if (from === 'start' && turn.report && base.type !== 'WIN' && !base.type.startsWith('KAN')) intent = turn.report[style].intent;
      now = yield* play(now, intent);
    }
    found.push({ name, option, observation: turn.observation });
  }
  return found;
}

/** 學習者的動作對應到哪個量化選項；槓不在模型內，回傳 null。 */
export function optionOf(report: StrategyReport, intent: Intent): Option | null {
  const used = (a: Intent) => a.type === 'DISCARD' ? kindOf(a.tileId) : 'ownTiles' in a ? a.ownTiles.map(kindOf).sort().join() : '';
  return report.options.find(o => o.type === intent.type && used(o.intent) === used(intent)) ?? null;
}
/** 選錯的方向：push＝多求進攻、賠更多；safe＝少冒風險、進攻掉更多；worse＝兩邊都沒比較好。誤差內或不計分回傳 null。 */
export type Lean = 'push' | 'safe' | 'worse';
export function leanOf({ balanced, options }: StrategyReport, chosen?: string): Lean | null {
  const mine = options.find(o => o.id === chosen);
  if (!mine || balanced.net - mine.net < SAME_SCORE) return null;
  return mine.attack > balanced.attack ? 'push' : mine.defense < balanced.defense ? 'safe' : 'worse';
}
/** 一局小計；null＝未計分的手，誤差內的分差當 0。worst 是差距最大的至多三手（索引）。 */
export function summarize(losses: (number | null)[]): { scored: number; within: number; total: number; worst: number[] } {
  const scored = losses.flatMap((loss, index) => loss === null ? [] : [{ loss, index }]);
  const real = scored.filter(x => x.loss >= SAME_SCORE).sort((a, b) => b.loss - a.loss || a.index - b.index);
  return { scored: scored.length, within: scored.length - real.length,
    total: real.reduce((sum, x) => sum + x.loss, 0), worst: real.slice(0, 3).map(x => x.index) };
}
