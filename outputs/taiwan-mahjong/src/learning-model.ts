import { createGame, applyAction, legalActions, assertState } from './engine.js';
import { prepareHand, isWinningHand } from './hand.js';
import { DECK, isFlower, kindOf } from './tiles.js';
import type { GameState, Intent, Meld, Seat } from './model.js';

export const lessons = [
  { title: '認牌與桌面', text: '學完能說出每張牌叫什麼，也知道牌是誰打的。', hint: '先看花色，再看數字或字；上家在你左側，下家在你右側，對家在對面。字牌只能湊同牌，不能按字的順序湊連號。' },
  { title: '摸牌、補花與打牌', text: '學完能自己完成一輪：摸牌、補花、打牌，再換下一家。', hint: '先找莊家；沒有人吃碰槓胡時輪到下家。你摸到花，先補花，再選一張打出。單擊選牌，雙擊同張或Enter打出。' },
  { title: '五組牌加一對眼睛', text: '學完能把 17 張牌拆成五組加一對眼睛。', hint: '先找同花色三張連號或三／四張同牌，最後留兩張相同牌當眼睛。字牌不能組順子；不能把一張牌放進兩組。' },
  { title: '別人打牌後，我能做什麼？', text: '學完能分清吃、碰、槓，也知道拿了之後要做什麼。', hint: '先看是誰打的：吃只看上家。把那張牌放在連號的前、中、後試試，可能不只一種吃法。吃碰後手中少兩張、桌上多一組，接著打一張，不摸牌。' },
  { title: '聽什麼，不一定現在就能胡', text: '學完能找出自己在等哪些牌，也知道什麼時候不能胡。', hint: '先只看牌型：把每種候選牌放進來，看能不能拆成五組加眼睛。再看資格：剛才是否放過合法胡牌、打出的那張是否還在新聽口裡。' },
  { title: '看懂結算', text: '學完能從結算畫面看懂幾台、誰付多少、下一局誰當莊。', hint: '依序看：哪幾項台數成立 → 誰付款 → 這筆有沒有涉及莊家 → 下一局莊位。數字都來自本局已完成的結算，畫面不會重新算或重複付款。' },
  { title: '帶你打一局', text: '把摸牌、補花、吃牌、胡牌、結算串成完整一局。', hint: '先看目前輪到誰、剛才那張牌是誰打的，再決定摸、補、打或回應。' },
  { title: '換一局，自己試', text: '換一副牌、換成你當莊，這次由你自己判斷。', hint: '每一步先看輪到誰；結算時逐條看台項、誰付款，再看莊家有沒有胡。' },
] as const;
export function recognitionQuestions(transfer: boolean) {
  return [
    { prompt: transfer ? '請找出四筒。' : '請找出六條。', tiles: transfer ? ['4m', '4p', '4s', '5z', 'f5'] : ['6m', '6p', '6s', '6z', 'f1'], answers: [transfer ? 1 : 2], explanation: '看牌面花色與數字，不只看數字；萬、筒、條是不同花色。' },
    { prompt: `桌面標示${transfer ? '下家' : '上家'}剛打出${transfer ? '九條' : '二筒'}。這張在誰的海底？`, tiles: [] as string[], choices: ['上家（左側）', '對家（對面）', '下家（右側）'], answers: [transfer ? 2 : 0], explanation: '海底分家排列，來源看各家的位置。上家在左、下家在右；不是靠牌種猜是誰打的。' },
    { prompt: transfer ? '中、發、白三張，能當一組順子嗎？' : '東、南、西三張，能當一組順子嗎？', tiles: transfer ? ['5z', '6z', '7z'] : ['1z', '2z', '3z'], choices: ['可以，三個字連著排', '不可以，字牌沒有連號順子'], answers: [1], explanation: '字牌沒有連號順子。順子要同花色的一到九連號三張；三張同樣字牌才可湊成一組。' },
  ];
}
export function teachingStep(game: GameState, actor: Seat | 'engine', intent: Intent): GameState {
  const result = applyAction(game, { actor, intent, opId: `lesson-${game.version}-${actor}`, matchId: game.matchId, handId: game.handId, version: game.version });
  if (!result.ok) throw new Error(`INVALID_LESSON_ACTION:${result.error}`);
  return result.state;
}
/** Deliberately fixed lesson wall. Never reads or writes a normal Session. */
export function createTeachingRound(transfer: boolean): GameState {
  const ordinary = DECK.filter(t => !isFlower(t)), flowers = DECK.filter(isFlower);
  const deck = [...ordinary.slice(0, 80), ...flowers, ...ordinary.slice(80)];
  const position = transfer ? 65 : 67, flower = transfer ? 'f5#0' : 'f1#0', at = deck.indexOf(flower);
  [deck[position], deck[at]] = [deck[at], deck[position]];
  return teachingStep(createGame({ deck, dealer: transfer ? 3 : 1, seed: 20261014, matchId: transfer ? 'lesson-transfer' : 'lesson-guided' }), 'engine', { type: 'DEAL' });
}
/** Other seats visibly follow the lesson script: legal discard, then every responder passes. */
export function runTeachingOthers(game: GameState): GameState {
  for (let count = 0; count < 100; count++) {
    if (game.turn === 0 && ['awaitDraw', 'awaitDiscard', 'awaitReplacement'].includes(game.phase)) return game;
    const flow = legalActions(game, 'engine')[0];
    if (flow) { game = teachingStep(game, 'engine', flow); continue; }
    const responder = ([0, 1, 2, 3] as Seat[]).find(s => legalActions(game, s).some(a => a.type === 'PASS'));
    if (responder !== undefined) { game = teachingStep(game, responder, legalActions(game, responder).find(a => a.type === 'PASS')!); continue; }
    const discard = legalActions(game, game.turn).find(a => a.type === 'DISCARD');
    if (!discard) throw new Error('LESSON_SCRIPT_STOPPED');
    game = teachingStep(game, game.turn, discard);
  }
  throw new Error('LESSON_SCRIPT_LIMIT');
}
export function resolveTeachingDiscard(game: GameState): GameState {
  for (let count = 0; game.phase === 'awaitClaims' && count < 8; count++) {
    const flow = legalActions(game, 'engine')[0];
    if (flow) { game = teachingStep(game, 'engine', flow); continue; }
    const seat = ([1, 2, 3] as Seat[]).find(s => legalActions(game, s).some(a => a.type === 'PASS'));
    if (seat === undefined) throw new Error('LESSON_CLAIM_STOPPED');
    game = teachingStep(game, seat, legalActions(game, seat).find(a => a.type === 'PASS')!);
  }
  assertState(game); return game;
}
function physical(kinds: string[]): string[] {
  const used = new Set<string>();
  return kinds.map(k => { const id = DECK.find(t => kindOf(t) === k && !used.has(t)); if (!id) throw new Error('LESSON_TILE_CAPACITY'); used.add(id); return id; });
}
export function compositionTiles(transfer: boolean): string[] {
  return physical(transfer ? ['1s','1s','1s','1s','2m','3m','4m','6p','7p','8p','4z','4z','4z','6z','6z','6z','9m','9m'] : ['1m','2m','3m','4m','5m','6m','1p','2p','3p','7p','8p','9p','5s','5s','5s','7z','7z']);
}
/** Uses the shared frozen hand validator; consumed physical IDs cannot be used twice. */
export function collectGroup(remaining: string[], groups: Meld[], selected: string[]): { remaining: string[]; groups: Meld[] } | null {
  if (groups.length >= 5 || ![3, 4].includes(selected.length) || new Set(selected).size !== selected.length || !selected.every(t => remaining.includes(t))) return null;
  const kind: Meld['kind'] = selected.length === 4 ? 'concealedKong' : selected.every(t => kindOf(t) === kindOf(selected[0])) ? 'pon' : 'chi';
  const meld: Meld = { kind, tiles: [...selected], meldId: `lesson-group-${groups.length}`, fromSeat: kind === 'concealedKong' ? null : 3, sourceEvent: groups.length + 1 };
  const next = [...groups, meld];
  if (!prepareHand([], next, next.length * 3)) return null;
  return { remaining: remaining.filter(t => !selected.includes(t)), groups: next };
}
export function collectPair(remaining: string[], selected: string[]): { remaining: string[]; pair: string[] } | null {
  if (selected.length !== 2 || new Set(selected).size !== 2 || !selected.every(t => remaining.includes(t)) || kindOf(selected[0]) !== kindOf(selected[1])) return null;
  return { remaining: remaining.filter(t => !selected.includes(t)), pair: [...selected] };
}
export const completedComposition = (remaining: string[], pair: string[], groups: Meld[]) => remaining.length === 0 && pair.length === 2 && groups.length === 5 && isWinningHand(pair, groups);
export function invalidHandChoices(transfer: boolean): string[][] {
  const rest = ['4m','5m','6m','1p','2p','3p','7p','8p','9p','5s','5s','5s','7z','7z'];
  return [physical(['1m','2m','3m', ...rest]), physical([...(transfer ? ['1m','2p','3m'] : ['1z','2z','3z']), ...rest])];
}
