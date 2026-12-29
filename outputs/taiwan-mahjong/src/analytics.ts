import { EXPERT, OTHERS, type Run } from './expert-data.js';
import { STRATEGY_VERSION, tenpaiFeatures } from './strategy.js';
import { WEIGHTS } from './strategy-weights.js';
import { estimateTenpai, usesNew, TENPAI_READ_VERSION, type ReadInput } from './tenpai-read.js';
import { TENPAI_READ } from './tenpai-read-weights.js';
import { TENPAI_REPORT } from './tenpai-read-report.js';

/** 「麻將數據分析」的計算，不碰 DOM。對手聽牌用的是教練與推敲「三家威脅」正在顯示的同一個估計。 */
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** 舊版（tw16-balance-3）只看亮出幾組、打過幾張；攻守算式只用它。五組全公開必聽，由規則決定。 */
export function legacyTenpai(melds: number, discards: number): number {
  if (melds >= 5) return 1;
  if (!WEIGHTS) throw new Error('STRATEGY_WEIGHTS_MISSING');
  const f = tenpaiFeatures({ own: Array<string>(discards).fill(''), melds });
  return sigmoid(f.reduce((n, v, i) => n + v * WEIGHTS!.tenpai[i], 0));
}
/** 新版通過驗收並寫入係數才生效；沒有時，教練、推敲與這一頁都用舊版。 */
export const READ_ACTIVE = TENPAI_READ !== null && TENPAI_REPORT !== null;
export const MODEL_NAME = READ_ACTIVE ? TENPAI_READ_VERSION : STRATEGY_VERSION;
export const MAX_DISCARDS = 24;
/** 訓練樣本少於這個數的（組數, 張數）組合，畫成虛線並標「外推」。 */
export const EXTRAPOLATE_BELOW = 200;

/** 牌河線索：最近三張有幾張中張、么九字牌占幾成、剛吃碰完、有暗槓。牌牆剩幾張一律用實測平均。 */
export type Clues = Pick<ReadInput, 'recentMiddle' | 'outerShare' | 'justCalled' | 'kong'>;
type Measured = { n: number; recentMiddle: number; outerShare: number; called: number; available: number; kong: number };
/** 訓練集裡同組數、同打牌張數時的實測平均；那一格樣本太少就借最近、樣本夠的張數。 */
export function measured(melds: number, discards: number): Measured {
  const rows = TENPAI_REPORT?.defaults[Math.min(4, melds)], at = Math.min(MAX_DISCARDS, Math.max(0, discards));
  const pick = (d: number) => { const r = rows?.[d]; return r ? { n: r[0], recentMiddle: r[1], outerShare: r[2], called: r[3], available: r[4], kong: r[5] } : null; };
  const own = pick(at);
  if (!rows || !own) return { n: 0, recentMiddle: 0, outerShare: 0, called: 0, available: Math.max(0, 80 - 3 * at), kong: 0 };
  if (own.n >= 50) return own;
  for (let k = 1; k <= MAX_DISCARDS; k++) for (const d of [at - k, at + k]) { const x = pick(d); if (x && x.n >= 50) return { ...x, n: own.n }; }
  return own;
}
/** 預設線索＝實測平均（剛吃碰、暗槓用比例當成「有幾成機會」代入）。 */
export function defaultClues(melds: number, discards: number): Clues {
  const m = measured(melds, discards);
  return { recentMiddle: m.recentMiddle, outerShare: m.outerShare, justCalled: m.called >= 0.5, kong: m.kong >= 0.5 };
}
/** 線索要和張數一致：一張都沒打就沒有中張、么九比例；打過不到三張，中張最多就是打過的張數。 */
export function consistent(discards: number, clues: Clues): Clues {
  return { ...clues, recentMiddle: Math.min(clues.recentMiddle, Math.min(3, discards)), outerShare: discards ? clues.outerShare : 0 };
}
export function inputOf(melds: number, discards: number, clues?: Clues): ReadInput {
  const c = consistent(discards, clues ?? defaultClues(melds, discards));
  return { melds, discards, ...c, available: measured(melds, discards).available };
}
/** 頁面試算：和 strategy.ts 一樣，先算舊版，再交給新舊混合規則。 */
export function tenpaiOf(x: ReadInput): number {
  const legacy = legacyTenpai(x.melds, x.discards);
  return estimateTenpai(x, legacy) ?? legacy;
}
export const tenpaiNow = (melds: number, discards: number, clues?: Clues): number => tenpaiOf(inputOf(melds, discards, clues));
export const curve = (melds: number, clues?: Clues): number[] => Array.from({ length: MAX_DISCARDS + 1 }, (_, d) => tenpaiNow(melds, d, clues));
/** 這個組數、張數有沒有用到新版（否則沿用舊版）。 */
export const isNewCell = (melds: number, discards: number): boolean => READ_ACTIVE && usesNew(melds, discards);
export const isExtrapolated = (melds: number, discards: number): boolean => melds < 5 && measured(melds, discards).n < EXTRAPOLATE_BELOW;

