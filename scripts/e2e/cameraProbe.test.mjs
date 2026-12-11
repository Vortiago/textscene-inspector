import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatMatrix, installViewMatrixProbe, matricesClose, matricesEqual } from './cameraProbe.mjs';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const TRANSLATED = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 0, 0, 1];

describe('matricesEqual', () => {
  it('is true for two clones of the same 16 values', () => {
    expect(matricesEqual(IDENTITY, [...IDENTITY])).toBe(true);
  });

  it('is false when one value differs (the camera moved)', () => {
    expect(matricesEqual(IDENTITY, TRANSLATED)).toBe(false);
  });

  it('is false when either side is not a captured matrix (probe never fired)', () => {
    expect(matricesEqual(null, IDENTITY)).toBe(false);
    expect(matricesEqual(IDENTITY, null)).toBe(false);
    expect(matricesEqual(undefined, undefined)).toBe(false);
  });

  it('is false for the wrong length (a corrupt or partial capture)', () => {
    expect(matricesEqual(IDENTITY.slice(0, 15), IDENTITY.slice(0, 15))).toBe(false);
    expect(matricesEqual(IDENTITY, [...IDENTITY, 1])).toBe(false);
  });

  it('distinguishes 0 from -0 (Object.is, not ==)', () => {
    const withNegativeZero = [...IDENTITY];
    withNegativeZero[0] = -0;
    expect(matricesEqual(IDENTITY, withNegativeZero)).toBe(false);
  });
});

describe('formatMatrix', () => {
  it('renders 16 fixed-precision values', () => {
    const formatted = formatMatrix(IDENTITY);
    expect(formatted).toBe(
      '[1.000000, 0.000000, 0.000000, 0.000000, 0.000000, 1.000000, 0.000000, 0.000000, ' +
        '0.000000, 0.000000, 1.000000, 0.000000, 0.000000, 0.000000, 0.000000, 1.000000]'
    );
  });

  it('falls back to String() for a non-array (a null capture)', () => {
    expect(formatMatrix(null)).toBe('null');
  });
});

describe('matricesClose', () => {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

  it('accepts a difference inside the tolerance', () => {
    expect(
      matricesClose(
        identity,
        identity.map((value) => value + 1e-7),
        1e-5
      )
    ).toBe(true);
  });

  it('refuses a difference past the tolerance', () => {
    expect(
      matricesClose(
        identity,
        identity.map((value) => value + 1e-3),
        1e-5
      )
    ).toBe(false);
  });

  it('refuses an array that is not a 4x4 matrix', () => {
    expect(matricesClose(identity.slice(0, 15), identity.slice(0, 15), 1e-5)).toBe(false);
  });
});

describe('installViewMatrixProbe', () => {
  const CANVAS = { width: 631, height: 676 };
  // A camera at (1, 2, 3), turned a quarter about Y: the rows of its world transform.
  const WORLD_ROWS = [0, 0, 1, 1, 0, 1, 0, 2, -1, 0, 0, 3];
  const VIEW = [0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 3, -2, -1, 1];
  const PROJECTION = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, -1, -1, 0, 0, -0.1, 0];
  const INVERSE_PROJECTION = [0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0, -10, 0, 0, -1, 10];

  function sceneData(viewport) {
    const floats = new Float32Array(160);
    floats.set(PROJECTION, 0);
    floats.set(INVERSE_PROJECTION, 16);
    floats.set(WORLD_ROWS, 32);
    floats.set(viewport, 152);
    return new Uint32Array(floats.buffer);
  }

  function installed() {
    const prototype = { UNIFORM_BUFFER: 0x8a11, bufferSubData() {} };
    vi.stubGlobal('WebGL2RenderingContext', { prototype });
    vi.stubGlobal('document', { querySelectorAll: () => [CANVAS] });
    vi.stubGlobal('window', {});
    installViewMatrixProbe();
    const context = Object.assign(Object.create(prototype), { canvas: CANVAS });
    return (block) => context.bufferSubData(prototype.UNIFORM_BUFFER, 0, block, 0, block.length);
  }

  afterEach(() => vi.unstubAllGlobals());

  it("reads the camera's view matrix from the main pass's scene data", () => {
    installed()(sceneData([CANVAS.width, CANVAS.height]));
    expect(globalThis.window.__tscnReadViewMatrix()).toMatchObject({ matrix: VIEW, updates: 1 });
  });

  it('ignores the scene data of a pass whose viewport is not the canvas', () => {
    installed()(sceneData([4096, 4096]));
    expect(globalThis.window.__tscnReadViewMatrix()).toBeNull();
  });
});
