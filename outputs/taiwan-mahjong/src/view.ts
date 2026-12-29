import { listeningDistance } from './terms.js';
import { coachAnalysis } from './coach.js';
import type { Analysis } from './analysis.js';
import type { Intent, Seat, ScoreResult } from './model.js';
import type { getObservation } from './engine.js';
import { kindOf, seatWind } from './tiles.js';
import { tileFace } from './tile-face.js';
import { SAME_SCORE, evaluateStrategy, type Option, type StrategyReport } from './strategy.js';
import { dealInText, percent, strategyActionName, strategyGap, strategyGapShort, strategyReason, strategyScore, strategySection } from './strategy-view.js';
import type { PlayFeedback } from './feedback.js';
import type { ReviewStatus } from './review-recorder.js';
import { themeControl } from './theme.js';

export type CoachMode = 'on' | 'off' | 'after';
export type UICommand =
  | { type: 'coach-mode'; value: CoachMode }
  | { type: 'start' | 'resume' | 'new' | 'next' | 'pause' | 'tutorial' | 'retry-save' | 'review-retry' | 'review-clear' | 'review-open' }
  | { type: 'practice' | 'practice-start' | 'practice-resume' | 'practice-replay' | 'practice-draw' | 'game' }
  | { type: 'practice-discard'; tileId: string }
  | { type: 'speed'; value: 'normal' | 'fast' }
  | { type: 'select'; tileId: string }
  | { type: 'intent'; intent: Intent; version: number };
export type ViewModel = {
  game: ReturnType<typeof getObservation> | null;
  selectedTile: string | null; drawnTile: string | null; busy: boolean; paused: boolean;
  coachEnabled?: boolean; coachMode?: CoachMode; coachNotice?: string; canRetrySave?: boolean;
  feedback?: PlayFeedback | null;
  review?: ReviewStatus;
  speed: 'normal' | 'fast'; status: string; notice: string; hasSave: boolean;
};
type Game = NonNullable<ViewModel['game']>;
type Send = (command: UICommand) => void;
const numerals = '一二三四五六七八九';
const honors = ['東', '南', '西', '北', '中', '發', '白'];
const flowers = ['春', '夏', '秋', '冬', '梅', '蘭', '菊', '竹'];
const names = ['你', '右席', '對席', '左席'];
const relations = ['真人', '下家・電腦', '對家・電腦', '上家・電腦'];
const meldNames = { chi: '吃', pon: '碰', exposedKong: '明槓', concealedKong: '暗槓', addedKong: '加槓' };

export function node<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
}
export function button(label: string, key: string, action: (event: MouseEvent) => void, className = 'button', disabled = false): HTMLButtonElement {
  const element = node('button', className, label);
  element.type = 'button'; element.disabled = disabled; element.dataset.focus = key;
  element.addEventListener('click', action);
  return element;
}
export function tileName(id: string): string {
  const kind = kindOf(id);
  if (kind[0] === 'f') return `${flowers[Number(kind[1]) - 1]}花`;
  if (kind[1] === 'z') return honors[Number(kind[0]) - 1];
  return `${numerals[Number(kind[0]) - 1]}${{ m: '萬', p: '筒', s: '條' }[kind[1]] ?? ''}`;
}
export function tile(id: string | null, size = '', selected = false): HTMLSpanElement {
  const kind = id === null ? '' : kindOf(id);
  const face = node('span', `tile ${size} ${id === null ? 'tile-back' : `suit-${kind[0] === 'f' ? 'f' : kind[1]}`} ${selected ? 'is-selected' : ''}`);
  face.setAttribute('role', 'img');
  if (id === null) { face.setAttribute('aria-label', '暗牌'); return face; }
  face.setAttribute('aria-label', tileName(id));
  face.append(tileFace(kind));
  return face;
}
function pill(text: string, className = ''): HTMLSpanElement { return node('span', `pill ${className}`, text); }
function signed(value: number): string { return value > 0 ? `+${value}` : String(value); }
function tableDealer(game: Game): Seat { return game.phase === 'matchResult' ? (game.dealer + 3) % 4 as Seat : game.dealer; }
function wind(game: Game, seat: number): string { return tileName(seatWind(seat as Seat, tableDealer(game))); }

function rules(): HTMLDetailsElement {
  const detail = node('details', 'rules'); detail.dataset.persist = 'rules';
  const summary = node('summary', '', '桌規與操作'); summary.dataset.focus = 'rules';
  const body = node('div', 'rules-body');
  body.append(node('p', 'eyebrow', 'TW16-CLASSIC-v1 · 本桌固定規則'), node('h3', '', '十六張，五組牌加一對眼睛'));
  const entries = [
    ['如何操作', '單擊選牌，快速連點同一張兩次即可打出。鍵盤可用 Tab 選牌，Enter 或空白鍵出牌。可吃、碰、槓、胡時會顯示合法選項，吃牌逐組列出；沒有真人倒數。結算自動彈出，可關閉查看牌桌再重新開啟。'],
    ['牌與座位', '144 張，含春夏秋冬、梅蘭菊竹。逆時針輪流；莊家為東，莊家起手 17 張，補花後直接出牌。'],
    ['摸牌與尾局', '固定留 16 張；補花、補槓同樣消耗可用牌。剩 3 張起不能吃、碰、明槓；最後打牌仍可胡。'],
    ['回應順序', '胡優先，再碰／明槓，最後下家吃；多家胡由離出牌者最近者胡。明槓不可取上家。'],
    ['吃碰與過水', '吃後不可打回能和吃入兩張組成順子的牌；碰後不可打同種。放棄合法胡會過水，須打出非自身聽口牌，或正式完成加槓才解除。過碰至自己下次出牌解除。'],
    ['槓與花', '暗槓牌種對其他家隱藏；加槓可搶胡。明槓補牌後本次不可一般自摸。七搶一、八仙過海強制花胡，均為 8 台；依取得花牌的時點判斷是否先補完。'],
    ['計分', '純積分，底 30、每台 10，零台可胡、無封頂。放槍一人付、自摸三人付。每筆涉及莊家，加莊家 1 台及連莊 2N 台。'],
    ['莊與一將', '莊胡或流局連莊；閒家胡才移莊。每四次移莊換圈，16 次移莊結束一將。結算後由你決定何時繼續。'],
    ['公平與續局', '三位電腦僅看自己的手牌及公開資訊。牌局存在這個瀏覽器；請留意畫面上的存檔提示。'],
  ];
  const list = node('dl');
  for (const [title, text] of entries) list.append(node('dt', '', title), node('dd', '', text));
  body.append(list);
  const scoreDetail = node('details', 'tai-reference'); scoreDetail.dataset.persist = 'tai-reference';
  scoreDetail.append(node('summary', '', '查看計台表'));
  const scoreList = node('p', '', '1 台：自摸、門清、三元每組、圈風、門風、正花每張、獨聽、搶槓、槓上開花、海底撈月。2 台：花槓每組、全求人、平胡、三暗刻。3 台：門清一摸三。4 台：碰碰胡、混一色、小三元。5 台：四暗刻。8 台：五暗刻、清一色、小四喜、大三元、七搶一、八仙過海。16 台：字一色、大四喜、人胡、地胡、天胡。');
  scoreDetail.append(scoreList, node('p', 'muted', '依完整拆法取最高台數，不同拆法不可混計。高階台項取代對應低階台項；純花胡不加一般台。沒有八對半、七對或宣告聽牌。'));
  body.append(scoreDetail); detail.append(summary, body); return detail;
}

