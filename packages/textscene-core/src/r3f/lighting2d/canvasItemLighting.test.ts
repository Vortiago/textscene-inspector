/**
 * The canvas-item side of the 2D light pass, read from the produced GLSL, since happy-dom has no
 * GPU (`unit-pointlight2d*` captures check pixels): the light path is present, gated by data not
 * compilation, with one list buffer and three distinct light modes.
 */

import { describe, it, expect } from 'vitest';
import * as THREE from 'three';

import { canvasItemLightingProps, CANVAS_MODULATE_FLOOR, LIGHT_POINT } from './canvasItemLighting';
import { CanvasItemMaterialLightMode } from '../../godot/scene/canvasItemMaterial';
import { canvasColorSpaceOf, SRGB_HALF_FLOAT_CANVAS, type CanvasColorSpace } from '../canvasColorSpace';
import { lightUniforms } from './testing/lightUniforms';
import type { EnumValue } from '../../godot/classdb/enumNames.js';

/** A stand-in for the three fragments the injection rewrites around. */
const STOCK_FRAGMENT = `
void main() {
  vec4 diffuseColor = vec4(1.0);
  gl_FragColor = diffuseColor;
  #include <colorspace_fragment>
}
`;

function compile(
  lightMode: EnumValue<typeof CanvasItemMaterialLightMode>,
  space: CanvasColorSpace = canvasColorSpaceOf(false)
) {
  const shared = lightUniforms();
  shared.lightMode.value = lightMode;
  const props = canvasItemLightingProps(shared, space);
  const shader = {
    vertexShader: '',
    fragmentShader: STOCK_FRAGMENT,
    uniforms: {} as Record<string, THREE.IUniform>,
  };
  props.injection.onBeforeCompile.call(new THREE.MeshBasicMaterial(), shader);
  return { props, shader, shared };
}

/** The 8-bit canvas, then the two that store half floats. */
const CANVASES = [canvasColorSpaceOf(false), SRGB_HALF_FLOAT_CANVAS, canvasColorSpaceOf(true)];

