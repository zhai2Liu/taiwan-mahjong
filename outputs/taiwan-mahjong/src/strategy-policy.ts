import type { getObservation } from './engine.js';
import type { Intent } from './model.js';
import { chooseAction } from './ai.js';
import { evaluateStrategy, type StrategyReport } from './strategy.js';
import { WEIGHTS, type Weights } from './strategy-weights.js';

/** 均衡打法：合法胡牌一律胡，其餘取淨期望分最高的候選。用於校準與關鍵手快轉；正式對手仍是 ai.ts。
 * ponytail: 槓沿用 ai.ts 的判斷，沒有槓的攻守模型；要納入須先擬合補牌與搶槓。 */
export function chooseBalanced(o: ReturnType<typeof getObservation>, weights: Weights | null = WEIGHTS, report?: StrategyReport | null): Intent {
  const win = o.legalActions.find(a => a.type === 'WIN');
  if (win) return win;
  if (o.legalActions.some(a => a.type.startsWith('KAN'))) {
    const base = chooseAction(o, o.legalActions, 1).intent;
    if (base.type.startsWith('KAN')) return base;
  }
  return (report === undefined ? evaluateStrategy(o, weights) : report)?.balanced.intent ?? chooseAction(o, o.legalActions, 1).intent;
}
