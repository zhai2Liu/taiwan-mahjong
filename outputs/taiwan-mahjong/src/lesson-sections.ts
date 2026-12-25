import { node, tileName } from './view.js';
import { tileFace } from './tile-face.js';

/** 一小段教材：標題、白話說明、牌例。`miss` 是常見誤會，`tip` 是可以帶走的一句話。 */
export type Section = { title: string; text: string[]; tiles?: [label: string, tiles: string][]; tip?: string; miss?: string };

/** "134m 55z f1" → ['1m','3m','4m','5z','5z','f1'] */
export const tilesOf = (text: string): string[] => (text.match(/[1-9]+[mpsz]|f[1-8]/g) ?? [])
  .flatMap(t => t[0] === 'f' ? [t] : [...t.slice(0, -1)].map(n => n + t.at(-1)));

export function tileCard(kind: string): HTMLElement {
  const item = node('span', 'learn-tile'); item.setAttribute('role', 'img'); item.setAttribute('aria-label', tileName(kind)); item.append(tileFace(kind)); return item;
}
export function tileRow(kinds: string[]): HTMLElement { const row = node('div', 'learn-tiles'); kinds.forEach(k => row.append(tileCard(k))); return row; }

export function renderSections(sections: readonly Section[]): HTMLElement {
  const box = node('div', 'lesson-sections');
  sections.forEach((s, i) => {
    const part = node('div', 'lesson-section'); part.append(node('h3', '', `${i + 1}. ${s.title}`));
    s.text.forEach(t => part.append(node('p', '', t)));
    if (s.tiles) {
      const groups = node('div', 'section-tiles');
      for (const [label, tiles] of s.tiles) { const item = node('div'); item.append(node('p', '', label), tileRow(tilesOf(tiles))); groups.append(item); }
      part.append(groups);
    }
    if (s.miss) { const p = node('p', 'lesson-miss'); p.append(node('strong', '', '常見誤會：'), s.miss); part.append(p); }
    if (s.tip) { const p = node('p', 'lesson-tip'); p.append(node('strong', '', '記一句：'), s.tip); part.append(p); }
    box.append(part);
  });
  return box;
}
