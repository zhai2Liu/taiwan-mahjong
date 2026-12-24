import type { Intent, Seat, TileId, TileKind } from './model.js';
import { getObservation } from './engine.js';
import { advance, automaticAction, type Session } from './session.js';
import { analyzeObservation, type Analysis } from './analysis.js';
import { SAME_SCORE, type Option, type StrategyReport } from './strategy.js';
import { chooseBalanced } from './strategy-policy.js';
import { isKeyMoment, optionOf, startHand, turnOf } from './strategy-drill.js';
import { percent, strategyActionName } from './strategy-view.js';
import { listeningDistance } from './terms.js';
import { tileName } from './view.js';
import { kindOf } from './tiles.js';

/** 範例實戰：0 號位（示範家）照均衡打法，其他三家是正式電腦。整局先算完，畫面只拿示範家看得到的觀察。 */
type Observation = ReturnType<typeof getObservation>;
export type Move = { seat: Seat; type: 'DRAW' | 'DISCARD'; tileId: TileId } | { seat: Seat; type: 'MELD'; meld: Observation['players'][number]['melds'][number] };
export type KeyKind = 'tradeoff' | 'value' | 'claim' | 'efficiency';
export type Decision = { number: number; intent: Intent; report: StrategyReport | null };
/** move＝走到這一格的公開動作；decision＝示範家接著要做的選擇。 */
export type Frame = { observation: Observation; move: Move | null; decision: Decision | null; key: KeyKind | null };

/** 只從公開資訊的前後差異判斷發生了什麼，別家放棄吃碰或搶輸的意圖都不會出現。 */
function moveOf(before: Observation, now: Observation): Move | null {
  for (const seat of [0, 1, 2, 3] as Seat[]) {
    const a = before.players[seat], b = now.players[seat], dropped = b.discardHistory[a.discardHistory.length];
    if (dropped) return { seat, type: 'DISCARD', tileId: dropped.tileId };
    const meld = b.melds.find((m, i) => m.kind !== a.melds[i]?.kind);
    if (meld) return { seat, type: 'MELD', meld };
  }
  const drawn = now.self.concealed.find(t => !before.self.concealed.includes(t));
  return drawn && now.phase === 'awaitDiscard' && now.turn === 0 ? { seat: 0, type: 'DRAW', tileId: drawn } : null;
}

/** 這一手值得停下來講什麼，以及值得的程度（分）；不看之後的輸贏。 */
export function keyOf(report: StrategyReport): { kind: KeyKind; weight: number } | null {
  const { balanced, attacker, defender, options } = report, pass = options.find(x => x.type === 'PASS'), over = (x: Option | undefined) => x ? balanced.net - x.net : 0;
  if (pass) {
    const weight = over(balanced === pass ? options.find(x => x !== pass) : pass);
    return weight >= CLAIM_GAP ? { kind: 'claim', weight } : null;
  }
  if (attacker !== balanced && over(attacker) >= SAME_SCORE) return { kind: 'tradeoff', weight: over(attacker) };
  if (isKeyMoment(report)) return { kind: 'tradeoff', weight: over(defender) };
  const fast = options.reduce((a, b) => faster(b, a) ? b : a);
  if (faster(fast, balanced)) return over(fast) >= SAME_SCORE ? { kind: 'value', weight: over(fast) } : null;
  const second = runnerUp(options, balanced);
  return second && balanced.shanten <= 2 && second.shanten === balanced.shanten && balanced.improving - second.improving >= TILE_GAP && over(second) >= SAME_SCORE ? { kind: 'efficiency', weight: over(second) } : null;
}
/** 吃碰差不到 3 分時模型還分不出方向；有效牌差不到 4 張的牌效選擇，講了也學不到東西。 */
const CLAIM_GAP = 3, TILE_GAP = 4;
const faster = (a: Option, b: Option) => a.shanten < b.shanten || a.shanten === b.shanten && a.improving > b.improving;
/** 牌效比 option 差、但最接近的另一個選擇。 */
const runnerUp = (options: Option[], option: Option) => options.filter(x => faster(option, x)).reduce<Option | undefined>((a, b) => !a || faster(b, a) ? b : a, undefined);

/** 每局最多講幾手：每一類取最值得講的。 */
const LIMITS: Record<KeyKind, number> = { tradeoff: 2, value: 1, claim: 1, efficiency: 2 };
function markKeys(frames: Frame[]): void {
  // 剛吃碰完的那張打牌，在決定吃碰時已經一起比較過；決定槓時量化模型沒有對應的數字。兩種都不停下來。
  const claimed = ({ move }: Frame) => move?.type === 'MELD' && move.seat === 0 && (move.meld.kind === 'chi' || move.meld.kind === 'pon');
  const found = frames.flatMap(frame => {
    const { report, intent } = frame.decision ?? {}, key = report && !claimed(frame) && optionOf(report, intent!) === report.balanced && keyOf(report);
    return key ? [{ frame, ...key }] : [];
  });
  for (const [kind, limit] of Object.entries(LIMITS)) for (const { frame } of found.filter(k => k.kind === kind).sort((a, b) => b.weight - a.weight).slice(0, limit)) frame.key = kind as KeyKind;
}