function header(model: ViewModel, send: Send): HTMLElement {
  const head = node('header', 'site-header');
  const brand = node('div', 'brand');
  const mark = node('span', 'brand-mark', '雀'); mark.setAttribute('aria-hidden', 'true');
  const text = node('div'); text.append(node('h1', '', model.game ? '台灣十六張' : '從零到一百的麻將路'), node('p', '', model.game ? '一張一刻，好好打牌。' : '台灣十六張・學習與決策練習'));
  brand.append(mark, text); head.append(brand);
  const tools = node(model.game ? 'div' : 'nav', 'header-tools');
  if (model.game) {
    // A full page load returns home; the saved game stays and failed saves keep the native leave warning.
    const routes = node('a', 'button button-quiet', '選擇玩法'); routes.href = './'; routes.dataset.focus = 'choose-route';
    tools.append(pill('本地公平 AI', 'fair-pill'), routes);
  } else {
    tools.setAttribute('aria-label', '牌室導覽');
    const routes = node('a', 'home-nav-link', '選擇玩法'); routes.href = '#home-routes'; routes.dataset.focus = 'home-routes'; tools.append(routes);
  }
  const help = button('操作說明', 'tutorial', () => send({ type: 'tutorial' }), 'button button-quiet');
  // 牌桌頁頭窄時外觀選單收進操作說明；角標只是視覺提示，說明文字給螢幕閱讀器。
  if (model.game) help.setAttribute('aria-description', '內含外觀（淺色／深色）切換');
  tools.append(themeControl(), help);
  if (model.game) {
    const coachLabel = node('label', 'speed-label', '提示');
    const coachSelect = node('select'); coachSelect.dataset.focus = 'coach-mode'; coachSelect.setAttribute('aria-label', '對戰提示模式');
    for (const [value, label] of [['off', '不提示'], ['after', '打牌／吃碰後解釋'], ['on', '即時輔助']]) {
      const option = node('option', '', label); option.value = value; coachSelect.append(option);
    }
    coachSelect.value = model.coachMode ?? (model.coachEnabled === false ? 'off' : 'on');
    coachSelect.addEventListener('change', () => send({ type: 'coach-mode', value: coachSelect.value as CoachMode }));
    coachLabel.append(coachSelect); tools.append(coachLabel);
    tools.append(button('練習', 'practice', () => send({ type: 'practice' }), 'button button-quiet'));
    tools.append(button(model.paused ? '繼續牌局' : '暫停', 'pause', () => send({ type: 'pause' }), 'button button-quiet'));
    const speed = node('label', 'speed-label'); speed.append(node('span', '', '速度'));
    const select = node('select'); select.dataset.focus = 'speed'; select.setAttribute('aria-label', '電腦行牌速度');
    for (const [value, label] of [['normal', '一般'], ['fast', '快速']]) {
      const option = node('option', '', label); option.value = value; select.append(option);
    }
    select.value = model.speed; select.addEventListener('change', () => send({ type: 'speed', value: select.value === 'fast' ? 'fast' : 'normal' }));
    speed.append(select); tools.append(speed, button('重新一將', 'new', () => send({ type: 'new' }), 'button button-quiet'));
  }
  head.append(tools); return head;
}

/** 原創竹影山月：固定向量，不含任何外部資源或使用者資料。 */
function heroScene(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'hero-scene'); svg.setAttribute('viewBox', '0 0 1000 420');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid slice'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  const leaf = (x: number, y: number, angle: number, size: number, fill: string) =>
    `<path transform="translate(${x} ${y}) rotate(${angle}) scale(${size})" fill="${fill}" d="M0 0C14-7 40-8 62-1C40 5 15 6 0 0Z"/>`;
  const stalk = (x: number, top: number, width: number, fill: string) =>
    `<rect x="${x}" y="${top}" width="${width}" height="${440 - top}" rx="${width / 2}" fill="${fill}"/>` +
    [0, 1, 2, 3, 4, 5].map(n => `<rect x="${x - 1}" y="${top + 40 + n * 68}" width="${width + 2}" height="3" rx="1.5" fill="#06221b" opacity=".55"/>`).join('');
  svg.innerHTML = `<defs>
    <radialGradient id="hero-moon" cx="45%" cy="40%" r="60%"><stop offset="0" stop-color="#fbeac0"/><stop offset=".7" stop-color="#e7c57c"/><stop offset="1" stop-color="#c99d4f"/></radialGradient>
    <radialGradient id="hero-glow"><stop offset="0" stop-color="#f3d993" stop-opacity=".38"/><stop offset="1" stop-color="#f3d993" stop-opacity="0"/></radialGradient>
    <linearGradient id="hero-mist" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6efd9" stop-opacity="0"/><stop offset=".55" stop-color="#f6efd9" stop-opacity=".09"/><stop offset="1" stop-color="#f6efd9" stop-opacity="0"/></linearGradient>
  </defs>
  <circle cx="735" cy="118" r="150" fill="url(#hero-glow)"/>
  <circle cx="735" cy="118" r="54" fill="url(#hero-moon)"/>
  <path d="M735 64a54 54 0 0 1 0 108a44 54 0 0 0 0-108Z" fill="#b98c3f" opacity=".25"/>
  <path fill="#2c6650" opacity=".5" d="M0 300L90 248L170 270L270 200L360 246L450 214L560 262L650 196L760 236L860 190L1000 250V420H0Z"/>
  <rect y="230" width="1000" height="80" fill="url(#hero-mist)"/>
  <path fill="#1d5442" opacity=".82" d="M0 340L120 296L210 318L320 268L430 312L540 284L640 324L760 280L880 318L1000 292V420H0Z"/>
  <path fill="#123f32" d="M0 386L160 356L300 372L470 344L620 372L800 350L1000 372V420H0Z"/>
  <g opacity=".9">${stalk(938, 20, 13, '#0d3a2d')}${stalk(968, 70, 9, '#0a3126')}${stalk(18, 120, 10, '#0c372b')}</g>
  <g>${leaf(944, 70, 160, 1.5, '#0b3428')}${leaf(944, 70, 200, 1.3, '#124635')}${leaf(944, 150, 150, 1.6, '#0f3e30')}${leaf(944, 150, 205, 1.2, '#1a5541')}
    ${leaf(972, 120, 170, 1.1, '#0e3b2e')}${leaf(938, 240, 145, 1.4, '#0d3a2d')}${leaf(938, 240, 190, 1.1, '#17503d')}
    ${leaf(28, 170, -20, 1.3, '#0d3a2d')}${leaf(28, 170, 25, 1.05, '#16503d')}${leaf(26, 260, -35, 1.2, '#0f3f31')}
    ${leaf(820, 20, 150, 1.25, '#0a2f25')}${leaf(840, 6, 115, 1, '#114233')}${leaf(880, 30, 175, .9, '#c9a85a')}</g>`;
  return svg;
}

// 入場動畫只在本頁第一次畫首頁時播放；之後重繪（跨分頁存檔、視窗變化）不能讓卡片重新漂移、移走焦點。
let homeIntroPlayed = false;
function home(model: ViewModel, send: Send): HTMLElement {
  const main = node('main', homeIntroPlayed ? 'welcome' : 'welcome home-intro'); homeIntroPlayed = true;
  if (model.hasSave) {
    const resume = node('section', 'home-resume'); resume.setAttribute('aria-label', '繼續遊玩');
    const text = node('div'); text.append(node('strong', '', '上次的牌局還在，接著打。'), node('p', '', '繼續此瀏覽器保存的進度；也可以往下選擇其他玩法。'));
    resume.append(text, button('繼續上次牌局', 'resume', () => send({ type: 'resume' }), 'button home-action home-action-primary', model.busy)); main.append(resume);
  }
  const hero = node('section', 'welcome-hero');
  hero.append(heroScene());
  const copy = node('div', 'welcome-copy');
  const title = node('h2', '', '打得順手，\n也想得明白。'); title.tabIndex = -1; title.dataset.focus = 'home-entry';
  copy.append(node('p', 'eyebrow', '竹影牌室 · 台灣十六張'), title, node('p', 'welcome-description', '從認第一張牌，到想清楚下一張；\n照自己的節奏學、練、玩。'));
  const art = node('div', 'welcome-art'); art.setAttribute('aria-hidden', 'true');
  const fan = node('div', 'tile-fan'); ['1s', '5z', '1p'].forEach(id => fan.append(tile(id, 'tile-hero')));
  art.append(fan, node('span', 'hero-seal', '竹影'));
  hero.append(copy, art); main.append(hero);
  const routes = node('section', 'home-routes'); routes.setAttribute('aria-labelledby', 'home-routes');
  const routeHeading = node('div', 'home-section-heading');
  const heading = node('h2', '', '今天，想怎麼玩？'); heading.id = 'home-routes'; heading.tabIndex = -1;
  routeHeading.append(heading, node('p', '', '不必依序，挑一個入口就好。')); routes.append(routeHeading);
  const cards = node('div', 'home-cards');
  const card = (className: string, index: string, label: string, name: string, text: string, ...actions: HTMLElement[]) => {
    const article = node('article', `home-card ${className}`), tag = node('span', 'home-card-label');
    const number = node('span', 'home-card-index', index); number.setAttribute('aria-hidden', 'true');
    tag.append(number, label);
    const row = node('div', 'home-card-actions'); row.append(...actions);
    article.append(tag, node('h3', '', name), node('p', 'home-card-description', text), row); return article;
  };
  const learn = node('a', 'button home-action', '新手課程（第1–8課）'); learn.href = './learn.html'; learn.dataset.focus = 'home-learn';
  const middle = node('a', 'home-text-link', '中手課程（第9–18課）'); middle.href = './middle.html'; middle.dataset.focus = 'home-middle';
  const learnCard = card('home-card-learn', '壹', '還不會打', '從零學習', '認牌到打完一局，再學選牌、吃碰與攻守。', learn, middle);
  const trial = node('a', 'home-text-link', '決策題試讀'); trial.href = './training.html'; trial.dataset.focus = 'home-trial';
  const arrow = node('span', '', '↗'); arrow.setAttribute('aria-hidden', 'true'); trial.append(arrow);
  const practiceCard = card('home-card-practice', '貳', '想打得更好', '練習判斷', '比較進牌與捨牌，看懂每個取捨。', button('純練習模式', 'practice', () => send({ type: 'practice' }), 'button home-action'), trial);
  const playCard = card('home-card-play', '參', '直接來一局', '入座對戰', '一位真人，三位公平電腦。',
    button(model.hasSave ? '開始新的一將' : '開始一將', 'start', () => send({ type: 'start' }), `button home-action ${model.hasSave ? '' : 'home-action-primary'}`, model.busy),
    node('p', 'home-card-note', model.hasSave ? '將詢問是否取代上次牌局' : '不限時・隨時暫停'));
  // 借用續玩橫幅的版面，跨滿三張卡片下方。
  const strategyBand = node('section', 'home-resume home-strategy'); strategyBand.setAttribute('aria-label', '每手推敲'); strategyBand.style.gridColumn = '1 / -1';
  const strategyText = node('div'); strategyText.append(node('strong', '', '每一手都想清楚：該攻，還是該守？'), node('p', '', '完整牌局逐手練習，對照量化的攻守期望分；老手可直接看電腦互打的統計。'));
  const strategy = node('a', 'button home-action', '每手推敲'); strategy.href = './strategy.html'; strategy.dataset.focus = 'home-strategy';
  const expert = node('a', 'home-text-link', '老手數據'); expert.href = './expert.html'; expert.dataset.focus = 'home-expert';
  const analytics = node('a', 'home-text-link', '數據分析'); analytics.href = './analytics.html'; analytics.dataset.focus = 'home-analytics';
  const strategyLinks = node('div'); strategyLinks.append(strategy, expert, analytics); strategyBand.append(strategyText, strategyLinks);
  cards.append(learnCard, practiceCard, playCard, strategyBand); routes.append(cards);
  const note = node('div', 'home-assurances');
  note.append(node('p', '', '不需登入・純積分遊玩'), node('p', '', '電腦只看自己的牌與公開資訊'), node('p', '', '進度留在此瀏覽器，請留意保存提示'));
  main.append(routes, note); return main;
}

