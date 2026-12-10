import type * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { warnWithoutFloatColour } from './floatColourWarning.js';

const renderer = (drawsFloatColour: boolean) =>
  ({ extensions: { has: () => drawsFloatColour } }) as unknown as THREE.WebGLRenderer;

afterEach(() => vi.restoreAllMocks());

describe('warnWithoutFloatColour', () => {
  it('warns once a renderer that cannot draw float colour', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const gl = renderer(false);
    warnWithoutFloatColour(gl, 'shadows');
    warnWithoutFloatColour(gl, 'shadows');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('warns once for each effect the renderer cannot draw', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const gl = renderer(false);
    warnWithoutFloatColour(gl, 'shadows');
    warnWithoutFloatColour(gl, 'sdf');
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('does not warn a renderer that draws float colour', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    warnWithoutFloatColour(renderer(true), 'sdf');
    expect(warn).not.toHaveBeenCalled();
  });
});
