/** 全站外觀：跟隨系統／淺色／深色。各頁 <head> 的內嵌腳本先設好 data-theme 以免首屏閃白，這裡負責切換、記憶與動態響應。 */
export type ThemeChoice = 'system' | 'light' | 'dark';
export const THEME_KEY = 'tw16:theme:v1';
const CHOICES: [ThemeChoice, string][] = [['system', '跟隨系統'], ['light', '淺色'], ['dark', '深色']];
const browser = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && typeof document.documentElement !== 'undefined';
const media = browser ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function read(): ThemeChoice {
  try { const value = localStorage.getItem(THEME_KEY); if (value === 'light' || value === 'dark') return value; } catch { /* 儲存被禁：用記憶體中的選擇 */ }
  return 'system';
}
let choice: ThemeChoice = browser ? read() : 'system';

function apply(): void {
  if (!browser) return;
  const dark = choice === 'dark' || (choice === 'system' && media!.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelectorAll<HTMLSelectElement>('select[data-theme-choice]').forEach(select => { select.value = choice; });
}

export function setTheme(next: ThemeChoice): void {
  choice = next;
  try { if (next === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, next); } catch { /* 只在本頁生效 */ }
  apply();
}

/** 原生下拉選單：鍵盤、螢幕閱讀器與窄螢幕都不必另寫互動。每次重繪可再建立，值永遠是目前選擇。 */
export function themeControl(): HTMLLabelElement {
  const label = document.createElement('label'); label.className = 'theme-switch';
  const text = document.createElement('span'); text.textContent = '外觀';
  const select = document.createElement('select'); select.dataset.focus = 'theme'; select.dataset.themeChoice = '';
  for (const [value, name] of CHOICES) { const option = document.createElement('option'); option.value = value; option.textContent = name; select.append(option); }
  select.value = choice;
  select.addEventListener('change', () => setTheme(CHOICES.some(([value]) => value === select.value) ? select.value as ThemeChoice : 'system'));
  label.append(text, select); return label;
}

if (browser) {
  apply();
  media!.addEventListener('change', apply);
  // 另一個分頁改了偏好，這頁跟著換。
  window.addEventListener('storage', event => { if (event.key === THEME_KEY || event.key === null) { choice = read(); apply(); } });
  // 五個內頁的頁頭是靜態 HTML，直接放進去；牌室首頁與牌桌由 view.ts 每次重繪時放入。
  // ponytail: DOM 放頁頭最前、CSS order 顯示在右，既有「導覽最後一項 → 題目」的 Tab 順序不變；若要改成 DOM 也在最後，需一併調整 strategy.spec。
  document.querySelector('.learn-page-header, .trial-page-header')?.prepend(themeControl());
}
