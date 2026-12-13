import * as THREE from 'three';
import { expect, it } from 'vitest';
import * as sceneKeys from '../../packages/textscene-core/src/r3f/canvasGroup/keyedScene.ts';
import * as windows from '../../packages/textscene-core/src/r3f/canvasKeyWindow.ts';
import { canvasLayout, canvasSpans } from './canvasLayout.mjs';
import { canvasOptions } from './canvasWork.mjs';
import { createHash } from 'node:crypto';

it('checks camera layers across clipped draws and rejects a renderer that leaves items visible', () => {
  const { workloads } = canvasOptions(['--case', 'spans']);
  expect(workloads[0].spans).toBe(128);
  const spec = { spans: 8, items: 256 };
  const pass = canvasSpans(THREE, sceneKeys, windows, spec, 8);
  const digest = (frame) => {
    const hash = createHash('sha256');
    pass.step(frame);
    expect(pass.snapshot(hash)).toBeGreaterThan(0);
    return hash.digest('hex');
  };
  const start = digest(0);
  expect(digest(7)).not.toEqual(start);
  expect(digest(8)).toEqual(start);

  const unfiltered = { drawKeyedObjects: (_keys, _step, draw) => draw() };
  expect(() => canvasSpans(THREE, sceneKeys, unfiltered, spec, 8)).toThrow(/Wrong item/);
});

it('checks that every layout refills its windows after the items move and hide', () => {
  const { workloads } = canvasOptions(['--case', 'single', '--case', 'nested', '--case', 'siblings']);
  expect(workloads.map((w) => w.depth)).toEqual([1, 1, 4]);
  for (const spec of workloads) {
    const layout = canvasLayout(THREE, sceneKeys, spec, 8);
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
    newGroupBounds: sceneKeys.newGroupBounds,
    drawnBoxes(bounds, frame) {
      initial ??= frame;
      sceneKeys.drawnBoxes(bounds, initial);
    },
  };
  expect(() => canvasLayout(THREE, scene, { runs: 3, depth: 2, items: 80 }, 8)).toThrow(
    /canvas group item at phase 1/
  );
});
