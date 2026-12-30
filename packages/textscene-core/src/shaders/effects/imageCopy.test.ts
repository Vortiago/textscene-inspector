import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import { generatedMaterialProgram } from '../generatedShader.testkit.js';
import { drawCompute } from '../template/compute/drawCompute.js';
import { drawDepthCopy, drawMipmap, drawWholeFrame } from './imageCopy.js';
import { copyLastFrame } from './lastFrame/copyLastFrame.js';
import { LastFrameBuffers } from './lastFrame/lastFrameBuffers.js';

vi.mock('../template/compute/drawCompute.js', () => ({ drawCompute: vi.fn() }));

beforeEach(() => {
  vi.mocked(drawCompute).mockClear();
});

it.each([
  ['depth', drawDepthCopy, 'MODE_SIMPLE_COPY_DEPTH'],
  ['mipmap', drawMipmap, 'MODE_MIPMAP'],
  ['whole frame', drawWholeFrame, 'MODE_SIMPLE_COPY'],
] as const)(
  'copies %s with one triangle and follows the source and dimensions after a resize',
  (_name, copy, mode) => {
    const renderer = {} as THREE.WebGLRenderer;
    const target = new THREE.WebGLRenderTarget(1719, 1263);
    const first = new THREE.Texture();
    copy(renderer, first, target);
    const calls = vi.mocked(drawCompute).mock.calls;
    expect(calls).toHaveLength(1);
    const [, draw, values] = calls[0]!;
    const { vertex } = generatedMaterialProgram(draw.mesh.material);
    expect(vertex).not.toMatch(/\bin\s+(?:(?:highp|mediump|lowp)\s+)?\w+\s+\w+\s*;/);
    expect(draw).toMatchObject({ target: { kind: 'image' } });
    expect(draw.mesh.geometry.getAttribute('position').count).toBe(3);
    expect(draw.mesh.name).toBe('effects/copy.glsl');
    expect(draw.mesh.material.name).toBe(mode + ' pass 1');
    expect(values.source_color).toBe(first);
    expect(values['params.section']).toEqual(new THREE.Vector4(0, 0, 1719, 1263));
    expect(values.gl_NumWorkGroups).toEqual(new THREE.Vector3(215, 158, 1));
    const next = new THREE.Texture();
    target.setSize(13, 5);
    copy(renderer, next, target);
    expect(calls).toHaveLength(2);
    const [, again, current, destination] = calls[1]!;
    expect(again).toBe(draw);
    expect(destination).toBe(target);
    expect(current.source_color).toBe(next);
    expect(current['params.section']).toEqual(new THREE.Vector4(0, 0, 13, 5));
    expect(current.gl_NumWorkGroups).toEqual(new THREE.Vector3(2, 1, 1));
  }
);

it.each([true, false])(
  'uses the current frame for the base and each previous level for the next, halved %s',
  (halved) => {
    const gl = {} as THREE.WebGLRenderer;
    const buffers = new LastFrameBuffers({ width: 7, height: 4, levels: 3 });
    const frame = new THREE.WebGLRenderTarget(halved ? 15 : 7, halved ? 9 : 4).texture;
    copyLastFrame(gl, buffers, frame);
    const calls = vi.mocked(drawCompute).mock.calls;
    expect(calls.map(([, draw]) => draw.mesh.material.name)).toEqual([
      halved ? 'MODE_MIPMAP pass 1' : 'MODE_SIMPLE_COPY pass 1',
      'MODE_MIPMAP pass 1',
      'MODE_MIPMAP pass 1',
    ]);
    for (let i = 0; i < buffers.levels.length; i++) {
      expect(calls[i]![2].source_color).toBe(i === 0 ? frame : buffers.levels[i - 1]!.texture);
      expect(calls[i]![3]).toBe(buffers.levels[i]);
    }
  }
);
