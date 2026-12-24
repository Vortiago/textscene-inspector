import { beforeAll, describe, expect, it } from 'vitest';
import { useMemo } from 'react';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useThree } from '@react-three/fiber';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import type { TscnInternalResource } from '../../../../parser/types';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { withGeometryInstance } from '../../../../r3f/visibilityRange/geometryInstance';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { wallQuadSurfaces } from '../../../../resources/testing/arrayMeshSurfaces';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { godotSurfaceIndexOf } from '../../../../shaders/pipeline/drawPlace';
import type { GpuParticle } from '../../../shared/gpuparticles/particle';
import { instanceMatrices } from '../../../../r3f/meshes/sharedInstances';
import { poseOfElements } from '../../../shared/gpuparticles/pose';
import { emitterNode, ROW_OF_FOUR } from './gpuparticles3d.testkit';
import { ParticleDraws } from './ParticleDraws';
import type { GPUParticles3DProperties } from './types';
import { useParticleTrailPoses } from './useTrailBindPoses';
import { multiMeshRowsOf } from '../../../../r3f/materials/multiMeshRows';
import { PARTICLE_INSTANCE_FLOATS } from '../../../../godot/scene/cpuParticles.js';

const BOX: TscnInternalResource = { id: 'Box', type: 'BoxMesh', data: { size: 'Vector3(0.2, 0.2, 0.2)' } };
const SPHERE: TscnInternalResource = { id: 'Sphere', type: 'SphereMesh', data: {} };
const TWO_SURFACES: TscnInternalResource = {
  id: 'Two',
  type: 'ArrayMesh',
  data: { _surfaces: wallQuadSurfaces({}, {}) },
};
const OVERLAY: TscnInternalResource = { id: 'Overlay', type: 'StandardMaterial3D', data: {} };
const SECTIONS = 3;
const TRAIL_MATERIAL: TscnInternalResource = {
  id: 'Trailed',
  type: 'StandardMaterial3D',
  data: { use_particle_trails: 'true' },
};
const PLAIN_MATERIAL: TscnInternalResource = { id: 'Plain', type: 'StandardMaterial3D', data: {} };
const TRAIL_THEN_PLAIN: TscnInternalResource = {
  id: 'TrailThenPlain',
  type: 'StandardMaterial3D',
  data: { use_particle_trails: 'true', next_pass: 'SubResource("Plain")' },
};
const PLAIN_THEN_TRAIL: TscnInternalResource = {
  id: 'PlainThenTrail',
  type: 'StandardMaterial3D',
  data: { next_pass: 'SubResource("Trailed")' },
};
const TRAIL_SHADER: TscnInternalResource = {
  id: 'TrailCode',
  type: 'Shader',
  data: { code: JSON.stringify('shader_type spatial;\nrender_mode particle_trails;\n') },
};
const TRAIL_SHADER_MATERIAL: TscnInternalResource = {
  id: 'TrailedShader',
  type: 'ShaderMaterial',
  data: { shader: 'SubResource("TrailCode")' },
};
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
const flying = (index: number, count: number): GpuParticle => ({
  active: true,
  isTrailed: false,
  cycle: 0,
  columns: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  origin: [0.5 * (count - 1 - index) + 0.1, 0, 0],
  velocity: [0, 0, 0],
  color: [1, 1, 1, 1],
  custom: [0, 0, 0, 0],
});

/** `count` live particles, each with a row for each of `sections`. */
function settledRow(count: number, sections: number) {
  const elements = Array.from({ length: count * sections }, (_, row) =>
    flying(Math.trunc(row / sections), count)
  );
  const layout = sections > 1 ? { sections, depth: sections, frameDelta: 1 / 30 } : null;
  return poseOfElements(elements, { phase: 0, layout, frameRemainder: 0 }, null);
}

