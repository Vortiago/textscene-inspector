import { describe, expect, it } from 'vitest';
import { NO_MATERIAL, type CanvasItemMaterialSlot } from '../../resources/materials/canvasitemmaterial/kind';
import type { CanvasItemMaterialProperties } from '../../resources/materials/canvasitemmaterial/types';
import { materialShaderOf } from './materialShader';
import { DEFAULT_CANVAS_SHADER } from '../../godot/rendering/defaultCanvasShader';

const ADD: CanvasItemMaterialProperties = {
  blendMode: 1,
  lightMode: 1,
  particlesAnimation: true,
  particlesAnimHFrames: 4,
  particlesAnimVFrames: 2,
  particlesAnimLoop: true,
};

const shaderSlot: CanvasItemMaterialSlot = {
  properties: null,
  shader: { code: 'shader_type canvas_item;\n', file: 'res://own.gdshader', parameters: {}, textures: {} },
};
const materialSlot: CanvasItemMaterialSlot = { properties: ADD, shader: null };

describe('materialShaderOf', () => {
  it('gives none to an item with a shader of its own', () => {
    expect(materialShaderOf(shaderSlot)).toBeNull();
  });

  it("gives Godot's default canvas shader to an item with no material", () => {
    expect(materialShaderOf(NO_MATERIAL)?.code).toBe(DEFAULT_CANVAS_SHADER);
  });

  it("gives the CanvasItemMaterial's generated text with its particle parameters", () => {
    const shader = materialShaderOf(materialSlot);

    expect(shader?.code).toContain('render_mode blend_add,unshaded;');
    expect(shader?.parameters).toEqual({
      particles_anim_h_frames: '4',
      particles_anim_v_frames: '2',
      particles_anim_loop: 'true',
    });
  });

  it('gives one shader to every material of one key, so the translator builds it once', () => {
    expect(materialShaderOf({ properties: { ...ADD }, shader: null })).toBe(materialShaderOf(materialSlot));
  });

  it('gives another shader for another particle parameter', () => {
    const other = { properties: { ...ADD, particlesAnimHFrames: 8 }, shader: null };

    expect(materialShaderOf(other)).not.toBe(materialShaderOf(materialSlot));
  });
});
