/**
 * The lights one canvas item takes, as Godot lists them per item (`renderer_canvas_render_rd.cpp:
 * 2366-2385`). Items with the same list read the same accumulation buffer, which applies every
 * light on the list in Godot's order, so blends that do not commute (MIX) stay exact.
 */
/*
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 */

import { MAX_POSITIONAL_LIGHTS_PER_ITEM } from '../../godot/rendering/rendering.js';
import { lightReachesItem, type LightCullKey } from './lightCullKey.js';
import { rect2Intersects, type Rect2 } from '../../godot/math/rect2.js';
import { perObject } from '@textscene/utils/perObject';
import type { LightRowSource } from './lightRows.js';
import { truncate } from '@textscene/utils/truncate';

/** What a light tells the pass about itself. */
export interface CanvasLightDeclaration {
  /** Which items the light reaches (`lightCullKey`). */
  readonly reach: LightCullKey;
  /**
   * The light's place in the positional list, its tree order. Null for a directional light, which
   * sits on a list of its own that the per-item cap does not count.
   */
  readonly sequence: number | null;
  /**
   * A directional light's place in the directional list, its draw order. Absent for a positional
   * light. A directional light without one ranks first, ahead of the lights that have one.
   */
  readonly slot?: number;
  /**
   * `Light2D.shadow_item_cull_mask` while a positional light casts a shadow, else null. A
   * directional light's shadow reaches every item, so it declares null.
   */
  readonly shadowItemCullMask: number | null;
  /** Whether the light adds a `shadow_color` where it is blocked. */
  readonly tintsShadow: boolean;
  /** Whether the light blends by MIX, which a normal-mapped item reads to shade it. */
  readonly mixes: boolean;
  /** The light's row of `light_array`, which a lit template draw reads. */
  readonly rowSource?: LightRowSource;
}

/** Where an item sits for the cull test: its `light_mask`, `z_final` and canvas layer. */
export interface ItemPlacement {
  readonly lightMask: number;
  readonly z: number;
  readonly layer: number;
  /**
   * The ordinals of the lights on the item's list, the positional ones from `itemPositionalLights`,
   * while more than 15 meet its rect or the render's budget drops one. Null otherwise: the item then
   * reads its placement's list.
   */
  readonly takenLights: readonly number[] | null;
}

/** The ordinals of the lights `rankOf` ranks, in list order: rank, then ordinal. */
function listOrder(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  rankOf: (light: CanvasLightDeclaration) => number | null
): number[] {
  const listed: { ordinal: number; rank: number }[] = [];
  for (const [ordinal, light] of lights) {
    const rank = rankOf(light);
    if (rank !== null) listed.push({ ordinal, rank });
  }
  listed.sort((a, b) => a.rank - b.rank || a.ordinal - b.ordinal);
  return listed.map((light) => light.ordinal);
}

/** The positional lights in list order: sequence, then ordinal. */
export function positionalListOrder(lights: ReadonlyMap<number, CanvasLightDeclaration>): number[] {
  return listOrder(lights, (light) => light.sequence);
}

/** The directional lights in list order: slot, then ordinal. */
export function directionalListOrder(lights: ReadonlyMap<number, CanvasLightDeclaration>): number[] {
  return listOrder(lights, (light) => (light.sequence === null ? (light.slot ?? 0) : null));
}

/**
 * The positional lights of `positionalOrder` that pass the cull test at `item`, in list order.
 * More than `MAX_POSITIONAL_LIGHTS_PER_ITEM` crowds the placement, so each item's rect picks.
 * @perFrame
 */
export function positionalCandidates(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  positionalOrder: readonly number[],
  item: ItemPlacement
): number[] {
  const candidates: number[] = [];
  for (let index = 0; index < positionalOrder.length; index++) {
    const ordinal = positionalOrder[index]!;
    const { reach } = lights.get(ordinal)!;
    if (lightReachesItem(reach, item.lightMask, item.z, item.layer)) candidates.push(ordinal);
  }
  return candidates;
}

/** An item's positional lights: the classic pass's list, and the list a template draw takes. */
export interface ItemPositionalLights {
  /** The candidates less those meeting the item past the 15th, so items share lists. */
  readonly positional: number[];
  /** The first 15 candidates that meet the item, as Godot's loop takes them. */
  readonly godot: number[];
}

/**
 * Godot's per-item light loop (renderer_canvas_render_rd.cpp:2366) for an item more than 15 lights meet.
 * @perFrame
 */
export function crowdedLightsInto(
  into: ItemPositionalLights,
  candidates: readonly number[],
  meeting: readonly number[]
): ItemPositionalLights {
  const { positional, godot } = into;
  for (let index = 0; index < MAX_POSITIONAL_LIGHTS_PER_ITEM; index++) godot[index] = meeting[index]!;
  truncate(godot, MAX_POSITIONAL_LIGHTS_PER_ITEM);
  let dropped = MAX_POSITIONAL_LIGHTS_PER_ITEM;
  let kept = 0;
  for (let index = 0; index < candidates.length; index++) {
    if (candidates[index] === meeting[dropped]) dropped++;
    else positional[kept++] = candidates[index]!;
  }
  truncate(positional, kept);
  return into;
}

