import * as THREE from 'three';
import { onTestFinished } from 'vitest';
import { jobStoreOf } from '../../scene/jobStore';
import { openScene } from '../../scene/openScene';
import type { JobView } from './jobRecorder.js';

export function jobScene() {
  const scene = openScene({ source: null, provider: { loadResource: async () => null } });
  onTestFinished(scene.dispose);
  return { scene, view: () => jobStoreOf(scene).get()!.view() };
}

export function noiseSheet(jobs: JobView) {
  const sheet = new THREE.DataTexture(new Uint8Array(4 * 4 * 4), 4, 4);
  sheet.needsUpdate = true;
  const trace = jobs.create('noise-texture-2d', {})!;
  const request = jobs.interest();
  request.start(trace);
  trace.start('sync', 0);
  trace.execute();
  trace.finish('success', { levels: [sheet.image] });
  trace.apply(() => sheet);
  request.delivered(sheet);
  const drop = jobs.hold(sheet)!;
  request.release();
  return { sheet, drop };
}
