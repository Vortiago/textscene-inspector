import * as THREE from 'three';
import { computeWorldBoundingBox, currentWorldBoundingBox } from '../bounds.js';
import { visibleInTree } from '../visibleInTree.js';
import { refreshWorld } from '../worldMatrixFrame.js';
import { MAX_POSITIONAL_LIGHTS_PER_ITEM } from '../../godot/rendering/rendering.js';
import { reachesCanvasLayer } from './lightCullKey.js';
import {
  directionalListOrder,
  meetingLightsInto,
  crowdedLightsInto,
  positionalListOrder,
  placementId,
  positionalCandidates,
  type CanvasLightDeclaration,
  type ItemPlacement,
} from './itemLightList.js';
import type { PassMesh } from './lightAccumulationPass.js';
import { rect2Intersects, rect2MergeInto, type Rect2 } from '../../godot/math/rect2.js';
import { perObject } from '@textscene/utils/perObject';
import { sameElements } from '../../utils/sameElements.js';

/** A lit item as the cap sees it. */
export interface CappedItem {
  /** The item's cull placement, uncapped. */
  readonly placement: ItemPlacement;
  /** The item's own geometry, its child items left out, or null before it mounts. */
  readonly geometry: { readonly current: THREE.Object3D | null };
  /** Hands the item its whole light list (`ItemPlacement.takenLights`), or null for its placement's. */
  take(takenLights: readonly number[] | null): void;
  /** Hands a template item the first 15 positional lights that meet its rect, or null while all fit. */
  takeGodotLights(godotLights: readonly number[] | null): void;
  /** Whether a template draw reads the item's lights: only then is an uncrowded item measured. */
  readsGodotLights(): boolean;
}

interface ItemLightCap {
  readonly lights: ReadonlyMap<number, CanvasLightDeclaration>;
  /** Each registered item, with the light list it was last handed, null until crowded. */
  readonly items: Map<CappedItem, readonly number[] | null>;
  readonly passMeshes: ReadonlySet<PassMesh>;
  /**
   * The game viewport in the world: Godot lists only the lights that meet it
   * (`renderer_viewport.cpp:470`).
   */
  readonly viewport: Rect2;
  /**
   * Rewritten each frame: the world rect the items of each capped placement cover, by
   * `placementId`, so the pass clips that list's buffer to it (`lightListWindow.ts`).
   */
  readonly windows: Map<string, Rect2>;
  /** The lights a render takes on the context: `canvasLightsPerRender`. */
  readonly perRender: number;
}

/** What one `lights` state crowds. The state is immutable, so a new one builds a new entry. */
interface Crowding {
  /** The declared positional lights in list order. */
  readonly positionalOrder: readonly number[];
  /** The declared directional lights in list order. */
  readonly directionalOrder: readonly number[];
  /** The candidates at each placement, by `placementId`. */
  readonly candidates: Map<string, readonly number[]>;
  /** The candidates of each placement object, so a frame builds no id for a placement it has seen. */
  readonly candidatesOf: WeakMap<ItemPlacement, readonly number[]>;
}

/** An entry clears when its `lights` state is collected. */
const crowdingOf = perObject((lights: ReadonlyMap<number, CanvasLightDeclaration>): Crowding => {
  return {
    positionalOrder: positionalListOrder(lights),
    directionalOrder: directionalListOrder(lights),
    candidates: new Map(),
    candidatesOf: new WeakMap(),
  };
});

/** The positional lights that reach `placement`, built once for each placement. */
function placementCandidates(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  crowding: Crowding,
  placement: ItemPlacement
): readonly number[] {
  const known = crowding.candidatesOf.get(placement);
  if (known) return known;
  const id = placementId(placement);
  let candidates = crowding.candidates.get(id);
  if (!candidates) {
    candidates = positionalCandidates(lights, crowding.positionalOrder, placement);
    crowding.candidates.set(id, candidates);
  }
  crowding.candidatesOf.set(placement, candidates);
  return candidates;
}