function publicPlayer(game: Game, seat: Seat): HTMLElement {
  const player = game.players[seat];
  const self = seat === game.seat;
  const position = ['south', 'east', 'north', 'west'][seat];
  const section = node('section', `player player-${position} ${game.turn === seat && !game.settlement ? 'is-turn' : ''}`);
  section.setAttribute('aria-label', `${names[seat]}，${wind(game, seat)}風`);
  const label = node('header', 'player-header');
  const avatar = node('span', 'wind-mark', wind(game, seat));
  const title = node('div', 'player-title'); title.append(node('h3', '', names[seat]), node('p', '', relations[seat]));
  const points = node('span', `player-score ${game.scores[seat] > 0 ? 'positive' : ''}`, signed(game.scores[seat])); points.setAttribute('aria-label', `積分 ${game.scores[seat]}`);
  label.append(avatar, title);
  if (!self) label.append(node('span', 'hand-count', `${player.concealedCount} 張`));
  if (tableDealer(game) === seat) label.append(pill(game.phase === 'matchResult' ? '末局莊' : game.streak ? `莊 連${game.streak}` : '莊', 'dealer-pill'));
  label.append(points); section.append(label);
  if (!self) {
    const hidden = node('div', 'opponent-hand'); hidden.setAttribute('aria-label', `${player.concealedCount} 張暗牌`);
    for (let i = 0; i < player.concealedCount; i++) { const back = tile(null, 'tile-hidden'); back.setAttribute('aria-hidden', 'true'); hidden.append(back); }
    section.append(hidden);
  }
  const exposed = node('div', 'exposed');
  for (const meld of player.melds) {
    const group = node('div', 'meld'); group.setAttribute('aria-label', meldNames[meld.kind]);
    const groupTiles = node('span', 'meld-tiles');
    if ('tiles' in meld) {
      const ids = meld.kind === 'chi' ? [...meld.tiles].sort((a, b) => Number(kindOf(a)[0]) - Number(kindOf(b)[0])) : meld.tiles;
      ids.forEach(id => groupTiles.append(tile(id, 'tile-small')));
    }
    else for (let i = 0; i < meld.count; i++) groupTiles.append(tile(null, 'tile-small'));
    group.append(node('span', 'meld-label', meldNames[meld.kind]), groupTiles); exposed.append(group);
  }
  const flowerGroup = node('div', 'flowers'); flowerGroup.setAttribute('aria-label', '花牌');
  flowerGroup.append(node('span', 'area-label', `花 ${player.flowers.length}`));
  player.flowers.forEach(id => flowerGroup.append(tile(id, 'tile-flower')));
  exposed.append(flowerGroup); section.append(exposed); return section;
}

function river(game: Game, seat: Seat): HTMLElement {
  const section = node('section', `river-area river-${['south', 'east', 'north', 'west'][seat]}${game.turn === seat && !game.settlement ? ' is-turn' : ''}`);
  section.setAttribute('aria-label', `${names[seat]}的海底`);
  section.append(node('span', 'river-label', `${names[seat]} · ${wind(game, seat)}`));
  const river = node('div', 'river');
  const player = game.players[seat];
  const liveDiscards = player.discardHistory.filter(discard => discard.claimedBy === null);
  if (!liveDiscards.length) river.append(node('span', 'river-empty', '還沒有人打牌'));
  for (const discard of liveDiscards) {
    const current = game.lastDiscard?.tileId === discard.tileId;
    const face = tile(discard.tileId, `tile-river ${current ? 'last-discard' : ''}`);
    if (current) face.setAttribute('aria-label', `${tileName(discard.tileId)}，剛打出的牌`);
    river.append(face);
  }
  section.append(river); return section;
}

function tableCenter(model: ViewModel): HTMLElement {
  const game = model.game!;
  const center = node('section', 'table-center'); center.setAttribute('aria-label', '牌局資訊');
  // 四邊風位朝向各自座位，輪到的那家點亮；座位名牌已有同樣資訊，這裡只是視覺指引。
  const compass = node('span', 'center-compass'); compass.setAttribute('aria-hidden', 'true');
  for (const seat of [2, 3, 1, 0] as Seat[]) compass.append(node('span', `compass-${['south', 'east', 'north', 'west'][seat]}${game.turn === seat && !game.settlement ? ' is-turn' : ''}`, wind(game, seat)));
  center.append(compass, node('p', 'center-round', `${tileName(game.roundWind)}圈 · 第 ${game.handId} 局`));
  const remaining = node('div', 'remaining'); remaining.append(node('strong', '', String(game.available)), node('span', '', '可用牌'));
  // 原本在牌桌上方的「莊家・連莊」標題併入桌心，和桌規同一行。
  const meta = node('p', 'center-meta');
  meta.append(node('span', 'center-dealer', game.phase === 'matchResult' ? `一將完成 · 最後莊家 ${names[tableDealer(game)]}` : `莊家 ${names[game.dealer]}${game.streak ? ` · 連 ${game.streak}` : ''}`), node('span', 'center-rule', '固定留 16 · 底 30 台 10'));
  center.append(remaining, meta);
  const offering = game.offeredKong ?? game.lastDiscard;
  if (offering) {
    const latest = node('div', 'latest-offer'); latest.append(node('span', '', `${names[offering.seat]}${game.offeredKong ? '加槓' : '打出'}`), tile(offering.tileId, 'tile-offer'));
    center.append(latest);
  } else center.append(node('p', 'center-turn', game.settlement ? '本局已結束' : model.paused ? '牌局已暫停' : `${names[game.turn]}行牌中`));
  return center;
}

function actionLabel(intent: Intent): string {
  switch (intent.type) {
    case 'WIN': return intent.source === 'selfDraw' ? '自摸' : intent.source === 'robKong' ? '搶槓胡' : '胡牌';
    case 'PASS': return '過';
    case 'CHI': return `吃 ${intent.ownTiles.map(tileName).join('・')}`;
    case 'PON': return `碰 ${tileName(intent.ownTiles[0])}`;
    case 'KAN_OPEN': return `明槓 ${tileName(intent.ownTiles[0])}`;
    case 'KAN_CLOSED': return `暗槓 ${tileName(intent.ownTiles[0])}`;
    case 'KAN_ADDED': return `加槓 ${tileName(intent.tileId)}`;
    default: return intent.type;
  }
}

