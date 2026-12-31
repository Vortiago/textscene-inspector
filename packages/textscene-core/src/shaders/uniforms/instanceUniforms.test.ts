import { describe, expect, it } from 'vitest';
import { int, real, variant, vector3, type Variant } from '../../godot/variant/value/variant.js';
import { parsedShader } from '../language/parseShader.js';
import type { UniformNode } from '../language/shaderTree.js';
import { GlobalShaderUniforms, globalShaderUniformsOf } from './globalShaderUniforms.js';
import { InstanceUniforms } from './instanceUniforms.js';
import { warningsOf } from '../../r3f/testing/logWarnings.js';

/** The uniforms of a spatial shader whose head declares `uniforms`. */
function uniformsOf(uniforms: string): readonly UniformNode[] {
  return parsedShader(`shader_type spatial;\n${uniforms}\n`).tree.uniforms;
}

/** The four words of slot `index` of `storage`, as floats. */
function slotFloats(storage: GlobalShaderUniforms, index: number): number[] {
  return [...new Float32Array(storage.words.buffer, index * 16, 4)];
}

/** An instance of `uniforms` whose materials have finished, with `values` set before. */
function finished(storage: GlobalShaderUniforms, uniforms: string, values: Record<string, Variant> = {}) {
  const instance = new InstanceUniforms(storage);
  for (const [name, value] of Object.entries(values)) instance.set(name, value);
  instance.materialsStart();
  instance.materialsAppend(uniformsOf(uniforms));
  instance.materialsFinish();
  return instance;
}

describe('InstanceUniforms', () => {
  it('keeps the version on a replay and touches only a changed slot, including a signed zero', () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform int steps = -3; instance uniform float strength;');
    const renderer = {};
    const before = storage.uploaded(renderer).version;
    const revision = instance.version;
    instance.set('steps', int(-3));
    instance.materialsFinish();
    expect(storage.uploaded(renderer).version).toBe(before);
    expect(instance.version).toBe(revision);
    instance.set('strength', real(-0));
    instance.materialsFinish();
    const texture = storage.uploaded(renderer);
    expect(slotFloats(storage, instance.location + 1)[0]).toBe(-0);
    expect(texture.version).toBe(before + 1);
    expect(instance.version).toBeGreaterThan(revision);
    expect(texture.updateRanges).toEqual([{ start: 4, count: 4 }]);
  });

  it('allocates, given no buffer, in the buffer a context reads before a project binds one', () => {
    const instance = new InstanceUniforms();
    instance.materialsStart();
    instance.materialsAppend(uniformsOf('instance uniform float speed = 2.5;'));
    instance.materialsFinish();
    const unbound = globalShaderUniformsOf({} as WebGL2RenderingContext);

    expect(slotFloats(unbound, instance.location)).toEqual([2.5, 0, 0, 0]);
    instance.free();
  });

  it("writes the uniform's default where the node sets no value", () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform float speed = 2.5;');

    expect(slotFloats(storage, instance.location)).toEqual([2.5, 0, 0, 0]);
  });

  it("writes the node's value in place of the default", () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform vec3 offset = vec3(1.0);', {
      offset: vector3({ x: 0.5, y: -2, z: 8 }) as never,
    });

    expect(slotFloats(storage, instance.location)).toEqual([0.5, -2, 8, 0]);
  });

  it('writes a value set after the materials at once', () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform float speed = 2.5;');

    instance.set('speed', real(-3));

    expect(slotFloats(storage, instance.location)[0]).toBe(-3);
  });

  it('writes a source colour in linear by default (material_storage.cpp:1920)', () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform vec4 tint : source_color;', {
      tint: variant('COLOR', { r: 1, g: 0.5, b: 0, a: 0.25 }) as never,
    });

    expect(slotFloats(storage, instance.location)).toEqual([1, Math.fround(0.21404114), 0, 0.25]);
  });

  it('writes a source colour as raw sRGB when instance colours are not linearised', () => {
    const storage = new GlobalShaderUniforms();
    const instance = new InstanceUniforms(storage, { linearisesInstanceColours: false });
    instance.set('tint', variant('COLOR', { r: 0.2, g: 0.4, b: 0.6, a: 1 }) as never);
    instance.materialsStart();
    instance.materialsAppend(uniformsOf('instance uniform vec4 tint : source_color;'));
    instance.materialsFinish();

    expect(slotFloats(storage, instance.location)).toEqual([
      Math.fround(0.2),
      Math.fround(0.4),
      Math.fround(0.6),
      1,
    ]);
  });

  it('writes an opaque black for a source colour with no default (instance_uniforms.cpp:170)', () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform vec3 tint : source_color;');

    expect(slotFloats(storage, instance.location)).toEqual([0, 0, 0, 1]);
  });

  it("writes an int uniform's default as the int (shader_language.cpp:4255)", () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform int steps = 2;');

    expect(storage.words[instance.location * 4]).toBe(2);
  });

  it("writes a bvec uniform's default as its lanes", () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform bvec2 lanes = bvec2(false, true);');

    expect([...storage.words.subarray(instance.location * 4, instance.location * 4 + 2)]).toEqual([0, 1]);
  });

  it('writes each uniform at its index past the location', () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(
      storage,
      'instance uniform float first = 1.0;\ninstance uniform float third : instance_index(2) = 3.0;'
    );

    expect([0, 1, 2].map((index) => slotFloats(storage, instance.location + index)[0])).toEqual([1, 0, 3]);
  });

  it('writes the bits of the value type, not of the uniform type (material_storage.cpp:1867)', () => {
    const storage = new GlobalShaderUniforms();
    const instance = finished(storage, 'instance uniform float speed;', { speed: int(3) });

    expect(storage.words[instance.location * 4]).toBe(3);
  });

  it('gives each instance its own 16 slots', () => {
    const storage = new GlobalShaderUniforms();
    const first = finished(storage, 'instance uniform float speed;');
    const second = finished(storage, 'instance uniform float speed;');

    expect(second.location - first.location).toBe(16);
  });

  it('gives a freed location to the next instance', () => {
    const storage = new GlobalShaderUniforms();
    const first = finished(storage, 'instance uniform float speed;');
    const location = first.location;
    first.free();

    expect(finished(storage, 'instance uniform float speed;').location).toBe(location);
  });

  it('holds no location for materials without an instance uniform', () => {
    const storage = new GlobalShaderUniforms();

    expect(finished(storage, 'uniform float speed;').location).toBe(-1);
  });
});

