import { node, tile, tileName } from './view.js';
import { SAME_SCORE, breakEvenDealIn, type Option, type SafetyTag, type StrategyReport } from './strategy.js';
import { kindOf } from './tiles.js';
import { listeningDistance } from './terms.js';
import type { Seat } from './model.js';

export const stanceNames: Record<StrategyReport['stance'], string> = { attack: '進攻', balance: '攻守兼顧', defend: '防守', aligned: '攻守一致' };
const seatName = (seat: Seat, own: Seat) => ['你', '下家', '對家', '上家'][(seat - own + 4) % 4];
const points = (value: number) => `${Math.round(value)} 分`;
export const percent = (value: number) => value <= 0 ? '0%' : value < 0.0005 ? '不到 0.1%' : `${(value * 100).toFixed(1)}%`;

/** 只有 passed／exhausted 是證明，其餘一律用機率語氣。 */
const safetyReasons: Record<SafetyTag, string> = {
  passed: '他上次打牌後這張出現過而他沒胡，此刻保證胡不了',
  exhausted: '剩下的牌已湊不出能胡這張的牌型，此刻保證胡不了',
  ownDiscard: '他自己打過這張，放槍較少見，但台灣麻將沒有振聽，不是保證',
  suji: '他打過同花色差三號的牌（筋牌），兩面聽到這張的機會較低，但嵌張、邊張、單吊仍有可能',
  fewLeft: '這張字牌所剩不多，放槍機會較低',
  liveHonor: '生張字牌，還有兩張以上沒現身，可能有人留著對子在等',
  middle: '中張能搭的順子多，他一旦聽牌較容易中',
  edge: '靠邊的一、九能搭的順子少，放槍機會較低',
  sameSuit: '他桌上已有兩組以上這個花色；本站電腦對打時這種牌放槍反而略少，但真人可能在收這一門',
  plain: '沒有特別的安全線索，只能看機率',
};

export function strategyScore(value: number): string {
  const text = value.toFixed(1);
  return text === '-0.0' || text === '0.0' ? '0.0' : value > 0 ? `+${text}` : text;
}
export function strategyActionName(option: Option): string {
  if (!option.kind) return '過';
  return `${{ DISCARD: '', PASS: '', CHI: '吃後', PON: '碰後' }[option.type]}打${tileName(option.kind)}`;
}
/** 不同吃法可能打同一張，所以吃牌另外寫出用哪兩張。 */
function fullName(option: Option): string {
  const used = option.type === 'CHI' && 'ownTiles' in option.intent ? `（用${option.intent.ownTiles.map(kindOf).sort().map(tileName).join('＋')}吃）` : '';
  return strategyActionName(option) + used;
}
const quoted = (option: Option) => `「${fullName(option)}」`;

function find(report: StrategyReport, id: string): Option {
  const option = report.options.find(o => o.id === id);
  if (!option) throw new Error('UNKNOWN_STRATEGY_OPTION');
  return option;
}
export function choiceLoss(report: StrategyReport, chosenId: string): number {
  return Math.max(0, report.balanced.net - find(report, chosenId).net);
}
/** 某個選擇和均衡建議的差距；誤差內不判對錯。 */
export function strategyGap(report: StrategyReport, chosenId: string): string {
  const chosen = find(report, chosenId), loss = choiceLoss(report, chosenId);
  if (chosenId === report.balanced.id) return `${quoted(chosen)}就是均衡建議。`;
  if (loss < SAME_SCORE) return `${quoted(chosen)}和均衡建議${quoted(report.balanced)}${loss < 0.05 ? '差不到 0.1' : `只差 ${loss.toFixed(1)}`} 分，在模型誤差內，視為同樣好。`;
  return `${quoted(chosen)}的淨期望分比均衡建議${quoted(report.balanced)}少 ${loss.toFixed(1)} 分。`;
}

/** 選單與摘要用的短句；窄畫面的選單只放得下幾個字。 */
export function strategyGapShort(report: StrategyReport, chosenId: string): string {
  const loss = choiceLoss(report, chosenId);
  return chosenId === report.balanced.id ? '均衡建議' : loss < SAME_SCORE ? '同樣好' : `少 ${loss.toFixed(1)} 分`;
}

