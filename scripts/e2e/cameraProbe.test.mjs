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

  function installed({ hasDocument = true } = {}) {
    const prototype = {
      UNIFORM_BUFFER: 0x8a11,
      UNIFORM_BUFFER_BINDING: 0x8a28,
      bufferData() {},
      bufferSubData() {},
      getParameter(key) {
        return key === this.UNIFORM_BUFFER_BINDING ? this.bound : null;
      },
    };
    vi.stubGlobal('WebGL2RenderingContext', { prototype });
    vi.stubGlobal('document', hasDocument ? { querySelectorAll: () => [CANVAS] } : undefined);
    vi.stubGlobal('window', hasDocument ? {} : undefined);
    installViewMatrixProbe();
    const context = Object.assign(Object.create(prototype), { canvas: CANVAS, bound: {} });
    const allocate = (bytes) => context.bufferData(prototype.UNIFORM_BUFFER, bytes, 0x88e8);
    const write = (dst, block, ...range) =>
      context.bufferSubData(prototype.UNIFORM_BUFFER, dst, block, ...range);
    const upload = (block) => {
      allocate(block.byteLength);
      write(0, block, 0, block.length);
    };
    return { context, allocate, write, upload };
  }

  afterEach(() => vi.unstubAllGlobals());

  it("reads the camera's view matrix from the main pass's scene data", () => {
    installed().upload(sceneData([CANVAS.width, CANVAS.height]));
    expect(globalThis.window.__tscnReadViewMatrix()).toMatchObject({ matrix: VIEW, updates: 1 });
  });

  it("reads a render worker's view from the canvas it saw last, as a worker lists no canvas", () => {
    installed({ hasDocument: false }).upload(sceneData([CANVAS.width, CANVAS.height]));
    expect(globalThis.__tscnReadViewMatrix()).toMatchObject({ matrix: VIEW, updates: 1 });
  });

  it('ignores the scene data of a pass whose viewport is not the canvas', () => {
    installed().upload(sceneData([4096, 4096]));
    expect(globalThis.window.__tscnReadViewMatrix()).toBeNull();
  });

  it('tracks the rows of a moved camera when its projection and viewport stay put', () => {
    const { upload, write } = installed();
    const block = sceneData([CANVAS.width, CANVAS.height]);
    upload(block);
    const data = new Float32Array(block.buffer);
    data[35] = 8;
    data[39] = 9;
    write(35 * 4, block, 35, 1);
    const matrix = [...VIEW];
    matrix[14] = -8;
    expect(globalThis.window.__tscnReadViewMatrix()).toMatchObject({ matrix, updates: 2 });
  });

  it('uses the offset of a byte view and a zero length through its end', () => {
    const { upload, write } = installed();
    upload(sceneData([CANVAS.width, CANVAS.height]));
    const row = new Float32Array([10, 20, 30, 40]);
    write(39 * 4, new Uint8Array(row.buffer, 4, 8), 4, 0);
    const matrix = [...VIEW];
    matrix[13] = -30;
    expect(globalThis.window.__tscnReadViewMatrix()).toMatchObject({ matrix, updates: 2 });
  });

  it('keeps main and offscreen buffers separate and forgets old bytes on reallocation', () => {
    const { context, allocate, upload, write } = installed();
    const main = context.bound;
    const block = sceneData([CANVAS.width, CANVAS.height]);
    upload(block);
    context.bound = {};
    upload(sceneData([4096, 4096]));
    write(35 * 4, new Float32Array([42]));
    context.bound = main;
    write(39 * 4, new Float32Array([6]));
    allocate(block.byteLength);
    write(35 * 4, new Float32Array([99]));
    const matrix = [...VIEW];
    matrix[13] = -6;
    expect(globalThis.window.__tscnReadViewMatrix()).toMatchObject({ matrix, updates: 2 });
  });

  it('does not read a camera or viewport beyond a short first write', () => {
    const { allocate, write } = installed();
    const block = sceneData([CANVAS.width, CANVAS.height]);
    allocate(block.byteLength);
    write(0, block, 0, 32);
    expect(globalThis.window.__tscnReadViewMatrix()).toBeNull();
    write(32 * 4, block, 32);
    expect(globalThis.window.__tscnReadViewMatrix()).toMatchObject({ matrix: VIEW, updates: 1 });
  });
});
