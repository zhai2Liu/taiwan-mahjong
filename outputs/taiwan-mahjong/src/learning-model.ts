import { applyAction, legalActions, assertState } from './engine.js';
import type { GameState, Intent, Seat } from './model.js';

export function teachingStep(game: GameState, actor: Seat | 'engine', intent: Intent): GameState {
  const result = applyAction(game, { actor, intent, opId: `lesson-${game.version}-${actor}`, matchId: game.matchId, handId: game.handId, version: game.version });
  if (!result.ok) throw new Error(`INVALID_LESSON_ACTION:${result.error}`);
  return result.state;
}
export function resolveTeachingDiscard(game: GameState): GameState {
  for (let count = 0; game.phase === 'awaitClaims' && count < 8; count++) {
    const flow = legalActions(game, 'engine')[0];
    if (flow) { game = teachingStep(game, 'engine', flow); continue; }
    const seat = ([1, 2, 3] as Seat[]).find(s => legalActions(game, s).some(a => a.type === 'PASS'));
    if (seat === undefined) throw new Error('LESSON_CLAIM_STOPPED');
    game = teachingStep(game, seat, legalActions(game, seat).find(a => a.type === 'PASS')!);
  }
  assertState(game); return game;
}
