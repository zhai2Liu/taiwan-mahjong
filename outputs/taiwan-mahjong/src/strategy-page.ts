import type { Intent, Seat } from './model.js';
import type { Session } from './session.js';
import { SAME_SCORE, type Option, type StrategyReport } from './strategy.js';
import { button, node, scoreLines, tile, tileName } from './view.js';
import { kindOf, seatWind } from './tiles.js';
import { choiceLoss, percent, strategyActionName, strategySection } from './strategy-view.js';
import { CASES, SEARCH_HANDS, bankHand, bankSeed, caseOf, drillUrl, endings, findKey, leanOf, optionOf, play, randomSeed, readParams, rehearse, settle, startHand, summarize, turnOf } from './strategy-drill.js';
import type { Case, Ending, From, Lean, Side, Trial, Turn } from './strategy-drill.js';
import { BANK } from './strategy-bank.js';
import { DUEL } from './strategy-duel.js';
import { GAP } from './strategy-gap.js';
import { PUSH } from './strategy-push.js';
import { CLAIM } from './strategy-claim.js';
import { explain, playRecord, type Exhibit, type Frame, type KeyKind } from './strategy-watch.js';
import { SHOWCASE } from './strategy-showcase.js';
import { listeningDistance } from './terms.js';

/** 每手推敲的畫面。只顯示 turnOf() 給的公開觀察與報告；session 不透明地交回 drill 推進。 */
// ponytail: 不寫 localStorage，進度只在本頁；網址種子可重練同一局。要續練到一半的局，再另定保存格式。
type Stance = Exclude<StrategyReport['stance'], 'aligned'>;
type Entry = { turn: Turn; before: Session; number: number; intent: Intent; label: string; chosen?: string; stance: Stance | null; loss: number | null };
const root = document.querySelector<HTMLElement>('#drill')!, status = document.querySelector<HTMLElement>('#drill-status')!;
/** 看範例實戰時，0 號位改稱示範家。 */
const names = ['你', '右席', '對席', '左席'], relations = ['', '（下家）', '（對家）', '（上家）'];
const meldNames = { chi: '吃', pon: '碰', exposedKong: '明槓', concealedKong: '暗槓', addedKong: '加槓' };
const stances: Record<Stance, { name: string; hint: string; found: string }> = {
  attack: { name: '進攻', hint: '先求自己胡牌，放槍風險其次', found: '最划算的選擇幾乎保留全部進攻力' },
  balance: { name: '攻守兼顧', hint: '讓一點速度，換少一點風險', found: '最划算的選擇讓出一部分進攻力，換來較低的風險' },
  defend: { name: '防守', hint: '先避免放槍，願意放慢甚至拆牌', found: '最划算的選擇讓出一半以上的進攻力，先避開風險' },
};
let session: Session, seed = 0, mode: From = 'key', skipped = 0, entries: Entry[] = [], sample: Case | undefined, compared: Ending[] = [];
/** 這次開頁以來的題庫成績；不存檔。 */
const asked = new Set<number>(), tally = { done: 0, move: 0, stance: 0, leans: [] as Lean[] };
/** 看過的精選實戰：種子 → 主題那一手是否和示範家選一樣（只記第一次）。 */
const watched = new Map<number, boolean>();
/** 最近一次從題庫抽到的種子：題庫含案例的牌局，抽到時當題目，不進案例流程。 */
let drawn = 0;
/** 選錯的題目，每練 AGAIN 題拿出一題重出；選對才移除。 */
const missed = new Set<number>(), AGAIN = 5;
function another(from: From): void {
  if (from !== 'key') { begin(randomSeed(), from); return; }
  const again = tally.done && tally.done % AGAIN === 0 ? [...missed].find(s => s !== seed) : undefined;
  begin(drawn = again ?? bankSeed(asked), 'key', again ? '這題剛才選錯過，再想一次。' : '');
}

/** 每 12 毫秒讓出一次主執行緒，快轉時畫面仍可回應。 */
async function run<T>(work: Generator<void, T>): Promise<T> {
  for (;;) {
    for (const end = performance.now() + 12; performance.now() < end;) { const step = work.next(); if (step.done) return step.value; }
    await new Promise(resolve => setTimeout(resolve));
  }
}
function safely(work: () => Promise<void>): void {
  work().catch(error => { console.error(error); showStart('這一局無法繼續推進，請換一局。'); });
}
/** 換畫面並把焦點帶到標題；純定位、沒有捲動動畫，所以不受 prefers-reduced-motion 影響。 */
function show(panel: HTMLElement, focus = true): void {
  root.replaceChildren(panel);
  if (focus) focusOn(panel.querySelector('h2')!, status.textContent ? status : undefined);
}
function focusOn(heading: HTMLElement, top: HTMLElement = heading): void {
  heading.tabIndex = -1; heading.focus({ preventScroll: true }); top.scrollIntoView({ block: 'start' });
}
const panelOf = (title: string): HTMLElement => { const panel = node('section', 'trial-question'); panel.append(node('h2', '', title)); return panel; };

