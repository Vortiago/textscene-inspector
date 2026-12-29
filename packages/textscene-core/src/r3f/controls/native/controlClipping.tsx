/**
 * The accumulated canvas clip for the native Control canvas, as clip planes: the 2D `<Canvas>` in
 * `World2DCanvas.tsx` has no stencil buffer. The clip is a rounded rect first and planes second, as
 * Godot's scissor is (`servers/rendering/renderer_canvas_cull.cpp:412-424`). Planes are
 * per-material, so every leaf material spreads `useControlClipPlanes`. See `controlClipping.md`.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { CanvasItemGroup } from '../../components/CanvasItemGroup';
import { rect2Equals, rect2Intersection } from '../../../godot/math/rect2';
import * as THREE from 'three';
import {
  canvasClipRect,
  localRectClipPlanes,
  quantizeClipRect,
  targetClipRect,
  withAdditionalClipPlanes,
  worldClipRect,
} from './controlClipGeometry';
import type { Rect2 } from '../../../godot/math/rect2';
import {
  equalTransform2D,
  mutableTransform2D,
  type MutableTransform2D,
} from '../../../godot/math/transform2d';
import { screenTransformInto } from '../../canvasShader/sceneScreen';
import { rootOf } from '../../worldMatrixFrame';
import { sameData } from '../../../utils/sameData';

/** What a clipping Control publishes to its subtree. */
interface ControlClip {
  readonly planes: readonly THREE.Plane[];
  /** In pixels of the render target, or null for a rotated chain, where `planes` alone clips. */
  readonly rect: Rect2 | null;
  /** Moves `planes` and `rect` in place to where the Control stands in the running walk of the scene. */
  readonly follow?: () => void;
}

/** No enclosing clipper: nothing is cut and there is no rect to intersect against. */
const NO_CONTROL_CLIP: ControlClip = { planes: [], rect: null };

const ControlClipContext = createContext<ControlClip>(NO_CONTROL_CLIP);
ControlClipContext.displayName = 'ControlClipContext';

export const ControlClipProvider = ControlClipContext.Provider;

/** The whole accumulated clip: planes, and the rect a nested clipper intersects against. */
export function useInheritedControlClip(): ControlClip {
  return useContext(ControlClipContext);
}

/** The clip planes of every enclosing Control, empty outside any provider. */
export function useControlClipPlanes(): readonly THREE.Plane[] {
  return useInheritedControlClip().planes;
}

/** Where a Control stands, as its clip was last measured there. */
interface ClipPlace {
  readonly world: THREE.Matrix4;
  readonly screen: MutableTransform2D;
  readonly within: Rect2 | null;
}

/** The place of `anchor` inside `inherited`, in the target its scene draws to. */
function clipPlaceOf(anchor: THREE.Object3D, inherited: ControlClip): ClipPlace {
  return {
    world: anchor.matrixWorld.clone(),
    screen: screenTransformInto(mutableTransform2D(), rootOf(anchor), null),
    within: inherited.rect && { ...inherited.rect },
  };
}

/** Read by `isStillAt` alone, which writes it first. */
const screenNow = mutableTransform2D();

/** @perFrame */
function isStillAt(place: ClipPlace, anchor: THREE.Object3D, inherited: ControlClip): boolean {
  return (
    place.world.equals(anchor.matrixWorld) &&
    isSameClipRect(place.within, inherited.rect) &&
    equalTransform2D(place.screen, screenTransformInto(screenNow, rootOf(anchor), null))
  );
}

/** The clip of `localRect` at `place`, before the planes a rotated ancestor adds. */
function measuredClip(
  localRect: Rect2,
  { world, screen, within }: ClipPlace,
  inherited: ControlClip
): ControlClip {
  // Inherited planes with no rect come from a rotated ancestor: a rect here would drop them.
  const isQuantizable = within !== null || inherited.planes.length === 0;
  const onCanvas = isQuantizable ? worldClipRect(localRect, world) : null;
  const drawn = onCanvas && targetClipRect(onCanvas, screen);
  if (drawn === null) {
    return { planes: localRectClipPlanes(localRect).map((plane) => plane.applyMatrix4(world)), rect: null };
  }
  const rect = quantizeClipRect(within ? rect2Intersection(within, drawn) : drawn);
  return { planes: localRectClipPlanes(canvasClipRect(rect, screen)), rect };
}

/** @perFrame */
function isSameClipRect(a: Rect2 | null, b: Rect2 | null): boolean {
  return a === null || b === null ? a === b : rect2Equals(a, b);
}

