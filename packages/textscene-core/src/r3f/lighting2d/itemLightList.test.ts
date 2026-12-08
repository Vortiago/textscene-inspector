/**
 * Godot builds each item's light list in `renderer_canvas_render_rd.cpp:2366-2385`: every light
 * whose mask, z window and rect reach the item, with a shadow flag where the item's `light_mask`
 * meets the light's `item_shadow_mask`. Directional lights reach every item on their layers
 * (`canvas.glsl:727-760`). These tests pin the list the previewer accumulates one buffer for.
 */

import { describe, it, expect } from 'vitest';
import { DEFAULT_LIGHT_CULL_KEY, directionalLightCullKey, type LightCullKey } from './lightCullKey';
import { MAX_POSITIONAL_LIGHTS_PER_ITEM } from '../../godot/rendering/rendering';
import {
  meetingLightsInto,
  crowdedLightsInto,
  positionalCandidates,
  positionalListOrder,
  drawsInPass,
  planLightLists,
  placementId,
  type CanvasLightDeclaration,
  type ItemPlacement,
  type LightListEntry,
  type LitItemRead,
  type PlacementDeclarations,
} from './itemLightList';
import type { Rect2 } from '../../godot/math/rect2';

/** An item's lists, its meeting lights measured first as the cap does. */
const itemPositionalLights = (
  candidates: readonly number[],
  itemRect: Rect2,
  lightRects: ReadonlyMap<number, Rect2>
) => {
  const meeting = meetingLightsInto([], candidates, itemRect, lightRects);
  if (meeting.length <= MAX_POSITIONAL_LIGHTS_PER_ITEM) return { positional: null, godot: meeting };
  return crowdedLightsInto({ positional: [], godot: [] }, candidates, meeting);
};

function key(overrides: Partial<LightCullKey> = {}): LightCullKey {
  return { ...DEFAULT_LIGHT_CULL_KEY, ...overrides };
}

function light(overrides: Partial<CanvasLightDeclaration> = {}): CanvasLightDeclaration {
  return {
    reach: key(),
    sequence: 0,
    shadowItemCullMask: null,
    tintsShadow: false,
    mixes: false,
    ...overrides,
  };
}

const ITEM: ItemPlacement = { lightMask: 1, z: 0, layer: 0, takenLights: null };

function lights(...declarations: CanvasLightDeclaration[]): ReadonlyMap<number, CanvasLightDeclaration> {
  return new Map(declarations.map((declaration, ordinal) => [ordinal, declaration]));
}

/** Each placement and what its items read. */
function placements(
  ...items: [ItemPlacement, ...LitItemRead[]][]
): ReadonlyMap<string, PlacementDeclarations> {
  return new Map(
    items.map(([placement, ...reads]) => [placementId(placement), { placement, reads: new Set(reads) }])
  );
}

/** The list an item at `item` takes, as the plan for its placement holds it. */
function listAt(
  all: ReadonlyMap<number, CanvasLightDeclaration>,
  item: ItemPlacement
): readonly LightListEntry[] {
  return planLightLists(all, placements([item, 'plain']))[0]?.entries ?? [];
}

describe('the light list of an item', () => {
  it('lists every light that reaches the item, by ordinal', () => {
    const list = listAt(lights(light(), light()), ITEM);
    expect(list.map((entry) => entry.ordinal)).toEqual([0, 1]);
  });

  it('lists lights of different cull masks together, so one buffer applies them in order', () => {
    const list = listAt(lights(light(), light({ reach: key({ itemCullMask: 2 }) })), {
      ...ITEM,
      lightMask: 3,
    });
    expect(list.map((entry) => entry.ordinal)).toEqual([0, 1]);
  });

  it('leaves out a light the cull test rejects', () => {
    const list = listAt(lights(light({ reach: key({ zMax: -1 }) }), light()), ITEM);
    expect(list.map((entry) => entry.ordinal)).toEqual([1]);
  });

  it('is empty for an item no light reaches', () => {
    expect(listAt(lights(light()), { ...ITEM, lightMask: 512 })).toEqual([]);
  });

  it('lists a directional light for an item of any light_mask', () => {
    const sun = light({ reach: directionalLightCullKey(0, 0) });
    expect(listAt(lights(sun), { ...ITEM, lightMask: 0 })).toHaveLength(1);
  });

  it('shadows an item whose light_mask meets the shadow_item_cull_mask', () => {
    const [entry] = listAt(lights(light({ reach: key({ itemCullMask: 3 }), shadowItemCullMask: 2 })), {
      ...ITEM,
      lightMask: 2,
    });
    expect(entry!.unshadowed).toBe(false);
  });

  it('leaves an item unshadowed whose light_mask misses the shadow_item_cull_mask', () => {
    const [entry] = listAt(lights(light({ reach: key({ itemCullMask: 3 }), shadowItemCullMask: 2 })), ITEM);
    expect(entry!.unshadowed).toBe(true);
  });

  it('draws a light that casts nothing as authored', () => {
    const [entry] = listAt(lights(light()), ITEM);
    expect(entry!.unshadowed).toBe(false);
  });
});

