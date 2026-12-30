import * as THREE from 'three';
import { beforeEach, expect, it, vi } from 'vitest';
import { builtProgram, generatedMaterialProgram } from '../generatedShader.testkit.js';
import { isPassMesh } from '../pipeline/passReplay.js';
import { drawCompute } from '../template/compute/drawCompute.js';
import { drawDepthCopy, drawMipmap, drawWholeFrame } from './imageCopy.js';
import { copyLastFrame } from './lastFrame/copyLastFrame.js';
import { LastFrameBuffers } from './lastFrame/lastFrameBuffers.js';

vi.mock('../template/compute/drawCompute.js', () => ({ drawCompute: vi.fn() }));

beforeEach(() => {
  vi.mocked(drawCompute).mockClear();
});

it('uses one depth program across full and partial frames and returns to a replayable triangle', () => {
  const renderer = {} as THREE.WebGLRenderer;
  const depth = new THREE.DepthTexture(16, 16);
  const target = new THREE.WebGLRenderTarget(16, 16);
  const region = new THREE.Box2(new THREE.Vector2(4, 2), new THREE.Vector2(12, 8));
  const calls = vi.mocked(drawCompute).mock.calls;
  drawDepthCopy(renderer, depth, target);
  const mesh = calls[0]![1].mesh;
  const material = mesh.material;
  const { uniforms } = builtProgram(material);
  const version = material.version;
  expect(isPassMesh(mesh)).toBe(true);
  drawDepthCopy(renderer, depth, target, [region]);
  expect(calls[1]![1].mesh.material).toBe(material);
  expect(material.version).toBe(version);
  expect(isPassMesh(calls[1]![1].mesh)).toBe(false);
  expect(calls[1]![1].mesh.geometry.drawRange.count).toBe(6);
  const clip = new THREE.Vector4(-0.5, -0.75, 0.5, 0);
  const regionUniform = uniforms.vertex.find(
    ({ node }) => 'value' in node && node.value instanceof THREE.Vector4 && node.value.equals(clip)
  );
  expect(regionUniform).toBeDefined();
  drawDepthCopy(renderer, depth, target);
  expect(calls).toHaveLength(3);
  expect(calls[2]![1].mesh.material).toBe(material);
  expect(material.version).toBe(version);
  expect(isPassMesh(calls[2]![1].mesh)).toBe(true);
  expect(regionUniform?.node).not.toMatchObject({ value: clip });
  target.dispose();
  depth.dispose();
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
