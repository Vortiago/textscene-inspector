import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CanvasTextureBinding, GODOT_CANVAS_TEXTURE_STATE } from '../../../shaders/canvas/canvasTexture';
import { transpileCanvasItem } from '../../../shaders/canvas/transpileCanvas';
import { quadBatchGeometry } from '../../../shaders/canvas/canvasRect';
import { WHITE } from '../../../shaders/canvas/canvasInstance';
import { writeDrawLights, type ItemLightBits } from '../../../shaders/canvas/canvasLights';
import type { CanvasLightRows } from '../../lighting2d/lightRows';
import { joinsBatch, type BatchMember } from './batchMember';
import { CANVAS_GROUP_SHADER, DEFAULT_CANVAS_SHADER } from '../../../godot/rendering/defaultCanvasShader';

/** The material of every item that names none. */
const NO_MATERIAL = {};
const sprite = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
const otherSprite = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
/** Every member draws with one program, as two items of one shader text share it. */
const PROGRAM = {};
const programOf = () => PROGRAM;

/** A rect batch of an item of `shader` that binds `texture`, in a canvas of white modulate. */
function memberOf({
  shader = DEFAULT_CANVAS_SHADER,
  item = transpileCanvasItem(shader),
  texture = sprite,
  canvasModulate = WHITE,
  lighting = null as { rows: CanvasLightRows; layer: number } | null,
  material = NO_MATERIAL,
} = {}): BatchMember {
  const draw = item.draw('quad');
  new CanvasTextureBinding(draw).bind(texture, GODOT_CANVAS_TEXTURE_STATE);
  const object = new THREE.Mesh(quadBatchGeometry([new ArrayBuffer(128)]), draw.material);
  return {
    object,
    draw,
    material,
    canvas: { canvasModulate, usesLinearColors: false, snapsVerticesToPixel: false },
    lighting: () => lighting,
  };
}

describe('joinsBatch', () => {
  it.each([
    ['sibling CanvasGroups', CANVAS_GROUP_SHADER],
    [
      'a shared shader with two screen samplers',
      `shader_type canvas_item;
uniform sampler2D near_image : hint_screen_texture, filter_nearest;
uniform sampler2D far_image : hint_screen_texture, filter_linear;
void fragment() { COLOR = mix(texture(near_image, SCREEN_UV), texture(far_image, SCREEN_UV), 0.5); }`,
    ],
  ])('checks the current offscreen buffer before joining %s', (_case, shader) => {
    const left = transpileCanvasItem(shader);
    const right = transpileCanvasItem(shader);
    const a = memberOf({ item: left });
    const b = memberOf({ item: right });
    left.bindScreenTexture(sprite);
    right.bindScreenTexture(sprite);
    expect(joinsBatch(a, b, programOf)).toBe(true);

    right.bindScreenTexture(otherSprite);
    expect(joinsBatch(a, b, programOf)).toBe(false);
    expect(joinsBatch(b, a, programOf)).toBe(false);

    left.bindScreenTexture(otherSprite);
    expect(joinsBatch(a, b, programOf)).toBe(true);
  });

  it('joins two items of one program that bind one texture, as Godot adds a rect to the batch', () => {
    expect(joinsBatch(memberOf(), memberOf(), programOf)).toBe(true);
  });

  it('breaks on another texture (renderer_canvas_render_rd.cpp:2401)', () => {
    expect(joinsBatch(memberOf(), memberOf({ texture: otherSprite }), programOf)).toBe(false);
  });

  it('breaks on another program, as on another material', () => {
    const programs = new Map<THREE.Material, object>();
    const own = (material: THREE.Material) =>
      programs.get(material) ?? programs.set(material, {}).get(material)!;

    expect(joinsBatch(memberOf(), memberOf(), own)).toBe(false);
  });

  it('never joins an item whose program is not built yet', () => {
    expect(joinsBatch(memberOf(), memberOf(), () => undefined)).toBe(false);
  });

  it('breaks on another material, whatever its values, as Godot compares the material (:2220)', () => {
    expect(joinsBatch(memberOf(), memberOf({ material: {} }), programOf)).toBe(false);
  });

  it('breaks on another canvas modulate, which the canvas data holds', () => {
    const dimmed = memberOf({ canvasModulate: { r: 0.5, g: 0.5, b: 0.5, a: 1 } });

    expect(joinsBatch(memberOf(), dimmed, programOf)).toBe(false);
  });

  it("breaks between two layers' lights, which bind other light arrays", () => {
    const rows = { lights: new Map(), shadows: {} } as unknown as CanvasLightRows;

    expect([
      joinsBatch(
        memberOf({ lighting: { rows, layer: 1 } }),
        memberOf({ lighting: { rows, layer: 1 } }),
        programOf
      ),
      joinsBatch(
        memberOf({ lighting: { rows, layer: 1 } }),
        memberOf({ lighting: { rows, layer: 2 } }),
        programOf
      ),
    ]).toEqual([true, false]);
  });

  it('breaks between two light lists of one layer, as each draw reads its list from its Params', () => {
    const lit = (bits: ItemLightBits) => {
      const member = memberOf();
      writeDrawLights(member.draw, bits);
      return member;
    };
    const one = { flags: 1, lights: [2, 0, 0, 0] } as const;

    expect([
      joinsBatch(lit(one), lit(one), programOf),
      joinsBatch(lit(one), lit({ flags: 1, lights: [3, 0, 0, 0] }), programOf),
      joinsBatch(lit(one), lit({ flags: 2, lights: [2, 0, 0, 0] }), programOf),
    ]).toEqual([true, false, false]);
  });

  it('breaks between two canvases, whose canvas data differ', () => {
    const [first, second] = [memberOf(), memberOf()];
    const frame = new THREE.Group();

    expect(joinsBatch(first, second, programOf, (object) => (object === first.object ? frame : null))).toBe(
      false
    );
  });

  it('breaks on a batch value written since the last draw, as a CanvasTexture shininess', () => {
    const [first, second] = [memberOf(), memberOf()];
    const shininess = second.draw.blocks.get('params')!.writers.get('params.specular_shininess');

    (shininess as { value: unknown }).value = 0x80ffffff;

    expect(joinsBatch(first, second, programOf)).toBe(false);
  });

  it('breaks on a texture the draw binds after its first compare, as a lit program adds its maps', () => {
    const [first, second] = [memberOf(), memberOf()];
    joinsBatch(first, second, programOf);
    const bindLitMap = (member: BatchMember, texture: THREE.Texture) =>
      (member.draw.textures as Map<string, unknown>).set('lit_only_map', { value: texture });

    bindLitMap(first, sprite);
    bindLitMap(second, otherSprite);

    expect(joinsBatch(first, second, programOf)).toBe(false);
  });
});