describe('the light list of an item under the per-item cap', () => {
  it('leaves out a positional light the item does not take', () => {
    const list = listAt(lights(light(), light()), { ...ITEM, takenLights: [1] });
    expect(list.map((entry) => entry.ordinal)).toEqual([1]);
  });

  it('keeps a directional light the item takes, which the cap does not count', () => {
    const sun = light({ reach: directionalLightCullKey(0, 0), sequence: null });
    const list = listAt(lights(sun, light()), { ...ITEM, takenLights: [0] });
    expect(list.map((entry) => entry.ordinal)).toEqual([0]);
  });

  it('leaves out a directional light the item does not take', () => {
    const sun = light({ reach: directionalLightCullKey(0, 0), sequence: null });
    const list = listAt(lights(sun, light()), { ...ITEM, takenLights: [1] });
    expect(list.map((entry) => entry.ordinal)).toEqual([1]);
  });
});

const CAP = MAX_POSITIONAL_LIGHTS_PER_ITEM;

describe('crowdedLightsInto', () => {
  const range = (count: number, from = 0) => Array.from({ length: count }, (_, index) => from + index);

  it('hands the template the first 15 meeting lights, and the classic pass the rest of the candidates', () => {
    const candidates = range(CAP + 3);
    const lists = crowdedLightsInto({ positional: [], godot: [] }, candidates, candidates);
    expect(lists).toEqual({ positional: range(CAP), godot: range(CAP) });
  });

  it('keeps a candidate that meets no item in the classic list, wherever it sits', () => {
    const candidates = range(CAP + 2);
    const meeting = candidates.filter((ordinal) => ordinal !== 3);
    const lists = crowdedLightsInto({ positional: [], godot: [] }, candidates, meeting);
    expect(lists.positional).toEqual(range(CAP + 1));
    expect(lists.godot).toEqual(meeting.slice(0, CAP));
  });

  it('rewrites lists a longer earlier call filled, keeping no stale entry (edge case)', () => {
    const into = { positional: range(40, 100), godot: range(40, 100) };
    const candidates = range(CAP + 1);
    crowdedLightsInto(into, candidates, candidates);
    expect(into).toEqual({ positional: range(CAP), godot: range(CAP) });
  });
});

const ITEM_RECT: Rect2 = { x: 0, y: 0, w: 10, h: 10 };
const OVER_ITEM: Rect2 = { x: -5, y: -5, w: 10, h: 10 };
const PAST_ITEM: Rect2 = { x: 20, y: 20, w: 10, h: 10 };

/** `count` positional lights in tree order, ordinal `n` at sequence `n`. */
function positionalLights(count: number): ReadonlyMap<number, CanvasLightDeclaration> {
  return lights(...Array.from({ length: count }, (_, sequence) => light({ sequence })));
}

function rectsOver(ordinals: Iterable<number>, rect = OVER_ITEM): Map<number, Rect2> {
  return new Map([...ordinals].map((ordinal) => [ordinal, rect]));
}

function candidatesAt(declared: ReadonlyMap<number, CanvasLightDeclaration>, item: ItemPlacement): number[] {
  return positionalCandidates(declared, positionalListOrder(declared), item);
}

describe('positionalCandidates', () => {
  it('lists every positional light that reaches the placement, past the cap too', () => {
    expect(candidatesAt(positionalLights(CAP + 1), ITEM)).toHaveLength(CAP + 1);
  });

  it('orders by sequence, not by ordinal', () => {
    expect(candidatesAt(lights(light({ sequence: 1 }), light({ sequence: 0 })), ITEM)).toEqual([1, 0]);
  });

  it('breaks a sequence tie by ordinal', () => {
    expect(candidatesAt(lights(light(), light()), ITEM)).toEqual([0, 1]);
  });

  it('leaves out a light the cull test rejects', () => {
    const all = lights(light({ reach: key({ itemCullMask: 2 }) }), light({ sequence: 1 }));
    expect(candidatesAt(all, ITEM)).toEqual([1]);
  });

  it('leaves out a directional light, which the cap does not count', () => {
    const sun = light({ reach: directionalLightCullKey(0, 0), sequence: null });
    expect(candidatesAt(lights(sun), ITEM)).toEqual([]);
  });
});

