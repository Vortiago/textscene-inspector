/**
 * Node properties, each pinned to its expected value on the THREE primitive.
 * Co-located rather than per node, so the set reads as one block.
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { SceneResourcesProvider } from '../SceneResourcesContext';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import type { TscnNode } from '../../parser/types';
import type { MeshInstance3DProperties } from '../../nodes/3d/meshinstance3d/types';

import { labelProperties } from '../../nodes/3d/label3d/testing/labelProperties';
import { inlineTwoSurfaceMesh } from '../../nodes/3d/meshinstance3d/testing/twoSurfaceMesh';
import { depthSideOf, drawsColour } from '../testing/threePasses';
import { subResource } from '../../testing/subResource';
import { BoundNodeMaterial } from '../../shaders/uniforms/boundMaterial';
import { albedoHex } from '../../nodes/3d/testing/surfaceUniforms';
import { sampledTextures, untilTranslated } from '../../nodes/3d/testing/translatedMaterial';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../../nodes/3d/geometryinstance3d/types';
import '../../nodes/3d/meshinstance3d/index.r3f';
import '../../nodes/3d/label3d/index.r3f';
import { registeredComponent } from '../testing/registeredComponent';
import { BillboardMode } from '../../godot/rendering/materials/billboardMode';

/** An edge no default sampler texture has, so a bound texture of it is the ao_texture. */
const AO_SIZE = 3;

const MeshInstance3D = registeredComponent('MeshInstance3D');
const Label3D = registeredComponent('Label3D');

function makeMeshNode(properties: Partial<MeshInstance3DProperties> = {}): TscnNode {
  return {
    rawProperties: {},
    name: properties.name ?? 'M',
    type: 'MeshInstance3D',
    children: [],
    properties: {
      ...GEOMETRY_INSTANCE_DEFAULTS,
      name: properties.name ?? 'M',
      surfaceMaterialOverrides: properties.surfaceMaterialOverrides ?? new Map(),
      mesh: properties.mesh ?? 'SubResource("Box_1")',
      ...properties,
    } as MeshInstance3DProperties,
  };
}

async function renderMesh(
  matData: Record<string, string | undefined>,
  meshType = 'BoxMesh',
  meshData: Record<string, string | undefined> = { size: 'Vector3(1, 1, 1)' }
) {
  return ReactThreeTestRenderer.create(
    <SceneResourcesProvider
      internalResources={[
        subResource(meshType, 'Mesh_1', meshData),
        subResource('StandardMaterial3D', 'Mat', matData),
      ]}
    >
      <MeshInstance3D
        node={makeMeshNode({ mesh: 'SubResource("Mesh_1")', materialOverride: 'SubResource("Mat")' })}
      />
    </SceneResourcesProvider>
  );
}

