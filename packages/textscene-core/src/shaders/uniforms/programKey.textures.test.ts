import * as THREE from 'three';
import { float, vec2, vec3, vec4 } from 'three/tsl';
import { NodeMaterial, type Node, type TextureNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { transpileCanvasItem } from '../canvas/transpileCanvas.js';
import { oneBackendBuilds } from '../generatedShader.testkit.js';
import { builtInCall } from '../language/emitBuiltIn.js';
import { instruction } from '../language/instructions.js';
import type { TextureKind } from '../language/types.js';
import { disposeSpatial, transpileSpatial } from '../spatial/transpileSpatial.js';
import { textureKeyOf } from './programKey.js';
import { samplerNodeOf } from './samplerNodes.js';
import { GODOT_FORMAT } from './srgbView.js';

type Kind = TextureKind | 'compare';

const coordinates = {
  flat: ['sampler2D', 'vec2', vec2(0.25)],
  layers: ['sampler2DArray', 'vec3', vec3(0.25)],
  cube: ['samplerCube', 'vec3', vec3(0.25)],
  cubes: ['samplerCubeArray', 'vec4', vec4(0.25)],
  volume: ['sampler3D', 'vec3', vec3(0.25)],
} as const;

function sample(kind: Kind, sampler: TextureNode): Node {
  if (kind === 'compare')
    return sampler.sample(vec2(0.25) as never).compare(float(0.5) as never) as unknown as Node;
  const [type, coordinate, uv] = coordinates[kind];
  return builtInCall('texture', instruction(`texture(${type},${coordinate})`)!, [
    sampler,
    uv as unknown as Node,
  ]);
}

function generated(kind: Kind, value: THREE.Texture, build: ReturnType<typeof oneBackendBuilds>) {
  const sampler = samplerNodeOf(kind === 'compare' ? 'sampler2DShadow' : coordinates[kind][0], value);
  const material = new NodeMaterial();
  material.fragmentNode = vec4(sample(kind, sampler) as never) as unknown as Node;
  const key = textureKeyOf(sampler);
  const program = build(material);
  material.dispose();
  return { key, program };
}

function volume(format: THREE.PixelFormat, luminance = false) {
  const value = new THREE.Data3DTexture();
  value.format = format;
  if (luminance) value.userData[GODOT_FORMAT] = 'Lum8';
  return value;
}

function integer(type: typeof THREE.IntType | typeof THREE.UnsignedIntType) {
  return new THREE.DataTexture(null, 1, 1, THREE.RGBAIntegerFormat, type);
}

function compared() {
  const depth = new THREE.DepthTexture(1, 1);
  depth.compareFunction = THREE.LessEqualCompare;
  return depth;
}

function video(colorSpace: THREE.ColorSpace) {
  const value = new THREE.VideoTexture(document.createElement('video'));
  value.colorSpace = colorSpace;
  return value;
}

const images: Record<TextureKind, () => THREE.Texture> = {
  flat: () => new THREE.DataTexture(),
  layers: () => new THREE.DataArrayTexture(null, 4, 4, 2),
  cubes: () => new THREE.DataArrayTexture(null, 4, 4, 6),
  cube: () => new THREE.CubeTexture(),
  volume: () => new THREE.Data3DTexture(),
};

const filters = {
  nearest: [THREE.NearestFilter, THREE.NearestFilter],
  linear: [THREE.LinearFilter, THREE.LinearFilter],
  nearestMipNearest: [THREE.NearestFilter, THREE.NearestMipmapNearestFilter],
  linearMipNearest: [THREE.LinearFilter, THREE.LinearMipmapNearestFilter],
  nearestMipLinear: [THREE.NearestFilter, THREE.NearestMipmapLinearFilter],
  linearMipLinear: [THREE.LinearFilter, THREE.LinearMipmapLinearFilter],
} as const;

function filtered(kind: TextureKind, [mag, min]: (typeof filters)[keyof typeof filters]) {
  const value = images[kind]();
  value.generateMipmaps = true;
  value.magFilter = mag;
  value.minFilter = min;
  return value;
}

const cases: [string, Kind, THREE.Texture, Kind, THREE.Texture, boolean][] = [
  [
    'byte and half float',
    'flat',
    images.flat(),
    'flat',
    new THREE.DataTexture(null, 1, 1, THREE.RGBAFormat, THREE.HalfFloatType),
    false,
  ],
  [
    'byte and float',
    'flat',
    images.flat(),
    'flat',
    new THREE.DataTexture(null, 1, 1, THREE.RGBAFormat, THREE.FloatType),
    false,
  ],
  ['normalised and integer', 'flat', images.flat(), 'flat', integer(THREE.IntType), true],
  ['signed and unsigned', 'flat', integer(THREE.IntType), 'flat', integer(THREE.UnsignedIntType), true],
  ['one and two channels', 'volume', volume(THREE.RedFormat), 'volume', volume(THREE.RGFormat), true],
  ['two and four channels', 'volume', volume(THREE.RGFormat), 'volume', volume(THREE.RGBAFormat), true],
  ['red and luminance', 'volume', volume(THREE.RedFormat), 'volume', volume(THREE.RedFormat, true), true],
  [
    'sRGB view',
    'flat',
    images.flat(),
    'flat',
    Object.assign(images.flat(), { colorSpace: THREE.SRGBColorSpace }),
    false,
  ],
  ['video colour conversion', 'flat', video(THREE.NoColorSpace), 'flat', video(THREE.SRGBColorSpace), true],
  ['2D and depth', 'flat', images.flat(), 'flat', new THREE.DepthTexture(1, 1), true],
  ['depth comparison', 'compare', new THREE.DepthTexture(1, 1), 'compare', compared(), true],
  ['2D and array', 'flat', images.flat(), 'flat', new THREE.Texture({ width: 4, height: 4, depth: 2 }), true],
  ['2D and data array', 'flat', images.flat(), 'flat', images.layers(), true],
  [
    '2D and compressed array',
    'flat',
    images.flat(),
    'flat',
    new THREE.CompressedArrayTexture([], 4, 4, 2, THREE.RGBA_S3TC_DXT1_Format),
    true,
  ],
  ['2D and cube', 'flat', images.flat(), 'cube', images.cube(), true],
  ['2D and volume', 'flat', images.flat(), 'volume', images.volume(), true],
];
for (const kind of Object.keys(images) as TextureKind[]) {
  for (const [name, filter] of Object.entries(filters)) {
    const changed = kind === 'cubes' && name !== 'nearest' && name !== 'nearestMipNearest';
    cases.push([
      `${kind} with filter ${name}`,
      kind,
      filtered(kind, filters.nearest),
      kind,
      filtered(kind, filter),
      changed,
    ]);
  }
}

describe('the WebGL texture key', () => {
  it.each(cases)(
    'changes exactly with the generated code for %s',
    (_, firstKind, first, nextKind, next, changed) => {
      const build = oneBackendBuilds();
      const before = generated(firstKind, first, build);
      const after = generated(nextKind, next, build);
      expect(
        before.program.fragment !== after.program.fragment || before.program.vertex !== after.program.vertex
      ).toBe(changed);
      expect(before.key !== after.key).toBe(changed);
    }
  );

  it('keys the cube array filter before building either material of the same shader', () => {
    const source = `shader_type spatial;
      render_mode unshaded;
      uniform samplerCubeArray sky;
      void fragment() { ALBEDO = texture(sky, vec4(UV, 1., 0.)).rgb; }`;
    const nearest = transpileSpatial(source);
    const linear = transpileSpatial(source);
    nearest.parameters.get('sky')!.textureNodes![0]!.value = filtered('cubes', filters.nearest);
    linear.parameters.get('sky')!.textureNodes![0]!.value = filtered('cubes', filters.linear);
    expect(nearest.material.customProgramCacheKey()).not.toBe(linear.material.customProgramCacheKey());
    const build = oneBackendBuilds();
    expect(build(nearest.material).fragment).not.toBe(build(linear.material).fragment);
    disposeSpatial(nearest);
    disposeSpatial(linear);
  });

  it.each(['sampler2D', 'usampler2D'])('accounts for the %s read of a depth texture', (type) => {
    const source = `shader_type spatial;
      render_mode unshaded;
      uniform ${type} image;
      void fragment() { ALBEDO = vec3(float(texture(image, UV).r)); }`;
    const first = transpileSpatial(source);
    const next = transpileSpatial(source);
    first.parameters.get('image')!.set(new THREE.DepthTexture(1, 1, THREE.UnsignedIntType));
    next.parameters.get('image')!.set(new THREE.DepthTexture(1, 1, THREE.FloatType));
    const keyChanged = first.material.customProgramCacheKey() !== next.material.customProgramCacheKey();
    const build = oneBackendBuilds();
    const changed = build(first.material).fragment !== build(next.material).fragment;
    expect(changed).toBe(type === 'usampler2D');
    expect(keyChanged).toBe(changed);
    disposeSpatial(first);
    disposeSpatial(next);
  });

  it('requests another program when a live user sampler changes its component kind or channel count', () => {
    const spatial = transpileSpatial(`shader_type spatial;
      render_mode unshaded;
      uniform sampler2D image;
      void fragment() { ALBEDO = texture(image, UV).rgb; }`);
    const image = spatial.parameters.get('image')!;
    const { material } = spatial;
    const initial = material.version;
    const key = material.customProgramCacheKey();
    image.set(new THREE.DataTexture(null, 1, 1, THREE.RedFormat));
    expect(material.version).toBe(initial + 1);
    expect(material.customProgramCacheKey()).not.toBe(key);
    image.set(new THREE.DataTexture(null, 1, 1, THREE.RedFormat, THREE.HalfFloatType));
    expect(material.version).toBe(initial + 1);
    image.set(new THREE.DataTexture(null, 1, 1, THREE.RedIntegerFormat, THREE.IntType));
    expect(material.version).toBe(initial + 2);
    image.set(null);
    expect(material.version).toBe(initial + 3);
    expect(material.customProgramCacheKey()).toBe(key);
    disposeSpatial(spatial);
  });

  it.each(['spatial', 'canvas_item'])(
    'keeps one %s program when a user texture replaces the white default',
    (type) => {
      const sampler = 'uniform sampler2D image : source_color, filter_linear_mipmap;';
      const source = `shader_type ${type};\n${sampler}\n`;
      const spatial =
        type === 'spatial'
          ? transpileSpatial(source + 'void fragment() { ALBEDO = texture(image, UV).rgb; }')
          : null;
      const canvas = spatial
        ? null
        : transpileCanvasItem(source + 'void fragment() { COLOR = texture(image, UV); }');
      const material = spatial?.material ?? canvas!.draw('quad').material;
      const image = (spatial ?? canvas!).parameters.get('image')!;
      const build = oneBackendBuilds();
      const initial = material.customProgramCacheKey();
      const before = build(material);
      const version = material.version;
      const real = new THREE.DataTexture(new Uint8Array(64), 4, 4);
      real.generateMipmaps = true;
      image.set(real);
      expect(image.textureNodes![0]!.value.minFilter).toBe(THREE.LinearMipmapLinearFilter);
      expect(material.customProgramCacheKey()).toBe(initial);
      expect(material.version).toBe(version);
      expect(build(material)).toEqual(before);
      if (spatial) disposeSpatial(spatial);
      else {
        material.dispose();
        image.dispose!();
      }
    }
  );
});