describe('itemPositionalLights', () => {
  const ordinals = (count: number) => [...Array(count).keys()];

  it('drops the candidates that meet the item past the 15th', () => {
    const candidates = ordinals(CAP + 3);
    expect(itemPositionalLights(candidates, ITEM_RECT, rectsOver(candidates)).positional).toEqual(
      ordinals(CAP)
    );
  });

  it('keeps the candidates in their order', () => {
    const candidates = [...ordinals(CAP + 1)].reverse();
    expect(itemPositionalLights(candidates, ITEM_RECT, rectsOver(candidates)).positional).toEqual(
      candidates.slice(0, CAP)
    );
  });

  it('gives the slot of a light whose rect misses the item to the next light, and keeps the miss', () => {
    // The missing light adds nothing at the item's pixels, so the list may hold it.
    const candidates = ordinals(CAP + 2);
    const rects = rectsOver(candidates);
    rects.set(0, PAST_ITEM);
    expect(itemPositionalLights(candidates, ITEM_RECT, rects).positional).toEqual(ordinals(CAP + 1));
  });

  it('is null while the lights that meet the item fit, so it shares the placement list', () => {
    const candidates = ordinals(CAP + 5);
    const rects = rectsOver(candidates.slice(0, CAP), OVER_ITEM);
    for (const ordinal of candidates.slice(CAP)) rects.set(ordinal, PAST_ITEM);
    expect(itemPositionalLights(candidates, ITEM_RECT, rects).positional).toBeNull();
  });

  it('counts a rect that only touches the item as a miss', () => {
    const candidates = ordinals(CAP + 1);
    const rects = rectsOver(candidates);
    rects.set(0, { x: 10, y: 0, w: 10, h: 10 });
    expect(itemPositionalLights(candidates, ITEM_RECT, rects).positional).toBeNull();
  });

  it('counts a light with no rect as a miss, as it draws nothing', () => {
    const candidates = ordinals(CAP + 1);
    const rects = rectsOver(candidates);
    rects.delete(0);
    expect(itemPositionalLights(candidates, ITEM_RECT, rects).positional).toBeNull();
  });

  it("hands a template draw the first 15 lights that meet the item, as Godot's loop takes them", () => {
    const candidates = ordinals(CAP + 2);
    const rects = rectsOver(candidates);
    rects.set(0, PAST_ITEM);
    expect(itemPositionalLights(candidates, ITEM_RECT, rects).godot).toEqual(ordinals(CAP + 1).slice(1));
  });
});

describe('placementId', () => {
  it('separates two placements that take different positional lights', () => {
    expect(placementId({ ...ITEM, takenLights: [0, 1] })).not.toBe(
      placementId({ ...ITEM, takenLights: [0] })
    );
  });

  it('separates a capped placement from an uncapped one', () => {
    expect(placementId({ ...ITEM, takenLights: [] })).not.toBe(placementId(ITEM));
  });
});

