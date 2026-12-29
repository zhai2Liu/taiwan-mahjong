import { CENTER, type GroupKey } from './center-data.js';
import { DUEL } from './strategy-duel.js';
import { STRATEGY_VERSION } from './strategy.js';
import { R3_VERSION, TENPAI_READ_VERSION } from './tenpai-read.js';
import { TENPAI_REPORT } from './tenpai-read-report.js';

/** 「麻將數據分析」中心的版本與實驗比較，不碰 DOM。每個數字都標出它來自哪一批種子；不同樣本不放在同一張圖裡比。 */
export type Status = 'published' | 'rejected' | 'pending' | 'candidate';
export type Version = { key: 'balance3' | 'read1' | 'read2' | 'r3'; name: string; status: Status; badge: string; summary: string;
  source: string; conditions: string; sample: string; uncertainty: string; limits: string };

const whole = (n: number) => n.toLocaleString('en-US');
const e4 = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 1e4).toFixed(1)}×10⁻⁴`;
export const range4 = (r: { lo: number; hi: number }) => `[${e4(r.lo)}, ${e4(r.hi)}]`;
const h = CENTER.holdout, report = TENPAI_REPORT;
const holdoutName = `本輪 holdout（種子 ${whole(h.seeds[0])}～${whole(h.seeds[1])}，${whole(h.hands)} 局）`;
const reportName = report ? `read2 報告最終測試（種子 ${whole(report.seeds.test)} 起，${whole(report.hands)} 局）` : '';

/** 四個版本：#59 已公開、read1 未採用、read2 待審、本輪候選 R3。 */
export function versions(): Version[] {
  const t = h.metrics.target, gateText = CENTER.adopted ? '預先訂好的條件全部通過' : `未全數通過（${gateRows().filter(g => !g.pass).map(g => g.name).join('、')}）`;
  return [
    { key: 'balance3', name: STRATEGY_VERSION, status: 'published', badge: '#59 已公開',
      summary: '正式站上的攻守、教練、推敲與題庫都用這一版；讀牌只看對手亮幾組、打過幾張。',
      source: 'scripts/strategy-lab.mjs 校準與對戰；本頁「得分、胡牌與放槍」的對戰表是 src/strategy-duel.ts。',
      conditions: '自家換打法、三家是牌室原本的電腦；同一副牌對照。',
      sample: `對戰 ${whole(DUEL.hands)} 局（strategy-duel.ts）；讀牌另在${holdoutName}當基準。`,
      uncertainty: `對戰表的差值附 95% 區間；讀牌指標見下方比較圖，配對差以局為單位。`,
      limits: '全部是電腦互打，不是真人牌局；換成會防守或只顧進攻的對手，數字會變。' },
    { key: 'read1', name: '未回退新版', status: 'rejected', badge: 'read1 未採用',
      summary: '同一組公開線索、所有格子都用新版係數，不分組退回舊版。',
      source: report ? `本站沒有 read1 的獨立報告檔；本機 trial2.log 記錄的 29 個係數與 ${TENPAI_READ_VERSION} 的未回退模型一致。當時開發集 284,075 筆，Brier 0.06995。` : '沒有可用的報告。',
      conditions: '當時只用訓練與開發集。下方最終測試來自 read2 報告的 raw 欄，供事後對照。',
      sample: report ? `${reportName}，${whole(report.samples.test)} 筆。` : '—',
      uncertainty: report ? `與舊版配對 Brier 差 ${e4(report.test.diff.raw.mean)}（±${(report.test.diff.raw.margin * 1e4).toFixed(1)}×10⁻⁴）。` : '—',
      limits: '開發集上部分格子偏差超出誤差又比舊版大，所以沒有採用；這一列不是 read1 當時的正式成績。' },
    { key: 'read2', name: TENPAI_READ_VERSION, status: 'pending', badge: 'read2 待審',
      summary: '新版係數加上固定的回退格；教練與推敲的「三家威脅」顯示它，攻守算式仍用舊版。',
      source: 'scripts/analytics.mjs（訓練、開發、最終測試三段不重疊種子），報告在 src/tenpai-read-report.ts。',
      conditions: '四家都是牌室原本的電腦；每次有人要打牌，從他的視角讀另外三家（當時抽樣 40%）。',
      sample: report ? `${reportName}，${whole(report.samples.test)} 筆；本輪又在${holdoutName}重測，${whole(h.samples)} 筆。` : `${holdoutName}，${whole(h.samples)} 筆。`,
      uncertainty: report ? `當時最終測試與舊版配對 Brier 差 ${e4(report.test.diff.mixed.mean)}（±${(report.test.diff.mixed.margin * 1e4).toFixed(1)}×10⁻⁴）；本輪 ${range4(h.diffs.overall['read2-balance3'].brier)}。` : '—',
      limits: '尚待驗收，未納入 #59 正式交付；只改顯示，不改建議、放槍率與存檔。' },
    { key: 'r3', name: R3_VERSION, status: 'candidate', badge: '本輪候選 R3',
      summary: `${CENTER.rule}。${CENTER.adopted ? '通過，讀牌展示改用 R3。' : '沒有通過，維持 read2。'}`,
      source: 'scripts/center-study.mjs 凍結實驗（規則、種子與門檻都在執行前寫死）；想法來自 380,000,000 段的舊報告，那一段不再拿來驗收。',
      conditions: '四家原電腦；所有打牌前的視角都收，不抽樣；同局聚類。',
      sample: `${holdoutName}，共 ${whole(h.samples)} 筆；目標格（恰 3 組、打過 13 張以上）${whole(t.n)} 筆、${whole(t.hands)} 局。`,
      uncertainty: `目標格與 read2 配對 Brier 差 95% 區間 ${range4(h.diffs.target['r3-read2'].brier)}。${gateText}。`,
      limits: '目標格樣本不多；只改這一格的顯示估計，攻守算式不變。策略 A/B 只是探索。' },
  ];
}

/** 驗收條件逐條列出（預先訂好，不依結果改）。 */
export function gateRows(): { key: string; name: string; pass: boolean; detail: string }[] {
  const t = h.metrics.target, o = h.metrics.overall, d = h.diffs.target['r3-read2'], all = h.diffs.overall['r3-read2'], g = CENTER.gates, f5 = (v: number) => v.toFixed(5);
  const delta = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 1e4).toFixed(2)}×10⁻⁴`;
  return [
    { key: 'sample', name: '目標格樣本', pass: g.sample, detail: `${whole(t.n)} 筆、${whole(t.hands)} 局（至少 300 筆、100 局）` },
    { key: 'targetBrierCi', name: '目標格配對 Brier 改善', pass: g.targetBrierCi, detail: `R3−read2 95% 區間 ${range4(d.brier)}，上界要小於 0` },
    { key: 'targetLogLoss', name: '目標格 log loss 不變差', pass: g.targetLogLoss, detail: `${f5(t.read2.logLoss)} → ${f5(t.r3.logLoss)}（差 ${delta(d.logLoss.mean)}）` },
    { key: 'overallLogLoss', name: '整體 log loss 不變差', pass: g.overallLogLoss, detail: `${f5(o.read2.logLoss)} → ${f5(o.r3.logLoss)}（差 ${delta(all.logLoss.mean)}）` },
    { key: 'targetBrier', name: '目標格 Brier 不變差', pass: g.targetBrier, detail: `${f5(t.read2.brier)} → ${f5(t.r3.brier)}（差 ${delta(d.brier.mean)}）` },
    { key: 'overallBrier', name: '整體 Brier 不變差', pass: g.overallBrier, detail: `${f5(o.read2.brier)} → ${f5(o.r3.brier)}（差 ${delta(all.brier.mean)}）` },
    { key: 'targetAbsBias', name: '目標格校準偏差不變大', pass: g.targetAbsBias, detail: `|平均估計−實際| ${f5(t.read2.absBias)} → ${f5(t.r3.absBias)}` },
    { key: 'otherEqual', name: '其他格逐筆相同', pass: g.otherEqual, detail: `其他格 ${whole(h.metrics.other.n)} 筆，R3 與 read2 應完全一樣` },
    { key: 'ece', name: '整體十分位校準偏差', pass: g.ece, detail: `ECE ${h.ece.read2.toFixed(4)} → ${h.ece.r3.toFixed(4)}（增加不得超過 0.001）` },
  ];
}