describe('InstanceUniforms.materialsAppend of a name another material declares', () => {
  /** The warnings of an instance whose materials declare `heads`, in append order, after `values` are set. */
  const appendWarnings = (heads: readonly string[], values: Record<string, Variant> = {}) =>
    warningsOf(() => {
      const instance = new InstanceUniforms(new GlobalShaderUniforms());
      for (const [name, value] of Object.entries(values)) instance.set(name, value);
      instance.materialsStart();
      for (const head of heads) instance.materialsAppend(uniformsOf(head));
    });

  const OTHER_INDICES =
    "[material] More than one material in instance export the same instance shader uniform 'speed', but they do it with different indices. Only the first one (in order) will display correctly.";
  const OTHER_TYPES =
    "[material] More than one material in instance export the same instance shader uniform 'speed', but they do it with different data types. Only the first one (in order) will display correctly.";

  it('warns of another index alone, whatever the type is (instance_uniforms.cpp:61-63)', () => {
    const first = 'instance uniform float speed : instance_index(0);';

    for (const type of ['float', 'int'])
      expect(appendWarnings([first, `instance uniform ${type} speed : instance_index(2);`])).toEqual([
        OTHER_INDICES,
      ]);
  });

  it('warns of another data type at the same index (instance_uniforms.cpp:64-66)', () => {
    expect(appendWarnings(['instance uniform float speed;', 'instance uniform int speed;'])).toEqual([
      OTHER_TYPES,
    ]);
  });

  it('takes a colour for another data type than a vec3 (shader_language.cpp:4989-4994)', () => {
    expect(
      appendWarnings(['instance uniform vec3 speed;', 'instance uniform vec3 speed : source_color;'])
    ).toEqual([OTHER_TYPES]);
  });

  it('stays silent for two uniform types of one property type (shader_language.cpp:4886)', () => {
    expect(appendWarnings(['instance uniform bvec2 speed;', 'instance uniform int speed;'])).toEqual([]);
  });

  it('stays silent for equal declarations', () => {
    const head = 'instance uniform float speed;';
    expect(appendWarnings([head, head])).toEqual([]);
  });

  it('stays silent for a name only the node set before (instance_uniforms.cpp:59-60)', () => {
    expect(appendWarnings(['instance uniform float speed;'], { speed: int(3) })).toEqual([]);
  });

  it('warns once of a name however many materials differ', () => {
    const other = 'instance uniform int speed;';
    expect(appendWarnings(['instance uniform float speed;', other, other])).toEqual([OTHER_TYPES]);
  });
});
