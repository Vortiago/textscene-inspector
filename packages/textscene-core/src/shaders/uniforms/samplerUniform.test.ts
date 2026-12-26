import { describe, expect, it } from 'vitest';
import {
  CubeTexture,
  Data3DTexture,
  DataArrayTexture,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NearestFilter,
  NoColorSpace,
  RedFormat,
  RedIntegerFormat,
  RepeatWrapping,
  RGBAIntegerFormat,
  SRGBColorSpace,
  UnsignedIntType,
  type Texture,
} from 'three';
import { add, vec2, vec4 } from 'three/tsl';
import { NodeFrame, NodeMaterial, type Node, type TextureNode } from 'three/webgpu';
import { oneBackendBuilds } from '../generatedShader.testkit.js';
import { IntegerReadNode } from '../language/textureCalls.js';
import { CubeArrayReadNode } from '../language/cubeArray.js';
import { NIL } from '../../godot/variant/value/variant.js';
import { treeOf } from '../language/parsedTree.testkit.js';
import type { ArrayValue } from '../language/emitValue.js';
import { GODOT_SAMPLING } from './samplerState.js';
import { SAMPLER_DEFAULTS } from './samplerTextures.js';
import { SamplerBinding, boundSamplerTextures } from './samplerUniform.js';
import { markNoSrgbView } from './srgbView.js';
import { BoundNodeMaterial } from './boundMaterial.js';
import { recordGodotFormat } from '../../resources/textures/sourceColorSpace.js';
import { setup } from '../../resources/textures/animatedtexture/animatedTexture.testkit.js';

const bindingOf = (declaration: string, usesLinearColors = false) =>
  new SamplerBinding(treeOf(declaration).uniforms[0]!, {
    defaults: SAMPLER_DEFAULTS.spatial!,
    sampling: GODOT_SAMPLING,
    usesLinearColors,
  });

const textureOf = (binding: SamplerBinding): Texture => (binding.value as TextureNode).value;

const imageTexture = () => {
  const texture = new DataTexture(new Uint8Array(16), 2, 2);
  texture.flipY = true;
  return texture;
};

