import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { wallQuadSurfaces } from '../../resources/testing/arrayMeshSurfaces';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { tagImportedMaterial } from '../../resources/formats/glb/importedMaterials';
import { tagAsLoadedGlb } from '../../resources/formats/glb/testing/loadedGlbTags';
import { synthesiseGLBScene } from '../../resources/glbRoot';
import type { ResourceLoader } from '../../resources/ResourceLoader';
import type { GlDraw } from './glDraws.testkit';
import { cameraOnScene, mountWholeFrame, WHOLE_FRAME_TIMEOUT } from './wholeFrame.testkit';

/** `GL_ONE`, the colour factor of `blend_mode` add, which tells an extra draw from its surface. */
const ADDS = 1;

/** Alpha materials: two that mix and one that adds, a link to it, and one that draws before the rest. */
const MATERIALS = `[gd_scene format=3]

[sub_resource type="StandardMaterial3D" id="Glass"]
transparency = 1
albedo_color = Color(0.3, 0.6, 0.9, 0.5)

[sub_resource type="StandardMaterial3D" id="Pane"]
transparency = 1
albedo_color = Color(0.9, 0.6, 0.3, 0.5)

[sub_resource type="StandardMaterial3D" id="Tint"]
transparency = 1
blend_mode = 1
albedo_color = Color(1, 0, 0, 0.5)

[sub_resource type="StandardMaterial3D" id="Linked"]
next_pass = SubResource("Tint")
transparency = 1
albedo_color = Color(0.3, 0.6, 0.9, 0.5)

[sub_resource type="StandardMaterial3D" id="Behind"]
render_priority = -1
transparency = 1
albedo_color = Color(0.3, 0.6, 0.9, 0.5)

[sub_resource type="ArrayMesh" id="TwoSurfaces"]
_surfaces = ${wallQuadSurfaces({ material: 'SubResource("Glass")' }, { material: 'SubResource("Glass")' })}

[sub_resource type="BoxMesh" id="Box"]

[node name="Root" type="Node3D"]
`;

/** A MeshInstance3D at `z`, a nearer one the larger, before a camera ten metres off. */
const meshAt = (name: string, z: number, lines: string): string => `
[node name="${name}" type="MeshInstance3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, ${z})
${lines}
`;

/** The node, the byte offset into the indices and the blend of each alpha draw of a frame of `nodes`. */
const alphaDrawsOf = (nodes: string): Promise<string[]> => alphaDrawsIn(MATERIALS + nodes);

/** The alpha draws of a frame of `source`, whose files come from `loader`. */
async function alphaDrawsIn(source: string, loader?: ResourceLoader): Promise<string[]> {
  const frame = await mountWholeFrame(source, { loader });
  const camera = cameraOnScene();
  frame.renderer.render(frame.scene, camera);
  const draws = frame.recorder.drawsOf(() => frame.renderer.render(frame.scene, camera));
  await frame.unmount();
  return draws.filter(isBlended).map(placeOf);
}

const PANES_GLB = 'res://panes.glb';
const GLASS = { albedo_color: 'Color(0.3, 0.6, 0.9, 0.5)', transparency: '1' };

/** A glTF mesh of two alpha primitives, the first two metres behind its node and the second in front. */
function panesGlb(): THREE.Object3D {
  const root = new THREE.Group();
  const panes = new THREE.Group();
  panes.name = 'Panes';
  const primitives = [-2, 2].map((z, surface) => {
    const primitive = new THREE.Mesh(
      new THREE.PlaneGeometry().translate(0, 0, z),
      new THREE.MeshStandardMaterial()
    );
    primitive.name = `Panes surface ${surface}`;
    return primitive;
  });
  panes.add(...primitives);
  root.add(panes);
  tagAsLoadedGlb(root, { primitives });
  // After the tags, which import every material as Godot's default.
  for (const { material } of primitives) tagImportedMaterial(material, { properties: GLASS, textures: {} });
  return root;
}

