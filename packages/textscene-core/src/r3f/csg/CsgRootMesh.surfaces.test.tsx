/**
 * A mounted CSG root whose evaluation gains a surface: each surface material must
 * bind at its own attach target, so `mesh.material` holds no hole.
 */

import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../SceneResourcesContext';
import { TscnParser } from '../../parser/TscnParser';
import '../nodes/index';
import { NodeTree } from '../testing/NodeTree';
import { settleCsgEvaluation } from './testing/settleCsgEvaluation';
import { instanceAs } from '../../nodes/3d/testing/reactThreeTestInstance';
import { BoundNodeMaterial } from '../../shaders/uniforms/boundMaterial';
import { albedoHex } from '../../nodes/3d/testing/surfaceUniforms';

function scene(body: string) {
  const parsed = new TscnParser().parse(`[gd_scene format=3]\n\n${body}\n`);
  const root = parsed.nodes[0]!.children[0]!;
  return (
    <SceneResourcesProvider internalResources={parsed.internalResources}>
      <NodeTree node={root} path={`Root/${root.name}`} />
    </SceneResourcesProvider>
  );
}

const MATERIALS = `[sub_resource type="StandardMaterial3D" id="Red"]
albedo_color = Color(1, 0, 0, 1)

[sub_resource type="StandardMaterial3D" id="Blue"]
albedo_color = Color(0, 0, 1, 1)
`;

/** Two contributors: one surface while both share a material, two once they differ. */
function block(secondMaterial: string): string {
  return `[node name="Root" type="Node3D"]

[node name="Block" type="CSGCombiner3D" parent="."]

[node name="Left" type="CSGBox3D" parent="Block"]
material = SubResource("Red")

[node name="Right" type="CSGBox3D" parent="Block"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 0, 0)
material = SubResource("${secondMaterial}")
`;
}

/** The root's drawn mesh: the one mesh that is not a contributor's invisible bounds proxy. */
function drawnMesh(renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>): THREE.Mesh {
  return renderer.scene
    .findAllByType('Mesh')
    .map((m) => instanceAs<THREE.Mesh>(m))
    .find((mesh) => mesh.visible)!;
}

describe('<CsgRootMesh> surface slots', () => {
  it('binds every surface material when its contributors stop sharing one', async () => {
    const renderer = await ReactThreeTestRenderer.create(scene(MATERIALS + block('Red')));
    await settleCsgEvaluation(renderer);

    await renderer.update(scene(MATERIALS + block('Blue')));
    await settleCsgEvaluation(renderer);

    const mesh = drawnMesh(renderer);
    await vi.waitFor(() =>
      expect((mesh.material as THREE.Material[]).every((m) => m instanceof BoundNodeMaterial)).toBe(true)
    );
    const colours = (mesh.material as THREE.Material[]).map(albedoHex);
    expect(colours.sort()).toEqual(['0000ff', 'ff0000']);
  });
});