/** 比較圖：同一批樣本內才放在一起。metric：brier／logLoss／bias（平均估計−實際）／ece。 */
export type Sample = 'holdout' | 'report';
export type MetricKey = 'brier' | 'logLoss' | 'bias' | 'ece';
export type Bar = { label: string; value: number; status: Status };
export const SAMPLE_NAMES: Record<Sample, string> = { holdout: holdoutName, report: reportName };
export const GROUP_NAMES: Record<GroupKey, string> = { overall: '整體', target: '目標格（恰 3 組、打過 13 張以上）', other: '其他格' };
export const METRIC_NAMES: Record<MetricKey, string> = { brier: 'Brier（越小越好）', logLoss: 'log loss（越小越好）', bias: '平均估計−實際（越接近 0 越好）', ece: '十分位校準偏差 ECE（越小越好）' };
export const hasReport = report !== null;
/** 舊報告沒有分格的 log loss／平均估計，也沒有分目標格；這些組合回傳空陣列，畫面改寫「這批樣本沒有這個數字」。 */
export function bars(sample: Sample, group: GroupKey, metric: MetricKey): Bar[] {
  if (sample === 'holdout') {
    const g = h.metrics[group], list: [Version['key'], string, Status][] = [['balance3', STRATEGY_VERSION, 'published'], ['read2', TENPAI_READ_VERSION, 'pending'], ['r3', R3_VERSION, 'candidate']];
    if (metric === 'ece' && group !== 'overall') return [];
    return list.map(([k, label, status]) => ({ label, status, value: metric === 'ece' ? h.ece[k as 'balance3'] : metric === 'bias' ? g[k as 'balance3'].mean - g.actual : g[k as 'balance3'][metric] }));
  }
  if (!report || group !== 'overall' || metric === 'bias') return [];
  const t = report.test, list: ['old' | 'raw' | 'mixed', string, Status][] = [['old', STRATEGY_VERSION, 'published'], ['raw', '未回退新版', 'rejected'], ['mixed', TENPAI_READ_VERSION, 'pending']];
  return list.map(([k, label, status]) => ({ label, status, value: metric === 'ece' ? t.ece[k] : t.metrics[k][metric] }));
}
/** 配對差（同一批樣本、同一筆觀察相減，誤差以局為單位）。舊報告只有整體 Brier 的配對差。 */
export type Paired = { label: string; mean: number; lo: number; hi: number };
export function paired(sample: Sample, group: GroupKey, metric: MetricKey): Paired[] {
  if (metric !== 'brier' && metric !== 'logLoss') return [];
  if (sample === 'holdout') {
    const d = h.diffs[group];
    return ([['r3-read2', `${R3_VERSION} − ${TENPAI_READ_VERSION}`], ['read2-balance3', `${TENPAI_READ_VERSION} − ${STRATEGY_VERSION}`], ['r3-balance3', `${R3_VERSION} − ${STRATEGY_VERSION}`]] as const)
      .map(([k, label]) => ({ label, mean: d[k][metric].mean, lo: d[k][metric].lo, hi: d[k][metric].hi }));
  }
  if (!report || group !== 'overall' || metric !== 'brier') return [];
  return ([['raw', `未回退新版 − ${STRATEGY_VERSION}`], ['mixed', `${TENPAI_READ_VERSION} − ${STRATEGY_VERSION}`]] as const)
    .map(([k, label]) => { const x = report.test.diff[k]; return { label, mean: x.mean, lo: x.mean - x.margin, hi: x.mean + x.margin }; });
}
/** 長條的範圍：0 到最大值；有負值時以 0 為中線。 */
export function barScale(list: Bar[]): { min: number; max: number } {
  const max = Math.max(0, ...list.map(b => b.value)), min = Math.min(0, ...list.map(b => b.value));
  return max === min ? { min, max: min + 1 } : { min, max };
}

