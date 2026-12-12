import { useEffect, useRef } from 'react';
import type * as THREE from 'three';
import {
  copyTransform2DInto,
  multiplyTransform2DInto,
  mutableTransform2D,
  type MutableTransform2D,
  type Transform2DColumns,
} from '../../godot/math/transform2d.js';
import { rect2Intersects, ZERO_RECT, type Rect2 } from '../../godot/math/rect2.js';
import { storedReal as f } from '../../godot/math/real.js';
import {
  directionalLightRow,
  pointLightRow,
  type CanvasLightRow,
  type Light2DValues,
  type LightShadowRow,
} from '../../shaders/canvas/canvasLights.js';
import type { TemplateShadows } from './templateShadows.js';
import { decalAtlasRect, holdDecalTexture, releaseDecalTexture } from '../../nodes/3d/decal/decalAtlas.js';
import {
  clipRectInto,
  onScreenInto,
  type CanvasLightView,
  type TargetView,
} from '../canvasShader/targetView.js';
import { canvasTransformInto } from '../node2dTransform.js';
import { visibleInTree } from '../visibleInTree.js';
import type { DirectionalLightTerm, LightTerm, PointLightTerm } from './CanvasLight2D.js';
import type { CanvasLightDeclaration } from './itemLightList.js';
import type { Quad2 } from './shadowCasterEdges.js';
import type { ImageSize } from '../../resources/formats/image/imageSize.js';

/** What a canvas's template draws read of its lights. The pass owns it for the canvas's life. */
export interface CanvasLightRows {
  /** The declared lights by ordinal, which the pass replaces with each new state. */
  lights: ReadonlyMap<number, CanvasLightDeclaration>;
  /** The shadow atlas the pass draws before the items, and each shadowed light's row of it. */
  readonly shadows: TemplateShadows;
}

/** The values a row is built from, so an equal set reuses the row: 6 + 6 + 6 + 4 + 2 words. */
const KEY_WORDS = 24;

/** Written and read only inside `meetsClip`. */
const clipScratch: Rect2 = { x: 0, y: 0, w: 0, h: 0 };

/** What a light hands the template draws: its row of `light_array` on a view, and its shadow's inputs. */
export interface LightRowSource {
  listedRow(view: CanvasLightView, shadow: LightShadowRow | null): CanvasLightRow | null;
  /** The light's shadow on `view`, or null for none there (`renderer_viewport.cpp:478`). */
  shadowedLight(view: TargetView): ShadowedLight | null;
}

/** A shadowed light as the viewport hands it to the shadow pass (`renderer_viewport.cpp:556, 642`). */
export type ShadowedLight =
  | {
      readonly kind: 'point';
      /** `xform_cache`. */
      readonly onScreen: Transform2DColumns;
      /** `radius_cache`: the length of the light texture's rect diagonal. */
      readonly radius: number;
      /** `rect_cache`'s corners, which cull the occluders. */
      readonly rect: Quad2;
      readonly term: PointLightTerm;
    }
  | {
      readonly kind: 'directional';
      /** `xform_cache` with no origin. */
      readonly onScreen: Transform2DColumns;
      readonly term: DirectionalLightTerm;
    };

/** The row source a light's component owns: it sets the term each render, and the origin by ref. */
export interface OwnedLightRow extends LightRowSource {
  term: LightTerm;
  readonly setOrigin: (origin: THREE.Object3D | null) => void;
}

/** A corner of a point light's shadow rect, rewritten in place each frame. */
interface Corner {
  x: number;
  y: number;
}