function showStart(message = '', focus = true): void {
  drawn = 0;
  status.textContent = message; history.replaceState(null, '', location.pathname);
  const panel = panelOf('怎麼開始？'), choices = node('div', 'drill-starts');
  for (const [from, label, text] of [
    ['key', '從關鍵手開始', `直接跳到要取捨的那一手，前面由均衡打法代打。共 ${BANK.length} 題，每題都把牌重洗打過 ${BANK[0].others[0].trial.rounds.toLocaleString('en-US')} 次，確認選對選錯真的有差。`],
    ['start', '從第一手開始', '從起手牌開始，整局每一手都由你決定。'],
  ] as const) {
    const box = node('div'); box.append(button(label, from, () => another(from), from === 'key' ? '' : 'drill-quiet'), node('p', '', text)); choices.append(box);
  }
  const watch = node('div'); watch.append(button('看精選實戰', 'watch', () => showGallery(), 'drill-quiet'),
    node('p', '', `從電腦互打的 ${SHOWCASE.hands.toLocaleString('en-US')} 局裡挑出 ${SHOWCASE.exhibits.length} 局。看得到其中一家的手牌，遇到關鍵抉擇會停下來解說牌效與攻守。`)); choices.append(watch);
  const cases = node('ul', 'drill-cases');
  CASES.forEach((c, i) => { const item = node('li'); item.append(button(`${i + 1}. ${c.title}`, `case-${i}`, () => begin(c.seed, c.from), 'drill-quiet')); cases.append(item); });
  panel.append(choices, node('h3', '', '實際牌局案例'), node('p', '', '五個例子都取自電腦互打的牌局。先自己決定，再看同一副牌照不同打法會怎麼結束。'), cases, node('h3', '', '實測出來的結論'), node('p', '', '點開可以看完整數字。'), rules(), claiming(), strength(), accuracy()); show(panel, focus);
}
/** 整局都照同一種打法，差多少。 */
/** 開頭的實測結論：收合時只看一句話，點開才看表格。 */
function fold(title: string, gist: string, className = ''): HTMLElement {
  const box = node('details', `drill-proof drill-fold ${className}`), head = node('summary'); head.append(node('h3', '', title), node('p', '', gist)); box.append(head); return box;
}
function strength(): HTMLElement {
  const section = fold('照著打有多好？', `平均每局比電腦原本的打法多 ${DUEL.styles.legacy.balancedGain!.toFixed(1)} 分。`), scroll = node('div', 'strategy-scroll'), { balanced, attacker, legacy } = DUEL.styles, [low, high] = legacy.ci95!, [least, most] = attacker.ci95!;
  scroll.append(grid(['整局的打法', '平均每局', '胡牌率', '放槍率'], ([['balanced', '均衡'], ['attacker', '最攻'], ['legacy', '電腦原本'], ['defender', '最守']] as const).map(([key, name]) => { const s = DUEL.styles[key]; return [name, `${s.score > 0 ? '+' : ''}${s.score.toFixed(1)} 分`, percent(s.win), percent(s.dealIn)]; })));
  section.append(node('p', '', `同一副牌打 ${DUEL.hands.toLocaleString('en-US')} 局，只換自己這一家的打法，其他三家都是本站的電腦。`), scroll,
    node('p', '', `照均衡打，平均每局比電腦原本的打法多 ${legacy.balancedGain!.toFixed(1)} 分（95% 區間 ${low.toFixed(1)}～${high.toFixed(1)}）。和最攻比，平均只多 ${attacker.balancedGain!.toFixed(1)} 分（${least.toFixed(1)}～${most.toFixed(1)}），幾乎分不出高下；差別在放槍率少 ${((attacker.dealIn - balanced.dealIn) * 100).toFixed(1)} 個百分點，輸贏起伏比較小。每一手都挑最安全的牌，幾乎胡不了，平均大輸。`));
  return section;
}
const riskBands = PUSH.edges.map((x, i) => i + 1 < PUSH.edges.length ? `${x * 100}～${PUSH.edges[i + 1]! * 100}%` : `${x * 100}% 以上`), distances = ['聽牌', '差一張', '差兩張以上'];
const verdict = ({ gain, margin }: typeof PUSH.cells[number][number], yes = '衝', no = '退') => Math.abs(gain) <= margin ? '差不多' : `${gain > 0 ? yes : no} +${Math.abs(gain).toFixed(0)}`;
/** 可以帶走的通則：同一副牌分別衝和退的實測，加上各種牌真的放槍的比例。 */
function rules(): HTMLElement {
  const section = fold('該衝還是該退？', '聽牌了就衝。差一張聽牌，放槍率 10% 以下才衝。', 'drill-accuracy'), push = node('div', 'strategy-scroll'), danger = node('div', 'strategy-scroll'), whole = (n: number) => n.toLocaleString('en-US');
  push.append(grid(['放槍率', ...distances], riskBands.map((band, i) => [band, ...PUSH.cells.map(row => verdict(row[i]!))])));
  danger.append(grid(['他亮出幾組', '0～1', '2', '3', '4 以上'], ([['ownDiscard', '他自己打過的牌'], ['fewLeft', '字牌，外面最多剩一張'], ['liveHonor', '字牌，外面還有兩張以上'], ['edge', '一、九'], ['suji', '筋牌'], ['plain', '二、八'], ['middle', '三～七']] as const)
    .map(([tag, name]) => [name, ...PUSH.danger[tag].map(({ rate }) => rate === null ? '—' : percent(rate))])));
  section.append(node('p', '', `「衝」是選進攻最好的打法，「退」是改打最安全的一張。${whole(PUSH.hands)} 局裡遇到要冒險的一手，就用同一副牌兩種各打到底，共比了 ${whole(PUSH.count)} 次。直欄是衝的那張打完後離聽牌多遠；「${verdict(PUSH.cells[0]![0]!)}」是衝平均多 ${PUSH.cells[0]![0]!.gain.toFixed(0)} 分。`), push,
    node('p', '', '已經聽牌，平均都該衝。差一張聽牌，放槍率 10% 以下衝，10～20% 衝也只多 1 分左右，20% 以上退。差兩張以上，放槍率 5% 以下衝也只多 1 分左右，5～10% 差不多，10% 以上就退。這是平均；手牌特別大或特別小時，看當時的建議。'),
    node('h4', '', '這張牌大概多危險？'), node('p', '', '牌河打了 8 張以後，這種牌真的放槍給其中一家的比例。三家各查一次再加起來，就是這張的放槍率。'), danger,
    node('p', 'drill-note', '筋牌：他打過同花色差三號的牌，例如他打過四萬，一萬和七萬就是筋牌。對手是本站的電腦，真人的習慣可能不同。'));
  return section;
}
/** 吃碰的通則：同一副牌分別叫和過。 */
function claiming(): HTMLElement {
  const section = fold('該不該吃碰？', '吃碰後更近聽牌一步才值得，沒有更近就放過。', 'drill-accuracy'), scroll = node('div', 'strategy-scroll'), whole = (n: number) => n.toLocaleString('en-US');
  scroll.append(grid(['吃碰後', '更近聽牌一步', '沒有更近'], ['就聽牌', '差一張', '差兩張', '差三張以上'].map((name, i) => [name, ...CLAIM.cells[i]!.map(c => verdict(c, '吃碰', '過'))])));
  section.append(node('p', '', `${whole(CLAIM.hands)} 局裡遇到能吃碰的一手，用同一副牌吃碰和過各打到底，共比了 ${whole(CLAIM.count)} 次。「${verdict(CLAIM.cells[0]![0]!, '吃碰', '過')}」是吃碰平均多 ${CLAIM.cells[0]![0]!.gain.toFixed(0)} 分。`), scroll, node('p', '', '吃碰後會更近聽牌一步，平均就值得；能直接聽牌的差最多。沒有更近，只是換一組牌，平均都該放過。離聽牌越遠，差距越小；還差三張以上時只有 3～4 分。')); return section;
}
/** 這一手落在通則的哪一格；最攻的打法不比最守的危險時不適用。 */
function ruleText({ attacker, defender, options }: StrategyReport): string {
  const pass = options.find(o => o.type === 'PASS'), claim = options.find(o => o.type === 'CHI' || o.type === 'PON'); // 候選已依淨期望分排序，第一個就是最好的吃碰。
  if (pass && claim && pass.shanten >= claim.shanten) {
    const closer = pass.shanten > claim.shanten, cell = CLAIM.cells[Math.min(claim.shanten, 3)]![closer ? 0 : 1]!;
    return `該不該吃碰：${strategyActionName(claim)}，${closer ? '會更近聽牌一步' : '離聽牌沒有更近'}。同類情況實測 ${cell.count.toLocaleString('en-US')} 次，${Math.abs(cell.gain) <= cell.margin ? '吃碰和過平均差不多' : `${cell.gain > 0 ? '吃碰比過' : '過比吃碰'}平均多 ${Math.abs(cell.gain).toFixed(0)} 分`}；這一手以下面的數字為準。`;
  }
  const [low] = PUSH.edges; if (attacker.type !== 'DISCARD' || !attacker.winRate || attacker.dealIn < low! || attacker.dealIn - defender.dealIn < low!) return '';
  const at = PUSH.edges.filter(x => attacker.dealIn >= x).length - 1, row = Math.min(attacker.shanten, 2), cell = PUSH.cells[row]![at]!;
  return `衝還是退：衝是${strategyActionName(attacker)}（放槍率 ${percent(attacker.dealIn)}，打完${['就聽牌', '差一張聽牌', '還差兩張以上聽牌'][row]}），退是${strategyActionName(defender)}。同類情況實測 ${cell.count.toLocaleString('en-US')} 次，${Math.abs(cell.gain) <= cell.margin ? '兩種平均差不多' : `${cell.gain > 0 ? '衝比退' : '退比衝'}平均多 ${Math.abs(cell.gain).toFixed(0)} 分`}；這一手以下面的數字為準。`;
}
/** 建議準不準：模型說的分差，對照同一副牌各打到底的實際分差。 */
function accuracy(): HTMLElement {
  const section = fold('這套建議準不準？', `模型說均衡多 ${GAP.all.predicted.toFixed(1)} 分，實際多 ${GAP.all.actual.toFixed(1)} 分。`, 'drill-accuracy'), scroll = node('div', 'strategy-scroll'), pushing = node('div', 'strategy-scroll'), whole = (n: number) => n.toLocaleString('en-US'), top = GAP.bins.at(-1)!;
  const rows = PUSH.cells.map(row => { const mean = (key: 'predicted' | 'gain') => row.reduce((n, c) => n + c.count * c[key], 0) / row.reduce((n, c) => n + c.count, 0); return { predicted: mean('predicted'), actual: mean('gain') }; }), ready = rows[1]!;
  pushing.append(grid(['打完後', '模型說衝多', '實際多'], rows.map(({ predicted, actual }, i) => [distances[i]!, `${predicted.toFixed(1)} 分`, `${actual.toFixed(1)} 分`])));
  scroll.append(grid(['模型說多', '比較次數', '實際多'], GAP.bins.map(({ predicted, count, actual, margin }) => [`${predicted.toFixed(1)} 分`, whole(count), `${actual.toFixed(1)} 分（±${margin.toFixed(1)}）`])));
  section.append(node('p', '', `另外打 ${whole(GAP.hands)} 局來驗證：抽出 ${whole(GAP.all.count)} 個決定，把均衡建議和另一個選擇用同一副牌各打到底。`), scroll,
    node('p', '', `平均下來，模型說均衡多 ${GAP.all.predicted.toFixed(1)} 分，實際多 ${GAP.all.actual.toFixed(1)} 分。模型說差越多，實際就差越多；說差不到 1 分的，選哪個都差不多。`),
    node('h4', '', '哪裡會估太高？'), pushing, node('p', '', `差一張聽牌時，模型把「衝」的好處平均高估 ${(ready.predicted - ready.actual).toFixed(1)} 分。這種牌如果衝只贏一兩分，就當成差不多。另外，模型說差 ${top.from} 分以上的，實際平均少 ${(top.predicted - top.actual).toFixed(1)} 分，但該選哪個不變。`), node('p', 'drill-note', '這是很多局的平均，單獨一局還是看牌運。對手是本站的電腦，不是真人。'));
  return section;
}
function begin(nextSeed: number, from: From, message = '', focus = true): void {
  mode = from; names[0] = from === 'watch' ? '示範家' : '你';
  safely(async () => {
    if (from === 'watch') {
      const exhibit = SHOWCASE.exhibits.find(e => e.seed === nextSeed);
      if (!exhibit) { showGallery(message || '這一局不在精選清單裡，請從下面挑一局。', focus); return; }
      root.replaceChildren(); const frames = await run(playRecord(exhibit));
      history.replaceState(null, '', drillUrl(nextSeed, from)); status.textContent = message; showWatch(exhibit, frames, focus); return;
    }
    root.replaceChildren(); status.textContent = from === 'key' ? '正在往後找攻守需要取捨的一手…' : '正在發牌…';
    const found = from === 'key' ? await run(findKey(nextSeed)) : null;
    if (from === 'key' && !found) message += `往後找了 ${SEARCH_HANDS} 局，沒有遇到攻守取捨夠大的一手，改從第一手開始。`;
    seed = found?.seed ?? nextSeed; asked.add(seed); skipped = found?.skipped ?? 0; entries = [];
    session = found?.session ?? await run(settle(startHand(seed)));
    sample = seed === drawn ? undefined : caseOf(seed, found ? 'key' : 'start');
    compared = sample ? await run(endings(session, seed, sample.from)) : [];
    if (sample) message += `案例：${sample.title}。`;
    if (skipped) message += `前 ${skipped} 手由均衡打法代打，從這一手開始換你。`;
    history.replaceState(null, '', drillUrl(seed, found ? 'key' : 'start'));
    showTurn(message, focus);
  });
}
function next(intent: Intent): void {
  // 先鎖住整個畫面，避免推進途中重複送出。
  root.querySelectorAll<HTMLButtonElement>('button').forEach(b => { b.disabled = true; });
  safely(async () => { session = await run(play(session, intent)); showTurn(); });
}