/** Whether a light can drop from `candidates`: more than an item takes, or more lights than a render. */
function canDrop(canExceedBudget: boolean, candidates: readonly number[]): boolean {
  return canExceedBudget || candidates.length > MAX_POSITIONAL_LIGHTS_PER_ITEM;
}

/** The roles whose quad covers a light's whole reach. */
const REACH_ROLES = new Set<PassMesh['role']>(['lit', 'unshadowed']);

/** Scratch for `worldRect`, read back into a `Rect2` before the next item writes it. */
const box = new THREE.Box3();

/** Godot enables a light only while visible in the tree (light_2d.cpp:59). The pass hides the quad itself. */
const isLightShown = (quad: THREE.Object3D) => quad.parent === null || visibleInTree(quad.parent);

/** `box` as a `Rect2`, written into `rect`. An empty box gives an inverted rect, which meets none. */
function boxRectInto(rect: Rect2, { min, max }: THREE.Box3): Rect2 {
  rect.x = min.x;
  rect.y = min.y;
  rect.w = max.x - min.x;
  rect.h = max.y - min.y;
  return rect;
}

/** `userData` on the object of a lit item, whose geometry the item above it does not count. */
export const LIT_ITEM_USER_DATA = { litItem: true };

const isLitItem = (object: THREE.Object3D) => object.userData.litItem === true;

/** The world rect of `object`'s geometry into `rect`, less that of the lit items nested inside it. */
function worldRectInto(rect: Rect2, object: THREE.Object3D | null): Rect2 {
  if (!object) return boxRectInto(rect, box.makeEmpty());
  refreshWorld(object);
  currentWorldBoundingBox(object, box, isLitItem);
  return boxRectInto(rect, box);
}

/** A pass's light boxes and rects, rewritten by `lightRects` each frame, kept so a frame builds none. */
interface LightRects {
  readonly boxes: Map<number, THREE.Box3>;
  readonly rects: Map<number, Rect2>;
  /** The ordinals whose box this frame has measured, cleared at the frame's start. */
  readonly measured: Set<number>;
  /** The rect a light off the viewport is measured into, so a light off it builds none each frame. */
  spare: Rect2;
}

const lightRectsOf = perObject((_passMeshes: ReadonlySet<PassMesh>): LightRects => ({
  boxes: new Map(),
  rects: new Map(),
  measured: new Set(),
  spare: { x: 0, y: 0, w: 0, h: 0 },
}));

/** Scratch for one quad's box in `lightRects`, read into its light's box before the next quad. */
const quadBox = new THREE.Box3();

/**
 * Each listed light's rect, `Light2D`'s `rect_cache`: where its quads land. A light whose rect
 * misses `viewport` is off Godot's list (`renderer_viewport.cpp:390,470`), so it has none here.
 */
function lightRects(passMeshes: ReadonlySet<PassMesh>, viewport: Rect2): ReadonlyMap<number, Rect2> {
  const kept = lightRectsOf(passMeshes);
  const { boxes, rects, measured } = kept;
  measured.clear();
  passMeshes.forEach(({ mesh, ordinal, role }) => {
    if (!REACH_ROLES.has(role) || !isLightShown(mesh)) return;
    let box = boxes.get(ordinal);
    if (!box) boxes.set(ordinal, (box = new THREE.Box3()));
    if (measured.has(ordinal)) box.union(computeWorldBoundingBox(mesh, quadBox));
    else computeWorldBoundingBox(mesh, box);
    measured.add(ordinal);
  });
  boxes.forEach((_box, ordinal) => {
    if (!measured.has(ordinal)) boxes.delete(ordinal);
  });
  rects.forEach((_rect, ordinal) => {
    if (!measured.has(ordinal)) rects.delete(ordinal);
  });
  measured.forEach((ordinal) => {
    const listed = rects.get(ordinal);
    const rect = boxRectInto(listed ?? kept.spare, boxes.get(ordinal)!);
    if (!rect2Intersects(rect, viewport)) rects.delete(ordinal);
    else if (!listed) {
      rects.set(ordinal, rect);
      kept.spare = { x: 0, y: 0, w: 0, h: 0 };
    }
  });
  return rects;
}

