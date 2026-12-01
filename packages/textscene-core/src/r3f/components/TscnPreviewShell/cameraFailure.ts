import * as logger from '@textscene/utils/logger';
import { reasonOf } from './viewSettle.js';

/** A panel's camera write that the view ended under, or its stage refused, warns: no caller awaits it. */
export function warnOfCameraFailure(error: unknown): void {
  logger.warn(`[EditorCamera] ${reasonOf(error)}`);
}