/**
 * Fills `into` with the `candidates` whose light rect meets `itemRect`, in order, and answers it.
 * @perFrame
 */
export function meetingLightsInto(
  into: number[],
  candidates: readonly number[],
  itemRect: Rect2,
  lightRects: ReadonlyMap<number, Rect2>
): number[] {
  // Past a cursor, not cleared first: an empty list drops the storage each item would build again.
  let meeting = 0;
  for (let index = 0; index < candidates.length; index++)
    if (meetsItem(candidates[index]!, itemRect, lightRects)) into[meeting++] = candidates[index]!;
  truncate(into, meeting);
  return into;
}

/** @perFrame */
function meetsItem(ordinal: number, itemRect: Rect2, lightRects: ReadonlyMap<number, Rect2>): boolean {
  const lightRect = lightRects.get(ordinal);
  return lightRect !== undefined && rect2Intersects(itemRect, lightRect);
}

/** One light on an item's list. */
export interface LightListEntry {
  /** The light's ordinal on the canvas (`register`). */
  readonly ordinal: number;
  /**
   * True where the light casts but the item's `light_mask` misses its `shadow_item_cull_mask`:
   * `canvas.glsl:806` then applies the light without its shadow.
   */
  readonly unshadowed: boolean;
}

/** Whether `light` is on `item`'s list: it passes the cull test and, if the list is capped, the item takes it. */
function itemTakesLight(
  light: CanvasLightDeclaration,
  ordinal: number,
  item: ItemPlacement,
  taken: ReadonlySet<number> | null
): boolean {
  return reachesPlacement(light, item) && (taken === null || taken.has(ordinal));
}

/** Whether a light on the canvas passes the cull test for `item`, its rect left out. */
export function isReachedByAnyLight(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  item: ItemPlacement
): boolean {
  for (const light of lights.values()) if (reachesPlacement(light, item)) return true;
  return false;
}

const reachesPlacement = (light: CanvasLightDeclaration, item: ItemPlacement) =>
  lightReachesItem(light.reach, item.lightMask, item.z, item.layer);

/** The lights on `item`'s list, in ordinal order. */
function itemLightList(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  item: ItemPlacement
): LightListEntry[] {
  const list: LightListEntry[] = [];
  const taken = item.takenLights && new Set(item.takenLights);
  for (const [ordinal, light] of lights) {
    if (!itemTakesLight(light, ordinal, item, taken)) continue;
    const shadowMask = light.shadowItemCullMask;
    list.push({ ordinal, unshadowed: shadowMask !== null && (shadowMask & item.lightMask) === 0 });
  }
  return list.sort((a, b) => a.ordinal - b.ordinal);
}

/** A canonical string for a list, so two items with the same list share a buffer. */
function lightListId(list: readonly LightListEntry[]): string {
  return list.map((entry) => `${entry.ordinal}${entry.unshadowed ? 'u' : 's'}`).join(',');
}

/** The list as a string, once per list: the lists of one frame are shared between items. */
const takenLightsId = perObject((takenLights: readonly number[]) => takenLights.join(','));

/**
 * A string for a placement, for use as a Map key.
 * @perFrame
 */
export function placementId(item: ItemPlacement, takenLights = item.takenLights): string {
  const taken = takenLights ? takenLightsId(takenLights) : '*';
  return `${item.lightMask}|${item.z}|${item.layer}|${taken}`;
}

/**
 * The accumulation a lit item reads: the ordinary one, the one seeded from white for a Light Only
 * item, or each light apart for a normal-mapped item, whatever its light mode.
 */
export type LitItemRead = 'plain' | 'lightOnly' | 'apart';

/** One placement the canvas holds a lit item at, and what its items read. */
export interface PlacementDeclarations {
  readonly placement: ItemPlacement;
  readonly reads: ReadonlySet<LitItemRead>;
}

/** One list the pass accumulates, and the placements that read it. */
export interface LightListPlan {
  /** `lightListId` of the entries. */
  readonly id: string;
  readonly entries: readonly LightListEntry[];
  readonly placementIds: readonly string[];
  /** What the list's items read, so the pass draws only those buffers. */
  readonly reads: ReadonlySet<LitItemRead>;
  /** Whether a light that tints its shadow shadows the list, so it needs the `shadow_color` buffer. */
  readonly tintsShadow: boolean;
  /** The buffers an ordinary or Light Only item reads, or null while only normal-mapped items read the list. */
  readonly attachments: ListAttachments | null;
  /** The lights kept apart, while a normal-mapped item reads the list. Null otherwise. */
  readonly lightsApart: ApartLightPlan | null;
}