/** What one canvas layer lists of the render's budget. */
interface LayerBudget {
  /** The directional lights on the layer's list: the first of a render's budget in list order. */
  readonly directional: readonly number[];
  /** Whether the layer reaches more directional lights than the budget lists. */
  readonly dropsDirectional: boolean;
  /** The positional lights past what the directional lights leave of the budget. */
  readonly overBudget: ReadonlySet<number>;
}

/**
 * The budget of the canvas on `layer`. Godot lists the lights in range of the layer
 * (`renderer_viewport.cpp:667-690`), the directional ones first, and drops the listed positional
 * lights whose rect meets the viewport past what they leave (`renderer_canvas_render_rd.cpp:592`).
 */
function layerBudget(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  { positionalOrder, directionalOrder }: Crowding,
  rects: ReadonlyMap<number, Rect2>,
  layer: number,
  perRender: number
): LayerBudget {
  const reached = (ordinal: number) => reachesCanvasLayer(lights.get(ordinal)!.reach, layer);
  const reachedDirectional = directionalOrder.filter(reached);
  const directional = reachedDirectional.slice(0, perRender);
  const dropsDirectional = directional.length < reachedDirectional.length;
  const budget = perRender - directional.length;
  const overBudget = new Set<number>();
  let listed = 0;
  for (const ordinal of positionalOrder) {
    if (rects.has(ordinal) && reached(ordinal) && ++listed > budget) overBudget.add(ordinal);
  }
  return { directional, dropsDirectional, overBudget };
}

/** The light lists an item takes, and the world rect it covers. */
interface CappedList {
  /** The classic list, positional then directional lights, or null for its placement's. */
  list: readonly number[] | null;
  /** The positional lights the template takes: at most 15, each meeting the item's rect (`:2369`). */
  godotLights: readonly number[];
  readonly itemRect: Rect2;
}

/** Written only by `capItemLights`: the template list each item was last handed. */
const handedGodotLights = perObject((_item: CappedItem) => ({ lights: null as readonly number[] | null }));

/**
 * What one frame works out once and shares between its items: the rect of each light, the budget
 * of each canvas layer, and the lists the items of one placement take alike.
 */
class FrameBudget {
  private readonly budgets = new Map<number, LayerBudget>();
  private readonly withinBudgets = new Map<readonly number[], readonly number[]>();
  private readonly wholeLists = new Map<readonly number[], readonly number[]>();

  constructor(
    private readonly lights: ReadonlyMap<number, CanvasLightDeclaration>,
    private readonly crowding: Crowding,
    private readonly rects: ReadonlyMap<number, Rect2>,
    private readonly perRender: number
  ) {}

  /** Rewritten by each `listOf`: the lights that meet the item, and its lists. */
  private readonly meeting: number[] = [];
  private readonly crowded = { positional: [] as number[], godot: [] as number[] };
  private readonly capped: CappedList = { list: null, godotLights: [], itemRect: { x: 0, y: 0, w: 0, h: 0 } };

  /** `item`'s lists of `candidates`, `handed` again where equal. The next call rewrites the answer. */
  listOf(item: CappedItem, candidates: readonly number[], handed: readonly number[] | null): CappedList {
    const { directional, dropsDirectional, overBudget } = this.budgetAt(item.placement.layer);
    const taken = this.withinBudget(candidates, overBudget);
    const dropsLight = taken !== candidates || dropsDirectional;
    const { capped } = this;
    worldRectInto(capped.itemRect, item.geometry.current);
    const meeting = meetingLightsInto(this.meeting, taken, capped.itemRect, this.rects);
    const crowded =
      meeting.length > MAX_POSITIONAL_LIGHTS_PER_ITEM
        ? crowdedLightsInto(this.crowded, taken, meeting)
        : null;
    capped.godotLights = crowded?.godot ?? meeting;
    const positional = crowded?.positional ?? (dropsLight ? taken : null);
    capped.list = !positional
      ? null
      : positional === taken
        ? this.wholeList(taken, directional)
        : sameOrJoined(handed, positional, directional);
    return capped;
  }

