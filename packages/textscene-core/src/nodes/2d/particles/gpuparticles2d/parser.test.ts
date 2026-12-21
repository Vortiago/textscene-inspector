import { describe, expect, it } from 'vitest';
import { heading } from '../../../../parser/testing/parserKit';
import { parseGPUParticles2D } from './parser';

const parse = (properties: Record<string, string>) =>
  parseGPUParticles2D(heading('GPUParticles2D', { name: 'Sparks' }), properties);

describe('parseGPUParticles2D', () => {
  it.each(['Rect2', 'Rect2i'])('keeps a signed visibility_rect written as %s', (type) => {
    expect(parse({ visibility_rect: `${type}(-7, 8, -12, 0)` }).visibilityRect).toEqual({
      x: -7,
      y: 8,
      width: -12,
      height: 0,
    });
  });

  it('uses the constructor box only when absent or malformed', () => {
    expect(parse({}).visibilityRect).toEqual({ x: -100, y: -100, width: 200, height: 200 });
    expect(parse({ visibility_rect: 'Rect2(bad)' }).visibilityRect).toEqual(parse({}).visibilityRect);
  });

  it('keeps the Node2D transform', () => {
    expect(parse({ position: 'Vector2(10, 20)' }).position).toEqual({ x: 10, y: 20 });
  });

  it('reads the emitter as the node constructor sets it (`gpu_particles_2d.cpp:985-1013`)', () => {
    expect(parse({}).emitter).toMatchObject({ emitting: true, amount: 8, lifetime: 1, fixedFps: 30 });
  });

  it('reads the emitter keys', () => {
    expect(parse({ amount: '64', local_coords: 'true', seed: '4242' }).emitter).toMatchObject({
      amount: 64,
      localCoords: true,
      seed: 4242,
    });
  });

  it('draws by lifetime by default, unlike GPUParticles3D (`gpu_particles_2d.h:75`)', () => {
    expect(parse({}).drawOrder).toBe(1);
  });

  it('reads draw_order', () => {
    expect(parse({ draw_order: '2' }).drawOrder).toBe(2);
  });

  it('keeps the texture and process_material references raw', () => {
    const parsed = parse({ texture: 'ExtResource("1")', process_material: 'SubResource("P")' });
    expect([parsed.texture, parsed.processMaterial]).toEqual(['ExtResource("1")', 'SubResource("P")']);
  });

  it('has no texture for a null one, which draws a 1 by 1 quad (edge case)', () => {
    expect(parse({ texture: 'null' }).texture).toBeUndefined();
  });

  it("keeps the constructor's trail (`gpu_particles_2d.h:85-87`)", () => {
    const { trailEnabled, trailLifetime, trailSections, trailSectionSubdivisions } = parse({});
    expect([trailEnabled, trailLifetime, trailSections, trailSectionSubdivisions]).toEqual([
      false,
      0.3,
      8,
      4,
    ]);
  });

  it('reads the trail keys', () => {
    const parsed = parse({
      trail_enabled: 'true',
      trail_lifetime: '0.5',
      trail_sections: '3',
      trail_section_subdivisions: '2',
    });
    expect([
      parsed.trailEnabled,
      parsed.trailLifetime,
      parsed.trailSections,
      parsed.trailSectionSubdivisions,
    ]).toEqual([true, 0.5, 3, 2]);
  });

  it('keeps the default for trail sections the setters refuse (error case)', () => {
    const parsed = parse({ trail_sections: '1', trail_section_subdivisions: '1025' });
    expect([parsed.trailSections, parsed.trailSectionSubdivisions]).toEqual([8, 4]);
  });

  it("keeps the constructor's collision size of 1 and no sub-emitter", () => {
    expect([parse({}).collisionBaseSize, parse({}).subEmitter]).toEqual([1, null]);
  });

  it('reads collision_base_size and the sub_emitter path', () => {
    const parsed = parse({ collision_base_size: '2.5', sub_emitter: 'NodePath("../Smoke")' });
    expect([parsed.collisionBaseSize, parsed.subEmitter]).toEqual([2.5, '../Smoke']);
  });
});