type CoachReport = NonNullable<ReturnType<typeof coachAnalysis>>;
type CoachPick = { tiles: Set<string>; intent: Intent | null };
const byNumber = (a: string, b: string) => Number(kindOf(a)[0]) - Number(kindOf(b)[0]);
const claimEffects: Record<string, string> = { unavailable: '無合法打牌', closer: '更接近聽牌', worse: '牌效下降', moreOptions: '進牌變多', same: '牌效相同' };

/** 攻守立場的白話說法；只換措辭，判斷仍是模型的 stance。 */
const plainStance: Record<StrategyReport['stance'], string> = { attack: '這手適合拚胡', balance: '邊拚胡邊防守', defend: '這手先求不放槍', aligned: '好胡與安全不衝突' };
type Metric = [label: string, value: string, help: string];
/** 離聽牌只說「至少」：shanten 是最少還要進幾張有效牌，不是保證的回合數。 */
const distanceValue = (shanten: number) => shanten < 0 ? '已成胡型' : shanten === 0 ? '已聽牌' : `至少 ${shanten} 張`;
const distancePhrase = (shanten: number) => shanten > 0 ? `離聽牌${distanceValue(shanten)}` : distanceValue(shanten);
/** 建議卡直接列出的數據；全部取自既有模型輸出，不另算。 */
function optionMetrics(o: Option): Metric[] {
  return [
    ['離聽牌', distanceValue(o.shanten), '最少還要再進幾張有效牌才聽牌'],
    ['有效進牌', `${o.improving} 張`, '公開未知牌中，能讓牌型更接近胡牌的張數'],
    ['估放槍率', dealInText(o), o.kind ? '這一張被別家胡的機率（模型估計）' : '這一輪不用打牌'],
    ['估胡牌率', percent(o.winRate), '這手之後由你胡牌的機率（模型估計）'],
    ['胡了約拿', `${Math.round(o.winPoints)} 分`, '如果胡牌，平均約能拿到的分數'],
    ['淨期望分', strategyScore(o.net), '平均能贏回的分減去平均會賠出的分，越大越好'],
  ];
}
/** 打法名稱；多種吃法吃完打同一張時，寫出用哪兩張吃，避免「吃後打東比吃後打東多幾分」這種分不出來的說法。 */
function optionName(r: StrategyReport, o: Option): string {
  const name = strategyActionName(o);
  if (o.type !== 'CHI' || !('ownTiles' in o.intent) || !r.options.some(x => x.id !== o.id && strategyActionName(x) === name)) return name;
  return `用${o.intent.ownTiles.map(kindOf).sort().map(tileName).join('・')}吃、打${tileName(o.kind!)}`;
}
/** 白話理由，至多兩句：只陳述數字比得出來的事（胡牌率是否最高、放槍率是否最低、和次佳差幾分）。 */
function plainWhy(r: StrategyReport, b: Option): string {
  if (!r.attacker.winRate) return '這手估計已胡不了，這樣打之後賠得最少。';
  const parts: string[] = [], eps = 1e-9;
  const topWin = Math.max(...r.options.map(o => o.winRate));
  const minDeal = Math.min(...r.options.filter(o => o.kind).map(o => o.dealIn));
  const bestWin = b.winRate >= topWin - eps;
  if (bestWin) parts.push('最容易胡');
  else if (b.id !== r.defender.id && b.winRate > r.defender.winRate + eps) parts.push('比最安全的打法好胡');
  if (!b.kind) parts.push('這輪不打牌，不會放槍');
  else if (b.dealIn <= minDeal + eps) parts.push(bestWin ? '放槍風險也最低' : '放槍風險最低');
  else if (b.id !== r.attacker.id && b.dealIn < r.attacker.dealIn - eps) parts.push('比最拚的打法安全');
  if (!parts.length) parts.push('胡牌與放槍風險合計最划算');
  const runner = r.options.filter(o => o.id !== b.id).sort((x, y) => y.net - x.net)[0];
  let tail = '';
  if (runner && b.net >= runner.net) {
    const gap = b.net - runner.net, name = optionName(r, runner);
    // 次佳和建議名稱相同（例如兩種吃法都吃後打東）且分不出時，不重複命名。
    const label = name === optionName(r, b) ? '次佳打法' : name === '過' ? '選過' : name;
    tail = gap < SAME_SCORE ? `${label}只差不到 ${SAME_SCORE} 分。` : `比${label}多 ${gap.toFixed(1)} 分。`;
  }
  return `${parts.join('，')}。${tail}`;
}

/** 即時輔助的建議卡：只重用教練面板已算好的報告與合法動作，不另做判斷。數據直接可見，進階推算留在下方明細。 */
function coachHint(game: Game, report: CoachReport, strategy: StrategyReport | null) {
  const win = game.legalActions.find(a => a.type === 'WIN');
  const kan = game.legalActions.some(a => a.type.startsWith('KAN'));
  const pick: CoachPick = { tiles: new Set(), intent: null };
  const faces: string[] = [];
  let mark = '', title = '', reason = '', note = '', stance = '', metrics: Metric[] = [];
  if (win) {
    const label = actionLabel(win), offered = win.type === 'WIN' && win.source === 'selfDraw' ? null : (game.offeredKong ?? game.lastDiscard)?.tileId;
    pick.intent = win; if (offered) faces.push(offered); else mark = '胡';
    title = `建議${label}`; reason = '現在就能胡，胡牌優先；放棄這次胡牌會進入過水。';
  } else if (strategy) {
    const b = strategy.balanced;
    stance = plainStance[strategy.stance]; metrics = optionMetrics(b);
    const why = plainWhy(strategy, b);
    if (b.type === 'DISCARD' && b.intent.type === 'DISCARD' && b.kind) {
      pick.tiles.add(b.intent.tileId); faces.push(b.kind);
      title = `建議打${tileName(b.kind)}`; reason = why;
    } else if (b.type === 'PASS') {
      pick.intent = b.intent; mark = '過';
      title = '建議過'; reason = `${why}${b.closed ? '保住門清。' : ''}`;
    } else {
      pick.intent = b.intent;
      const own = 'ownTiles' in b.intent ? b.intent.ownTiles : [];
      faces.push(...(b.type === 'CHI' ? [...own, game.lastDiscard!.tileId].sort(byNumber) : [...own, game.lastDiscard!.tileId]));
      const losesClosed = strategy.options.some(o => o.type === 'PASS' && o.closed) && !b.closed;
      // 標題已寫出用哪兩張吃／碰，理由開頭只補「吃後打哪張」。
      title = `建議${actionLabel(b.intent)}`; reason = `${strategyActionName(b)}：${why}${losesClosed ? '會失去門清（台數已算入）。' : ''}`;
    }
    if (kan) note = '也能槓：槓未納入比較，由你判斷。';
  } else if (report.discards.length && report.best.length) {
    const a = report.best[0].analysis;
    for (const d of report.best) {
      const legal = game.legalActions.find(x => x.type === 'DISCARD' && kindOf(x.tileId) === d.kind);
      if (legal?.type === 'DISCARD') pick.tiles.add(legal.tileId);
    }
    faces.push(...report.best.slice(0, 3).map(d => d.kind));
    title = `牌效建議打${report.best.map(d => tileName(d.kind)).join('或')}`;
    reason = '攻守模型算不出這手，只比牌效，未估放槍與台數。';
    metrics = [['離聽牌', distanceValue(a.shanten), '最少還要再進幾張有效牌才聽牌'], ['有效進牌', `${a.improving} 張`, '公開未知牌中，能讓牌型更接近胡牌的張數'],
      ['估放槍率', '算不出', '這手沒有攻守模型'], ['估胡牌率', '算不出', '這手沒有攻守模型']];
    if (kan) note = '也能槓：槓未納入比較，由你判斷。';
  } else if (report.claims.length) {
    mark = '？'; title = '吃碰請自行判斷';
    reason = `攻守模型算不出這手${kan ? '，槓也未比較' : ''}；牌效比較在下方明細。`;
  } else if (kan) {
    mark = '槓'; title = '可以槓，由你判斷'; reason = '槓還沒有攻守模型，教練不比較槓與不槓。';
  } else return null;
  // 區塊以 aria-label 標示「即時輔助」，建議本身是最大的字；理由、立場、數據依序在下方。
  const element = node('section', 'coach-hint'); element.setAttribute('aria-label', '即時輔助');
  const visual = node('div', 'coach-hint-visual'); visual.setAttribute('aria-hidden', 'true');
  if (faces.length) faces.forEach(id => visual.append(tile(id, 'tile-hint'))); else visual.append(node('span', 'coach-hint-mark', mark));
  const text = node('div', 'coach-hint-text'), heading = node('p', 'coach-hint-title');
  heading.id = 'coach-hint-title'; heading.append(node('strong', '', title));
  if (stance) heading.append(node('span', 'coach-hint-stance', stance));
  text.append(heading, node('p', 'coach-hint-reason', reason));
  if (note) text.append(node('p', 'coach-hint-note', note));
  element.append(visual, text);
  // 數據欄：上排是「建議」的數字，下方比較列只講「你選的」那張；兩者分開標示，不混在同一格。
  const compare = !win && report.discards.length ? node('p', 'coach-hint-compare') : null;
  if (metrics.length || compare) {
    const data = node('div', 'coach-hint-data');
    if (metrics.length) {
      const list = node('dl', 'coach-metrics'); list.setAttribute('aria-label', `${title}的估計數據`);
      list.title = '數字來自本站電腦對打模型的估計，不保證這一局的結果';
      for (const [label, value, help] of metrics) {
        const item = node('div', 'coach-metric'), dd = node('dd'); item.title = help;
        // 「至少」縮成小字前綴，窄格也放得下，但保留在文字裡，不會讀成保證。
        const [, prefix, rest] = /^(至少) (.+)$/.exec(value) ?? [, '', value];
        if (prefix) dd.append(node('small', '', prefix), ` ${rest}`); else dd.textContent = value;
        item.append(node('dt', '', label), dd); list.append(item);
      }
      data.append(list);
    }
    // 比較列固定佔位，選牌時只換字，手牌與按鈕不會被推動。
    if (compare) { compare.setAttribute('aria-live', 'polite'); data.append(compare); }
    element.append(data);
  }
  return { element, pick, compare };
}

