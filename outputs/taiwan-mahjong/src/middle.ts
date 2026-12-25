import { startCourse } from './story-page.js';
import { FIRST_MIDDLE, middleSections } from './middle-content.js';
import { MIDDLE_REWARD, middleStory } from './middle-story.js';
import { MIDDLE_KEY, decodeMiddle, emptyMiddle, encodeMiddle, saveMiddle } from './middle-progress.js';

startCourse({
  first: FIRST_MIDDLE, lessons: middleStory, sections: middleSections, prize: { name: '大四喜', hand: MIDDLE_REWARD },
  store: { key: MIDDLE_KEY, empty: emptyMiddle, decode: decodeMiddle, encode: encodeMiddle, save: (expected, lessons) => saveMiddle(localStorage, expected, lessons) },
  resetNote: '第9–18課的完成紀錄會清掉，對戰、練習和新手課程都不受影響。',
  links: [['上桌試身手！', './'], ['每手推敲：用數據檢查自己的判斷', './strategy.html'], ['老手數據：讓電腦打幾萬局來回答', './expert.html']],
});
