import * as THREE from 'three';
import {
  mutableTransform2D,
  transform2DXform,
  type MutableTransform2D,
  type Transform2DColumns,
} from '../../godot/math/transform2d.js';
import type { Rect2 } from '../../godot/math/rect2.js';
import {
  lightShadowRow,
  type LightShadowRow,
  type ShadowAtlasRead,
} from '../../shaders/canvas/canvasLights.js';
import { canvasShadowAtlasSize } from '../../godot/rendering/canvasShadowAtlas.js';
import type { CanvasShadowAtlas, LightShadow } from '../../shaders/canvas/canvasShadowAtlas.js';
import type { ShadowAtlasKit } from '../../shaders/canvas/shadowAtlasKit.js';
import { pointBounds } from '../editRect/pointBounds.js';
import { onScreenInto, type TargetView } from '../canvasShader/targetView.js';
import { visibleInTree } from '../visibleInTree.js';
import type { CanvasLightDeclaration } from './itemLightList.js';
import type { ShadowedLight } from './lightRows.js';
import type { ShadowCaster } from './shadowCasterRegistry.js';
import { clipRect, directionalOccluders, pointOccluders, type FrameOccluder } from './shadowCulls.js';
import { drawsWithout, withFrameStep } from '../frameProfile/frameProfile.js';
import { warnWithoutFloatColour } from './floatColourWarning.js';

/** What a caster keeps between renders: its quads, built once from its edges. */
interface HeldOccluder {
  readonly geometry: THREE.BufferGeometry;
  /** `aabb_cache`, in Godot's local frame. */
  readonly local: Rect2;
  readonly onScreen: MutableTransform2D;
}

/** A light pass's 2D shadow atlas and rows, drawn only while a lit template draw reads the pass. */
export class TemplateShadows {
  /** Written only by `addLitDraw` and `removeLitDraw`: the lit template draws that read the pass. */
  private readonly litDraws = new Set<object>();
  /** Written only by `addLitDraw`: the atlas parts, which arrive with the first lit draw. */
  private kit: ShadowAtlasKit | null = null;
  private atlas: CanvasShadowAtlas | null = null;
  /** Written only by `draw`: each shadowed light's row, rebuilt only when the atlas key misses. */
  private rows = new Map<number, LightShadowRow>();
  /** Written only by `draw`: what the lit draws read, the same object while it holds the same atlas. */
  private read: ShadowAtlasRead = { texture: null, size: canvasShadowAtlasSize(undefined) };
  /** Written only by `draw`: what the atlas and rows hold, so a still frame skips the redraw. */
  private drawnKey: AtlasKey | null = null;
  /** The key `draw` fills each frame, swapped with `drawnKey` on a miss. */
  private nextKey: AtlasKey = { numbers: [], geometries: [] };
  /** Written only by `heldOccluders`: each polygon's quads, disposed once no caster holds them. */
  private readonly held = new Map<Float32Array, HeldOccluder>();

  /** Adds a lit template draw that reads the pass, with the atlas parts it loaded. */
  addLitDraw(draw: object, kit: ShadowAtlasKit): void {
    this.litDraws.add(draw);
    this.kit = kit;
  }

  removeLitDraw(draw: object): void {
    this.litDraws.delete(draw);
  }

  /** The atlas the lit draws read, with no texture while no light casts a shadow. */
  get atlasRead(): ShadowAtlasRead {
    return this.read;
  }

  /** The shadow row of the light `ordinal`, or null for a light with no shadow this render. */
  rowOf(ordinal: number): LightShadowRow | null {
    return this.rows.get(ordinal) ?? null;
  }