function coachPanel(model: ViewModel) {
  const report = model.coachEnabled === false || model.busy || model.paused ? null : coachAnalysis(model.game!);
  if (!report) return null;
  const game = model.game!;
  // 攻守比較算不出來時只顯示牌效，不能讓牌局畫面壞掉；能胡時先胡，不拿放棄胡牌的打法來比。
  let strategy: StrategyReport | null = null, comparison: HTMLElement | null = null;
  try { strategy = report.canWin ? null : evaluateStrategy(game); comparison = strategy && strategySection(strategy, game.seat); }
  catch { strategy = null; comparison = null; }
  const hint = coachHint(game, report, strategy);
  const detail = node('details', 'coach-panel'); detail.dataset.persist = 'coach';
  const summary = node('summary'); summary.dataset.focus = 'coach';
  const shape = (a: Analysis) => listeningDistance(a.shanten);
  const distance = shape;
  detail.append(summary);
  const body = node('div', `coach-body${comparison ? ' strategy-host' : ''}`), preview = node('div', 'coach-preview');
  const choiceBox = node('div', 'strategy-choice'), choiceGap = node('p'), choiceReasons = node('ul');
  (comparison ? choiceGap : preview).setAttribute('aria-live', 'polite'); choiceBox.append(choiceGap, choiceReasons);
  const describe = (a: Analysis, label: string) => {
    const box = node('div'); box.append(node('strong', '', `${label}：${distance(a)}`));
    if (a.shanten >= 0) box.append(node('p', '', `成胡還需至少 ${a.shanten + 1} 次有效進牌（每次都使牌型更接近胡牌）；不代表實際回合數。`));
    box.append(node('p', '', `公開未知牌中，有效牌 ${a.improving}／${a.total} 張${a.probability === null ? '（無可估計牌）' : `（${(a.probability * 100).toFixed(1)}%）`}。`));
    if (a.shanten >= 0 && a.effectiveTiles.length && a.improving === 0) box.append(node('p', 'action-note', '這份後續進牌估計已沒有剩餘有效牌，需考慮換一組等待；若當下已有合法胡牌按鈕，仍可胡。'));
    const list = node('div', 'coach-tiles'); list.tabIndex = 0; list.setAttribute('aria-label', '有效進牌與剩餘張數，可左右捲動');
    a.effectiveTiles.forEach(t => { const item = node('span', t.count ? '' : 'exhausted'); item.append(tile(t.kind, 'tile-small'), node('span', '', `${t.count}張`)); list.append(item); });
    if (a.effectiveTiles.length) box.append(list);
    const e = a.example;
    if (e) {
      box.append(node('p', '', `拆法示例：${e.completed.length} 組完整牌組、${e.partials.length} 搭、${e.pair.length ? '1 對眼睛' : '尚無眼睛'}、${e.singles.length} 張孤張。`));
      const groups = node('div', 'coach-tiles');
      [...e.completed, ...e.partials, ...(e.pair.length ? [e.pair] : []), ...e.singles.map(k => [k])].forEach(g => { const row = node('span', 'coach-group'); g.forEach(k => row.append(tile(k, 'tile-small'))); groups.append(row); }); box.append(groups);
    }
    return box;
  };
  function select(id: string | null) {
    const choice = report!.discards.find(d => d.kind === (id ? kindOf(id) : ''));
    const option = strategy?.options.find(o => o.type === 'DISCARD' && o.kind === choice?.kind);
    if (strategy) {
      choiceGap.textContent = option ? `你選的${strategyGap(strategy, option.id)}` : '點選手牌，可看那張和均衡建議差幾分。';
      choiceReasons.replaceChildren(...(option && option.id !== strategy.balanced.id ? strategyReason(strategy, option, game.seat).map(text => node('li', '', text)) : []));
    }
    if (hint?.compare) {
      const best = report!.best[0]?.analysis;
      const gap = strategy && option && option.id !== strategy.balanced.id ? strategyGapShort(strategy, option.id) : '';
      hint.compare.classList.toggle('is-choice', !!choice);
      // 你選的數字放在比較句裡、以「你選」開頭，和上排建議的數字分開。
      // 濃縮成一行：差幾分＋你選那張的數字；離聽牌只在和建議不同時才列。
      const b = strategy?.balanced;
      hint.compare.textContent = !choice ? '點選其他牌可比較'
        : strategy && option && b ? option.id === b.id ? `你選${strategyActionName(option)}：就是建議。`
          : `你選${strategyActionName(option)}：${gap === '同樣好' ? '和建議差不多（誤差內）' : `比建議${gap}`}・胡牌率 ${percent(option.winRate)}・放槍率 ${dealInText(option)}・進牌 ${option.improving} 張${option.shanten !== b.shanten ? `・${distancePhrase(option.shanten)}` : ''}`
        : !best || report!.best.some(d => d.kind === choice.kind) ? `你選打${tileName(choice.kind)}：同為牌效最佳。`
        : `你選打${tileName(choice.kind)}：${choice.analysis.shanten > best.shanten ? `離聽牌更遠（${distanceValue(choice.analysis.shanten)}）` : `進牌少 ${best.improving - choice.analysis.improving} 張`}`;
    }
    preview.replaceChildren(choice ? describe(choice.analysis, `打出${tileName(choice.kind)}後`) : report!.discards.length ? node('p', '', '點選手牌，可預覽打出後的牌型。') : describe(report!.current, '目前牌型'));
  }
  // 建議與重點數據已在上方建議卡；這裡只放完整候選表與推算過程。摘要固定一行，選牌不改摘要，手牌不移位。
  summary.textContent = '進階明細：完整候選表與推算';
  select(model.selectedTile);
  if (report.canWin) body.append(node('p', 'coach-claim', '此刻有合法胡牌，先考慮胡牌；放棄會過水。以下吃碰比較是假設你放棄本次胡牌。'));
  else if (report.current.shanten < 0) body.append(node('p', '', '牌型已完成，但此刻沒有合法胡牌。吃碰後與明槓補牌不可自摸，過水亦會限制胡牌；請以合法胡牌按鈕為準。'));
  // 有攻守比較時牌效收進下方；沒有時照舊直接攤開。
  const efficiency = comparison ? node('details', 'strategy-efficiency') : body;
  if (comparison) {
    if (game.legalActions.some(a => a.type.startsWith('KAN'))) body.append(node('p', 'coach-claim', '此刻也可以槓；槓還沒有攻守模型，下面的比較不包含槓。'));
    if (report.discards.length) body.append(choiceBox);
    efficiency.dataset.persist = 'coach-efficiency';
    const title = node('summary', '', '牌效細節：離聽牌多遠、有效進牌'); title.dataset.focus = 'coach-efficiency';
    efficiency.append(title); body.append(comparison, efficiency);
  }
  if (report.best.length) efficiency.append(node('p', 'coach-candidates', `牌效較佳候選：${report.best.map(d => tileName(d.kind)).join('、')}。先看離聽牌多遠，再比較有效進牌張數；同分都保留。`));
  const effects: Record<string, string> = { unavailable: '無合法打牌', closer: '更接近聽牌：有效進牌', worse: '牌效下降', moreOptions: '離聽牌一樣遠，有效進牌增加', same: '牌效相同' };
  for (const claim of report.claims) {
    const after = claim.best[0]?.analysis;
    efficiency.append(node('p', 'coach-claim', `${actionLabel(claim.intent)} → ${effects[claim.effect]}${after ? `；打 ${claim.best.map(d => tileName(d.kind)).join('／')} 後 ${distance(after)}，有效 ${after.improving} 張` : ''}${claim.losesClosed ? '；會失去門清' : ''}。`));
  }
  efficiency.append(preview);
  if (game.self.restrictions.passedWin) body.append(node('p', '', '目前過水：牌型聽牌不代表此刻可胡，請以合法胡牌按鈕為準。'));
  efficiency.append(node('p', 'coach-footnote', `未知牌包含他家暗牌與牌尾，有效牌比例不是實際摸牌機率。拆法只是一種最近目標分配；${comparison ? '這一區只看牌效，台數與防守已算在上方的攻守比較，槓後補牌風險仍未納入。' : '這裡只看牌效，不評估台數、防守或槓後補牌風險。'}`));
  detail.append(body); return { element: detail, select, hint };
}