/** a 相對於 b 的攻守增減；淨期望分＝進攻期望−防守代價（各自四捨五入，尾數可能差 0.1）。 */
function trade(a: Option, b: Option): string {
  const part = (label: string, d: number) => Math.abs(d) < 0.05 ? `${label}差不多` : `${label}${d > 0 ? '多' : '少'} ${Math.abs(d).toFixed(1)} 分`;
  return `${part('進攻期望', a.attack - b.attack)}，${part('防守代價', a.defense - b.defense)}`;
}
function compared(report: StrategyReport, o: Option): string {
  const { balanced, attacker, defender } = report;
  if (!attacker.winRate && o.id === balanced.id) return `這一手已經沒有胡牌機會，只比誰賠得少；${quoted(o)}的防守代價最低。`;
  if (o.id !== balanced.id) {
    const loss = balanced.net - o.net;
    return `和均衡建議${quoted(balanced)}比，${quoted(o)}的${trade(o, balanced)}，合計${loss < 0.05 ? '差不多' : `少 ${loss.toFixed(1)} 分`}${loss < SAME_SCORE ? '（模型誤差內）' : ''}。`;
  }
  if (o.id === attacker.id && o.id === defender.id) return `${quoted(o)}同時是進攻期望最好、當下放槍率最低的選擇，這一手不必在攻守之間取捨。`;
  const [role, other, name] = o.id === attacker.id ? ['最攻的選擇', defender, '最守'] as const
    : o.id === defender.id ? ['當下放槍率最低的選擇', attacker, '最攻'] as const : ['淨期望分最高的選擇', attacker, attacker.id === defender.id ? '最攻也最守' : '最攻'] as const;
  return `${quoted(o)}是${role}；和${name}的${quoted(other)}比，${trade(o, other)}，合計${o.net - other.net < 0.05 ? '差不多' : `多 ${(o.net - other.net).toFixed(1)} 分`}。`;
}
/** 放槍率門檻：低於它才比最守的打法划算。 */
function threshold(report: StrategyReport, o: Option): string | null {
  const { balanced, attacker, defender } = report;
  // 解釋的就是最守的一張時，改說明另一邊（均衡或最攻）值不值得冒險。
  const risky = o.id !== defender.id ? o : balanced.id !== defender.id ? balanced : attacker;
  const limit = breakEvenDealIn(risky, defender);
  if (limit === null) return null;
  const subject = risky.id === o.id ? '這張' : `${risky.id === balanced.id ? '均衡建議' : '最攻'}的${quoted(risky)}`, safe = `最守的${quoted(defender)}`;
  const now = percent(risky.dealIn), gate = percent(limit), gain = risky.net - defender.net;
  if (Math.abs(gain) < SAME_SCORE) return `${subject}放槍率${now.startsWith('不') ? '' : ' '}${now}，和${safe}比的門檻是 ${gate}；兩邊期望分差不到 ${SAME_SCORE} 分，視為差不多。`;
  if (limit === 0) return `就算${subject}完全不放槍，之後的期望也比不上${safe}，所以不值得冒險。`;
  const verdict = gain < 0 ? '不值得冒這個險' : balanced.net - risky.net < SAME_SCORE ? '值得打' : `比${safe}好，但還有更均衡的選擇`;
  return `${subject}放槍率${now.startsWith('不') ? '' : ' '}${now}，低於 ${gate} 才比${safe}划算，所以${verdict}。`;
}
function safety(o: Option, own: Seat): string {
  if (!o.kind) return `過不用打牌，這一刻不會放槍；但之後仍有約 ${percent(o.laterDealIn)} 的機會放槍、約 ${percent(o.oppSelfDraw)} 的機會被他家自摸。`;
  const groups = new Map<SafetyTag, string[]>();
  for (const r of o.risks) groups.set(r.tag, [...groups.get(r.tag) ?? [], seatName(r.seat, own)]);
  return `打${tileName(o.kind)}的安全性：${[...groups].map(([tag, seats]) => `對${seats.length === 3 ? '三家' : seats.join('、')}，${safetyReasons[tag]}`).join('；')}。`;
}
/** 進攻好壞在牌桌上數得出來的部分：離聽牌幾張、有效牌剩幾張、進了之後還剩幾張。 */
const after = (o: Option): string | null => typeof o.next !== 'number' || !o.improving ? null : o.shanten === 1 ? `聽牌後平均約剩 ${o.next.toFixed(1)} 張能胡` : `再進一步後平均約剩 ${o.next.toFixed(0)} 張有效牌`;
function shape(report: StrategyReport, o: Option): string | null {
  const { balanced, options } = report, near = (x: Option) => x.id !== o.id && x.winRate > 0;
  // 均衡建議和「數起來最好的另一張」比；其他選擇和均衡建議比。
  const other = o.id !== balanced.id ? balanced : options.filter(near).reduce<Option | null>((a, b) => !a || b.shanten < a.shanten || b.shanten === a.shanten && b.improving > a.improving ? b : a, null);
  if (!other || !o.winRate || !other.winRate) return null;
  if (o.shanten !== other.shanten) return `${quoted(o)}後${listeningDistance(o.shanten)}，${quoted(other)}後${listeningDistance(other.shanten)}。`;
  const [a, b] = [after(o), after(other)], say = (x: Option, next: string | null) => `${quoted(x)}有效牌 ${x.improving} 張${next ? `，${next}` : ''}`;
  const more = o.improving - other.improving, deeper = a && b ? o.next! - other.next! : 0;
  return `${say(o, a)}；${say(other, b)}。${more * deeper < 0 && Math.abs(deeper) >= 0.5 ? '進得快和聽得好，這兩張不能兼得。' : ''}`;
}
/** 純文字推理，2–5 句：和誰比、放槍率門檻、進攻差在哪、為什麼安全或危險、之後的退路。 */
export function strategyReason(report: StrategyReport, option: Option, own: Seat): string[] {
  const pass = report.options.find(o => o.type === 'PASS');
  const last = option.kind && option.type !== 'DISCARD' && pass?.closed && !option.closed ? `${option.type === 'CHI' ? '吃' : '碰'}了會失去門清，預估得分已把少掉的台數算進去。`
    : option.type === 'DISCARD' ? option.safeLeft ? `打完後手上約有 ${option.safeLeft} 張相對安全的牌，之後要退守還有得打。` : '打完後手上沒有相對安全的牌，之後被逼急時較難退守。' : null;
  return [compared(report, option), threshold(report, option), shape(report, option), safety(option, own), last].filter(s => s !== null);
}

