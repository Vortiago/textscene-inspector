/**
 * Strict-verification harness for Camera3D's projection-related properties.
 */

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { Camera3DInWorld } from './Camera3DInWorld.testkit';
import { makeCameraNode } from './cameraNode.testkit';

import './index';
import { makeNode } from '../../../parser/testing/parserKit';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { subResource } from '../../../testing/subResource';
import { instanceAs } from '../testing/reactThreeTestInstance';
import { Camera3DProjectionType, Camera3DKeepAspect } from '../../../godot/scene/camera3d';

describe('Camera3D projection (assertions 60–66)', () => {
  it('#60 fov → PerspectiveCamera.fov', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Camera3DInWorld node={makeCameraNode({ fov: 60 })} />
    );
    const cam = renderer.scene.findByType('PerspectiveCamera');
    expect(instanceAs<THREE.PerspectiveCamera>(cam).fov).toBe(60);
  });

  it('#61 near → camera.near', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Camera3DInWorld node={makeCameraNode({ near: 0.1 })} />
    );
    const cam = renderer.scene.findByType('PerspectiveCamera');
    expect(instanceAs<THREE.PerspectiveCamera>(cam).near).toBe(0.1);
  });

  it('#62 far → camera.far', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Camera3DInWorld node={makeCameraNode({ near: 0.1, far: 500 })} />
    );
    const cam = renderer.scene.findByType('PerspectiveCamera');
    expect(instanceAs<THREE.PerspectiveCamera>(cam).far).toBe(500);
  });

  it('#63 projection=1 (ORTHOGRAPHIC) → OrthographicCamera used, not PerspectiveCamera', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Camera3DInWorld node={makeCameraNode({ projection: Camera3DProjectionType.ORTHOGONAL, size: 5 })} />
    );
    expect(renderer.scene.findAllByType('OrthographicCamera').length).toBeGreaterThan(0);
    expect(renderer.scene.findAllByType('PerspectiveCamera').length).toBe(0);
  });

  it('#64 projection=0 (PERSPECTIVE) → PerspectiveCamera used', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Camera3DInWorld node={makeCameraNode({ projection: Camera3DProjectionType.PERSPECTIVE })} />
    );
    expect(renderer.scene.findAllByType('PerspectiveCamera').length).toBeGreaterThan(0);
    expect(renderer.scene.findAllByType('OrthographicCamera').length).toBe(0);
  });

  it('#65 size (ortho) → OrthographicCamera frustum width matches', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Camera3DInWorld node={makeCameraNode({ projection: Camera3DProjectionType.ORTHOGONAL, size: 4 })} />
    );
    const cam = renderer.scene.findByType('OrthographicCamera');
    const o = instanceAs<THREE.OrthographicCamera>(cam);
    // Godot `size` is the full frustum height (diameter) → half-extent = size/2.
    expect(o.top).toBe(2);
    expect(o.bottom).toBe(-2);
    expect(o.right).toBeCloseTo(2 * (16 / 9), 5);
    expect(o.left).toBeCloseTo(-2 * (16 / 9), 5);
  });

  it('#66 keep_aspect KEEP_WIDTH vs KEEP_HEIGHT → aspect correction applied', async () => {
    // KEEP_WIDTH changes the framing relative to KEEP_HEIGHT: at the same size the two modes
    // render different left/right values.
    const widthRenderer = await ReactThreeTestRenderer.create(
      <Camera3DInWorld
        node={makeCameraNode({
          projection: Camera3DProjectionType.ORTHOGONAL,
          size: 4,
          keep_aspect: Camera3DKeepAspect.KEEP_WIDTH,
        })}
      />
    );
    const heightRenderer = await ReactThreeTestRenderer.create(
      <Camera3DInWorld
        node={makeCameraNode({
          projection: Camera3DProjectionType.ORTHOGONAL,
          size: 4,
          keep_aspect: Camera3DKeepAspect.KEEP_HEIGHT,
        })}
      />
    );
    const widthCam = instanceAs<THREE.OrthographicCamera>(
      widthRenderer.scene.findByType('OrthographicCamera')
    );
    const heightCam = instanceAs<THREE.OrthographicCamera>(
      heightRenderer.scene.findByType('OrthographicCamera')
    );
    // Different keep_aspect modes should produce different frustums at the
    // same `size`. If this fails, keep_aspect is being ignored.
    expect(widthCam.right === heightCam.right && widthCam.top === heightCam.top).toBe(false);
  });

  it('rebuilds the projection when `size` changes', async () => {
    const orthographic = (size: number) =>
      makeCameraNode({ projection: Camera3DProjectionType.ORTHOGONAL, size });
    const renderer = await ReactThreeTestRenderer.create(<Camera3DInWorld node={orthographic(8)} />);
    await renderer.update(<Camera3DInWorld node={orthographic(2)} />);
    const o = instanceAs<THREE.OrthographicCamera>(renderer.scene.findByType('OrthographicCamera'));
    expect(o.projectionMatrix.elements[5]).toBeCloseTo(2 / 2, 6);
  });

  it('tags the new camera with its node path when the projection changes (edge case)', async () => {
    const renderer = await ReactThreeTestRenderer.create(<Camera3DInWorld node={makeCameraNode()} />);
    await renderer.update(
      <Camera3DInWorld node={makeCameraNode({ projection: Camera3DProjectionType.ORTHOGONAL })} />
    );
    const o = instanceAs<THREE.OrthographicCamera>(renderer.scene.findByType('OrthographicCamera'));
    expect(o.userData.tscnPath).toBe('Cam');
  });

  it('builds the perspective projection matrix from `fov`', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Camera3DInWorld node={makeCameraNode({ fov: 90 })} />
    );
    const p = instanceAs<THREE.PerspectiveCamera>(renderer.scene.findByType('PerspectiveCamera'));
    // A perspective matrix scales y by 1 / tan(fovy / 2), and tan(45°) is 1.
    expect(p.projectionMatrix.elements[5]).toBeCloseTo(1, 6);
  });

  it('draws PROJECTION_FRUSTUM through `size` and `frustum_offset` at the near plane', async () => {
    const node = makeCameraNode({
      projection: Camera3DProjectionType.FRUSTUM,
      size: 2,
      near: 1,
      frustum_offset: { x: 0.5, y: 0.25 },
    });
    const renderer = await ReactThreeTestRenderer.create(<Camera3DInWorld node={node} />);
    const p = instanceAs<THREE.PerspectiveCamera>(renderer.scene.findByType('PerspectiveCamera'));
    // The near plane spans 2 × 16/9 by 2, shifted by the offset: (t + b) / (t - b) is 0.5 / 2.
    expect(p.projectionMatrix.elements[5]).toBeCloseTo(1, 6);
    expect(p.projectionMatrix.elements[9]).toBeCloseTo(0.25, 6);
  });
});