describe('SamplerBinding', () => {
  function checkSharedFilter(bindings: SamplerBinding[]) {
    const cubes = new DataArrayTexture(new Uint8Array(4 * 6), 1, 1, 6);
    for (const binding of bindings) binding.set(binding.textureNodes.length === 1 ? cubes : [cubes, cubes]);
    const material = new BoundNodeMaterial({
      parameters: bindings,
      source: { text: '', file: 'res://sky.gdshader' },
    });
    const samplers = bindings.flatMap((binding) => binding.textureNodes);
    const reads = samplers.map(
      (sampler) =>
        new CubeArrayReadNode(sampler, vec4(1, 0, 0, 0) as unknown as Node, {
          kind: 'explicit',
          level: vec4(0).x as unknown as Node,
        })
    );
    expect(samplers[1]!.value).toBe(samplers[0]!.value);
    const stages: BoundNodeMaterial[] = [];
    material.stageWith((drawn) => {
      stages.push(drawn);
      drawn.fragmentNode = add(reads[0] as never, reads[1] as never) as unknown as Node;
    });
    const copy = material.clone();
    const build = oneBackendBuilds();
    const first = build(material);
    const frame = new NodeFrame();
    const versions = () => [material.version, copy.version];
    // A material can combine notifications. Count the reports of each binding independently.
    const reports: SamplerBinding[] = [];
    for (const binding of bindings) binding.formatReaders.add(() => reports.push(binding));
    for (const filter of [LinearFilter, NearestFilter]) {
      const previous = versions();
      stages.length = 0;
      reports.length = 0;
      samplers[0]!.value.magFilter = filter;
      for (const drawn of [material, copy]) {
        frame.material = drawn;
        for (const read of reads) read.update(frame);
      }
      expect(reports).toHaveLength(bindings.length);
      for (const binding of bindings) expect(reports).toContain(binding);
      expect(versions()).toEqual(previous.map((value) => value + 1));
      material.customProgramCacheKey();
      copy.customProgramCacheKey();
      expect(stages).toHaveLength(2);
      expect(stages[0]).toBe(material);
      expect(stages[1]).toBe(copy);
      expect(build(material).fragment === first.fragment).toBe(filter === NearestFilter);
    }
    material.dispose();
    copy.dispose();
    for (const binding of bindings) binding.dispose();
    cubes.dispose();
  }

  it('reports a shared cube filter change and its reversal to each material once', () => {
    checkSharedFilter([bindingOf('uniform samplerCubeArray sky[2] : filter_nearest;')]);
  });

  it('emits one stage per material when two uniforms share a changed cube array', () => {
    checkSharedFilter([
      bindingOf('uniform samplerCubeArray sky : filter_nearest;'),
      bindingOf('uniform samplerCubeArray night : filter_nearest;'),
    ]);
  });

  it('compares a rebind with the last reported filter when mipmaps arrive between draws', () => {
    const binding = bindingOf('uniform samplerCubeArray sky : filter_linear_mipmap;');
    const material = new BoundNodeMaterial({
      parameters: [binding],
      source: { text: '', file: 'res://sky.gdshader' },
    });
    const cubes = () => new DataArrayTexture(new Uint8Array(4 * 4 * 4 * 6), 4, 4, 6);
    binding.set(cubes());
    const version = material.version;
    const live = textureOf(binding);
    live.generateMipmaps = true;
    live.minFilter = LinearMipmapLinearFilter;
    const replacement = cubes();
    replacement.generateMipmaps = true;
    binding.set(replacement);
    expect(material.version).toBeGreaterThan(version);
    material.dispose();
    binding.dispose();
  });

  it('still reacts to a channel change after rebuilding an integer sampler', () => {
    const binding = bindingOf('uniform usampler2D s : filter_nearest;');
    const material = new BoundNodeMaterial({
      parameters: [binding],
      source: { text: '', file: 'res://integer.gdshader' },
    });
    const sampler = binding.textureNodes[0]!;
    const read = new IntegerReadNode(sampler.sample(vec2(0) as never), 'uvec4', sampler);
    material.fragmentNode = vec4(read as never) as unknown as Node;
    const build = oneBackendBuilds();
    expect(build(material).fragment).toMatch(/\bfloatBitsToUint\s*\(/);
    const frame = new NodeFrame();
    frame.material = material;
    binding.set(new DataTexture(null, 1, 1, RGBAIntegerFormat, UnsignedIntType));
    const requested = material.version;
    read.update(frame);
    expect(material.version).toBe(requested);
    expect(build(material).fragment).not.toMatch(/\bfloatBitsToUint\s*\(/);
    const version = material.version;
    binding.set(new DataTexture(null, 1, 1, RedIntegerFormat, UnsignedIntType));
    expect(material.version).toBeGreaterThan(version);
    material.dispose();
    binding.dispose();
  });

  it.each(['plain', 'bound'] as const)(
    'refreshes an unsubscribed %s material even after a subscriber rebuilt the same read',
    (kind) => {
      const binding = bindingOf('uniform usampler2D ids : filter_nearest;');
      const owner = new BoundNodeMaterial({
        parameters: [binding],
        source: { text: '', file: 'res://ids.gdshader' },
      });
      const other = kind === 'plain' ? new NodeMaterial() : new BoundNodeMaterial();
      const sampler = binding.textureNodes[0]!;
      const read = new IntegerReadNode(sampler.sample(vec2(0) as never), 'uvec4', sampler);
      owner.fragmentNode = vec4(read as never) as unknown as Node;
      other.fragmentNode = owner.fragmentNode;
      const build = oneBackendBuilds();
      const readsBits = /\bfloatBitsToUint\s*\(/;
      expect(build(other).fragment).toMatch(readsBits);
      expect(build(owner).fragment).toMatch(readsBits);
      let disposals = 0;
      other.addEventListener('dispose', () => disposals++);
      const frame = new NodeFrame();
      frame.material = other;
      read.update(frame);
      expect(disposals).toBe(0);
      const integer = new DataTexture(null, 1, 1, RGBAIntegerFormat, UnsignedIntType);
      binding.set(integer);
      expect(build(owner).fragment).toMatch(/\busampler2D\b/);
      read.update(frame);
      expect(disposals).toBe(1);
      const after = build(other).fragment;
      expect(after).toMatch(/\busampler2D\b/);
      expect(after).not.toMatch(readsBits);
      binding.set(null);
      read.update(frame);
      expect(disposals).toBe(2);
      expect(build(other).fragment).toMatch(readsBits);
      owner.dispose();
      other.dispose();
      binding.dispose();
      integer.dispose();
    }
  );

  it.each(['shared', 'refused', 'graph'])('keys a %s program on each volume array element', (mode) => {
    const binding = bindingOf('uniform sampler3D s[2];');
    const material = new BoundNodeMaterial({
      parameters: [binding],
      source: { text: 'shader_type spatial;', file: 'res://volume.gdshader' },
    });
    if (mode !== 'graph') material.codeKey = { source: mode, textures: () => binding.textureNodes };
    function keyOfDraw() {
      if (mode === 'refused') {
        material.customProgramCacheKey();
        material.refuseSharedProgram();
      }
      return material.customProgramCacheKey();
    }
    const rgba = new Data3DTexture();
    const red = new Data3DTexture();
    red.format = RedFormat;
    const gray = recordGodotFormat(red.clone(), 'Lum8');
    binding.set([rgba, red]);
    const key = keyOfDraw();
    if (mode === 'refused') {
      const copy = material.clone();
      expect(copy.customProgramCacheKey()).not.toBe(key);
      copy.dispose();
    }
    const version = material.version;
    binding.set([rgba, gray]);
    expect(material.version).toBe(version + 1);
    expect(keyOfDraw()).not.toBe(key);
    binding.set([rgba, gray.clone()]);
    expect(material.version).toBe(version + 1);
    binding.set([rgba, null]);
    expect(material.version).toBe(version + 2);
    expect(binding.boundTextures[1]).toBe(binding.boundTextures[0]);
    binding.set([rgba, red]);
    expect(keyOfDraw()).toBe(key);
    material.dispose();
    binding.dispose();
  });

  it('keeps a clone subscribed when the original volume material is disposed', () => {
    const binding = bindingOf('uniform sampler3D s;');
    const material = new BoundNodeMaterial({
      parameters: [binding],
      source: { text: 'shader_type spatial;', file: 'res://volume.gdshader' },
    });
    const clone = material.clone();
    const cloneVersion = clone.version;
    material.dispose();
    const disposedVersion = material.version;
    const red = new Data3DTexture();
    red.format = RedFormat;
    binding.set(red);
    expect(material.version).toBe(disposedVersion);
    expect(clone.version).toBe(cloneVersion + 1);
    clone.dispose();
    binding.dispose();
  });

  it('reads the frame an AnimatedTexture shows, with the filter of the declaration', () => {
    const { players, player, gl, red } = setup('pause = true');
    const release = players.retain(player, { drawBase: false });
    const binding = bindingOf('uniform sampler2D s : filter_nearest;');
    binding.set(player.proxy);
    players.draw(gl, 1, true);
    const bound = textureOf(binding);
    expect([bound.image, bound.magFilter]).toEqual([red.rid.image, NearestFilter]);
    binding.dispose();
    release();
  });

  it('reads a copy of the material texture that shares its image', () => {
    const binding = bindingOf('uniform sampler2D s;');
    const texture = imageTexture();
    binding.set(texture);
    expect(textureOf(binding)).not.toBe(texture);
    expect(textureOf(binding).image).toBe(texture.image);
  });

  it("reads the image with Godot's top-left origin", () => {
    const binding = bindingOf('uniform sampler2D s;');
    binding.set(imageTexture());
    expect(textureOf(binding).flipY).toBe(false);
  });

  it('gives the copy the filter and repeat of the declaration', () => {
    const binding = bindingOf('uniform sampler2D s : filter_nearest;');
    binding.set(imageTexture());
    const copy = textureOf(binding);
    expect([copy.magFilter, copy.minFilter, copy.wrapS, copy.wrapT]).toEqual([
      NearestFilter,
      NearestFilter,
      RepeatWrapping,
      RepeatWrapping,
    ]);
  });

  it('reads the mip levels the texture holds', () => {
    const texture = imageTexture();
    texture.mipmaps = [
      { data: new Uint8Array(16), width: 2, height: 2 },
      { data: new Uint8Array(4), width: 1, height: 1 },
    ];
    const binding = bindingOf('uniform sampler2D s;');
    binding.set(texture);
    expect(textureOf(binding).minFilter).toBe(LinearMipmapLinearFilter);
  });

  it('reads a cube array as a 2D array of six layers to a cube', () => {
    const binding = bindingOf('uniform samplerCubeArray s;');
    expect((textureOf(binding) as DataArrayTexture).image.depth).toBe(6);
  });

  it('keeps one copy while the material texture stays the same', () => {
    const binding = bindingOf('uniform sampler2D s;');
    const texture = imageTexture();
    binding.set(texture);
    const first = textureOf(binding);
    binding.set(texture);
    expect(textureOf(binding)).toBe(first);
  });

  it('frees the copy of a texture the material replaces', () => {
    const binding = bindingOf('uniform sampler2D s;');
    binding.set(imageTexture());
    let disposals = 0;
    textureOf(binding).addEventListener('dispose', () => disposals++);
    binding.set(imageTexture());
    expect(disposals).toBe(1);
  });

  it('decodes a source colour texture from sRGB only where the material is linear', () => {
    const linear = bindingOf('uniform sampler2D s : source_color;', true);
    const stored = bindingOf('uniform sampler2D s : source_color;', false);
    linear.set(imageTexture());
    stored.set(imageTexture());
    expect([textureOf(linear).colorSpace, textureOf(stored).colorSpace]).toEqual([
      SRGBColorSpace,
      NoColorSpace,
    ]);
  });

  it('reads a source colour texture raw when its format has no sRGB view', () => {
    const binding = bindingOf('uniform sampler2D s : source_color;', true);
    binding.set(markNoSrgbView(imageTexture()));
    expect(textureOf(binding).colorSpace).toBe(NoColorSpace);
  });

  it('reads the 4 by 4 default of the hint while the material sets no texture', () => {
    const binding = bindingOf('uniform sampler2D s : hint_normal;');
    const texture = textureOf(binding) as DataTexture;
    expect([texture.image.width, texture.image.height, ...texture.image.data!.slice(0, 4)]).toEqual([
      4, 4, 128, 128, 255, 255,
    ]);
  });

  it.each([
    ['null', null],
    ['NIL', NIL],
  ])('reads the default of the hint for %s, which erases the value', (_, value) => {
    const binding = bindingOf('uniform sampler2D s : hint_default_black;');
    binding.set(imageTexture());
    binding.set(value);
    expect([...(textureOf(binding) as DataTexture).image.data!.slice(0, 4)]).toEqual([0, 0, 0, 255]);
  });

  it.each([
    ['samplerCube', CubeTexture],
    ['sampler3D', Data3DTexture],
    ['sampler2DArray', DataArrayTexture],
  ])('gives a %s default its own kind of texture', (type, kind) => {
    expect(textureOf(bindingOf(`uniform ${type} s;`))).toBeInstanceOf(kind);
  });

  it('gives an array uniform one texture node per element', () => {
    const binding = bindingOf('uniform sampler2D s[2];');
    const texture = imageTexture();
    binding.set([texture]);
    const elements = binding.value as ArrayValue;
    const [first, second] = [0, 1].map((index) => (elements.element(index) as TextureNode).value);
    expect([elements.count, first!.image, second!.image]).toEqual([2, texture.image, texture.image]);
  });
});

describe('boundSamplerTextures', () => {
  it('lists the copy each sampler reads now, so a viewport can set its taps', () => {
    const binding = bindingOf('uniform sampler2D s : filter_nearest_mipmap_anisotropic;');
    binding.set(imageTexture());
    expect(boundSamplerTextures(new Map([['s', binding]]))).toEqual([textureOf(binding)]);
  });

  it('lists nothing for a shader without samplers', () => {
    expect(boundSamplerTextures(new Map())).toEqual([]);
  });
});
