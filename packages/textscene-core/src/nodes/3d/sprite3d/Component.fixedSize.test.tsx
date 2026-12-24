import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { parseSprite3D } from './parser';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { TscnNode } from '../../../parser/types';
import './index.r3f';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';

const Sprite3D = registeredComponent('Sprite3D');

const heading = { type: 'node', attributes: { name: 'Sprite', type: 'Sprite3D' } };
const EXTERNALS = [{ id: '1_tex', path: 'res://sprite.png', type: 'Texture2D' }] as const;

function node(raw: Record<string, string> = {}): TscnNode {
  return {
    rawProperties: {},
    name: 'Sprite',
    type: 'Sprite3D',
    children: [],
    properties: parseSprite3D(heading, { texture: 'ExtResource("1_tex")', ...raw }),
  };
}

/** A camera 5 units back down -Z, so a node at world z=0 sits 5 units in front of it. */
function perspective(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(70, 1.6, 0.1, 1000);
  camera.position.set(0, 0, 5);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  // Without `manual`, R3F rewrites the projection from the canvas size.
  Object.assign(camera, { manual: true });
  return camera;
}

/** `top - bottom = 4`, so `PROJECTION_MATRIX[1][1] = 0.5`. */
function orthographic(): THREE.OrthographicCamera {
  const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 1000);
  camera.position.set(0, 0, 5);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  // Without `manual`, R3F rewrites the projection from the canvas size.
  Object.assign(camera, { manual: true });
  return camera;
}

async function spriteAfterFrame(
  raw: Record<string, string>,
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera
) {
  const fake = createFakeResourceLoader();
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={[]} externalResources={[...EXTERNALS]}>
        <Sprite3D node={node(raw)} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>,
    { camera }
  );
  await renderer.advanceFrames(2, 16);
  const object = renderer.scene.children[0]!.instance as THREE.Object3D;
  await renderer.unmount();
  return object;
}

const AT_ORIGIN = 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)';
const TWO_TOWARDS_CAMERA = 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 2)';

describe('<Sprite3D> fixed_size while a texture loads', () => {
  it('leaves the authored scale alone when fixed_size is false (the default)', async () => {
    const object = await spriteAfterFrame({ transform: AT_ORIGIN }, perspective());
    expect(object.scale.x).toBeCloseTo(1, 6);
  });

  it('leaves the scale by depth to the shader under a perspective camera', async () => {
    const far = await spriteAfterFrame({ fixed_size: 'true', transform: AT_ORIGIN }, perspective());
    expect(far.scale.toArray()).toEqual([1, 1, 1]);

    const near = await spriteAfterFrame({ fixed_size: 'true', transform: TWO_TOWARDS_CAMERA }, perspective());
    expect(near.scale.toArray()).toEqual([1, 1, 1]);
  });

  it('keeps the node independent of orthographic viewport height', async () => {
    const atOrigin = await spriteAfterFrame({ fixed_size: 'true', transform: AT_ORIGIN }, orthographic());
    expect(atOrigin.scale.toArray()).toEqual([1, 1, 1]);

    const nearer = await spriteAfterFrame(
      { fixed_size: 'true', transform: TWO_TOWARDS_CAMERA },
      orthographic()
    );
    expect(nearer.scale.toArray()).toEqual([1, 1, 1]);
  });

  it('preserves a non-unit scale across frames', async () => {
    const fake = createFakeResourceLoader();
    const renderer = await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider internalResources={[]} externalResources={[...EXTERNALS]}>
          <Sprite3D
            node={node({
              fixed_size: 'true',
              transform: 'Transform3D(0.5, 0, 0, 0, 0.5, 0, 0, 0, 0.5, 0, 0, 0)',
            })}
          />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>,
      { camera: perspective() }
    );
    await renderer.advanceFrames(2, 16);
    const object = renderer.scene.children[0]!.instance as THREE.Object3D;
    expect(object.scale.toArray()).toEqual([0.5, 0.5, 0.5]);
    await renderer.advanceFrames(8, 16);
    expect(object.scale.toArray()).toEqual([0.5, 0.5, 0.5]);
    await renderer.unmount();
  });
});