describe('canvasItemLightingProps', () => {
  it('injects the light path for an ordinary item', () => {
    const { props, shader } = compile(CanvasItemMaterialLightMode.NORMAL);
    expect(props.injection.onBeforeCompile).toBeTypeOf('function');
    expect(shader.fragmentShader).toContain('uniform sampler2D uLightList;');
    expect(shader.fragmentShader).toContain('texture2D(uLightList, lightUv)');
    // The lookup is screen-space: the accumulator is one buffer under the whole
    // canvas, not a per-item texture.
    expect(shader.fragmentShader).toContain(`#define ${LIGHT_POINT} gl_FragCoord.xy`);
    expect(shader.fragmentShader).toContain(`${LIGHT_POINT} / uLightResolution`);
  });

  it('reads one list buffer, which already applies every light in order', () => {
    // A sum of per-light-group buffers would add a MIX light to the light under it.
    const { shader } = compile(CanvasItemMaterialLightMode.NORMAL);
    expect(shader.fragmentShader.match(/texture2D\(uLightList,/g)).toHaveLength(1);
    expect(shader.fragmentShader).not.toMatch(/for\s*\(/);
  });

  it("binds the caller's uniform OBJECTS, so later values reach the GPU", () => {
    // three captures what onBeforeCompile assigns at first compile and R3F never sets
    // material.needsUpdate, so a rebuilt uniform object is stranded: the identity is the contract.
    const { shader, shared } = compile(CanvasItemMaterialLightMode.NORMAL);
    expect(shader.uniforms.uLightList).toBe(shared.lightBuffer);
    expect(shader.uniforms.uShadowTint).toBe(shared.shadowTintBuffer);
    expect(shader.uniforms.uLit).toBe(shared.isLit);
    expect(shader.uniforms.uLightResolution).toBe(shared.resolution);
    expect(shader.uniforms.uCanvasModulate).toBe(shared.canvasModulate);
  });

  it('gates "no lights" with a uniform rather than a different program', () => {
    // A light registers after the items compile, so a light path compiled only once a light
    // exists leaves mounted items on a stock shader.
    const { shader } = compile(CanvasItemMaterialLightMode.NORMAL);
    expect(shader.fragmentShader).toContain('uniform float uLit;');
    expect(shader.fragmentShader).toContain(
      'uLit > 0.5 ? texture2D(uLightList, lightUv) : vec4(lightSeed, 0.0)'
    );
  });

  it('starts an unlit item from the seed', () => {
    const { shader } = compile(CanvasItemMaterialLightMode.NORMAL);
    expect(shader.fragmentShader).toContain('lightOnly ? vec3(1.0) : uCanvasModulate');
  });

  it('recovers the albedo through a FLOORED divisor, so a black canvas tint still lights', () => {
    const { shader } = compile(CanvasItemMaterialLightMode.NORMAL);
    expect(shader.fragmentShader).toContain('max(lightSeed, vec3(canvasModulateFloor))');
    expect(shader.fragmentShader).toContain(`const float canvasModulateFloor = ${CANVAS_MODULATE_FLOOR};`);
    expect(CANVAS_MODULATE_FLOOR).toBeGreaterThan(0);
    // Below one 8-bit step, so the floor cannot show on screen.
    expect(CANVAS_MODULATE_FLOOR).toBeLessThanOrEqual(1 / 255);
  });

  it('floors a linear canvas at the converted floor the CPU folds in, not at the sRGB step', () => {
    const { shader } = compile(CanvasItemMaterialLightMode.NORMAL, canvasColorSpaceOf(true));
    const floor = Number(/const float canvasModulateFloor = ([\d.e-]+);/.exec(shader.fragmentShader)![1]);
    expect(floor).toBeCloseTo(0.000304, 6);
  });

  it("lights in the numbers three's colour output writes, with no transfer call of its own", () => {
    // An sRGB canvas holds the sRGB numbers `colorspace_fragment` writes, and Godot's shader does no
    // conversion either (`canvas.glsl:720,760`). A decode and encode here lifted a value just under
    // a half step by one level. The accumulation is unclamped half-float, so the clamp
    // follows the albedo multiply, and the shadow_color term joins inside it.
    const { shader } = compile(CanvasItemMaterialLightMode.NORMAL);
    expect(shader.fragmentShader).toContain('canvasShaded(albedo * accum.rgb + shadowTint)');
    expect(shader.fragmentShader).toContain(
      'vec3 canvasShaded(vec3 color) { return clamp(color, 0.0, 1.0); }'
    );
    expect(shader.fragmentShader).not.toContain('godotToSrgb');
    expect(shader.fragmentShader).not.toContain('godotToLinear');
  });

  it('writes the light after three has encoded the fragment', () => {
    const { shader } = compile(CanvasItemMaterialLightMode.NORMAL);
    const encoded = shader.fragmentShader.indexOf('#include <colorspace_fragment>');
    // One include: a second one after the light would encode its result again.
    expect(shader.fragmentShader.split('#include <colorspace_fragment>')).toHaveLength(2);
    expect(shader.fragmentShader.indexOf('gl_FragColor.rgb = canvasShaded')).toBeGreaterThan(encoded);
    expect(shader.fragmentShader.indexOf('vec3 albedo = gl_FragColor.rgb')).toBeGreaterThan(encoded);
  });

  it('clamps a lit colour only in an 8-bit canvas', () => {
    const clamps = (space: CanvasColorSpace) =>
      compile(CanvasItemMaterialLightMode.NORMAL, space).shader.fragmentShader.includes(
        'return clamp(color, 0.0, 1.0)'
      );
    expect(CANVASES.map(clamps)).toEqual([true, false, false]);
  });

  it('gives the program of each canvas a key of its own', () => {
    const keys = CANVASES.map(
      (space) => compile(CanvasItemMaterialLightMode.NORMAL, space).props.injection.cacheKey
    );
    expect(new Set(keys).size).toBe(3);
  });

  it('declares the mode uniform, so a light_mode edit reaches the GPU', () => {
    const { shader, shared } = compile(CanvasItemMaterialLightMode.NORMAL);
    expect(shader.uniforms.uLightMode).toBe(shared.lightMode);
    expect(shader.fragmentShader).toContain('uniform float uLightMode;');
  });

  it('leaves an Unshaded fragment untouched: no canvas tint, no light loop', () => {
    // canvas.glsl:715, :719: MODE_UNSHADED skips both.
    const { shader } = compile(CanvasItemMaterialLightMode.UNSHADED);
    const guard = shader.fragmentShader.indexOf('if (!unshaded &&');
    expect(guard).toBeGreaterThan(-1);
    // Every write the injection makes is inside that guard.
    expect(shader.fragmentShader.indexOf('gl_FragColor.rgb = canvasShaded')).toBeGreaterThan(guard);
    expect(shader.fragmentShader.indexOf('gl_FragColor.a = clamp')).toBeGreaterThan(guard);
  });

  it('leaves the fragment as it arrived while no light reaches the item', () => {
    const { shader } = compile(CanvasItemMaterialLightMode.NORMAL);
    expect(shader.fragmentShader).toContain('if (!unshaded && (uLit > 0.5 || lightOnly)) {');
  });

  it('masks a Light Only item by the summed cookie coverage', () => {
    const { props, shader } = compile(CanvasItemMaterialLightMode.LIGHT_ONLY);
    expect(shader.fragmentShader).toContain('gl_FragColor.a = clamp(gl_FragColor.a * accum.a');
    // Unconditional: `transparent` decides three's `OPAQUE` define.
    expect(props.transparent).toBe(true);
  });

  it('reads an unmodulated seed for a Light Only item, which skips the canvas tint', () => {
    const { shader } = compile(CanvasItemMaterialLightMode.LIGHT_ONLY);
    // Both seeds live in one program and `uLightMode` picks at runtime. The divide-out is by the
    // seed, so Light Only's 1.0 makes it a no-op.
    expect(shader.fragmentShader).toContain('lightOnly ? vec3(1.0) : uCanvasModulate');
    expect(shader.fragmentShader).toContain('gl_FragColor.rgb / max(lightSeed');
  });

  it('throws, naming the hook, for a shader with no colorspace hook (error case)', () => {
    const props = canvasItemLightingProps(lightUniforms(), canvasColorSpaceOf(false));
    const shader = {
      vertexShader: '',
      fragmentShader: 'void other() {}',
      uniforms: {} as Record<string, THREE.IUniform>,
    };
    expect(() => props.injection.onBeforeCompile.call(new THREE.MeshBasicMaterial(), shader)).toThrow(
      'expected the fragment shader of the canvas item lighting to hold "void main() {" once'
    );
  });
});
