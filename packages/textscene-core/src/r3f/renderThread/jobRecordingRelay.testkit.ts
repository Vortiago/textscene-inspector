import { onTestFinished } from 'vitest';
import { jobScene } from '../frameProfile/jobRecorder.testkit';
import {
  servePageJobRecording,
  serveWorkerJobRecording,
  type JobRecordingProtocol,
} from './jobRecordingRelay';
import { channelPair } from './portChannel.testkit';

/** @canonical Connect a page scene and a drawing scene with their job recording channel */
export function jobRecordingPair() {
  const { page, worker } = channelPair<JobRecordingProtocol>();
  const { scene } = jobScene();
  const drawn = jobScene();
  let applying = Promise.resolve();
  const writer = serveWorkerJobRecording(worker, (task) => {
    if (task) applying = applying.then(task);
    return applying;
  });
  const reader = servePageJobRecording(page);
  onTestFinished(reader.dispose);
  writer.sceneOpened(drawn.scene);
  reader.show(scene);
  return { scene, drawn, writer, reader };
}