type Step = { actor: Seat | 'engine'; intent: Intent };
/** 從種子走完一局並收成一格格；step 決定每一步怎麼走，示範家的那一步另附當下的報告。 */
function* walk(seed: number, step: (session: Session, deciding: boolean, number: number) => Step & { randomState?: number; report?: StrategyReport | null }): Generator<void, Frame[]> {
  let session = startHand(seed), before = getObservation(session.game, 0), count = 0;
  const frames: Frame[] = [];
  for (;;) {
    const observation = getObservation(session.game, 0), over = !!observation.settlement, deciding = observation.legalActions.length > 0 && !over;
    const next = over ? null : step(session, deciding, count + 1), move = moveOf(before, observation);
    const decision = deciding ? { number: ++count, intent: next!.intent, report: next!.report ?? null } : null;
    if (move || decision || over) { frames.push({ observation, move, decision, key: null }); before = observation; }
    if (!next) return frames;
    session = advance(session, next.actor, next.intent, session.game.version, next.randomState);
    yield;
  }
}
/** 請電腦現場打一局，並記下全桌每一步；只有製作牌譜時使用。 */
export function* watchHand(seed: number, main?: number): Generator<void, { frames: Frame[]; steps: Step[] }> {
  const steps: Step[] = [], frames = yield* walk(seed, (session, deciding) => {
    const { report, observation } = deciding ? turnOf(session) : { report: null, observation: null };
    const next = observation ? { actor: 0 as Seat, intent: chooseBalanced(observation, undefined, report), report } : automaticAction(session)!;
    steps.push({ actor: next.actor, intent: next.intent }); return next;
  });
  markKeys(frames);
  // 主題那一手一定要停；它可能因為每類的上限而沒被選到。
  const chosen = main === undefined ? undefined : frames.find(f => f.decision?.number === main);
  if (chosen) chosen.key ??= keyOf(chosen.decision!.report!)?.kind ?? null;
  return { frames, steps };
}

/** 精選牌譜。全桌每一步與關鍵手的報告都存下來，展示時只照著重播，之後改模型或電腦打法都不影響內容。 */
type Ends = 'balanced' | 'attacker' | 'defender';
/** 三個代表選擇只存 id，重播時接回同一份 options。 */
export type SavedReport = Omit<StrategyReport, Ends> & Record<Ends, string>;
/** 同類情況的實際統計：示範家的選法平均多幾分、95% 誤差，以及單局較好與一樣的比例。
 * struck 只有防守類有：示範家的選擇與另一張牌，打出去當場放槍的比例。 */
export type ShowcaseTheme = { name: string; count: number; gain: number; margin: number; better: number; same: number; struck?: number[] };
export type Exhibit = {
  seed: number; theme: string; title: string; look: string; lesson: string;
  /** 主題那一手是示範家的第幾個決定。 */
  main: number; hand: TileId[]; steps: Step[]; keys: { number: number; kind: KeyKind; report: SavedReport }[];
  /** 同一副牌只把主題那一手換成另一個選擇，之後照均衡打完的結局。 */
  other: { id: string; result: NonNullable<Observation['settlement']> };
  trial: Trial;
};
/** 停在主題那一手，各家手牌不變、只把還沒摸的牌重洗 rounds 次，兩種打法都打到底的胡牌率、放槍率與平均得失。 */
type Side = { win: number; dealIn: number; score: number };
export type Trial = { rounds: number; gain: number; margin: number; own: Side; other: Side };
export function* playRecord({ seed, steps, keys }: Exhibit): Generator<void, Frame[]> {
  let at = 0;
  const linked = ({ balanced, attacker, defender, ...rest }: SavedReport): StrategyReport => { const of = (id: string) => rest.options.find(o => o.id === id)!; return { ...rest, balanced: of(balanced), attacker: of(attacker), defender: of(defender) }; };
  const saved = new Map(keys.map(k => [k.number, { kind: k.kind, report: linked(k.report) }])), frames = yield* walk(seed, (_, deciding, number) => ({ ...steps[at++], report: deciding ? saved.get(number)?.report : null }));
  for (const frame of frames) frame.key = saved.get(frame.decision?.number ?? 0)?.kind ?? null;
  return frames;
}