/** A light's row built from its term, again only when the light, its canvas or the view moves. */
class LightTermRow implements OwnedLightRow {
  /** Written by the light's component on each render. */
  term: LightTerm;
  /** Written only by `setOrigin`, the ref of the object at the light's node. */
  private origin: THREE.Object3D | null = null;
  private row: CanvasLightRow | null = null;
  private rowTerm: LightTerm | null = null;
  private rowShadow: LightShadowRow | null = null;
  private readonly rowKey = new Float64Array(KEY_WORDS);
  private readonly key = new Float64Array(KEY_WORDS);
  private readonly onScreen = mutableTransform2D();
  private readonly global = mutableTransform2D();
  private readonly lightShape = mutableTransform2D();
  private readonly textureRect = mutableTransform2D();
  /** Written by `meetsClip`: `shadowedLight` reads the bounds it just met the clip with. */
  private readonly shapeBounds: Rect2 = { x: 0, y: 0, w: 0, h: 0 };
  /** Rewritten by each `shadowedLight`: the shadow pass reads them within the frame. */
  private readonly pointShadow = {
    kind: 'point' as const,
    onScreen: mutableTransform2D(),
    radius: 0,
    rect: [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ] as [Corner, Corner, Corner, Corner],
    term: null as unknown as PointLightTerm,
  };
  private readonly directionalShadow = {
    kind: 'directional' as const,
    onScreen: mutableTransform2D(),
    term: null as unknown as DirectionalLightTerm,
  };

  constructor(term: LightTerm) {
    this.term = term;
  }

  readonly setOrigin = (origin: THREE.Object3D | null): void => {
    this.origin = origin;
  };

  listedRow(view: CanvasLightView, shadow: LightShadowRow | null): CanvasLightRow | null {
    const { origin, term } = this;
    if (!isLit(origin)) return null;
    onScreenInto(this.onScreen, view, origin);
    if (term.kind === 'point' && !this.meetsClip(term, view)) return null;
    this.writeKey(origin, term, view);
    const isSameRow = this.rowTerm === term && this.rowShadow === shadow && sameKey(this.key, this.rowKey);
    if (this.row && isSameRow) return this.row;
    this.rowKey.set(this.key);
    this.rowTerm = term;
    this.rowShadow = shadow;
    const values = { ...valuesOf(term), shadow };
    return (this.row =
      term.kind === 'point' ? this.pointRow(term, values, view) : this.directionalRow(values));
  }

  /** The light's shadow on `view`, the same object each call: the next call rewrites it. */
  shadowedLight(view: TargetView): ShadowedLight | null {
    const { origin, term } = this;
    if (!isLit(origin) || !term.shadow.enabled) return null;
    onScreenInto(this.onScreen, view, origin);
    if (term.kind === 'directional') {
      const shadowed = this.directionalShadow;
      copyTransform2DInto(shadowed.onScreen, this.onScreen);
      shadowed.onScreen.tx = 0;
      shadowed.onScreen.ty = 0;
      shadowed.term = term;
      return shadowed;
    }
    if (!this.meetsClip(term, view)) return null;
    const shadowed = this.pointShadow;
    copyTransform2DInto(shadowed.onScreen, this.onScreen);
    const { x, y, w, h } = this.shapeBounds;
    const { rect } = shadowed;
    setCorner(rect[0], x, y);
    setCorner(rect[1], x + w, y);
    setCorner(rect[2], x + w, y + h);
    setCorner(rect[3], x, y + h);
    const { a: width, d: height } = this.textureRect;
    shadowed.radius = f(Math.sqrt(f(f(width * width) + f(height * height))));
    shadowed.term = term;
    return shadowed;
  }

  /** `rect_cache`, the light's texture rect on screen, meets `clip_rect` (`renderer_viewport.cpp:470`). */
  private meetsClip(term: PointLightTerm, view: TargetView): boolean {
    multiplyTransform2DInto(this.lightShape, this.onScreen, textureRectInto(this.textureRect, term));
    const bounds = parallelogramBoundsInto(this.shapeBounds, this.lightShape);
    return rect2Intersects(bounds, clipRectInto(clipScratch, view));
  }

  private writeKey(origin: THREE.Object3D, term: LightTerm, view: CanvasLightView): void {
    const global = term.kind === 'point' ? canvasTransformInto(this.global, origin) : this.global;
    const atlas = term.kind === 'point' ? (decalAtlasRect(term.cookie) ?? null) : null;
    writeTransform(this.key, 0, this.onScreen);
    writeTransform(this.key, 6, global);
    writeTransform(this.key, 12, view.canvasTransform);
    this.key[18] = atlas?.x ?? 0;
    this.key[19] = atlas?.y ?? 0;
    this.key[20] = atlas?.width ?? 0;
    this.key[21] = atlas?.height ?? 0;
    const size = term.kind === 'point' ? cookieSizeOf(term) : null;
    this.key[22] = size?.width ?? 0;
    this.key[23] = size?.height ?? 0;
  }

