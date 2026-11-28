/**
 * Recursive walker that turns a parsed scene into a React tree, one registered
 * component per node, loading instanced sub-scenes as it goes. It mounts no
 * `<Canvas>` and no context provider: `<TscnCanvas>` and `<TscnPreviewShell>` own those.
 */

import { useNoComponentReport } from './viewStatus/useNoComponentReport.js';
import { ControlCanvasSpace } from './ControlCanvasSpace.js';
import { Fragment, memo, useCallback, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { SceneScope, TscnNode } from '../parser/types.js';
import type { LiveNode } from '../resources/liveNode.js';
import { belowRoot, joinPath } from '../utils/nodePath.js';
import { canvasLayerRanks, ysortsChildren } from './canvasPaintOrder.js';
import { isCanvasLayerType } from './canvasItemClass.js';
import { YSortDispatcher } from './YSortDispatcher.js';
import { LayerRanksProvider } from './contexts/PaintOrderContext.js';
import {
  PaintFrameProvider,
  useChildPaintFrames,
  useNodePaint,
  useRootPaintFrames,
  type PaintFrame,
} from './canvasItemPass/nodePaint.js';
import { nodeComponentRegistry } from './NodeComponentRegistry.js';
import { useViewportSelection } from './hooks/useViewportSelection.js';
import { useCanvasPickListeners } from './hooks/useCanvasPickListeners.js';
import { useSceneRenderCount } from './frameProfile/FrameProfiler.js';
import { useCanvasWorkspace } from './contexts/CanvasWorkspaceContext.js';
import { drawsInWorkspace } from './nodeWorkspaceVisibility.js';
import { useAnimatedValueAt } from './contexts/AnimatedValueContext.js';
import { useNodeObjectRegistration } from './hooks/useNodeObjectRegistration.js';
import { NodePathProvider } from './contexts/NodePathContext.js';
import {
  childEnterOrders,
  childOrders,
  TreeOrderProvider,
  useTreeOrder,
  type TreeOrder,
} from './contexts/TreeOrderContext.js';
import { VisibilityParentScope } from './visibilityRange/VisibilityParentContext.js';
import {
  InstancedScenePathsProvider,
  useInstancedScenePaths,
} from './contexts/InstancedScenePathsContext.js';
import { InstanceOwnerProvider } from './contexts/InstanceOwnersContext.js';
import { UnownedSubtree } from './contexts/UnownedSubtreeContext.js';
import { sameData } from '../utils/sameData.js';
import {
  seatedRootsOf,
  useLiveTreeSelection,
  useLiveStepOf,
  type SharedLiveTree,
} from './useLiveSceneTree.js';
import { RelayTarget } from './animation/RelayTarget.js';
import { useDispatchedNode } from './liveNodePatches.js';
import { useResourceLoader } from '../resources/ResourceLoaderContext.js';
import { resolveInstancePath } from '../resources/SubResourceResolver.js';
import { useInstancedScene } from './hooks/useInstancedScene.js';
import { SceneResourcesProvider, useSceneResources } from './SceneResourcesContext.js';
import { MissingResourcePlaceholder } from './components/MissingResourcePlaceholder.js';
import { GuardedNodeComponent } from './components/GuardedNodeComponent.js';
import { NodeEditorIcon } from './nodeIcon/NodeEditorIcon.js';
import { useCanvasModulateColor, CanvasModulateContext } from './canvasModulate.js';
import { SpriteBase3DChildAccum } from './spriteBase3DColorAccum.js';
import { CanvasLayerScope } from './canvasLayerScope.js';
import { CanvasRootScope } from './canvasRootScope.js';
import {
  ParentTypeProvider,
  ParentSpaceScope,
  TopLevelScope,
  useParentSpaceFamily,
  WorldRoot,
} from './parentSpaceScope.js';
import { GlbInstanceProvider } from './internal/glb-scene-root/GlbInstanceContext.js';
import { liftedWithoutOverrides } from './internal/glb-scene-root/glbNodeOverrides.js';
import { glbHostChildrenInOrder } from './internal/glb-scene-root/glbHierarchy.js';
import { useGlb } from '../resources/useGlb.js';
import { GlbRootNode } from './internal/glb-scene-root/GlbRootNode.js';
import { loneGlbRootPath } from '../resources/glbSceneRoot.js';
import { prefetchCsgModule } from './csg/csgModule.js';
import { warn } from '../logger.js';
import { usePlaceViewport } from './contexts/ViewportPassRegistryContext.js';
import { UndrawnNodeChildren } from './UndrawnNodeChildren.js';
import { isViewportBoundary } from './viewportRender/viewportBoundary.js';
import { spaceFamilyOf } from '../godot/scene/parentSpace.js';
import { useIsEditorHint } from './contexts/EditorHintContext.js';

/** Does this subtree contain anything that needs boolean evaluation? */
function containsCsgShape(node: TscnNode): boolean {
  if (nodeComponentRegistry.isCsgShape(node.type)) return true;
  return node.children.some(containsCsgShape);
}

export interface NodeDispatcherProps {
  /** A detached walk takes its roots here. A scene view reads its roots from the live tree. */
  nodes?: readonly TscnNode[];
}

/**
 * Whether Godot hides `node` and its subtree, which no component of its own hides: a Node3D whose
 * `visible` is false hides its Node3D descendants (`node_3d.cpp:1132-1143`), and a hidden CanvasLayer
 * hides its canvas items (`canvas_layer.cpp:49-64`, `canvas_item.cpp:325-329`). A descendant of another
 * family escapes to the world root first (`parentSpaceScope.tsx`), so the wrapper hides only what
 * Godot hides. `animatedVisible` is the value an AnimationPlayer track pushes, null when none does.
 */
function hidesSubtree(node: TscnNode, animatedVisible: boolean | null): boolean {
  if (spaceFamilyOf(node.type) !== 'Node3D' && !isCanvasLayerType(node.type)) return false;
  return !(animatedVisible ?? (node.properties as { visible?: boolean }).visible !== false);
}

const NO_NODES: readonly TscnNode[] = [];

function dispatchOf(nodes: readonly TscnNode[]) {
  return {
    names: nodes.map((node) => node.name),
    ranks: canvasLayerRanks(nodes),
    hasCsg: nodes.some(containsCsgShape),
  };
}

const liveDispatch = (live: SharedLiveTree) => dispatchOf(seatedRootsOf(live));

function LiveRoot({ index }: { index: number }) {
  const select = useCallback((live: SharedLiveTree) => seatedRootsOf(live)[index], [index]);
  const node = useLiveTreeSelection(select, Object.is);
  return node && <DispatchedNode node={node} path={node.name} />;
}

export const NodeDispatcher = memo(function NodeDispatcher({ nodes }: NodeDispatcherProps) {
  useSceneRenderCount();
  const { handlers } = useViewportSelection();
  // The running game picks no node.
  const pointerHandlers = useIsEditorHint() ? handlers : null;
  useCanvasPickListeners(pointerHandlers);

  const live = useLiveTreeSelection(nodes ? null : liveDispatch, sameData);
  const { names, ranks, hasCsg } = useMemo(() => live ?? dispatchOf(nodes ?? NO_NODES), [live, nodes]);
  // Early, as FrameOnOpen frames a CSG result only after the loader settles. CsgPrimitive evaluates it.
  useEffect(() => {
    if (hasCsg) prefetchCsgModule();
  }, [hasCsg]);

  const canvasModulate = useCanvasModulateColor(nodes);
  // Pure functions of the tree, so the Control walk derives the same numbers on its own.
  const rootOrders = useMemo(() => childOrders([], names.length), [names.length]);
  const rootFrames = useRootPaintFrames(nodes ?? NO_NODES);

  return (
    // paint-order-safe: one pointer root, as R3F raycasts once per handler (one per node would cost depth).
    <group onPointerDown={pointerHandlers?.onPointerDown}>
      {/* A CanvasModulate tints the canvas, not its subtree, so it has its own
          context: each item multiplies it into its own pixels once, and an
          Unshaded item skips it, as Godot's base pass does. */}
      <CanvasModulateContext.Provider value={canvasModulate}>
        <LayerRanksProvider value={ranks}>
          {/* Inside the pointer root, so a click on a node that escaped its parent reaches it. */}
          <WorldRoot>
            {names.map((name, i) => (
              <InPaintFrame key={name} frame={rootFrames?.[i]}>
                <TreeOrderProvider order={rootOrders[i]!}>
                  {nodes ? <DispatchedNode node={nodes[i]!} path={name} /> : <LiveRoot index={i} />}
                </TreeOrderProvider>
              </InPaintFrame>
            ))}
          </WorldRoot>
        </LayerRanksProvider>
      </CanvasModulateContext.Provider>
    </group>
  );
});

interface DispatchedNodeProps {
  node: LiveNode;
  path: string;
}

/**
 * Sends a node with an `instance` ref to `InstancedNode` and every other node to
 * `PlainNode`. It holds no hooks, so the branch is free of rules-of-hooks concerns.
 */
export const DispatchedNode = memo(function DispatchedNode({ node, path }: DispatchedNodeProps): ReactNode {
  const dispatched = node.instance ? (
    <InstancedNode node={node} path={path} />
  ) : (
    <PlainNode node={node} path={path} />
  );

  const scoped = node.scope ? (
    <OwnResourceScope scope={node.scope}>{dispatched}</OwnResourceScope>
  ) : (
    dispatched
  );
  if (!node.isUnowned) return scoped;
  return <UnownedSubtree>{scoped}</UnownedSubtree>;
});

/**
 * Provides the scope a node carries (`LiveNode.scope`). Under another scene's provider a
 * grafted node's `ExtResource("3")` and `SubResource("1")` name a different resource or
 * none. The provider prepends onto the ambient pool, so the node's own scope wins an id
 * both hold. Its enclosing scenes come too, so the node may instance the scene it sits in.
 */
function OwnResourceScope({ scope, children }: { scope: SceneScope; children: ReactNode }): ReactNode {
  const resources = (
    <SceneResourcesProvider
      externalResources={scope.externalResources}
      internalResources={scope.internalResources}
    >
      {children}
    </SceneResourcesProvider>
  );
  return scope.instancedScenePaths ? (
    <InstancedScenePathsProvider paths={scope.instancedScenePaths}>{resources}</InstancedScenePathsProvider>
  ) : (
    resources
  );
}

/**
 * The node without the children `isDropped` names, and the same reference when it names none, so
 * the `useMemo([node])`s in `PlainNode` stay valid. `some` comes before `filter` since most nodes
 * drop nothing.
 */
function withoutChildrenWhere(node: TscnNode, isDropped: (child: TscnNode) => boolean): TscnNode {
  if (!node.children.some(isDropped)) return node;
  return { ...node, children: node.children.filter((child) => !isDropped(child)) };
}

/**
 * The node without its deep children, whose parent path descends into this
 * instance's content. Here they would take the instance's transform, so they render
 * nowhere. `GlbInstanceProvider` still gets them all, and `GlbAttachedChildren` mounts each
 * typed one under the GLB object its path names.
 */
function withoutDeepChildren(node: TscnNode): TscnNode {
  return withoutChildrenWhere(node, (child) => !!child.instanceSubPath);
}

/**
 * The node without its property overrides and what is written below them. Where the instanced
 * scene is unknown or missing, nothing takes an override, so it draws nothing: Godot skips a node
 * it cannot find (`packed_scene.cpp:310`).
 */
function withoutOverrideSubtrees(node: TscnNode): TscnNode {
  return withoutChildrenWhere(node, (child) => child.overridesExistingNode === true);
}

/**
 * The node without its property overrides, `[node name="Torso" parent="."]`, and with the nodes
 * written below them lifted to the instance. Godot takes the existing node by name and adds none
 * (`packed_scene.cpp:280-283`), so an override of an instanced GLB's object draws no node:
 * `GlbInstanceProvider` hands it to the GLB, which applies it.
 */
function withoutPropertyOverrides(node: TscnNode): TscnNode {
  if (!node.children.some((child) => child.overridesExistingNode)) return node;
  return { ...node, children: liftedWithoutOverrides(node.children) };
}

interface PlainNodeProps extends DispatchedNodeProps {
  /** Extra rendered subtree appended after the node's own inline children. */
  children?: ReactNode;
  /** Where the inline children take their tree order from. The node's own order by default. */
  inlineChildrenOrder?: TreeOrder;
}

/**
 * Renders one non-instance node into its wrapper `<group>` and registered
 * component, with its inline children and the `extraChildren` of the instance
 * fallback. A merged instance root renders here like an authored node.
 */
function PlainNode({
  node: authored,
  path,
  children: extraChildren,
  inlineChildrenOrder,
}: PlainNodeProps): ReactNode {
  // A RemoteTransform target and a path-mode CSGPolygon3D read what the live scene passes bind
  // at their path, since a sub-scene's node is shared by every instance of it (ADR-0060).
  const { node, followsRelay } = useDispatchedNode(authored, path);
  const ownOrder = useTreeOrder();
  const inlineBase = inlineChildrenOrder ?? ownOrder;
  const inlineOrders = useMemo(
    () => childEnterOrders(inlineBase, node.children),
    [inlineBase, node.children]
  );
  const workspace = useCanvasWorkspace();
  // Before the early returns, for rules-of-hooks. A node of the shared live tree reads its paint by
  // path, and its children read theirs, so only a node drawn outside that tree hands down runs.
  const paint = useNodePaint(node, path);
  const childFrames = useChildPaintFrames(node, path, paint);
  // A pushed `visible` takes the place of the authored one, as a GLB node's does.
  const animatedVisible = useAnimatedValueAt(path, 'visible', (value) => value[0] !== 0);
  const isHidden = hidesSubtree(node, animatedVisible);
  // A CanvasLayer is a canvas of its own, which `<CanvasLayerScope>` draws (`canvas_layer.cpp:261-267`).
  const startsCanvas = isCanvasLayerType(node.type);

  // Whether `Object::cast_to<CanvasItem>(get_parent())` succeeds for this node.
  const parentIsCanvasItem = useParentSpaceFamily() === 'CanvasItem';

  const wrapperRef = useNodeObjectRegistration(path);
  // A viewport takes its place in the pass order from here: a Control-only one mounts its pass
  // outside this walk.
  usePlaceViewport(isViewportBoundary(node.type) ? path : null);
  useNoComponentReport(path, node.type);

  if (!drawsInWorkspace(node.type, workspace))
    return <UndrawnNodeChildren node={node} path={path} frames={childFrames} />;

  const sortsChildren = ysortsChildren(node);
  const inlineChildren = sortsChildren
    ? []
    : node.children.map((child, i) => (
        <InPaintFrame key={child.name} frame={childFrames?.children[i]}>
          <TreeOrderProvider order={inlineOrders[i]!}>
            <DispatchedNode node={child} path={joinPath(path, child.name)} />
          </TreeOrderProvider>
        </InPaintFrame>
      ));

  const children: ReactNode[] = [];
  // Inside the node's own group, as a child, so the icon sits at its origin whatever the component draws.
  const editorIcon = nodeComponentRegistry.editorIconOf(node.type);
  if (editorIcon) {
    children.push(<NodeEditorIcon key="__icon" node={node} registration={editorIcon} />);
  }
  if (node.children.length > 0 || sortsChildren) {
    // The world walk sorts the children of any `y_sort_enabled` item, as `CanvasItem` does
    // (`canvas_item.cpp:706-709`), with the rows and children a TileMap or TileMapLayer adds.
    children.push(
      <Fragment key="__inline">{sortsChildren ? <YSortDispatcher node={node} /> : inlineChildren}</Fragment>
    );
  }
  if (extraChildren) {
    // Injected sub-scene roots draw after the authored children, in the room
    // `reservesRoom` holds back for them.
    children.push(
      <InPaintFrame key="__extra" frame={childFrames?.tail}>
        {extraChildren}
      </InPaintFrame>
    );
  }

  // The wrapper is registered both ways: the pointer root resolves a hit mesh to
  // its nearest registered ancestor, and the highlights find a path's Object3D.
  return (
    <ParentSpaceScope node={node}>
      <NodePathProvider path={path}>
        <VisibilityParentScope node={node} path={path}>
          {/* paint-order-safe: the selection wrapper, outside the item's own group,
            which `<CanvasItem2D>` renders nearer to every mesh. A type that draws
            without that ritual takes its key from `useCanvasKeyOfNode`. */}
          <group ref={wrapperRef} visible={!isHidden}>
            {/* Inside the eye-toggle group: a top_level canvas root drops its
              ancestors' transform and tint but not their visibility. A root whose
              parent is no CanvasItem left them all in `<ParentSpaceScope>`. */}
            <TopLevelScope node={node}>
              <CanvasRootScope node={node} parentIsCanvasItem={parentIsCanvasItem}>
                {/* The cast each descendant the component renders runs against this node
                  (`node_3d.cpp:150`, `canvas_item.cpp:565-571`), answered with its type: for a
                  merged instance, the sub-scene root's type. A y-sort reorder keeps it, since
                  every level it lifts past is a CanvasItem. */}
                <ParentTypeProvider value={node.type}>
                  <ControlCanvasSpace node={node} path={path}>
                    <GuardedNodeComponent node={node}>
                      {children.length > 0 ? (
                        /* At every level, so a non-sprite parent overwrites with white:
                       `sprite_3d.cpp:75` accumulates from the immediate parent only. */
                        <SpriteBase3DChildAccum node={node}>
                          {startsCanvas ? (
                            <CanvasLayerScope node={node}>
                              {/* `<CanvasLayerScope>` is shared with the Control walk's
                              `CanvasLayer` painter. A canvas root below draws on this
                              layer's canvas (`canvas_item.cpp:246-252`), so a node that
                              escapes inside it stays under the layer's own group. */}
                              <WorldRoot>{children}</WorldRoot>
                            </CanvasLayerScope>
                          ) : (
                            <>{children}</>
                          )}
                        </SpriteBase3DChildAccum>
                      ) : null}
                    </GuardedNodeComponent>
                  </ControlCanvasSpace>
                </ParentTypeProvider>
              </CanvasRootScope>
            </TopLevelScope>
            {followsRelay && <RelayTarget path={path} node={node} />}
          </group>
        </VisibilityParentScope>
      </NodePathProvider>
    </ParentSpaceScope>
  );
}

/**
 * The two groups of a GLB instance's children in tree order. Godot adds the sub-scene's own
 * nodes when it instantiates the sub-scene, before the instancing scene adds its children
 * (`packed_scene.cpp:231-264`, `:535-541`).
 */
const GLB_OBJECTS = 0;
const INSTANCING_SCENE_NODES = 1;

/**
 * Loads the PackedScene a node's `instance` ref names and composes it into the
 * tree. A single-root `.tscn` merges into the instance node at the same path
 * (ADR-0013). A `.glb` is the instance node's own content, mounted at its path. Either way the
 * loaded scene's resources are scoped to the subtree. An instance of a scene that already encloses
 * it (cyclic instancing), or of one Godot refuses to instantiate, renders as a failed load.
 */
function InstancedNode({ node, path }: DispatchedNodeProps): ReactNode {
  const ambientScope = useSceneResources();
  const { externalResources } = ambientScope;
  const enclosingScenePaths = useInstancedScenePaths();
  const instanceRef = node.instance ?? '';
  const scenePath = resolveInstancePath(instanceRef, externalResources);
  const isCyclic = scenePath !== null && enclosingScenePaths.includes(scenePath);
  // Null for a scene this node never loads: an unresolvable ref or a cycle.
  const loadPath = isCyclic ? null : scenePath;

  // Registered here, not in a parent: React runs a parent's effect after this
  // component's load effect.
  const result = useInstancedScene(instanceRef, externalResources, loadPath);
  const loadedScene = result.status === 'loaded' ? (result.value ?? null) : null;

  // The scenes that enclose the content of a `.glb` instance. A stable identity,
  // since it keys the provider below.
  const contentScenePaths = useMemo(
    () => (loadPath ? [...enclosingScenePaths, loadPath] : enclosingScenePaths),
    [enclosingScenePaths, loadPath]
  );

  // The same merge the tree, inspector and panels make. `effective !== node`
  // means a single root `.tscn` merged in. A `.glb` or a refused scene returns `node`.
  // The live tree hands back the same step until a load changes it, so a hover elsewhere
  // does not re-merge this subtree.
  const scope = useMemo<SceneScope>(
    () => ({ ...ambientScope, instancedScenePaths: enclosingScenePaths }),
    [ambientScope, enclosingScenePaths]
  );
  const step = useLiveStepOf(node, scope);
  const effective = step.node;

  const isRefused = isCyclic || step.isRefusedInstance;
  useEffect(() => {
    if (isRefused) warn(`[NodeDispatcher] "${path}" instances ${scenePath}, which Godot refuses`);
  }, [isRefused, path, scenePath]);

  const glbPath = loneGlbRootPath(loadedScene?.nodes ?? []);
  // Loaded here, not by the GLB root, for its objects: the host children move to their `index=`
  // among them (`packed_scene.cpp:541-544`). The root takes this load.
  const glb = useGlb(glbPath);
  const loader = useResourceLoader();
  // Memoized: `PlainNode` memoizes a subtree scan on node identity, and a stripped node is a new
  // object. The order is read only for a child that states an `index=`, from the loader's template,
  // whose children every consumer of the GLB shares.
  const shallow = useMemo(() => {
    const stripped = withoutDeepChildren(glbPath !== undefined ? withoutPropertyOverrides(node) : node);
    if (!glb.value || !stripped.children.some((child) => child.index !== undefined)) return stripped;
    const objects = (glbPath && loader?.glbMeshes.getCached(glbPath)) || glb.value;
    return { ...stripped, children: glbHostChildrenInOrder(objects, stripped.children) };
  }, [node, glbPath, glb.value, loader]);
  // What the node draws while its instanced scene is unknown or missing. Memoized like `shallow`.
  const held = useMemo(() => withoutDeepChildren(withoutOverrideSubtrees(node)), [node]);
  const order = useTreeOrder();
  const groupOrders = useMemo(() => childOrders(order, 2), [order]);
  // Unresolvable ref, cycle, refused scene or failed load: keep the node visible with a magenta
  // placeholder child, matching the missing-texture UX. Godot's editor makes a `MissingNode` here
  // (`packed_scene.cpp:267-269`), which the host's own children hang below.
  if (!loadPath || result.status === 'unavailable' || step.isRefusedInstance) {
    return (
      <PlainNode node={held} path={path}>
        <MissingResourcePlaceholder shape="box" />
      </PlainNode>
    );
  }
  // Still loading: render the instancing node's own subtree; the merged
  // result swaps in once the sub-scene arrives.
  if (result.status === 'pending' || !loadedScene) {
    return <PlainNode node={held} path={path} />;
  }

  // The merged node carries the sub-scene's scope, which `DispatchedNode` provides.
  if (effective !== node) {
    return (
      <InstanceOwnerProvider path={belowRoot(path)} editablePaths={loadedScene.editableInstances}>
        <DispatchedNode node={effective} path={path} />
      </InstanceOwnerProvider>
    );
  }

  // Not merged and not a GLB, so the live tree and the loader disagree on this scene: draw the
  // node as authored, not a non-GLB root through the GLB mount.
  if (glbPath === undefined) return <PlainNode node={held} path={path} />;

  // A `.glb` mounts at this node's path.
  return (
    <InstanceOwnerProvider path={belowRoot(path)} editablePaths={loadedScene.editableInstances}>
      <GlbInstanceProvider node={node} path={path} glb={glb}>
        <PlainNode node={shallow} path={path} inlineChildrenOrder={groupOrders[INSTANCING_SCENE_NODES]!}>
          <SceneResourcesProvider
            internalResources={loadedScene.internalResources}
            externalResources={loadedScene.externalResources}
          >
            <InstancedScenePathsProvider paths={contentScenePaths}>
              <TreeOrderProvider order={[...groupOrders[GLB_OBJECTS]!, 0]}>
                <GlbRootNode node={loadedScene.nodes[0]!} />
              </TreeOrderProvider>
            </InstancedScenePathsProvider>
          </SceneResourcesProvider>
        </PlainNode>
      </GlbInstanceProvider>
    </InstanceOwnerProvider>
  );
}

/** `children` in `frame`, or as they are where they read the paint pass themselves. */
export function InPaintFrame({
  frame,
  children,
}: {
  frame: PaintFrame | undefined;
  children: ReactNode;
}): ReactNode {
  return frame ? <PaintFrameProvider value={frame}>{children}</PaintFrameProvider> : children;
}
