import { cellOf, verdict } from './expert.js';

/** 「先猜再看」的題目：情境是固定句型，答案一律由統計決定，不另外寫死。不碰 DOM。 */
export type Answer = 'is-better' | 'is-worse' | 'is-even';
export type Quiz = { key: string; topic: string; prompt: string; choices: [Answer, string][]; answer: Answer; count: number; value: number; margin: number };

const MELDS = ['還沒亮牌或只亮一組', '亮了兩組', '亮了三組', '亮了四組'], TILE = ['一張外面還有兩張以上的字牌', '一張一萬', '一張沒人打過的五筒'];
const AWAY = ['打完就聽牌', '打完還差一張聽牌', '打完還差兩張以上聽牌'], LEFT = ['只剩一兩次', '大約還有三四次', '大約還有五到八次', '還有九次以上'];
const SEATS = ['上家', '對家', '下家'];
const push: [Answer, string][] = [['is-better', '衝'], ['is-worse', '退'], ['is-even', '差不多']], take: [Answer, string][] = [['is-better', '吃碰'], ['is-worse', '過'], ['is-even', '差不多']];

function build(): Quiz[] {
  const list: Quiz[] = [], add = (key: string, topic: string, prompt: string, choices: [Answer, string][]) => { const c = cellOf(key); if (c && c.margin <= 8) list.push({ key, topic, prompt, choices, answer: verdict(c), count: c.count, value: c.value, margin: c.margin }); };
  AWAY.forEach((away, a) => MELDS.forEach((melds, m) => TILE.forEach((tile, t) => add(`look|${a}|${m}|${t}`, '衝或退', `最危險的是${SEATS[(a + m + t) % 3]}，${melds}。你想打${tile}，${away}；手上另有一張很安全的牌，但打了會退步。`, push))));
  AWAY.forEach((away, a) => LEFT.forEach((left, i) => ['看起來有點危險', '看起來很危險'].forEach((risk, r) => add(`time|${a}|${i}|${r}`, '還剩幾巡', `你${left}摸牌的機會。想打的牌${risk}（放槍率${r ? '超過' : '不到'}一成），${away}；手上另有安全牌。`, push))));
  ['就聽牌', '還差一張', '還差兩張', '還差三張以上'].forEach((after, i) => [0, 1].forEach(closer => add(`take|${i}|${closer}`, '吃碰', `有一張牌可以吃碰。拿了${after}${i ? '聽牌' : ''}，${closer ? '比按「過」更近一步' : '但和按「過」一樣遠'}。`, take)));
  return list;
}
export const QUIZ = build();

/** 抽題：各主題輪流，答案也盡量平均，免得一直按「衝」就過關。 */
export function drawQuiz(count: number, random: () => number = Math.random): Quiz[] {
  const pool = [...QUIZ], picked: Quiz[] = [], seen = new Map<string, number>(), times = (k: string) => seen.get(k) ?? 0;
  while (picked.length < count && pool.length) {
    const cost = (q: Quiz) => times(q.topic) + 2 * times(q.answer), low = Math.min(...pool.map(cost)), best = pool.filter(q => cost(q) === low), q = best[Math.floor(random() * best.length)];
    pool.splice(pool.indexOf(q), 1); picked.push(q); for (const k of [q.topic, q.answer]) seen.set(k, times(k) + 1);
  }
  return picked;
}
/** 答錯偏哪一邊：冒進＝選了比統計更積極的，保守＝相反。 */
export function leaning(results: { quiz: Quiz; chosen: Answer }[]): { right: number; bold: number; timid: number } {
  const rank: Record<Answer, number> = { 'is-better': 1, 'is-even': 0, 'is-worse': -1 }, diff = results.map(r => rank[r.chosen] - rank[r.quiz.answer]);
  return { right: diff.filter(d => !d).length, bold: diff.filter(d => d > 0).length, timid: diff.filter(d => d < 0).length };
}