export type Candidate = { option: Option; role: string; analysis: Analysis };
/** 牌效解說：列出值得對照的選擇與各自的有效牌，並用文字說清楚示範家為什麼這樣選。 */
export function explain({ observation: o, decision, key }: Frame): { candidates: Candidate[]; notes: string[] } {
  const report = decision!.report!, { balanced: chosen, attacker, defender, options } = report, summary = analyzeObservation(o, false);
  const used = (a: Intent) => 'ownTiles' in a ? a.ownTiles.map(kindOf).sort().join() : '';
  const analysisOf = (x: Option): Analysis => x.type === 'PASS' ? summary.current
    : (x.type === 'DISCARD' ? summary.discards : summary.claims.find(c => c.intent.type === x.type && used(c.intent) === used(x.intent))!.discards).find(d => d.kind === x.kind)!.analysis;
  const fastest = options.reduce((a, b) => faster(b, a) ? b : a), pass = options.find(x => x.type === 'PASS');
  // 示範家的選擇一定在第一個；其餘依「最能說明這一手」的順序，最多再列兩個。
  const others: [Option | undefined, string][] = key === 'tradeoff' ? [[fastest, '牌效最好'], [attacker, '最攻'], [defender, '最守']]
    : key === 'claim' ? [[chosen === pass ? options.find(x => x !== pass) : pass, '另一個選擇']] : [[fastest, '牌效最好'], [runnerUp(options, chosen), '牌效次一級']];
  const candidates: Candidate[] = [{ option: chosen, role: '示範家的選擇', analysis: analysisOf(chosen) }];
  for (const [option, role] of others) {
    const listed = candidates.find(c => c.option === option);
    if (listed) listed.role += `・${role}`; else if (option && candidates.length < 3) candidates.push({ option, role, analysis: analysisOf(option) });
  }

  const name = strategyActionName, notes = chosen.type === 'DISCARD' ? [tileRole(chosen.kind!, o.self.concealed.map(kindOf))] : [];
  const other = key === 'tradeoff' ? chosen === attacker ? defender : attacker : candidates[1]?.option;
  if (other) {
    notes.push(speed(chosen, other));
    if (key === 'tradeoff') notes.push(chosen === attacker
      ? `最安全的是${name(other)}（放槍率 ${percent(other.dealIn)}），但胡牌率會從 ${percent(chosen.winRate)} 變成 ${percent(other.winRate)}；示範家判斷 ${percent(chosen.dealIn)} 的放槍率值得冒。`
      : `示範家讓出一點進攻，換比較低的風險：${contrast(chosen, other)}。`);
    else if (faster(other, chosen)) notes.push(`只看牌效，${name(other)}比較好；示範家沒選它，是因為${contrast(chosen, other)}。`);
    if (key === 'claim') {
      const claim = chosen === pass ? other : chosen;
      notes.push(claim.shanten < pass!.shanten ? '拿這張牌會更接近聽牌，但亮出去的牌組之後不能再調整。' : claim.shanten > pass!.shanten ? '拿這張牌反而離聽牌更遠。' : '拿這張牌沒有更接近聽牌，只是把一組牌先固定下來。');
      if (pass!.closed && !claim.closed) notes.push('吃碰之後就不再門清，會少掉門清的台數。');
    }
  }
  return { candidates, notes };
}
/** 只描述手上的事實：這張牌和其他牌有沒有搭配。 */
function tileRole(kind: TileKind, hand: TileKind[]): string {
  const same = hand.filter(k => k === kind).length, n = Number(kind[0]), name = tileName(kind);
  if (same >= 4) return `手上有四張${name}，打掉一張，刻子還在。`;
  if (same === 3) return `打${name}會拆掉手上的一組刻子。`;
  if (same === 2) return `打${name}會拆掉一對。`;
  if (kind[1] === 'z') return `${name}是單張字牌，不能湊順子，只能等成對或成刻子。`;
  const near = [...new Set(hand.filter(k => k[1] === kind[1] && k !== kind && Math.abs(Number(k[0]) - n) <= 2))].sort();
  return near.length ? `${name}能和手上的${near.map(tileName).join('、')}搭配，打掉就少了這個組法。` : `${name}是孤張，手上沒有能和它湊順子的牌。`;
}
function speed(a: Option, b: Option): string {
  const [x, y] = [a, b].map(strategyActionName), d = a.improving - b.improving, after = (o: Option) => `${o.kind ? strategyActionName(o) : '不拿這張牌'}：${listeningDistance(o.shanten)}`;
  if (a.shanten !== b.shanten) return `${after(a)}；${after(b)}。`;
  return `${x}和${y}都是${listeningDistance(a.shanten)}；${x}的有效牌 ${a.improving} 張，${d ? `${d > 0 ? '多' : '少'} ${Math.abs(d)} 張` : '一樣多'}。`;
}
/** a 比 b 好在哪裡，風險在前；只列差得出來的項目。 */
function contrast(a: Option, b: Option): string {
  const parts = [], y = strategyActionName(b);
  if (b.dealIn - a.dealIn >= 0.005) parts.push(`這張的放槍率 ${percent(a.dealIn)}，${y}是 ${percent(b.dealIn)}`);
  if (a.safeLeft > b.safeLeft) parts.push(`打完後相對安全的牌有 ${a.safeLeft} 張，${y}後只剩 ${b.safeLeft} 張`);
  if (!parts.length && b.defense - a.defense >= SAME_SCORE) parts.push('之後放槍與他家自摸的風險合計較低');
  if (a.winPoints - b.winPoints >= 3) parts.push(`胡了約拿 ${Math.round(a.winPoints)} 分，${y}約 ${Math.round(b.winPoints)} 分`);
  if (a.winRate - b.winRate >= 0.005) parts.push(`估計胡牌率 ${percent(a.winRate)}，${y}是 ${percent(b.winRate)}`);
  return parts.join('；') || '胡牌率與胡了拿的分數合起來略好';
}
