import { beforeAll, describe, expect, it } from 'vitest';
import { loadParticleEmitter } from './emitterModule';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { findMesh } from '../../testing/reactThreeTestInstance';
import { registeredComponent } from '../../../../r3f/testing/registeredComponent';
import { PARTICLE_COLOR_ATTRIBUTE } from '../../../../r3f/materials/godotParticles';
import { instanceMatrices } from '../../../../r3f/meshes/sharedInstances';
import { BOX, emitterNode, ROW_OF_FOUR } from './cpuparticles3d.testkit';
import './index.r3f';

const CPUParticles3D = registeredComponent('CPUParticles3D');

function emitter(properties: Record<string, string>) {
  return (
    <SceneResourcesProvider internalResources={[BOX]} externalResources={[]}>
      <CPUParticles3D node={emitterNode(properties)} />
    </SceneResourcesProvider>
  );
}

async function render(properties: Record<string, string>) {
  return ReactThreeTestRenderer.create(emitter(properties));
}

async function particles(properties: Record<string, string> = ROW_OF_FOUR): Promise<THREE.Mesh> {
  return findMesh((await render(properties)).scene);
}

// The component loads this chunk lazily, so it lands before the first render.
beforeAll(loadParticleEmitter);

describe('<CPUParticles3D> draw', () => {
  it('draws one instance of the mesh per particle', async () => {
    expect(((await particles()).geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(4);
  });

  // The oldest particle has flown 1.5 s at 1 unit a second (`simulate.test.ts`).
  it("places each instance at its particle's origin", async () => {
    const mesh = await particles();
    const matrices = instanceMatrices(mesh.geometry);
    const origins = [0, 1, 2, 3].map((i) => matrices.array[i * 16 + 12]!);
    expect(origins.map((x) => Number(x.toFixed(5)))).toEqual([1.5, 1, 0.5, 0]);
  });

  it("gives each instance its particle's colour", async () => {
    const colors = (await particles()).geometry.getAttribute(PARTICLE_COLOR_ATTRIBUTE);
    expect(Array.from(colors.array.slice(0, 4))).toEqual([1, 0.5, 0, 1]);
  });

  it('draws nothing while the emitter is off', async () => {
    const renderer = await render({ ...ROW_OF_FOUR, emitting: 'false' });
    expect(renderer.scene.findAll((node) => node.type === 'Mesh')).toHaveLength(0);
  });

  it('draws nothing for an emitter with no mesh (edge case)', async () => {
    const { mesh: _mesh, ...meshless } = ROW_OF_FOUR;
    const renderer = await render(meshless);
    expect(renderer.scene.findAll((node) => node.type === 'Mesh')).toHaveLength(0);
  });
});