  /** Point lights first, then directional ones (`renderer_viewport.cpp:439-645`). */
  draw(
    gl: THREE.WebGLRenderer,
    view: TargetView,
    lights: ReadonlyMap<number, CanvasLightDeclaration>,
    casters: readonly ShadowCaster[],
    size: number
  ): void {
    const { kit } = this;
    if (this.litDraws.size === 0 || !kit) {
      this.dispose();
      this.readAtlas(null, size);
      return;
    }
    const shadowed = this.drawsShadows(gl) ? shadowedLights(lights, view) : [];
    if (shadowed.length === 0) {
      this.rows.clear();
      this.drawnKey = null;
      this.readAtlas(null, size);
      return;
    }
    const occluders = frameOccluders(casters, view, this.heldOccluders(casters, kit));
    const inputs = { size, clip: clipRect(view), shadowed, occluders };
    const key = fillAtlasKey(this.nextKey, inputs);
    if (this.drawnKey && sameAtlasKey(this.drawnKey, key)) return;
    warnWithoutFloatColour(gl);
    const atlas = this.atlasOf(size, kit);
    let shadows: LightShadow[] = [];
    withFrameStep(gl, '2D shadow atlas', () => (shadows = drawAtlas(gl, atlas, inputs)));
    this.rows = new Map(
      shadowed.map(({ ordinal, light }, index) => [
        ordinal,
        lightShadowRow(shadows[index]!, shadowTermOf(light), size),
      ])
    );
    this.readAtlas(atlas.texture, size);
    this.nextKey = this.drawnKey ?? { numbers: [], geometries: [] };
    this.drawnKey = key;
  }

  /** Whether this frame draws shadows: a recording or `?without=shadows` measures it without them. */
  private drawsShadows(gl: THREE.WebGLRenderer): boolean {
    return !drawsWithout(gl, 'shadows');
  }

  dispose(): void {
    this.atlas?.dispose();
    this.atlas = null;
    this.drawnKey = null;
    this.rows.clear();
    for (const { geometry } of this.held.values()) geometry.dispose();
    this.held.clear();
  }

  /** Each caster's held occluder, built for a new polygon, with the geometry of a gone one disposed. */
  private heldOccluders(
    casters: readonly ShadowCaster[],
    kit: ShadowAtlasKit
  ): (edges: Float32Array) => HeldOccluder {
    const live = new Set(casters.map(({ edges }) => edges));
    for (const [edges, { geometry }] of this.held) {
      if (live.has(edges)) continue;
      geometry.dispose();
      this.held.delete(edges);
    }
    return (edges) => {
      let held = this.held.get(edges);
      if (!held) this.held.set(edges, (held = newHeldOccluder(edges, kit)));
      return held;
    };
  }

  private readAtlas(texture: THREE.Texture | null, size: number): void {
    if (this.read.texture !== texture || this.read.size !== size) this.read = { texture, size };
  }

  private atlasOf(size: number, kit: ShadowAtlasKit): CanvasShadowAtlas {
    if (this.atlas?.size === size) return this.atlas;
    this.atlas?.dispose();
    return (this.atlas = kit.createAtlas(size));
  }
}

type ShadowedEntry = { readonly ordinal: number; readonly light: ShadowedLight };

/** What one atlas draw reads: its width, the viewport, its lights in atlas order, and the occluders. */
interface AtlasInputs {
  readonly size: number;
  readonly clip: Rect2;
  readonly shadowed: readonly ShadowedEntry[];
  readonly occluders: readonly FrameOccluder[];
}

/** What an atlas draw and its rows hold: each number they read, and each occluder's geometry. */
interface AtlasKey {
  readonly numbers: number[];
  readonly geometries: THREE.BufferGeometry[];
}

/** Each shadowed light's place in `atlas`, drawn from `inputs`. */
function drawAtlas(gl: THREE.WebGLRenderer, atlas: CanvasShadowAtlas, inputs: AtlasInputs): LightShadow[] {
  const { clip, shadowed, occluders } = inputs;
  const shadows: LightShadow[] = [];
  atlas.drawing(gl, () => {
    atlas.setOccluders(occluders);
    shadowed.forEach(({ light }, index) => {
      shadows.push(
        light.kind === 'point'
          ? atlas.drawPositional(gl, index, light, occluders, pointOccluders(light, occluders))
          : atlas.drawDirectional(
              gl,
              index,
              { onScreen: light.onScreen, cullDistance: light.term.maxDistance, clip },
              directionalOccluders(light, clip, occluders)
            )
      );
    });
  });
  return shadows;
}