/** The alpha draws of a frame of the panes GLB, instanced at the origin with no node of its own. */
function glbAlphaDraws(): Promise<string[]> {
  const fake = createFakeResourceLoader();
  fake.scenes.seed(PANES_GLB, synthesiseGLBScene(PANES_GLB));
  fake.glbMeshes.seed(PANES_GLB, panesGlb());
  return alphaDrawsIn(
    `[gd_scene format=3]

[ext_resource type="PackedScene" path="${PANES_GLB}" id="panes"]

[node name="Root" type="Node3D"]

[node name="Panes" parent="." instance=ExtResource("panes")]
`,
    fake.loader
  );
}

const isBlended = (draw: GlDraw): boolean => draw.state.blendFuncSeparate !== undefined;

function placeOf(draw: GlDraw): string {
  const [, colourFactor] = draw.state.blendFuncSeparate as number[];
  return `${draw.node} at ${String(draw.call[4])}${colourFactor === ADDS ? ', added' : ''}`;
}

describe('the alpha pass', () => {
  it(
    'draws the next_pass of a near instance after the surface of a farther one',
    async () => {
      const draws = await alphaDrawsOf(
        meshAt('Near', 2, 'mesh = SubResource("Box")\nsurface_material_override/0 = SubResource("Linked")') +
          meshAt('Far', -2, 'mesh = SubResource("Box")\nsurface_material_override/0 = SubResource("Glass")')
      );

      expect(draws).toEqual(['Far at 0', 'Near at 0, added', 'Near at 0']);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'draws the later of two alpha surfaces of a mesh first (render_forward_clustered.cpp:4147-4148)',
    async () => {
      const draws = await alphaDrawsOf(meshAt('Two', 0, 'mesh = SubResource("TwoSurfaces")'));

      expect(draws).toEqual(['Two at 12', 'Two at 0']);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'draws the later primitive of an imported mesh first, as surfaces of one instance',
    async () => {
      const draws = await glbAlphaDraws();

      expect(draws).toEqual(['Panes surface 1 at 0', 'Panes surface 0 at 0']);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'draws material_overlay once for each surface, before the surface it covers',
    async () => {
      const draws = await alphaDrawsOf(
        meshAt('Two', 0, 'mesh = SubResource("TwoSurfaces")\nmaterial_overlay = SubResource("Tint")')
      );

      expect(draws).toEqual(['Two at 12, added', 'Two at 12', 'Two at 0, added', 'Two at 0']);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'keeps the draws of each of two instances at one depth together (render_forward_clustered.cpp:942)',
    async () => {
      const linkedBox = 'mesh = SubResource("Box")\nsurface_material_override/0 = SubResource("Linked")';
      const draws = await alphaDrawsOf(meshAt('First', 0, linkedBox) + meshAt('Second', 0, linkedBox));

      expect(draws).toEqual(['First at 0, added', 'First at 0', 'Second at 0, added', 'Second at 0']);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'draws a lower render_priority first, however near',
    async () => {
      const draws = await alphaDrawsOf(
        meshAt('Near', 2, 'mesh = SubResource("Box")\nsurface_material_override/0 = SubResource("Behind")') +
          meshAt('Far', -2, 'mesh = SubResource("Box")\nsurface_material_override/0 = SubResource("Glass")')
      );

      expect(draws).toEqual(['Near at 0', 'Far at 0']);
    },
    WHOLE_FRAME_TIMEOUT
  );

  it(
    'draws an instance whose sorting_offset brings it nearer after a nearer one',
    async () => {
      const draws = await alphaDrawsOf(
        meshAt('Near', 2, 'mesh = SubResource("Box")\nsurface_material_override/0 = SubResource("Glass")') +
          meshAt(
            'Far',
            -2,
            'sorting_offset = 10.0\nmesh = SubResource("Box")\nsurface_material_override/0 = SubResource("Pane")'
          )
      );

      expect(draws).toEqual(['Near at 0', 'Far at 0']);
    },
    WHOLE_FRAME_TIMEOUT
  );
});