describe('the lens of CameraAttributesPhysical', () => {
  const attributes = 'SubResource("Lens")';
  const resources = [
    subResource('CameraAttributesPhysical', 'Lens', {
      frustum_focal_length: '50',
      frustum_near: '4',
      frustum_far: '12',
    }),
  ];
  async function render(rawProperties: Record<string, string>) {
    return ReactThreeTestRenderer.create(
      <SceneResourcesProvider internalResources={resources}>
        <Camera3DInWorld node={makeNode('Cam', 'Camera3D', { rawProperties })} />
      </SceneResourcesProvider>
    );
  }

  it('takes all three values from the attributes', async () => {
    const renderer = await render({ fov: '90', near: '1', far: '100', attributes });
    const camera = instanceAs<THREE.PerspectiveCamera>(renderer.scene.findByType('PerspectiveCamera'));
    expect(camera.fov).toBeCloseTo(26.991, 2);
    expect(camera).toMatchObject({ near: 4, far: 12 });
  });

  it('casts the lens writes after physical attributes as Godot FLOAT arguments', async () => {
    const renderer = await render({ attributes, fov: '6.1e-', near: '"12"', far: '"80tail"' });
    expect(renderer.scene.findByType('PerspectiveCamera').instance).toMatchObject({
      fov: 61,
      near: 12,
      far: 80,
    });
  });

  it('keeps the later fov and far while the attributes replace near', async () => {
    const renderer = await render({ near: '1', attributes, fov: '60', far: '99' });
    expect(renderer.scene.findByType('PerspectiveCamera').instance).toMatchObject({
      fov: 60,
      near: 4,
      far: 99,
    });
  });

  it('keeps the authored width at a wide viewport', async () => {
    const renderer = await render({ keep_aspect: '0', attributes });
    const camera = instanceAs<THREE.PerspectiveCamera>(renderer.scene.findByType('PerspectiveCamera'));
    expect(camera.projectionMatrix.elements[0]).toBeCloseTo(50 / 12, 5);
  });

  it('keeps the orthogonal size while the physical planes clip', async () => {
    const renderer = await render({ projection: '1', size: '6', attributes });
    expect(renderer.scene.findByType('OrthographicCamera').instance).toMatchObject({
      top: 3,
      bottom: -3,
      near: 4,
      far: 12,
    });
  });

  it('keeps a drawable frustum when the physical far precedes near', async () => {
    const renderer = await render({ projection: '2', attributes, far: '2' });
    expect(renderer.scene.findByType('PerspectiveCamera').instance).toMatchObject({ near: 4, far: 4.1 });
  });

  it('sizes and shifts the frustum at the physical near plane', async () => {
    const renderer = await render({
      projection: '2',
      size: '2',
      frustum_offset: 'Vector2(0.5, 0.25)',
      attributes,
    });
    const camera = instanceAs<THREE.PerspectiveCamera>(renderer.scene.findByType('PerspectiveCamera'));
    expect(camera).toMatchObject({ near: 4, far: 12 });
    expect(camera.projectionMatrix.elements[5]).toBeCloseTo(4, 5);
    expect(camera.projectionMatrix.elements[9]).toBeCloseTo(0.25, 5);
  });
});

