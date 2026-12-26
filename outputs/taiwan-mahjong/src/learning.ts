import { startCourse } from './story-page.js';
import { REWARD_HAND, storyLessons } from './beginner-story.js';
import { beginnerSections } from './beginner-content.js';
import { appendix } from './learning-appendix.js';
import { LEARN_KEY, LEGACY_LEARN_KEY, emptyProgress, decodeLearningProgress, decodeLegacyLearningProgress, encodeLearningProgress, importLearningProgress, saveLearningProgress } from './learning-progress.js';

startCourse({
  first: 1, lessons: storyLessons, sections: beginnerSections, prize: { name: '大三元', hand: REWARD_HAND }, lastNotes: appendix,
  store: {
    key: LEARN_KEY, empty: () => emptyProgress().lessons, decode: raw => decodeLearningProgress(raw).lessons,
    encode: lessons => encodeLearningProgress({ ...emptyProgress(), lessons }),
    save: (expected, lessons) => saveLearningProgress(localStorage, expected, { ...emptyProgress(), lessons }),
    legacy: {
      read: () => { try { const old = localStorage.getItem(LEGACY_LEARN_KEY); if (old !== null) decodeLegacyLearningProgress(old); return old; } catch { return null; } },
      import: old => importLearningProgress(localStorage, old),
    },
  },
  resetNote: '第1–8課的完成紀錄會清掉，對戰、練習和中手課程都不受影響。',
  links: [['上桌打一場！', './'], ['想打得更好：中手課程', './middle.html']],
});
