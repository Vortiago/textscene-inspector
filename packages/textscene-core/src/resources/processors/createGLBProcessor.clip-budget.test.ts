import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { fixturesDir } from '../../parser/testing/parserKit';
import { FileEventBus } from '../FileEventBus';
import { ResourceEventBus } from '../ResourceEventBus';
import { DependencyGraph } from '../dependencyGraph';
import { createGLBProcessor } from './createGLBProcessor';

// The fixture's 80 keys each need one time and two vectors, so exactly one model fits.
vi.mock('../formats/glb/clipSlices', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../formats/glb/clipSlices')>();
  return { ...actual, MAX_BAKED_FLOATS: 560 };
});

vi.mock('../resourceProcessorTypes', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../resourceProcessorTypes')>();
  return { ...actual, DEFAULT_MAX_ENTRIES: 1 };
});

const fixture = join(fixturesDir(), 'unit-glb-animation-slices.gltf');
const asset = new Uint8Array(readFileSync(fixture)).buffer;
const sidecar = readFileSync(fixture + '.import', 'utf8');
const first = 'res://first.gltf';
const second = 'res://second.gltf';

function preview() {
  const files = new FileEventBus({
    loadResource: vi.fn(async (path: string) => (path.endsWith('.import') ? sidecar : asset)),
  });
  const events = new ResourceEventBus();
  const processor = createGLBProcessor(files, events, new DependencyGraph());
  async function load(path: string) {
    const loaded = events.once<THREE.Object3D>('glb', 'loaded', path, 5000);
    processor.request(path);
    return loaded;
  }
  return { processor, load };
}

describe('shared preview clip budget', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('samples just one concurrent model and keeps the other mesh and source clip', async () => {
    const { load } = preview();
    const evaluate = vi.spyOn(THREE.Interpolant.prototype, 'evaluate');
    const warn = vi.spyOn(logger, 'warn');
    const models = await Promise.all([load(first), load(second)]);
    expect(models.map((model) => model.animations.length).sort()).toEqual([1, 4]);
    const original = models.find((model) => model.animations.length === 1)!;
    expect(original.animations[0]!.name).toBe('move');
    expect(original.getObjectByName('Box')).toBeInstanceOf(THREE.Mesh);
    expect(evaluate).toHaveBeenCalledTimes(160);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/gltf.*uncut.*560/));
  });

  it('holds a cleared template until its last pin is released', async () => {
    const { processor, load } = preview();
    processor.pin(first);
    expect((await load(first)).animations).toHaveLength(4);
    processor.clearCache(first);
    expect((await load(second)).animations).toHaveLength(1);
    processor.unpin(first);
    processor.release(second);
    expect((await load(second)).animations).toHaveLength(4);
  });

  it('isolates previews and releases a template on a full clear', async () => {
    const { processor, load } = preview();
    expect((await load(first)).animations).toHaveLength(4);
    expect((await preview().load(first)).animations).toHaveLength(4);
    processor.clearCache();
    expect((await load(second)).animations).toHaveLength(4);
  });

  it('returns the allowance when a new cache entry evicts its owner', async () => {
    const { processor, load } = preview();
    expect((await load(first)).animations).toHaveLength(4);
    expect((await load(second)).animations).toHaveLength(1);
    expect(processor.isCached(first)).toBe(false);
    expect((await load(first)).animations).toHaveLength(4);
  });

  it('returns the allowance when sampling fails', async () => {
    const { load } = preview();
    vi.spyOn(THREE.Interpolant.prototype, 'evaluate').mockImplementationOnce(() => {
      throw new Error('sampling failed');
    });
    await expect(load(first)).rejects.toThrow('sampling failed');
    expect((await load(second)).animations).toHaveLength(4);
  });

  it('releases the reservation when a stale load completes', async () => {
    const { processor, load } = preview();
    const disposed = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const evaluate = THREE.Interpolant.prototype.evaluate;
    vi.spyOn(THREE.Interpolant.prototype, 'evaluate').mockImplementationOnce(function (
      this: THREE.Interpolant,
      t
    ) {
      processor.clearCache(first);
      return evaluate.call(this, t);
    });
    await expect(load(first)).rejects.toThrow();
    await vi.waitFor(() => expect(disposed).toHaveBeenCalled());
    expect(processor.isCached(first)).toBe(false);
    expect((await load(second)).animations).toHaveLength(4);
  });
});