describe('clipping ranges', () => {
  it.each([
    [-2, 8, -1],
    [0, 8, 1],
    [8, -2, -1],
    [-8, -2, -5],
  ])('fits the signed orthogonal planes %s..%s', async (near, far, depth) => {
    const renderer = await ReactThreeTestRenderer.create(
      <Camera3DInWorld node={makeCameraNode({ projection: Camera3DProjectionType.ORTHOGONAL, near, far })} />
    );
    const camera = instanceAs<THREE.OrthographicCamera>(renderer.scene.findByType('OrthographicCamera'));
    expect(camera).toMatchObject({ near, far });
    expect(Math.abs(new THREE.Vector3(0, 0, -depth).project(camera).z)).toBeLessThan(1);
  });

  it.each([
    [10, 8, 9, true],
    [10, 8, 10.05, false],
    [9.9, 9.94, 9.95, false],
    [9.9, 9.97, 9.95, true],
    [0.00025, 0.0009, 0.0007, true],
    [0.0008, 0.0009, 0.0007, false],
  ] as const)('clips depth %s..%s on a physical and ordinary camera', async (near, far, depth, visible) => {
    const resources = [
      subResource('CameraAttributesPhysical', 'Lens', {
        frustum_near: String(near),
        frustum_far: String(far),
      }),
    ];
    const cameras: Record<string, string>[] = [
      { attributes: 'SubResource("Lens")' },
      { near: String(near), far: String(far) },
    ];
    for (const rawProperties of cameras) {
      const renderer = await ReactThreeTestRenderer.create(
        <SceneResourcesProvider internalResources={resources}>
          <Camera3DInWorld node={makeNode('Cam', 'Camera3D', { rawProperties })} />
        </SceneResourcesProvider>
      );
      const camera = instanceAs<THREE.PerspectiveCamera>(renderer.scene.findByType('PerspectiveCamera'));
      const z = new THREE.Vector3(0, 0, -depth).project(camera).z;
      expect(camera).toMatchObject({ near, far });
      expect(z >= -1 && z <= 1).toBe(visible);
    }
  });
});
