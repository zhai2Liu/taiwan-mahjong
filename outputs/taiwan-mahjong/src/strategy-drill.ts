import type { Intent, Seat } from './model.js';
import { createGame, getObservation } from './engine.js';
import { advance, automaticAction, type Session } from './session.js';
import { chooseAction } from './ai.js';
import { chooseBalanced } from './strategy-policy.js';
import { SAME_SCORE, evaluateStrategy, type Option, type StrategyReport } from './strategy.js';
import { kindOf } from './tiles.js';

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

/** 實際牌局案例：由種子 1 往後找，每一類取第一個符合的，不是挑好看的。
 * title 只寫當時看得到的局面；lesson 會透露結局，打完或選擇看結局後才能顯示。 */
export type Case = { seed: number; from: From; title: string; lesson: string };
export const CASES: readonly Case[] = [
  { seed: 253, from: 'key', title: '三家各亮一組，剛摸到東', lesson: '打東和打六萬的胡牌率幾乎一樣，放槍率卻差約八倍，所以先打東。這局的自摸是牌運；打六萬那條路，是後來打九筒才放槍。' },
  { seed: 48, from: 'key', title: '自己當莊，對席已亮三組', lesson: '只挑最安全的牌，胡牌率少了七成，這局也沒胡到。最攻在這局一樣有胡，所以這個案例說明的是全守的代價，不是均衡贏過最攻。' },
  { seed: 50, from: 'key', title: '自己亮四組，左席也亮三組', lesson: '照均衡建議反而多輸 10 分。兩個選擇的淨期望分只差約 2 分，差距在 3 分以內只當參考，單局誰輸得少都很正常。' },
  { seed: 27, from: 'key', title: '右席打出東，手上有一對東', lesson: '碰了胡牌率高一點，但要接著打出一張有風險的牌。兩邊的淨期望分只差約 2 分，也只能當參考。' },
  { seed: 1, from: 'start', title: '從第一手打完整局', lesson: '均衡和最攻每一手都選一樣，結果也一樣；多數牌局就是這樣。最守一路拆牌，自己胡不了，也擋不住別人自摸。' },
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
/** 一局小計；null＝未計分的手，誤差內的分差當 0。worst 是差距最大的至多三手（索引）。 */
export function summarize(losses: (number | null)[]): { scored: number; within: number; total: number; worst: number[] } {
  const scored = losses.flatMap((loss, index) => loss === null ? [] : [{ loss, index }]);
  const real = scored.filter(x => x.loss >= SAME_SCORE).sort((a, b) => b.loss - a.loss || a.index - b.index);
  return { scored: scored.length, within: scored.length - real.length,
    total: real.reduce((sum, x) => sum + x.loss, 0), worst: real.slice(0, 3).map(x => x.index) };
}
