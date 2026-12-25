import test from 'node:test';
import assert from 'node:assert/strict';
import { beginnerSections } from '../dist/beginner-content.js';
import { middleSections } from '../dist/middle-content.js';
import { middleStory } from '../dist/middle-story.js';
import { tilesOf } from '../dist/lesson-sections.js';
import { storyLessons } from '../dist/beginner-story.js';
import { winningTiles } from '../dist/hand.js';
import { evaluateHand } from '../dist/scoring.js';

const legalCount = tiles => { for (const k of new Set(tiles)) assert.ok(tiles.filter(t => t === k).length <= (k[0] === 'f' ? 1 : 4), k); };

test('教材結構：八課與十課的小抄都對得上故事；牌例張數合法', () => {
  assert.equal(beginnerSections.length, storyLessons.length); assert.equal(middleSections.length, middleStory.length);
  for (const sections of [...beginnerSections, ...middleSections]) {
    assert.ok(sections.length >= 5);
    for (const s of sections) { assert.ok(s.title && s.text.length); for (const [label, tiles] of s.tiles ?? []) { assert.ok(label && tilesOf(tiles).length); legalCount(tilesOf(tiles)); } }
  }
});
test('新手圖解裡的聽口與完成牌型，和正式牌型程式一致', () => {
  const at = (lesson, section) => tilesOf(beginnerSections[lesson][section].tiles.map(t => t[1]).join(' '));
  assert.ok(winningTiles(at(2, 0).slice(0, -1)).includes('2s'));
  const waiting = beginnerSections[4][0].tiles;
  assert.deepEqual(winningTiles(tilesOf(waiting.slice(0, 3).map(t => t[1]).join(' '))), tilesOf(waiting[3][1]));
});
test('第14課的胡牌例子都是完整 17 張，正式規則也判定能胡', () => {
  const shown = middleSections[5].filter(s => /^(平胡|碰碰胡|混一色)/.test(s.title)); assert.equal(shown.length, 3);
  for (const s of shown) { const tiles = tilesOf(s.tiles.map(t => t[1]).join(' ')); assert.equal(tiles.length, 17, s.title); const name = s.title.slice(0, 3), score = evaluateHand({ concealed: tiles, melds: [], winningTile: tiles.at(-1), source: 'ron', seatWind: '2z', roundWind: '1z', flowers: [] }); assert.ok(score, s.title); assert.ok(score.tai >= { 平胡: 2, 碰碰胡: 4, 混一色: 4 }[name.replace('：', '')], s.title); }
});