function tiles(ids: string[], size = 'tile-small'): HTMLElement {
  const row = node('div', 'tile-row'); ids.forEach(id => row.append(tile(id, size))); return row;
}
function sorted(ids: string[]): string[] {
  const order = (id: string) => 'mpsz'.indexOf(kindOf(id)[1]) * 10 + Number(id[0]);
  return [...ids].sort((a, b) => order(a) - order(b) || (a < b ? -1 : 1));
}
function row(label: string, content: HTMLElement | string): HTMLElement {
  const line = node('div', 'drill-row'); line.append(node('span', 'drill-label', label), content); return line;
}
function board(o: Turn['observation']): HTMLElement {
  const table = node('div', 'drill-board'), since = o.players[0].discardHistory.at(-1)?.eventSeq ?? Infinity;
  for (const seat of [1, 2, 3, 0] as Seat[]) {
    const player = o.players[seat], box = node('section', 'drill-player'), melds = node('div', 'tile-row'), river = node('div', 'tile-row');
    const title = `${names[seat]}${relations[seat]}・${tileName(seatWind(seat, o.dealer))}風`;
    box.setAttribute('aria-label', title);
    const head = node('h3', '', title); if (seat === o.dealer) head.append(node('span', 'drill-dealer', '莊家'));
    for (const meld of player.melds) {
      const group = node('div', 'drill-meld'); group.append(node('span', '', meldNames[meld.kind]));
      ('tiles' in meld ? meld.kind === 'chi' ? sorted(meld.tiles) : meld.tiles : Array<null>(meld.count).fill(null)).forEach(id => group.append(tile(id, 'tile-small')));
      melds.append(group);
    }
    for (const discard of player.discardHistory) {
      const fresh = seat !== 0 && discard.eventSeq > since, face = tile(discard.tileId, `tile-small ${fresh ? 'is-fresh' : ''} ${discard.claimedBy === null ? '' : 'is-claimed'}`);
      if (fresh || discard.claimedBy !== null) face.setAttribute('aria-label', `${tileName(discard.tileId)}（${[fresh && '新打出', discard.claimedBy !== null && '已被拿走'].filter(Boolean).join('、')}）`);
      river.append(face);
    }
    box.append(head, row('花牌', player.flowers.length ? tiles(player.flowers) : '無'), row('牌組', player.melds.length ? melds : '無'), row('捨牌', player.discardHistory.length ? river : '還沒打牌'));
    if (seat) box.append(row('暗牌', `${player.concealedCount} 張`));
    table.append(box);
  }
  return table;
}
function facts(o: Turn['observation']): HTMLElement {
  const list = node('ul', 'drill-facts');
  for (const text of [`${tileName(o.roundWind)}圈`, `莊家：${names[o.dealer]}`, `${names[0]}是${tileName(seatWind(0, o.dealer))}風`, `還可摸 ${o.available} 張`]) list.append(node('li', '', text));
  return list;
}
const legend = () => node('p', 'drill-note', `捨牌底下粗線＝${names[0]}上次打牌後新打出的牌；虛線框＝已被吃碰槓或胡走。`);

function intentLabel(intent: Intent): string {
  switch (intent.type) {
    case 'DISCARD': return `打${tileName(intent.tileId)}`;
    case 'PASS': return '過';
    case 'CHI': case 'PON': return `${intent.type === 'CHI' ? '吃' : '碰'}：用${sorted(intent.ownTiles).map(tileName).join('、')}`;
    case 'KAN_OPEN': case 'KAN_CLOSED': return `${intent.type === 'KAN_OPEN' ? '明槓' : '暗槓'} ${tileName(intent.ownTiles[0])}`;
    case 'KAN_ADDED': return `加槓 ${tileName(intent.tileId)}`;
    default: return intent.type;
  }
}
function radio(name: string, value: string, disabled = false): HTMLInputElement {
  const input = node('input'); input.type = 'radio'; input.name = name; input.value = value; input.disabled = disabled; return input;
}

