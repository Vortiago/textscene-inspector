/**
 * A seam test of the walker: it feeds `SolveNode` literals, not `buildSolveTree`,
 * and reads only scene-graph names, positions, visibility and rotation, never pixels.
 */
import { skippedPast } from './testing/composedPlacement';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import {
  AnimatedValueProvider,
  animatedValueKey,
  useAnimatedValueRegistry,
  type AnimatedValueRegistry,
} from '../../contexts/AnimatedValueContext';
import type { TscnNode } from '../../../parser/types';
import type { Rect2 } from '../../../godot/math/rect2';
import { TRANSFORM2D_IDENTITY, transform2DGetRotation } from '../../../godot/math/transform2d';
import { transform2DFromThreeMatrix } from '../../node2dTransform';
import type { SolveNode } from './solveTree';
import { nativeTheme } from './nativeTheme';
import { controlSolverRegistry, type ContainerLayoutFn } from './solverRegistry';
import { ControlCanvasWalker } from './ControlCanvasWalker';
import { PixelSnapProvider } from '../../contexts/PixelSnapContext';
import { useNodePath } from '../../contexts/NodePathContext';
import { canvasRenderOrder, layerRankOf, layerRanks } from '../../canvasPaintOrder';
import { LayerRanksProvider } from '../../contexts/PaintOrderContext';
import { controlNode, linkedTree, withPaintRanges } from './testing/solveNode';
import { controlComponentRegistry, type NativeControlComponent } from '../ControlComponentRegistry';
import { CanvasLayerIndexProvider, useCanvasLayerIndex } from '../../lighting2d/canvasItemPlacement';
import { CANVAS_ITEM_Z_MAX, CANVAS_ITEM_Z_MIN } from '../../../godot/rendering/rendering';
import { useResolvedTextureSampler } from '../../canvasItemTextureSampler';
import { useEnclosingCanvasState, type CanvasItemLink } from '../../canvasItemPass/inheritedCanvasState';
import { canvasItemFieldsOf, type CanvasItemNodeFields } from '../../canvasItemPass/canvasItemFields';
import { InheritedFrom, inheritedState } from '../../testing/inheritedFrom';
import { solveNode as emptySolveNode } from './testing/solveNode';
import { controlProps } from '../../../nodes/2d/ui/control/testing/controlProps';
// Side effect: the parser slices register the paint room each type holds.
import '../../../parser/TscnParser';

/** The world canvas's rank, derived, never hardcoded: only a rank's order means
 * anything, and the spacing for undeclared layers moves the value. */
const WORLD_RANK = layerRankOf(layerRanks([]), 0);

// A stand-in for `canvaslayer/Component.tsx`, enough to show the walker threads
// `children` through the painter and republishes `CanvasLayerIndexProvider`.
const StubCanvasLayerNative: NativeControlComponent = ({ solveNode, children }) => {
  const layer = (solveNode.node.properties as { layer?: number }).layer ?? 1;
  return <CanvasLayerIndexProvider value={layer}>{children}</CanvasLayerIndexProvider>;
};

// The walker reads `gui/common/snap_controls_to_pixels` off the project
// settings; nothing else here needs the real provider's async load.
const projectSettingsMock = vi.hoisted(() => ({
  settings: null as Record<string, string> | null,
  viewportSize: { width: 1152, height: 648 },
  themeScale: 1,
}));

vi.mock('../../contexts/ProjectSettingsContext', () => ({
  useProjectSettings: () => projectSettingsMock,
}));

const VIEWPORT: Rect2 = { x: 0, y: 0, w: 1152, h: 648 };

/** Whether `group` holds a Control's own transform at Godot `rotation` and uniform `scale`. */
function isTurnedAndScaled(group: THREE.Group, rotation: number, scale: number): boolean {
  if (!('skew' in group)) return false;
  group.updateMatrix();
  const t = transform2DFromThreeMatrix(group.matrix);
  const close = (a: number, b: number) => Math.abs(a - b) < 1e-5;
  return close(transform2DGetRotation(t), rotation) && close(Math.hypot(t.a, t.b), scale);
}
const THEME = nativeTheme(1);

function solveNode(
  path: string,
  type: string,
  properties: Record<string, unknown>,
  children: SolveNode[] = []
): SolveNode {
  const name = path.split('/').pop()!;
  const tscnNode: TscnNode = controlNode(name, type, controlProps({ name, ...properties }));
  return { ...emptySolveNode(), path, node: tscnNode, children };
}

/** The walker over the one root `root`. */
function walked(root: SolveNode) {
  return (
    <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
  );
}

/** A skipped Node2D at `path` that states `own` of itself, and nothing else. */
function skippedNode2D(path: string, own: Partial<CanvasItemNodeFields> = {}): CanvasItemLink {
  const name = path.split('/').pop()!;
  const node2D: TscnNode = { name, type: 'Node2D', properties: {}, rawProperties: {}, children: [] };
  return {
    fields: { ...canvasItemFieldsOf(node2D)!, ...own },
    resources: emptySolveNode().resources,
    path,
  };
}

/** `subject` promoted past the skipped Node2D items `links`, outermost first. */
function promotedPastLinks(subject: SolveNode, links: CanvasItemLink[]): SolveNode {
  return linkedTree(
    { ...subject, skippedItems: skippedPast(TRANSFORM2D_IDENTITY) },
    { links, startsChain: false }
  );
}

/** A Control class a probe registers under, so the canvas item pass reads its node as a Control. */
const PROBE_TYPE = 'ColorRect';

interface WrapperInstance {
  name: string;
  visible: boolean;
  position: { x: number; y: number; z: number };
  rotation: { z: number };
}

function namedGroup(scene: { findAllByType: (t: string) => { instance: WrapperInstance }[] }, name: string) {
  return (
    scene
      .findAllByType('Group')
      .map((g) => g.instance)
      .find((g) => g.name === name) ?? null
  );
}

