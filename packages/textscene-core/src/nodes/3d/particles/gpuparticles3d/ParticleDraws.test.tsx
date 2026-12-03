/**
 * What the draw of a GPUParticles3D hands three: each draw pass an instanced draw over the settled
 * particles, posed as the copy stage orders and aligns them, and a trail's sections.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree } from '@react-three/fiber';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import type { TscnInternalResource } from '../../../../parser/types';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { withGeometryInstance } from '../../../../r3f/visibilityRange/geometryInstance';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { inactiveParticle } from '../../../shared/gpuparticles/particle';
import { poseOfElements } from '../../../shared/gpuparticles/pose';
import { emitterNode, ROW_OF_FOUR } from './gpuparticles3d.testkit';
import { ParticleDraws } from './ParticleDraws';
import type { GPUParticles3DProperties } from './types';
import { useParticleTrailPoses } from './useTrailBindPoses';

const BOX: TscnInternalResource = { id: 'Box', type: 'BoxMesh', data: { size: 'Vector3(0.2, 0.2, 0.2)' } };
const SPHERE: TscnInternalResource = { id: 'Sphere', type: 'SphereMesh', data: {} };
const OVERLAY: TscnInternalResource = { id: 'Overlay', type: 'StandardMaterial3D', data: {} };
const SECTIONS = 3;
const TRAIL_MATERIAL: TscnInternalResource = {
  id: 'Trailed',
  type: 'StandardMaterial3D',
  data: { use_particle_trails: 'true' },
};
const PLAIN_MATERIAL: TscnInternalResource = { id: 'Plain', type: 'StandardMaterial3D', data: {} };
const SKIN: TscnInternalResource = {
  id: 'Skin',
  type: 'Skin',
  data: {
    bind_count: '2',
    'bind/0/pose': 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)',
    'bind/1/pose': 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0)',
  },
};

const ribbon = (material: TscnInternalResource): TscnInternalResource => ({
  id: 'Ribbon',
  type: 'RibbonTrailMesh',
  data: { sections: String(SECTIONS), material: `SubResource("${material.id}")` },
});

/** Particle `index` of `count`, half a unit along +x past the one after it. */
const flying = (index: number, count: number) => ({
  ...inactiveParticle(),
  active: true,
  origin: [0.5 * (count - 1 - index) + 0.1, 0, 0] as [number, number, number],
});

/** `count` live particles, each with a row for each of `sections`. */
function settledRow(count: number, sections: number) {
  const elements = Array.from({ length: count * sections }, (_, row) =>
    flying(Math.trunc(row / sections), count)
  );
  const layout = sections > 1 ? { sections, depth: sections, frameDelta: 1 / 30 } : null;
  return poseOfElements(elements, { phase: 0, simulationTransform: identityTransform3D(), layout });
}

/** The draw the emitter makes over `count` settled particles, with the trail its properties ask for. */
function Draws({ properties, count }: { properties: GPUParticles3DProperties; count: number }) {
  const bindPoses = useParticleTrailPoses(properties);
  return (
    <ParticleDraws
      properties={properties}
      settled={settledRow(count, bindPoses?.length ?? 1)}
      emissionTransform={identityTransform3D()}
      bindPoses={bindPoses}
    />
  );
}

/** The draw as the registry mounts it, inside the node's GeometryInstance3D scope. */
const scopedDraws = (count: number) =>
  withGeometryInstance(({ node }: NodeComponentProps) => (
    <Draws properties={node.properties as GPUParticles3DProperties} count={count} />
  ));