function showTurn(message = '', focus = true): void {
  const turn = turnOf(session), o = turn.observation, number = skipped + entries.length + 1;
  status.textContent = message;
  if (turn.kind === 'over') { showResult(turn, focus); return; }
  const offer = o.lastDiscard ?? o.offeredKong;
  const offered = offer ? `${names[offer.seat]}${o.offeredKong ? '加槓' : '打出'}${tileName(offer.tileId)}` : '';
  const panel = panelOf(turn.kind === 'win' ? `${offered ? `${offered}，` : ''}可以胡牌了` : `第 ${number} 手：${offered ? `${offered}，${turn.report ? '要吃碰嗎？' : '要槓嗎？'}` : '輪到你出牌'}`);
  panel.append(facts(o), board(o), legend());
  if (turn.kind === 'win') {
    const win = o.legalActions.find(a => a.type === 'WIN')!;
    panel.append(node('h3', '', '你的手牌'), tiles(sorted(o.self.concealed), 'tile-hand'), node('p', '', '能胡就胡，這一手不用推敲。'),
      button('胡牌', 'win', () => next(win), 'drill-confirm'));
  } else panel.append(decision(turn, number));
  const leave = button('放下這局，重新選擇', 'leave', () => showStart(), 'drill-link');
  panel.append(leave); show(panel, focus);
}

function decision(turn: Turn, number: number): HTMLElement {
  const o = turn.observation, form = node('form', 'drill-form'), intents = new Map<string, Intent>();
  const pick = (intent: Intent) => { const key = String(intents.size); intents.set(key, intent); return radio('choice', key); };
  const claims = o.legalActions.filter(a => a.type !== 'DISCARD'), drops = new Map(o.legalActions.flatMap(a => a.type === 'DISCARD' ? [[a.tileId, a] as const] : []));
  if (turn.report) {
    const group = node('fieldset'), options = node('div', 'drill-stances'); group.append(node('legend', '', '一、先判斷態勢'), options);
    for (const [value, { name, hint }] of Object.entries(stances)) {
      const label = node('label', 'drill-option'), text = node('span'); text.append(node('strong', '', name), node('span', '', hint));
      label.append(radio('stance', value), text); options.append(label);
    }
    form.append(group);
  }
  const group = node('fieldset'), hand = node('div', 'drill-hand');
  group.append(node('legend', '', `${turn.report ? '二、再選' : '選'}${drops.size ? '要打的牌' : '要不要拿這張牌'}`));
  if (claims.length) {
    const options = node('div', 'drill-claims');
    for (const intent of claims) { const label = node('label', 'drill-option'); label.append(pick(intent), node('span', '', intentLabel(intent))); options.append(label); }
    group.append(options);
    if (claims.some(a => a.type.startsWith('KAN'))) group.append(node('p', 'drill-note', '槓可以選，但量化模型不含槓，選了不計差距。'));
    if (claims.some(a => a.type === 'CHI' || a.type === 'PON')) group.append(node('p', 'drill-note', '吃或碰之後，下一步再選要打哪一張。'));
  }
  if (!drops.size) group.append(node('h3', '', '你的手牌'));
  for (const id of sorted(o.self.concealed)) {
    if (!drops.size) { hand.append(tile(id, 'tile-hand')); continue; }
    const drop = drops.get(id), label = node('label', `drill-tile ${drop ? '' : 'is-banned'}`), mark = node('span', 'drill-mark', drop ? '✓' : '禁'); mark.setAttribute('aria-hidden', 'true');
    label.append(drop ? pick(drop) : radio('choice', '', true), tile(id, 'tile-hand'), mark); hand.append(label);
  }
  group.append(hand);
  if (drops.size && drops.size < o.self.concealed.length) group.append(node('p', 'drill-note', '標「禁」的牌，是剛吃碰後依桌規這一手不能打的牌。'));
  const missing = node('p', 'drill-missing'); missing.setAttribute('role', 'alert');
  const confirm = node('button', 'drill-confirm', '確定'); confirm.type = 'submit';
  form.append(group, missing, confirm);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const picked = (name: string) => form.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value;
    const stance = picked('stance') as Stance | undefined, intent = intents.get(picked('choice') ?? '');
    const lacking = turn.report && !stance ? 'stance' : intent ? '' : 'choice';
    missing.textContent = lacking ? lacking === 'stance' ? '先選一個態勢，猜的也可以，再按確定。' : '再選一個動作，就可以按確定。' : '';
    if (lacking) { form.querySelector<HTMLElement>(`input[name="${lacking}"]:enabled`)!.focus(); return; }
    form.querySelectorAll('fieldset').forEach(f => { f.disabled = true; }); confirm.remove();
    const option = turn.report && optionOf(turn.report, intent!);
    const entry: Entry = { turn, before: session, number, intent: intent!, label: intentLabel(intent!), chosen: option?.id, stance: stance ?? null, loss: option ? choiceLoss(turn.report!, option.id) : null };
    entries.push(entry); status.textContent = ''; form.after(reveal(entry)); focusOn(root.querySelector('.drill-reveal h3')!);
  });
  return form;
}

function gapText({ turn: { report }, chosen, loss }: Entry): string {
  if (!report) return '這一手只能槓或過，量化模型沒有可比較的選項，不計差距。';
  const best = strategyActionName(report.balanced);
  if (loss === null) return `你選了槓。量化模型不含槓，這一手不計差距；其餘選擇以「${best}」最划算。`;
  if (chosen === report.balanced.id) return `你選的就是均衡建議：${best}。`;
  return loss < SAME_SCORE ? `均衡建議是${best}，和你的選擇${loss < 0.05 ? '差不到 0.1' : `只差 ${loss.toFixed(1)}`} 分，在模型誤差內，可以當成一樣好。`
    : `均衡建議是${best}，你的選擇期望少 ${loss.toFixed(1)} 分，算${leanNames[leanOf(report, chosen)!].slice(0, 2).join('：')}。`;
}
const leanNames: Record<Lean, [name: string, why: string, tip: string]> = {
  push: ['太拚', '多求一點胡牌，放槍的代價更大', '先看這張的放槍率划不划算'], safe: ['太保守', '少冒一點風險，胡牌的機會掉更多', '先看胡牌率掉了多少'],
  worse: ['兩頭吃虧', '進攻沒有比較好，整體風險也沒有比較低', '先排除胡牌機會較少、風險又沒降低的選擇'] };