describe('planLightLists', () => {
  it('gives placements with the same list one plan', () => {
    const plans = planLightLists(lights(light()), placements([ITEM, 'plain'], [{ ...ITEM, z: 3 }, 'plain']));
    expect(plans).toHaveLength(1);
    expect(plans[0]!.placementIds).toEqual([placementId(ITEM), placementId({ ...ITEM, z: 3 })]);
  });

  it('gives placements with different lists a plan each', () => {
    const plans = planLightLists(
      lights(light(), light({ reach: key({ itemCullMask: 2 }) })),
      placements([ITEM, 'plain'], [{ ...ITEM, lightMask: 3 }, 'plain'])
    );
    expect(plans.map((plan) => plan.entries.map((entry) => entry.ordinal))).toEqual([[0], [0, 1]]);
  });

  it('gives placements a plan each when their lists differ only in one shadow state', () => {
    const all = lights(light({ reach: key({ itemCullMask: 3 }), shadowItemCullMask: 2 }));
    const plans = planLightLists(all, placements([ITEM, 'plain'], [{ ...ITEM, lightMask: 2 }, 'plain']));
    expect(plans.map((plan) => plan.entries[0]!.unshadowed)).toEqual([true, false]);
  });

  it('leaves out a placement no light reaches', () => {
    expect(planLightLists(lights(light()), placements([{ ...ITEM, lightMask: 2 }, 'plain']))).toEqual([]);
  });

  it('gathers what the items of every placement on the list read', () => {
    const plans = planLightLists(
      lights(light()),
      placements([ITEM, 'plain'], [{ ...ITEM, z: 3 }, 'lightOnly'])
    );
    expect([...plans[0]!.reads]).toEqual(['plain', 'lightOnly']);
  });

  it('tints a list that holds a shadowed light which tints', () => {
    const plans = planLightLists(lights(light({ tintsShadow: true })), placements([ITEM, 'plain']));
    expect(plans[0]!.tintsShadow).toBe(true);
  });

  it('does not tint a list on which the tinting light is unshadowed', () => {
    const tinting = light({ reach: key({ itemCullMask: 3 }), shadowItemCullMask: 2, tintsShadow: true });
    expect(planLightLists(lights(tinting), placements([ITEM, 'plain']))[0]!.tintsShadow).toBe(false);
  });

  it('keeps no light apart while no normal-mapped item reads the list', () => {
    expect(planLightLists(lights(light()), placements([ITEM, 'plain']))[0]!.lightsApart).toBeNull();
  });

  it('keeps the lights apart for a normal-mapped item in the order Godot applies them', () => {
    // `canvas.glsl:727` loops the directional lights by slot before `:768` loops the positional
    // lights by sequence, whatever the ordinals.
    const all = lights(
      light({ sequence: 1 }),
      light({ reach: directionalLightCullKey(0, 0), sequence: null, slot: 1 }),
      light({ sequence: 0 }),
      light({ reach: directionalLightCullKey(0, 0), sequence: null, slot: 0 })
    );
    const plans = planLightLists(all, placements([ITEM, 'plain'], [{ ...ITEM, z: 3 }, 'apart']));
    expect(plans[0]!.lightsApart?.entries.map((entry) => entry.ordinal)).toEqual([3, 1, 2, 0]);
  });

  it('keeps apart only the lights on the list', () => {
    const all = lights(light({ reach: key({ itemCullMask: 2 }) }), light());
    const plans = planLightLists(all, placements([ITEM, 'apart']));
    expect(plans[0]!.lightsApart?.entries.map((entry) => entry.ordinal)).toEqual([1]);
  });

  it('gives each light kept apart that adds a `shadow_color` its own layer as the tint layer', () => {
    const unshadowedTint = light({
      reach: key({ itemCullMask: 3 }),
      shadowItemCullMask: 2,
      tintsShadow: true,
    });
    const all = lights(light({ tintsShadow: true }), light(), unshadowedTint, light({ tintsShadow: true }));
    const apart = planLightLists(all, placements([ITEM, 'apart']))[0]!.lightsApart!;
    // One layered target holds both buffers, and a layer binds on every attachment alike.
    expect(apart.tintLayers).toEqual([0, -1, -1, 3]);
    expect(apart.tintsShadow).toBe(true);
  });

  it('adds no shadow_color attachment to a list kept apart while no light on it adds a `shadow_color`', () => {
    const apart = planLightLists(lights(light(), light()), placements([ITEM, 'apart']))[0]!.lightsApart!;
    expect(apart.tintLayers).toEqual([-1, -1]);
    expect(apart.tintsShadow).toBe(false);
  });
});

describe('the attachments of a list', () => {
  const attachmentsOf = (reads: LitItemRead[], tinting: boolean) =>
    planLightLists(lights(light({ tintsShadow: tinting })), placements([ITEM, ...reads]))[0]!.attachments;

  it('holds the ordinary buffer alone while nothing else reads the list', () => {
    expect(attachmentsOf(['plain'], false)).toEqual({ plain: 0, shadowTint: -1, lightOnly: -1, count: 1 });
  });

  it('adds the `shadow_color` buffer beside the ordinary one while a light tints', () => {
    expect(attachmentsOf(['plain'], true)).toEqual({ plain: 0, shadowTint: 1, lightOnly: -1, count: 2 });
  });

  it('adds the Light Only buffer after the `shadow_color` slot, for a list with an ordinary reader too', () => {
    expect(attachmentsOf(['plain', 'lightOnly'], true)).toEqual({
      plain: 0,
      shadowTint: 1,
      lightOnly: 2,
      count: 3,
    });
  });

  it('puts the Light Only buffer first while no ordinary item reads the list', () => {
    expect(attachmentsOf(['lightOnly'], true)).toEqual({ plain: -1, shadowTint: 1, lightOnly: 0, count: 2 });
  });

  it('has none while only normal-mapped items read the list', () => {
    expect(attachmentsOf(['apart'], true)).toBeNull();
  });
});

describe('drawsInPass', () => {
  const shadowed = { ordinal: 0, unshadowed: false };
  const escaping = { ordinal: 0, unshadowed: true };

  it('draws a light absent from the list in no pass', () => {
    for (const role of ['lit', 'unshadowed'] as const) {
      expect(drawsInPass(undefined, role)).toBe(false);
    }
  });

  it('draws the lit quad for a shadowed item and not the unshadowed one', () => {
    expect(drawsInPass(shadowed, 'lit')).toBe(true);
    expect(drawsInPass(shadowed, 'unshadowed')).toBe(false);
  });

  it('draws the unshadowed quad for an escaping item and not the lit one', () => {
    expect(drawsInPass(escaping, 'unshadowed')).toBe(true);
    expect(drawsInPass(escaping, 'lit')).toBe(false);
  });
});