function draws(properties: Record<string, string>, resources: TscnInternalResource[], count = 4) {
  const ScopedDraws = scopedDraws(count);
  return (
    <ResourceLoaderProvider loader={createFakeResourceLoader().loader}>
      <SceneResourcesProvider internalResources={resources} externalResources={[]}>
        <ScopedDraws node={emitterNode({ ...ROW_OF_FOUR, ...properties })} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

const PLAIN_RESOURCES = [BOX, SPHERE, OVERLAY];

const meshesOf = async (element: React.JSX.Element) =>
  (await ReactThreeTestRenderer.create(element)).scene
    .findAll((node) => node.type === 'Mesh')
    .map((node) => node.instance as THREE.Mesh);

const instancedOf = async (properties: Record<string, string> = {}) =>
  (await meshesOf(draws(properties, PLAIN_RESOURCES))) as THREE.InstancedMesh[];

function instance(mesh: THREE.InstancedMesh, index: number): THREE.Matrix4 {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(index, matrix);
  return matrix;
}

const xOf = (mesh: THREE.InstancedMesh, index: number) =>
  new THREE.Vector3().setFromMatrixPosition(instance(mesh, index)).x;

describe('<ParticleDraws>', () => {
  it('draws one instance of the mesh for each live particle', async () => {
    const [drawn] = await instancedOf();
    expect(drawn!.count).toBe(4);
  });

  it("places each instance at its particle's origin", async () => {
    const [drawn] = await instancedOf();
    expect([0, 1, 2, 3].map((i) => xOf(drawn!, i))).toEqual([1.6, 1.1, 0.6, 0.1].map(Math.fround));
  });

  it('draws every pass up to draw_passes, each with its own mesh', async () => {
    const meshes = await instancedOf({ draw_passes: '2', draw_pass_2: 'SubResource("Sphere")' });
    expect(meshes.map((mesh) => mesh.count)).toEqual([4, 4]);
    expect(meshes[0]!.geometry).not.toBe(meshes[1]!.geometry);
  });

  it('draws no pass that has no mesh (edge case)', async () => {
    expect(await instancedOf({ draw_passes: '2' })).toHaveLength(1);
  });

  it('draws the overlay over every pass', async () => {
    expect(await instancedOf({ material_overlay: 'SubResource("Overlay")' })).toHaveLength(2);
  });

  it('draws nothing for no live particle', async () => {
    expect(await meshesOf(draws({}, PLAIN_RESOURCES, 0))).toHaveLength(0);
  });
});

/** Hands the test the camera the renderer draws through. */
function CameraProbe({ onCamera }: { onCamera: (camera: THREE.Camera) => void }) {
  onCamera(useThree((state) => state.camera));
  return null;
}

describe('<ParticleDraws> under a turning camera', () => {
  /** Draws `properties` through a camera that looks down -Z, and a way to turn it a quarter about Y. */
  async function underCamera(properties: Record<string, string>) {
    let camera!: THREE.Camera;
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <CameraProbe onCamera={(found) => (camera = found)} />
        {draws(properties, PLAIN_RESOURCES)}
      </>
    );
    await renderer.advanceFrames(1, 0.016);
    return {
      /** Looked up again each time: a new draw may replace the mesh. */
      mesh: () => renderer.scene.findAll((node) => node.type === 'Mesh')[0]!.instance as THREE.InstancedMesh,
      async turnQuarter() {
        camera.rotation.y = Math.PI / 2;
        camera.updateMatrixWorld(true);
        // The frame reads the camera, and the settle of its state draws the instances in a later act.
        await renderer.advanceFrames(1, 0.016);
        await ReactThreeTestRenderer.act(async () => undefined);
      },
    };
  }

  it('sorts the instances along the camera again when it turns, for VIEW_DEPTH', async () => {
    const { mesh, turnQuarter } = await underCamera({ draw_order: '3' });
    // Square on, every depth ties and the index order keeps the oldest particle, the farthest along +x, first.
    expect(xOf(mesh(), 0)).toBeGreaterThan(xOf(mesh(), 3));
    await turnQuarter();
    expect(xOf(mesh(), 0)).toBeLessThan(xOf(mesh(), 3));
  });

  it('keeps the index order when the camera turns, for INDEX', async () => {
    const { mesh, turnQuarter } = await underCamera({});
    await turnQuarter();
    expect(xOf(mesh(), 0)).toBeGreaterThan(xOf(mesh(), 3));
  });

  it('turns the instances to the camera again when it turns, for Z_BILLBOARD', async () => {
    const { mesh, turnQuarter } = await underCamera({ transform_align: '1' });
    expect(new THREE.Vector3().setFromMatrixColumn(instance(mesh(), 0), 0).x).toBeCloseTo(1, 4);
    await turnQuarter();
    expect(new THREE.Vector3().setFromMatrixColumn(instance(mesh(), 0), 0).z).toBeCloseTo(-1, 4);
  });
});

describe('<ParticleDraws> of a trail', () => {
  const trailed = (material: TscnInternalResource, properties: Record<string, string> = {}, count = 4) =>
    meshesOf(
      draws(
        { draw_pass_1: 'SubResource("Ribbon")', trail_enabled: 'true', ...properties },
        [BOX, ribbon(material), TRAIL_MATERIAL, PLAIN_MATERIAL, SKIN],
        count
      )
    );

  it('draws one skinned geometry for a material with use_particle_trails', async () => {
    const meshes = await trailed(TRAIL_MATERIAL);
    expect(meshes).toHaveLength(1);
    expect(meshes[0]).not.toBeInstanceOf(THREE.InstancedMesh);
    expect(meshes[0]!.geometry.getAttribute('skinIndex')).toBeUndefined();
  });

  it('keeps the vertices of every particle in the geometry', async () => {
    const [skinned] = await trailed(TRAIL_MATERIAL);
    const [single] = await trailed(TRAIL_MATERIAL, {}, 1);
    expect(skinned!.geometry.getAttribute('position').count).toBe(
      4 * single!.geometry.getAttribute('position').count
    );
  });

  it('draws the whole mesh at every section of a material without the flag', async () => {
    const [instanced] = await trailed(PLAIN_MATERIAL);
    expect((instanced as THREE.InstancedMesh).count).toBe(4 * (SECTIONS + 1));
  });

  it('draws the plain instances while trail_enabled is off (edge case)', async () => {
    const [instanced] = await trailed(TRAIL_MATERIAL, { trail_enabled: 'false' });
    expect((instanced as THREE.InstancedMesh).count).toBe(4);
  });

  it('takes the sections from draw_skin before the poses of the mesh', async () => {
    const [instanced] = await trailed(PLAIN_MATERIAL, { draw_skin: 'SubResource("Skin")' });
    expect((instanced as THREE.InstancedMesh).count).toBe(4 * 2);
  });

  it('draws plain instances for a draw_skin of one bind, which makes no trail (edge case)', async () => {
    const lone = { ...SKIN, data: { bind_count: '1' } };
    const meshes = await meshesOf(
      draws(
        { draw_pass_1: 'SubResource("Ribbon")', trail_enabled: 'true', draw_skin: 'SubResource("Skin")' },
        [BOX, ribbon(PLAIN_MATERIAL), PLAIN_MATERIAL, lone]
      )
    );
    expect((meshes[0] as THREE.InstancedMesh).count).toBe(4);
  });
});
