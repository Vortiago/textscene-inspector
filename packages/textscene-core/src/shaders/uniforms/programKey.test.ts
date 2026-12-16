import * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { NIL } from '../../godot/variant/value/variant.js';
import { recordGodotFormat } from '../../resources/textures/sourceColorSpace.js';
import { transpileCanvasItem } from '../canvas/transpileCanvas.js';
import { disposeFog, transpileFog } from '../fog/transpileFog.js';
import { oneBackendBuilds } from '../generatedShader.testkit.js';
import { disposeParticles, transpileParticles } from '../particles/transpileParticles.js';
import { disposeSpatial, transpileSpatial } from '../spatial/transpileSpatial.js';
import { boundMaterials } from './boundMaterial.js';
import { GlobalShaderUniforms } from './globalShaderUniforms.js';
import { programKeyOf, textHash } from './programKey';

describe('textHash', () => {
  it('is one hash for one text', () => {
    expect(textHash('shader_type spatial;')).toBe(textHash('shader_type spatial;'));
  });

  it('differs for a text one character apart', () => {
    expect(textHash('ALBEDO = vec3(0.6);')).not.toBe(textHash('ALBEDO = vec3(0.5);'));
  });
});

describe('programKeyOf', () => {
  const keyWith = (texture: THREE.Texture) =>
    programKeyOf({ source: 'lit|code', textures: () => [{ value: texture } as TextureNode] });

  it('differs for a red and an RGBA texture, which three samples as a float and a vec4', () => {
    const red = new THREE.Data3DTexture();
    red.format = THREE.RedFormat;

    expect(keyWith(red)).not.toBe(keyWith(new THREE.Data3DTexture()));
  });

  it('differs for an array and a flat texture, which three declares as different samplers', () => {
    expect(keyWith(new THREE.DataArrayTexture())).not.toBe(keyWith(new THREE.DataTexture()));
  });

  it('differs for a cube and a flat texture, which three samples with different calls', () => {
    expect(keyWith(new THREE.CubeTexture())).not.toBe(keyWith(new THREE.Texture()));
  });
});

describe.each(['fog', 'particles', 'capture'])('retained %s passes', (type) => {
  it.each(['local', 'global'])('updates the %s volume read after the first compilation', (scope) => {
    const declaration =
      (scope === 'global' ? 'global ' : '') +
      'uniform sampler3D volume : filter_nearest, repeat_disable;\n' +
      'uniform samplerExternalOES unused_texture;\n';
    const source =
      type === 'fog'
        ? 'shader_type fog;\n' +
          declaration +
          'void fog(){ EMISSION = texture(volume, vec3(0.135)).rgb; DENSITY = 1.0; }'
        : 'shader_type particles;\n' +
          declaration +
          'void process(){ COLOR = texture(volume, vec3(0.135)); ' +
          'emit_subparticle(TRANSFORM, VELOCITY, COLOR, CUSTOM, FLAG_EMIT_COLOR); }';
    const build = oneBackendBuilds();
    const stage = type === 'fog' ? 'fragment' : 'vertex';
    const { parameters: globals } = new GlobalShaderUniforms(4096);
    const shader =
      type === 'fog'
        ? transpileFog(source, { globals })
        : transpileParticles(source, { globals, roles: { isParent: true, isSubEmitter: false } });
    const draw = type === 'capture' && 'emissionCapture' in shader ? shader.emissionCapture! : shader.draw;
    const { material } = draw.mesh;
    expect(shader.parameters.get('unused_texture')!.isDrawable).toBe(false);
    expect(material.visible).toBe(true);
    function set(texture: THREE.Data3DTexture) {
      if (scope === 'local') shader.parameters.get('volume')!.set(texture);
      else if (globals.textureOf('volume')) globals.set('volume', texture);
      else globals.add('volume', 'sampler3D', texture);
    }
    const copy = material.clone();
    const draws = [material, copy];
    const keys = () => draws.map((draw) => draw.customProgramCacheKey());
    const versions = () => draws.map((draw) => draw.version);
    const before = versions();
    const initial = keys();
    const opaque = /vec4\( (node(?:Var|Const)\d+), \1, \1, 1\.0 \)/;
    const plain = build(material);
    expect(plain[stage]).toContain('sampler3D');
    expect(plain[stage]).not.toMatch(opaque);
    const red = new THREE.Data3DTexture(new Uint8Array([96]), 1, 1, 1);
    red.format = THREE.RedFormat;
    const gray = recordGodotFormat(red, 'Lum8');
    const rgba = new THREE.Data3DTexture(new Uint8Array([255, 0, 255, 255]), 1, 1, 1);
    function check(texture: THREE.Data3DTexture, changes: number) {
      set(texture);
      expect(versions()).toEqual(before.map((v) => v + changes));
      expect(draws.every((draw) => draw.visible)).toBe(true);
      return keys();
    }
    const grayKeys = check(gray, 1);
    grayKeys.forEach((key, i) => expect(key).not.toBe(initial[i]));
    const grayProgram = build(material);
    expect(grayProgram[stage]).toContain('sampler3D');
    expect(grayProgram[stage]).toMatch(opaque);
    const rgbaKeys = check(rgba, 2);
    expect(build(copy)).toEqual(plain);
    rgbaKeys.forEach((key, i) => expect(key).not.toBe(grayKeys[i]));
    set(rgba.clone());
    expect(keys()).toEqual(rgbaKeys);
    expect(versions()).toEqual(before.map((v) => v + 2));
    set(gray);
    expect(keys()).toEqual(grayKeys);
    expect(versions()).toEqual(before.map((v) => v + 3));
    expect(build(copy)).toEqual(grayProgram);
    copy.dispose();
    set(rgba);
    expect(versions()).toEqual([before[0]! + 4, before[1]! + 3]);
    if ('emissionCapture' in shader) disposeParticles(shader);
    else disposeFog(shader);
    set(gray);
    expect(versions()).toEqual([before[0]! + 4, before[1]! + 3]);
  });
});

