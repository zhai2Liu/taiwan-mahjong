import { node, button, tileName } from './view.js';
import { renderSections, tileCard, tileRow, tilesOf } from './lesson-sections.js';
import type { Section } from './lesson-sections.js';
import { tileFace } from './tile-face.js';
import type { LessonProgress } from './learning-progress.js';

export const SEATS = ['下家', '對家', '上家', '你'] as const;
/**
 * 引導課的一步，新手與中手共用。沒有題目、沒有答錯：該點的東西會發亮，點完才往下走。
 * 每步最多一種互動（tap／flip／order／count／peek）；都沒有就是單純往下。
 */
export type Beat = {
  say: string[];
  /** 旁邊擺著看的牌。 */
  show?: [label: string, tiles: string][];
  /** 誰剛丟出哪張牌。 */
  from?: [who: string, tile: string];
  hand?: string;
  /** 依序發亮的牌組；點其中一張就整組收走。`into` 是收走後的名稱，少於組數時沿用最後一個。 */
  tap?: string[]; into?: string[];
  /** 蓋著的牌，點了翻開。 */
  flip?: string;
  /** 依序點亮；內容剛好是四家時畫成牌桌，`drops` 是各家丟出的牌。 */
  order?: readonly string[]; drops?: string;
  /** 點一項加一筆分數。 */
  count?: { base: number; items: [label: string, points: number][] };
  /** 幾張卡全部點開來看，各有各的說明；不用選，也沒有哪張是錯的。 */
  peek?: [label: string, text: string, tiles?: string][];
  /** 大字，每點一下換下一個；長度是點擊數加一。 */
  meter?: string[];
  /** 做完這一步的反應。 */
  cheer?: string;
  next?: string;
};
export type StoryLesson = { title: string; hook: string; beats: Beat[]; learned: string[]; teaser: string; reward: string };
export type Course = {
  /** 第一課的課次。 */
  first: number;
  lessons: readonly StoryLesson[]; sections: readonly (readonly Section[])[];
  /** 全部上完集滿的那副牌。 */
  prize: { name: string; hand: string };
  store: {
    key: string; empty(): LessonProgress[]; decode(raw: string | null): LessonProgress[]; encode(lessons: LessonProgress[]): string;
    /** 只在原文沒被別頁改過時寫入，回傳寫入的內容。 */
    save(expected: string | null, lessons: LessonProgress[]): Promise<string>;
    legacy?: { read(): string | null; import(old: string): Promise<string> };
  };
  resetNote: string;
  links: [label: string, href: string][];
  lastNotes?: () => HTMLElement;
};