  private budgetAt(layer: number): LayerBudget {
    let budget = this.budgets.get(layer);
    if (!budget)
      this.budgets.set(
        layer,
        (budget = layerBudget(this.lights, this.crowding, this.rects, layer, this.perRender))
      );
    return budget;
  }

  /** `candidates` without the lights over budget. */
  private withinBudget(candidates: readonly number[], overBudget: ReadonlySet<number>): readonly number[] {
    if (overBudget.size === 0) return candidates;
    let taken = this.withinBudgets.get(candidates);
    if (!taken) {
      const kept = candidates.filter((ordinal) => !overBudget.has(ordinal));
      taken = kept.length === candidates.length ? candidates : kept;
      this.withinBudgets.set(candidates, taken);
    }
    return taken;
  }

  /**
   * The same array for every item that takes the placement's `taken`, so its id is built once. A
   * placement sits on one canvas layer, so the directional lights of `taken` are that layer's.
   */
  private wholeList(taken: readonly number[], directional: readonly number[]): readonly number[] {
    let list = this.wholeLists.get(taken);
    if (!list) this.wholeLists.set(taken, (list = [...taken, ...directional]));
    return list;
  }
}

/** `handed` where it holds `first` then `second`, so a crowded item builds no list a still frame. */
function sameOrJoined(
  handed: readonly number[] | null,
  first: readonly number[],
  second: readonly number[]
): readonly number[] {
  const isSame =
    handed?.length === first.length + second.length &&
    holdsAt(handed, 0, first) &&
    holdsAt(handed, first.length, second);
  return isSame ? handed : [...first, ...second];
}

/** `list` holds `part` from `offset` on. Indexed, not `every`: no closure for each item each frame. */
function holdsAt(list: readonly number[], offset: number, part: readonly number[]): boolean {
  for (let index = 0; index < part.length; index++) if (list[offset + index] !== part[index]) return false;
  return true;
}

function sameLights(a: readonly number[] | null, b: readonly number[] | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return sameElements(a, b);
}

/** Hands each item its light list this frame, where it changed, and records its window. */
export function capItemLights({
  lights,
  items,
  passMeshes,
  viewport,
  windows,
  perRender,
}: ItemLightCap): void {
  const crowding = crowdingOf(lights);
  const canExceedBudget = lights.size > perRender;
  let frame: FrameBudget | null = null;
  windows.clear();
  // `forEach`, not `for...of`: a Map's iterator builds an entry array for each item each frame.
  items.forEach((handed, item) => {
    let list: readonly number[] | null = null;
    let godotLights: readonly number[] | null = null;
    const candidates = placementCandidates(lights, crowding, item.placement);
    if (item.geometry.current && (item.readsGodotLights() || canDrop(canExceedBudget, candidates))) {
      frame ??= new FrameBudget(lights, crowding, lightRects(passMeshes, viewport), perRender);
      const capped = frame.listOf(item, candidates, handed);
      ({ list, godotLights } = capped);
      if (list) recordWindow(windows, placementId(item.placement, list), capped.itemRect);
    }
    handGodotLights(item, godotLights);
    if (sameLights(list, handed)) return;
    items.set(item, list);
    item.take(list);
  });
}

function handGodotLights(item: CappedItem, godotLights: readonly number[] | null): void {
  const handed = handedGodotLights(item);
  if (sameLights(godotLights, handed.lights)) return;
  handed.lights = godotLights && [...godotLights];
  item.takeGodotLights(handed.lights);
}

function recordWindow(windows: Map<string, Rect2>, id: string, itemRect: Rect2): void {
  const window = windows.get(id);
  if (window) rect2MergeInto(window, window, itemRect);
  else windows.set(id, { ...itemRect });
}
