import { SECTIONS, HANDS, span, verdict, type Chart, type Grid, type Heat, type Row } from './expert.js';
import { drawQuiz, leaning, type Answer, type Quiz } from './expert-quiz.js';
import { button, node } from './view.js';

/** 「老手數據」：每張圖都是一張真的表格，圖、平均、95% 區間與樣本數同列，不必靠滑鼠提示才看得到數字。 */
const whole = (n: number) => n.toLocaleString('en-US'), pc = (n: number, d = 1) => `${(n * 100).toFixed(d)}%`;
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`;
const at = (el: HTMLElement, left: number, width?: number) => { el.style.left = `${left * 100}%`; if (width !== undefined) el.style.width = `${width * 100}%`; return el; };
const cell = (tag: 'th' | 'td', text: string, scope?: string) => { const c = node(tag, '', text); if (scope) c.setAttribute('scope', scope); return c; };
const line = (...cells: HTMLElement[]) => { const r = node('tr'); r.append(...cells); return r; };

function legend(sides: [string, string]): HTMLElement { const key = node('span', 'expert-key'); for (const [kind, text] of [['is-better', `${sides[0]}較好`], ['is-worse', `${sides[1]}較好`], ['is-even', '分不出']]) { const item = node('span'); item.append(node('i', kind), text!); key.append(item); } return key; }

function bars({ caption, unit, first, sides, groups }: Chart): HTMLElement {
  const [lo, hi] = span(groups.flatMap(g => g.rows)), x = (v: number) => (v - lo) / (hi - lo), table = node('table', 'expert-bars'), head = node('thead'), top = line(cell('th', first, 'col'), cell('th', '', 'col'), cell('th', unit === 'percent' ? '比例' : '平均分', 'col'), cell('th', '次數', 'col'));
  const title = node('caption', '', caption); top.children[1].append(node('span', 'expert-hidden', '圖')); head.append(top); table.append(title, head);
  if (sides) title.append(legend(sides));
  const draw = (r: Row) => {
    const track = node('td', 'expert-track'), plot = node('div', 'expert-plot'), from = x(Math.min(0, r.value)), sign = unit === 'gap' ? verdict(r) : 'is-rate';
    plot.setAttribute('aria-hidden', 'true');
    plot.append(at(node('span', `expert-bar ${sign}${r.value < 0 ? ' is-left' : ''}`), from, x(Math.max(0, r.value)) - from), at(node('span', 'expert-range'), x(Math.max(lo, r.value - r.margin)), x(Math.min(hi, r.value + r.margin)) - x(Math.max(lo, r.value - r.margin))), at(node('span', 'expert-zero'), x(0)));
    track.append(plot);
    const value = cell('td', ''); value.append(node('strong', '', unit === 'percent' ? pc(r.value) : signed(r.value)), node('small', '', unit === 'percent' ? `±${pc(r.margin)}` : `±${r.margin.toFixed(1)}`));
    if (sign === 'is-even') value.append(node('small', 'expert-even', '分不出'));
    return line(cell('th', r.label, 'row'), track, value, cell('td', whole(r.count)));
  };
  for (const g of groups) { const body = node('tbody'); if (g.name) { const h = cell('th', g.name, 'rowgroup'); h.setAttribute('colspan', '4'); h.className = 'expert-group'; body.append(line(h)); } body.append(...g.rows.map(draw)); table.append(body); }
  return table;
}

function heat({ caption, first, columns, rows }: Heat): HTMLElement {
  const max = Math.max(...rows.flatMap(r => r.cells.map(c => c?.value ?? 0))), table = node('table', 'expert-heat'), head = node('thead'), body = node('tbody');
  head.append(line(cell('th', first, 'col'), ...columns.map(c => cell('th', c, 'col'))));
  body.append(...rows.map(r => line(cell('th', r.label, 'row'), ...r.cells.map(c => {
    const box = cell('td', ''); if (!c) { box.append(node('span', '', '—'), node('small', '', '樣本太少')); return box; }
    const depth = Math.sqrt(c.value / max); // 開根號：小比例之間也看得出差別。
    box.style.setProperty('--depth', `${Math.round(depth * 100)}%`);
    box.append(node('strong', '', pc(c.value)), node('small', '', whole(c.count))); return box;
  }))));
  table.append(node('caption', '', caption), head, body); return table;
}

function grid({ caption, first, columns, rows, sides }: Grid): HTMLElement {
  const table = node('table', 'expert-heat expert-grid'), head = node('thead'), body = node('tbody'), title = node('caption', '', caption); title.append(legend(sides));
  head.append(line(cell('th', first, 'col'), ...columns.map(c => cell('th', c, 'col'))));
  body.append(...rows.map(r => line(cell('th', r.label, 'row'), ...r.cells.map(c => {
    if (!c) { const box = cell('td', ''); box.append(node('span', '', '—'), node('small', '', '樣本太少')); return box; }
    const sign = verdict(c), box = cell('td', ''); box.className = sign;
    box.append(node('strong', '', sign === 'is-better' ? sides[0] : sign === 'is-worse' ? sides[1] : '分不出'), node('small', '', `${signed(c.value)} ±${c.margin.toFixed(1)}`), node('small', '', `${whole(c.count)} 次`)); return box;
  }))));
  table.append(title, head, body); return table;
}
const draw = (c: Chart | Heat | Grid) => { const wrap = node('div', 'expert-chart'); wrap.append('groups' in c ? bars(c) : 'sides' in c ? grid(c) : heat(c)); return wrap; };

/** 先猜再看：答案來自同一份統計；結果只留在這一頁，不存檔。 */
function quiz(): HTMLElement {
  const box = node('section', 'trial-question expert-quiz'), title = node('h2', '', '先猜再看'), body = node('div'), ROUND = 10; box.id = 'quiz'; title.id = 'quiz-title'; box.setAttribute('aria-labelledby', title.id);
  let list: Quiz[] = [], results: { quiz: Quiz; chosen: Answer }[] = [];
  const start = () => { list = drawQuiz(ROUND); results = []; ask(true); };
  const focus = (el: HTMLElement) => { el.tabIndex = -1; el.focus({ preventScroll: true }); };
  function ask(move: boolean): void {
    const q = list[results.length], step = node('p', 'expert-step', `第 ${results.length + 1}／${list.length} 題 · ${q.topic}`), text = node('p', 'expert-lesson', q.prompt), row = node('div', 'expert-choices'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', '你會怎麼打');
    row.append(...q.choices.map(([value, name]) => button(name, `quiz-${value}`, () => reveal(value), 'button')));
    body.replaceChildren(step, text, row); if (move) focus(step);
  }
  function reveal(chosen: Answer): void {
    const q = list[results.length], name = (a: Answer) => q.choices.find(([v]) => v === a)![1]; results.push({ quiz: q, chosen });
    const right = chosen === q.answer, says = node('p', 'expert-lesson', `${right ? '答對了' : `答案是「${name(q.answer)}」`}。`);
    const why = node('p', '', `電腦打了 ${whole(q.count)} 次：${q.choices[0][1]}比${q.choices[1][1]}平均${q.value < 0 ? '少' : '多'} ${Math.abs(q.value).toFixed(1)} 分（±${q.margin.toFixed(1)}）${q.answer === 'is-even' ? '，差距比誤差還小，怎麼選都可以' : ''}。`);
    const more = results.length < list.length; body.replaceChildren(node('p', 'expert-step', `第 ${results.length}／${list.length} 題 · ${q.topic}`), node('p', '', q.prompt), says, why, button(more ? '下一題' : '看這輪結果', 'quiz-next', () => more ? ask(true) : finish(), 'button')); focus(says);
  }
  function finish(): void {
    const { right, bold, timid } = leaning(results), total = results.length, lean = bold > timid ? `答錯的多半偏積極（${bold} 題太衝、${timid} 題太保守）。下次想衝之前，先看最危險的那家亮了幾組。` : timid > bold ? `答錯的多半偏保守（${timid} 題太保守、${bold} 題太衝）。快聽牌時，冒一點險通常值得。` : total === right ? '全對。' : `答錯的 ${total - right} 題，太衝和太保守一樣多。`;
    const says = node('p', 'expert-lesson', `${total} 題答對 ${right} 題。`); body.replaceChildren(says, node('p', '', lean), button('再來一輪', 'quiz-again', start, 'button')); focus(says);
  }
  box.append(title, node('p', '', '先照自己的感覺選，再看電腦打出來的結果。結果只留在這一頁。'), body); list = drawQuiz(ROUND); ask(false); return box;
}

const root = document.querySelector<HTMLElement>('#expert')!, list = node('ol', 'expert-list');
document.querySelector('#expert-hands')!.textContent = whole(HANDS);
for (const s of SECTIONS) { const item = node('li'), link = node('a', '', s.title) as HTMLAnchorElement; link.href = `#${s.id}`; item.append(link, node('span', '', s.lesson)); list.append(item); }
const summary = node('section', 'trial-question'); summary.setAttribute('aria-labelledby', 'summary-title'); const h = node('h2', '', '先看結論'); h.id = 'summary-title'; summary.append(h, list); root.append(quiz(), summary);
for (const s of SECTIONS) {
  const box = node('section', 'trial-question expert-section'), title = node('h2', '', s.title); box.id = s.id; title.id = `${s.id}-title`; box.setAttribute('aria-labelledby', title.id);
  box.append(title, node('p', 'expert-lesson', s.lesson));
  const charts = node('div', 'expert-charts'); box.append(charts);
  charts.append(...s.charts.map(draw));
  if (s.across) { const more = node('div', 'expert-across'); more.append(node('h3', '', '換個對手還成立嗎？'), node('p', '', s.across.note), draw(s.across.chart)); box.append(more); }
  if (s.notes.length) { const ul = node('ul', 'expert-notes'); ul.append(...s.notes.map(n => node('li', '', n))); box.append(ul); }
  root.append(box);
}
if (location.hash) document.querySelector(CSS.escape(location.hash.slice(1)) && `#${CSS.escape(location.hash.slice(1))}`)?.scrollIntoView();
