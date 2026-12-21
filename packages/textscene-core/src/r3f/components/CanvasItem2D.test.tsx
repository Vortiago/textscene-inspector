/**
 * <CanvasItem2D>, the shared CanvasItem ritual: the Node2D transform group,
 * z_index draw order, visibility and hierarchical modulate, read from rendered
 * three.js state.
 */
import { describe, it, expect, vi } from 'vitest';
import type * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { parseNode2D } from '../../nodes/base/node2d/parser';
import type { TscnNode } from '../../parser/types';
import type { Node2DProperties } from '../../nodes/base/node2d/types';
import { CanvasItem2D } from './CanvasItem2D';
import {
  AnimatedValueProvider,
  animatedValueKey,
  useAnimatedValueRegistry,
  type AnimatedValueRegistry,
} from '../contexts/AnimatedValueContext';
import { NodePathProvider } from '../contexts/NodePathContext';
import { canvasRenderOrder, layerRankOf, layerRanks } from '../canvasPaintOrder';
import { CanvasCullMaskProvider, type CanvasItemState } from '../canvasItemState';
import type { ItemPlacement, LitItemRead } from '../lighting2d/itemLightList';
import {
  CanvasLighting2DContext,
  INERT_CANVAS_LIGHTING,
  type CanvasLighting2D,
} from '../lighting2d/lightPassContext';

/** The world canvas's rank, derived rather than hardcoded: only a rank's order means anything. */
const WORLD_RANK = layerRankOf(layerRanks([]), 0);

const heading = { type: 'node', attributes: { type: 'Node2D', name: 'CI' } };

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function makeNode(raw: Record<string, string> = {}): TscnNode {
  return {
    rawProperties: {},
    name: 'CI',
    type: 'Node2D',
    children: [],
    properties: parseNode2D(heading, raw),
  };
}

/** `node.properties` narrowed to this suite's node type, the same cast a real Component dispatcher applies. */
function node2DProps(node: TscnNode): Node2DProperties {
  return node.properties as Node2DProperties;
}

