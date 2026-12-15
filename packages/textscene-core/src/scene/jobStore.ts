import { createExternalStore } from '@textscene/utils/externalStore';
import { perObject } from '@textscene/utils/perObject';
import type { JobRecorder } from '../r3f/frameProfile/jobRecorder.js';
import type { Scene } from './openScene.js';

/** @canonical the active job recording shared by the views of a scene */
export const jobStoreOf = perObject((_scene: Scene) =>
  createExternalStore<JobRecorder | undefined>(undefined)
);
