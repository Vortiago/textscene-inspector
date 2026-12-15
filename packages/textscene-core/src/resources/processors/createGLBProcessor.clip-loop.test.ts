/**
 * The GLB processor gives each embedded clip the name and loop mode Godot's importer gives it:
 * the glTF name rule, the name suffix rule and the sidecar's `_subresources.animations`
 * (`resource_importer_scene.cpp:745-755`, `:1335-1347`; `gltf_document.cpp:3752-3753`).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fixturesDir } from '../../parser/testing/parserKit';
import { describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import * as THREE from 'three';
import { FileEventBus } from '../FileEventBus';
import { ResourceEventBus } from '../ResourceEventBus';
import { createGLBProcessor } from './createGLBProcessor';
import { DependencyGraph } from '../dependencyGraph';
import { AnimationLoopMode } from '../../godot/scene/animation';
import { sliceClip } from '../formats/glb/testing/sliceClip';
import { importedLoopMode } from '../formats/glb/importedLoopMode';

const GLTF_PATH = 'res://player/player.gltf';

/** One node moved by every clip: its time input (2 keys) and translation output are shared. */
function animatedGltf(clipNames: (string | undefined)[], cubic = false): ArrayBuffer {
  const data = new Float32Array(
    cubic ? [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0] : [0, 1, 0, 0, 0, 1, 0, 0]
  );
  const base64 = Buffer.from(data.buffer).toString('base64');
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Mover' }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] },
      { bufferView: 1, componentType: 5126, count: cubic ? 6 : 2, type: 'VEC3' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 8 },
      { buffer: 0, byteOffset: 8, byteLength: data.byteLength - 8 },
    ],
    buffers: [{ byteLength: data.byteLength, uri: `data:application/octet-stream;base64,${base64}` }],
    animations: clipNames.map((name) => ({
      name,
      samplers: [{ input: 0, output: 1, interpolation: cubic ? 'CUBICSPLINE' : 'LINEAR' }],
      channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
    })),
  };
  return new TextEncoder().encode(JSON.stringify(gltf)).buffer as ArrayBuffer;
}

function sidecar(params: string): string {
  return `[remap]\n\nimporter="scene"\n\n[params]\n\n${params}\n`;
}

function clipEntry(name: string, loopMode: number): string {
  return `"${name}": {\n"settings/loop_mode": ${loopMode}\n}`;
}

async function loadClips(asset: ArrayBuffer, sidecarText?: string): Promise<THREE.AnimationClip[]> {
  const fileEventBus = new FileEventBus({
    loadResource: vi.fn(async (path: string) =>
      path === GLTF_PATH ? asset : path === `${GLTF_PATH}.import` ? (sidecarText ?? null) : null
    ),
  });
  const eventBus = new ResourceEventBus();
  const processor = createGLBProcessor(fileEventBus, eventBus, new DependencyGraph());
  const loaded = eventBus.once<THREE.Object3D>('glb', 'loaded', GLTF_PATH, 5000);
  processor.request(GLTF_PATH);
  const root = await loaded;
  return root.animations;
}

async function importClips(clipNames: string[], sidecarText?: string): Promise<Map<string, number>> {
  const clips = await loadClips(animatedGltf(clipNames), sidecarText);
  return new Map(clips.map((clip) => [clip.name, importedLoopMode(clip)]));
}

describe('createGLBProcessor — clip loop modes', () => {
  it('imports a clip with no loop word as LOOP_NONE', async () => {
    expect([...(await importClips(['walk']))]).toEqual([['walk', AnimationLoopMode.NONE]]);
  });

  it("names a clip as Godot's importer stores it, which has no dot", async () => {
    expect([...(await importClips(['idle_root.001']))]).toEqual([['idle_root_001', AnimationLoopMode.NONE]]);
  });

  it('loops a clip the glTF names loop and strips the suffix, as the importer does', async () => {
    expect([...(await importClips(['Walk_Loop', 'loopRun']))]).toEqual([
      ['Walk', AnimationLoopMode.LINEAR],
      ['loopRun', AnimationLoopMode.LINEAR],
    ]);
  });

  it('keeps a suffixed name when the sidecar turns name suffixes off', async () => {
    const text = sidecar('nodes/use_name_suffixes=false');
    expect([...(await importClips(['Walk_Loop'], text))]).toEqual([['Walk_Loop', AnimationLoopMode.LINEAR]]);
  });

  it("takes the mode of the sidecar's entry under the clip's final name", async () => {
    const text = sidecar(
      `_subresources={\n"animations": {\n${clipEntry('Walk', AnimationLoopMode.PINGPONG)}\n}\n}`
    );
    expect([...(await importClips(['Walk_Loop'], text))]).toEqual([['Walk', AnimationLoopMode.PINGPONG]]);
  });

  it('lets a sidecar entry without a loop mode make a looping name LOOP_NONE', async () => {
    const text = sidecar(
      'nodes/use_name_suffixes=false\n_subresources={\n"animations": {\n"loopRun": {}\n}\n}'
    );
    expect([...(await importClips(['loopRun'], text))]).toEqual([['loopRun', AnimationLoopMode.NONE]]);
  });
});

