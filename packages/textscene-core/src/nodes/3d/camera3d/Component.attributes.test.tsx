/** A Camera3D publishes the CameraAttributes it holds to its world, which renders through one camera. */

import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type * as THREE from 'three';
import { TscnParser } from '../../../parser/TscnParser';
import { mergeInstanceRoot } from '../../../resources/mergeInstanceRoot';
import { instanceAs } from '../testing/reactThreeTestInstance';
import { Camera3DInWorld } from './Camera3DInWorld.testkit';
import './index';
import '../../base/node3d/index';
import { Camera3D } from './Component';
import { ViewportWorld } from '../../../r3f/testing/ViewportWorld';
import { CurrentCameras, type CurrentCameraPaths } from '../../../r3f/testing/CurrentCameras';
import { useExposureFactor } from '../../../r3f/environment/worldExposure';
import { ViewportActionsProvider } from '../../../r3f/contexts/ViewportActionsContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import { makeNode } from '../../../parser/testing/parserKit';
import { subResource } from '../../../testing/subResource';

function cameraNode(name: string, attributes?: string): TscnNode {
  return makeNode(name, 'Camera3D', {
    rawProperties: {
      ...(attributes ? { attributes } : {}),
    },
  });
}

function ExposureReader() {
  return <group name="Reader" userData={{ factor: useExposureFactor() }} />;
}

const RESOURCES: TscnInternalResource[] = [
  subResource('CameraAttributesPractical', 'Cam', { exposure_multiplier: '3' }),
  subResource('CameraAttributesPhysical', 'Other', { exposure_multiplier: '6' }),
];

async function exposureOf(
  world: 'root' | 'subViewport',
  viewed: string | null,
  nodes: TscnNode[],
  current: CurrentCameraPaths = new Map()
) {
  const renderer = await ReactThreeTestRenderer.create(
    <SceneResourcesProvider internalResources={RESOURCES}>
      <ViewportActionsProvider initialPreviewedCameraPath={viewed}>
        <CurrentCameras cameras3D={current}>
          <ViewportWorld world={world}>
            {nodes.map((node) => (
              <Camera3D key={node.name} node={node} />
            ))}
            <ExposureReader />
          </ViewportWorld>
        </CurrentCameras>
      </ViewportActionsProvider>
    </SceneResourcesProvider>
  );
  return renderer.scene.find((object) => object.props.name === 'Reader').props.userData.factor;
}

describe('Camera3D attributes', () => {
  it('scales the frame while the viewer looks through the camera', async () => {
    expect(await exposureOf('root', 'Main', [cameraNode('Main', 'SubResource("Cam")')])).toBe(3);
  });

  it('leaves the frame alone with no camera preview', async () => {
    expect(await exposureOf('root', null, [cameraNode('Main', 'SubResource("Cam")')])).toBe(1);
  });

  it('reads a CameraAttributesPhysical as it reads a Practical', async () => {
    expect(await exposureOf('root', 'Main', [cameraNode('Main', 'SubResource("Other")')])).toBe(6);
  });

  it('scales a sub-viewport by its current camera', async () => {
    const nodes = [cameraNode('A', 'SubResource("Cam")'), cameraNode('B', 'SubResource("Other")')];
    expect(await exposureOf('subViewport', null, nodes, new Map([[null, 'B']]))).toBe(6);
  });

  it('leaves the frame alone for a camera with no attributes', async () => {
    expect(await exposureOf('root', 'Main', [cameraNode('Main')])).toBe(1);
  });
});

