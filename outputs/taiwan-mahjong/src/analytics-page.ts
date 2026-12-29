import { createAnalyzer, compareAnalysis } from './analysis.js';
import { EXPERT } from './expert-data.js';
import { KINDS } from './tiles.js';
import { listeningDistance } from './terms.js';
import { node, tile, tileName } from './view.js';
import { TENPAI_REPORT } from './tenpai-read-report.js';
import { R3_VERSION, TENPAI_READ_VERSION } from './tenpai-read.js';
import { STRATEGY_VERSION } from './strategy.js';
import { DUEL } from './strategy-duel.js';
import { CENTER, type GroupKey } from './center-data.js';
import {
  AB_NAMES, GROUP_NAMES, LOW_BELOW, METRIC_NAMES, SAMPLE_NAMES, barScale, bars, cellRows, gateRows, hasReport, keyBiases, paired, verdict, versions,
  type MetricKey, type Sample, type Version,
} from './center.js';
import {
  EXTRAPOLATE_BELOW, MAX_DISCARDS, MELD_BANDS, MODEL_NAME, READ_ACTIVE, RIVALS, RIVER_BANDS, bandAverage, breakEven, brier, curve, defaultClues, drawChance,
  inputOf, isExtrapolated, isNewCell, meldBandOf, measured, observed, roughly, singleDealIn, spreadLabels, stakeOf, tableDealIn, tenpaiNow, type Clues,
} from './analytics.js';

/** 「麻將數據分析」頁面。全部只在這一頁算，不讀寫任何存檔。 */
const pc = (p: number, digits = 0) => `${(p * 100).toFixed(digits)}%`;
const whole = (n: number) => n.toLocaleString('en-US');
const SVG = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text = ''): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); if (text) el.textContent = text; return el;
}
/** 老手數據的格子名稱，例如「亮 0～1 組、打過 5～8 張」。 */
function groupName(meldBand: number, river: number): string {
  const [a, b] = MELD_BANDS[meldBand], [from, to] = RIVER_BANDS[river];
  return `亮 ${a === b ? a : `${a}～${b}`} 組${meldBand === MELD_BANDS.length - 1 ? '以上' : ''}、打過 ${to === MAX_DISCARDS ? `${from} 張以上` : `${from}～${to} 張`}`;
}
/** 報告裡的格子代號「組數段|打牌數段」換成白話；打牌數段 -1 是一張都還沒打。 */
function cellName(key: string): string {
  const [m, r] = key.split('|').map(Number);
  if (r >= 0) return groupName(m, r);
  const [a, b] = MELD_BANDS[m]; return `亮 ${a === b ? a : `${a}～${b}`} 組${m === MELD_BANDS.length - 1 ? '以上' : ''}、還沒打牌`;
}
let uid = 0;
/** 有標籤的滑桿；值改變時呼叫 onInput。 */
function slider(label: string, min: number, max: number, step: number, value: number, show: (v: number) => string, onInput: () => void): { box: HTMLElement; get: () => number; set: (v: number) => void } {
  const box = node('div', 'analytics-slider'), id = `an-${++uid}`, name = node('label', '', label), input = node('input'), out = node('output');
  name.htmlFor = id; input.id = id; input.type = 'range'; input.min = String(min); input.max = String(max); input.step = String(step); input.value = String(value);
  out.htmlFor.add(id); const paint = () => { out.textContent = show(Number(input.value)); input.setAttribute('aria-valuetext', out.textContent); };
  input.addEventListener('input', () => { paint(); onInput(); }); paint();
  box.append(name, input, out);
  return { box, get: () => Number(input.value), set: v => { input.value = String(v); paint(); } };
}
function card(id: string, title: string, lead: string): HTMLElement {
  const box = node('section', 'trial-question analytics-card'), h = node('h2', '', title); box.id = id; h.id = `${id}-title`; box.setAttribute('aria-labelledby', h.id);
  box.append(h, node('p', 'analytics-lead', lead)); return box;
}
/** 展開才看的公式與限制：預設收起，白話在外面。 */
function formula(lines: string[], limits: string[]): HTMLElement {
  const box = node('details', 'analytics-formula'), sum = node('summary', '', '公式與限制'), pre = node('pre'), ul = node('ul');
  pre.textContent = lines.join('\n'); ul.append(...limits.map(t => node('li', '', t))); box.append(sum, pre, ul); return box;
}
const table = (caption: string, head: string[], rows: string[][]) => {
  const t = node('table', 'analytics-table'), th = node('thead'), tr = node('tr'), tb = node('tbody'); t.append(node('caption', '', caption));
  head.forEach(h => { const c = node('th', '', h); c.setAttribute('scope', 'col'); tr.append(c); }); th.append(tr);
  for (const r of rows) { const row = node('tr'); r.forEach((v, i) => { const c = node(i ? 'td' : 'th', '', v); if (!i) c.setAttribute('scope', 'row'); row.append(c); }); tb.append(row); }
  t.append(th, tb); const wrap = node('div', 'analytics-scroll'); wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', caption); wrap.append(t); return wrap;
};