/**
 * Which attachment of a list's one target holds each buffer an item of the list reads, or -1 for a
 * buffer it holds none of. A light quad writes its outputs to locations 0 (light), 1
 * (`shadow_color`) and 2 (Light Only), and an output with no attachment is dropped, so a list takes
 * only the buffers it reads. A list no ordinary item reads keeps its Light Only buffer at 0, which
 * the quad writes the same term to.
 */
export interface ListAttachments {
  readonly plain: number;
  readonly shadowTint: number;
  readonly lightOnly: number;
  /** How many attachments the target needs. */
  readonly count: number;
}

/** The attachments of a layered target that keeps the lights of a list apart: the light, then the `shadow_color`. */
export const APART_ATTACHMENTS = { light: 0, shadowTint: 1 } as const;

/** The attachments a list needs for what its items `reads`, or null while none reads a summed buffer. */
function listAttachments(reads: ReadonlySet<LitItemRead>, tintsShadow: boolean): ListAttachments | null {
  const plain = reads.has('plain');
  const lightOnly = reads.has('lightOnly');
  if (!plain && !lightOnly) return null;
  // Beside an ordinary buffer the Light Only one comes last, after the `shadow_color` slot. A list
  // that reads both without a tint leaves that slot unread: one buffer more, in place of a second
  // pass over every light.
  return {
    plain: plain ? 0 : -1,
    shadowTint: tintsShadow ? 1 : -1,
    lightOnly: lightOnly ? (plain ? 2 : 0) : -1,
    count: plain && lightOnly ? 3 : tintsShadow ? 2 : 1,
  };
}

/** The lights of a list a normal-mapped item reads, each accumulated alone into a layer. */
export interface ApartLightPlan {
  /** The entries in layer order, which is the order Godot applies them. */
  readonly entries: readonly LightListEntry[];
  /**
   * Each entry's layer in the `shadow_color` attachment, or -1 for a light that adds none. The
   * attachment sits beside the light's in one layered target, which binds one layer on both, so a
   * light's tint layer is its own.
   */
  readonly tintLayers: readonly number[];
  /** Whether any light adds a `shadow_color`, so the target needs the attachment. */
  readonly tintsShadow: boolean;
}

/** Whether `entry`'s light adds a `shadow_color` on its list: it tints, and shadows the list. */
function entryTintsShadow(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  entry: LightListEntry
): boolean {
  return !entry.unshadowed && lights.get(entry.ordinal)!.tintsShadow;
}

/**
 * `entries` in the order `canvas.glsl` applies them: the directional lights by slot (`:727`), then
 * the positional lights by sequence (`:768`).
 */
function applicationOrder(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  entries: readonly LightListEntry[]
): LightListEntry[] {
  const byOrdinal = new Map(entries.map((entry) => [entry.ordinal, entry]));
  return [...directionalListOrder(lights), ...positionalListOrder(lights)]
    .map((ordinal) => byOrdinal.get(ordinal))
    .filter((entry) => entry !== undefined);
}

function apartLightPlan(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  entries: readonly LightListEntry[]
): ApartLightPlan {
  const ordered = applicationOrder(lights, entries);
  const tintLayers = ordered.map((entry, layer) => (entryTintsShadow(lights, entry) ? layer : -1));
  return { entries: ordered, tintLayers, tintsShadow: tintLayers.some((layer) => layer >= 0) };
}

/** The lists the canvas's lit placements take, one plan per distinct list, empty lists left out. */
export function planLightLists(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  placements: ReadonlyMap<string, PlacementDeclarations>
): LightListPlan[] {
  const lists = new Map<
    string,
    { entries: LightListEntry[]; placementIds: string[]; reads: Set<LitItemRead> }
  >();
  for (const [id, { placement, reads }] of placements) {
    const entries = itemLightList(lights, placement);
    if (entries.length === 0) continue;
    const listId = lightListId(entries);
    const list = lists.get(listId) ?? { entries, placementIds: [], reads: new Set<LitItemRead>() };
    list.placementIds.push(id);
    for (const read of reads) list.reads.add(read);
    lists.set(listId, list);
  }
  return [...lists].map(([id, { entries, placementIds, reads }]) => {
    const tintsShadow = entries.some((entry) => entryTintsShadow(lights, entry));
    return {
      id,
      entries,
      placementIds,
      reads,
      tintsShadow,
      attachments: listAttachments(reads, tintsShadow),
      lightsApart: reads.has('apart') ? apartLightPlan(lights, entries) : null,
    };
  });
}

/**
 * What a light mesh is to the pass. A light's `lit` quad draws its authored shadow, and `unshadowed`
 * is its quad without the shadow. Either writes the light, `shadow_color` and Light Only terms of
 * every buffer in one draw, with one alpha, so a MIX light scales all of them.
 */
export type PassMeshRole = 'lit' | 'unshadowed';

/**
 * Whether a light's mesh of `role` draws over a list holding `entry`: the entry's shadow state picks the quad.
 * @perFrame
 */
export function drawsInPass(entry: LightListEntry | undefined, role: PassMeshRole): boolean {
  return entry !== undefined && (role === 'unshadowed') === entry.unshadowed;
}
