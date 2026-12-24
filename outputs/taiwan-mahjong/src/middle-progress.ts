import { decodeEnvelope } from './learning-progress.js';
import type { LessonProgress } from './learning-progress.js';

export const MIDDLE_KEY = 'tw16:learn:middle:v1';
export const MIDDLE_VERSION = 'middle-9-18-v1';
export const MIDDLE_COUNT = 10;
type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
type Locks = Pick<LockManager, 'request'> | undefined;

export const emptyMiddle = (): LessonProgress[] => Array.from({ length: MIDDLE_COUNT }, () => ({ read: false, guided: false, independent: false }));
/** Same strict envelope as the beginner record; a damaged or unknown record throws and is never overwritten silently. */
export const decodeMiddle = (raw: string | null): LessonProgress[] => raw === null ? emptyMiddle() : decodeEnvelope(raw, 1, MIDDLE_VERSION, MIDDLE_COUNT);
export function encodeMiddle(lessons: LessonProgress[]): string {
  const raw = JSON.stringify({ schemaVersion: 1, courseVersion: MIDDLE_VERSION, rulesVersion: 'TW16-CLASSIC-v1', lessons });
  decodeMiddle(raw); return raw;
}
/** Writes only when the stored text is still the one this page read. */
export async function saveMiddle(storage: StoragePort, expected: string | null, lessons: LessonProgress[], locks: Locks = globalThis.navigator?.locks): Promise<string> {
  const next = encodeMiddle(lessons);
  if (!locks) throw new Error('LEARNING_LOCK_UNAVAILABLE');
  return locks.request(MIDDLE_KEY, { mode: 'exclusive', ifAvailable: true }, lock => {
    if (!lock) throw new Error('LEARNING_BUSY');
    if (storage.getItem(MIDDLE_KEY) !== expected) throw new Error('LEARNING_CONFLICT');
    storage.setItem(MIDDLE_KEY, next); return next;
  });
}