// ── 首屏：對手聽牌試算 ──
function hero(): HTMLElement {
  const box = card('tenpai', '對手聽牌試算', `選他亮出幾組、拉動「他打過幾張」，看他已經聽牌的機會怎麼變。這就是教練與每手推敲「三家威脅」顯示的同一個估計（${MODEL_NAME}）；點是另一批牌局的實測（expert-data.ts，腳本種子從 8,000,000 起，牌室電腦 60,000 局，另兩種各 30,000 局）。`);
  const layout = node('div', 'analytics-hero'), controls = node('div', 'analytics-controls'), result = node('div', 'analytics-result'), plot = node('figure', 'analytics-plot');
  const meldSet = node('fieldset', 'analytics-melds'), legend = node('legend', '', '他亮出幾組'); meldSet.append(legend);
  let melds = 2, manual = false;
  for (let m = 0; m <= 5; m++) {
    const label = node('label'), input = node('input'); input.type = 'radio'; input.name = 'an-melds'; input.value = String(m); input.checked = m === melds;
    input.addEventListener('change', () => { melds = m; draw(); }); label.append(input, node('span', '', `${m} 組`)); meldSet.append(label);
  }
  const river = slider('他打過幾張牌', 0, MAX_DISCARDS, 1, 8, v => `${v} 張`, () => draw());
  // 牌河線索：預設代入實測平均；改成自己設定時，整張圖每條線都用同一組線索，數字和曲線才對得上。
  const clueSet = node('fieldset', 'analytics-clues'), clueLegend = node('legend', '', '他的牌河線索'), manualBox = node('div', 'analytics-manual');
  clueSet.append(clueLegend);
  for (const [value, text] of [['measured', '用實測平均（隨組數、張數變）'], ['manual', '自己設定（整張圖都用這組）']] as const) {
    const label = node('label', 'analytics-choice'), input = node('input'); input.type = 'radio'; input.name = 'an-clue'; input.value = value; input.checked = value === 'measured';
    input.addEventListener('change', () => { manual = value === 'manual'; if (manual) seed(); draw(); }); label.append(input, node('span', '', text)); clueSet.append(label);
  }
  const middle = slider('最近三張裡有幾張三～七的數牌', 0, 3, 1, 1, v => `${v} 張`, () => draw()), outer = slider('打過的牌裡么九、字牌占', 0, 100, 5, 40, v => `${v}%`, () => draw());
  const check = (text: string) => { const label = node('label', 'analytics-check-box'), input = node('input'); input.type = 'checkbox'; input.addEventListener('change', () => draw()); label.append(input, node('span', '', text)); return { label, input }; };
  const called = check('剛吃碰完（之後還沒打第二張）'), kong = check('有暗槓');
  manualBox.append(middle.box, outer.box, called.label, kong.label); clueSet.append(manualBox);
  const rivalLabel = node('label', 'analytics-select'), rival = node('select'); rivalLabel.append(node('span', '', '實測點用哪種對手'), rival);
  RIVALS.forEach(([name], i) => { const o = node('option', '', name); o.value = String(i); rival.append(o); }); rival.addEventListener('change', () => draw());
  controls.append(meldSet, river.box, clueSet, rivalLabel);
  const big = node('p', 'analytics-big'), say = node('p', 'analytics-say'), which = node('p', 'analytics-which'), used = node('p', 'analytics-note'), compare = node('p', 'analytics-check');
  result.setAttribute('aria-live', 'polite'); result.append(big, say, which, used, compare);
  const chart = svg('svg', { viewBox: '0 0 640 300', role: 'img', 'aria-labelledby': 'an-chart-title an-chart-desc', class: 'analytics-svg' });
  const caption = node('figcaption'), numbers = node('details', 'analytics-numbers');
  plot.append(chart, caption, numbers); layout.append(controls, result, plot); box.append(layout);
  const W = 640, H = 300, L = 44, R = 52, T = 12, B = 34, x = (d: number) => L + d / MAX_DISCARDS * (W - L - R), y = (p: number) => T + (1 - p) * (H - T - B);
  const clues = (): Clues | undefined => manual ? { recentMiddle: middle.get(), outerShare: outer.get() / 100, justCalled: called.input.checked, kong: kong.input.checked } : undefined;
  /** 切到自己設定時，從目前這一格的實測平均開始。 */
  function seed(): void {
    const c = defaultClues(melds, river.get()); middle.set(Math.round(c.recentMiddle)); outer.set(Math.round(c.outerShare * 20) * 5); called.input.checked = c.justCalled; kong.input.checked = c.kong;
  }
  function draw(): void {
    const d = river.get(), c = clues(), x0 = inputOf(Math.min(4, melds), d, c), p = tenpaiNow(melds, d, c), run = RIVALS[Number(rival.value)], m0 = measured(Math.min(4, melds), d);
    manualBox.querySelectorAll('input').forEach(el => { el.disabled = !manual; });
    manualBox.classList.toggle('is-off', !manual);
    big.textContent = melds >= 5 ? '一定聽牌' : `約 ${Math.round(p * 100)}%`;
    say.textContent = melds >= 5 ? '五組全亮出來只剩一張單吊：手上那張就是聽口，規則上必定聽牌，不用估。' : `亮 ${melds} 組、打過 ${d} 張的對手：${roughly(p)}已經聽牌。`;
    which.textContent = melds >= 5 ? '規則判定，不經模型。'
      : !READ_ACTIVE ? `用的是 ${STRATEGY_VERSION}。`
      : `${isNewCell(melds, d) ? `這一格用新版 ${TENPAI_READ_VERSION}。` : `這一格沿用舊版 ${STRATEGY_VERSION}：開發集上新版在這一格偏差較大或樣本不足。`}${isExtrapolated(melds, d) ? ` 外推：訓練牌局裡這種組數與張數只有 ${whole(m0.n)} 筆（少於 ${EXTRAPOLATE_BELOW}），只供參考。` : ''}`;
    used.textContent = melds >= 5 || !READ_ACTIVE ? '舊版只看組數與張數，牌河線索不影響數字。'
      : `${manual ? '代入你設定的線索' : '代入實測平均線索'}：最近三張中張 ${x0.recentMiddle.toFixed(manual ? 0 : 1)} 張、么九字牌 ${pc(x0.outerShare)}、剛吃碰完${x0.justCalled ? '是' : '否'}、暗槓${x0.kong ? '有' : '無'}${manual ? '' : `（實測：剛吃碰 ${pc(m0.called)}、有暗槓 ${pc(m0.kong)}，未過半就當成沒有）`}；牌牆約 ${Math.round(x0.available)} 張（一律用實測平均）。${manual && d < 3 && middle.get() > d ? '打過不到 3 張，中張最多算打過的張數。' : ''}${manual && !d ? '一張都沒打時沒有牌河線索。' : ''}`;
    const band = meldBandOf(melds), seen = band < 0 ? [] : observed(run[1], band), cell = seen.find(o => d >= o.from && d <= o.to);
    compare.textContent = melds >= 5 ? '' : cell ? `老手數據（${run[0]}，${groupName(band, cell.river)}）實際 ${pc(cell.value)}（±${pc(cell.margin, 1)}，${whole(cell.count)} 次）。` : '這一格老手數據樣本太少，沒有實測可對照。';
    caption.textContent = `橫軸：他打過幾張；縱軸：已經聽牌的機率。粗線是你選的組數，細線是其他組數；${manual ? '每條線都用你設定的線索' : '每一點都代入那個組數、張數的實測平均線索'}。虛線＝外推（訓練樣本少於 ${EXTRAPOLATE_BELOW} 筆）。${READ_ACTIVE ? '底下的灰條＝這段張數沿用舊版。' : ''}`;
    const lines = [0, 1, 2, 3, 4].map(m => curve(m, c)), parts: SVGElement[] = [svg('title', { id: 'an-chart-title' }, '對手聽牌機率與打牌張數'),
      svg('desc', { id: 'an-chart-desc' }, `亮 ${melds} 組時，打過 0 張約 ${pc(tenpaiNow(melds, 0, c))}，${MAX_DISCARDS} 張約 ${pc(tenpaiNow(melds, MAX_DISCARDS, c))}；目前 ${d} 張約 ${pc(p)}。`)];
    for (const v of [0, 0.25, 0.5, 0.75, 1]) parts.push(svg('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'an-grid' }), svg('text', { x: L - 6, y: y(v) + 4, class: 'an-axis', 'text-anchor': 'end' }, pc(v)));
    for (const t of [0, 4, 8, 12, 16, 20, 24]) parts.push(svg('text', { x: x(t), y: H - B + 18, class: 'an-axis', 'text-anchor': 'middle' }, `${t}`));
    parts.push(svg('text', { x: W - R, y: H - 2, class: 'an-axis', 'text-anchor': 'end' }, '打過幾張'));
    // 回退格：目前組數下，哪幾段張數沿用舊版。
    if (READ_ACTIVE && melds < 5) for (let t = 0; t <= MAX_DISCARDS; t++) if (!isNewCell(melds, t)) parts.push(svg('rect', { x: x(Math.max(0, t - 0.5)), y: H - B - 5, width: x(Math.min(MAX_DISCARDS, t + 0.5)) - x(Math.max(0, t - 0.5)), height: 5, class: 'an-fallback' }));
    // 實線與虛線分開畫：相鄰兩點有一點是外推，那一段就是虛線。
    const seg = (m: number, dashed: boolean) => lines[m].map((v, i) => i && (isExtrapolated(m, i) || isExtrapolated(m, i - 1)) === dashed ? `M${x(i - 1).toFixed(1)},${y(lines[m][i - 1]).toFixed(1)}L${x(i).toFixed(1)},${y(v).toFixed(1)}` : '').join('');
    for (let m = 0; m <= 4; m++) for (const dashed of [false, true]) { const path = seg(m, dashed); if (path) parts.push(svg('path', { d: path, class: `an-line${m === melds ? ' is-current' : ''}${dashed ? ' is-extra' : ''}` })); }
    const tags = spreadLabels(lines.map(l => y(l[MAX_DISCARDS])), 14, T + 4, H - B - 8);
    tags.forEach((ty, m) => parts.push(svg('text', { x: W - R + 6, y: ty + 4, class: `an-tag${m === melds ? ' is-current' : ''}` }, `${m} 組`)));
    if (melds >= 5) parts.push(svg('line', { x1: L, x2: W - R, y1: y(1), y2: y(1), class: 'an-line is-current' }));
    for (const o of seen) {
      const mid = x((o.from + Math.min(o.to, 18)) / 2);
      parts.push(svg('line', { x1: mid, x2: mid, y1: y(Math.min(1, o.value + o.margin)), y2: y(Math.max(0, o.value - o.margin)), class: 'an-err' }), svg('rect', { x: mid - 5, y: y(o.value) - 5, width: 10, height: 10, class: 'an-dot' }));
    }
    parts.push(svg('line', { x1: x(d), x2: x(d), y1: T, y2: H - B, class: 'an-now' }), svg('circle', { cx: x(d), cy: y(melds >= 5 ? 1 : p), r: 6, class: 'an-mark' }));
    chart.replaceChildren(...parts);
    const mark = (m: number, t: number) => `${pc(tenpaiNow(m, t, c))}${isExtrapolated(m, t) ? '*' : ''}${READ_ACTIVE && !isNewCell(m, t) ? '†' : ''}`;
    const sum = node('summary', '', '看數字'), rows = [0, 4, 8, 12, 16, 20, 24].map(t => [`${t} 張`, ...[0, 1, 2, 3, 4].map(m => mark(m, t))]);
    numbers.replaceChildren(sum, table('圖上的聽牌機率（列：打過幾張；欄：亮幾組）', ['打過', '0 組', '1 組', '2 組', '3 組', '4 組'], rows), node('p', 'analytics-note', `* 外推（訓練樣本少於 ${EXTRAPOLATE_BELOW} 筆）${READ_ACTIVE ? '；† 這一格沿用舊版' : ''}。`));
  }
  draw();
  box.append(formula(READ_ACTIVE ? [
    `新版 ${TENPAI_READ_VERSION}：聽牌機率 = 1 ÷ (1 + e^(−z))`,
    'z = 截距 + 亮幾組 + 該組數自己的打牌張數折線（4、8、12 張轉折）+ 還沒打牌',
    '    + 最近三張中張數 + 中張數 × 打過張數 + 中張數 × 有沒有亮牌',
    '    + 么九字牌比例 + 剛吃碰完 + 牌牆剩幾張 + 有暗槓',
    `回退格：聽牌機率 = 舊版 ${STRATEGY_VERSION}（只看亮幾組、打過幾張）`,
    '五組全公開：聽牌機率 = 1（規則判定，不經模型）',
    `放槍率與攻守分數：仍用舊版 ${STRATEGY_VERSION} 的聽牌機率`,
  ] : [
    `${STRATEGY_VERSION}：聽牌機率 = 1 ÷ (1 + e^(−z))`,
    'z = 截距 + 亮幾組 + 打過張數 + 打過張數² + 打過張數 × 亮幾組',
    '五組全公開：聽牌機率 = 1（規則判定，不經模型）',
  ], [
    '係數來自本站電腦互打的大量牌局，對手是牌室的電腦；換成真人，或換成會防守、只顧進攻的打法，數字會變（選上面的對手類型對照）。',
    '只讀公開資訊：亮出幾組、打過幾張、打過哪些牌、有沒有剛吃碰、牌牆剩幾張。看不到暗手，所以同樣線索的對手裡有快有慢，這是平均。',
    '「實測平均線索」是訓練牌局裡同組數、同張數時的平均；剛吃碰、暗槓只有有或沒有，實測未過半就當成沒有。',
    '虛線是外推：那種組數與張數在訓練牌局裡很少見，模型只是照趨勢延伸。',
    '實測點是一段張數（例如 5～8 張）的平均，畫在那段的中間；點上下的線是 95% 區間。',
  ]));
  return box;
}

// ── 向聽與有效牌 ──
const EXAMPLE = ['1m', '2m', '3m', '4m', '6m', '9m', '7p', '8p', '9p', '5p', '5p', '2s', '3s', '9s', '1z', '7z', '7z'];
function shanten(): HTMLElement {
  const box = card('shanten', '向聽：離聽牌還差幾步', '向聽數＝至少還要進幾張有效牌才聽牌；0 就是聽牌。有效牌＝摸到會讓向聽數變少的牌。下面是一手 17 張的牌，選一張打掉，看剩下 16 張離聽牌多遠。');
  const counts = KINDS.map(k => 4 - EXAMPLE.filter(t => t === k).length), analyzer = createAnalyzer({ source: 'public', counts });
  const choices = analyzer.discards(EXAMPLE, [], [...new Set(EXAMPLE)], false), best = choices.filter(c => choices.every(o => compareAnalysis(c.analysis, o.analysis) >= 0)).map(c => c.kind);
  const row = node('div', 'analytics-hand'), out = node('div', 'analytics-out'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', '選一張打掉'); out.setAttribute('aria-live', 'polite');
  const show = (kind: string) => {
    const a = choices.find(c => c.kind === kind)!.analysis, kinds = a.effectiveTiles.filter(t => t.count);
    out.replaceChildren(node('p', 'analytics-say', `打${tileName(kind)}：${listeningDistance(a.shanten)}（向聽 ${a.shanten}）。有效牌 ${kinds.length} 種、外面還剩 ${a.improving} 張。${best.includes(kind) ? '這是牌效最好的打法之一。' : `牌效最好的是打${best.map(tileName).join('或')}。`}`),
      node('p', 'analytics-note', kinds.length ? `有效牌：${kinds.map(t => `${tileName(t.kind)}（${t.count}）`).join('、')}` : '沒有有效牌。'));
    row.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.kind === kind)));
  };
  for (const kind of EXAMPLE.filter((k, i) => EXAMPLE.indexOf(k) === i)) {
    const b = node('button', 'analytics-tile'); b.type = 'button'; b.dataset.kind = kind; b.setAttribute('aria-label', `打${tileName(kind)}`); b.append(tile(kind, 'tile-small'));
    b.addEventListener('click', () => show(kind)); row.append(b);
  }
  box.append(row, out); show(best[0]);
  box.append(formula(['向聽數 = 湊成「五組＋一對」最少還缺幾張 − 1', '有效牌張數 = Σ 每種有效牌 外面還看不到的張數'], ['「外面還剩」是扣掉自己手上與桌面看得到的牌，不是牌牆裡真正還有幾張；別家手上可能握著。', '這裡只算一步：有效牌多不代表聽牌後好胡，每手推敲另外看聽牌後剩幾張。']));
  return box;
}

