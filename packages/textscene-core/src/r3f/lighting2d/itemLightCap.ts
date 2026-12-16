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
import {
  rect2FromCornersInto,
  rect2Intersects,
  rect2MergeInto,
  rect2SetInto,
  ZERO_RECT,
  type Rect2,
} from '../../godot/math/rect2.js';
import { perObject } from '@textscene/utils/perObject';
import { sameElements } from '../../utils/sameElements.js';

/** A lit item as the cap sees it. */
export interface CappedItem {
  /** The item's cull placement, uncapped. */
  readonly placement: ItemPlacement;
  /** The item's own geometry, its child items left out, or null before it mounts. */
  readonly geometry: { readonly current: THREE.Object3D | null };
  /** Moves the item to its whole light list (`ItemPlacement.takenLights`), or to its placement's for null. */
  take(takenLights: readonly number[] | null): void;
  /** Binds the list the item reads, once the pass has planned the lists of the frame. */
  bindList(): void;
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
  /** `clip_rect` in the world: Godot lists only the lights that meet it (`renderer_viewport.cpp:470`). */
  readonly viewport: Rect2;
  /**
   * Rewritten each frame: the world rect the items of each capped placement cover, by
   * `placementId`, so the pass clips that list's buffer to it (`lightListWindow.ts`).
   */
  readonly windows: Map<string, Rect2>;
  /** The lights a render takes on the context: `canvasLightsPerRender`. */
  readonly perRender: number;
  /** Written in each frame: the items the cap moved to another list, which the pass binds once planned. */
  readonly moved: Set<CappedItem>;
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

/**
 * The positional lights that reach `placement`, built once for each placement.
 * @perFrame
 */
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

/** Scratch for `worldRectInto`, read back into a `Rect2` before the next item writes it. */
const box = new THREE.Box3();

/**
 * Godot enables a light only while visible in the tree (light_2d.cpp:59). The pass hides the quad itself.
 * @perFrame
 */
const isLightShown = (quad: THREE.Object3D) => quad.parent === null || visibleInTree(quad.parent);

/**
 * `box` as a `Rect2`, written into `rect`. An empty box gives an inverted rect, which meets none.
 * @perFrame
 */
function boxRectInto(rect: Rect2, { min, max }: THREE.Box3): Rect2 {
  return rect2FromCornersInto(rect, min.x, min.y, max.x, max.y);
}

/** `userData` on the object of a lit item, whose geometry the item above it does not count. */
export const LIT_ITEM_USER_DATA = { litItem: true };

/** @perFrame */
const isLitItem = (object: THREE.Object3D) => object.userData.litItem === true;

/**
 * The world rect of `object`'s geometry into `rect`, less that of the lit items nested inside it.
 * @perFrame
 */
function worldRectInto(rect: Rect2, object: THREE.Object3D | null): Rect2 {
  if (!object) return boxRectInto(rect, box.makeEmpty());
  refreshWorld(object);
  currentWorldBoundingBox(object, box, isLitItem);
  return boxRectInto(rect, box);
}

/** Counts changes to any pass's listed lights, so a kept budget can tell a new listing from its own. */
let listings = 0;

/** A pass's light boxes and rects, rewritten by `lightRects` each frame, kept so a frame builds none. */
interface LightRects {
  readonly boxes: Map<number, THREE.Box3>;
  readonly rects: Map<number, Rect2>;
  /** The frame each light's box was last measured in, against `frame`. */
  readonly measuredIn: Map<number, number>;
  frame: number;
  /** Moves when a light joins or leaves `rects`: the layer budgets read only which lights it lists. */
  listing: number;
  /** The rect a light off the viewport is measured into, so a light off it builds none each frame. */
  spare: Rect2;
  /** The viewport `lightRects` lists against in this frame. */
  viewport: Rect2;
}

const lightRectsOf = perObject((_passMeshes: ReadonlySet<PassMesh>): LightRects => ({
  boxes: new Map(),
  rects: new Map(),
  measuredIn: new Map(),
  frame: 0,
  listing: ++listings,
  spare: { x: 0, y: 0, w: 0, h: 0 },
  viewport: ZERO_RECT,
}));

/** Scratch for one quad's box in `lightRects`, read into its light's box before the next quad. */
const quadBox = new THREE.Box3();

/**
 * Each listed light's rect, `Light2D`'s `rect_cache`: where its quads land. A light whose rect
 * misses `viewport` is off Godot's list (`renderer_viewport.cpp:390,470`), so it has none here.
 * @perFrame
 */
function lightRects(passMeshes: ReadonlySet<PassMesh>, viewport: Rect2): LightRects {
  const kept = lightRectsOf(passMeshes);
  kept.frame += 1;
  kept.viewport = viewport;
  passMeshes.forEach(measurePassMesh, kept);
  kept.boxes.forEach(listMeasuredLight, kept);
  return kept;
}

/** Unions the box of `passMesh` into its light's, in the frame `this` measures. */
function measurePassMesh(this: LightRects, { mesh, ordinal, role }: PassMesh): void {
  if (!REACH_ROLES.has(role) || !isLightShown(mesh)) return;
  let box = this.boxes.get(ordinal);
  // eslint-disable-next-line frame/no-garbage -- retained until the light leaves the pass.
  if (!box) this.boxes.set(ordinal, (box = new THREE.Box3()));
  if (this.measuredIn.get(ordinal) === this.frame) box.union(computeWorldBoundingBox(mesh, quadBox));
  else computeWorldBoundingBox(mesh, box);
  this.measuredIn.set(ordinal, this.frame);
}

/** Lists the rect of a light measured in this frame, and drops a light that no quad measured. */
function listMeasuredLight(this: LightRects, box: THREE.Box3, ordinal: number): void {
  const isMeasured = this.measuredIn.get(ordinal) === this.frame;
  if (!isMeasured) {
    this.boxes.delete(ordinal);
    this.measuredIn.delete(ordinal);
  }
  const listed = this.rects.get(ordinal);
  const rect = isMeasured ? boxRectInto(listed ?? this.spare, box) : null;
  const isInView = rect !== null && rect2Intersects(rect, this.viewport);
  if (isInView === (listed !== undefined)) return;
  if (isInView) {
    this.rects.set(ordinal, rect);
    this.spare = { x: 0, y: 0, w: 0, h: 0 };
  } else this.rects.delete(ordinal);
  this.listing = ++listings;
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
 * @notPerFrame a layer builds its budget when its listing or the render's budget changes
 */
function layerBudget(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  { positionalOrder, directionalOrder }: Crowding,
  rects: ReadonlyMap<number, Rect2>,
  layer: number,
  perRender: number
): LayerBudget {
  /** @perFrame */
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
  itemRect: Rect2;
}

/** An entry clears when its `lights` state is collected. */
const frameBudgetOf = perObject(
  (lights: ReadonlyMap<number, CanvasLightDeclaration>) => new FrameBudget(lights, crowdingOf(lights))
);

/** Written only by `listOf`: each item's world rect, kept so a still item writes no number. */
const itemRectOf = perObject((_item: CappedItem): Rect2 => ({ x: 0, y: 0, w: 0, h: 0 }));

/** Written only by `capItemLights`: the template list each item was last handed. */
const handedGodotLights = perObject((_item: CappedItem) => ({ lights: null as readonly number[] | null }));

/** A frame's layer budgets and shared lists, kept while the listed lights and the render's budget stay. */
class FrameBudget {
  private readonly budgets = new Map<number, LayerBudget>();
  private readonly withinBudgets = new Map<readonly number[], readonly number[]>();
  private readonly wholeLists = new Map<readonly number[], readonly number[]>();
  private rects: ReadonlyMap<number, Rect2> = new Map();
  private listing = 0;
  private perRender = 0;

  /** @perFrame */
  constructor(
    private readonly lights: ReadonlyMap<number, CanvasLightDeclaration>,
    private readonly crowding: Crowding
  ) {}

  /** Starts a frame over `lights`' rects and the render's budget. */
  begin({ rects, listing }: LightRects, perRender: number): this {
    this.rects = rects;
    if (listing === this.listing && perRender === this.perRender) return this;
    this.listing = listing;
    this.perRender = perRender;
    this.budgets.clear();
    this.withinBudgets.clear();
    this.wholeLists.clear();
    return this;
  }

  /** Rewritten by each `listOf`: the lights that meet the item, and its lists. */
  private readonly meeting: number[] = [];
  private readonly crowded = { positional: [] as number[], godot: [] as number[] };
  private readonly capped: CappedList = { list: null, godotLights: [], itemRect: ZERO_RECT };

  /** `item`'s lists of `candidates`, `handed` again where equal. The next call rewrites the answer. */
  listOf(item: CappedItem, candidates: readonly number[], handed: readonly number[] | null): CappedList {
    const { directional, dropsDirectional, overBudget } = this.budgetAt(item.placement.layer);
    const taken = this.withinBudget(candidates, overBudget);
    const dropsLight = taken !== candidates || dropsDirectional;
    const { capped } = this;
    capped.itemRect = worldRectInto(itemRectOf(item), item.geometry.current);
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

/**
 * `handed` where it holds `first` then `second`, so a crowded item builds no list a still frame.
 * @perFrame
 */
function sameOrJoined(
  handed: readonly number[] | null,
  first: readonly number[],
  second: readonly number[]
): readonly number[] {
  const isSame =
    handed?.length === first.length + second.length &&
    holdsAt(handed, 0, first) &&
    holdsAt(handed, first.length, second);
  return isSame ? handed : joined(first, second);
}

/** A new list of the elements of `list`, which an item keeps until its lights change. */
function copyOf(list: readonly number[]): number[] {
  const copy: number[] = [];
  for (let index = 0; index < list.length; index++) copy.push(list[index]!);
  return copy;
}

/** A new list of `first` then `second`, which an item keeps until its lights change. */
function joined(first: readonly number[], second: readonly number[]): number[] {
  const list = copyOf(first);
  for (let index = 0; index < second.length; index++) list.push(second[index]!);
  return list;
}

/**
 * `list` holds `part` from `offset` on. Indexed, not `every`: no closure for each item each frame.
 * @perFrame
 */
function holdsAt(list: readonly number[], offset: number, part: readonly number[]): boolean {
  for (let index = 0; index < part.length; index++) if (list[offset + index] !== part[index]) return false;
  return true;
}

/** @perFrame */
function sameLights(a: readonly number[] | null, b: readonly number[] | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return sameElements(a, b);
}

/** Written only by `capItemLights`, and read by `capItem`: the call's input and the frame's budget. */
const capping = {
  lights: null as unknown as ItemLightCap['lights'],
  items: null as unknown as ItemLightCap['items'],
  passMeshes: null as unknown as ItemLightCap['passMeshes'],
  viewport: ZERO_RECT,
  windows: null as unknown as ItemLightCap['windows'],
  perRender: 0,
  moved: null as unknown as ItemLightCap['moved'],
  crowding: null as unknown as Crowding,
  canExceedBudget: false,
  recorded: null as unknown as RecordedWindows,
  frame: null as FrameBudget | null,
};

/**
 * Hands each item its light list this frame, where it changed, and records its window.
 * @perFrame
 */
export function capItemLights(input: ItemLightCap): void {
  const { lights, perRender, windows } = input;
  Object.assign(capping, input);
  capping.crowding = crowdingOf(lights);
  capping.canExceedBudget = lights.size > perRender;
  capping.recorded = recordedWindowsOf(windows);
  capping.recorded.frame += 1;
  capping.frame = null;
  // `forEach`, not `for...of`: a Map's iterator builds an entry array for each item each frame.
  input.items.forEach(capItem);
  dropUnrecorded(capping.recorded);
}

/** @perFrame */
function capItem(handed: readonly number[] | null, item: CappedItem): void {
  const { lights, items, passMeshes, viewport, windows, perRender, recorded } = capping;
  let list: readonly number[] | null = null;
  let godotLights: readonly number[] | null = null;
  const candidates = placementCandidates(lights, capping.crowding, item.placement);
  if (item.geometry.current && (item.readsGodotLights() || canDrop(capping.canExceedBudget, candidates))) {
    capping.frame ??= frameBudgetOf(lights).begin(lightRects(passMeshes, viewport), perRender);
    const capped = capping.frame.listOf(item, candidates, handed);
    ({ list, godotLights } = capped);
    if (list) recordWindow(windows, recorded, cappedPlacementId(item.placement, list), capped.itemRect);
  }
  handGodotLights(item, godotLights);
  if (sameLights(list, handed)) return;
  items.set(item, list);
  item.take(list);
  capping.moved.add(item);
}

/** @perFrame */
function handGodotLights(item: CappedItem, godotLights: readonly number[] | null): void {
  const handed = handedGodotLights(item);
  if (sameLights(godotLights, handed.lights)) return;
  handed.lights = godotLights && copyOf(godotLights);
  item.takeGodotLights(handed.lights);
}

/** The frame each window was last recorded in, against `frame`, so a still frame keeps its rects. */
interface RecordedWindows {
  frame: number;
  readonly windows: Map<string, Rect2>;
  readonly recordedIn: Map<string, number>;
}

const recordedWindowsOf = perObject((windows: Map<string, Rect2>): RecordedWindows => ({
  frame: 0,
  windows,
  recordedIn: new Map(),
}));

/** @perFrame */
function recordWindow(
  windows: Map<string, Rect2>,
  recorded: RecordedWindows,
  id: string,
  itemRect: Rect2
): void {
  const window = windows.get(id);
  if (!window) windows.set(id, { x: itemRect.x, y: itemRect.y, w: itemRect.w, h: itemRect.h });
  else if (recorded.recordedIn.get(id) === recorded.frame) rect2MergeInto(window, window, itemRect);
  else rect2SetInto(window, itemRect.x, itemRect.y, itemRect.w, itemRect.h);
  recorded.recordedIn.set(id, recorded.frame);
}

function dropUnrecorded(recorded: RecordedWindows): void {
  recorded.windows.forEach(dropIfUnrecorded, recorded);
}

function dropIfUnrecorded(this: RecordedWindows, _window: Rect2, id: string): void {
  if (this.recordedIn.get(id) === this.frame) return;
  this.windows.delete(id);
  this.recordedIn.delete(id);
}

/** `placementId` of a capped item, once for each list and placement: both stay while the frame is still. */
const cappedIdsOf = perObject((_list: readonly number[]) => new WeakMap<ItemPlacement, string>());

function cappedPlacementId(placement: ItemPlacement, list: readonly number[]): string {
  const ids = cappedIdsOf(list);
  let id = ids.get(placement);
  if (id === undefined) ids.set(placement, (id = placementId(placement, list)));
  return id;
}