/** 選錯的手偏向哪一邊；三手以上且過半同一邊才給提醒。 */
function leanText(leans: Lean[], unit: string): string {
  const rows = (['push', 'safe', 'worse'] as const).map(k => [k, leans.filter(l => l === k).length] as const).filter(([, n]) => n), most = rows.find(([, n]) => leans.length >= 3 && n * 2 > leans.length);
  return `有差距的 ${leans.length} ${unit}：${rows.map(([k, n]) => `${n} ${unit}${leanNames[k][0]}`).join('、')}。${most ? `你多半是${leanNames[most[0]][0]}，下次${leanNames[most[0]][2]}。` : ''}`;
}
function stanceText({ turn: { report }, stance }: Entry): string {
  if (!report || !stance) return '';
  if (report.stance === 'aligned') return '態勢：這一手攻守沒有衝突，同一個選擇兩邊都最好，怎麼判斷都說得通。';
  if (!report.attacker.winRate) return `態勢：這一手已經沒有胡牌機會，只剩防守${stance === 'defend' ? '，你判斷正確' : ''}。`;
  const found = stances[report.stance];
  return stance === report.stance ? `態勢：你判斷${found.name}，和量化結果一致：${found.found}。`
    : `態勢：你判斷${stances[stance].name}，量化結果偏向${found.name}：${found.found}。對照下面的數字，看看差在哪裡。`;
}
function reveal(entry: Entry): HTMLElement {
  const section = node('section', 'drill-reveal'), { report } = entry.turn, actions = node('div', 'drill-actions');
  section.append(node('h3', '', '量化結果'), node('p', 'drill-verdict', gapText(entry)));
  const bank = report && mode === 'key' && entry === entries[0] ? bankHand(seed) : undefined;
  if (report) { section.append(node('p', '', stanceText(entry))); const rule = ruleText(report); if (rule) section.append(node('p', '', rule)); }
  if (bank) {
    tally.done++; tally.move += Number(entry.loss !== null && entry.loss < SAME_SCORE); tally.stance += Number(entry.stance === report!.stance);
    const lean = leanOf(report!, entry.chosen); if (lean) { tally.leans.push(lean); missed.add(seed); } else missed.delete(seed);
    section.append(measured(report!, bank, entry.chosen));
    if (entry.chosen && entry.chosen !== report!.balanced.id && !bank.others.some(x => x.id === entry.chosen)) section.append(retry(entry, '你的選擇也測一次'));
    section.append(node('p', '', `這次練了 ${tally.done} 題：${tally.move} 題選得和均衡一樣好，${tally.stance} 題態勢判斷一致。${tally.leans.length ? leanText(tally.leans, '題') : ''}`));
  }
  if (report) section.append(strategySection(report, 0, entry.chosen));
  if (bank && !sample) actions.append(button('下一題', 'skip', () => another('key')));
  actions.append(button('照我的選擇繼續', 'mine', () => next(entry.intent), bank && !sample ? 'drill-quiet' : ''));
  if (report && entry.chosen !== report.balanced.id) actions.append(button('改照均衡建議繼續', 'balanced', () => next(report.balanced.intent), 'drill-quiet'));
  if (sample) actions.append(button('直接看案例結局', 'ending', () => showCase(), 'drill-quiet'));
  section.append(actions); return section;
}

const share = (n: number) => `${n > 0 && n < 0.01 ? (n * 100).toFixed(1) : Math.round(n * 100)}%`;
const sideCells = ({ win, dealIn, score }: Side) => [share(win), share(dealIn), `${score > 0 ? '+' : ''}${score.toFixed(1)}`];
/** 題庫的實測對照。對手手牌固定，剛好有人在等的牌會次次放槍，平均分差跟著灌水；這時改講當時估計的放槍率，不拿分差當成效。 */
function trialTable(rows: [name: string, side: Side][]): HTMLElement {
  const scroll = node('div', 'strategy-scroll'); scroll.append(grid(['打法', '胡牌率', '放槍率', '平均得失'], rows.map(([name, side]) => [name, ...sideCells(side)]))); return scroll;
}
function gainLine(name: string, { gain, margin }: Pick<Trial, 'gain' | 'margin'>): HTMLElement {
  const line = node('p', 'drill-effect'); line.append(`均衡比${name}平均多 `, node('strong', '', gain.toFixed(1)), ` 分（誤差約 ±${margin.toFixed(1)}）`); return line;
}
/** 幾乎每次都放槍＝這局真的有人在等這張，分差不能當成一般情況的成效。 */
const STRUCK = 0.95;
const struck = (o: Option): string => `${strategyActionName(o)}每次都放槍：這局真的有人在等這張。當時看不到，只能估計放槍率是 ${percent(o.dealIn)}，大約 ${Math.max(2, Math.round(1 / o.dealIn))} 次會中 1 次，這局剛好中了。`;
function measured({ balanced, options }: StrategyReport, { others }: NonNullable<ReturnType<typeof bankHand>>, chosen?: string): HTMLElement {
  const section = node('section', 'drill-proof'), name = (id: string) => strategyActionName(options.find(o => o.id === id)!), mine = (id: string) => id === chosen ? '【你的選擇】' : '';
  section.append(node('h4', '', '重洗實測'));
  for (const { id, trial } of others) section.append(trial.other.dealIn > STRUCK ? node('p', 'drill-effect', struck(options.find(o => o.id === id)!)) : gainLine(name(id), trial));
  section.append(trialTable([[`${name(balanced.id)}（均衡）${mine(balanced.id)}`, others[0].trial.own], ...others.map(({ id, trial }): [string, Side] => [`${name(id)}${mine(id)}`, trial.other])]), node('p', 'drill-note', `停在這一手，各家手牌不變，把還沒摸的牌重洗 ${others[0].trial.rounds.toLocaleString('en-US')} 次；只換這一手，之後都照均衡打法打完。`));
  return section;
}

function outcome({ settlement }: Pick<Turn['observation'], 'settlement'>): { title: string; payer: string } {
  const { winner, source, delta } = settlement!, lost = source === 'ron' || source === 'robKong' ? delta.findIndex(n => n < 0) : -1;
  const how = { draw: '', selfDraw: '自摸', ron: '胡牌', robKong: '搶槓胡', sevenFlowers: '七搶一', eightFlowers: '八仙過海' }[source];
  return { title: winner === null ? '流局' : `${names[winner]}${how}`, payer: lost < 0 ? '' : `${names[lost]}${source === 'ron' ? '放槍' : '被搶槓'}` };
}
const signed = (n: number) => `${n > 0 ? '+' : ''}${n}`;
/** 同一副牌、不同打法的結局。含事後才知道的結果，只能放在打完或學習者選擇看結局之後。 */
function caseSection({ from, lesson }: Case): HTMLElement[] {
  const section = node('section', 'drill-ending strategy-section'), scroll = node('div', 'strategy-scroll'), whole = from === 'start';
  section.setAttribute('aria-label', '案例結局對照');
  scroll.tabIndex = 0; scroll.setAttribute('role', 'region'); scroll.setAttribute('aria-label', '案例結局表，可左右捲動');
  scroll.append(grid(['打法', '得失', '這局結局'], compared.map(({ name, option, observation }) => {
    const { title, payer } = outcome(observation), { externalTile, delta } = observation.settlement!, mine = option && option.id === entries[0]?.chosen;
    return [`${name}${option ? `：${strategyActionName(option)}` : ''}${mine ? '【你的選擇】' : ''}`, signed(delta[0]), `${title}${payer ? `（${payer}${tileName(externalTile!)}）` : ''}`];
  })));
  const first = entries[0], bank = bankHand(seed);
  section.append(node('h3', '', whole ? '同一副牌，換個打法會怎樣' : '這一局實際打到底'), node('p', 'strategy-note', whole ? '整局從頭到尾都用同一種打法。' : `只換第 ${skipped + 1} 手，之後都照均衡打法打完。`), scroll, node('p', '', lesson),
    node('p', 'strategy-note', `單局結果看牌運，不能證明哪種打法比較好${whole ? '' : '；這一手到底差多少，看上面的重洗實測'}。`));
  return !whole && bank && first?.turn.report ? [measured(first.turn.report, bank, first.chosen), section] : [section];
}
function endActions(): HTMLElement {
  const actions = node('div', 'drill-actions'), following = sample && CASES[(CASES.indexOf(sample) + 1) % CASES.length];
  actions.append(following ? button('下一個案例', 'next', () => begin(following.seed, following.from)) : button(mode === 'key' ? '下一題' : '下一局', 'next', () => another(mode)),
    button('同一局重練', 'again', () => begin(seed, mode), 'drill-quiet'), button('換開始方式', 'leave', () => showStart(), 'drill-quiet'));
  return actions;
}
function showCase(): void {
  const panel = panelOf(`案例結局：${sample!.title}`); status.textContent = '';
  panel.append(...caseSection(sample!), endActions()); show(panel);
}
/** 結算說明：怎麼胡、幾台、四家得失。 */
function settled(o: Turn['observation'], note: string): HTMLElement[] {
  const { delta, score, externalTile } = o.settlement!, { payer } = outcome(o);
  return [...score ? [node('p', '', `${externalTile ? `胡${tileName(externalTile)}，` : ''}${payer ? `${payer}，` : ''}${score.tai} 台${score.items.length ? `（${scoreLines(score).map(i => i.reason).join('、')}）` : ''}。`)] : [],
    node('p', '', `本局得失：${delta.map((n, seat) => `${names[seat]} ${signed(n)}`).join('，')}。${note}`)];
}