// ── 有效進牌率 ──
function draws(): HTMLElement {
  const box = card('draws', '有效進牌率：接下來摸得到嗎', '有效牌 12 張不代表下一張就摸到。看不到的牌很多，摸幾次至少中一張的機率要另外算。');
  const out = node('p', 'analytics-big'), say = node('p', 'analytics-say'); out.setAttribute('aria-live', 'polite');
  const paint = () => { const p = drawChance(useful.get(), unseen.get(), times.get()); out.textContent = `約 ${Math.round(p * 100)}%`; say.textContent = `有效牌 ${useful.get()} 張、看不到的牌 ${unseen.get()} 張，接下來摸 ${times.get()} 次至少摸到一張：${roughly(p)}。每摸一次只有約 ${pc(useful.get() / unseen.get())}。`; };
  const useful = slider('有效牌張數', 1, 40, 1, 12, v => `${v} 張`, () => paint()), unseen = slider('看不到的牌', 41, 120, 1, 80, v => `${v} 張`, () => paint()), times = slider('還能摸幾次', 1, 15, 1, 4, v => `${v} 次`, () => paint());
  const grid = node('div', 'analytics-controls is-row'); grid.append(useful.box, unseen.box, times.box); box.append(grid, out, say); paint();
  box.append(formula(['至少摸到一張 = 1 − C(看不到 − 有效, 摸幾次) ÷ C(看不到, 摸幾次)'], ['假設看不到的牌隨機排；其實有些在別家手上永遠摸不到，所以這是偏樂觀的上限。', '還沒算吃、碰：別家打出有效牌時也可能叫到。']));
  return box;
}

