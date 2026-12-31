import { describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import { renderHook } from '@testing-library/react';
import { createPortal } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import {
  ParentTypeProvider,
  useOwnParentType,
  VisibleOverlay,
  WorldRoot,
  WorldRootProvider,
} from './parentSpaceScope';
import { visibleInTree } from './visibleInTree';

describe('useOwnParentType', () => {
  const inNodes = (...types: string[]) =>
    function Nodes({ children }: { children: ReactNode }) {
      return types.reduceRight<ReactNode>(
        (inner, type) => <ParentTypeProvider value={type}>{inner}</ParentTypeProvider>,
        children
      );
    };

  it('gives the component of a node the type of its parent', () => {
    const { result } = renderHook(() => useOwnParentType(), {
      wrapper: inNodes('Area3D', 'CollisionShape3D'),
    });
    expect(result.current).toBe('Area3D');
  });

  it('gives null to the root of a scene', () => {
    expect(renderHook(() => useOwnParentType(), { wrapper: inNodes('Area3D') }).result.current).toBeNull();
  });

  it('gives null outside a dispatcher', () => {
    expect(renderHook(() => useOwnParentType()).result.current).toBeNull();
  });
});

describe('<VisibleOverlay>', () => {
  /** The mesh of the overlay in `tree`, read from three: the test renderer hides what `attach` moves. */
  async function meshIn(tree: ReactNode) {
    const { scene } = await ReactThreeTestRenderer.create(tree);
    scene.instance.updateMatrixWorld();
    return scene.instance.getObjectByName('overlaid')!;
  }
  const worldX = (object: THREE.Object3D) => object.matrixWorld.elements[12];

  it('stands in the space of its node and shows below a hidden one', async () => {
    const mesh = await meshIn(
      <WorldRoot>
        <group position-x={3} visible={false}>
          <VisibleOverlay>
            <mesh name="overlaid" position-x={1} />
          </VisibleOverlay>
        </group>
      </WorldRoot>
    );
    expect([worldX(mesh), visibleInTree(mesh)]).toEqual([4, true]);
  });

  it('stays in the scene of a viewport that draws in a pass of its own', async () => {
    const passScene = new THREE.Scene();
    await ReactThreeTestRenderer.create(
      <WorldRoot>
        {createPortal(
          <WorldRootProvider value={passScene}>
            <VisibleOverlay>
              <mesh name="overlaid" />
            </VisibleOverlay>
          </WorldRootProvider>,
          passScene
        )}
      </WorldRoot>
    );
    expect(passScene.getObjectByName('overlaid')).toBeDefined();
  });

  it('draws in place where there is no world root', async () => {
    const mesh = await meshIn(
      <group name="node" position-x={3}>
        <VisibleOverlay>
          <mesh name="overlaid" />
        </VisibleOverlay>
      </group>
    );
    expect([worldX(mesh), mesh.parent!.name]).toEqual([3, 'node']);
  });

  it('leaves the world root when its node goes', async () => {
    const treeWith = (node: ReactNode) => <WorldRoot>{node}</WorldRoot>;
    const renderer = await ReactThreeTestRenderer.create(
      treeWith(
        <VisibleOverlay>
          <mesh name="overlaid" />
        </VisibleOverlay>
      )
    );
    const overlay = renderer.scene.instance.getObjectByName('overlaid')!.parent!;
    expect(overlay.parent).not.toBeNull();
    await renderer.update(treeWith(null));
    expect(overlay.parent).toBeNull();
  });
});
