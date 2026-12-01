import * as logger from '@textscene/utils/logger';

/** A panel's camera write that the view ended under, or its stage refused, warns: no caller awaits it. */
export function warnOfCameraFailure(error: unknown): void {
  logger.warn(`[EditorCamera] ${error instanceof Error ? error.message : String(error)}`);
}