describe('<ControlCanvasWalker>', () => {
  afterEach(() => {
    controlSolverRegistry.clear();
    controlComponentRegistry.clear();
    projectSettingsMock.settings = null;
  });

  it("gives each painter its live path, the walk's own path joined to the solve path", async () => {
    const seen: (string | null)[] = [];
    const PathProbe: NativeControlComponent = () => {
      seen.push(useNodePath());
      return null;
    };
    controlComponentRegistry.register({ typeName: 'PathProbe', Component: PathProbe });
    await ReactThreeTestRenderer.create(
      <ControlCanvasWalker
        tree={[solveNode('Mark', 'PathProbe', {})]}
        generation={0}
        viewport={VIEWPORT}
        theme={THEME}
        measurer={null}
        livePath="Root/Panel"
      />
    );
    expect(seen).toContain('Root/Panel/Mark');
    expect(seen).not.toContain('Mark');
  });

  it('emits one named group per Control, at its solved rect (Godot pixels, +Y down → three -y)', async () => {
    // anchors all 0 → rect = offsets directly: x=100,y=50,w=80,h=40.
    const root = solveNode('Root', 'TestType', {
      anchorLeft: 0,
      anchorTop: 0,
      anchorRight: 0,
      anchorBottom: 0,
      offsetLeft: 100,
      offsetTop: 50,
      offsetRight: 180,
      offsetBottom: 90,
    });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    const group = namedGroup(renderer.scene, 'TestType:Root');
    expect(group).not.toBeNull();
    expect(group!.position.x).toBeCloseTo(100);
    expect(group!.position.y).toBeCloseTo(-50);
  });

  it('a nested child solves relative to its parent rect and positions accordingly', async () => {
    const child = solveNode('Root/Child', 'TestType', { anchorsPreset: 15 }); // FULL_RECT of the parent
    const root = solveNode(
      'Root',
      'TestType',
      {
        anchorLeft: 0,
        anchorTop: 0,
        anchorRight: 0,
        anchorBottom: 0,
        offsetLeft: 100,
        offsetTop: 50,
        offsetRight: 180,
        offsetBottom: 90,
      },
      [child]
    );

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    const childGroup = namedGroup(renderer.scene, 'TestType:Child');
    expect(childGroup).not.toBeNull();
    expect(childGroup!.position.x).toBeCloseTo(0);
    expect(childGroup!.position.y).toBeCloseTo(0);
  });

  it('honours visible === false on the node itself', async () => {
    const hidden = solveNode('Hidden', 'TestType', { anchorsPreset: 15, visible: false });
    const shown = solveNode('Shown', 'TestType', { anchorsPreset: 15 });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker
        tree={[hidden, shown]}
        generation={0}
        viewport={VIEWPORT}
        theme={THEME}
        measurer={null}
      />
    );

    expect(namedGroup(renderer.scene, 'TestType:Hidden')!.visible).toBe(false);
    expect(namedGroup(renderer.scene, 'TestType:Shown')!.visible).toBe(true);
  });

  it("honours `parent_visible_in_tree` — the Control's own `visible` is only half of `is_visible_in_tree`", async () => {
    // `visible && parent_visible_in_tree` (canvas_item.cpp:62-64). A node promoted
    // past a skipped Node2D, or hoisted out of the ancestor whose flag still
    // reaches it (canvas_item.cpp:103-108, 311-316), has no enclosing group, so
    // only the solve carries the flag.
    const promoted: SolveNode = {
      ...solveNode('Promoted', 'TestType', { anchorsPreset: 15 }),
      parentVisibleInTree: false,
    };
    const shown = solveNode('Shown', 'TestType', { anchorsPreset: 15 });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker
        tree={[promoted, shown]}
        generation={0}
        viewport={VIEWPORT}
        theme={THEME}
        measurer={null}
      />
    );

    expect(namedGroup(renderer.scene, 'TestType:Promoted')!.visible).toBe(false);
    expect(namedGroup(renderer.scene, 'TestType:Shown')!.visible).toBe(true);
  });

  it('draws a fallback outline sized to the solved rect for a type with no Native painter', async () => {
    const root = solveNode('Root', 'UnregisteredType', {
      anchorLeft: 0,
      anchorTop: 0,
      anchorRight: 0,
      anchorBottom: 0,
      offsetLeft: 0,
      offsetTop: 0,
      offsetRight: 64,
      offsetBottom: 32,
    });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    const lines = renderer.scene.findAllByType('LineSegments');
    expect(lines).toHaveLength(1);
    const geometry = (lines[0]!.instance as THREE.LineSegments).geometry as {
      boundingBox: { max: { x: number; y: number }; min: { x: number; y: number } } | null;
      computeBoundingBox: () => void;
    };
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    expect(box.max.x - box.min.x).toBeCloseTo(64);
    expect(box.max.y - box.min.y).toBeCloseTo(32);
  });

  it("applies a free Control's own rotation on an inner group about its pivot", async () => {
    const root = solveNode('Root', 'TestType', { anchorsPreset: 15, rotation: Math.PI / 2 });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    const groups = renderer.scene.findAllByType('Group').map((g) => g.instance as THREE.Group);
    expect(groups.some((g) => isTurnedAndScaled(g, Math.PI / 2, 1))).toBe(true);
  });

  it('gives a child the scale of its Control in the world matrix a clip reads before any frame', async () => {
    const PaintProbe: NativeControlComponent = ({ solveNode: painted }) => (
      <group name={`painted:${painted.path}`} />
    );
    controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: PaintProbe });
    const root = solveNode('Root', PROBE_TYPE, { anchorsPreset: 15, scale: { x: 1.25, y: 1.25 } });
    const renderer = await ReactThreeTestRenderer.create(walked(linkedTree(root)));
    const painted = renderer.scene
      .findAllByType('Group')
      .map((g) => g.instance as THREE.Group)
      .find((g) => g.name === 'painted:Root')!;
    painted.updateWorldMatrix(true, false);
    expect(painted.matrixWorld.elements[0]).toBe(1.25);
  });

  it('gives a promoted Control its skipped chain in the world matrix a clip reads before any frame', async () => {
    const PaintProbe: NativeControlComponent = ({ solveNode: painted }) => (
      <group name={`painted:${painted.path}`} />
    );
    controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: PaintProbe });
    const root = {
      ...solveNode('Root', PROBE_TYPE, {}),
      skippedItems: skippedPast({ ...TRANSFORM2D_IDENTITY, a: 2, d: 2 }),
    };
    const renderer = await ReactThreeTestRenderer.create(walked(linkedTree(root)));
    const painted = renderer.scene
      .findAllByType('Group')
      .map((g) => g.instance as THREE.Group)
      .find((g) => g.name === 'painted:Root')!;
    painted.updateWorldMatrix(true, false);
    expect(painted.matrixWorld.elements[0]).toBe(2);
  });

  describe('the groups of a skipped chain', () => {
    const MOVED = { ...TRANSFORM2D_IDENTITY, tx: 10.4 };
    const chain = [
      { local: MOVED, ySortEnabled: false },
      { local: MOVED, ySortEnabled: false },
    ];

    /** The groups around a Control that promoted past `chain`, and where they place it. */
    async function groupsAround(snapsTransforms: boolean) {
      const root = { ...solveNode('Root', 'TestType', {}), skippedItems: chain };
      const renderer = await ReactThreeTestRenderer.create(
        <PixelSnapProvider transforms={snapsTransforms} vertices={false} viewportSize={{ x: 64, y: 64 }}>
          {walked(linkedTree(root))}
        </PixelSnapProvider>
      );
      const scene = renderer.scene.instance as unknown as THREE.Scene;
      scene.updateMatrixWorld();
      const groups: THREE.Object3D[] = [];
      scene.traverse((object) => {
        if (object.matrix.elements[12] !== 0) groups.push(object);
      });
      return { count: groups.length, x: groups.at(-1)!.matrixWorld.elements[12]! };
    }

    it('are one for the whole chain where the viewport does not snap', async () => {
      const { count, x } = await groupsAround(false);
      expect(count).toBe(1);
      expect(x).toBeCloseTo(20.8, 4);
    });

    it('are one for each item where the viewport rounds each (renderer_canvas_cull.cpp:360-365)', async () => {
      const { count, x } = await groupsAround(true);
      expect(count).toBe(2);
      expect(x).toBeCloseTo(20.8, 4);
    });
  });

  it('composes a promoted Control’s OWN rotation with its `skippedItems` transform — never double-applying, never disagreeing on direction/origin', async () => {
    // Node2D ancestor: rotation=PI/2 at (100,0). core/math/transform_2d.h:
    // 249-254 (rot=PI/2, scale=(1,1), skew=0): a=0,b=1,c=-1,d=0.
    const ancestorTransform = {
      a: Math.cos(Math.PI / 2),
      b: Math.sin(Math.PI / 2),
      c: -Math.sin(Math.PI / 2),
      d: Math.cos(Math.PI / 2),
      tx: 100,
      ty: 0,
    };
    // rect (10,0,20,20): anchors 0, offsets (10,0,30,20). The Control's own
    // rotation=PI/2 turns about its pivot (default (0,0), its own top-left)
    // before the ancestor's transform applies outside it.
    const root: SolveNode = {
      ...solveNode('Root', 'TestType', {
        anchorLeft: 0,
        anchorTop: 0,
        anchorRight: 0,
        anchorBottom: 0,
        offsetLeft: 10,
        offsetTop: 0,
        offsetRight: 30,
        offsetBottom: 20,
        rotation: Math.PI / 2,
      }),
      skippedItems: skippedPast(ancestorTransform),
    };

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    // The outline's centre (rect.w/2, -rect.h/2) = (10, -10) turns -PI/2 about (0,0) to (-10,-10), moves by
    // the rect origin to (0,-10), and `threeMatrixFromTransform2D` maps it to (90, 0). A
    // wrong direction or origin lands elsewhere. `updateMatrixWorld`, not
    // `updateWorldMatrix`, recomputes from the scene down through the wrapper.
    (renderer.scene as unknown as { instance: THREE.Object3D }).instance.updateMatrixWorld(true);
    const outline = renderer.scene.findAllByType('LineSegments')[0]!.instance as THREE.Object3D;
    const p = new THREE.Vector3().setFromMatrixPosition(outline.matrixWorld);
    // The Control's own transform is Godot's float one.
    expect(p.x).toBeCloseTo(90, 5);
    expect(p.y).toBeCloseTo(0, 5);
  });

  it("a container's child ignores its own rotation/scale (Container::fit_child_in_rect resets it)", async () => {
    const TYPE = 'TestWalkerContainer';
    const stack: ContainerLayoutFn = (_n, children, contentRect) => {
      const out = new Map<string, Rect2>();
      children.forEach((c) => out.set(c.node.path, contentRect));
      return out;
    };
    controlSolverRegistry.registerContainerLayout(TYPE, stack);

    const child = solveNode('Stack/Child', 'TestType', {
      anchorsPreset: 15,
      rotation: Math.PI / 4,
      scale: { x: 2, y: 2 },
    });
    const root = solveNode('Stack', TYPE, { anchorsPreset: 15 }, [child]);

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
    );

    const groups = renderer.scene.findAllByType('Group').map((g) => g.instance);
    expect(groups.every((g) => g.rotation.z === 0)).toBe(true);
  });

  describe('a placement-only layout', () => {
    const TYPE = 'TestWalkerPlacementOnly';
    const placeInContentRect: ContainerLayoutFn = (_n, children, contentRect) => {
      const out = new Map<string, Rect2>();
      children.forEach((c) => out.set(c.node.path, contentRect));
      return {
        rects: out,
        childScales: new Map([['Host/Scaled', { x: 0.5, y: 0.5 }]]),
        resetsChildTransform: false,
      };
    };
    const authored = { anchorsPreset: 15, rotation: 0.3, scale: { x: 3, y: 3 } };

    async function groupsOf(...children: SolveNode[]) {
      controlSolverRegistry.registerContainerLayout(TYPE, placeInContentRect);
      const root = solveNode('Host', TYPE, { anchorsPreset: 15 }, children);
      const renderer = await ReactThreeTestRenderer.create(
        <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
      );
      return renderer.scene.findAllByType('Group').map((g) => g.instance as THREE.Group);
    }

    it('draws a child at the scale the layout returns and its authored rotation', async () => {
      const groups = await groupsOf(solveNode('Host/Scaled', 'TestType', authored));
      expect(groups.some((g) => isTurnedAndScaled(g, 0.3, 0.5))).toBe(true);
      expect(groups.some((g) => isTurnedAndScaled(g, 0.3, 3))).toBe(false);
    });

    it('keeps the authored scale of a child the layout returns none for', async () => {
      const groups = await groupsOf(solveNode('Host/Plain', 'TestType', authored));
      expect(groups.some((g) => isTurnedAndScaled(g, 0.3, 3))).toBe(true);
    });
  });

  it("takes each Control's renderOrder from the shared canvas key at its own draw sequence", async () => {
    const child = solveNode('Root/Child', 'TestType', { anchorsPreset: 15 });
    const root = solveNode('Root', 'TestType', { anchorsPreset: 15 }, [child]);

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker
        tree={withPaintRanges([root])}
        generation={0}
        viewport={VIEWPORT}
        theme={THEME}
        measurer={null}
      />
    );

    const lines = renderer.scene
      .findAllByType('LineSegments')
      .map((l) => l.instance as { renderOrder: number });
    // The key a Node2D canvas item takes, with no band of its own, so a Control
    // interleaves with the world. Pre-order: Root first in its run, Child next.
    const at = (sequence: number) => canvasRenderOrder({ layerRank: WORLD_RANK, zFinal: 0, sequence });
    expect(lines.some((l) => l.renderOrder === at(1))).toBe(true);
    expect(lines.some((l) => l.renderOrder === at(2))).toBe(true);
  });

  it('puts every Control under a CanvasLayer on that layer, reaching arbitrarily nested descendants', async () => {
    controlComponentRegistry.register({
      typeName: 'CanvasLayer',
      Component: StubCanvasLayerNative,
      // The walker places children as siblings unless the registration opts in.
      wrapsChildren: true,
    });
    const grandchild = solveNode('Layer/Child/Grandchild', 'TestType', { anchorsPreset: 15 });
    const child = solveNode('Layer/Child', 'TestType', { anchorsPreset: 15 }, [grandchild]);
    const layer = solveNode('Layer', 'CanvasLayer', { layer: 5 }, [child]);

    const renderer = await ReactThreeTestRenderer.create(
      <LayerRanksProvider value={layerRanks([5])}>
        <ControlCanvasWalker
          tree={withPaintRanges([layer])}
          generation={0}
          viewport={VIEWPORT}
          theme={THEME}
          measurer={null}
        />
      </LayerRanksProvider>
    );

    const lines = renderer.scene
      .findAllByType('LineSegments')
      .map((l) => (l.instance as { renderOrder: number }).renderOrder);
    const onLayer = (sequence: number) =>
      canvasRenderOrder({ layerRank: layerRankOf(layerRanks([5]), 5), zFinal: 0, sequence });
    // Both descendants reach the layer at consecutive sequences. "Above the
    // world" alone would pass with the Grandchild dropped: every rank-5 key
    // exceeds every world key.
    expect(lines).toContain(onLayer(2));
    expect(lines).toContain(onLayer(3));
    // …and the layer as a whole still sits above the world canvas.
    const worldCeiling = canvasRenderOrder({
      layerRank: layerRankOf(layerRanks([5]), 0),
      zFinal: CANVAS_ITEM_Z_MAX,
      sequence: 0,
    });
    expect(lines.every((order) => order > worldCeiling)).toBe(true);
  });

  it('paints no Control under a modulate alpha below 0.007, but still paints one on its CanvasLayer below', async () => {
    const PaintProbe: NativeControlComponent = ({ solveNode: painted }) => (
      <group name={`painted:${painted.path}@${useCanvasLayerIndex()}`} />
    );
    controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: PaintProbe });
    controlComponentRegistry.register({
      typeName: 'CanvasLayer',
      Component: StubCanvasLayerNative,
      wrapsChildren: true,
    });
    const onLayer = solveNode('Root/Layer/OnLayer', PROBE_TYPE, { anchorsPreset: 15 });
    const layer = solveNode('Root/Layer', 'CanvasLayer', { layer: 1 }, [onLayer]);
    const child = solveNode('Root/Child', PROBE_TYPE, { anchorsPreset: 15 });
    const root = solveNode(
      'Root',
      PROBE_TYPE,
      { anchorsPreset: 15, modulate: { r: 1, g: 1, b: 1, a: 0.006 } },
      [child, layer]
    );
    const renderer = await ReactThreeTestRenderer.create(
      <LayerRanksProvider value={layerRanks([1])}>{walked(linkedTree(root))}</LayerRanksProvider>
    );
    const painted = renderer.scene
      .findAllByType('Group')
      .map((g) => (g.instance as THREE.Group).name)
      .filter((name) => name.startsWith('painted:'));
    expect(painted).toEqual(['painted:Root/Layer/OnLayer@1']);
  });

  it('draws a negative-layer CanvasLayer under the world canvas, still reaching its Control', async () => {
    controlComponentRegistry.register({
      typeName: 'CanvasLayer',
      Component: StubCanvasLayerNative,
      // The walker places children as siblings unless the registration opts in.
      wrapsChildren: true,
    });
    const child = solveNode('Layer/Child', 'TestType', { anchorsPreset: 15 });
    const layer = solveNode('Layer', 'CanvasLayer', { layer: -1 }, [child]);
    const worldSide = solveNode('WorldSide', 'TestType', { anchorsPreset: 15 });

    const renderer = await ReactThreeTestRenderer.create(
      <LayerRanksProvider value={layerRanks([-1])}>
        <ControlCanvasWalker
          tree={withPaintRanges([layer, worldSide])}
          generation={0}
          viewport={VIEWPORT}
          theme={THEME}
          measurer={null}
        />
      </LayerRanksProvider>
    );

    const lines = renderer.scene
      .findAllByType('LineSegments')
      .map((l) => l.instance as { renderOrder: number });
    // Godot's `layer < 0` draws before the world canvas, decided by the layer,
    // not the sequence: a layer -1 Control authored last would come first too.
    const worldFloor = canvasRenderOrder({
      layerRank: layerRankOf(layerRanks([-1]), 0),
      zFinal: CANVAS_ITEM_Z_MIN,
      sequence: 0,
    });
    expect(lines.some((l) => l.renderOrder < worldFloor)).toBe(true);
    expect(lines.some((l) => l.renderOrder >= worldFloor)).toBe(true);
  });

  it('hands the painter a chromeSlot at its own back slot, after its deepest descendant and before the next sibling', async () => {
    // A real Control type, since only a Control holds a back slot (`internalBackRoom`). The
    // registry clears after each test.
    controlComponentRegistry.register({
      typeName: 'Panel',
      Component: ({ chromeSlot }) => <group name="order-probe" renderOrder={chromeSlot.key} />,
    });
    const grandchild = solveNode('Root/Child/Grandchild', 'TestType', { anchorsPreset: 15 });
    const child = solveNode('Root/Child', 'TestType', { anchorsPreset: 15 }, [grandchild]);
    const root = solveNode('Root', 'Panel', { anchorsPreset: 15 }, [child]);
    const sibling = solveNode('Sibling', 'TestType', { anchorsPreset: 15 });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker
        tree={withPaintRanges([root, sibling])}
        generation={0}
        viewport={VIEWPORT}
        theme={THEME}
        measurer={null}
      />
    );

    const probe = renderer.scene
      .findAllByType('Group')
      .map((g) => g.instance as { name: string; renderOrder: number })
      .find((g) => g.name === 'order-probe')!;
    const lines = renderer.scene
      .findAllByType('LineSegments')
      .map((l) => l.instance as { renderOrder: number });
    // Root, Child and Grandchild take 1 to 3, the back slot 4, and the sibling 5.
    const at = (sequence: number) => canvasRenderOrder({ layerRank: WORLD_RANK, zFinal: 0, sequence });
    expect(lines.some((l) => l.renderOrder === at(3))).toBe(true);
    expect(lines.some((l) => l.renderOrder === at(5))).toBe(true);
    expect(probe.renderOrder).toBe(at(4));
  });

  it('leaves every Control group at z=0 regardless of CanvasLayer nesting — paint order comes from renderOrder alone', async () => {
    const child = solveNode('Layer/Child', 'TestType', { anchorsPreset: 15 });
    const layer = solveNode('Layer', 'CanvasLayer', { layer: 3 }, [child]);
    const bare = solveNode('Bare', 'TestType', { anchorsPreset: 15 });

    const renderer = await ReactThreeTestRenderer.create(
      <ControlCanvasWalker
        tree={[layer, bare]}
        generation={0}
        viewport={VIEWPORT}
        theme={THEME}
        measurer={null}
      />
    );

    const groups = renderer.scene
      .findAllByType('Group')
      .map((g) => g.instance as { position: { z: number } });
    expect(groups.length).toBeGreaterThan(0);
    expect(groups.every((g) => g.position.z === 0)).toBe(true);
  });

  describe('texture sampler of a promoted Control', () => {
    const NEAREST = 1;
    const LINEAR = 2;
    // Names its group after the sampler its own node resolved, which the walker publishes around it.
    const SamplerProbe: NativeControlComponent = () => {
      const { filter, repeat } = useResolvedTextureSampler();
      return <group name={`sampler:filter=${filter},repeat=${repeat}`} />;
    };

    async function resolvedSampler(promoted: SolveNode): Promise<string> {
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: SamplerProbe });
      const renderer = await ReactThreeTestRenderer.create(
        <ControlCanvasWalker
          tree={[promoted]}
          generation={0}
          viewport={VIEWPORT}
          theme={THEME}
          measurer={null}
        />
      );
      const probe = renderer.scene
        .findAllByType('Group')
        .map((g) => g.instance)
        .find((g) => g.name.startsWith('sampler:'))!;
      return probe.name.slice('sampler:'.length);
    }

    function promotedPastNearest(own = {}): SolveNode {
      return promotedPastLinks(solveNode('N/Promoted', PROBE_TYPE, { anchorsPreset: 15, ...own }), [
        skippedNode2D('N', { textureFilter: NEAREST }),
      ]);
    }

    it('inherits the filter a skipped Node2D ancestor names, where it names none itself', async () => {
      const reading = await resolvedSampler(promotedPastNearest());
      expect(reading).toBe('filter=1,repeat=1');
    });

    it('lets its own filter beat the skipped ancestor', async () => {
      const reading = await resolvedSampler(promotedPastNearest({ textureFilter: LINEAR }));
      expect(reading).toBe('filter=2,repeat=1');
    });
  });

  describe('the z_final a Control hands down (Light2D culling)', () => {
    // Names its group after the `z_final` its enclosing item hands down: a hook runs only inside a
    // real component.
    const ZProbe: NativeControlComponent = () => (
      <group name={`ZProbe:z=${useEnclosingCanvasState().zFinal}`} />
    );

    function zProbeReading(renderer: {
      scene: { findAllByType: (t: string) => { instance: { name: string } }[] };
    }): number {
      const probe = renderer.scene
        .findAllByType('Group')
        .map((g) => g.instance)
        .find((g) => g.name.startsWith('ZProbe:z='))!;
      return Number(probe.name.slice('ZProbe:z='.length));
    }

    it("gives a bare Control's child an ambient z of 0 — no ancestor z_index, no CanvasLayer", async () => {
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: ZProbe });
      const probe = solveNode('Root/Probe', PROBE_TYPE, {});
      const root = solveNode('Root', 'Control', { anchorsPreset: 15 }, [probe]);

      const renderer = await ReactThreeTestRenderer.create(walked(linkedTree(root)));

      expect(zProbeReading(renderer)).toBe(0);
    });

    it("accumulates a Control's own authored z_index onto the ambient for its child", async () => {
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: ZProbe });
      const probe = solveNode('Root/Probe', PROBE_TYPE, {});
      const root = solveNode('Root', 'Control', { anchorsPreset: 15, zIndex: 7 }, [probe]);

      const renderer = await ReactThreeTestRenderer.create(walked(linkedTree(root)));

      expect(zProbeReading(renderer)).toBe(7);
    });

    it('accumulates z_index down a nested Control chain, exactly like Node2D (accumulateCanvasItemZ)', async () => {
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: ZProbe });
      const probe = solveNode('A/B/Probe', PROBE_TYPE, {});
      const b = solveNode('A/B', 'Control', { anchorsPreset: 15, zIndex: 3 }, [probe]);
      const a = solveNode('A', 'Control', { anchorsPreset: 15, zIndex: 5 }, [b]);

      const renderer = await ReactThreeTestRenderer.create(walked(linkedTree(a)));

      expect(zProbeReading(renderer)).toBe(8);
    });

    it("restarts the chain at a Control's own z_index when z_as_relative is false (renderer_canvas_cull.cpp:433)", async () => {
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: ZProbe });
      const probe = solveNode('A/B/Probe', PROBE_TYPE, {});
      const b = solveNode('A/B', 'Control', { anchorsPreset: 15, zIndex: 3, zAsRelative: false }, [probe]);
      const a = solveNode('A', 'Control', { anchorsPreset: 15, zIndex: 5 }, [b]);

      const renderer = await ReactThreeTestRenderer.create(walked(linkedTree(a)));

      expect(zProbeReading(renderer)).toBe(3);
    });

    it('reaches a Control nested inside a wrapsChildren painter (e.g. CanvasLayer) without losing accumulation', async () => {
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: ZProbe });
      controlComponentRegistry.register({
        typeName: 'CanvasLayer',
        Component: StubCanvasLayerNative,
        wrapsChildren: true,
      });
      const probe = solveNode('Layer/Child/Probe', PROBE_TYPE, {});
      const child = solveNode('Layer/Child', 'Control', { anchorsPreset: 15, zIndex: 4 }, [probe]);
      const layer = solveNode('Layer', 'CanvasLayer', { layer: 5 }, [child]);

      const renderer = await ReactThreeTestRenderer.create(walked(linkedTree(layer)));

      expect(zProbeReading(renderer)).toBe(4);
    });

    it("clamps the accumulated z_final to Godot's canvas-item range while the authored z_index property itself stays unclamped", async () => {
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: ZProbe });
      const highProbe = solveNode('High/Probe', PROBE_TYPE, {});
      const high = solveNode('High', 'Control', { anchorsPreset: 15, zIndex: 9000 }, [highProbe]);

      const highRenderer = await ReactThreeTestRenderer.create(walked(linkedTree(high)));
      expect(zProbeReading(highRenderer)).toBe(CANVAS_ITEM_Z_MAX);
      // `PROPERTY_HINT_RANGE` is a slider clamp, not a setter guard:
      // `CanvasItem::set_z_index` clamps nothing, so the authored value stays.
      expect((high.node.properties as { zIndex?: number }).zIndex).toBe(9000);

      const lowProbe = solveNode('Low/Probe', PROBE_TYPE, {});
      const low = solveNode('Low', 'Control', { anchorsPreset: 15, zIndex: -9000 }, [lowProbe]);

      const lowRenderer = await ReactThreeTestRenderer.create(walked(linkedTree(low)));
      expect(zProbeReading(lowRenderer)).toBe(CANVAS_ITEM_Z_MIN);
    });

    it('folds a SKIPPED Node2D ancestor\u2019s own z_index in — `p_z` accumulates down the SAME chain as modulate', async () => {
      // `p_z = CLAMP(p_z + ci->z_index, \u2026)` for every item the cull walk
      // descends through (`renderer_canvas_cull.cpp:430-434`), and a skipped
      // Node2D IS one of them: it mounts no group in this walk, so without its link a Control
      // promoted past it reads the enclosing z.
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: ZProbe });
      const promoted = promotedPastLinks(
        solveNode('N/Promoted', 'Control', { anchorsPreset: 15, zIndex: 2 }, [
          solveNode('N/Promoted/Probe', PROBE_TYPE, {}),
        ]),
        [skippedNode2D('N', { zIndex: 5 })]
      );

      const renderer = await ReactThreeTestRenderer.create(
        <ControlCanvasWalker
          tree={[promoted]}
          generation={0}
          viewport={VIEWPORT}
          theme={THEME}
          measurer={null}
        />
      );

      expect(zProbeReading(renderer)).toBe(7);
    });

    it('folds a chain of skipped ancestors one STEP at a time, so an absolute z restarts it', async () => {
      // `z_relative == false` takes `p_z = ci->z_index` outright
      // (`renderer_canvas_cull.cpp:433`), which a pre-summed total could not
      // express.
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: ZProbe });
      const promoted = promotedPastLinks(
        solveNode('M/N/Promoted', 'Control', { anchorsPreset: 15 }, [
          solveNode('M/N/Promoted/Probe', PROBE_TYPE, {}),
        ]),
        [skippedNode2D('M', { zIndex: 50 }), skippedNode2D('M/N', { zIndex: 3, zAsRelative: false })]
      );

      const renderer = await ReactThreeTestRenderer.create(
        <ControlCanvasWalker
          tree={[promoted]}
          generation={0}
          viewport={VIEWPORT}
          theme={THEME}
          measurer={null}
        />
      );

      expect(zProbeReading(renderer)).toBe(3);
    });

    it("puts a painter in its own z_final, which a light's z window tests (renderer_canvas_cull.cpp:468)", async () => {
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: ZProbe });
      const probe = solveNode('Root/Probe', PROBE_TYPE, { zIndex: 4 });
      const root = solveNode('Root', 'Control', { anchorsPreset: 15, zIndex: 5 }, [probe]);

      const renderer = await ReactThreeTestRenderer.create(walked(linkedTree(root)));

      expect(zProbeReading(renderer)).toBe(9);
    });
  });

  describe('own-pixel tint handed to the painter', () => {
    // Names its group after the tint it was given and the ambient it could read,
    // as `zprop:` does above.
    const TintProbe: NativeControlComponent = ({ tint }) => (
      <group
        name={`tint:own=${tint.own.r},alpha=${tint.own.a},ambient=${useEnclosingCanvasState().modulate.r}`}
      />
    );

    function tintReading(renderer: {
      scene: { findAllByType: (t: string) => { instance: { name: string } }[] };
    }): string {
      return renderer.scene
        .findAllByType('Group')
        .map((g) => g.instance)
        .find((g) => g.name.startsWith('tint:'))!.name;
    }

    async function renderProbe(
      properties: Record<string, unknown>,
      ambient?: { r: number; g: number; b: number; a: number }
    ) {
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: TintProbe });
      const root = solveNode('Root', PROBE_TYPE, { anchorsPreset: 15, ...properties });
      const walker = walked(linkedTree(root));
      return ReactThreeTestRenderer.create(
        ambient ? (
          <InheritedFrom state={inheritedState({ modulate: ambient })}>{walker}</InheritedFrom>
        ) : (
          walker
        )
      );
    }

    it('hands a painter the child tint without self_modulate, and tint with it', async () => {
      const ChildTintProbe: NativeControlComponent = ({ tint, childTint }) => (
        <group name={`tint:own=${tint.own.r},child=${childTint.own.r}`} />
      );
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: ChildTintProbe });
      const root = solveNode('Root', PROBE_TYPE, {
        anchorsPreset: 15,
        modulate: { r: 0.5, g: 0.5, b: 0.5, a: 1 },
        selfModulate: { r: 0.5, g: 0.5, b: 0.5, a: 1 },
      });
      const renderer = await ReactThreeTestRenderer.create(walked(linkedTree(root)));
      expect(tintReading(renderer)).toBe('tint:own=0.25,child=0.5');
    });

    it('tints its own pixels with the modulate and self_modulate a track pushes on it', async () => {
      const ChildTintProbe: NativeControlComponent = ({ tint, childTint }) => (
        <group name={`tint:own=${tint.own.r},alpha=${tint.own.a},child=${childTint.own.r}`} />
      );
      controlComponentRegistry.register({ typeName: PROBE_TYPE, Component: ChildTintProbe });
      let registry!: AnimatedValueRegistry;
      function RegistryProbe() {
        registry = useAnimatedValueRegistry();
        return null;
      }
      const root = solveNode('Root', PROBE_TYPE, { anchorsPreset: 15 });
      const renderer = await ReactThreeTestRenderer.create(
        <AnimatedValueProvider>
          <RegistryProbe />
          {walked(linkedTree(root))}
        </AnimatedValueProvider>
      );

      await ReactThreeTestRenderer.act(async () => {
        registry.set(animatedValueKey('Root', 'modulate'), [0.5, 0.5, 0.5, 1]);
        registry.set(animatedValueKey('Root', 'self_modulate'), [1, 1, 1, 0]);
      });

      expect(tintReading(renderer)).toBe('tint:own=0.5,alpha=0,child=0.5');
    });

    it('defaults to opaque white when neither tint property is authored', async () => {
      expect(tintReading(await renderProbe({}))).toBe('tint:own=1,alpha=1,ambient=1');
    });

    it('multiplies the ambient by self_modulate — 0.25, never the ambient folded twice at 0.125', async () => {
      // The 0.5 is AMBIENT, not this node's `modulate`: authoring it as
      // `modulate` would read 0.25 under a walker that folds the ambient twice
      // as well, and pin nothing.
      const name = await renderProbe(
        { selfModulate: { r: 0.5, g: 0.5, b: 0.5, a: 0.5 } },
        {
          r: 0.5,
          g: 0.5,
          b: 0.5,
          a: 0.5,
        }
      ).then(tintReading);
      expect(name).toBe('tint:own=0.25,alpha=0.25,ambient=0.5');
    });

    it("carries this node's OWN modulate into its own pixels, once — Godot's `_cull_canvas_item` chain", async () => {
      // `renderer_canvas_cull.cpp` folds `ci->modulate` into the inherited
      // value and draws the item at that × `ci->self_modulate`, so a node's own
      // `modulate` tints its own chrome as well as its descendants'.
      const name = await renderProbe(
        {
          modulate: { r: 0.5, g: 0.5, b: 0.5, a: 0.5 },
          selfModulate: { r: 0.5, g: 0.5, b: 0.5, a: 0.5 },
        },
        { r: 0.5, g: 0.5, b: 0.5, a: 0.5 }
      ).then(tintReading);
      expect(name).toBe('tint:own=0.125,alpha=0.125,ambient=0.25');
    });

    it('converts the composed sRGB product to linear exactly once', async () => {
      controlComponentRegistry.register({
        typeName: 'LinearProbe',
        Component: ({ tint }) => <group name={`linear:${tint.color.r},${tint.opacity}`} />,
      });
      const root = solveNode('Root', 'LinearProbe', {
        anchorsPreset: 15,
        selfModulate: { r: 0.5, g: 0.5, b: 0.5, a: 0.5 },
      });
      const renderer = await ReactThreeTestRenderer.create(
        <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
      );
      const name = renderer.scene
        .findAllByType('Group')
        .map((g) => g.instance)
        .find((g) => g.name.startsWith('linear:'))!.name;
      const expected = new THREE.Color().setRGB(0.5, 0.5, 0.5, THREE.SRGBColorSpace);
      expect(name).toBe(`linear:${expected.r},0.5`);
    });
  });

  // `Control::_update_canvas_item_transform` floors the canvas item's
  // translation to whole pixels; the solved rect keeps full precision.
  describe('whole-pixel snap of the drawn origin', () => {
    function freeAt(x: number, y: number, extra: Record<string, unknown> = {}): SolveNode {
      return solveNode('Root', 'TestType', {
        anchorLeft: 0,
        anchorTop: 0,
        anchorRight: 0,
        anchorBottom: 0,
        offsetLeft: x,
        offsetTop: y,
        offsetRight: x + 80,
        offsetBottom: y + 40,
        ...extra,
      });
    }

    async function rootPosition(node: SolveNode, snapToPixels?: boolean) {
      const renderer = await ReactThreeTestRenderer.create(
        <ControlCanvasWalker
          tree={[node]}
          generation={0}
          viewport={VIEWPORT}
          theme={THEME}
          measurer={null}
          snapToPixels={snapToPixels}
        />
      );
      return namedGroup(renderer.scene, 'TestType:Root')!.position;
    }

    it('floors a fractional origin the way Godot does — `(xform[2] + Vector2(0.5, 0.5)).floor()`', async () => {
      const position = await rootPosition(freeAt(516.5, 306.5));

      expect(position.x).toBeCloseTo(517);
      expect(position.y).toBeCloseTo(-307);
    });

    it('floors in Godot +Y-down space, negating only afterwards (a negated floor would give -306)', async () => {
      // floor(-0.6 + 0.5) = -1 on BOTH axes in Godot space; the emitted
      // three-space y is the negation of that, +1.
      const position = await rootPosition(freeAt(-0.6, -0.6));

      expect(position.x).toBeCloseTo(-1);
      expect(position.y).toBeCloseTo(1);
    });

    it('leaves an already-whole origin untouched', async () => {
      const position = await rootPosition(freeAt(100, 50));

      expect(position.x).toBeCloseTo(100);
      expect(position.y).toBeCloseTo(-50);
    });

    it('still snaps at a rotation that is a multiple of 45° (sin(rotation * 4) vanishes)', async () => {
      const position = await rootPosition(freeAt(10.5, 20.5, { rotation: Math.PI / 4 }));

      expect(position.x).toBeCloseTo(11);
      expect(position.y).toBeCloseTo(-21);
    });

    it('does NOT snap at a rotation that is not a multiple of 45°', async () => {
      const position = await rootPosition(freeAt(10.5, 20.5, { rotation: 0.3 }));

      expect(position.x).toBeCloseTo(10.5);
      expect(position.y).toBeCloseTo(-20.5);
    });

    it('snaps the composite origin — position plus the pivot/scale transform’s own translation', async () => {
      // Godot 4.6.3 draws a ColorRect at (100, 100) with pivot_offset
      // (10.25, 10.25) and scale (2, 2) with its top-left at
      // exactly 90, floor(100 - 10.25 + 0.5). The inner pivot groups add the
      // -10.25, so the outer group carries the snapped total minus it.
      const position = await rootPosition(
        freeAt(100, 100, { pivotOffset: { x: 10.25, y: 10.25 }, scale: { x: 2, y: 2 } })
      );

      expect(position.x).toBeCloseTo(100.25);
      expect(position.y).toBeCloseTo(-100.25);
    });

    it('snaps a container child even when it carries its own rotation (fit_child_in_rect resets it)', async () => {
      const TYPE = 'TestSnapContainer';
      controlSolverRegistry.registerContainerLayout(TYPE, (_n, children, contentRect) => {
        const out = new Map<string, Rect2>();
        children.forEach((c) => out.set(c.node.path, { ...contentRect, x: 40.5, y: 60.5 }));
        return out;
      });

      const child = solveNode('Stack/Child', 'TestType', { rotation: 0.3, scale: { x: 2, y: 2 } });
      const root = solveNode('Stack', TYPE, { anchorsPreset: 15 }, [child]);

      const renderer = await ReactThreeTestRenderer.create(
        <ControlCanvasWalker tree={[root]} generation={0} viewport={VIEWPORT} theme={THEME} measurer={null} />
      );

      const position = namedGroup(renderer.scene, 'TestType:Child')!.position;
      expect(position.x).toBeCloseTo(41);
      expect(position.y).toBeCloseTo(-61);
    });

    it('honours `gui/common/snap_controls_to_pixels = false`', async () => {
      projectSettingsMock.settings = { 'gui/common/snap_controls_to_pixels': 'false' };

      const position = await rootPosition(freeAt(516.5, 306.5));

      expect(position.x).toBeCloseTo(516.5);
      expect(position.y).toBeCloseTo(-306.5);
    });

    it('snaps when the project sets the key to true, and when it sets nothing at all', async () => {
      projectSettingsMock.settings = { 'gui/common/snap_controls_to_pixels': 'true' };
      expect((await rootPosition(freeAt(516.5, 306.5))).x).toBeCloseTo(517);

      projectSettingsMock.settings = {};
      expect((await rootPosition(freeAt(516.5, 306.5))).x).toBeCloseTo(517);
    });

    // `Viewport::snap_controls_to_pixels` is a per-VIEWPORT flag defaulting to
    // true (`scene/main/viewport.h`), and `main/main.cpp` hands the project
    // setting to the ROOT window only. A caller that owns its own viewport
    // therefore states the flag rather than inheriting the project's.
    it('lets a caller override the project setting for its own viewport', async () => {
      projectSettingsMock.settings = { 'gui/common/snap_controls_to_pixels': 'false' };

      expect((await rootPosition(freeAt(516.5, 306.5), true)).x).toBeCloseTo(517);
    });

    it('lets a caller turn the snap off while the project leaves it on', async () => {
      projectSettingsMock.settings = { 'gui/common/snap_controls_to_pixels': 'true' };

      expect((await rootPosition(freeAt(516.5, 306.5), false)).x).toBeCloseTo(516.5);
    });

    it('falls back to the project setting when the caller states nothing', async () => {
      projectSettingsMock.settings = { 'gui/common/snap_controls_to_pixels': 'false' };

      expect((await rootPosition(freeAt(516.5, 306.5), undefined)).x).toBeCloseTo(516.5);
    });
  });
});