/** 得分、胡牌與放槍：A/B 與 #59 對戰是不同樣本，分兩張表。 */
export const AB_NAMES: Record<'base' | 'read2' | 'r3', string> = { base: `正式均衡（${STRATEGY_VERSION}）`, read2: `改用 ${TENPAI_READ_VERSION} 讀牌重算放槍`, r3: `改用 ${R3_VERSION} 讀牌重算放槍` };
/** 區間跨過 0 就不能說哪邊比較好；全部是 0 也不能推論兩者等效（可能只是很少遇到）。 */
export function verdict(r: { lo: number; hi: number; mean: number }): 'better' | 'worse' | 'unclear' | 'zero' {
  if (r.lo === 0 && r.hi === 0 && r.mean === 0) return 'zero';
  return r.lo > 0 ? 'better' : r.hi < 0 ? 'worse' : 'unclear';
}

/** 預測誤差：各格偏差（平均估計−實際）與 95% 區間；n 少於 lowBelow 的格子列為低樣本。 */
export const LOW_BELOW = 300;
export type CellRow = { key: string; n: number; hands: number; actual: number; bias: number; margin: number; outside: boolean; low: boolean; target: boolean };
export function cellRows(version: 'balance3' | 'read2' | 'r3'): CellRow[] {
  return h.cells.map(c => { const v = c[version], bias = v.mean - c.actual;
    return { key: c.key, n: c.n, hands: c.hands, actual: c.actual, bias, margin: v.margin, outside: Math.abs(bias) > v.margin, low: c.n < LOW_BELOW, target: c.key === '2|3' }; });
}
/** 重點偏差：樣本夠、偏差超出區間的格子，依偏差大小排序。 */
export const keyBiases = (version: 'balance3' | 'read2' | 'r3'): CellRow[] => cellRows(version).filter(c => !c.low && c.outside).sort((a, b) => Math.abs(b.bias) - Math.abs(a.bias));