function handAndActions(model: ViewModel, send: Send): HTMLElement {
  const game = model.game!;
  const section = node('section', 'hand-panel'); section.setAttribute('aria-label', '你的手牌與操作');
  const head = node('div', 'hand-heading');
  const handTitle = node('h2', '', '你的手牌'); handTitle.tabIndex = -1; handTitle.dataset.focus = 'hand-heading';
  // 操作說明只在這裡出現一次；鍵盤用法隨手牌標題朗讀，完整說明仍在「如何操作」。
  const handTip = node('span', 'hand-tip', '點選／Tab 預覽 · 雙擊或 Enter 打出'); handTip.id = 'hand-tip';
  handTitle.setAttribute('aria-describedby', 'operation-status hand-tip');
  head.append(handTitle, handTip);
  if (game.self.restrictions.passedWin) head.append(pill('過水中', 'restriction-pill'));
  section.append(head);
  const hand = node('div', 'hand'); hand.setAttribute('role', 'group'); hand.setAttribute('aria-label', '選擇要打出的手牌');
  const discards = game.legalActions.filter((action): action is Extract<Intent, { type: 'DISCARD' }> => action.type === 'DISCARD');
  const legalIds = new Set(discards.map(action => action.tileId));
  const coach = coachPanel(model), pick = coach?.hint?.pick;
  let lastTap: { id: string; time: number } | null = null;
  const sorted = [...game.self.concealed].sort((a, b) => {
    const ka = kindOf(a), kb = kindOf(b); return 'mpsz'.indexOf(ka[1]) - 'mpsz'.indexOf(kb[1]) || Number(ka[0]) - Number(kb[0]) || a.localeCompare(b);
  });
  if (model.drawnTile && sorted.includes(model.drawnTile)) { sorted.splice(sorted.indexOf(model.drawnTile), 1); sorted.push(model.drawnTile); }
  for (const id of sorted) {
    const isSelected = id === model.selectedTile, isDrawn = id === model.drawnTile;
    const play = () => send({ type: 'intent', intent: { type: 'DISCARD', tileId: id }, version: game.version });
    const control = button('', `tile-${id}`, event => {
      if (event.detail === 0) { play(); return; } // Assistive activation without pointer taps.
      const now = performance.now();
      // ponytail: 450ms double-tap window; add a user preference only if accessibility feedback requires it.
      if (lastTap?.id === id && now - lastTap.time <= 450) { lastTap = null; play(); return; }
      lastTap = { id, time: now };
      select();
    }, `hand-tile ${isSelected ? 'selected' : ''} ${isDrawn ? 'drawn' : ''} ${discards.length && !legalIds.has(id) ? 'unavailable' : ''}`, model.busy || model.paused || !legalIds.has(id));
    const select = () => {
      for (const other of Array.from(hand.querySelectorAll<HTMLButtonElement>('button'))) {
        other.classList.toggle('selected', other === control); other.setAttribute('aria-pressed', String(other === control));
      }
      coach?.select(id);
      send({ type: 'select', tileId: id });
    };
    // 鍵盤焦點時比較列若落在視窗下方，且焦點牌（含外框）與比較列放得下，才捲最少距離；放不下時焦點優先不捲。
    const revealCompare = () => {
      const focused = control.isConnected ? control : document.querySelector<HTMLElement>(`.hand [data-focus="tile-${id}"]`);
      const compare = coach?.hint?.compare?.isConnected ? coach.hint.compare : document.querySelector<HTMLElement>('.hand-panel > .coach-hint .coach-hint-compare');
      if (!focused || !compare || !focused.matches(':focus-visible')) return;
      const c = compare.getBoundingClientRect();
      if (c.height === 0 || c.bottom <= innerHeight) return;
      const style = getComputedStyle(focused), t = focused.getBoundingClientRect();
      const ring = (style.outlineStyle === 'none' ? 0 : parseFloat(style.outlineWidth) || 0) + Math.max(0, parseFloat(style.outlineOffset) || 0);
      const top = Math.min(t.top - ring, c.top), bottom = Math.max(t.bottom + ring, c.bottom);
      if (bottom - top <= innerHeight) scrollBy({ top: bottom - innerHeight, behavior: 'auto' });
    };
    control.addEventListener('focus', () => { if (!control.disabled) { lastTap = null; select(); revealCompare(); } });
    control.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (!event.repeat && !control.disabled) play();
    });
    control.setAttribute('aria-label', `${tileName(id)}${isDrawn ? '，剛摸入' : ''}${discards.length && !legalIds.has(id) ? '，目前不可打出' : ''}`);
    control.setAttribute('aria-pressed', String(isSelected));
    // 建議標記每次重繪才決定，選牌只切換 selected，標記與命中範圍不動。
    if (pick?.tiles.has(id) && legalIds.has(id)) {
      control.classList.add('coach-pick'); control.setAttribute('aria-describedby', 'coach-hint-title');
      const arrow = node('span', 'coach-pick-arrow', '▼'); arrow.setAttribute('aria-hidden', 'true'); control.append(arrow);
    }
    control.append(tile(id)); hand.append(control);
  }
  section.append(hand);
  if (coach?.hint) section.append(coach.hint.element);
  else if (model.coachEnabled !== false && !game.settlement) {
    // 只保留位置、不含任何建議：電腦行牌、暫停或沒有可比較的選擇時，手牌區高度不跳動。
    const idle = node('section', 'coach-hint is-idle'); idle.setAttribute('aria-label', '即時輔助');
    const mark = node('span', 'coach-hint-mark', '…'), text = node('div', 'coach-hint-text'), title = node('p', 'coach-hint-title');
    mark.setAttribute('aria-hidden', 'true');
    title.append(node('strong', '', model.paused ? '牌局暫停中，繼續後再給建議' : '輪到你時，建議會出現在這裡'));
    text.append(title); idle.append(mark, text); section.append(idle);
  }
  // 輪到你（有合法動作且未暫停）時，狀態列改用醒目樣式。
  const operation = node('div', `operation${game.legalActions.length && !model.busy && !model.paused ? ' is-your-turn' : ''}`);
  const hint = node('div', 'operation-hint'); hint.setAttribute('role', 'status'); hint.setAttribute('aria-live', 'polite'); hint.append(node('span', 'turn-indicator'), node('p', '', model.status || (game.settlement ? '請查看本局結算' : '等待行牌')));
  const actions = node('div', 'action-buttons');
  const disabled = model.busy || model.paused;
  const choices = game.legalActions.filter(action => ['WIN', 'PASS', 'CHI', 'PON', 'KAN_OPEN', 'KAN_CLOSED', 'KAN_ADDED'].includes(action.type));
  choices.sort((a, b) => Number(a.type === 'PASS') - Number(b.type === 'PASS') || Number(b.type === 'WIN') - Number(a.type === 'WIN'));
  choices.forEach((intent, index) => {
    const control = button(actionLabel(intent), `action-${intent.type}-${index}`, () => send({ type: 'intent', intent, version: game.version }), `button ${intent.type === 'WIN' ? 'button-win' : intent.type === 'PASS' ? 'button-quiet' : 'button-secondary'}`, disabled);
    if (intent.type === 'CHI') {
      control.setAttribute('aria-label', actionLabel(intent));
      control.classList.add('chi-choice'); control.replaceChildren(node('span', '', '吃'));
      const group = node('span', 'chi-tiles');
      [...intent.ownTiles, game.lastDiscard!.tileId].sort((a, b) => Number(kindOf(a)[0]) - Number(kindOf(b)[0])).forEach(id => {
        const face = tile(id, 'tile-small');
        if (id === game.lastDiscard!.tileId) face.classList.add('claimed-tile');
        group.append(face);
      });
      control.append(group);
    }
    if (pick?.intent === intent) {
      control.classList.add('coach-pick'); control.setAttribute('aria-describedby', 'coach-hint-title');
      const tag = node('span', 'coach-pick-tag', '▼建議'); tag.setAttribute('aria-hidden', 'true'); control.append(tag);
    }
    if (intent.type === 'PASS') control.title = choices.some(action => action.type === 'WIN') ? '放棄這次胡牌會進入過水' : choices.some(action => action.type === 'PON') ? '放棄這次碰牌會記錄過碰' : '放棄這次回應';
    actions.append(control);
  });
  if (model.paused) actions.append(button('繼續牌局', 'continue', () => send({ type: 'pause' }), 'button button-primary'));
  hint.querySelector('p')!.id = 'operation-status';
  operation.append(hint, actions); section.append(operation);
  if (model.coachNotice) section.append(node('p', 'action-note', model.coachNotice));
  if (discards.length && game.self.restrictions.forbiddenDiscards.length) section.append(node('p', 'action-note', `吃碰後本次不可打出：${game.self.restrictions.forbiddenDiscards.map(tileName).join('、')}。`));
  if (choices.some(action => action.type === 'WIN') && !coach?.hint) section.append(node('p', 'action-note', '此刻可以胡牌；放棄合法胡牌會進入過水。'));
  if (coach) section.append(coach.element);
  return section;
}