describe('CanvasItem2D', () => {
  it('renders a named group carrying the conjugated Node2D transform and z_index draw order', async () => {
    const node = makeNode({ position: 'Vector2(100, 50)', rotation: '0.5', z_index: '2' });
    const r = await ReactThreeTestRenderer.create(<CanvasItem2D node={node} props={node2DProps(node)} />);
    const group = r.scene.children[0]!.instance as THREE.Group;
    expect(group.name).toBe('CI');
    expect(group.position.x).toBeCloseTo(100, 5);
    expect(group.position.y).toBeCloseTo(-50, 5); // Godot +Y down → three −Y
    // Draw order is `renderOrder`, not depth: the group stays in the z=0 plane.
    expect(group.position.z).toBeCloseTo(0, 5);
    expect(group.renderOrder).toBe(canvasRenderOrder({ layerRank: WORLD_RANK, zFinal: 2, sequence: 0 }));
    expect(group.rotation.z).toBeCloseTo(-0.5, 5); // clockwise-positive → negated
  });

  it('hides the group when visible is false', async () => {
    const node = makeNode({ visible: 'false' });
    const r = await ReactThreeTestRenderer.create(<CanvasItem2D node={node} props={node2DProps(node)} />);
    const group = r.scene.children[0]!.instance as THREE.Group;
    expect(group.visible).toBe(false);
  });

  describe('a pushed visible value', () => {
    let registry: AnimatedValueRegistry;
    function RegistryProbe() {
      registry = useAnimatedValueRegistry();
      return null;
    }
    const mount = (node: TscnNode) =>
      ReactThreeTestRenderer.create(
        <AnimatedValueProvider>
          <RegistryProbe />
          <NodePathProvider path="CI">
            <CanvasItem2D node={node} props={node2DProps(node)} />
          </NodePathProvider>
        </AnimatedValueProvider>
      );
    const push = (value: number[] | null) =>
      ReactThreeTestRenderer.act(async () => registry.set(animatedValueKey('CI', 'visible'), value));

    it('hides the group, and shows it again when released', async () => {
      const r = await mount(makeNode());
      const group = r.scene.children[0]!.instance as THREE.Group;

      await push([0]);
      expect(group.visible).toBe(false);

      await push(null);
      expect(group.visible).toBe(true);
    });

    it('shows a group whose authored visible is false', async () => {
      const r = await mount(makeNode({ visible: 'false' }));

      await push([1]);

      expect((r.scene.children[0]!.instance as THREE.Group).visible).toBe(true);
    });
  });

  describe('a pushed modulate value', () => {
    let registry: AnimatedValueRegistry;
    function RegistryProbe() {
      registry = useAnimatedValueRegistry();
      return null;
    }
    const body = ({ tint }: { tint: { color: THREE.Color; opacity: number } }) => (
      <mesh>
        <planeGeometry />
        <meshBasicMaterial color={tint.color} opacity={tint.opacity} transparent />
      </mesh>
    );
    const mount = (node: TscnNode) =>
      ReactThreeTestRenderer.create(
        <AnimatedValueProvider>
          <RegistryProbe />
          <NodePathProvider path="CI">
            <CanvasItem2D node={node} props={node2DProps(node)} body={body} />
          </NodePathProvider>
        </AnimatedValueProvider>
      );
    const push = (property: string, value: number[] | null) =>
      ReactThreeTestRenderer.act(async () => registry.set(animatedValueKey('CI', property), value));
    const materialOf = (r: Awaited<ReturnType<typeof mount>>) =>
      (r.scene.findAllByType('Mesh')[0]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial;

    it('tints the own pixels, and shows the authored modulate again when released', async () => {
      const r = await mount(makeNode({ modulate: 'Color(1, 1, 1, 1)' }));

      await push('modulate', [0.5, 0.5, 0.5, 0.25]);
      expect(materialOf(r).color.r).toBeCloseTo(srgbToLinear(0.5), 4);
      expect(materialOf(r).opacity).toBeCloseTo(0.25, 5);

      await push('modulate', null);
      expect(materialOf(r).opacity).toBeCloseTo(1, 5);
    });

    it('hands a pushed modulate down to a child, and keeps a pushed self_modulate on its own pixels', async () => {
      const child = makeNode();
      const r = await ReactThreeTestRenderer.create(
        <AnimatedValueProvider>
          <RegistryProbe />
          <NodePathProvider path="CI">
            <CanvasItem2D node={makeNode()} props={node2DProps(makeNode())} body={body}>
              <NodePathProvider path="CI/Child">
                <CanvasItem2D node={child} props={node2DProps(child)} body={body} />
              </NodePathProvider>
            </CanvasItem2D>
          </NodePathProvider>
        </AnimatedValueProvider>
      );
      const childMaterial = () =>
        (r.scene.findAllByType('Mesh')[1]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial;

      await push('modulate', [1, 1, 1, 0.5]);
      expect(childMaterial().opacity).toBeCloseTo(0.5, 5);

      await push('modulate', null);
      await push('self_modulate', [1, 1, 1, 0]);
      expect(childMaterial().opacity).toBeCloseTo(1, 5);
    });

    it('tints the own pixels with a pushed self_modulate', async () => {
      const r = await mount(makeNode());

      await push('self_modulate', [1, 1, 1, 0]);

      expect(materialOf(r).opacity).toBeCloseTo(0, 5);
    });
  });

  it('hands the body the linear own-pixel tint; children inherit modulate but not self_modulate', async () => {
    // Parent: modulate grey 0.5 (hierarchical), self_modulate black (own pixels only).
    const parent = makeNode({
      modulate: 'Color(0.5, 0.5, 0.5, 1)',
      self_modulate: 'Color(0, 0, 0, 1)',
    });
    const child = makeNode({});
    const body = ({ tint }: { tint: { color: THREE.Color; opacity: number } }) => (
      <mesh>
        <planeGeometry />
        <meshBasicMaterial color={tint.color} opacity={tint.opacity} transparent />
      </mesh>
    );
    const r = await ReactThreeTestRenderer.create(
      <CanvasItem2D node={parent} props={node2DProps(parent)} body={body}>
        <CanvasItem2D node={child} props={node2DProps(child)} body={body} />
      </CanvasItem2D>
    );
    const meshes = r.scene.findAllByType('Mesh');
    const parentColor = ((meshes[0]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial).color;
    const childColor = ((meshes[1]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial).color;
    expect(parentColor.r).toBeCloseTo(0, 5); // own pixels: modulate × self_modulate(0)
    expect(childColor.r).toBeCloseTo(srgbToLinear(0.5), 4); // inherits modulate, not self_modulate
  });

  describe('lighting', () => {
    function spiedLighting() {
      const registerItem = vi.fn((_placement: ItemPlacement, _read: LitItemRead) => () => {});
      const value: CanvasLighting2D = { ...INERT_CANVAS_LIGHTING, registerItem };
      return { value, registerItem };
    }

    it('declares its own pixels as a lit item', async () => {
      const { value, registerItem } = spiedLighting();
      const node = makeNode({ z_index: '3' });
      await ReactThreeTestRenderer.create(
        <CanvasLighting2DContext.Provider value={value}>
          <CanvasItem2D node={node} props={node2DProps(node)} body={() => <mesh />} />
        </CanvasLighting2DContext.Provider>
      );
      expect(registerItem).toHaveBeenCalledWith(expect.objectContaining({ z: 3 }), 'plain');
    });

    it('declares no lit item with no pixels of its own', async () => {
      const { value, registerItem } = spiedLighting();
      const node = makeNode();
      await ReactThreeTestRenderer.create(
        <CanvasLighting2DContext.Provider value={value}>
          <CanvasItem2D node={node} props={node2DProps(node)} ownItems={() => <mesh />} />
        </CanvasLighting2DContext.Provider>
      );
      expect(registerItem).not.toHaveBeenCalled();
    });

    it('hands ownItems its CanvasItem state: the own-pixel tint, the material and its z_final', async () => {
      const node = makeNode({ z_index: '2', self_modulate: 'Color(1, 0, 0, 1)' });
      const ownItems = vi.fn((_state: CanvasItemState) => null);
      await ReactThreeTestRenderer.create(
        <CanvasItem2D node={node} props={node2DProps(node)} ownItems={ownItems} />
      );
      const [{ tint, material, zFinal }] = ownItems.mock.calls[0]!;
      expect(tint.own).toMatchObject({ r: 1, g: 0, b: 0 });
      expect(material).toBeNull();
      expect(zFinal).toBe(2);
    });
  });

  it('gates the own pixels by every layer and restores them on a viewport edit', async () => {
    const parent = makeNode({ visibility_layer: '2' });
    const child = makeNode({ visibility_layer: '4' });
    const pixels = { current: null as THREE.Group | null };
    const scene = (mask: number) => (
      <CanvasCullMaskProvider value={mask}>
        <CanvasItem2D node={parent} props={node2DProps(parent)}>
          <CanvasItem2D node={child} props={node2DProps(child)} pixelsRef={pixels} body={() => null} />
        </CanvasItem2D>
      </CanvasCullMaskProvider>
    );
    const renderer = await ReactThreeTestRenderer.create(scene(6));
    expect(pixels.current).not.toBeNull();
    await renderer.update(scene(4));
    expect(pixels.current).toBeNull();
    await renderer.update(scene(2));
    expect(pixels.current).toBeNull();
    await renderer.update(scene(6));
    expect(pixels.current).not.toBeNull();
    await renderer.unmount();
  });

  describe('a modulate alpha under 0.007', () => {
    const culled = () => makeNode({ modulate: 'Color(1, 1, 1, 0.006)' });
    const body = () => (
      <mesh name="body">
        <planeGeometry />
      </mesh>
    );
    const meshNames = (r: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>) =>
      r.scene.findAllByType('Mesh').map((m) => (m.instance as THREE.Mesh).name);

    it('draws no own pixels and builds no own items', async () => {
      const node = culled();
      const ownItems = vi.fn((_state: CanvasItemState) => null);
      const r = await ReactThreeTestRenderer.create(
        <CanvasItem2D node={node} props={node2DProps(node)} body={body} ownItems={ownItems} />
      );
      expect(meshNames(r)).toEqual([]);
      expect(ownItems).not.toHaveBeenCalled();
    });

    it('still draws its light, which is no item of the cull walk', async () => {
      const node = culled();
      const light = (
        <mesh name="light">
          <planeGeometry />
        </mesh>
      );
      const r = await ReactThreeTestRenderer.create(
        <CanvasItem2D node={node} props={node2DProps(node)} body={body} light={light} />
      );
      expect(meshNames(r)).toEqual(['light']);
    });
  });
});
