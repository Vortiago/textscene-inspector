import { describe, expect, it } from 'vitest';
import { DEFAULT_LIGHT_CULL_KEY, directionalLightCullKey } from './lightCullKey';
import type { CanvasLightDeclaration, ItemPlacement } from './itemLightList';
import { ItemTemplateLights, layerLightCandidates } from './templateLights';
import { TemplateShadows } from './templateShadows';

function positional(
  sequence: number,
  overrides: Partial<CanvasLightDeclaration> = {}
): CanvasLightDeclaration {
  return {
    reach: { ...DEFAULT_LIGHT_CULL_KEY, layerMin: 0, layerMax: 0 },
    sequence,
    shadowItemCullMask: null,
    tintsShadow: false,
    mixes: false,
    ...overrides,
  };
}

function directional(slot: number, overrides: Partial<CanvasLightDeclaration> = {}): CanvasLightDeclaration {
  return {
    reach: directionalLightCullKey(0, 0),
    sequence: null,
    slot,
    shadowItemCullMask: null,
    tintsShadow: false,
    mixes: false,
    ...overrides,
  };
}

const ITEM: ItemPlacement = { lightMask: 1, z: 0, layer: 0, takenLights: null };

describe('layerLightCandidates', () => {
  it('lists the directional lights by slot, and the positional lights by sequence', () => {
    const lights = new Map([
      [0, positional(5)],
      [1, directional(1)],
      [2, positional(2)],
      [3, directional(0)],
    ]);
    expect(layerLightCandidates(lights, 0)).toEqual({ directional: [3, 1], positional: [2, 0] });
  });

  it('leaves out a light whose layer window misses the canvas layer', () => {
    const lights = new Map([
      [0, positional(0)],
      [1, positional(1, { reach: { ...DEFAULT_LIGHT_CULL_KEY, layerMin: 1, layerMax: 3 } })],
      [2, directional(0, { reach: directionalLightCullKey(2, 2) })],
    ]);
    expect(layerLightCandidates(lights, 2)).toEqual({ directional: [2], positional: [1] });
  });

  it('keeps every light of a layer: the render caps the ones it lists on screen', () => {
    const lights = new Map(Array.from({ length: 300 }, (_, ordinal) => [ordinal, positional(ordinal)]));
    expect(layerLightCandidates(lights, 0).positional).toHaveLength(300);
  });
});

/** What a template draw of `ITEM` reads of `lights`, with the cap's `godotLights` or none. */
function templateOf(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  godotLights: readonly number[] | null = null
): ItemTemplateLights {
  return new ItemTemplateLights(
    { lights, shadows: new TemplateShadows() },
    0,
    true,
    lights,
    ITEM,
    godotLights
  );
}

describe('ItemTemplateLights', () => {
  it('takes the positional lights that reach the item, by sequence', () => {
    const lights = new Map([
      [0, positional(1)],
      [1, directional(0)],
      [2, positional(0)],
    ]);
    expect(templateOf(lights).lights).toEqual([2, 0]);
  });

  it('takes only the positional lights whose mask and z window reach the item', () => {
    const lights = new Map([
      [0, positional(0, { reach: { ...DEFAULT_LIGHT_CULL_KEY, layerMin: 0, layerMax: 0, itemCullMask: 2 } })],
      [
        1,
        positional(1, { reach: { ...DEFAULT_LIGHT_CULL_KEY, layerMin: 0, layerMax: 0, zMin: 1, zMax: 4 } }),
      ],
      [2, positional(2)],
    ]);
    expect(templateOf(lights).lights).toEqual([2]);
  });

  it("takes the cap's list of the lights that meet the item when one is given", () => {
    const lights = new Map(Array.from({ length: 20 }, (_, ordinal) => [ordinal, positional(ordinal)]));
    expect(templateOf(lights, [17, 3]).lights).toEqual([17, 3]);
  });

  it('rewrites its lights in place when the cap hands it another list', () => {
    const lights = new Map(Array.from({ length: 20 }, (_, ordinal) => [ordinal, positional(ordinal)]));
    const template = templateOf(lights, [17, 3]);
    template.take([4]);
    expect(template.lights).toEqual([4]);
  });

  it("masks the lights whose shadow_item_cull_mask meets the item's light_mask", () => {
    const lights = new Map([
      [0, positional(0, { shadowItemCullMask: 0b01 })],
      [1, positional(1, { shadowItemCullMask: 0b10 })],
      [2, positional(2)],
    ]);
    expect([...templateOf(lights).shadowMasked]).toEqual([0]);
  });
});