/** Display the settled awards; splitting dragons never adds or re-evaluates tai. */
export function scoreLines(score: ScoreResult): { reason: string; tai: number }[] {
  return [...score.items].sort((a, b) => b.tai - a.tai).flatMap(item => {
    if (item.id === 'S03') {
      const dragons = score.decomposition?.groups.filter(g => g.kind === 'triplet' && /^[5-7]z$/.test(g.tiles[0])) ?? [];
      if (dragons.length === item.tai) return dragons.map(g => ({ reason: ({ '5z': '紅中', '6z': '發財', '7z': '白板' } as Record<string, string>)[g.tiles[0]], tai: 1 }));
    }
    return [{ reason: item.id === 'S06' ? `${item.tai} 花（正花）` : item.reason, tai: item.tai }];
  });
}

function result(model: ViewModel, send: Send): HTMLDialogElement {
  const game = model.game!, settlement = game.settlement!;
  const section = node('dialog', 'result-panel'); section.dataset.result = settlement.id; section.setAttribute('aria-labelledby', 'result-title');
  const title = node('div', 'result-title');
  const source = { draw: '流局', selfDraw: '自摸', ron: '胡牌', robKong: '搶槓胡', sevenFlowers: '七搶一', eightFlowers: '八仙過海' }[settlement.source];
  title.append(node('p', 'eyebrow', game.phase === 'matchResult' ? '一將完成' : '本局結算'), node('h2', '', settlement.winner === null ? '流局，好牌留待下一局。' : `${names[settlement.winner]}${source}`));
  if (settlement.score) title.append(node('span', 'result-tai', `${settlement.score.tai} 台`));
  const heading = title.querySelector('h2')!; heading.id = 'result-title'; heading.tabIndex = -1;
  title.append(button('返回牌桌', 'close-result', () => section.close(), 'button button-quiet'));
  section.append(title);
  const won = settlement.winner === game.seat;
  const awarded = settlement.score ? scoreLines(settlement.score) : [];
  const reward = node('section', `result-reward ${won ? 'is-win' : ''}`);
  reward.setAttribute('aria-label', won ? '你的胡牌得分' : '你的本局結果');
  reward.append(node('span', 'reward-symbol', won ? '胡' : settlement.winner === null ? '和' : '局'), node('p', 'reward-title', won ? `${source}！這局由你拿下` : settlement.winner === null ? '收好這手經驗，下一局再來' : settlement.delta[game.seat] === 0 ? '本局沒有扣分' : '這局告一段落，下一局重新出發'));
  if (settlement.score) reward.append(node('p', 'reward-patterns', awarded.length ? awarded.map(i => i.reason).join(' ＋ ') : '零台胡牌'));
  reward.append(node('strong', 'reward-points', `${signed(settlement.delta[game.seat])} 分`), node('span', 'reward-caption', '本局實際積分變動'));
  if (game.phase === 'matchResult') {
    const rank = 1 + game.scores.filter(s => s > game.scores[game.seat]).length;
    const tied = game.scores.filter(s => s === game.scores[game.seat]).length > 1;
    reward.append(node('p', 'reward-finish', `一將完成 · ${tied ? '並列' : ''}第 ${rank} 名 · 總分 ${signed(game.scores[game.seat])}`));
  }
  section.append(reward);
  if (model.notice) {
    const notice = node('p', 'notice', model.notice); notice.setAttribute('role', 'alert');
    if (model.canRetrySave) notice.append(button('重試儲存', 'retry-save', () => send({ type: 'retry-save' }), 'button button-secondary'));
    section.append(notice);
  }
  const breakdown = node('details', 'result-breakdown'); breakdown.dataset.persist = `result-${settlement.id}`;
  breakdown.append(node('summary', '', '查看胡牌拆法與胡入牌'));
  const decomposition = settlement.score?.decomposition;
  if (decomposition) {
    const shape = node('section', 'winning-shape'); shape.setAttribute('aria-label', '胡牌拆法，五組牌加一對眼睛');
    shape.append(node('h3', '', '胡牌拆法 · 五組牌加一對眼睛'));
    const groups = node('div', 'winning-groups');
    decomposition.groups.forEach((group, index) => {
      const meld = settlement.winner === null ? undefined : game.players[settlement.winner].melds[index];
      const label = meld ? meldNames[meld.kind] : group.kind === 'sequence' ? '連號三張' : '三張同牌';
      const cards = meld && !['chi', 'pon'].includes(meld.kind) ? [...group.tiles, group.tiles[0]] : group.tiles;
      const block = node('div', 'winning-group'); block.setAttribute('aria-label', label);
      const faces = node('div', 'meld-tiles'); cards.forEach(id => faces.append(tile(id, 'tile-small')));
      block.append(faces, node('span', '', label)); groups.append(block);
    });
    const pair = node('div', 'winning-group'); pair.setAttribute('aria-label', '一對眼睛');
    const faces = node('div', 'meld-tiles'); faces.append(tile(decomposition.pair, 'tile-small'), tile(decomposition.pair, 'tile-small'));
    pair.append(faces, node('span', '', '一對眼睛')); groups.append(pair);
    shape.append(groups); breakdown.append(shape);
  }
  const details = node('div', 'result-body');
  const items = node('div', 'score-items');
  if (settlement.score) {
    const awards = node('section', 'result-awards'); awards.setAttribute('aria-label', '胡牌牌型與台數');
    awards.append(node('h3', '', '胡牌牌型與台數'));
    const flowerCount = settlement.winner === null ? 0 : game.players[settlement.winner].flowers.length;
    if (flowerCount) awards.append(node('p', 'muted', `花牌共 ${flowerCount} 張；依桌規計正花、花槓或特殊花胡，不是每張花都加台。`));
    for (const item of awarded) { const line = node('div', 'score-item'); line.append(node('span', '', item.reason), node('strong', '', `${item.tai} 台`)); items.append(line); }
    if (!settlement.score.items.length) items.append(node('p', '', '零台胡牌'));
    const total = node('div', 'score-item score-total'); total.append(node('span', '', '牌型合計'), node('strong', '', `${settlement.score.tai} 台`)); items.append(total);
    awards.append(items, node('p', 'muted', '以上不含莊連台。涉及莊家的付款另加莊家 1 台、連莊 2N 台；實際積分見下表。')); section.append(awards);
  }
  if (settlement.externalTile) { const winning = node('div', 'winning-tile'); winning.append(node('span', '', '胡入牌'), tile(settlement.externalTile, 'tile-small')); details.append(winning); }
  const scores = node('table', 'result-scores');
  const caption = node('caption', 'sr-only', '本局積分變動與總分'); scores.append(caption);
  const thead = node('thead'), headerRow = node('tr'); ['座位', '本局', '總分'].forEach(text => { const th = node('th', '', text); th.scope = 'col'; headerRow.append(th); }); thead.append(headerRow); scores.append(thead);
  const tbody = node('tbody');
  game.scores.forEach((score, seat) => { const row = node('tr', seat === settlement.winner ? 'winner-row' : ''); row.append(node('th', '', `${names[seat]} · ${wind(game, seat)}`), node('td', settlement.delta[seat] > 0 ? 'positive' : '', signed(settlement.delta[seat])), node('td', '', signed(score))); tbody.append(row); });
  scores.append(tbody); breakdown.append(details); section.append(scores); if (settlement.score) section.append(breakdown);
  const footer = node('div', 'result-footer'); footer.append(node('p', 'muted', game.phase === 'matchResult' ? '東南西北四圈結束。謝謝入座。' : '本局已結算，準備好再開始下一局。'), button(game.phase === 'matchResult' ? '再打一將' : '下一局', game.phase === 'matchResult' ? 'new-result' : 'next', () => send({ type: game.phase === 'matchResult' ? 'new' : 'next' }), 'button button-primary', model.busy || model.paused));
  section.append(button('本局決策檢討', 'review-open', () => send({ type: 'review-open' }), 'button button-secondary'), footer); return section;
}

