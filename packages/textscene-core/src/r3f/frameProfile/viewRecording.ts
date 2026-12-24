import { localViewDevices } from './frameProfile.js';
import { frameRecorders } from './frameRecorders.js';
import type { RecordedDevice } from './recordedDevice.js';

export { sampleSceneJobs } from '../../scene/jobStore.js';

/** @canonical The devices of all mounted views, without starting frame timings */
export async function readViewDevices(): Promise<RecordedDevice[]> {
  const remote = frameRecorders().map((recorder) => recorder.devices());
  return [...localViewDevices(), ...(await Promise.all(remote)).flat()];
}
