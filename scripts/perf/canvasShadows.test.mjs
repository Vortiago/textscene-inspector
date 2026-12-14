import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { TemplateShadows } from '../../packages/textscene-core/src/r3f/lighting2d/templateShadows.ts';
import { canvasShadows } from './canvasShadows.mjs';
import { canvasOptions } from './canvasWork.mjs';

function submissions(spec) {
  const pass = canvasShadows(THREE, TemplateShadows, spec);
  try {
    return Array.from({ length: 3 }, (_, frame) => {
      const hash = createHash('sha256');
      pass.step(frame);
      expect(pass.snapshot(hash)).toBeGreaterThan(0);
      return hash.digest('hex');
    });
  } finally {
    pass.dispose();
  }
}

it('observes every shadow redraw and repeats the same caster edits', () => {
  const [still, edited] = canvasOptions(['--case', 'shadowEdits', '--case', 'shadows']).workloads;
  const frames = submissions(edited);
  expect(new Set(submissions(still)).size).toBe(1);
  expect(new Set(frames).size).toBeGreaterThan(1);
  expect(submissions(edited)).toEqual(frames);
});

it('refuses a stale shadow atlas even when every row still exists', () => {
  const [spec] = canvasOptions(['--case', 'shadowEdits']).workloads;
  class Frozen extends TemplateShadows {
    draw(...args) {
      if (!this.rowOf(0)) super.draw(...args);
    }
  }
  const pass = canvasShadows(THREE, Frozen, spec);
  try {
    pass.step(1);
    expect(() => pass.snapshot(createHash('sha256'))).toThrow('redraw count');
  } finally {
    pass.dispose();
  }
});
