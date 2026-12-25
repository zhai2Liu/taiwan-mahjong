import { node, button, tileName } from './view.js';
import { renderSections, tileCard, tileRow, tilesOf } from './lesson-sections.js';
import { FIRST_MIDDLE, middleLessons } from './middle-content.js';
import type { Question } from './middle-content.js';
import { MIDDLE_KEY, decodeMiddle, emptyMiddle, encodeMiddle, saveMiddle } from './middle-progress.js';
import type { LessonProgress } from './learning-progress.js';

const root = document.querySelector<HTMLElement>('#lesson')!, nav = document.querySelector<HTMLElement>('#lesson-nav')!;
const feedback = document.querySelector<HTMLElement>('#lesson-feedback')!, panel = document.querySelector<HTMLElement>('#learning-progress')!;
let index = 0, stage: 'read' | 'demo' | 'again' | 'done' = 'read', step = 0, answered = false, assisted = false;
let picked = new Set<string>();
/** Last stored text this page read or wrote; undefined while storage is unreadable. */
let raw: string | null | undefined, progress = emptyMiddle(), dirty = false, busy = false, blocked = false, notice = '';

const label = (i: number) => `第${FIRST_MIDDLE + i}課`;
const say = (message: string, focus = false) => { feedback.textContent = message; if (focus) feedback.focus(); };
const warnLeave = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = 'true'; };
function setDirty(value: boolean): void { dirty = value; window.removeEventListener('beforeunload', warnLeave); if (value) window.addEventListener('beforeunload', warnLeave); }

function load(): void {
  raw = undefined;
  try { raw = localStorage.getItem(MIDDLE_KEY); progress = decodeMiddle(raw); blocked = false; setDirty(false); notice = ''; }
  catch { blocked = true; notice = raw === undefined ? '讀不到進度。還是可以在這一頁練習，但不會保存。' : '保存的進度壞了或版本不同。原本的內容沒有動；還是可以練習，要保存請先重新建立。'; }
  renderProgress();
}
async function save(): Promise<void> {
  if (busy || blocked || raw === undefined || !dirty) return;
  busy = true;
  try { raw = await saveMiddle(localStorage, raw, progress); setDirty(encodeMiddle(progress) !== raw); notice = '已保存。'; }
  catch (error) {
    if (error instanceof Error && error.message === 'LEARNING_CONFLICT') { blocked = true; notice = '另一個分頁改過進度，這一頁先停止保存。請重新讀取。'; }
    else notice = '這次沒有保存成功，完成紀錄還在這一頁。請按「再存一次」。';
  }
  busy = false; renderProgress();
  if (dirty && notice === '已保存。') void save();
}
function mark(kind: keyof LessonProgress): void {
  progress = progress.map((p, i) => i === index ? { ...p, read: true, [kind]: true } : p);
  setDirty(raw === undefined || encodeMiddle(progress) !== raw); renderProgress(); void save();
}
async function reset(): Promise<void> {
  if (busy || raw === undefined || !confirm('清除中手課程的學習進度？新手課程、對戰和練習都不受影響。')) return;
  busy = true;
  try { raw = await saveMiddle(localStorage, raw, emptyMiddle()); progress = emptyMiddle(); blocked = false; setDirty(false); notice = '已重新建立進度。'; }
  catch { notice = '沒有清除成功，原本的紀錄還在。請重新讀取後再試。'; }
  busy = false; renderProgress();
}
function renderProgress(): void {
  const focused = panel.contains(document.activeElement);
  panel.replaceChildren(node('h2', '', '中手學習進度'));
  const line = node('p', '', notice || '做完會自動保存。'); line.id = 'save-notice'; line.tabIndex = -1; line.setAttribute('role', 'status'); panel.append(line);
  const list = node('ul', 'progress-list');
  progress.forEach((p, i) => list.append(node('li', '', `${label(i)}：${p.independent ? '自己試，完成 ✓' : p.guided ? '一起做，完成 ✓' : p.read ? '讀過' : '還沒開始'}`)));
  panel.append(list);
  if (dirty && !blocked) panel.append(button('再存一次', 'middle-retry', () => { void save(); }, ''));
  const tools = node('details', 'learn-tools'), actions = node('div', 'lesson-actions'); tools.append(node('summary', '', '重新讀取或重建進度'), actions);
  actions.append(button('重新讀取', 'middle-load', () => { if (!dirty || confirm('重新讀取會放棄這一頁還沒保存的紀錄。確定？')) load(); }, ''),
    button('重新建立進度', 'middle-reset', () => { void reset(); }, '', raw === undefined));
  tools.open = blocked; panel.append(tools);
  if (focused) line.focus({ preventScroll: true });
}
window.addEventListener('storage', event => {
  if (event.key !== null && event.key !== MIDDLE_KEY) return;
  blocked = true; notice = '另一個分頁改過進度，這一頁先停止保存。請重新讀取。'; renderProgress();
});

function choose(next: number): void { index = next; stage = 'read'; step = 0; say(''); render(true); }
function begin(next: 'demo' | 'again'): void { mark('read'); stage = next; step = 0; assisted = next === 'demo'; ask(); }
function ask(): void { answered = false; picked = new Set(); say(''); render(true); }
function advance(): void {
  step++;
  if (step < middleLessons[index][stage as 'demo' | 'again'].length) { ask(); return; }
  const alone = stage === 'again' && !assisted; mark(alone ? 'independent' : 'guided'); stage = 'done'; render(true);
  say(alone ? '三題都是第一次就答對，記為「自己試，完成」。' : '做完了，記為「一起做，完成」。');
}
function right(q: Question): void { answered = true; render(false); say(`答對了。${q.why}`); root.querySelector<HTMLElement>('[data-focus="middle-next"]')?.focus({ preventScroll: true }); }
function wrong(message: string): void { assisted = true; say(message, true); }

