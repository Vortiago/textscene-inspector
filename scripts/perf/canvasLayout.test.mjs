import * as THREE from 'three';
import { expect, it } from 'vitest';
import { newGroupBounds, drawnBoxes } from '../../packages/textscene-core/src/r3f/canvasGroup/keyedScene.ts';
import { canvasLayout } from './canvasLayout.mjs';
import { canvasOptions } from './canvasWork.mjs';
import { createHash } from 'node:crypto';

it('checks that every layout refills its windows after the items move and hide', () => {
  const { workloads } = canvasOptions(['--case', 'single', '--case', 'nested', '--case', 'siblings']);
  expect(workloads.map((w) => w.depth)).toEqual([1, 1, 4]);
  for (const spec of workloads) {
    const layout = canvasLayout(THREE, { newGroupBounds, drawnBoxes }, spec, 8);
    const phase = (i) => {
      const hash = createHash('sha256');
      layout.step(i);
      expect(layout.snapshot(hash)).toBeGreaterThan(0);
      return hash.digest('hex');
    };
    const first = phase(0);
    expect(phase(7)).not.toEqual(first);
    expect(phase(8)).toEqual(first);
  }
});

it('rejects stale items before timing a group pass', () => {
  let initial;
  const scene = {
    newGroupBounds,
    drawnBoxes(bounds, frame) {
      initial ??= frame;
      drawnBoxes(bounds, initial);
    },
  };
  expect(() => canvasLayout(THREE, scene, { runs: 3, depth: 2, items: 80 }, 8)).toThrow(
    /canvas group item at phase 1/
  );
});