// ponytail: layout memory lasts for this page session; persist UI preferences only if requested.
const detailStates = new WeakMap<HTMLElement, Map<string, boolean>>();
const feedbackRegions = new WeakMap<HTMLElement, { live: HTMLElement; key: string }>();
export function clearFeedback(root: HTMLElement): void {
  const region = feedbackRegions.get(root);
  if (region) { region.live.textContent = ''; region.key = ''; }
}
/** Update only the review status: async saves must not replace a tile between two clicks. */
export function updateReviewStatus(root: HTMLElement, state: ReviewStatus, send: Send): void {
  const area = root.querySelector<HTMLElement>('[data-review-status]'); if (!area) return;
  const detail = area.closest('details')!;
  detail.querySelector('summary')!.textContent = state.failed ? '決策記錄與保存 · 需要處理' : state.notice ? '決策記錄與保存 · 提示' : '決策記錄與保存';
  if (state.failed || state.notice) detail.open = true;
  const text = area.querySelector<HTMLElement>('[role="status"]')!;
  const message = state.notice || `已保留最近 ${state.count} 筆決策${state.pending ? `，${state.pending} 筆待存` : ''}。僅存在此瀏覽器，最多20筆。`;
  if (text.textContent !== message) text.textContent = message;
  let retry = area.querySelector<HTMLButtonElement>('[data-focus="review-retry"]');
  if (!retry) { retry = button('重試檢討保存', 'review-retry', () => send({ type: 'review-retry' }), 'button button-secondary'); area.append(retry); }
  retry.hidden = !state.pending && !state.failed; retry.disabled = state.busy;
  let clear = area.querySelector<HTMLButtonElement>('[data-focus="review-clear"]');
  if (!clear) { clear = button('清除檢討記錄', 'review-clear', () => send({ type: 'review-clear' }), 'button button-quiet'); area.append(clear); }
  clear.disabled = state.busy || !state.count && !state.pending && !state.failed;
}

export function confirmReviewClear(root: HTMLElement, confirm: () => void): void {
  const dialog = node('dialog', 'tutorial-panel'); dialog.setAttribute('aria-labelledby', 'review-clear-title');
  const title = node('h2', '', '清除所有檢討記錄？'); title.id = 'review-clear-title';
  const cancel = button('保留記錄', 'review-clear-cancel', () => dialog.close(), 'button button-secondary');
  dialog.append(title, node('p', '', '已保存及此頁待存的檢討將被清除，無法復原。對戰與練習進度不變。'), cancel,
    button('確認清除檢討', 'review-clear-confirm', () => { dialog.close(); confirm(); }, 'button button-primary'));
  dialog.addEventListener('close', () => { dialog.remove(); root.querySelector<HTMLElement>('[data-focus="review-clear"]')?.focus({ preventScroll: true }); }, { once: true });
  document.body.append(dialog); dialog.showModal(); cancel.focus();
}
export function preserveDetails(root: HTMLElement): () => void {
  const details = detailStates.get(root) ?? new Map<string, boolean>();
  detailStates.set(root, details);
  for (const detail of Array.from(root.querySelectorAll<HTMLDetailsElement>('details[data-persist]'))) details.set(detail.dataset.persist!, detail.open);
  return () => {
    for (const detail of Array.from(root.querySelectorAll<HTMLDetailsElement>('details[data-persist]'))) {
      detail.open = details.get(detail.dataset.persist!) ?? false;
      detail.addEventListener('toggle', () => { if (root.contains(detail)) details.set(detail.dataset.persist!, detail.open); });
    }
  };
}

/** Render only the player's masked observation; hidden game state never enters this module. */
export function render(root: HTMLElement, model: ViewModel, send: Send): void {
  let region = feedbackRegions.get(root);
  if (!region) {
    const live = node('p', 'sr-only'); live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
    root.insertAdjacentElement('afterend', live);
    region = { live, key: '' }; feedbackRegions.set(root, region);
  }
  const feedback = model.game && !model.game.settlement ? model.feedback : null;
  const isNewFeedback = Boolean(feedback && region.key !== feedback.key);
  if (isNewFeedback) { region.live.textContent = `${feedback!.title}。${feedback!.detail}`; region.key = feedback!.key; }
  else if (!feedback) { region.live.textContent = ''; region.key = ''; }
  const previousResult = root.querySelector<HTMLDialogElement>('dialog[data-result]');
  const tableScroll = root.querySelector('.table-grid')?.scrollTop ?? 0;
  const showResult = !previousResult || previousResult.dataset.result !== model.game?.settlement?.id || previousResult.open;
  let resultDialog: HTMLDialogElement | undefined;
  const focus = root.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.focus : undefined;
  const restoreDetails = preserveDetails(root);
  const shell = node('div', `app-shell ${model.game ? 'in-game' : 'home-shell'}`); shell.append(header(model, send));
  if (model.notice) {
    const notice = node('p', 'notice', model.notice); notice.setAttribute('role', 'alert');
    if (model.canRetrySave) notice.append(button('重試儲存', 'retry-save', () => send({ type: 'retry-save' }), 'button button-secondary'));
    shell.append(notice);
  }
  if (!model.game) shell.append(home(model, send));
  else {
    const main = node('main', 'game-main');
    if (feedback) {
      const card = node('div', `play-feedback feedback-${feedback.kind} ${isNewFeedback ? 'is-new' : ''}`);
      const mark = node('span', 'feedback-mark', feedback.kind === 'ready' ? '聽' : feedback.kind === 'action' ? '成' : '進'); mark.setAttribute('aria-hidden', 'true');
      const text = node('div'); text.append(node('strong', '', feedback.title), node('p', '', feedback.detail)); card.append(mark, text); main.append(card);
    }
    // 圈風、局數與莊家都在桌心顯示，牌桌上方不再另佔一行標題；牌桌本身仍有名稱供輔助科技辨識。
    const table = node('div', 'table-grid'); table.setAttribute('role', 'region'); table.setAttribute('aria-label', '你的私人牌桌');
    for (const seat of [2, 3, 1, 0] as Seat[]) table.append(publicPlayer(model.game, seat));
    const sea = node('div', 'discard-table'); sea.setAttribute('aria-label', '中央海底');
    for (const seat of [2, 3, 1, 0] as Seat[]) sea.append(river(model.game, seat));
    sea.append(tableCenter(model)); table.append(sea); main.append(table, handAndActions(model, send));
    if (model.game.settlement) {
      resultDialog = result(model, send);
      const dialog = resultDialog;
      const reopen = button('查看本局結算', 'show-result', () => { dialog.showModal(); dialog.querySelector<HTMLElement>('h2')?.focus(); }, 'button button-primary result-reopen');
      dialog.addEventListener('close', () => reopen.focus({ preventScroll: true }));
      main.append(reopen, dialog);
    }
    shell.append(main);
  }
  if (model.review) {
    const detail = node('details', 'rules'); detail.dataset.persist = 'review-storage';
    detail.append(node('summary', '', '決策記錄與保存'));
    const area = node('div', 'rules-body'); area.dataset.reviewStatus = '';
    const text = node('p'); text.setAttribute('role', 'status'); area.append(text); detail.append(area); shell.append(detail);
  }
  shell.append(rules());
  const footer = node('footer', 'site-footer'); footer.append(node('span', '', '台灣十六張'), node('span', '', '本地運行 · 純積分 · TW16-CLASSIC-v1')); shell.append(footer);
  // ponytail: replace a small local table and restore focused controls; use keyed patching only if measured rendering cost warrants it.
  root.replaceChildren(shell);
  const table = root.querySelector('.table-grid'); if (table) table.scrollTop = tableScroll;
  restoreDetails();
  if (model.review) updateReviewStatus(root, model.review, send);
  if (focus) {
    const target = Array.from(root.querySelectorAll<HTMLElement>('[data-focus]')).find(element => element.dataset.focus === focus);
    if (target && !target.matches(':disabled')) target.focus({ preventScroll: true });
    else if (['game', 'resume', 'start', 'next', 'retry-save'].includes(focus) || focus.startsWith('tile-') || focus.startsWith('action-')) root.querySelector<HTMLElement>(model.game ? '[data-focus="hand-heading"]' : '[data-focus="home-entry"]')?.focus({ preventScroll: true });
  }
  if (resultDialog && showResult) { resultDialog.showModal(); resultDialog.querySelector<HTMLElement>('h2')?.focus(); }
}
