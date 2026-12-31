import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { canvasColorSpaceOf, SRGB_HALF_FLOAT_CANVAS } from '../../../../../r3f/canvasColorSpace';
import { shapeFillInjection, type ShapeFillUniforms } from './shapeFillProgram';
import type { ShapeFragment } from './shapeFragment';

const FRAGMENT: ShapeFragment = {
  name: 'disc',
  uniforms: ['v'],
  usesOkColor: false,
  body: '\tCOLOR = vec4(vec3(v), UV.x);',
};

const SRGB = canvasColorSpaceOf(false);
const LINEAR = canvasColorSpaceOf(true);

function uniforms(): ShapeFillUniforms {
  return {
    shape: { v: { value: 0.5 } },
    canvasModulate: { value: new THREE.Color(1, 1, 1) },
  };
}

/** The basic material's program text, as three hands it to `onBeforeCompile`. */
function compiled(fragment: ShapeFragment, space = SRGB, own = uniforms()) {
  const shader = {
    vertexShader: THREE.ShaderLib.basic.vertexShader,
    fragmentShader: THREE.ShaderLib.basic.fragmentShader,
    uniforms: {} as Record<string, THREE.IUniform>,
  };
  shapeFillInjection(fragment, own, space).onBeforeCompile.call(new THREE.MeshBasicMaterial(), shader);
  return shader;
}

describe('shapeFillInjection', () => {
  it("calls Godot's fragment body with UV and takes the COLOR it returns", () => {
    const { fragmentShader } = compiled(FRAGMENT);
    expect(fragmentShader).toContain('uniform float v;');
    expect(fragmentShader).toContain('\tCOLOR = vec4(vec3(v), UV.x);');
    expect(fragmentShader).toContain('godotShapeColor( vShapeUv )');
  });

  it('derives UV from the position, with y down', () => {
    expect(compiled(FRAGMENT).vertexShader).toContain('vShapeUv = vec2( position.x, -position.y );');
  });

  it('decodes the sRGB COLOR once in an sRGB canvas, and takes it as linear in a linear one', () => {
    expect(compiled(FRAGMENT).fragmentShader).toContain('sRGBTransferEOTF( vec4( max( shapeColor.rgb');
    expect(compiled(FRAGMENT, LINEAR).fragmentShader).not.toContain('sRGBTransferEOTF(');
  });

  it('decodes the sRGB COLOR in an sRGB canvas of half floats too', () => {
    expect(compiled(FRAGMENT, SRGB_HALF_FLOAT_CANVAS).fragmentShader).toContain('sRGBTransferEOTF(');
  });

  it('clamps a negative COLOR at 0 before the sRGB decode, as the 8-bit target does', () => {
    expect(compiled(FRAGMENT).fragmentShader).toContain('max( shapeColor.rgb * uShapeCanvasModulate, 0.0 )');
  });

  it('binds the caller-owned uniform objects, so a new value needs no recompile', () => {
    const own = uniforms();
    const shader = compiled(FRAGMENT, SRGB, own);
    expect(shader.uniforms.v).toBe(own.shape.v);
    expect(shader.uniforms.uShapeCanvasModulate).toBe(own.canvasModulate);
  });

  it('keys the program by fragment and canvas space', () => {
    const key = (fragment: ShapeFragment, space = SRGB) =>
      shapeFillInjection(fragment, uniforms(), space).cacheKey;
    expect(key(FRAGMENT)).not.toBe(key({ ...FRAGMENT, name: 'wheel' }));
    expect(key(FRAGMENT)).not.toBe(key(FRAGMENT, LINEAR));
  });

  it('prepends the OK colour functions only to a fragment that uses them', () => {
    expect(compiled(FRAGMENT).fragmentShader).not.toContain('vec3 okhsl_to_srgb(vec3 hsl)');
    expect(compiled({ ...FRAGMENT, usesOkColor: true }).fragmentShader).toContain(
      'vec3 okhsl_to_srgb(vec3 hsl)'
    );
  });
});