export function startCourse(course: Course): void {
const { first, lessons: storyLessons, store } = course, REWARD_HAND = course.prize.hand;
const root = document.querySelector<HTMLElement>('#lesson')!, nav = document.querySelector<HTMLElement>('#lesson-nav')!;
const feedback = document.querySelector<HTMLElement>('#lesson-feedback')!, panel = document.querySelector<HTMLElement>('#learning-progress')!;
const LAST = storyLessons.length - 1, SOUND_KEY = 'tw16:learn:sound';

// ---- 位置：課次與步驟只放在網址 #課-步，重新整理或按上一頁都會回到原地，不另存資料。step 等於步數時是完課畫面。
let index = 0, step = 0;
/** 這一步已經點掉幾個；翻牌與計分不限順序，所以記索引。 */
let done = new Set<number>();
function readHash(): void {
  const [, lesson, beat] = /^#(\d{1,2})-(\d{1,2})$/.exec(location.hash) ?? [], asked = Number(lesson ?? 0) - first;
  index = storyLessons[asked] ? asked : Math.max(0, storyLessons.findIndex((_, i) => !finished(i)));
  // 完課畫面要真的點完才會到，網址只能停在最後一步。
  step = Math.min(Math.max(Number(beat ?? 1) - 1, 0), storyLessons[index].beats.length - 1);
}
function go(lesson: number, beat: number): void {
  index = lesson; step = beat; done = new Set(); feedback.textContent = '';
  try { history.replaceState(null, '', `#${first + index}-${Math.min(step, storyLessons[index].beats.length - 1) + 1}`); } catch { /* 位置只是方便，不影響上課 */ }
  render(true);
}

// ---- 進度：沿用各課程原本的鍵、格式與保護；引導課只會寫「提示下完成」，舊的完成紀錄都算數。
let progress = store.empty(), raw: string | null | undefined, blocked = false, dirty = false, busy = false, notice = '', legacy: string | null = null;
const finished = (i: number) => progress[i].guided || progress[i].independent;
const warnLeave = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = 'true'; };
function setDirty(value: boolean): void { dirty = value; window.removeEventListener('beforeunload', warnLeave); if (value) window.addEventListener('beforeunload', warnLeave); }
function load(): void {
  let text: string | null | undefined;
  try {
    text = localStorage.getItem(store.key); const loaded = store.decode(text);
    raw = text; progress = loaded; blocked = false; setDirty(false); notice = ''; legacy = text === null ? store.legacy?.read() ?? null : null;
  } catch {
    raw = text; blocked = true;
    notice = text === undefined ? '讀不到進度。課程照樣可以上，只是這次不會保存。' : '保存的進度壞了或版本不同，原本的內容沒有動。課程照樣可以上，要保存請先重新開始收集。';
  }
}
async function save(): Promise<void> {
  if (busy || blocked || raw === undefined || !dirty) return;
  busy = true; let saved = false;
  try { raw = await store.save(raw, progress); setDirty(store.encode(progress) !== raw); legacy = null; saved = true; notice = '已保存。'; }
  catch (error) {
    if (error instanceof Error && error.message === 'LEARNING_CONFLICT') conflict();
    else notice = '這次沒有保存成功，牌還留在這一頁。請按「再存一次」。';
  }
  busy = false; renderPanel();
  if (saved && dirty) void save();
}
function conflict(): void { blocked = true; notice = '另一個分頁改過進度，這一頁先停止保存。請重新讀取。'; }
async function importOld(): Promise<void> {
  if (busy || !store.legacy || legacy === null || raw !== null || dirty) return;
  // 等待寫入時先停住課程，免得期間完成的課被整份換掉。
  busy = true; root.inert = true;
  try { raw = await store.legacy.import(legacy); progress = store.decode(raw); legacy = null; notice = '舊進度帶進來了，原本的紀錄也還在。'; }
  catch { load(); notice = '這次沒有帶入成功，原本的紀錄都沒有動。'; }
  busy = false; root.inert = false; render(false);
}
async function reset(): Promise<void> {
  if (busy || raw === undefined || !confirm(`重新收集這 17 張牌？${course.resetNote}`)) return;
  busy = true; root.inert = true;
  try { raw = await store.save(raw, store.empty()); progress = store.empty(); blocked = false; legacy = null; setDirty(false); notice = '重新開始收集。'; }
  catch { notice = '沒有清除成功，原本的紀錄還在。請重新讀取後再試。'; }
  busy = false; root.inert = false; render(false);
}
window.addEventListener('storage', event => {
  if (event.key !== null && event.key !== store.key) return;
  conflict(); renderPanel();
});
window.addEventListener('hashchange', () => { readHash(); done = new Set(); feedback.textContent = ''; render(true); });

// ---- 音效：瀏覽器內建合成，不載檔案。
let sound = true, audio: AudioContext | undefined;
try { sound = localStorage.getItem(SOUND_KEY) !== 'off'; } catch { /* 讀不到就用預設 */ }
function play(notes: readonly number[]): void {
  if (!sound) return;
  try {
    audio ??= new AudioContext(); void audio.resume();
    notes.forEach((frequency, i) => {
      const at = audio!.currentTime + i * .09, tone = audio!.createOscillator(), volume = audio!.createGain();
      tone.type = 'triangle'; tone.frequency.value = frequency;
      volume.gain.setValueAtTime(.12, at); volume.gain.exponentialRampToValueAtTime(.001, at + .16);
      tone.connect(volume).connect(audio!.destination); tone.start(at); tone.stop(at + .17);
    });
  } catch { /* 沒有音效也能上課 */ }
}
const CLACK = [880], CHEER = [659, 880], WIN = [523, 659, 784, 1047];