  private pointRow(term: PointLightTerm, values: Light2DValues, view: CanvasLightView): CanvasLightRow {
    const rect = decalAtlasRect(term.cookie);
    return pointLightRow({
      ...values,
      global: { ...this.global },
      onScreen: { ...this.onScreen },
      canvasTransform: view.canvasTransform,
      textureSize: cookieSizeOf(term),
      textureScale: term.textureScale,
      textureOffset: term.offset,
      atlasRect: rect ? { x: rect.x, y: rect.y, w: rect.width, h: rect.height } : ZERO_RECT,
    });
  }

  private directionalRow(values: Light2DValues): CanvasLightRow {
    return directionalLightRow({ ...values, onScreen: { ...this.onScreen } });
  }
}

function valuesOf({ color, energy, blendMode, height, shadow }: LightTerm): Omit<Light2DValues, 'shadow'> {
  return { color, energy, blendMode, height, shadowFilter: shadow.filter };
}

function setCorner(corner: Corner, x: number, y: number): void {
  corner.x = x;
  corner.y = y;
}

/** `Transform2D::xform(Rect2)` of the unit square, written into `out`: the parallelogram's bounds. */
function parallelogramBoundsInto(out: Rect2, { a, b, c, d, tx, ty }: Transform2DColumns): Rect2 {
  out.x = tx + Math.min(0, a) + Math.min(0, c);
  out.y = ty + Math.min(0, b) + Math.min(0, d);
  out.w = Math.abs(a) + Math.abs(c);
  out.h = Math.abs(b) + Math.abs(d);
  return out;
}

/** `Rect2(-tsize / 2 + texture_offset, tsize)` as the transform of the unit square onto it (`:452-476`). */
function textureRectInto(out: MutableTransform2D, term: PointLightTerm): MutableTransform2D {
  const { textureScale, offset } = term;
  const size = cookieSizeOf(term);
  const width = size.width * textureScale;
  const height = size.height * textureScale;
  out.a = width;
  out.b = 0;
  out.c = 0;
  out.d = height;
  out.tx = -width / 2 + offset.x;
  out.ty = -height / 2 + offset.y;
  return out;
}

/**
 * An AnimatedTexture's shown frame, while the atlas keeps the pixels it copied (`renderer_viewport.cpp:454`).
 * @perFrame
 */
function cookieSizeOf({ cookie, animated }: PointLightTerm): ImageSize {
  if (animated) return animated.ridSize;
  const image = cookie.image as Partial<ImageSize> | null | undefined;
  return { width: image?.width ?? 1, height: image?.height ?? 1 };
}

function writeTransform(key: Float64Array, at: number, { a, b, c, d, tx, ty }: Transform2DColumns): void {
  key[at] = a;
  key[at + 1] = b;
  key[at + 2] = c;
  key[at + 3] = d;
  key[at + 4] = tx;
  key[at + 5] = ty;
}

/** @perFrame */
function sameKey(a: Float64Array, b: Float64Array): boolean {
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
}

// It holds a point light's texture in the light atlas while it lights (`renderer_canvas_cull.cpp:2134`).
/** The row source of a light whose term is `term`, the same object for the light's life. */
export function useLightRowSource(term: LightTerm): OwnedLightRow {
  const source = useRef<LightTermRow | null>(null);
  source.current ??= new LightTermRow(term);
  source.current.term = term;
  const cookie = term.kind === 'point' ? term.cookie : null;
  useEffect(() => {
    if (!cookie) return undefined;
    holdDecalTexture(cookie);
    return () => releaseDecalTexture(cookie);
  }, [cookie]);
  return source.current;
}

/**
 * Whether a light at `origin` lights: mounted, and visible in the tree (light_2d.cpp:59).
 * @perFrame
 */
function isLit(origin: THREE.Object3D | null): origin is THREE.Object3D {
  return origin !== null && visibleInTree(origin);
}
