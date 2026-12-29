import type { getObservation } from './engine.js';
import type { Seat, TileKind } from './model.js';
import { TENPAI_READ } from './tenpai-read-weights.js';

/** 對手聽牌估算（新版）。只讀公開資訊：亮出幾組、打了幾張、最近打的是不是中張、
 * 打過的么九字牌比例、是不是剛吃碰完、牌牆還剩幾張、有沒有暗槓。
 * 係數由 scripts/analytics.mjs 用牌室原本的電腦互打擬合，開發集決定回退格，最終測試集另批種子驗收；不是真人牌局統計。
 * 舊版（tw16-balance-3 內的 tenpai 係數）保留作基準，也是回退格的數字；攻守算式只用舊版，見 strategy.ts。 */
export const TENPAI_READ_VERSION = 'tw16-read-2';

type Observation = ReturnType<typeof getObservation>;
/** 公開線索。recentMiddle：最近三張打出的牌有幾張是三～七的數牌；outerShare：打過的牌裡么九與字牌占幾成。 */
export type ReadInput = { melds: number; discards: number; recentMiddle: number; outerShare: number; justCalled: boolean; available: number; kong: boolean };

const flag = (v: boolean) => v ? 1 : 0;
const isMiddle = (k: TileKind) => k[1] !== 'z' && k[0] >= '3' && k[0] <= '7';
const isOuter = (k: TileKind) => k[1] === 'z' || k[0] === '1' || k[0] === '9';

/** 從玩家觀察取出某一家的公開線索；只用 discardHistory、melds 與牌牆張數，讀不到暗手。 */
export function readInput(o: Observation, seat: Seat): ReadInput {
  const p = o.players[seat], own = p.discardHistory.map(d => d.tileId.split('#')[0]);
  const called = p.melds.flatMap(m => 'fromSeat' in m && m.fromSeat !== null ? [m.sourceEvent] : []), last = called.length ? Math.max(...called) : null;
  return {
    melds: p.melds.length, discards: own.length, recentMiddle: own.slice(-3).filter(isMiddle).length,
    outerShare: own.length ? own.filter(isOuter).length / own.length : 0,
    // 吃碰後還沒打過第二張：剛叫完牌，常常是叫了就聽。
    justCalled: last !== null && p.discardHistory.filter(d => d.eventSeq > last).length <= 1,
    available: o.available, kong: p.melds.some(m => m.kind === 'concealedKong'),
  };
}

/** 五組全公開只剩單吊，必為聽牌，不經模型；所以組數特徵只到四組。 */
/** 組數 0、1、2、3 以上各有一條打牌張數的分段折線（4、8、12 張轉折），一張都還沒打的另外看；
 * 再加上公開線索。副露後打出的中張和門清時意義不同，所以中張另分門清與否。 */
export function tenpaiReadFeatures(x: ReadInput): number[] {
  const d = x.discards, m = Math.min(4, x.melds), r = x.recentMiddle / 3, open = flag(m >= 1);
  const curve = [d / 10, ...[4, 8, 12].map(k => Math.max(0, d - k) / 10)], group = [m === 0, m === 1, m === 2, m >= 3].map(flag);
  return [1, flag(m === 1), flag(m === 2), flag(m === 3), flag(m === 4), flag(d === 0), ...group.flatMap(g => curve.map(c => g * c)),
    r, r * d / 10, r * open, x.outerShare, flag(x.justCalled), x.available / 100, flag(x.kong)];
}
export const TENPAI_READ_WIDTH = 29;

/** 分組界線與老手數據相同：組數 0～1／2／3／4 以上 × 打牌數 0／1～4／5～8／9～12／13 以上。 */
export const meldBand = (melds: number): number => melds <= 1 ? 0 : Math.min(3, melds - 1);
export const riverBand = (discards: number): number => discards <= 0 ? -1 : discards <= 4 ? 0 : discards <= 8 ? 1 : discards <= 12 ? 2 : 3;
export const cellKey = (melds: number, discards: number): string => `${meldBand(melds)}|${riverBand(discards)}`;
/** 分組回退：新版只用在下面這些格子，其他格子沿用舊版。這是固定規則，不由係數檔產生。
 * 依據是開發集（種子 300,000,000 起 6,000 局）：
 * - 亮 0～1 組打過 5～8 張、亮 2 組打過 1～4 張、亮 2 組打過 9～12 張、亮 3 組打過 9～12 張：新版偏差超出誤差、又比舊版大，退回；
 * - 開發集樣本不到 300 筆或完全沒有樣本的格子（例如亮 3 組打過 1～4 張、亮 4 組以上大多數格子）：證據不足，退回。
 * 最終成績另用從沒看過的種子（380,000,000 起）測，不再依那批結果調整。 */
export const NEW_CELLS: readonly string[] = ['0|-1', '0|0', '0|2', '0|3', '1|1', '1|3', '2|1', '2|3', '3|2'];
export const usesNew = (melds: number, discards: number): boolean => melds < 5 && NEW_CELLS.includes(cellKey(melds, discards));

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
/** 新版（未回退）的原始估計。 */
export function rawTenpai(x: ReadInput, weights: readonly number[]): number {
  const f = tenpaiReadFeatures(x);
  if (weights.length !== f.length) throw new Error('TENPAI_READ_SHAPE');
  return sigmoid(f.reduce((sum, v, i) => sum + v * weights[i], 0));
}
/** 新舊混合的正式估計；legacy 是同一家的舊版估計。係數缺少時回傳 null，呼叫端改用舊版。五組全公開必聽，由規則決定。 */
export function estimateTenpai(x: ReadInput, legacy: number, weights: readonly number[] | null = TENPAI_READ): number | null {
  if (!weights) return null;
  if (weights.length !== TENPAI_READ_WIDTH) throw new Error('TENPAI_READ_SHAPE');
  if (x.melds >= 5) return 1;
  return usesNew(x.melds, x.discards) ? rawTenpai(x, weights) : legacy;
}

/** 候選 R3（凍結實驗 2026-12-29，scripts/center-study.mjs）：只有「恰好亮 3 組、打過至少 13 張」時，取 read2 與舊版各半；其他情況與 read2 完全相同。
 * 未通過預先訂好的驗收前，教練、推敲與攻守都不使用它；這裡只供離線研究與分析頁重現。 */
export const R3_VERSION = 'tw16-read-3';
export const isR3Target = (melds: number, discards: number): boolean => melds === 3 && discards >= 13;
export function estimateTenpaiR3(x: ReadInput, legacy: number, weights: readonly number[] | null = TENPAI_READ): number | null {
  const read2 = estimateTenpai(x, legacy, weights);
  return read2 !== null && isR3Target(x.melds, x.discards) ? (read2 + legacy) / 2 : read2;
}