// ---- 一步的內容
const goal = (b: Beat) => b.tap?.length ?? (b.flip ? tilesOf(b.flip).length : b.order?.length ?? b.count?.items.length ?? b.peek?.length ?? 0);
const ready = (b: Beat) => done.size >= goal(b);
function touch(b: Beat, key: number): void {
  done.add(key); play(ready(b) ? (/[！!]{2}/.test(b.cheer ?? '') ? WIN : CHEER) : CLACK);
  render(true); if (ready(b)) feedback.textContent = b.cheer ?? '';
}
function advance(): void {
  if (step === storyLessons[index].beats.length - 1) {
    const already = finished(index);
    go(index, step + 1); play(WIN);
    if (!already) { progress = progress.map((p, i) => i === index ? { ...p, read: true, guided: true } : p); setDirty(true); render(true); void save(); }
  } else { play(CLACK); go(index, step + 1); }
}
const glow = (label: string, key: string, action: () => void) => button(label, key, action, 'glow');
function labelled(label: string, content: HTMLElement, className = ''): HTMLElement { const box = node('div', className); box.append(node('p', '', label), content); return box; }

function renderBeat(b: Beat): HTMLElement {
  const box = node('section', 'beat'); box.setAttribute('aria-label', `第 ${step + 1} 步`);
  const talk = node('div', 'talk'), avatar = node('span', 'avatar'); avatar.setAttribute('aria-hidden', 'true'); avatar.append(tileFace('6z'));
  const words = node('div', 'bubble'); b.say.forEach(text => words.append(node('p', '', text))); talk.append(avatar, words); box.append(talk);
  const board = node('div', 'board'), row = node('div', 'grouped-tiles');
  if (b.meter) { const meter = node('p', 'score', b.meter[done.size]); if (done.size) meter.classList.add('fresh'); board.append(meter); }
  if (b.from) row.append(labelled(`${b.from[0]}剛丟出`, tileRow([b.from[1]]), 'fresh'));
  b.show?.forEach(([label, tiles]) => row.append(labelled(label, tileRow(tilesOf(tiles)))));
  if (row.childElementCount) board.append(row);
  if (b.hand) {
    const hand = tilesOf(b.hand), used = new Set<number>(), tray = node('div', 'grouped-tiles');
    const taken = (b.tap ?? []).map(group => tilesOf(group).map(kind => { const at = hand.findIndex((k, i) => k === kind && !used.has(i)); used.add(at); return at; }));
    const current = taken[done.size] ?? [], gone = new Set(taken.slice(0, done.size).flat());
    const tiles = node('div', 'learn-tiles hand'); tiles.setAttribute('role', 'group'); tiles.setAttribute('aria-label', '你的牌');
    hand.forEach((kind, i) => {
      if (gone.has(i)) return;
      if (!current.includes(i)) { tiles.append(tileCard(kind)); return; }
      const tap = glow('', `tile-${i}`, () => touch(b, done.size)); tap.setAttribute('aria-label', `點${tileName(kind)}`); tap.append(tileFace(kind)); tap.classList.add('learn-tile'); tiles.append(tap);
    });
    if (tiles.childElementCount) board.append(tiles);
    taken.slice(0, done.size).forEach((_, i) => tray.append(labelled(b.into![Math.min(i, b.into!.length - 1)], tileRow(tilesOf(b.tap![i])), i === done.size - 1 ? 'fresh' : '')));
    if (tray.childElementCount) board.append(tray);
  }
  if (b.flip) {
    const row = node('div', 'learn-tiles flips'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', '蓋著的牌');
    tilesOf(b.flip).forEach((kind, i) => {
      if (done.has(i)) { const open = tileCard(kind); open.classList.add('open'); const item = labelled(tileName(kind), open, 'fresh'); row.append(item); return; }
      const back = glow('', `flip-${i}`, () => touch(b, i)); back.classList.add('learn-tile', 'back'); back.setAttribute('aria-label', `翻開第 ${i + 1} 張`); row.append(back);
    });
    board.append(row);
  }
  if (b.order) {
    const seats = b.order.every(name => (SEATS as readonly string[]).includes(name)), drops = tilesOf(b.drops ?? '');
    const around = node('div', seats ? 'learn-table' : 'lesson-actions order'); around.setAttribute('role', 'group'); around.setAttribute('aria-label', seats ? '牌桌' : '照順序點');
    const place: Record<string, string> = { 下家: 'lower', 對家: 'across', 上家: 'upper', 你: 'self' };
    const names = seats ? [...SEATS] : b.order;
    names.forEach(name => {
      const at = b.order!.indexOf(name), cell = seats ? node('div', place[name]) : around;
      if (at >= 0 && at === done.size) cell.append(glow(name, `order-${at}`, () => touch(b, at)));
      else cell.append(node('span', at >= 0 && at < done.size ? 'passed' : 'waiting', `${name}${!drops.length && at >= 0 && at < done.size ? ' ✓' : ''}`));
      if (at >= 0 && at < done.size && drops[at]) cell.append(tileCard(drops[at]));
      if (seats) around.append(cell);
    });
    if (seats) around.append(node('div', 'sea', '牌桌'));
    board.append(around);
  }
  if (b.count) {
    const { base, items } = b.count, total = items.reduce((sum, [, points], i) => done.has(i) ? sum + points : sum, base);
    const score = node('p', 'score', `${total} 分`); if (done.size) score.classList.add('fresh');
    const row = node('div', 'lesson-actions');
    items.forEach(([label, points], i) => row.append(done.has(i) ? node('span', 'passed', `${label} ＋${points} ✓`) : glow(`${label} ＋${points}`, `count-${i}`, () => touch(b, i))));
    board.append(score, row);
  }
  if (b.peek) {
    const cards = node('div', 'peeks');
    b.peek.forEach(([label, text, tiles], i) => {
      if (!done.has(i)) { cards.append(glow(label, `peek-${i}`, () => touch(b, i))); return; }
      const card = node('div', 'peek'); card.append(node('strong', '', label)); if (tiles) card.append(tileRow(tilesOf(tiles))); card.append(node('p', '', text)); cards.append(card);
    });
    board.append(cards);
  }
  if (board.childElementCount) box.append(board);
  if (goal(b) && ready(b)) box.append(node('p', 'cheer', b.cheer));
  const actions = node('div', 'lesson-actions');
  if (ready(b)) { const next = button(b.next ?? (step === storyLessons[index].beats.length - 1 ? '完成這一課！' : '繼續'), 'story-next', advance, 'primary'); actions.append(next); }
  else actions.append(node('span', 'nudge', '點發亮的地方'));
  if (step) actions.append(button('上一步', 'story-back', () => go(index, step - 1), 'quiet'));
  box.append(actions); return box;
}
function renderDone(): HTMLElement {
  const lesson = storyLessons[index], box = node('section', 'finish'); box.setAttribute('aria-label', '完成這一課');
  const remaining = storyLessons.reduce((n, l, i) => finished(i) ? n : n + tilesOf(l.reward).length, 0);
  const all = remaining === 0;
  const rain = node('div', 'rain'); rain.setAttribute('aria-hidden', 'true');
  const party = tilesOf(all ? REWARD_HAND : lesson.reward); for (let i = 0; i < 12; i++) { const drop = node('span', 'learn-tile'); drop.append(tileFace(party[i % party.length])); rain.append(drop); }
  const title = node('h3', '', all ? `${course.prize.name}，胡啦！` : `第${first + index}課完成！`); title.tabIndex = -1; title.dataset.heading = '';
  box.append(rain, title, labelled('送你的牌', tileRow(tilesOf(lesson.reward)), 'gift'));
  const list = node('ul', 'learned'); lesson.learned.forEach(text => list.append(node('li', '', text)));
  box.append(node('p', '', '你現在會了：'), list);
  const missing = storyLessons.findIndex((_, i) => !finished(i));
  // 可以跳著上，集滿時也可能正在補前面的課。
  const next = index === LAST ? `還差第${first + missing}課的牌。` : lesson.teaser;
  box.append(node('p', 'teaser', all ? storyLessons[LAST].teaser : `${next}再收集 ${remaining} 張就能湊出${course.prize.name}。`));
  const actions = node('div', 'lesson-actions');
  if (all) course.links.forEach(([label, href], i) => { const link = node('a', i ? '' : 'primary', label); link.href = href; actions.append(link); });
  if (index < LAST) actions.append(button(`下一課：${storyLessons[index + 1].title}`, 'story-next-lesson', () => { play(CLACK); go(index + 1, 0); }, all ? '' : 'primary'));
  else if (!all) actions.append(button(`去第${first + missing}課`, 'story-missing', () => go(missing, 0), 'primary'));
  actions.append(button('再玩一次', 'story-again', () => go(index, 0), 'quiet')); box.append(actions); return box;
}

function renderPanel(): void {
  const focused = panel.contains(document.activeElement), wasOpen = panel.querySelector('details')?.open ?? false;
  const got = storyLessons.filter((_, i) => finished(i)).length;
  panel.replaceChildren(node('h2', '', `你的${course.prize.name}`), node('p', 'muted', got === storyLessons.length ? '17 張全部到齊！' : `每上完一課送你幾張牌，集滿 17 張就胡牌。已完成 ${got}／${storyLessons.length} 課。`));
  const hand = node('div', 'learn-tiles collection');
  storyLessons.forEach((lesson, i) => tilesOf(lesson.reward).forEach(kind => {
    if (finished(i)) { hand.append(tileCard(kind)); return; }
    const blank = node('span', 'learn-tile back'); blank.setAttribute('role', 'img'); blank.setAttribute('aria-label', `第${first + i}課送的牌，還沒拿到`); hand.append(blank);
  }));
  const line = node('p', '', notice || '完成一課就會自動保存在這個瀏覽器。'); line.id = 'save-notice'; line.tabIndex = -1; line.setAttribute('role', 'status'); panel.append(hand, line);
  if (dirty && !blocked && !busy) panel.append(button('再存一次', 'learn-retry', () => { void save(); }, ''));
  if (legacy !== null && raw === null && !dirty && !blocked) panel.append(node('p', '', '找到你以前上前三課的紀錄。'), button('帶入舊進度', 'learn-import', () => { void importOld(); }, ''));
  const tools = node('details', 'learn-tools'), actions = node('div', 'lesson-actions'); tools.append(node('summary', '', '進度工具'), actions);
  actions.append(button('重新讀取', 'learn-load', () => { /* 寫入還沒結束就換掉進度，會把舊紀錄存回去。 */ if (busy) return; if (!dirty || confirm('重新讀取會放棄這一頁還沒保存的牌。確定？')) { load(); render(false); } }, ''),
    button('重新開始收集', 'learn-reset', () => { void reset(); }, '', raw === undefined));
  tools.open = blocked || wasOpen; panel.append(tools);
  if (focused) line.focus({ preventScroll: true });
}
function render(focus: boolean): void {
  const lesson = storyLessons[index], total = lesson.beats.length, ended = step >= total;
  nav.replaceChildren(...storyLessons.map((l, i) => {
    const b = button('', `lesson-${i}`, () => { if (i !== index) go(i, 0); }, ''); b.append(node('strong', '', finished(i) ? '✓' : String(first + i)), node('span', '', l.title));
    b.setAttribute('aria-label', `第${first + i}課 ${l.title}${finished(i) ? '，已完成' : ''}`); if (i === index) b.setAttribute('aria-current', 'step'); return b;
  }));
  const head = node('div', 'story-head'), title = node('h2', '', `第${first + index}課：${lesson.title}`);
  const mute = button(sound ? '音效：開' : '音效：關', 'learn-sound', () => { sound = !sound; try { localStorage.setItem(SOUND_KEY, sound ? 'on' : 'off'); } catch { /* 只影響這一頁 */ } mute.textContent = sound ? '音效：開' : '音效：關'; play(CHEER); }, 'quiet');
  head.append(title, mute);
  const bar = node('progress'); bar.max = total; bar.value = Math.min(step + (ended ? 0 : ready(lesson.beats[step]) ? 1 : 0), total); bar.setAttribute('aria-label', '這一課的進度');
  root.replaceChildren(head, node('p', 'lesson-goal', lesson.hook), bar, ended ? renderDone() : renderBeat(lesson.beats[step]));
  const notes = node('details', 'notes'); notes.append(node('summary', '', '這一課的小抄（想查細節再打開）'), renderSections(course.sections[index])); if (index === LAST && course.lastNotes) notes.append(course.lastNotes());
  root.append(notes); renderPanel();
  if (!focus) return;
  const target = root.querySelector<HTMLElement>('.finish [data-heading], .beat .glow') ?? root.querySelector<HTMLElement>('.beat .primary')!;
  target.focus({ preventScroll: true });
  // 手機上：換一步先讓說明回到畫面上方，再確保下一個要按的地方看得到。
  const outside = (e: Element) => { const r = e.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight; };
  if (!done.size && (outside(bar) || outside(target))) bar.scrollIntoView({ block: 'start' });
  if (outside(target)) target.scrollIntoView({ block: 'nearest' });
}
load(); readHash(); render(false);

}