/** The draw the emitter makes over `count` settled particles, with the trail its properties ask for. */
function Draws({ properties, count }: { properties: GPUParticles3DProperties; count: number }) {
  const bindPoses = useParticleTrailPoses(properties);
  const sections = bindPoses?.length ?? 1;
  const live = useMemo(() => ({ pose: settledRow(count, sections), version: 0 }), [count, sections]);
  return (
    <ParticleDraws
      draw={{ current: null }}
      properties={properties}
      live={live}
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

/** The meshes once each surface's translator has loaded and compiled its material. */
async function compiledMeshesOf(element: React.JSX.Element) {
  const renderer = await ReactThreeTestRenderer.create(element);
  await ReactThreeTestRenderer.act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  return renderer.scene.findAll((node) => node.type === 'Mesh').map((node) => node.instance as THREE.Mesh);
}

const instancedOf = async (properties: Record<string, string> = {}) =>
  meshesOf(draws(properties, PLAIN_RESOURCES));

const instanceCountOf = (mesh: THREE.Mesh) => (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount;

function instance(mesh: THREE.Mesh, index: number): THREE.Matrix4 {
  return new THREE.Matrix4().fromArray(instanceMatrices(mesh.geometry).array, index * 16);
}

const xOf = (mesh: THREE.Mesh, index: number) =>
  new THREE.Vector3().setFromMatrixPosition(instance(mesh, index)).x;

describe('<ParticleDraws>', () => {
  it('draws one instance of the mesh for each live particle', async () => {
    const [drawn] = await instancedOf();
    expect(instanceCountOf(drawn!)).toBe(4);
  });

  it("places each instance at its particle's origin", async () => {
    const [drawn] = await instancedOf();
    expect([0, 1, 2, 3].map((i) => xOf(drawn!, i))).toEqual([1.6, 1.1, 0.6, 0.1].map(Math.fround));
  });

  it('draws every pass up to draw_passes, each with its own mesh', async () => {
    const meshes = await instancedOf({ draw_passes: '2', draw_pass_2: 'SubResource("Sphere")' });
    expect(meshes.map(instanceCountOf)).toEqual([4, 4]);
    expect(meshes[0]!.geometry).not.toBe(meshes[1]!.geometry);
  });

  it('places the surfaces of a later pass after every surface of the pass before it', async () => {
    const [first, second] = await meshesOf(
      draws({ draw_pass_1: 'SubResource("Two")', draw_passes: '2', draw_pass_2: 'SubResource("Sphere")' }, [
        TWO_SURFACES,
        SPHERE,
      ])
    );
    const lastOfFirst = godotSurfaceIndexOf(first!, first!.geometry.groups[1]!);
    expect(godotSurfaceIndexOf(second!, null)).toBeGreaterThan(lastOfFirst);
  });

  it('draws no pass that has no mesh (edge case)', async () => {
    expect(await instancedOf({ draw_passes: '2' })).toHaveLength(1);
  });

  it('draws the overlay over every pass', async () => {
    expect(await instancedOf({ material_overlay: 'SubResource("Overlay")' })).toHaveLength(2);
  });

  it('hides every slot of the amount while no particle lives, as Godot draws the whole amount', async () => {
    const [drawn] = await meshesOf(draws({}, PLAIN_RESOURCES, 0));
    expect([instanceCountOf(drawn!), xOf(drawn!, 0)]).toEqual([4, -Infinity]);
  });
});

describe('<ParticleDraws> of a live pose', () => {
  it('draws a new pose in the next frame, with no React render', async () => {
    const live = { pose: settledRow(4, 1), version: 0 };
    const properties = emitterNode(ROW_OF_FOUR).properties as GPUParticles3DProperties;
    const Scoped = withGeometryInstance(() => (
      <ParticleDraws
        draw={{ current: null }}
        properties={properties}
        live={live}
        emissionTransform={identityTransform3D()}
      />
    ));
    const renderer = await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={createFakeResourceLoader().loader}>
        <SceneResourcesProvider internalResources={PLAIN_RESOURCES} externalResources={[]}>
          <Scoped node={emitterNode(ROW_OF_FOUR)} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    live.pose = settledRow(2, 1);
    live.version++;
    await renderer.advanceFrames(1, 0.016);
    const drawn = renderer.scene.findAll((node) => node.type === 'Mesh')[0]!.instance as THREE.Mesh;
    expect([xOf(drawn, 0), xOf(drawn, 2)]).toEqual([Math.fround(0.6), -Infinity]);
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
      mesh: () => renderer.scene.findAll((node) => node.type === 'Mesh')[0]!.instance as THREE.Mesh,
      async turnQuarter() {
        camera.rotation.y = Math.PI / 2;
        camera.updateMatrixWorld(true);
        // One frame reads the camera and the next one copies the rows with it.
        await renderer.advanceFrames(1, 0.016);
        await ReactThreeTestRenderer.act(async () => undefined);
        await renderer.advanceFrames(1, 0.016);
      },
    };
  }

  it('sorts the instances along the camera again when it turns, for VIEW_DEPTH', async () => {
    const { mesh, turnQuarter } = await underCamera({ draw_order: '3' });
    // Square on, every depth ties: the index order keeps the oldest particle, farthest along +x, first.
    expect(xOf(mesh(), 0)).toBeGreaterThan(xOf(mesh(), 3));
    await turnQuarter();
    expect(xOf(mesh(), 0)).toBeLessThan(xOf(mesh(), 3));
  });

  it('keeps the last pose while a sleeping draw is hidden', async () => {
    const { mesh, turnQuarter } = await underCamera({ draw_order: '3' });
    mesh().parent!.visible = false;
    await turnQuarter();
    expect(xOf(mesh(), 0)).toBeGreaterThan(xOf(mesh(), 3));
    mesh().parent!.visible = true;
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
  // Loaded once up front, so each draw's translator resolves within its first act.
  beforeAll(() => import('../../../../r3f/spatialShader/spatialSurface'), 30_000);

  const trailed = (material: TscnInternalResource, properties: Record<string, string> = {}, count = 4) =>
    compiledMeshesOf(
      draws(
        { draw_pass_1: 'SubResource("Ribbon")', trail_enabled: 'true', ...properties },
        [
          BOX,
          ribbon(material),
          TRAIL_MATERIAL,
          PLAIN_MATERIAL,
          TRAIL_SHADER,
          TRAIL_SHADER_MATERIAL,
          TRAIL_THEN_PLAIN,
          PLAIN_THEN_TRAIL,
          SKIN,
        ],
        count
      )
    );

  it('draws a material with use_particle_trails once at each particle', async () => {
    const meshes = await trailed(TRAIL_MATERIAL);
    expect(meshes).toHaveLength(1);
    expect(instanceCountOf(meshes[0]!)).toBe(4);
  });

  it('draws a ShaderMaterial with render_mode particle_trails once at each particle', async () => {
    const [trail] = await trailed(TRAIL_SHADER_MATERIAL);
    expect(instanceCountOf(trail!)).toBe(4);
  });

  it('draws a plain next_pass of a trail material once at each section', async () => {
    const meshes = await trailed(TRAIL_THEN_PLAIN);
    expect(meshes.map(instanceCountOf)).toEqual([4, 4 * (SECTIONS + 1)]);
  });

  it('draws a trail next_pass of a plain material once at each particle', async () => {
    const meshes = await trailed(PLAIN_THEN_TRAIL);
    expect(meshes.map(instanceCountOf)).toEqual([4 * (SECTIONS + 1), 4]);
  });

  it("hands that draw every section's row, which its vertex stage reads", async () => {
    const [trail] = await trailed(TRAIL_MATERIAL);
    const texture = multiMeshRowsOf(trail!)!;
    const floats = new Float32Array((texture.image as { data: Uint32Array }).data.buffer);
    const rowsEnd = 4 * (SECTIONS + 1) * PARTICLE_INSTANCE_FLOATS;
    const lastRowBasisX = floats[rowsEnd - PARTICLE_INSTANCE_FLOATS];
    expect([lastRowBasisX, floats.slice(rowsEnd).some((float) => float !== 0)]).toEqual([1, false]);
  });

  it('draws the whole mesh at every section of a material without the flag', async () => {
    const [instanced] = await trailed(PLAIN_MATERIAL);
    expect(instanceCountOf(instanced!)).toBe(4 * (SECTIONS + 1));
  });

  it('draws the plain instances while trail_enabled is off (edge case)', async () => {
    const [instanced] = await trailed(TRAIL_MATERIAL, { trail_enabled: 'false' });
    expect(instanceCountOf(instanced!)).toBe(4);
  });

  it('takes the sections from draw_skin before the poses of the mesh', async () => {
    const [instanced] = await trailed(PLAIN_MATERIAL, { draw_skin: 'SubResource("Skin")' });
    expect(instanceCountOf(instanced!)).toBe(4 * 2);
  });

  it('draws plain instances for a draw_skin of one bind, which makes no trail (edge case)', async () => {
    const lone = { ...SKIN, data: { bind_count: '1' } };
    const meshes = await meshesOf(
      draws(
        { draw_pass_1: 'SubResource("Ribbon")', trail_enabled: 'true', draw_skin: 'SubResource("Skin")' },
        [BOX, ribbon(PLAIN_MATERIAL), PLAIN_MATERIAL, lone]
      )
    );
    expect(instanceCountOf(meshes[0]!)).toBe(4);
  });
});
