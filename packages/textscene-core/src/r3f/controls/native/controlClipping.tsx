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
import { rect2Equals, rect2IntersectionInto, rect2SetInto } from '../../../godot/math/rect2';
import * as THREE from 'three';
import {
  canvasClipRectInto,
  localRectClipPlanes,
  localRectClipPlanesInto,
  quantizeClipRectInto,
  targetClipRectInto,
  withAdditionalClipPlanes,
  worldClipRectInto,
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

/** The clip of one Control alone, which the walk of the scene writes in place. */
interface OwnClip {
  readonly planes: THREE.Plane[];
  readonly rect: Rect2 | null;
}

const NOT_MEASURED: OwnClip = { planes: [], rect: null };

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
  const place = {
    world: new THREE.Matrix4(),
    screen: mutableTransform2D(),
    within: inherited.rect && { ...inherited.rect },
  };
  writeClipPlace(place, anchor, inherited);
  return place;
}

/** @perFrame */
function writeClipPlace(
  { world, screen, within }: ClipPlace,
  anchor: THREE.Object3D,
  { rect }: ControlClip
): void {
  world.copy(anchor.matrixWorld);
  screenTransformInto(screen, rootOf(anchor), null);
  if (within && rect) rect2SetInto(within, rect.x, rect.y, rect.w, rect.h);
}

/** Read by `isStillAt` alone, which writes it first. */
const screenNow = mutableTransform2D();

/** @perFrame */
function isStillAt(place: ClipPlace, anchor: THREE.Object3D, inherited: ControlClip): boolean {
  return (
    place.world.equals(anchor.matrixWorld) &&
    (place.within === null || rect2Equals(place.within, inherited.rect!)) &&
    equalTransform2D(place.screen, screenTransformInto(screenNow, rootOf(anchor), null))
  );
}

/** Read by `moveClip` alone, which writes it first. */
const drawn: Rect2 = { x: 0, y: 0, w: 0, h: 0 };

/**
 * Cuts `clip` at `localRect` of `place`, or answers false where only one of the two is turned.
 * @perFrame
 */
function moveClip(clip: OwnClip, localRect: Rect2, place: ClipPlace, inherited: ControlClip): boolean {
  // Inherited planes with no rect come from a rotated ancestor: a rect here would drop them.
  const isInTurned = place.within === null && inherited.planes.length > 0;
  const isTurned =
    isInTurned ||
    !worldClipRectInto(drawn, localRect, place.world) ||
    !targetClipRectInto(drawn, drawn, place.screen);
  if (isTurned !== (clip.rect === null)) return false;
  if (clip.rect === null) {
    localRectClipPlanesInto(clip.planes, localRect);
    for (let i = 0; i < clip.planes.length; i++) clip.planes[i]!.applyMatrix4(place.world);
    return true;
  }
  if (place.within) rect2IntersectionInto(drawn, place.within, drawn);
  quantizeClipRectInto(clip.rect, drawn);
  localRectClipPlanesInto(clip.planes, canvasClipRectInto(drawn, clip.rect, place.screen));
  return true;
}

/** The clip of `localRect` at `place`, before the planes a rotated ancestor adds. */
function measuredClip(localRect: Rect2, place: ClipPlace, inherited: ControlClip): OwnClip {
  const planes = localRectClipPlanes(localRect);
  const upright = { planes, rect: { ...localRect } };
  if (moveClip(upright, localRect, place, inherited)) return upright;
  const turned = { planes, rect: null };
  moveClip(turned, localRect, place, inherited);
  return turned;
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
  const [own, setOwn] = useState<OwnClip>(NOT_MEASURED);
  /** Written only by the effect below: `follow` of the anchor and the clips of the last render. */
  const followAnchor = useRef<(() => void) | null>(null);

  // No dependency array: an ancestor's world transform is no React value. The comparison stops the loop.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const anchor = anchorRef.current;
    if (!anchor || !isClipping) return;
    anchor.updateWorldMatrix(true, false);
    const place = clipPlaceOf(anchor, inherited);
    const next = measuredClip(localRect, place, inherited);
    if (!sameData(own, next)) {
      setOwn(next);
      return;
    }

    const followNow = () => {
      inherited.follow?.();
      if (isStillAt(place, anchor, inherited)) return;
      writeClipPlace(place, anchor, inherited);
      if (!moveClip(own, localRect, place, inherited)) setOwn(measuredClip(localRect, place, inherited));
    };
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