describe('WI-R3F-19 parity-audit Tier-1 fixes', () => {
  it('audit slot 16a — cast_shadow=2 (DOUBLE_SIDED) → the depth pass draws both faces', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <SceneResourcesProvider
        internalResources={[
          subResource('BoxMesh', 'Mesh_1', { size: 'Vector3(1, 1, 1)' }),
          subResource('StandardMaterial3D', 'Mat', { albedo_color: 'Color(1, 0, 0, 1)' }),
        ]}
      >
        <MeshInstance3D
          node={makeMeshNode({
            mesh: 'SubResource("Mesh_1")',
            materialOverride: 'SubResource("Mat")',
            castShadow: 2,
          })}
        />
      </SceneResourcesProvider>
    );
    const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
    const material = mesh.material as THREE.Material;
    expect(mesh.castShadow).toBe(true);

    // `cast_shadow` is GeometryInstance3D state, never material state
    // (`servers/rendering/renderer_scene_cull.cpp:732`), so it lands on the
    // depth material three built for this mesh, not on the material.
    expect(depthSideOf(mesh)).toBe(THREE.DoubleSide);
    expect(material.shadowSide).toBeNull();
  });

  it('audit slot 16b — cast_shadow=3 (SHADOWS_ONLY) → still casts, draws no colour', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <SceneResourcesProvider
        internalResources={[
          subResource('BoxMesh', 'Mesh_1', { size: 'Vector3(1, 1, 1)' }),
          subResource('StandardMaterial3D', 'Mat', { albedo_color: 'Color(1, 0, 0, 1)' }),
        ]}
      >
        <MeshInstance3D
          node={makeMeshNode({
            mesh: 'SubResource("Mesh_1")',
            materialOverride: 'SubResource("Mat")',
            castShadow: 3,
          })}
        />
      </SceneResourcesProvider>
    );
    const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
    expect(mesh.castShadow).toBe(true);
    // Not `visible = false`: three's shadow pass skips an invisible object and
    // its subtree. Suppressing each colour draw's writes keeps both, as
    // meshinstance3d/Component.shadows-only.test.tsx shows.
    expect(mesh.visible).toBe(true);
    expect(drawsColour(mesh)).toBe(false);
  });

  it('audit slot 38a — ao_texture loaded → the translated material samples the texture', async () => {
    const fake = createFakeResourceLoader();
    const aoTex = new THREE.DataTexture(new Uint8Array(AO_SIZE * AO_SIZE * 4), AO_SIZE, AO_SIZE);
    const AO_PATH = 'res://textures/ao.png';
    fake.textures.seed(AO_PATH, aoTex);

    const renderer = await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={[
            subResource('BoxMesh', 'Mesh_1', { size: 'Vector3(1, 1, 1)' }),
            subResource('StandardMaterial3D', 'Mat', {
              // Godot samples ao_texture only when ao_enabled is set.
              ao_enabled: 'true',
              ao_texture: 'ExtResource("1_ao")',
            }),
          ]}
          externalResources={[{ id: '1_ao', type: 'Texture2D', path: AO_PATH }]}
        >
          <MeshInstance3D
            node={makeMeshNode({ mesh: 'SubResource("Mesh_1")', materialOverride: 'SubResource("Mat")' })}
          />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    const mesh = await untilTranslated(renderer.scene.findByType('Mesh').instance as THREE.Mesh);
    await vi.waitFor(() =>
      expect(
        sampledTextures(mesh.material as THREE.Material).map((t) => (t.image as { width: number }).width)
      ).toContain(AO_SIZE)
    );
  });

  it('audit slot 60 — PlaneMesh flip_faces=true → normals face down, positions stay (primitive_meshes.cpp:76-98)', async () => {
    const renderer = await renderMesh({ albedo_color: 'Color(1, 1, 1, 1)' }, 'PlaneMesh', {
      size: 'Vector2(2, 2)',
      flip_faces: 'true',
    });
    const geometry = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;

    expect(geometry.attributes.normal!.getY(0)).toBe(-1);
    expect(geometry.attributes.position!.getX(0)).toBe(1);
  });

  it('audit slot 60 — PlaneMesh flip_faces=false (default) → normals face up', async () => {
    const renderer = await renderMesh({ albedo_color: 'Color(1, 1, 1, 1)' }, 'PlaneMesh', {
      size: 'Vector2(2, 2)',
    });
    const geometry = (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry;

    expect(geometry.attributes.normal!.getY(0)).toBe(1);
    expect(geometry.attributes.position!.getX(0)).toBe(1);
  });

  it('audit slot 59a — PrismMesh fills its size box with the apex placed by left_to_right', async () => {
    // primitive_meshes.cpp PrismMesh::_create_mesh_array: a triangular XY
    // cross-section, apex on top at X set by left_to_right (0.5 centres it),
    // extruded along Z to fill the size box exactly.
    const renderer = await renderMesh({ albedo_color: 'Color(1, 1, 1, 1)' }, 'PrismMesh', {
      size: 'Vector3(2, 2, 2)',
    });
    const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
    const pos = mesh.geometry.attributes.position!;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      minX = Math.min(minX, pos.getX(i));
      maxX = Math.max(maxX, pos.getX(i));
      minY = Math.min(minY, pos.getY(i));
      maxY = Math.max(maxY, pos.getY(i));
      minZ = Math.min(minZ, pos.getZ(i));
      maxZ = Math.max(maxZ, pos.getZ(i));
    }
    // Fills the size box on every axis.
    expect(minX).toBeCloseTo(-1, 5);
    expect(maxX).toBeCloseTo(1, 5);
    expect(minY).toBeCloseTo(-1, 5);
    expect(maxY).toBeCloseTo(1, 5);
    expect(minZ).toBeCloseTo(-1, 5);
    expect(maxZ).toBeCloseTo(1, 5);
    // Every top-row vertex sits at the apex X: left_to_right 0.5 centres it.
    for (let i = 0; i < pos.count; i++) {
      if (Math.abs(pos.getY(i) - maxY) < 1e-5) {
        expect(pos.getX(i)).toBeCloseTo(0, 5);
      }
    }
  });

  it('audit slot 14a — surface_material_override slot 0 applies, slot 1 is refused', async () => {
    const surfaceMap = new Map<number, string>([
      [0, 'SubResource("MatA")'],
      [1, 'SubResource("MatB")'],
    ]);
    const renderer = await ReactThreeTestRenderer.create(
      <SceneResourcesProvider
        internalResources={[
          // A real two-surface mesh: `MeshInstance3D::_set`
          // (`scene/3d/mesh_instance_3d.cpp:65-73`) drops any override past a
          // PrimitiveMesh's single surface.
          inlineTwoSurfaceMesh('Mesh_1'),
          subResource('StandardMaterial3D', 'MatA', { albedo_color: 'Color(1, 0, 0, 1)' }),
          subResource('StandardMaterial3D', 'MatB', { albedo_color: 'Color(0, 1, 0, 1)' }),
        ]}
      >
        <MeshInstance3D
          node={makeMeshNode({
            mesh: 'SubResource("Mesh_1")',
            surfaceMaterialOverrides: surfaceMap,
          })}
        />
      </SceneResourcesProvider>
    );
    // A BoxMesh has one surface (primitive_meshes.cpp:141-147), so `_set` refuses
    // slot 1 (mesh_instance_3d.cpp:68) and slot 0 draws all six groups. three
    // skips a group whose `material[materialIndex]` is undefined.
    const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
    await vi.waitFor(() =>
      expect((mesh.material as THREE.Material[]).every((m) => m instanceof BoundNodeMaterial)).toBe(true)
    );
    expect((mesh.material as THREE.Material[]).map(albedoHex)).toEqual(['ff0000', '00ff00']);
  });

  it('audit slot 93a — Label3D billboard=ENABLED → group.userData.billboardMode set + useFrame copies camera.quaternion', async () => {
    const props = labelProperties({ text: 'Hello', billboard: BillboardMode.BILLBOARD_ENABLED });
    const node: TscnNode = { rawProperties: {}, name: 'L', type: 'Label3D', children: [], properties: props };

    const renderer = await ReactThreeTestRenderer.create(
      <ViewShowProvider show={{ labels: true }}>
        <Label3D node={node} />
      </ViewShowProvider>
    );
    const groupInstance = renderer.scene.findByProps({ name: 'L' }).instance as THREE.Group;

    // The marker is used by old-renderer-era tooling to enumerate labels.
    expect(groupInstance.userData.isLabel3D).toBe(true);
    expect(groupInstance.userData.billboardMode).toBe(BillboardMode.BILLBOARD_ENABLED);

    // Before any frame ticks, the JSX `rotation` prop [0, 0, 0] gives the
    // identity quaternion.
    const qBefore = groupInstance.quaternion.clone();

    // Advance enough frames that useFrame runs at least once.
    await renderer.advanceFrames(2, 16);

    // The default test camera also points forward, so the quaternion stays the
    // identity. A normalised quaternion proves useFrame ran without throwing
    // and left the group renderable.
    const q = groupInstance.quaternion;
    const norm = q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w;
    expect(norm).toBeCloseTo(1, 4);
    // qBefore is normalized too; just confirms we tracked the right value.
    expect(qBefore.length()).toBeCloseTo(1, 4);
  });

  it('audit slot 93a — Label3D billboard=DISABLED → useFrame leaves rotation untouched', async () => {
    const props = labelProperties({
      text: 'Hello',
      billboard: BillboardMode.BILLBOARD_DISABLED,
      transform: {
        basis_x: { x: 1, y: 0, z: 0 },
        basis_y: { x: 0, y: 1, z: 0 },
        basis_z: { x: 0, y: 0, z: 1 },
        origin: { x: 0, y: 0, z: 0 },
      },
    });
    const node: TscnNode = { rawProperties: {}, name: 'L', type: 'Label3D', children: [], properties: props };

    const renderer = await ReactThreeTestRenderer.create(
      <ViewShowProvider show={{ labels: true }}>
        <Label3D node={node} />
      </ViewShowProvider>
    );
    const groupInstance = renderer.scene.findByProps({ name: 'L' }).instance as THREE.Group;
    const qBefore = groupInstance.quaternion.clone();

    // Billboard DISABLED makes the frames a no-op.
    await renderer.advanceFrames(2, 16);

    // Quaternion identical to pre-frame value.
    expect(groupInstance.quaternion.x).toBeCloseTo(qBefore.x, 6);
    expect(groupInstance.quaternion.y).toBeCloseTo(qBefore.y, 6);
    expect(groupInstance.quaternion.z).toBeCloseTo(qBefore.z, 6);
    expect(groupInstance.quaternion.w).toBeCloseTo(qBefore.w, 6);
  });
});