// ── 聽牌不等於胡牌 ──
function readyVsWin(): HTMLElement {
  const box = card('ready', '聽牌跟胡牌差在哪', '聽牌只代表「差最後一張」。能不能胡，還要看外面剩幾張能胡、別人先胡或流局。下面是老手數據的實測：聽牌那一刻還剩幾張，最後自己真的胡了幾成。');
  const LIVE = ['1～2 張', '3～4 張', '5～6 張', '7～8 張', '9～12 張', '13 張以上'];
  const rows = LIVE.flatMap((label, i) => { const c = EXPERT.cells[`live|${i}`]; return c && c[0] >= 200 ? [[label, `${pc(c[1])}（±${pc(c[2], 1)}）`, whole(c[0])]] : []; });
  box.append(table(`聽牌時外面還剩幾張能胡 → 最後自己胡了幾成（expert-data.ts，腳本種子從 8,000,000 起，${whole(EXPERT.hands)} 局）`, ['還剩', '最後胡了', '次數'], rows));
  box.append(node('p', 'analytics-note', '就算剩很多張，也有三四成胡不了：別家先胡、自己放槍或流局都會打斷。所以聽牌後還是要看要打的牌危不危險。'));
  box.append(formula(['胡牌率 ≈ 聽牌率 × 聽牌後能胡到的機會', '聽牌後能胡到的機會 隨「外面還剩幾張」與「還能摸幾次」增加'], ['這是自家照均衡打法、三家是牌室電腦的結果；早聽牌的手本來就比較好，不能看成「硬拚聽牌就有這個勝率」。']));
  return box;
}

// ── 單家與全桌放槍率 ──
function dealIn(): HTMLElement {
  const box = card('dealin', '單家放槍率與全桌放槍率', '一張牌會放槍給某一家，要他已經聽牌，而且剛好聽這張。三家分開算，再合起來就是這張的全桌放槍率。');
  const names = ['下家', '對家', '上家'], rows = node('div', 'analytics-rivals'), out = node('p', 'analytics-big'), say = node('p', 'analytics-say'); out.setAttribute('aria-live', 'polite');
  const sliders = names.map((name, i) => {
    const set = node('fieldset', 'analytics-rival'), legend = node('legend', '', name), single = node('p', 'analytics-note');
    const t = slider('已經聽牌', 0, 100, 1, [20, 55, 10][i], v => `${v}%`, () => paint()), w = slider('剛好聽這張', 0, 40, 1, [6, 8, 6][i], v => `${v}%`, () => paint());
    set.append(legend, t.box, w.box, single); rows.append(set); return { t, w, single };
  });
  function paint(): void {
    const list = sliders.map(s => ({ tenpai: s.t.get() / 100, wait: s.w.get() / 100 }));
    sliders.forEach((s, i) => { s.single.textContent = `放槍給${names[i]}：約 ${pc(singleDealIn(list[i]), 1)}`; });
    const all = tableDealIn(list); out.textContent = `全桌約 ${pc(all, 1)}`;
    say.textContent = `這張打出去，${roughly(all)}會被某一家胡。比三家相加（${pc(list.reduce((n, r) => n + singleDealIn(r), 0), 1)}）略小，因為同一張只會放槍一次。`;
  }
  box.append(rows, out, say); paint();
  box.append(formula(['單家放槍率 = 他已聽牌的機率 × 這張是他聽口的機率', '全桌放槍率 = 1 − (1 − 下家)(1 − 對家)(1 − 上家)'], ['多家同時能胡時只由離出牌者最近的一家胡（R07）：影響賠給誰、賠多少，不影響會不會放槍。', '「剛好聽這張」本站另有模型看筋牌、他打過的牌、剩幾張等；這裡讓你自己拉，感受兩個機率怎麼相乘。', '他上次打牌後這張出現過而他沒胡，或剩下的牌湊不出能胡這張的牌型，才算「保證安全」；其他都只是機率。']));
  return box;
}

// ── 攻守期望 ──
function stake(): HTMLElement {
  const box = card('stake', '攻守期望：衝還是退', '把「能胡回來的分」和「要賠出去的分」換成同一個單位相減，就能比較兩張牌。每手推敲與教練就是這樣比的。');
  const out = node('p', 'analytics-big'), say = node('p', 'analytics-say'); out.setAttribute('aria-live', 'polite');
  const win = slider('胡牌率', 0, 80, 1, 30, v => `${v}%`, () => paint()), points = slider('胡了平均拿', 30, 200, 5, 80, v => `${v} 分`, () => paint());
  const risk = slider('這張放槍率', 0, 40, 0.5, 8, v => `${v}%`, () => paint()), loss = slider('放槍平均賠', 30, 150, 5, 50, v => `${v} 分`, () => paint());
  const later = slider('之後被胡或被自摸', 0, 50, 1, 25, v => `${v}%`, () => paint()), laterLoss = slider('那時平均賠', 10, 120, 5, 40, v => `${v} 分`, () => paint());
  const safe = slider('對照：打最安全那張的淨期望分', -30, 30, 0.5, -2, v => `${v > 0 ? '+' : ''}${v} 分`, () => paint());
  const grid = node('div', 'analytics-controls is-row'); grid.append(win.box, points.box, risk.box, loss.box, later.box, laterLoss.box, safe.box);
  function paint(): void {
    const s = { win: win.get() / 100, points: points.get(), dealIn: risk.get() / 100, loss: loss.get(), laterRisk: later.get() / 100, laterLoss: laterLoss.get() };
    const r = stakeOf(s), gate = breakEven(s, safe.get());
    out.textContent = `淨期望 ${r.net >= 0 ? '+' : ''}${r.net.toFixed(0)} 分`;
    say.textContent = `進攻期望約 ${r.attack.toFixed(0)} 分、防守代價約 ${r.defense.toFixed(0)} 分。${gate === null ? '' : `和最安全那張比，這張放槍率要低於約 ${pc(gate)} 才划算，現在是 ${pc(s.dealIn, 1)}，所以${s.dealIn < gate ? '衝' : '退'}。`}差 1 分以內當成一樣好。`;
  }
  box.append(grid, out, say); paint();
  box.append(formula([
    '淨期望分 = 進攻期望 − 防守代價',
    '進攻期望 = (1 − 這張放槍率) × 胡牌率 × 胡了平均拿',
    '防守代價 = 這張放槍率 × 放槍平均賠 + (1 − 這張放槍率) × 之後被胡或被自摸 × 那時平均賠',
    '不放槍時的淨值 K = 胡牌率 × 胡了平均拿 − 之後被胡或被自摸 × 那時平均賠',
    '門檻（這張放槍率要低於它才划算）= (K − 最安全那張的淨期望分) ÷ (K + 放槍平均賠)',
  ], [
    '範圍：打牌、吃、碰、過都用這條算式（吃碰先找吃碰後最好的打牌，再和「過」比）。槓沒有納入，只沿用電腦原本的判斷。',
    '真正的模型把「之後被胡」與「被自摸」分開估，也看離聽牌多遠、剩幾巡；這裡合成一項方便拉。',
    '期望值是很多局的平均：照建議打這一局仍可能放槍，不照打也可能胡。',
  ]));
  return box;
}

