import { SECTIONS, HANDS, span, verdict, type Chart, type Heat, type Row } from './expert.js';
import { node } from './view.js';

/** 「老手數據」：每張圖都是一張真的表格，圖、平均、95% 區間與樣本數同列，不必靠滑鼠提示才看得到數字。 */
const whole = (n: number) => n.toLocaleString('en-US'), pc = (n: number, d = 1) => `${(n * 100).toFixed(d)}%`;
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}`;
const at = (el: HTMLElement, left: number, width?: number) => { el.style.left = `${left * 100}%`; if (width !== undefined) el.style.width = `${width * 100}%`; return el; };
const cell = (tag: 'th' | 'td', text: string, scope?: string) => { const c = node(tag, '', text); if (scope) c.setAttribute('scope', scope); return c; };
const line = (...cells: HTMLElement[]) => { const r = node('tr'); r.append(...cells); return r; };

function bars({ caption, unit, first, sides, groups }: Chart): HTMLElement {
  const [lo, hi] = span(groups.flatMap(g => g.rows)), x = (v: number) => (v - lo) / (hi - lo), table = node('table', 'expert-bars'), head = node('thead'), top = line(cell('th', first, 'col'), cell('th', '', 'col'), cell('th', unit === 'percent' ? '比例' : '平均分', 'col'), cell('th', '次數', 'col'));
  const title = node('caption', '', caption); top.children[1].append(node('span', 'expert-hidden', '圖')); head.append(top); table.append(title, head);
  if (sides) { const key = node('span', 'expert-key'); for (const [kind, text] of [['is-better', `${sides[0]}較好`], ['is-worse', `${sides[1]}較好`], ['is-even', '分不出']]) { const item = node('span'); item.append(node('i', kind), text!); key.append(item); } title.append(key); }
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

const root = document.querySelector<HTMLElement>('#expert')!, list = node('ol', 'expert-list');
document.querySelector('#expert-hands')!.textContent = whole(HANDS);
for (const s of SECTIONS) { const item = node('li'), link = node('a', '', s.title) as HTMLAnchorElement; link.href = `#${s.id}`; item.append(link, node('span', '', s.lesson)); list.append(item); }
const summary = node('section', 'trial-question'); summary.setAttribute('aria-labelledby', 'summary-title'); const h = node('h2', '', '先看結論'); h.id = 'summary-title'; summary.append(h, list); root.append(summary);
for (const s of SECTIONS) {
  const box = node('section', 'trial-question expert-section'), title = node('h2', '', s.title); box.id = s.id; title.id = `${s.id}-title`; box.setAttribute('aria-labelledby', title.id);
  box.append(title, node('p', 'expert-lesson', s.lesson));
  const charts = node('div', 'expert-charts'); box.append(charts);
  for (const c of s.charts) { const wrap = node('div', 'expert-chart'); wrap.append('columns' in c ? heat(c) : bars(c)); charts.append(wrap); }
  if (s.notes.length) { const ul = node('ul', 'expert-notes'); ul.append(...s.notes.map(n => node('li', '', n))); box.append(ul); }
  root.append(box);
}
if (location.hash) document.querySelector(CSS.escape(location.hash.slice(1)) && `#${CSS.escape(location.hash.slice(1))}`)?.scrollIntoView();