function pushTransform(numbers: number[], t: Transform2DColumns): void {
  numbers.push(t.a, t.b, t.c, t.d, t.tx, t.ty);
}

/** Fills `key` in place, so a still frame allocates no key. */
function fillAtlasKey(key: AtlasKey, { size, clip, shadowed, occluders }: AtlasInputs): AtlasKey {
  const { numbers, geometries } = key;
  numbers.length = 0;
  geometries.length = 0;
  numbers.push(size, clip.w, clip.h, shadowed.length);
  for (const { ordinal, light } of shadowed) {
    const { shadow } = light.term;
    const reach = light.kind === 'point' ? light.radius : light.term.maxDistance;
    numbers.push(ordinal, reach, shadow.itemCullMask, shadow.filterSmooth);
    numbers.push(shadow.color.r, shadow.color.g, shadow.color.b, shadow.color.a);
    pushTransform(numbers, light.onScreen);
    // A point light's rect culls its occluders, and `texture_offset` moves it with no other number.
    if (light.kind === 'point') for (const { x, y } of light.rect) numbers.push(x, y);
  }
  for (const occluder of occluders) {
    numbers.push(occluder.cullMode, occluder.lightMask);
    pushTransform(numbers, occluder.onScreen);
    geometries.push(occluder.geometry);
  }
  return key;
}

function sameAtlasKey(a: AtlasKey, b: AtlasKey): boolean {
  return sameItems(a.numbers, b.numbers) && sameItems(a.geometries, b.geometries);
}

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
}

/** The shadowed lights of `lights` on `view`: the point lights, then the directional ones. */
function shadowedLights(
  lights: ReadonlyMap<number, CanvasLightDeclaration>,
  view: TargetView
): ShadowedEntry[] {
  const listed = [...lights].flatMap(([ordinal, declaration]) => {
    const light = declaration.rowSource?.shadowedLight(view);
    return light ? [{ ordinal, light }] : [];
  });
  return [
    ...listed.filter(({ light }) => light.kind === 'point'),
    ...listed.filter(({ light }) => light.kind === 'directional'),
  ];
}

function shadowTermOf({ term }: ShadowedLight): { color: LightShadowRow['color']; smooth: number } {
  return { color: term.shadow.color, smooth: term.shadow.filterSmooth };
}

/** Each visible caster's occluder in viewport pixels (`renderer_viewport.cpp:528-548`). */
function frameOccluders(
  casters: readonly ShadowCaster[],
  view: TargetView,
  heldOf: (edges: Float32Array) => HeldOccluder
): FrameOccluder[] {
  return casters.flatMap((caster) => {
    if (!visibleInTree(caster.object)) return [];
    const held = heldOf(caster.edges);
    caster.object.updateWorldMatrix(true, false);
    onScreenInto(held.onScreen, view, caster.object);
    const { x, y, w, h } = held.local;
    const corner = (cx: number, cy: number) => transform2DXform(held.onScreen, { x: cx, y: cy });
    return [
      {
        geometry: held.geometry,
        cullMode: caster.cullMode,
        onScreen: held.onScreen,
        lightMask: caster.occluderLightMask,
        bounds: [corner(x, y), corner(x + w, y), corner(x + w, y + h), corner(x, y + h)],
      },
    ];
  });
}

/** The quads and Godot-local bounds of a caster's `edges`. */
function newHeldOccluder(edges: Float32Array, kit: ShadowAtlasKit): HeldOccluder {
  const local = pointBounds(edges) ?? { x: 0, y: 0, w: 0, h: 0 };
  return { geometry: kit.occluderGeometry(edges), local, onScreen: mutableTransform2D() };
}