function reasonList(title: string, reasons: string[]): HTMLElement {
  const box = node('div', 'strategy-reason'), list = node('ul');
  reasons.forEach(text => list.append(node('li', '', text)));
  box.append(node('p', 'strategy-label', title), list); return box;
}
function headRow(labels: HTMLElement[]): HTMLElement {
  const head = node('thead'), row = node('tr'); row.append(...labels); head.append(row); return head;
}
function cell<K extends 'th' | 'td'>(tag: K, text: string, scope?: 'row' | 'col'): HTMLElementTagNameMap[K] {
  const element = node(tag, '', text); if (scope) element.setAttribute('scope', scope); return element;
}
export const dealInText = (o: Option) => o.kind ? percent(o.dealIn) : '不打牌';

/** 最攻／均衡／最守對照；同一個選擇合併成一欄。 */
function compareTable(report: StrategyReport): HTMLElement {
  const columns = new Map<string, { option: Option; roles: string[] }>(), alive = report.attacker.winRate > 0;
  // 尾盤沒有胡牌機會時，「最攻」只是同分的第一個，不列。
  for (const [role, option] of [['最攻', report.attacker], ['均衡', report.balanced], ['最守', report.defender]] as const) if (alive || role !== '最攻') {
    const column = columns.get(option.id) ?? { option, roles: [] }; column.roles.push(role); columns.set(option.id, column);
  }
  const shown = [...columns.values()], table = node('table', 'strategy-compare');
  table.append(node('caption', '', `${alive ? '最攻、' : ''}均衡、最守${shown.length === 1 ? '是同一個選擇' : '對照'}`));
  table.append(headRow([cell('th', '比較項目', 'col'), ...shown.map(({ option, roles }) => {
    const th = cell('th', '', 'col'); if (option.id === report.balanced.id) th.className = 'strategy-balanced';
    th.append(node('span', 'strategy-role', roles.join('＝')));
    if (option.kind) { const face = tile(option.kind, 'tile-small'); face.setAttribute('aria-hidden', 'true'); th.append(face); }
    th.append(node('span', '', fullName(option))); return th;
  })]));
  const body = node('tbody');
  const counted: [string, (o: Option) => string][] = alive ? [['離聽牌', o => o.shanten <= 0 ? '已聽牌' : `差 ${o.shanten} 張`], ['有效牌', o => `${o.improving} 張`]] : [];
  if (alive && shown.some(({ option }) => after(option))) counted.push(['進了之後', o => !after(o) ? '—' : `約剩 ${o.next!.toFixed(o.shanten === 1 ? 1 : 0)} 張`]);
  const rows: [string, (o: Option) => string][] = [...counted, ['胡牌率', o => percent(o.winRate)], ['胡了約拿', o => points(o.winPoints)],
    ['這張放槍率', dealInText], ['淨期望分', o => strategyScore(o.net)]];
  for (const [label, value] of rows) {
    const row = node('tr'); row.append(cell('th', label, 'row'));
    shown.forEach(({ option }) => { const td = cell('td', value(option)); if (option.id === report.balanced.id) td.className = 'strategy-balanced'; row.append(td); });
    body.append(row);
  }
  table.append(body); return table;
}
function threats(report: StrategyReport, own: Seat): HTMLElement {
  const box = node('div', 'strategy-threats'), list = node('ul');
  for (const p of report.opponents) {
    // 新版讀牌估計通過驗證才會有 read；攻守算式仍用舊版 tenpai，兩個都寫出來，數字才對得上下面的放槍率。
    // 新版在部分組數與張數沿用舊版（分組回退），那時兩個數字相同，只寫一次。
    const odds = p.read === undefined ? `聽牌機率約 ${percent(p.tenpai)}`
      : p.read === p.tenpai ? `聽牌機率約 ${percent(p.read)}（這種組數與張數新版沿用原估計，攻守算式也用這個數字）`
      : `聽牌機率約 ${percent(p.read)}（新版讀牌；攻守算式用原估計 ${percent(p.tenpai)}）`;
    const item = node('li'); item.append(node('strong', '', `${seatName(p.seat, own)}${p.dealer ? '（莊家）' : ''}`),
      node('span', '', `${odds}，放槍給他約賠 ${points(p.payment)}`)); list.append(item);
  }
  box.append(node('p', 'strategy-label', `三家威脅（每家約還能摸 ${Math.round(report.turnsLeft)} 次牌）`), list); return box;
}
function allOptions(report: StrategyReport, chosenId?: string): HTMLElement {
  const detail = node('details', 'strategy-all'); detail.dataset.persist = 'strategy-all';
  const summary = node('summary', '', `完整候選表（${report.options.length} 個，依淨期望分排序）`); summary.dataset.focus = 'strategy-all';
  const scroll = node('div', 'strategy-scroll'); scroll.tabIndex = 0; scroll.setAttribute('role', 'region'); scroll.setAttribute('aria-label', '完整候選表，可左右捲動');
  const table = node('table'); table.append(node('caption', '', '淨期望分＝進攻期望−防守代價（單位：分）'));
  const columns: [string, (o: Option) => string][] = [['淨期望分', o => strategyScore(o.net)], ['胡牌率', o => percent(o.winRate)], ['胡了約拿', o => points(o.winPoints)],
    ['平均台數', o => `${o.winTai.toFixed(1)} 台`], ['這張放槍率', dealInText], ['放槍約賠', o => o.dealIn > 0 ? points(o.dealInLoss) : '—'],
    ['後續放槍率', o => percent(o.laterDealIn)], ['他家自摸率', o => percent(o.oppSelfDraw)], ['進攻期望', o => o.attack.toFixed(1)], ['防守代價', o => o.defense.toFixed(1)]];
  table.append(headRow(['打法', ...columns.map(c => c[0])].map(label => cell('th', label, 'col'))));
  const body = node('tbody');
  for (const o of report.options) {
    const marks = [o.id === report.balanced.id && '均衡', o.id === report.attacker.id && o.winRate > 0 && '最攻', o.id === report.defender.id && '最守', o.id === chosenId && '你的選擇'].filter(Boolean);
    const row = node('tr', o.id === report.balanced.id ? 'strategy-balanced' : '');
    row.append(cell('th', `${fullName(o)}${marks.length ? `【${marks.join('・')}】` : ''}`, 'row'), ...columns.map(([, value]) => cell('td', value(o)))); body.append(row);
  }
  table.append(body); scroll.append(table); detail.append(summary, scroll); return detail;
}