it.each([
  'ExtResource("Lens")',
  'Resource("res://lens.tres")',
  'Resource("lens.tres")',
  'Resource("./lens.tres")',
  'Resource("res://sub/../lens.tres")',
])('refits a pending %s lens when it arrives and when the scene replaces it', async (reference) => {
  const fake = createFakeResourceLoader();
  const path = 'res://lens.tres';
  const external = [{ id: 'Lens', path, type: 'CameraAttributesPhysical' }];
  const mount = (attributes: string) => (
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={RESOURCES} externalResources={external}>
        <ViewportWorld world="root">
          <Camera3D node={cameraNode('Main', attributes)} />
        </ViewportWorld>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(mount(reference));
  const camera = renderer.scene.findByType('PerspectiveCamera').instance;
  expect(camera).toMatchObject({ fov: 75, near: 0.05 });
  await ReactThreeTestRenderer.act(async () => {
    fake.resources._resolve(path, {
      resourceType: 'CameraAttributesPhysical',
      properties: { frustum_focal_length: '12', frustum_near: '3' },
      extResources: [],
      subResources: [],
    });
  });
  expect(camera).toMatchObject({ fov: 90, near: 3 });
  for (const ref of ['SubResource("Cam")', 'SubResource("Missing")']) {
    await renderer.update(mount(ref));
    expect(camera).toMatchObject({ fov: 75, near: 0.05 });
  }
});

it.each([
  ['Camera3D', 'attributes = SubResource("Other")\nfov = 180', 37.849],
  ['Camera3D', 'attributes = SubResource("Other")\nfov = 61\nfov = 0', 61],
  ['Camera3D', 'fov = 42\nfov = 180\nattributes = SubResource("Cam")', 42],
  ['Camera3D', 'fov = 60\nattributes = SubResource("Other")\nfov = 75', 75],
  ['XRCamera3D', 'attributes = SubResource("Other")\nfov = 61\nattributes = SubResource("Other")', 37.849],
  ['Camera3D', 'attributes = SubResource("Other")\nattributes = SubResource("Cam")', 37.849],
  ['Camera3D', 'fov = 60\nfov = null', 60],
  ['Camera3D', 'fov = 60\nattributes = SubResource("Other")\nfov = null', 37.849],
  ['Camera3D', 'fov = 60\nfov = "61suffix"', 61],
  ['Camera3D', 'fov = 60\nattributes = SubResource("Other")\nfov = "61suffix"', 61],
  ['Camera3D', 'fov = 60\nfov = "\\r61"', 60],
  ['Camera3D', 'attributes = SubResource("Other")\nfov = "\u00a061"', 37.849],
  ['Camera3D', 'attributes = SubResource("Other")\nfov = "\ufeff61"', 61],
  ['Camera3D', 'attributes = SubResource("Other")\nfov = " \\t\\n61tail"', 61],
  ['Camera3D', 'attributes = SubResource("Other")\nfov = "0000000000000000061tail"', 60],
  ['Camera3D', 'fov = 60\nfov = nan', 75],
  ['Camera3D', 'fov = 60\nattributes = SubResource("Other")\nfov = nan', 75],
])('replays the %s lens setters in %s', async (type, writes, expected) => {
  const scene = new TscnParser().parse(`[gd_scene format=3]\n[node name="Camera" type="${type}"]\n${writes}`);
  const renderer = await ReactThreeTestRenderer.create(
    <SceneResourcesProvider internalResources={RESOURCES}>
      <Camera3DInWorld node={scene.nodes[0]!} />
    </SceneResourcesProvider>
  );
  const camera = instanceAs<THREE.PerspectiveCamera>(renderer.scene.findByType('PerspectiveCamera'));
  expect(camera.fov).toBeCloseTo(expected, 2);
  expect(camera.projectionMatrix.elements.every(Number.isFinite)).toBe(true);
  await renderer.unmount();
});

it('keeps the physical planes across an inherited Practical with the same id and a null override', async () => {
  const parser = new TscnParser();
  const base = parser.parse(`[gd_scene format=3]
[sub_resource type="CameraAttributesPhysical" id="Lens"]
frustum_focal_length = 50
frustum_near = 4
frustum_far = 43
[node name="Camera" type="Camera3D"]
attributes = SubResource("Lens")
fov = 61`);
  const practical = parser.parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="res://base.tscn" id="Base"]
[sub_resource type="CameraAttributesPractical" id="Lens"]
exposure_multiplier = 2
[node name="Camera" instance=ExtResource("Base")]
attributes = SubResource("Lens")
far = 33`);
  const clear = parser.parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="res://practical.tscn" id="Base"]
[node name="Camera" instance=ExtResource("Base")]
attributes = null`);
  const inherited = mergeInstanceRoot(practical.nodes[0]!, base, { outer: practical, content: base })!;
  const cleared = mergeInstanceRoot(
    clear.nodes[0]!,
    { nodes: [inherited] },
    { outer: clear, content: inherited.scope! }
  )!;
  for (const node of [inherited, cleared]) {
    const renderer = await ReactThreeTestRenderer.create(
      <SceneResourcesProvider {...node.scope!}>
        <Camera3DInWorld node={node} />
      </SceneResourcesProvider>
    );
    expect(renderer.scene.findByType('PerspectiveCamera').instance).toMatchObject({
      fov: 61,
      near: 4,
      far: 33,
    });
  }
});

it('keeps the current exposure and physical lens independent while two external resources load', async () => {
  const fake = createFakeResourceLoader();
  const first = 'res://first.tres';
  const second = 'res://second.tres';
  const externals = [first, second].map((path, i) => ({ id: String(i), path, type: 'CameraAttributes' }));
  const scene = new TscnParser().parse(`[gd_scene format=3]
[node name="Main" type="Camera3D"]
attributes = ExtResource("0")
near = 2
attributes = ExtResource("1")`);
  const node = scene.nodes[0]!;
  const mount = (camera: TscnNode) => (
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={[]} externalResources={externals}>
        <ViewportActionsProvider initialPreviewedCameraPath="Main">
          <ViewportWorld world="root">
            <Camera3D node={camera} />
            <ExposureReader />
          </ViewportWorld>
        </ViewportActionsProvider>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(mount(node));
  const camera = instanceAs<THREE.PerspectiveCamera>(renderer.scene.findByType('PerspectiveCamera'));
  const factor = () => renderer.scene.find((object) => object.props.name === 'Reader').props.userData.factor;
  const load = (path: string, type: string, properties: Record<string, string>) =>
    ReactThreeTestRenderer.act(async () => {
      fake.resources._resolve(path, { resourceType: type, properties, extResources: [], subResources: [] });
    });
  expect(camera).toMatchObject({ fov: 75, near: 2 });
  await load(second, 'CameraAttributesPractical', { exposure_multiplier: '3' });
  expect(factor()).toBe(3);
  await load(first, 'CameraAttributesPhysical', { frustum_focal_length: '12', frustum_near: '4' });
  expect(factor()).toBe(3);
  expect(camera).toMatchObject({ fov: 90, near: 2 });
});

it('keeps the projection when only the camera current flag changes', async () => {
  const node = cameraNode('Main', 'SubResource("Other")');
  const mount = (camera: TscnNode) => (
    <SceneResourcesProvider internalResources={RESOURCES}>
      <Camera3DInWorld node={camera} />
    </SceneResourcesProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(mount(node));
  const camera = instanceAs<THREE.PerspectiveCamera>(renderer.scene.findByType('PerspectiveCamera'));
  const fit = vi.spyOn(camera, 'updateProjectionMatrix');
  await renderer.update(mount({ ...node, properties: { ...node.properties, current: true } }));
  expect(fit).not.toHaveBeenCalled();
});