/** Writes `from` into `clip`, or answers false where the two differ in shape and React must take `from`. */
function movedInPlace(clip: ControlClip, from: ControlClip): boolean {
  if (clip.planes.length !== from.planes.length || (clip.rect === null) !== (from.rect === null))
    return false;
  clip.planes.forEach((plane, i) => plane.copy(from.planes[i]!));
  if (clip.rect) Object.assign(clip.rect, from.rect);
  return true;
}

/** Hands the clip of `localRect` to `move` where `anchor` or the enclosing clip moved since the last call. */
function clipFollower(
  anchor: THREE.Object3D,
  localRect: Rect2,
  inherited: ControlClip,
  move: (clip: ControlClip) => void
): () => void {
  let place = clipPlaceOf(anchor, inherited);
  return () => {
    inherited.follow?.();
    if (isStillAt(place, anchor, inherited)) return;
    place = clipPlaceOf(anchor, inherited);
    move(measuredClip(localRect, place, inherited));
  };
}

/** The inherited clip narrowed to `localRect` of the group at `anchorRef`, unless `isClipping` is off. */
export function useWorldClipPlanes(
  localRect: Rect2,
  isClipping = true
): {
  anchorRef: RefObject<THREE.Group | null>;
  clippingPlanes: readonly THREE.Plane[];
  clip: ControlClip;
} {
  const inherited = useInheritedControlClip();
  const anchorRef = useRef<THREE.Group>(null);
  const [own, setOwn] = useState<ControlClip>(NO_CONTROL_CLIP);
  /** Written only by the effect below: `follow` of the anchor and the clips of the last render. */
  const followAnchor = useRef<(() => void) | null>(null);

  // No dependency array: an ancestor's world transform is no React value. The comparison stops the loop.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor || !isClipping) return;
    anchor.updateWorldMatrix(true, false);
    const next = measuredClip(localRect, clipPlaceOf(anchor, inherited), inherited);
    if (!sameData(own, next)) setOwn(next);

    const moveOwn = (moved: ControlClip) => {
      if (!movedInPlace(own, moved)) setOwn(moved);
    };
    const followNow = clipFollower(anchor, localRect, inherited, moveOwn);
    followAnchor.current = followNow;
    // A zoom moves a snapped item with no render, so the walk that places the item moves its clip too.
    anchor.updateMatrixWorld = (force) => {
      THREE.Group.prototype.updateMatrixWorld.call(anchor, force);
      followNow();
    };
    return () => {
      followAnchor.current = null;
      Reflect.deleteProperty(anchor, 'updateMatrixWorld');
    };
  });
  const follow = useCallback(() => followAnchor.current?.(), []);

  // Memoised: a context value, and `withAdditionalClipPlanes` returns a fresh
  // array once this node adds planes. A fresh identity re-renders every consumer,
  // and `TextRun` keys its `ShaderMaterial` off this array.
  const clippingPlanes = useMemo(
    () =>
      inherited.rect !== null && own.rect !== null
        ? // The intersection already carries the ancestor's boundary, and
          // Godot's scissor is this node's own rect alone.
          own.planes
        : withAdditionalClipPlanes(inherited.planes, own.planes),
    [inherited, own]
  );

  const clip = useMemo<ControlClip>(
    () => ({ planes: clippingPlanes, rect: own.rect, follow }),
    [clippingPlanes, own.rect, follow]
  );

  if (!isClipping) return { anchorRef, clippingPlanes: inherited.planes, clip: inherited };
  return { anchorRef, clippingPlanes, clip };
}

/**
 * What a Control of `size` draws and holds, cut at its rect where its `clip_contents` is on.
 *
 * @canonical The clip_contents of a Control
 */
export function ClippedContents({
  size,
  isClipping = true,
  children,
}: {
  size: { readonly w: number; readonly h: number };
  isClipping?: boolean;
  children: ReactNode;
}) {
  return (
    <ClippedToRect rect={{ x: 0, y: 0, w: size.w, h: size.h }} isClipping={isClipping}>
      {children}
    </ClippedToRect>
  );
}

/**
 * What an item draws and holds, cut at `rect` of its own frame.
 *
 * @canonical The clip of a canvas item at a rect of its own
 */
export function ClippedToRect({
  rect: { x, y, w, h },
  isClipping = true,
  children,
}: {
  rect: Rect2;
  isClipping?: boolean;
  children: ReactNode;
}) {
  const ownRect = useMemo(() => ({ x, y, w, h }), [x, y, w, h]);
  const { anchorRef, clip } = useWorldClipPlanes(ownRect, isClipping);
  // One tree for both, so a toggle of `clip_contents` mounts nothing again.
  return (
    <CanvasItemGroup ref={anchorRef}>
      <ControlClipProvider value={clip}>{children}</ControlClipProvider>
    </CanvasItemGroup>
  );
}