const keyNames: Record<KeyKind, [title: string, lead: string]> = {
  tradeoff: ['攻守取捨', '最攻的打法和比較安全的打法不是同一個，要決定讓出多少進攻。'],
  value: ['牌效以外的考量', '有效牌最多的打法，這一手不是最划算的。'],
  claim: ['吃碰還是放過', '拿進這張牌，還是留著手牌比較好？'],
  efficiency: ['牌效選擇', '幾張牌離聽牌一樣遠，差別在留下多少有效牌。'],
};
function moveText({ observation: o, move }: Frame): string {
  if (o.settlement) { const { title, payer } = outcome(o); return `本局結束：${title}${payer ? `（${payer}）` : ''}`; }
  if (!move) return '開局';
  if (move.type !== 'MELD') return `${names[move.seat]}${move.type === 'DRAW' ? '摸到' : '打出'}${tileName(move.tileId)}`;
  const { meld } = move, ids = 'tiles' in meld ? meld.kind === 'chi' ? sorted(meld.tiles) : meld.tiles.slice(0, 1) : [];
  return `${names[move.seat]}${meldNames[meld.kind]}${ids.map(tileName).join('')}`;
}
const decided = (intent: Intent) => intent.type === 'WIN' ? '胡牌' : intent.type === 'PASS' ? '不拿' : intentLabel(intent);
function shownHand({ observation: o, move, decision }: Frame): HTMLElement {
  const drawn = move?.type === 'DRAW' ? move.tileId : '', picked = decision?.intent.type === 'DISCARD' ? decision.intent.tileId : '';
  const row = node('div', 'tile-row drill-shown');
  for (const id of [...sorted(o.self.concealed.filter(t => t !== drawn)), ...drawn ? [drawn] : []]) {
    const face = tile(id, `tile-hand ${id === drawn ? 'is-drawn' : ''} ${id === picked ? 'is-picked' : ''}`), marks = [id === drawn && '剛摸到', id === picked && '決定打這張'].filter(Boolean);
    if (marks.length) face.setAttribute('aria-label', `${tileName(id)}（${marks.join('、')}）`);
    row.append(face);
  }
  return row;
}
/** 同類情況的實際平均差距；兩邊都用同一副牌打到底，不是模型估計。 */
function evidence({ theme }: Exhibit): string {
  const { count, gain, margin } = SHOWCASE.themes[theme];
  return `${SHOWCASE.hands.toLocaleString('en-US')} 局裡有 ${count.toLocaleString('en-US')} 次類似情況，示範家的選法平均多 ${gain.toFixed(1)} 分（誤差約 ±${margin.toFixed(1)}）。`;
}
/** 選對的好處。防守類看危險牌會不會放槍；重洗時對手手牌固定，危險牌次次放槍，平均分差會灌水，所以不拿來當成效。 */
function effect({ theme, trial: { gain, margin } }: Exhibit): HTMLElement {
  const line = node('p', 'drill-effect'), { struck } = SHOWCASE.themes[theme];
  if (struck) line.append('同類情況中，危險牌當場放槍 ', node('strong', '', share(struck[1])), '，示範家的選法只有 ', node('strong', '', share(struck[0])));
  else line.append('選對這一手，平均多 ', node('strong', '', gain.toFixed(1)), ` 分（誤差約 ±${margin.toFixed(1)}）`);
  return line;
}
/** 沒看過的局只標題型：主題名稱（例如「忍住不吃碰」）和防守類的放槍數字會洩漏答案。 */
const asksOf = ({ theme }: Exhibit): string => ({ efficiency: '要丟哪一張', waitWide: '要丟哪一張', callFaster: '要不要吃碰', callTenpai: '要不要吃碰', hold: '要不要吃碰', holdTenpai: '要不要吃碰' } as Record<string, string>)[theme] ?? '冒險還是避開';
/** 精選清單。 */
function showGallery(message = '', focus = true): void {
  names[0] = '示範家'; mode = 'watch'; status.textContent = message; history.replaceState(null, '', location.pathname);
  const panel = panelOf('精選實戰'), list = node('ul', 'drill-gallery');
  panel.append(node('p', '', `四家都由電腦打，共 ${SHOWCASE.hands.toLocaleString('en-US')} 局、${Math.round(SHOWCASE.decisions / 10_000)} 萬個決定。先找出選對選錯平均真的有差的 ${Object.keys(SHOWCASE.themes).length} 種情況，再各挑差別最清楚、結局也看得懂的牌局。`),
    node('p', 'drill-note', '卡片上「平均多幾分」的算法：停在那一手，各家手牌不變，把還沒摸的牌重洗 1,000 次，每種打法都打到底，比較平均得失。'), button('換開始方式', 'leave', () => showStart(), 'drill-quiet'));
  if (watched.size) panel.append(node('p', 'drill-verdict', `這次看過 ${watched.size} 局，主題那一手和示範家選一樣的有 ${[...watched.values()].filter(Boolean).length} 局。`));
  for (const exhibit of SHOWCASE.exhibits) {
    const same = watched.get(exhibit.seed), item = node('li'), hand = tiles(sorted(exhibit.hand)); hand.setAttribute('role', 'img'); hand.setAttribute('aria-label', `主題那一手的手牌：${sorted(exhibit.hand).map(tileName).join('、')}`);
    hand.querySelectorAll('.tile').forEach(face => face.setAttribute('aria-hidden', 'true'));
    item.append(node('p', 'drill-tag', same === undefined ? asksOf(exhibit) : `${SHOWCASE.themes[exhibit.theme].name}・看過，選${same ? '一樣' : '不同'}`), node('h3', '', exhibit.title), hand, node('p', '', exhibit.look), ...same === undefined && SHOWCASE.themes[exhibit.theme].struck ? [] : [effect(exhibit)], node('p', 'drill-note', evidence(exhibit)),
      button('看這一局', `show-${exhibit.seed}`, () => begin(exhibit.seed, 'watch'), 'drill-quiet'));
    item.querySelector('button')!.setAttribute('aria-label', `看這一局：${exhibit.title}`); list.append(item);
  }
  panel.append(list); show(panel, focus);
}
/** 主題那一手的成效：重洗牌山的對照、這局實際的結局，加上同類情況的平均。 */
function proof(exhibit: Exhibit, frame: Frame, end: Turn['observation'], answer: string): HTMLElement {
  const section = node('section', 'drill-proof'), { better, same, struck } = SHOWCASE.themes[exhibit.theme], { options, balanced } = frame.decision!.report!;
  const results = [
    { id: balanced.id, side: exhibit.trial.own, result: end.settlement! },
    { ...exhibit.other, side: exhibit.trial.other },
    ...(exhibit.extra ?? []),
  ];
  const name = (id: string) => strategyActionName(options.find(o => o.id === id)!);
  const endings = results.map(({ id, result }) => {
    const { title, payer } = outcome({ settlement: result });
    return `${name(id)}，${title}${payer ? `（${payer}${result.externalTile ? tileName(result.externalTile) : ''}）` : ''}，${signed(result.delta[0])} 分`;
  });
  section.append(node('h4', '', '這一手的成效'), effect(exhibit),
    trialTable(results.map(({ id, side }) => [name(id) + (id === answer ? '【你的選擇】' : ''), side])),
    node('p', 'drill-note', `停在這一手，各家手牌不變，把還沒摸的牌重洗 ${exhibit.trial.rounds.toLocaleString('en-US')} 次；只換這一手，之後都照均衡打法打完。${struck ? `這局${name(exhibit.other.id)}每次都放槍，因為有人在等這張牌。當時看不到，只能照估計判斷。` : ''}`),
    node('p', '', `這局實際結局：${endings.join('；')}。`), node('p', '', exhibit.lesson),
    node('p', '', `${evidence(exhibit)}單局來看，${share(better)} 較好、${share(same)} 一樣、${share(1 - better - same)} 較差。`), node('p', 'drill-note', '精選實戰特地挑結局也看得懂的牌局；選對了，單獨一局還是可能輸。')); return section;
}
/** 主題以外的關鍵抉擇：另一個選擇重洗後差多少；事後看示範家選差了也照實寫。 */
function stopProof({ balanced, options }: StrategyReport, { other, trial }: NonNullable<Exhibit['keys'][number]['effect']>): HTMLElement {
  const section = node('section', 'drill-proof'), rival = options.find(o => o.id === other)!, name = strategyActionName(rival), { gain, margin } = trial;
  section.append(node('h4', '', '這一手的成效'), trial.other.dealIn > STRUCK ? node('p', 'drill-effect', struck(rival)) : gain > 0 ? gainLine(name, trial)
    : node('p', '', `事後看，${name}比較好：重洗後平均多 ${(-gain).toFixed(1)} 分（誤差約 ±${margin.toFixed(1)}）。當時估計是${strategyActionName(balanced)}多 ${(balanced.net - rival.net).toFixed(1)} 分；對手的手牌看不到，估計有失準的時候。`),
    trialTable([[`${strategyActionName(balanced)}（示範家）`, trial.own], [name, trial.other]]), node('p', 'drill-note', `停在這一手，各家手牌不變，把還沒摸的牌重洗 ${trial.rounds.toLocaleString('en-US')} 次；只換這一手，之後都照均衡打法打完。`)); return section;
}
function keySection(frame: Frame, order: string): HTMLElement {
  const [title, lead] = keyNames[frame.key!], { candidates, notes } = explain(frame), { intent, number, report } = frame.decision!;
  const section = node('section', 'drill-key'), list = node('ul');
  section.append(node('h3', '', `關鍵抉擇 ${order}：${title}`), node('p', '', `第 ${number} 手。${lead}`), shownHand(frame), node('p', 'drill-verdict', `示範家決定：${decided(intent)}。`), node('h4', '', '牌效怎麼看'));
  for (const { option, role, analysis } of candidates) {
    const box = node('div', 'drill-candidate'), waits = node('div', 'tile-row'), live = analysis.effectiveTiles.filter(t => t.count);
    for (const { kind, count } of live) { const item = node('span', 'drill-wait'); item.append(tile(kind, 'tile-small'), node('span', '', `${count} 張`)); waits.append(item); }
    box.append(node('p', '', `${strategyActionName(option)}（${role}）`), node('p', 'drill-note', `${listeningDistance(analysis.shanten)}，有效牌 ${live.length} 種 ${analysis.improving} 張`), waits); section.append(box);
  }
  notes.forEach(text => list.append(node('li', '', text)));
  section.append(node('p', 'drill-note', '有效牌＝拿到後更接近聽牌或胡牌的牌；張數只算還沒現身的，不代表一定摸得到。'), list, node('h4', '', '攻守怎麼看'), strategySection(report!, 0));
  return section;
}
/** 主題那一手先讓人選，選完才看示範家的決定與成效；選項依名稱排，不把答案固定在第一個。 */
function quiz(frame: Frame, order: string, look: string, answer: (id: string) => void): HTMLElement {
  const section = node('section', 'drill-key'), picks = node('div', 'drill-actions'), options = explain(frame).candidates.map(c => c.option).sort((a, b) => a.id < b.id ? -1 : 1);
  options.forEach(o => picks.append(button(strategyActionName(o), `pick-${o.id}`, () => answer(o.id), 'drill-quiet')));
  section.append(node('h3', '', `關鍵抉擇 ${order}：換你選`), node('p', '', `第 ${frame.decision!.number} 手。${look}`), shownHand({ ...frame, decision: null }), node('h4', '', '你會怎麼打？'), picks); return section;
}
const PLAY_MS = 1000;
/** 照牌譜重播，播放只是換格；停在關鍵抉擇與結尾。 */
function showWatch(exhibit: Exhibit, frames: Frame[], focus: boolean): void {
  const keys = frames.flatMap((f, i) => f.key ? [i] : []), main = frames.findIndex(f => f.decision?.number === exhibit.main), last = frames.length - 1, following = SHOWCASE.exhibits[(SHOWCASE.exhibits.indexOf(exhibit) + 1) % SHOWCASE.exhibits.length], panel = panelOf(exhibit.title), stage = node('div'), jumps = node('ul', 'drill-cases'), bar = node('div', 'drill-watch-bar'), caption = node('p', 'drill-caption'), buttons = node('div', 'drill-actions');
  let at = 0, playing = false, timer = 0, answer = '';
  const go = (to: number, jump = false) => {
    at = Math.max(0, Math.min(last, to));
    const held = document.activeElement, frame = frames[at], { observation: o, decision, key } = frame, order = keys.indexOf(at);
    if (key || at === last) playing = false;
    stage.replaceChildren(facts(o), board(o), legend());
    const asking = at === main && !answer, place = `${order + 1}／${keys.length}`;
    if (asking) stage.append(quiz(frame, place, exhibit.look, id => { answer = id; if (!watched.has(exhibit.seed)) watched.set(exhibit.seed, id === decision!.report!.balanced.id); go(at, true); }));
    else if (key) {
      const section = keySection(frame, place);
      if (at === main) {
        const { options, balanced } = decision!.report!, mine = options.find(x => x.id === answer)!;
        section.querySelector('.drill-verdict')!.after(node('p', '', mine === balanced ? '你選的和示範家一樣。' : `你選的是${strategyActionName(mine)}，看看下面差在哪裡。`), proof(exhibit, frame, frames[last].observation, answer));
      } else { const effect = exhibit.keys.find(k => k.number === decision!.number)?.effect; if (effect) section.querySelector('.drill-verdict')!.after(stopProof(decision!.report!, effect)); }
      stage.append(section);
    }
    else if (o.settlement) {
      const again = node('div', 'drill-actions');
      again.append(button('下一局精選', 'more', () => begin(following.seed, 'watch')), button('從頭重看', 'rewind', () => go(0, true), 'drill-quiet'), button('回精選清單', 'gallery', () => showGallery(), 'drill-quiet'));
      stage.append(node('h3', '', moveText(frame)), ...settled(o, '單局輸贏受牌運影響，不能證明哪個決定是對的。'), node('h3', '', '示範家的手牌'), shownHand(frame), again);
    } else stage.append(node('h3', '', '示範家的手牌'), shownHand(frame));
    caption.textContent = `${key ? `關鍵抉擇 ${order + 1}／${keys.length}・` : ''}${moveText(frame)}${asking ? '，先選你的打法' : decision ? `，示範家決定${decided(decision.intent)}` : ''}`;
    toggle.textContent = playing ? '暫停' : '播放'; back.disabled = !at; forward.disabled = toggle.disabled = at === last; skip.disabled = !keys.some(i => i > at);
    // 停在關鍵抉擇時把解說帶到眼前；只有自己跳過去才移動焦點，自動停下時不搶焦點。
    const target = stage.querySelector<HTMLElement>(key ? '.drill-key h3' : ':scope > h3');
    if (jump && target) focusOn(target, key || o.settlement ? target : panel); else if (key) target!.scrollIntoView({ block: 'start' });
    // 剛按的按鈕走到頭會停用，焦點交給還能用的那一顆。
    if (!jump && [back, forward, toggle].some(b => b.disabled && b === held)) (forward.disabled ? back : forward).focus({ preventScroll: true });
    clearTimeout(timer); if (playing) timer = window.setTimeout(() => { if (stage.isConnected) go(at + 1); }, PLAY_MS);
  };
  const stop = (to: number, jump = false) => { playing = false; go(to, jump); };
  const toggle = button('播放', 'play', () => { playing = !playing; if (playing) go(at + 1); else stop(at); });
  const back = button('上一步', 'back', () => stop(at - 1), 'drill-quiet'), forward = button('下一步', 'forward', () => stop(at + 1), 'drill-quiet');
  const skip = button('下一個關鍵抉擇', 'skip', () => stop(keys.find(i => i > at)!, true), 'drill-quiet');
  keys.forEach(i => { const item = node('li'); item.append(button(`第 ${frames[i].decision!.number} 手：${keyNames[frames[i].key!][0]}${i === main ? '（這局的主題）' : ''}`, `key-${i}`, () => stop(i, true), 'drill-quiet')); jumps.append(item); });
  caption.setAttribute('aria-live', 'polite'); buttons.append(toggle, back, forward, skip); bar.append(caption, buttons);
  panel.append(node('p', '', exhibit.look), node('p', 'drill-note', '示範家用均衡打法，其他三家是對戰裡的電腦。你只看得到示範家的手牌，解說也只根據他當時看得到的資訊。'), button('直接看主題那一手', 'main', () => stop(main, true), 'drill-quiet'), stage, node('h3', '', '這局的關鍵抉擇'), jumps, bar, button('回精選清單', 'leave', () => showGallery(), 'drill-link'));
  show(panel, focus); go(0);
}
function showResult({ observation: o }: Turn, focus: boolean): void {
  const panel = panelOf(`本局結束：${outcome(o).title}`);
  panel.append(...settled(o, '單局輸贏受牌運影響，下面的差距才是這次推敲的重點。'));
  if (sample) panel.append(...caseSection(sample));
  const sum = summarize(entries.map(e => e.loss));
  panel.append(node('h3', '', '和均衡建議的差距'));
  if (!sum.scored) panel.append(node('p', '', '這一局沒有可以計分的手。'));
  else {
    panel.append(node('p', 'drill-verdict', sum.total ? `合計比均衡少 ${sum.total.toFixed(1)} 分：計分 ${sum.scored} 手，其中 ${sum.within} 手和均衡建議相同或在誤差內。` : `計分的 ${sum.scored} 手都和均衡建議相同或在誤差內。`),
      node('p', 'drill-note', `差距小於 ${SAME_SCORE} 分視為模型誤差，當成 0 分。各手相加只供自己前後對照，不是這局得分；改照均衡建議繼續的手，仍以你原本的選擇計算。`));
    if (sum.worst.length) {
      panel.append(node('p', '', leanText(entries.flatMap(e => e.turn.report && leanOf(e.turn.report, e.chosen) || []), '手')), node('h3', '', '最值得重看的手'));
      for (const index of sum.worst) panel.append(replay(entries[index]));
    }
    panel.append(ledger());
  }
  panel.append(endActions()); show(panel, focus);
}
function replay(entry: Entry): HTMLElement {
  const detail = node('details', 'drill-replay'), { observation: o, report } = entry.turn;
  detail.append(node('summary', '', `第 ${entry.number} 手：你選${entry.label}，差 ${entry.loss!.toFixed(1)} 分（${leanNames[leanOf(report!, entry.chosen)!][0]}）`));
  detail.addEventListener('toggle', () => detail.append(facts(o), board(o), legend(), node('h3', '', '你當時的手牌'), tiles(sorted(o.self.concealed), 'tile-hand'),
    node('p', 'drill-verdict', gapText(entry)), node('p', '', stanceText(entry)), retry(entry), strategySection(report!, 0, entry.chosen)), { once: true });
  return detail;
}
const RETRY_ROUNDS = 200;
/** 當場重洗實測自己的選擇。會用到對手手牌，所以只在本局結束後的重看，或題庫那一手決定之後提供。 */
function retry({ before, intent, chosen, number, turn }: Entry, heading = '重洗實測'): HTMLElement {
  const box = node('section', 'drill-proof'), { balanced, options } = turn.report!, progress = node('p', 'drill-note'), option = options.find(o => o.id === chosen)!, mine = strategyActionName(option);
  progress.setAttribute('role', 'status');
  const start = button(`重洗 ${RETRY_ROUNDS} 次，實測我的選擇`, `retry-${number}`, () => {
    start.disabled = true;
    run(rehearse(before, balanced.intent, intent, RETRY_ROUNDS, seed * 64 + number, done => { if (done % 20 === 0) progress.textContent = `已重洗 ${done}／${RETRY_ROUNDS} 次…`; })).then(trial => {
      const { gain, margin, own, other } = trial, table = trialTable([[`${strategyActionName(balanced)}（均衡）`, own], [`${mine}【你的選擇】`, other]]);
      const verdict = other.dealIn > STRUCK && chosen !== balanced.id ? struck(option) : Math.abs(gain) <= margin ? `兩種打法平均差 ${Math.abs(gain).toFixed(1)} 分，還在誤差 ±${margin.toFixed(1)} 內，分不出高下。` : gain > 0 ? `均衡建議平均多 ${gain.toFixed(1)} 分（誤差約 ±${margin.toFixed(1)}）。` : `這一手你的選擇平均反而多 ${(-gain).toFixed(1)} 分（誤差約 ±${margin.toFixed(1)}）。`;
      start.replaceWith(node('p', 'drill-verdict', verdict), table); progress.textContent = '各家手牌不變，只重洗還沒摸的牌；對手手牌是事後才知道的，當時只能照估計判斷。';
    }).catch(error => { console.error(error); progress.textContent = '這一手無法重洗，請看下面的估計。'; });
  }, 'drill-quiet');
  box.append(node('h4', '', heading), start, progress); return box;
}
/** 第一欄是列標題的表格。 */
function grid(heads: string[], rows: string[][]): HTMLTableElement {
  const table = node('table'), top = node('thead'), body = node('tbody');
  const line = (cells: string[], header: boolean) => { const tr = node('tr'); cells.forEach((text, i) => { const cell = header || !i ? node('th', '', text) : node('td', '', text); if ('scope' in cell) cell.scope = header ? 'col' : 'row'; tr.append(cell); }); return tr; };
  top.append(line(heads, true)); body.append(...rows.map(cells => line(cells, false))); table.append(top, body); return table;
}
function ledger(): HTMLElement {
  const detail = node('details', 'drill-replay'), table = grid(['手', '你的選擇', '均衡建議', '差距'], entries.map(({ number, label, loss, turn }) =>
    [String(number), label, turn.report ? strategyActionName(turn.report.balanced) : '—', loss === null ? '不計' : loss < SAME_SCORE ? '誤差內' : `${loss.toFixed(1)} 分`]));
  table.className = 'drill-ledger'; detail.append(node('summary', '', `每一手的差距（${entries.length} 手）`), table); return detail;
}

const params = readParams(location.search, randomSeed());
if (params) begin(params.seed, params.from, params.valid ? '' : '網址的局號或開始方式無法使用，已換成隨機新局。', false);
else showStart('', false);