describe.each(['canvas_item', 'spatial'])('global volumes on a %s draw', (type) => {
  function linked() {
    const { parameters: globals } = new GlobalShaderUniforms(4096);
    const declaration = 'global uniform sampler3D volume : filter_nearest, repeat_disable;\n';
    const sample = 'texture(volume, vec3(UV, 0.5))';
    const red = new THREE.Data3DTexture(new Uint8Array([73]), 1, 1, 1);
    red.format = THREE.RedFormat;
    const gray = recordGodotFormat(red, 'Lum8');
    const rgba = new THREE.Data3DTexture(new Uint8Array([255, 0, 255, 255]), 1, 1, 1);
    const inputs = { globals, gray, rgba };
    if (type === 'spatial') {
      const source =
        'shader_type spatial;\n' + declaration + 'void fragment(){ ALBEDO = ' + sample + '.rgb; }';
      const draw = transpileSpatial(source, { globals });
      return { ...inputs, ...draw, dispose: () => disposeSpatial(draw) };
    }
    const source = 'shader_type canvas_item;\n' + declaration + 'void fragment(){ COLOR = ' + sample + '; }';
    const { parameters, draw } = transpileCanvasItem(source, { globals });
    const { material } = draw('quad');
    return {
      ...inputs,
      material,
      parameters,
      dispose() {
        material.dispose();
        parameters.get('volume')!.dispose!();
      },
    };
  }

  it('keys the project texture and an override by representation, including a delayed first value', () => {
    const { material, globals, parameters, gray, rgba, dispose } = linked();
    const build = oneBackendBuilds();
    const opaque = /vec4\( (node(?:Var|Const)\d+), \1, \1, 1\.0 \)/;
    const before = material.version;
    const initialKey = material.customProgramCacheKey();
    expect(build(material).fragment).not.toMatch(opaque);
    globals.add('volume', 'sampler3D', gray);
    const grayKey = material.customProgramCacheKey();
    expect(grayKey).not.toBe(initialKey);
    expect(material.version).toBe(before + 1);
    expect(build(material).fragment).toMatch(opaque);
    globals.set('volume', gray.clone());
    parameters.get('volume')!.set(rgba);
    expect(material.version).toBe(before + 1);
    expect(material.customProgramCacheKey()).toBe(grayKey);

    globals.setOverride('volume', rgba);
    const rgbaKey = material.customProgramCacheKey();
    expect(rgbaKey).not.toBe(grayKey);
    expect(material.version).toBe(before + 2);
    expect(build(material).fragment).not.toMatch(opaque);
    globals.set('volume', gray.clone());
    expect(material.version).toBe(before + 2);
    expect(material.customProgramCacheKey()).toBe(rgbaKey);
    globals.setOverride('volume', NIL);
    expect(material.customProgramCacheKey()).toBe(grayKey);
    globals.set('volume', rgba);
    expect(material.customProgramCacheKey()).toBe(rgbaKey);
    globals.set('volume', gray);
    expect(material.version).toBe(before + 5);
    expect(material.customProgramCacheKey()).toBe(grayKey);
    expect(build(material).fragment).toMatch(opaque);
    dispose();
  });

  it('moves a copy to the new project without leaving a callback on the old binding', () => {
    const first = linked();
    const second = linked();
    const copy = first.material.clone();
    copy.copy(second.material);
    const before = copy.version;
    first.globals.add('volume', 'sampler3D', first.gray);
    expect(copy.version).toBe(before);
    second.globals.add('volume', 'sampler3D', second.gray);
    expect(copy.version).toBe(before + 1);
    expect(copy.customProgramCacheKey()).toBe(second.material.customProgramCacheKey());
    copy.dispose();
    const version = second.material.version;
    second.globals.set('volume', second.rgba);
    expect(copy.version).toBe(before + 1);
    expect(second.material.version).toBe(version + 1);
    expect([...boundMaterials()].includes(second.material)).toBe(true);
    first.dispose();
    second.dispose();
  });

  it('rebuilds only the live copy once the original is disposed', () => {
    const { material, globals, gray, rgba, dispose } = linked();
    globals.add('volume', 'sampler3D', gray);
    const clone = material.clone();
    const version = clone.version;
    const initial = clone.fragmentNode;
    dispose();
    const disposed = material.fragmentNode;
    const lastVersion = material.version;
    globals.set('volume', rgba);
    expect(clone.version).toBe(version + 1);
    expect(clone.fragmentNode).not.toBe(initial);
    expect(material.version).toBe(lastVersion);
    expect(material.fragmentNode).toBe(disposed);
    expect([...boundMaterials()].includes(clone)).toBe(true);
    clone.dispose();
    expect([...boundMaterials()].includes(clone)).toBe(false);
    globals.set('volume', gray);
    expect(clone.version).toBe(version + 1);
    globals.remove('volume');
  });
});