function renderQuestion(q: Question, total: number): HTMLElement {
  const box = node('section'); box.setAttribute('aria-label', '練習題');
  const title = node('h3', '', `${stage === 'demo' ? '一起做' : '自己試'} · 第 ${step + 1}／${total} 題`); title.tabIndex = -1; title.dataset.heading = '';
  box.append(title, node('p', 'round-prompt', q.prompt));
  const shown = (text: string, tiles: string | undefined) => { if (!tiles) return; const item = node('div'); item.append(node('p', '', text), tileRow(tilesOf(tiles))); groups.append(item); };
  const groups = node('div', 'grouped-tiles');
  if (!q.discard) shown('你的手牌', q.hand);
  shown('你亮出的牌', q.melds); shown('桌上看得到', q.seen); shown(q.check?.kind === 'tai' ? '胡這張' : '別人剛打出', q.offer);
  if (groups.childElementCount) box.append(groups);
  const row = node('div', q.choices ? 'lesson-actions' : 'learn-tiles'); row.setAttribute('role', 'group');
  if (q.choices) {
    row.setAttribute('aria-label', '選一個答案');
    q.choices.forEach((choice, i) => row.append(button(choice, `choice-${i}`, () => i === q.answer ? right(q) : wrong(stage === 'demo' ? `再想想。${q.why}` : '不是這個。再看一次題目，或按「看說明」。'), '', answered)));
  } else {
    const answers = tilesOf((q.discard ?? q.picks)!), tiles = tilesOf((q.discard ? q.hand : q.pick)!);
    row.setAttribute('aria-label', q.discard ? '選一張打出' : '可以選好幾張');
    tiles.forEach((kind, i) => {
      const b = button('', `tile-${i}`, () => {
        if (q.discard) { if (answers.includes(kind)) right(q); else wrong(stage === 'demo' ? `打${tileName(kind)}不是最好。${q.why}` : `打${tileName(kind)}不是最好。再找找看，或按「看說明」。`); return; }
        if (picked.has(kind)) picked.delete(kind); else picked.add(kind);
        b.setAttribute('aria-pressed', String(picked.has(kind)));
      }, '', answered);
      b.setAttribute('aria-label', q.discard ? `打出${tileName(kind)}` : tileName(kind)); if (!q.discard) b.setAttribute('aria-pressed', String(picked.has(kind)));
      if (answered && answers.includes(kind)) b.classList.add('answer-tile');
      b.append(tileCard(kind)); row.append(b);
    });
    if (!q.discard) box.append(row, button('確認', 'pick-confirm', () => {
      const extra = [...picked].find(k => !answers.includes(k)), missing = answers.some(k => !picked.has(k));
      if (!extra && !missing) { right(q); return; }
      wrong(stage === 'demo' ? `${extra ? `${tileName(extra)}不對。` : '還有沒選到的。'}${q.why}` : extra ? `${tileName(extra)}不對，再看一次。` : '選的都對，但還有沒選到的。');
    }, '', answered));
  }
  if (!box.contains(row)) box.append(row);
  const actions = node('div', 'lesson-actions');
  if (answered) actions.append(button(step + 1 < total ? '下一題' : '完成這一輪', 'middle-next', advance, ''));
  else actions.append(button('看說明', 'middle-hint', () => { assisted = true; say(q.why, true); }, ''));
  actions.append(button('回到圖解', 'middle-back', () => { stage = 'read'; say(''); render(true); }, '')); box.append(actions);
  return box;
}
function render(focus: boolean): void {
  const lesson = middleLessons[index];
  nav.replaceChildren(...middleLessons.map((l, i) => { const b = button(`${FIRST_MIDDLE + i}. ${l.title}`, `lesson-${i}`, () => { if (i !== index) choose(i); }, ''); if (i === index) b.setAttribute('aria-current', 'step'); return b; }));
  const heading = node('h2', '', `${label(index)}：${lesson.title}`); heading.tabIndex = -1; heading.dataset.heading = ''; root.replaceChildren(heading);
  if (stage === 'demo' || stage === 'again') { const questions = lesson[stage]; root.append(renderQuestion(questions[step], questions.length)); }
  else {
    const starts = node('div', 'lesson-actions');
    starts.append(button('一起做三題', 'middle-demo', () => begin('demo'), ''), button('自己試三題', 'middle-again', () => begin('again'), ''));
    if (stage === 'done') {
      root.append(node('p', 'learn-note', '這一輪做完了。可以換另一輪，或接著下一課。'));
      if (index + 1 < middleLessons.length) starts.prepend(button(`下一課：${middleLessons[index + 1].title}`, 'middle-next-lesson', () => choose(index + 1), ''));
      else { const link = node('a', '', '去「每手推敲」，用數據檢查自己的判斷'); link.href = './strategy.html'; const data = node('a', '', '看「老手數據」：同樣的問題，讓電腦打幾萬局來回答'); data.href = './expert.html'; starts.prepend(link, data); }
      root.append(starts);
    } else root.append(node('p', 'lesson-goal', lesson.goal), renderSections(lesson.sections), starts);
  }
  if (focus) { const target = Array.from(root.querySelectorAll<HTMLElement>('[data-heading]')).at(-1)!; target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'start' }); }
}
load(); render(false);