/** 完整攻守比較；chosenId 是學習者已做的選擇，還沒出牌時不傳。 */
export function strategySection(report: StrategyReport, own: Seat, chosenId?: string): HTMLElement {
  const section = node('section', 'strategy-section'); section.setAttribute('aria-label', '攻守比較');
  const verdict = node('h4', 'strategy-verdict', `建議：${fullName(report.balanced)}`);
  verdict.append(node('span', 'strategy-stance', `態勢：${stanceNames[report.stance]}`)); section.append(verdict);
  if (chosenId !== undefined) section.append(node('p', 'strategy-gap', `你的選擇：${strategyGap(report, chosenId)}`));
  const main = node('div', 'strategy-main'), numbers = node('div'), words = node('div'); main.append(numbers, words);
  numbers.append(compareTable(report), node('p', 'strategy-note', '淨期望分＝平均能胡回來的分−平均要賠出去的分，越大越好；負數代表這手本來就偏虧，選虧最少的。'));
  words.append(reasonList(`為什麼建議${fullName(report.balanced)}`, strategyReason(report, report.balanced, own)));
  if (chosenId !== undefined && chosenId !== report.balanced.id) {
    const chosen = find(report, chosenId); words.append(reasonList(`你選的${fullName(chosen)}`, strategyReason(report, chosen, own)));
  }
  words.append(threats(report, own)); section.append(main, allOptions(report, chosenId));
  if (report.options.some(o => o.type === 'CHI' || o.type === 'PON')) section.append(node('p', 'strategy-note', '吃、碰以拿到牌後最好的一張打牌計算；實際能不能拿到仍看其他家回應。'));
  section.append(node('p', 'strategy-note', '限制：數字由本專案電腦互打模擬校準，前提是對手是本桌電腦、之後也照均衡打法。差距不到 1 分的手，選哪個平均都差不多；不是真人統計，也不保證這一局的結果。'));
  return section;
}