// ── 模型驗證 ──
function validation(): HTMLElement {
  const box = card('check', '模型準不準', '說「三成機率聽牌」準不準，不能看一局，要看很多次「說三成」的時候，是不是真的約三成聽牌。');
  const toy = node('div', 'analytics-controls is-row'), out = node('p', 'analytics-say'); out.setAttribute('aria-live', 'polite');
  const p = slider('你預測他聽牌的機率', 0, 100, 1, 30, v => `${v}%`, () => paint());
  function paint(): void { const v = p.get() / 100; out.textContent = `Brier 分數：他真的聽牌 ${brier(v, 1).toFixed(2)}、沒聽 ${brier(v, 0).toFixed(2)}。越小越好；一律猜 50% 每次都是 0.25。`; }
  toy.append(p.box); box.append(toy, out); paint();
  // 每個格子：三種對手的實測 vs 模型在該段張數的平均（粗略對照）。
  const rows: string[][] = [];
  MELD_BANDS.forEach(([a, b], m) => RIVER_BANDS.forEach(([from, to], r) => {
    const cells = RIVALS.map(([, run]) => run.cells[`tenpai|${m}|${r}`]), main = cells[0];
    if (!main || main[0] < 200) return;
    const show = (c: (typeof cells)[number]) => !c || c[0] < 200 ? '—' : `${pc(c[1])}±${pc(c[2], 1)}`, model = bandAverage(m, r), off = Math.abs(model - main[1]) > main[2] + 0.02;
    rows.push([groupName(m, r), `${pc(model)}${off ? '（差較多）' : ''}`, ...cells.map(show)]);
  }));
  const r = TENPAI_REPORT;
  if (READ_ACTIVE && r) {
    const t = r.test, signed = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}`;
    const status = node('p', 'analytics-status');
    status.textContent = `最終測試：另取 ${whole(r.hands)} 局（${whole(r.samples.test)} 筆，種子 ${whole(r.seeds.test)} 起，擬合係數與決定回退格都沒用過）。混合後 Brier ${t.metrics.old.brier} → ${t.metrics.mixed.brier}，`
      + `同一筆配對相減 ${(t.diff.mixed.mean * 1e4).toFixed(1)}（±${(t.diff.mixed.margin * 1e4).toFixed(1)}）×10⁻⁴，${t.diff.mixed.mean + t.diff.mixed.margin < 0 ? '95% 區間整段小於 0' : '95% 區間沒有整段小於 0'}；log loss ${t.metrics.old.logLoss} → ${t.metrics.mixed.logLoss}；十分位平均偏差（ECE）${t.ece.old} → ${t.ece.mixed}。`
      + `改善不大：只猜平均的 Brier 是 ${t.constant}，新舊都已經比它好很多，這次是在這個基礎上再好一點。`;
    box.append(status);
    const rows2 = t.groups.map(g => {
      const flag = (bias: number, margin: number) => `${signed(bias)}±${(margin * 100).toFixed(1)}${Math.abs(bias) > margin ? ' 超出' : ''}`;
      return [cellName(`${g.melds}|${g.river}`), g.usesNew ? '新版' : '沿用舊版', whole(g.n), pc(g.actual, 1), flag(g.old - g.actual, g.marginOld), flag(g.mixed - g.actual, g.marginMixed)];
    });
    box.append(table('最終測試的各格偏差（預測−實際，百分點；± 是 95% 區間）', ['格子', '用哪一版', '筆數', '實際聽牌', '舊版偏差', '混合偏差'], rows2));
    box.append(node('p', 'analytics-note', `哪些格子退回舊版，是先在開發集（種子 ${whole(r.seeds.dev)} 起 ${whole(r.hands)} 局）上決定的：新版偏差超出誤差又比舊版大的 ${r.dev.worse.length} 格（${r.dev.worse.map(cellName).join('、')}），加上樣本不到 300 筆或沒有樣本的格子，都沿用舊版；之後才看最終測試，沒有再改。標「超出」的格子照實列出，不代表已修好。`));
    box.append(node('p', 'analytics-note', `攻守算式（放槍率、淨期望分、建議）沒有重新訓練，仍用舊版 ${STRATEGY_VERSION} 的聽牌機率；教練與推敲的「三家威脅」在新版格會同時寫出新版數字與攻守用的原估計，回退格兩者相同就註明沿用。`));
  } else box.append(node('p', 'analytics-status', `新版讀牌估計尚未啟用；這一頁、教練與推敲用的都是 ${STRATEGY_VERSION}。`));
  box.append(table('模型（教練顯示的估計）對照老手數據的實測聽牌比例', ['分組', '模型', ...RIVALS.map(([name]) => name)], rows));
  box.append(node('p', 'analytics-note', '模型是用「牌室的電腦」校準的，和第一欄實測最接近。對手換成會防守或只顧進攻的打法時，亮兩組的那幾格差最多：數字只對本站電腦成立。老手數據是自家照均衡打法時從自家看出去的統計，和校準牌局不完全一樣，這張表只能粗略對照。'));
  box.append(formula(['Brier = 平均（預測機率 − 結果）²，結果：聽牌 1、沒聽 0', '配對 Brier 差 = 同一筆觀察，混合的 (預測 − 結果)² 減舊版的，再平均；誤差以局為單位', 'log loss = 平均 −log(預測給實際結果的機率)', '分組偏差 = 這一組的平均預測 − 實際比例'], [
    '訓練、開發、最終測試用三段不重疊的種子；老手數據又是另一批牌局。',
    '「模型」欄是一段張數裡的平均，按訓練牌局裡各張數出現的次數加權、代入實測平均線索；只能粗略對照，差 2 個百分點以上又超出區間才標「差較多」。',
    '本站沒有真人牌局資料，也不收集玩家資料；所有數字都是電腦互打。',
  ]));
  return box;
}

// ── 數據中心：版本與實驗比較、預測誤差、得分與勝率 ──
/** 下拉選單；值改變時呼叫 onChange。 */
function choose<T extends string>(label: string, options: readonly (readonly [T, string])[], value: T, onChange: () => void): { box: HTMLElement; get: () => T } {
  const box = node('label', 'analytics-select'), el = node('select'); box.append(node('span', '', label), el);
  for (const [v, text] of options) { const o = node('option', '', text); o.value = v; o.selected = v === value; el.append(o); }
  el.addEventListener('change', onChange); return { box, get: () => el.value as T };
}
/** 單選按鈕組（外觀同「他亮出幾組」）。 */
function radios<T extends string>(legend: string, name: string, options: readonly (readonly [T, string])[], value: T, onChange: () => void): { box: HTMLElement; get: () => T } {
  const box = node('fieldset', 'analytics-melds center-radios'); box.append(node('legend', '', legend));
  for (const [v, text] of options) { const label = node('label'), input = node('input'); input.type = 'radio'; input.name = name; input.value = v; input.checked = v === value; input.addEventListener('change', onChange); label.append(input, node('span', '', text)); box.append(label); }
  return { box, get: () => (box.querySelector<HTMLInputElement>('input:checked')?.value ?? value) as T };
}
const sign = (v: number, digits: number, scale = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v * scale).toFixed(digits)}`;
type Row = { label: string; mean: number; lo: number; hi: number; cls?: string };
/** 點＋區間圖：每列一個估計值與 95% 區間，0 有一條中線。 */
function intervalChart(id: string, title: string, rows: Row[], show: (v: number) => string): SVGSVGElement {
  const W = 640, L = 230, R = 24, T = 10, row = 30, H = T + rows.length * row + 26;
  const lo = Math.min(0, ...rows.map(r => r.lo)), hi = Math.max(0, ...rows.map(r => r.hi)), pad = (hi - lo || 1) * 0.08, a = lo - pad, b = hi + pad;
  const x = (v: number) => L + (v - a) / (b - a) * (W - L - R);
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': `${id}-t ${id}-d`, class: 'analytics-svg center-chart' });
  const parts: SVGElement[] = [svg('title', { id: `${id}-t` }, title), svg('desc', { id: `${id}-d` }, rows.map(r => `${r.label}：${show(r.mean)}，95% 區間 ${show(r.lo)} 到 ${show(r.hi)}`).join('；'))];
  parts.push(svg('line', { x1: x(0), x2: x(0), y1: T - 4, y2: H - 22, class: 'an-zero' }), svg('text', { x: x(0), y: H - 6, class: 'an-axis', 'text-anchor': 'middle' }, '0'));
  for (const v of [a + pad, b - pad]) if (Math.abs(v) > 1e-12) parts.push(svg('text', { x: x(v), y: H - 6, class: 'an-axis', 'text-anchor': 'middle' }, show(v)));
  rows.forEach((r, i) => {
    const y = T + i * row + row / 2, cls = r.cls ? ` ${r.cls}` : '';
    parts.push(svg('text', { x: L - 8, y: y + 4, class: `an-axis center-label${cls}`, 'text-anchor': 'end' }, r.label),
      svg('line', { x1: x(r.lo), x2: x(Math.max(r.hi, r.lo)), y1: y, y2: y, class: `an-err center-err${cls}` }),
      svg('rect', { x: x(r.mean) - 5, y: y - 5, width: 10, height: 10, class: `an-dot${cls}` }));
  });
  chart.replaceChildren(...parts); return chart;
}
const statusName: Record<Version['status'], string> = { published: '已公開', rejected: '未採用', pending: '待審', candidate: '本輪候選' };

function versionsCard(): HTMLElement {
  const box = card('versions', '版本與實驗比較', '四個讀牌版本各自的來源、條件、樣本與限制。比較圖一次只看一批樣本：不同種子、不同抽樣的數字不放在同一張圖裡比。');
  const failed = gateRows().filter(g => !g.pass), status = node('p', 'analytics-status center-verdict');
  status.textContent = CENTER.adopted ? `本輪結論：候選 ${R3_VERSION} 通過預先訂好的全部驗收條件。`
    : `本輪結論：候選 ${R3_VERSION} 沒有通過預先訂好的驗收（未過 ${failed.length} 項：${failed.map(g => g.name).join('、')}），讀牌展示維持 ${TENPAI_READ_VERSION}；攻守算式一直是 ${STRATEGY_VERSION}，這次也沒有動。`;
  const list = versions(), picker = node('fieldset', 'center-versions'), detail = node('div', 'center-detail');
  picker.append(node('legend', '', '看哪一個版本')); detail.setAttribute('aria-live', 'polite');
  const show = (v: Version) => {
    const dl = node('dl');
    for (const [k, text] of [['來源', v.source], ['條件', v.conditions], ['樣本', v.sample], ['不確定性', v.uncertainty], ['限制', v.limits]]) dl.append(node('dt', '', k), node('dd', '', text));
    detail.replaceChildren(node('p', 'center-detail-title', `${v.badge}：${v.name}`), node('p', 'analytics-say', v.summary), dl);
  };
  for (const v of list) {
    const label = node('label', `center-version is-${v.status}`), input = node('input'); input.type = 'radio'; input.name = 'an-version'; input.value = v.key; input.checked = v.key === 'r3';
    input.addEventListener('change', () => show(v)); label.append(input, node('span', 'center-badge', v.badge), node('span', 'center-name', `${v.name}（${statusName[v.status]}）`)); picker.append(label);
  }
  show(list.find(v => v.key === 'r3')!);
  // 互動比較：樣本 × 分組 × 指標。
  const samples: (readonly [Sample, string])[] = [['holdout', SAMPLE_NAMES.holdout], ...(hasReport ? [['report', `${SAMPLE_NAMES.report}（R3 的發想資料，不作驗收）`] as const] : [])];
  const sample = choose('樣本', samples, 'holdout', () => draw()), metric = choose('指標', Object.entries(METRIC_NAMES) as [MetricKey, string][], 'brier', () => draw());
  const group = radios('分組', 'an-group', Object.entries(GROUP_NAMES).map(([k, v]) => [k as GroupKey, k === 'target' ? '目標格' : v] as const), 'overall', () => draw());
  const controls = node('div', 'analytics-controls is-row'), plot = node('figure', 'analytics-plot center-plot'), caption = node('figcaption'), out = node('div', 'center-out');
  out.setAttribute('aria-live', 'polite'); controls.append(sample.box, group.box, metric.box); plot.append(caption);
  function draw(): void {
    const s = sample.get(), g = group.get(), m = metric.get(), list = bars(s, g, m), diff = paired(s, g, m), digits = m === 'bias' || m === 'ece' ? 4 : 5;
    const head = `${SAMPLE_NAMES[s]}・${GROUP_NAMES[g]}・${METRIC_NAMES[m]}`;
    if (!list.length) {
      plot.replaceChildren(caption); caption.textContent = `${head}：這批樣本沒有這個數字。${s === 'report' ? '舊報告只有整體的 Brier、log loss 與 ECE，沒有分目標格，也沒有平均估計。' : 'ECE 只對整體計算。'}`;
      out.replaceChildren(); return;
    }
    const { min, max } = barScale(list), W = 640, L = 150, R = 90, row = 34, H = list.length * row + 12, x = (v: number) => L + (v - min) / (max - min) * (W - L - R);
    const chart = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-labelledby': 'center-bars-t center-bars-d', class: 'analytics-svg center-chart' });
    const parts: SVGElement[] = [svg('title', { id: 'center-bars-t' }, head), svg('desc', { id: 'center-bars-d' }, list.map(b => `${b.label} ${b.value.toFixed(digits)}`).join('；'))];
    list.forEach((b, i) => {
      const y = 6 + i * row, x0 = x(Math.min(0, b.value)), x1 = x(Math.max(0, b.value));
      parts.push(svg('text', { x: L - 8, y: y + 17, class: 'an-axis center-label', 'text-anchor': 'end' }, b.label), svg('rect', { x: x0, y: y + 4, width: Math.max(1, x1 - x0), height: 20, class: `center-bar is-${b.status}` }),
        svg('text', { x: x1 + 6, y: y + 18, class: 'an-axis' }, sign(b.value, digits).replace(/^\+/, m === 'bias' ? '+' : '')));
    });
    if (min < 0) parts.push(svg('line', { x1: x(0), x2: x(0), y1: 0, y2: H, class: 'an-zero' }));
    chart.replaceChildren(...parts); plot.replaceChildren(chart, caption);
    caption.textContent = `${head}。長條從 0 畫起：各版本差距很小時長條看起來幾乎一樣長，請看下面的配對差。`;
    const notes: Element[] = [];
    if (s === 'holdout') { const x0 = CENTER.holdout.metrics[g]; notes.push(node('p', 'analytics-note', `${GROUP_NAMES[g]}：${whole(x0.n)} 筆、${whole(x0.hands)} 局，實際聽牌 ${pc(x0.actual, 1)}；平均估計 ${STRATEGY_VERSION} ${pc(x0.balance3.mean, 1)}、${TENPAI_READ_VERSION} ${pc(x0.read2.mean, 1)}、${R3_VERSION} ${pc(x0.r3.mean, 1)}。`)); }
    if (diff.length) {
      const fmt = (v: number) => `${sign(v, 1, 1e4)}×10⁻⁴`;
      notes.push(node('p', 'center-subhead', `配對差（同一筆觀察相減、按局算 95% 區間；負的代表前者較好）`), intervalChart('center-paired', `${head} 的配對差`, diff, fmt),
        node('p', 'analytics-note', diff.map(d => `${d.label}：${fmt(d.mean)}［${fmt(d.lo)}，${fmt(d.hi)}］${d.hi < 0 ? '，整段小於 0' : d.lo > 0 ? '，整段大於 0' : d.lo === 0 && d.hi === 0 ? '，逐筆相同' : '，跨過 0'}`).join('；') + '。'));
    } else notes.push(node('p', 'analytics-note', '這個指標沒有配對差（只有 Brier 與 log loss 逐筆可比）。'));
    out.replaceChildren(...notes);
  }
  draw();
  const gates = table(`R3 預先訂好的驗收條件（${SAMPLE_NAMES.holdout}）`, ['條件', '結果', '數字'], gateRows().map(g => [g.name, g.pass ? '通過' : '未通過', g.detail]));
  const split = node('div', 'center-split'); split.append(picker, detail);
  box.append(status, split, node('h3', '', '互動比較'), controls, plot, out, node('h3', '', '驗收條件'), gates,
    node('p', 'analytics-note', `R3 的規則、種子與門檻在跑之前就寫死在 scripts/center-study.mjs，跑完沒有再改。目標格樣本（${whole(CENTER.holdout.metrics.target.n)} 筆）相對整體很少，區間很寬；沒過不代表 R3 一定比較差，只代表這批資料不足以支持換版。`));
  box.append(formula([
    'Brier = 平均（預測機率 − 結果）²；log loss = 平均 −log(給實際結果的機率)',
    '配對差 = 同一筆觀察兩版的差再平均；95% 區間以「局」為單位（同一局的觀察彼此相關）',
    'ECE = 依預測排序切十等份，每份 |平均預測 − 實際| 的平均',
    `${R3_VERSION}：${CENTER.rule}`,
  ], [
    `本輪樣本：${SAMPLE_NAMES.holdout}，四家都是牌室原本的電腦；每次有人要打牌，從他的視角讀另外三家，全部收、不抽樣；五組全公開（規則判定必聽）${CENTER.holdout.fiveMelds} 筆不進模型。`,
    `舊報告的最終測試是另一批種子、當時抽樣 40%，所以兩批樣本的數字不能直接相減。`,
    '全部是電腦互打，不是真人牌局；原始逐筆資料留在本機 research-local，不上站。',
  ]));
  return box;
}

/** 圖上用的短格名，例如「3 組・13+ 張」；表格與文字用 cellName 的完整說法。 */
const cellShort = (key: string) => { const [m, r] = key.split('|').map(Number); return `${['0～1', '2', '3', '4+'][m]} 組・${['0', '1～4', '5～8', '9～12', '13+'][r + 1]} 張`; };
const cellLabel = (key: string) => cellName(key);
function errorsCard(): HTMLElement {
  const box = card('errors', '預測誤差與重點偏差', `把觀察分成「亮幾組 × 打過幾張」的格子，看每一格平均估計比實際高還是低（${SAMPLE_NAMES.holdout}）。區間跨過 0 的格子看不出偏差；樣本少於 ${LOW_BELOW} 筆的格子另外列出。另用 12,000 局檢查亮四組、打過 9～12 張（four-study.mjs，種子 610,000,000 起）。每局每家只算首次，共 223 局、229 筆。read2 估 94.83%，實際 96.07%，差距的 95% 區間跨過零，未證實持續低估。下圖仍是原來的 4,000 局。`);
  const which = radios('看哪一版', 'an-bias', [['balance3', STRATEGY_VERSION], ['read2', TENPAI_READ_VERSION], ['r3', R3_VERSION]] as const, 'read2', () => draw());
  const plot = node('figure', 'analytics-plot center-plot'), caption = node('figcaption'), out = node('div', 'center-out'); out.setAttribute('aria-live', 'polite');
  const pp = (v: number) => `${sign(v, 1, 100)} 個百分點`;
  function draw(): void {
    const v = which.get(), rows = cellRows(v), main = rows.filter(r => !r.low), low = rows.filter(r => r.low), key = keyBiases(v);
    plot.replaceChildren(intervalChart('center-bias', `各格偏差（${v}）`, main.map(r => ({ label: `${cellShort(r.key)}（${whole(r.n)}）`, mean: r.bias, lo: r.bias - r.margin, hi: r.bias + r.margin, cls: r.target ? 'is-target' : r.outside ? 'is-off' : undefined })), x => `${sign(x, 1, 100)}`), caption);
    caption.textContent = `橫軸：平均估計 − 實際（百分點）；括號是筆數。金色是 R3 的目標格；橘色標記是偏差超出 95% 區間的格子。只畫樣本至少 ${LOW_BELOW} 筆的格子。`;
    out.replaceChildren(
      node('p', 'analytics-say', key.length ? `重點偏差（樣本夠、超出區間）：${key.slice(0, 4).map(r => `${cellLabel(r.key)} ${pp(r.bias)}`).join('；')}。` : '樣本夠的格子裡，沒有偏差超出 95% 區間的。'),
      node('p', 'analytics-note', low.length ? `低樣本（少於 ${LOW_BELOW} 筆，只列不判斷）：${low.map(r => `${cellLabel(r.key)} ${whole(r.n)} 筆`).join('、')}。` : '沒有低樣本的格子。'),
      table(`各格偏差（${v}；± 是 95% 區間，以局為單位）`, ['格子', '筆數', '局數', '實際聽牌', '偏差', '標記'],
        rows.map(r => [cellLabel(r.key), whole(r.n), whole(r.hands), pc(r.actual, 1), `${sign(r.bias, 1, 100)}±${(r.margin * 100).toFixed(1)}`, [r.target ? '目標格' : '', r.outside ? '超出' : '', r.low ? '低樣本' : ''].filter(Boolean).join('、') || '—'])));
  }
  box.append(which.box, plot, out); draw();
  box.append(formula(['偏差 = 這一格的平均估計 − 實際聽牌比例', '區間 = 以局為單位的 95% 區間，下限是逐筆獨立的二項誤差'], ['格子的界線與老手數據相同（亮 0～1／2／3／4 組以上 × 打過 0／1～4／5～8／9～12／13 張以上）。', '同一批觀察跨很多格子同時看，總會有幾格碰巧超出區間；標「超出」只是提醒，不是修正依據。']));
  return box;
}

function outcomesCard(): HTMLElement {
  const ab = CENTER.ab, arms = ['base', 'read2', 'r3'] as const;
  const box = card('outcomes', '得分、胡牌與放槍', `讀牌估計換掉之後，整局打起來會不會不一樣？這裡有兩份不同樣本的對照，分開列，不互相比。`);
  const iv = (r: { mean: number; lo: number; hi: number }, f: (v: number) => string) => `${f(r.mean)}［${f(r.lo)}，${f(r.hi)}］`;
  const pts = (v: number) => sign(v, 2), rate = (v: number) => `${(v * 100).toFixed(1)}%`, ppt = (v: number) => `${sign(v, 1, 100)}pp`;
  box.append(node('h3', '', `研究性 A/B（種子 ${whole(ab.seeds[0])}～${whole(ab.seeds[1])}，${whole(ab.hands)} 局，只探索）`),
    node('p', 'analytics-note', `來源為 center-study.mjs。座 0 以 tw16-balance-3 均衡為基準、三家原電腦，莊家依種子輪替（各 ${ab.dealers.join('／')} 局）。同一副牌打三次：只有「普通打牌」時，把聽牌率換成 read2 或 R3 乘同樣的聽口機率，照順位重算立即放槍與存活機會，其他（胡牌率、後續風險、吃碰槓胡）都不變。正式攻守沒有改。`),
    table('每局平均（［］是 95% 區間）', ['座 0 的打法', '每局淨分', '胡牌率', '放槍率', '普通打牌', '改打別張'],
      arms.map(a => { const x = ab.arms[a]; return [AB_NAMES[a], iv(x.score, pts), iv(x.win, rate), iv(x.dealIn, rate), whole(x.ordinary), a === 'base' ? '—' : whole(x.changed)]; })));
  const pairs = [['read2-base', `read2 − 正式`], ['r3-base', `R3 − 正式`], ['r3-read2', `R3 − read2`]] as const;
  const pick = choose('看哪個差值', [['score', '每局淨分'], ['win', '胡牌率'], ['dealIn', '放槍率']] as const, 'score', () => draw());
  const plot = node('figure', 'analytics-plot center-plot'), out = node('p', 'analytics-note'); out.setAttribute('aria-live', 'polite');
  function draw(): void {
    const k = pick.get(), f = k === 'score' ? pts : ppt;
    plot.replaceChildren(intervalChart('center-ab', `同牌配對差：${k === 'score' ? '每局淨分' : k === 'win' ? '胡牌率' : '放槍率'}`, pairs.map(([p, label]) => ({ label, ...ab.diffs[p][k] })), f));
    out.textContent = pairs.map(([p, label]) => { const d = ab.diffs[p], v = verdict(d[k]);
      return `${label}：${iv(d[k], f)}，${v === 'zero' ? '逐局完全相同' : v === 'unclear' ? '區間跨過 0，看不出差別' : v === 'better' ? '整段大於 0' : '整段小於 0'}；出牌不同 ${whole(d.differentHands)} 局`; }).join('。') + '。';
  }
  box.append(pick.box, plot, out); draw();
  const same = ab.diffs['r3-read2'];
  box.append(node('p', 'analytics-say', `${same.differentHands === 0 ? `R3 與 read2 在這 ${whole(ab.hands)} 局出牌完全相同。這不代表兩者等效：R3 只改「恰 3 組、打過 13 張以上」的對手，這種局面本來就少，${whole(ab.hands)} 局遇到又剛好改變選擇的機會很小。` : `R3 與 read2 有 ${whole(same.differentHands)} 局出牌不同。`}在正式均衡的同一個狀態下，改用 read2 會打別張的有 ${whole(ab.would.read2.decisions)} 手（${whole(ab.would.read2.hands)} 局），改用 R3 的有 ${whole(ab.would.r3.decisions)} 手（${whole(ab.would.r3.hands)} 局）。`));
  const s = DUEL.styles;
  box.append(node('h3', '', `#59 已公開：整局打法對戰（tw16-balance-3，${whole(DUEL.hands)} 局）`),
    table('strategy-duel.ts 與 STRATEGY-DUEL.json，種子 80,000,000～80,019,999。同一副牌只換自己這一家的打法，不能和上表直接相比。', ['整局的打法', '平均每局', '胡牌率', '放槍率', '均衡比它多（95% 區間）'],
      ([['balanced', '均衡'], ['attacker', '最攻'], ['legacy', '電腦原本'], ['defender', '最守']] as const).map(([k, name]) => { const x = s[k];
        return [name, `${sign(x.score, 1)} 分`, rate(x.win), rate(x.dealIn), x.balancedGain === undefined ? '—' : `${x.balancedGain.toFixed(2)} 分［${x.ci95![0].toFixed(2)}，${x.ci95![1].toFixed(2)}］`]; })));
  box.append(formula(['每局淨分 = 座 0 這一局的得失分（結算 delta）', '配對差 = 同一副牌兩種打法的差，再對局數平均；95% 區間 = 平均 ± 1.96 × 標準差 ÷ √局數', '放槍 = 座 0 失分且這局是榮胡或搶槓'], [
    `A/B 只有 ${whole(ab.hands)} 局，每局淨分的標準差很大，區間寬到看不出小差別；這不是正式打法的驗收。`,
    'read2／R3 的 A/B 只重算立即放槍與存活機會；胡牌率、後續放槍、退一步上限都還是用舊版聽牌率算的，所以不是完整的新攻守模型。',
    '#59 對戰表與 A/B 的種子、局數都不同；兩張表各自只在表內比較。',
  ]));
  return box;
}

const root = document.querySelector<HTMLElement>('#analytics')!;
const toc = node('nav', 'analytics-toc'); toc.setAttribute('aria-label', '本頁內容');
const study = [versionsCard(), errorsCard(), outcomesCard()], tools = [hero(), shanten(), draws(), readyVsWin(), dealIn(), stake(), validation()];
for (const [title, list] of [['研究結果', study], ['互動試算與模型', tools]] as const) {
  const group = node('div', 'analytics-toc-group'); group.append(node('p', 'analytics-toc-title', title));
  for (const s of list) { const a = node('a', '', s.querySelector('h2')!.textContent!) as HTMLAnchorElement; a.href = `#${s.id}`; group.append(a); }
  toc.append(group);
}
root.append(toc, ...study, ...tools);
if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
