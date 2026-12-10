import { perObject } from '@textscene/utils/perObject';
import { reachesCanvasLayer } from './lightCullKey.js';
import {
  directionalListOrder,
  positionalCandidates,
  positionalListOrder,
  type CanvasLightDeclaration,
  type ItemPlacement,
} from './itemLightList.js';
import type { CanvasLightRows } from './lightRows.js';
import type { ItemLighting } from '../canvasShader/canvasShaderDraw.js';

/** A lit item as Godot's canvas template draws it (`renderer_canvas_render_rd.cpp:2366-2391`). */
export interface ItemTemplateLighting extends ItemLighting {
  /** Whether the item draws with `use_lighting`: a light reaches it. */
  readonly isLit: boolean;
}

/** The lights a canvas layer can list, in Godot's order: each render lists those on screen. */
export interface LayerLightCandidates {
  /** The directional lights by slot: `canvas_data.directional_light_count` counts the listed ones. */
  readonly directional: readonly number[];
  /** The positional lights by sequence. */
  readonly positional: readonly number[];
}

/** Each `lights` state's orders by layer, collected with the state. */
const ordersOf = perObject((lights: ReadonlyMap<number, CanvasLightDeclaration>) => ({
  positional: positionalListOrder(lights),
  directional: directionalListOrder(lights),
  byLayer: new Map<number, LayerLightCandidates>(),
}));

/**
 * The directional lights by slot, then the positional ones by sequence, that reach `layer`.
 * @perFrame
 */
export function layerLightCandidates(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  layer: number
): LayerLightCandidates {
  const orders = ordersOf(lights);
  return orders.byLayer.get(layer) ?? collectCandidates(lights, orders, layer);
}

/**
 * Lists the candidates of `layer` and keeps them with the orders of their state.
 * @notPerFrame a layer collects its candidates once for each state of the lights
 */
function collectCandidates(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  orders: ReturnType<typeof ordersOf>,
  layer: number
): LayerLightCandidates {
  const onLayer = (ordinal: number) => reachesCanvasLayer(lights.get(ordinal)!.reach, layer);
  const candidates = {
    directional: orders.directional.filter(onLayer),
    positional: orders.positional.filter(onLayer),
  };
  orders.byLayer.set(layer, candidates);
  return candidates;
}

/**
 * What a template draw reads of one lit item's lights (`renderer_canvas_render_rd.cpp:2366-2391`).
 * The item builds one for each state of its lights, and the cap rewrites its list in the frame it lists it.
 */
export class ItemTemplateLights implements ItemTemplateLighting {
  lights: readonly number[] = [];
  shadowMasked: ReadonlySet<number> = new Set();

  constructor(
    readonly rows: CanvasLightRows,
    readonly layer: number,
    readonly isLit: boolean,
    private readonly declared: ReadonlyMap<number, CanvasLightDeclaration>,
    private readonly placement: ItemPlacement,
    godotLights: readonly number[] | null
  ) {
    this.take(godotLights);
  }

  /** Takes the cap's `godotLights`, or every light that reaches the item for null. */
  take(godotLights: readonly number[] | null): void {
    this.lights = itemTemplateLights(this.declared, this.placement, godotLights);
    this.shadowMasked = itemShadowMasked(this.declared, this.lights, this.placement.lightMask);
  }
}

/** An item's positional lights in loop order: the cap's `godotLights`, else all that reach it (`:2366`). */
export function itemTemplateLights(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  placement: ItemPlacement,
  godotLights: readonly number[] | null
): readonly number[] {
  return godotLights ?? positionalCandidates(lights, ordersOf(lights).positional, placement);
}

/** The lights of `ordinals` whose shadow reaches `lightMask` (`renderer_canvas_render_rd.cpp:2376`). */
export function itemShadowMasked(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  ordinals: readonly number[],
  lightMask: number
): ReadonlySet<number> {
  return new Set(
    ordinals.filter((ordinal) => ((lights.get(ordinal)?.shadowItemCullMask ?? 0) & lightMask) !== 0)
  );
}