describe('createGLBProcessor — animation slices', () => {
  function cuts(names: string[], clips: (string | undefined)[] = ['move'], cubic = false) {
    const move: Record<string, unknown> = { 'settings/loop_mode': 1, 'slices/amount': names.length };
    names.forEach((name, i) => {
      move[`slice_${i + 1}/name`] = name;
      move[`slice_${i + 1}/end_frame`] = 15 + i;
    });
    return loadClips(
      animatedGltf(clips, cubic),
      sidecar('_subresources=' + JSON.stringify({ animations: { move } }))
    );
  }

  it('replaces the suffixed source in place without inheriting its loop mode', async () => {
    const clips = await cuts(['first', 'mid'], ['idle', 'move_loop', 'jump']);
    expect(clips.map((clip) => clip.name)).toEqual(['idle', 'first', 'mid', 'jump']);
    expect(clips.map(importedLoopMode)).toEqual([0, 0, 0, 0]);
  });

  it('leaves the original keys and mode of a neighbouring uncut clip intact', async () => {
    const [, idle] = await cuts(['first'], ['move', 'idle_loop']);
    expect(idle!.name).toBe('idle');
    expect(importedLoopMode(idle!)).toBe(AnimationLoopMode.LINEAR);
    expect([...idle!.tracks[0]!.times]).toEqual([0, 1]);
  });

  it('keeps an unnamed clip distinct from an explicit loader fallback when cutting another clip', async () => {
    const clips = await cuts(['x'], [undefined, 'animation_0', 'move']);
    expect(clips.map((clip) => clip.name)).toEqual(['Animation', 'animation_0', 'x']);
  });

  it('removes a source even when all its slices are skipped', async () => {
    expect(await cuts(['', 'a/b'])).toEqual([]);
  });

  it('keeps a slice named after the source', async () => {
    const clips = await cuts(['move', '']);
    expect(clips.map((clip) => [clip.name, clip.duration])).toEqual([['move', 0.5]]);
  });

  it('replaces earlier slices and other source clips with the last slice of that name', async () => {
    const clips = await cuts(['idle', 'jump', 'idle'], ['idle', 'move', 'jump']);
    expect(clips.map((clip) => clip.name)).toEqual(['idle', 'jump']);
    expect(clips[0]!.duration).toBeCloseTo(17 / 30);
    expect(clips[1]!.duration).toBeCloseTo(16 / 30);
  });

  function slice(name: string, end: number) {
    return { 'slices/amount': 1, 'slice_1/name': name, 'slice_1/end_frame': end, 'slice_1/loop_mode': 2 };
  }

  function collide(animations: Record<string, unknown>) {
    return loadClips(animatedGltf(['b', 'a']), sidecar('_subresources=' + JSON.stringify({ animations })));
  }

  it('resolves collisions in sorted source name order even when glTF lists b first', async () => {
    const clips = await collide({ b: slice('x', 30), a: slice('x', 15) });
    expect(clips.map((clip) => [clip.name, clip.duration])).toEqual([['x', 1]]);
  });

  it('visits source names in Unicode code point order when cutting', async () => {
    const animations = { '😀': slice('x', 30), Ａ: slice('x', 15) };
    const clips = await loadClips(
      animatedGltf(['😀', 'Ａ']),
      sidecar('_subresources=' + JSON.stringify({ animations }))
    );
    expect(clips.map((clip) => [clip.name, clip.duration])).toEqual([['x', 1]]);
  });

  it.each([
    { sources: ['walk_loop', 'walk_cycle'], expected: ['walk_loop', 'x'] },
    { sources: ['walk_cycle', 'walk_loop'], expected: ['x', 'walk_loop'] },
  ])('assigns walk to walk_cycle before slicing $sources in place', async ({ sources, expected }) => {
    const animations = { walk: slice('x', 15) };
    const clips = await loadClips(
      animatedGltf(sources),
      sidecar('_subresources=' + JSON.stringify({ animations }))
    );
    expect(clips.map((clip) => clip.name)).toEqual(expected);
  });

  it('cuts the replacement held under the next source name', async () => {
    const clips = await collide({ b: slice('x', 30), a: slice('b', 15) });
    expect(clips.map((clip) => [clip.name, clip.duration])).toEqual([['x', 1]]);
    const track = clips[0]!.tracks[0]!;
    expect(track.times).toHaveLength(16);
    expect(track.values.at(-3)).toBe(0.5);
  });

  it.each([
    [undefined, 2],
    [{ 'settings/loop_mode': 1 }, 1],
  ] as const)('applies the next source loop setting %j only if present', async (b, expected) => {
    const clips = await collide({ a: slice('b', 15), b });
    expect(clips.map(importedLoopMode)).toEqual([expected]);
  });

  it('keeps the suffix when its stripped name is taken without any cuts', async () => {
    const clips = await loadClips(animatedGltf(['walk_loop', 'walk']));
    expect(clips.map((clip) => [clip.name, importedLoopMode(clip)])).toEqual([
      ['walk_loop', 1],
      ['walk', 0],
    ]);
  });

  it('keeps the suffix when its stripped name is taken alongside a cut', async () => {
    const clips = await cuts(['new'], ['walk', 'walk_loop', 'move']);
    expect(clips.map((clip) => [clip.name, importedLoopMode(clip)])).toEqual([
      ['walk', 0],
      ['walk_loop', 1],
      ['new', 0],
    ]);
  });

  it('keeps the source and warns before sampling when the combined cuts exceed the budget', async () => {
    const move = {
      ...slice('tiny', 1),
      'slices/amount': 2,
      'slice_2/name': 'large',
      'slice_2/end_frame': 8388606,
    };
    const text = sidecar('animation/fps=10000000\n_subresources=' + JSON.stringify({ animations: { move } }));
    const warn = vi.spyOn(logger, 'warn');
    const evaluate = vi.spyOn(THREE.Interpolant.prototype, 'evaluate');
    try {
      const clips = await loadClips(animatedGltf(['move']), text);
      expect(clips.map((clip) => clip.name)).toEqual(['move']);
      expect(evaluate).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(/move.*large.*0.*8388606.*10000000.*33554436.*33554432/)
      );
    } finally {
      warn.mockRestore();
      evaluate.mockRestore();
    }
  });

  it('samples a glTF cubic spline without storing the tangents in the slice', async () => {
    const clips = await cuts(['first'], ['move'], true);
    const track = clips[0]!.tracks[0]!;
    expect(track.getValueSize()).toBe(3);
    expect(track.getInterpolation()).toBe(THREE.InterpolateLinear);
    expect(track.values[9]).toBeCloseTo(0.028, 6);
    expect(track.values.at(-3)).toBeCloseTo(0.5, 6);
  });

  it('budgets the sampled values of cubic tracks without their in and out tangents', async () => {
    const clips = await loadClips(animatedGltf(['move'], true));
    const track = clips[0]!.tracks[0]!;
    const source = new THREE.AnimationClip(
      'long',
      240,
      Array.from({ length: 300 }, () => track)
    );
    const slice = { name: 'take', from: 0, to: 240, loopMode: 0 };
    // Stop at the first sample to exercise the size guard without allocating the whole bake.
    const started = new Error('sampling started');
    const evaluate = vi.spyOn(THREE.Interpolant.prototype, 'evaluate').mockImplementationOnce(() => {
      throw started;
    });
    try {
      expect(() => sliceClip(source, [slice], 60)).toThrow(started);
    } finally {
      evaluate.mockRestore();
    }
  });

  it('loads the fixture and applies its import sidecar', async () => {
    const path = join(fixturesDir(), 'unit-glb-animation-slices.gltf');
    const clips = await loadClips(
      new Uint8Array(readFileSync(path)).buffer,
      readFileSync(path + '.import', 'utf8')
    );
    expect(clips.map((clip) => clip.name)).toEqual(['first', 'mid', 'past', 'beyond']);
    expect(clips.map(importedLoopMode)).toEqual([1, 2, 0, 0]);
  });
});
