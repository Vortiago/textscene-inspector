import { useId, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { ZERO_RECT, type Rect2 } from '../../../godot/math/rect2';
import { controlProps, isVisibleInTree, type SolveNode } from './solveTree';
import type { ControlProperties } from '../../../nodes/2d/ui/control/types';
import { node2dGroupProps, threeMatrixFromTransform2D } from '../../node2dTransform';
import { Node2DGroup } from '../../node2dGroup';
import { canvasItemUserData, placedItemUserData } from '../../snappedCanvasTransform';
import { placementOfItems, type PlacedItem } from '../../canvasItemPass/placedItemsBetween';
import { useSnaps2DTransformsToPixel } from '../../contexts/PixelSnapContext';
import type { NativeTheme } from './nativeTheme';
import { childRectsOf, createSolveContext, solveControlTree, type SolvedControl } from './controlRectSolver';
import { controlComponentRegistry, NO_PIECE_SLOTS } from '../ControlComponentRegistry';
import { ControlFallback } from './ControlFallback';
import { internalBackSlotOf, internalControlsOf } from './internalControls';
import { InternalControls } from './InternalControlGroup';
import { placeChildren } from './paintedChildren';
import { OwnCanvasModulateProvider, OwnModulateProvider, WHITE_MODULATE } from '../../canvasItemModulate';
import { useTextureSamplerOver } from '../../canvasItemTextureSampler';
import { LitCanvasItemPixels } from '../../components/LitCanvasItemPixels';
import { ClipChildrenScope } from '../../canvasGroup/ClipChildrenScope';
import { useResolvedCanvasItemMaterial } from '../../components/canvasItemMaterial';
import {
  CanvasParentProvider,
  inheritedAlong,
  useEnclosingCanvasState,
  useHandedDownParent,
} from '../../canvasItemPass/inheritedCanvasState';
import { usePushedModulatesAt } from '../../canvasItemPass/pushedModulates';
import type { InheritedCanvasItemState } from '../../canvasItemPass/canvasItemPass';
import type { CanvasItemPaint } from '../../canvasItemPass/canvasItemPaint';
import { ysortsChildren, type PaintRange } from '../../canvasPaintOrder';
import { joinPath } from '../../../utils/nodePath';
import { controlSolverRegistry, type TextMeasurer } from './solverRegistry';
import { isCanvasLayerType } from '../../canvasItemClass';
import { CanvasItemProvider } from '../../components/CanvasItemGroup';
import { NodePathProvider } from '../../contexts/NodePathContext';
import { ControlClipProvider, useInheritedControlClip } from './controlClipping';
import {
  controlInternalTransform,
  snapControlsToPixelsEnabled,
  snappedControlOrigin,
} from './controlPixelSnap';
import { backPieceId, backPiecesOf, controlTransformsOf, solvedDrawTransformOf } from './solvedSortInputs';
import { controlEditRectsOf } from '../../editRect/controlEditRects.js';
import { usePublishEditRects } from '../../editRect/editRects.js';
import {
  usePublishControlLocalTransforms,
  usePublishControlTransforms,
  usePublishSortExtras,
  useSortedRunsAndPaints,
} from '../../contexts/YSortContext';
import { sortedPaintOf } from '../../canvasItemPass/ySort';
import { useProjectSettings } from '../../contexts/ProjectSettingsContext';
import { rgbaOf, useAnimatedValueAt } from '../../contexts/AnimatedValueContext';
import { patchedNode } from '../../nodePatch';
import { FixedMatrixGroup } from '../../fixedMatrix';
import {
  useCanvasItemState,
  ownAndBackSlots,
  wholeKeySlot,
  type CanvasItemState,
  type CanvasSlot,
} from '../../canvasItemState';

interface ControlCanvasWalkerProps {
  tree: readonly SolveNode[];
  /** Bumps when a sub-scene or texture resolves (`buildSolveTree`), so the memo below re-solves. */
  generation: number;
  viewport: Rect2;
  theme: NativeTheme;
  measurer: TextMeasurer | null;
  /**
   * `Viewport::is_snap_controls_to_pixels_enabled()` for the viewport this walk
   * draws into. Omitted means the root window's, the project setting. A caller
   * that owns another viewport must state it.
   */
  snapToPixels?: boolean;
  /** The live path of the viewport the forest's paths hang below, for the world sort that keys by live path. */
  livePath?: string;
}

export function ControlCanvasWalker({
  tree,
  generation,
  viewport,
  theme,
  measurer,
  snapToPixels,
  livePath = '',
}: ControlCanvasWalkerProps) {
  // Per viewport in Godot (`Viewport::snap_controls_to_pixels`,
  // `scene/main/viewport.h`). `main/main.cpp` applies the project setting to the
  // root window alone, and every other Viewport keeps its `= true` initialiser.
  const projectSnapToPixels = snapControlsToPixelsEnabled(useProjectSettings().settings);
  const snapEnabled = snapToPixels ?? projectSnapToPixels;

  const solved = useMemo(() => {
    const ctx = createSolveContext(theme, measurer);
    return solveControlTree(tree, viewport, ctx);
    // `generation` is a cache-buster, not read inside: a StyleBox or texture in
    // `tree` can change while `tree` keeps its reference.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, generation, measurer, viewport, theme]);
  // The one sort of the canvas sorts the Controls on where this solve puts them. A forest the shared
  // live tree does not hold publishes nothing its paths could confuse, and draws in tree order.
  // A layout effect, so the sort settles before the first paint.
  const canvasSort = useSortedRunsAndPaints();
  const isSortedByCanvas = tree[0] !== undefined && canvasSort.paints.has(joinPath(livePath, tree[0].path));
  const publishToCanvas = usePublishControlTransforms();
  const publishTransforms = isSortedByCanvas ? publishToCanvas : null;
  const owner = useId();
  useLayoutEffect(() => {
    publishTransforms?.(owner, controlTransformsOf(tree, solved, snapEnabled, livePath));
  }, [publishTransforms, owner, tree, solved, snapEnabled, livePath]);
  useLayoutEffect(() => () => publishTransforms?.(owner, null), [publishTransforms, owner]);
  const publishToSort = usePublishSortExtras();
  const publishPieces = isSortedByCanvas ? publishToSort : null;
  const snapsTransforms = useSnaps2DTransformsToPixel();
  useLayoutEffect(() => {
    const snap = { controls: snapEnabled, transforms2D: snapsTransforms };
    publishPieces?.(owner, backPiecesOf(tree, solved, snap, livePath));
  }, [publishPieces, owner, tree, solved, snapEnabled, snapsTransforms, livePath]);
  useLayoutEffect(() => () => publishPieces?.(owner, null), [publishPieces, owner]);
  // Read by the live scene passes, which compose through a Control. Every walk publishes them, sorted or not.
  const publishLocalTransforms = usePublishControlLocalTransforms();
  useLayoutEffect(() => {
    publishLocalTransforms?.(owner, controlTransformsOf(tree, solved, false, livePath));
  }, [publishLocalTransforms, owner, tree, solved, livePath]);
  useLayoutEffect(() => () => publishLocalTransforms?.(owner, null), [publishLocalTransforms, owner]);
  usePublishEditRects(useMemo(() => controlEditRectsOf(tree, solved, livePath), [tree, solved, livePath]));

  return (
    <>
      {tree.map((n) => (
        <RootControlNodeGroup
          key={n.path}
          solveNode={n}
          solved={solved}
          livePath={livePath}
          theme={theme}
          measureText={measurer}
          snapToPixels={snapEnabled}
        />
      ))}
    </>
  );
}

/** A root of the walk's tree, below the drawn item the walk sits in. */
function RootControlNodeGroup(props: Omit<ControlNodeGroupProps, 'walkEnclosing'>) {
  return <ControlNodeGroup {...props} walkEnclosing={useEnclosingCanvasState()} />;
}

interface ControlNodeGroupProps {
  solveNode: SolveNode;
  solved: ReadonlyMap<string, SolvedControl>;
  /** The live path of the viewport the forest's paths hang below, which the sort of its canvas keys by. */
  livePath: string;
  theme: NativeTheme;
  measureText: TextMeasurer | null;
  /** `Viewport::is_snap_controls_to_pixels_enabled()` (`controlPixelSnap.ts`). */
  snapToPixels: boolean;
  /**
   * What the drawn item the walk's root sits in hands down. Each Control's `inheritance` holds every
   * link up to that root, so the whole walk folds over this one state.
   */
  walkEnclosing: InheritedCanvasItemState;
}

/** What a Control inherits along the walk's tree, below the drawn item that hands down `walkEnclosing`. */
function useControlInheritance(
  { inheritance }: SolveNode,
  walkEnclosing: InheritedCanvasItemState
): InheritedCanvasItemState {
  const paths = useMemo(() => inheritance.links.map((link) => link.path), [inheritance]);
  const pushed = usePushedModulatesAt(paths);
  return useMemo(
    () => inheritedAlong(inheritance, walkEnclosing, pushed),
    [inheritance, walkEnclosing, pushed]
  );
}

/**
 * A Control's CanvasItem state. `show_behind_parent` never enters its `z_final`: `_cull_canvas_item`
 * runs both child loops with one `p_z` (`renderer_canvas_cull.cpp:471-490`). The draw sequence counts
 * all live siblings, so Controls interleave with Node2D items.
 */
function useControlState(
  solveNode: SolveNode,
  paint: CanvasItemPaint,
  props: ControlProperties,
  inherited: InheritedCanvasItemState
): CanvasItemState {
  return useCanvasItemState({
    inherited,
    modulate: props.modulate ?? WHITE_MODULATE,
    selfModulate: props.selfModulate ?? WHITE_MODULATE,
    zIndex: props.zIndex,
    zAsRelative: props.zAsRelative,
    // Each reference resolves in the scope of the node that names it: an instanced sub-scene names
    // its materials in its file.
    material: useResolvedCanvasItemMaterial(
      { ref: props.materialPath, useParentMaterial: props.useParentMaterial },
      solveNode.resources,
      inherited.material
    ),
    // Own-or-inherited, not multiplicative: neither property has a self-only layer,
    // so one fold serves this painter and the descendants.
    sampler: useTextureSamplerOver(props.textureFilter, props.textureRepeat, inherited.sampler),
    lightMask: props.lightMask,
    visibilityLayer: props.visibilityLayer,
    sequence: paint.own,
  });
}

/**
 * The slot of each internal back piece the sort placed, by name, at the z of the Control at live
 * path `live` that draws it.
 */
function usePieceSlots(
  solveNode: SolveNode,
  solved: SolvedControl | undefined,
  live: string,
  runs: ReadonlyMap<string, PaintRange>,
  keyAt: CanvasItemState['keyAt']
): ReadonlyMap<string, CanvasSlot> {
  const piecesOf = ysortsChildren(solveNode.node)
    ? controlSolverRegistry.internalBackPieces(solveNode.node.type)
    : undefined;
  return useMemo(() => {
    if (!piecesOf || !solved) return NO_PIECE_SLOTS;
    const slots = new Map<string, CanvasSlot>();
    for (const { name } of piecesOf(solved)) {
      const run = runs.get(backPieceId(live, name));
      if (run) slots.set(name, wholeKeySlot(keyAt(run.base)));
    }
    return slots.size > 0 ? slots : NO_PIECE_SLOTS;
  }, [piecesOf, solved, runs, live, keyAt]);
}

const NO_ITEMS: readonly PlacedItem[] = [];
const NO_USER_DATA = Object.freeze({});

/** `items`, as one where the viewport rounds none of them. */
function useDrawnItems(items: readonly PlacedItem[]): readonly PlacedItem[] {
  const snapsToPixel = useSnaps2DTransformsToPixel();
  return useMemo(() => {
    if (snapsToPixel || items.length < 2) return items;
    return [{ local: placementOfItems(items), ySortEnabled: false }];
  }, [snapsToPixel, items]);
}

/** One Control, under the Node2D chain it promoted past. */
function ControlNodeGroup(props: ControlNodeGroupProps) {
  const items = useDrawnItems(props.solveNode.skippedItems ?? NO_ITEMS);
  return items.reduceRight<ReactNode>(
    (inner, { local, ySortEnabled }) => (
      // paint-order-safe: outside the keyed item group, never between it and a mesh.
      <FixedMatrixGroup
        matrix={threeMatrixFromTransform2D(local)}
        userData={placedItemUserData(ySortEnabled)}
      >
        {inner}
      </FixedMatrixGroup>
    ),
    <ControlItemGroup {...props} />
  );
}

function ControlItemGroup({
  solveNode,
  solved,
  livePath,
  theme,
  measureText,
  snapToPixels,
  walkEnclosing,
}: ControlNodeGroupProps) {
  const props = controlProps(solveNode);
  const inherited = useControlInheritance(solveNode, walkEnclosing);
  const live = joinPath(livePath, solveNode.path);
  const sort = useSortedRunsAndPaints();
  const paint = useMemo(
    () => sortedPaintOf(live, sort.paints.get(live) ?? solveNode.paint, sort.runs, sort.paints),
    [live, sort, solveNode.paint]
  );
  // The clip this Control took, which it hands on to children that are entries of an outer sort.
  const takenClip = useInheritedControlClip();
  const pushedModulate = useAnimatedValueAt(live, 'modulate', rgbaOf);
  const pushedSelfModulate = useAnimatedValueAt(live, 'self_modulate', rgbaOf);
  const tinted = useMemo(
    () => ({
      ...props,
      modulate: pushedModulate ?? props.modulate,
      selfModulate: pushedSelfModulate ?? props.selfModulate,
    }),
    [props, pushedModulate, pushedSelfModulate]
  );
  const state = useControlState(solveNode, paint, tinted, inherited);
  const drawnNode = useMemo(
    () => patchedNode(solveNode.node, pushedModulate ? { modulate: pushedModulate } : undefined),
    [solveNode.node, pushedModulate]
  );
  const handedDown = useHandedDownParent(drawnNode, solveNode.path, solveNode.resources, inherited);
  const { key: renderOrder, tint } = state;
  // For chrome drawn after the whole subtree (Godot's `INTERNAL_MODE_BACK`), from the
  // sequence value the allocator holds after it (`internalBackRoom`).
  const backKey = state.keyAt(paint.back.base);
  const { slot, chromeSlot } = useMemo(() => ownAndBackSlots(renderOrder, backKey), [renderOrder, backKey]);
  const solvedEntry = solved.get(solveNode.path);
  const pieceSlots = usePieceSlots(solveNode, solvedEntry, live, sort.runs, state.keyAt);
  const layerKey = state.keyAt(paint.layer);
  const layerSlot = useMemo(() => wholeKeySlot(layerKey), [layerKey]);
  const isVisible = isVisibleInTree(solveNode);

  // Always present, since the solve walks this tree. The fallback guards a
  // mismatched pair.
  const rect = solvedEntry?.rect ?? ZERO_RECT;

  // The solve says whether `Container::fit_child_in_rect` reset this child to rotation 0 and
  // scale 1, and the snap's rotation gate must see that too.
  const transform = solvedDrawTransformOf(solveNode, solvedEntry ?? { rect });
  const { rotation, scale, pivot } = transform;
  const hasOwnTransform = rotation !== 0 || scale.x !== 1 || scale.y !== 1;
  const { x: scaleX, y: scaleY } = scale;
  const { x: pivotX, y: pivotY } = pivot;
  const internalTransform = useMemo(() => {
    const parts = { rotation, scale: { x: scaleX, y: scaleY }, pivot: { x: pivotX, y: pivotY } };
    const { tx, ty } = controlInternalTransform(parts);
    return node2dGroupProps({ position: { x: tx, y: ty }, rotation, scale: parts.scale, skew: 0 });
  }, [rotation, scaleX, scaleY, pivotX, pivotY]);

  // The internal transform and the origin outside it are one canvas item.
  const itemUserData = canvasItemUserData(solveNode.node);

  // Godot snaps the canvas item, not `get_rect()`, and the internal matrix adds the pivot.
  const origin = snappedControlOrigin(rect, transform, snapToPixels);

  const Painter = controlComponentRegistry.get(solveNode.node.type) ?? ControlFallback;
  const ownChildren = solveNode.children.map((child) => (
    <ControlNodeGroup
      key={child.path}
      solveNode={child}
      solved={solved}
      livePath={livePath}
      theme={theme}
      measureText={measureText}
      snapToPixels={snapToPixels}
      walkEnclosing={walkEnclosing}
    />
  ));
  // Godot culls each entry of a sort with the clip of the sort root (`renderer_canvas_cull.cpp:458`).
  const childElements = sort.mergedSorters.has(live) ? (
    <ControlClipProvider value={takenClip}>{ownChildren}</ControlClipProvider>
  ) : (
    ownChildren
  );

  // Only this node's DIRECT children, so a painter cannot reach across the tree.
  const childRects = useMemo(() => childRectsOf(solveNode.children, solved), [solveNode.children, solved]);

  const internals = internalControlsOf(solveNode, theme);
  const internalBackSlot = useMemo(() => internalBackSlotOf(solveNode, chromeSlot), [solveNode, chromeSlot]);
  const internalEnv = useMemo(
    () => ({ theme, measureText, snapToPixels, inheritedModulate: tint.inherited, zFinal: state.zFinal }),
    [theme, measureText, snapToPixels, tint.inherited, state.zFinal]
  );

  const internalElements = internals.length > 0 && (
    <InternalControls
      internals={internals}
      solved={solved}
      slot={slot}
      chromeSlot={internalBackSlot}
      env={internalEnv}
    />
  );
  // A canvas boundary such as `CanvasLayer` wraps its descendants in fresh
  // context, so they must be its React children. The registration declares it,
  // so a second such type adds no branch here.
  const children = placeChildren(solveNode.node.type, childElements, internalElements);
  // The live path, not the solve path: a nested walk's solve paths start at its viewport.
  const painter = (
    <NodePathProvider path={live}>
      <OwnModulateProvider value={tint.own}>
        <Painter
          solveNode={solveNode}
          rect={rect}
          renderOrder={renderOrder}
          slot={slot}
          tint={tint}
          childTint={tint.internalChild}
          chromeSlot={chromeSlot}
          pieceSlots={pieceSlots}
          layerSlot={layerSlot}
          theme={theme}
          measureText={measureText}
          snapToPixels={snapToPixels}
          childRects={childRects}
          meta={solvedEntry?.meta}
        >
          {children.inPainter}
        </Painter>
      </OwnModulateProvider>
      {children.besidePainter}
    </NodePathProvider>
  );
  // The leaf meshes of a painter read the lit pixel material through context. A CanvasLayer is no
  // CanvasItem, so it declares no item: one would add a light list to the layer's placement.
  const litPainter = isCanvasLayerType(solveNode.node.type) ? (
    painter
  ) : (
    <ClipChildrenScope
      mode={props.clipChildren}
      isYSorted={ysortsChildren(solveNode.node)}
      state={state}
      behindRanges={paint.behind}
      range={paint.range}
    >
      <LitCanvasItemPixels material={state.material} lightMask={state.lightMask} zFinal={state.zFinal}>
        {painter}
      </LitCanvasItemPixels>
    </ClipChildrenScope>
  );
  // A CanvasLayer is no CanvasItem, so no modulate cull skips it.
  const isCulled = state.isCulled && !isCanvasLayerType(solveNode.node.type);
  const content = isCulled ? (
    childElements
  ) : (
    <>
      {litPainter}
      {children.afterPainter}
    </>
  );

  return (
    // Every group here carries the key: three takes `groupOrder` from the nearest
    // enclosing group, so a bare one would reset the pixels inside to zero.
    <group
      name={`${solveNode.node.type}:${solveNode.node.name}`}
      position={[origin.x, -origin.y, 0]}
      visible={isVisible}
      renderOrder={renderOrder}
      userData={hasOwnTransform ? NO_USER_DATA : itemUserData}
    >
      <CanvasItemProvider value={renderOrder}>
        {/* The painter sits inside too: it samples with the sampler the Control hands down,
            which is the Control's own. */}
        <CanvasParentProvider value={handedDown}>
          <OwnCanvasModulateProvider value={state.tint.canvasModulate}>
            {hasOwnTransform ? (
              // Composed in float from its parts, as `_get_internal_transform` is (control.cpp:720-725).
              <Node2DGroup {...internalTransform} renderOrder={renderOrder} userData={itemUserData}>
                {content}
              </Node2DGroup>
            ) : (
              content
            )}
          </OwnCanvasModulateProvider>
        </CanvasParentProvider>
      </CanvasItemProvider>
    </group>
  );
}