/** 老手數據的分組：亮出 0～1／2／3／4 組以上 × 打過 1～4／5～8／9～12／13 張以上（另一批種子，模型擬合沒用過）。 */
export const MELD_BANDS = [[0, 1], [2, 2], [3, 3], [4, 4]] as const;
export const RIVER_BANDS = [[1, 4], [5, 8], [9, 12], [13, MAX_DISCARDS]] as const;
export const RIVALS: readonly (readonly [string, Run])[] = [['牌室的電腦', EXPERT], ['會防守的對手', OTHERS.careful], ['只顧進攻的對手', OTHERS.eager]];
export type Observed = { river: number; from: number; to: number; count: number; value: number; margin: number };
/** 樣本太少（< 200）的格子不列，免得把運氣當結論。 */
export function observed(run: Run, meldBand: number): Observed[] {
  return RIVER_BANDS.flatMap(([from, to], river) => {
    const c = run.cells[`tenpai|${meldBand}|${river}`];
    return c && c[0] >= 200 ? [{ river, from, to, count: c[0], value: c[1], margin: c[2] }] : [];
  });
}
export const meldBandOf = (melds: number): number => MELD_BANDS.findIndex(([a, b]) => melds >= a && melds <= b);
/** 一段裡模型的平均，用訓練集各（組數, 張數）出現的次數加權、各用實測平均線索；只是粗略對照。 */
export function bandAverage(meldBand: number, river: number): number {
  const [a, b] = MELD_BANDS[meldBand], [from, to] = RIVER_BANDS[river];
  let total = 0, weight = 0;
  for (let m = a; m <= b; m++) for (let d = from; d <= to; d++) { const w = Math.max(1, measured(m, d).n); total += w * tenpaiNow(m, d); weight += w; }
  return total / weight;
}

/** 有效進牌率：外面還有 unseen 張看不到的牌，其中 useful 張能讓你前進；接下來摸 draws 次，至少摸到一張的機率。
 * 假設看不到的牌隨機排列；別家吃碰、他家手上握著的牌都沒算，所以是上限式的估計。 */
export function drawChance(useful: number, unseen: number, draws: number): number {
  if (useful <= 0 || draws <= 0) return 0;
  if (draws > unseen - useful) return 1;
  let miss = 1;
  for (let i = 0; i < draws; i++) miss *= (unseen - useful - i) / (unseen - i);
  return 1 - miss;
}

/** 放槍率：單家＝他已聽牌的機率 × 這張剛好是他聽口的機率；全桌＝至少有一家要這張。
 * 多家同時能胡時只由離出牌者最近的一家胡（R07），影響的是賠給誰、賠多少，不影響「會不會放槍」。 */
export type Rival = { tenpai: number; wait: number };
export const singleDealIn = (r: Rival): number => r.tenpai * r.wait;
export const tableDealIn = (list: Rival[]): number => 1 - list.reduce((n, r) => n * (1 - singleDealIn(r)), 1);

/** 攻守期望（和 strategy.ts 同一條算式，後續風險合併成一項）：淨期望分＝進攻期望−防守代價。 */
export type Stake = { win: number; points: number; dealIn: number; loss: number; laterRisk: number; laterLoss: number };
export function stakeOf(s: Stake): { attack: number; defense: number; net: number } {
  const attack = (1 - s.dealIn) * s.win * s.points, defense = s.dealIn * s.loss + (1 - s.dealIn) * s.laterRisk * s.laterLoss;
  return { attack, defense, net: attack - defense };
}
/** 打這張和最守的一張（淨期望分 safe）相比，放槍率低於多少才划算；同 breakEvenDealIn 的推導。 */
export function breakEven(s: Stake, safe: number): number | null {
  const keep = s.win * s.points - s.laterRisk * s.laterLoss, span = keep + s.loss;
  return span <= 0 || !s.loss ? null : Math.min(1, Math.max(0, (keep - safe) / span));
}

/** 曲線右端的組數標籤：依高低排好，彼此至少隔 gap，免得疊在一起；擠出下緣就整串往上推，但不超過上緣。 */
export function spreadLabels(ys: number[], gap: number, top: number, bottom: number): number[] {
  const order = ys.map((y, i) => [Math.max(top, y), i] as const).sort((a, b) => a[0] - b[0]), out = Array<number>(ys.length);
  let last = -Infinity; const placed = order.map(([y]) => (last = Math.max(y, last + gap)));
  const over = Math.max(0, placed[placed.length - 1] - bottom);
  order.forEach(([, i], k) => { out[i] = Math.max(top + k * gap, placed[k] - over); });
  return out;
}

/** Brier 分數：預測機率與結果（1＝真的聽牌，0＝沒有）差的平方，越小越好。 */
export const brier = (p: number, outcome: 0 | 1): number => (p - outcome) ** 2;
/** 機率的白話：約幾家裡有一家。避免把 37.4% 寫成看起來很精確的數字。 */
export function roughly(p: number): string {
  if (p >= 0.995) return '幾乎一定';
  if (p < 0.005) return '幾乎不會';
  const pct = Math.round(p * 100);
  if (p >= 0.5) return `約 ${pct}%，十家裡約 ${Math.round(p * 10)} 家`;
  const one = Math.round(1 / p);
  return `約 ${pct}%，大約 ${one} 家裡有 1 家`;
}
