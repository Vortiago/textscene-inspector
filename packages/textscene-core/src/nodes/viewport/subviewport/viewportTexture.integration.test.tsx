/**
 * Publisher, registry and consumer, end to end through the real dispatcher. The
 * publisher keys on the dispatcher-absolute path, while `viewport_path` counts from
 * the local scene root (`PROPERTY_USAGE_NODE_PATH_FROM_SCENE_ROOT`). Only a
 * whole-scene mount proves the two meet.
 */
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { useEffect } from 'react';
import * as THREE from 'three';

import { NodeDispatcher } from '../../../r3f/NodeDispatcher';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { TscnParser } from '../../../parser/TscnParser';
import { heldLiveTargetCopy } from '../../../r3f/liveTargets';
import { installTargetCopies } from '../../../shaders/uniforms/textureCopies';
import { copiesFilledFrom } from '../../../r3f/liveTargets.testkit';
import { samplerTextures, uniformLanes } from '../../3d/testing/surfaceUniforms';
import {
  useViewportTexture,
  ViewportTextureProvider,
  type ViewportTextureEntry,
} from '../../../r3f/contexts/ViewportTextureContext';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { InWorld } from '../../../r3f/testing/InWorld';
import { BoundNodeMaterial } from '../../../shaders/uniforms/boundMaterial';
import { sampledTextures } from '../../3d/testing/translatedMaterial';
import { mountedSlots, settleSlots } from '../../../r3f/canvasShader/slotProps.testkit';
import { texture2DPlaceholder } from '../../../resources/textures/texture2DPlaceholder';

import '../../../r3f/nodes/index';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

async function renderScene(source: string, workspace: '2d' | '3d' = '3d', observer?: React.ReactNode) {
  const parsed = new TscnParser().parse(source);
  const fake = createFakeResourceLoader();
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack workspace={workspace} loader={fake.loader} scene={parsed} source={source}>
      <ViewportTextureProvider>
        {observer}
        <InWorld>
          <NodeDispatcher nodes={parsed.nodes} />
        </InWorld>
      </ViewportTextureProvider>
    </SceneStack>
  );
  await settleSlots();
  return renderer;
}

/** The textures the translated materials sample, once the translator has drawn them. */
async function sampledMaps(renderer: Awaited<ReturnType<typeof renderScene>>): Promise<THREE.Texture[]> {
  const materials = () =>
    renderer.scene
      .findAll(() => true)
      .map((node) => (node.instance as THREE.Mesh).material)
      .filter((material): material is BoundNodeMaterial => material instanceof BoundNodeMaterial);
  await vi.waitFor(() => expect(materials().length).toBeGreaterThan(0), { timeout: 20_000 });
  return materials().flatMap(sampledTextures);
}

/** The name of the copy of Godot's placeholder, which a ViewportTexture that is not set up samples. */
const PLACEHOLDER_NAME = 'ViewportTexture placeholder';

/** The textures the 2D canvas items of the rendered scene draw. */
const drawnTextures = (): THREE.Texture[] =>
  mountedSlots().flatMap((slot) => (slot.texture ? [slot.texture] : []));

/** `scenes/fixtures/unit-sub-viewport-texture.tscn`, verbatim in shape. */
function unitFixture(
  material = `resource_local_to_scene = true
shading_mode = 0
albedo_texture = SubResource("ViewportTexture_1")`
) {
  return `[gd_scene format=3]

[sub_resource type="QuadMesh" id="QuadMesh_1"]
size = Vector2(2, 2)

[sub_resource type="ViewportTexture" id="ViewportTexture_1"]
viewport_path = NodePath("SubViewport")

[sub_resource type="StandardMaterial3D" id="StandardMaterial3D_1"]
${material}

[sub_resource type="SphereMesh" id="SphereMesh_1"]
radius = 0.5
height = 1.0

[node name="Root" type="Node3D"]

[node name="SubViewport" type="SubViewport" parent="."]
size = Vector2i(256, 256)
render_target_update_mode = 4

[node name="Subject" type="MeshInstance3D" parent="SubViewport"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -4)
mesh = SubResource("SphereMesh_1")

[node name="Camera3D" type="Camera3D" parent="SubViewport"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, -2)
fov = 75.0

[node name="Screen" type="MeshInstance3D" parent="."]
mesh = SubResource("QuadMesh_1")
surface_material_override/0 = SubResource("StandardMaterial3D_1")
`;
}

describe('ViewportTexture end to end', () => {
  async function flowmap(local = true) {
    installTargetCopies(heldLiveTargetCopy);
    onTestFinished(() => installTargetCopies(() => null));
    const scene = unitFixture(`resource_local_to_scene = ${local}
anisotropy_enabled = true
anisotropy_flowmap = SubResource("ViewportTexture_1")
anisotropy = 0.8
uv1_scale = Vector3(2, 3, 1)
uv1_offset = Vector3(0.25, 0.5, 0)
texture_filter = 0
texture_repeat = false`);
    const published: { target?: ViewportTextureEntry | null } = {};
    function Observer() {
      const entry = useViewportTexture('Root/SubViewport');
      useEffect(() => {
        published.target = entry;
      }, [entry]);
      return null;
    }
    const renderer = await renderScene(scene, '3d', <Observer />);
    onTestFinished(() => renderer.unmount());
    const screen = renderer.scene.findByProps({ name: 'Screen' }).instance as THREE.Mesh;
    await vi.waitFor(() => expect(screen.material).toBeInstanceOf(BoundNodeMaterial), { timeout: 20_000 });
    const material = screen.material as THREE.Material;
    const [flow] = samplerTextures(material, 'texture_flowmap');
    const { target } = published;
    if (!target || !flow) throw new Error('Expected a published viewport and a bound flowmap');
    return { target, flow, material };
  }

  it('refills the flowmap sampler from the plain view after each render', async () => {
    const { target, flow } = await flowmap();
    for (let frame = 0; frame < 2; frame++) {
      expect(copiesFilledFrom(target.plain.texture)).toContain(flow);
    }
    expect(copiesFilledFrom(target.decoding.texture)).not.toContain(flow);
  });

  it('binds the placeholder for a flowmap on a material shared between scenes', async () => {
    const { flow } = await flowmap(false);
    expect(flow.name).toBe(PLACEHOLDER_NAME);
  });

  it('applies the UV1 transform of the flowmap material', async () => {
    const { material } = await flowmap();
    expect(uniformLanes(material, 'uv1_scale')).toEqual([2, 3, 1]);
    expect(uniformLanes(material, 'uv1_offset')).toEqual([0.25, 0.5, 0]);
  });

  it('applies nearest filtering and disabled repeat to the flowmap', async () => {
    const { flow } = await flowmap();
    expect(flow).toMatchObject({
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
    });
  });

  it("the quad samples the sub-viewport's published target as its albedo map", async () => {
    const renderer = await renderScene(unitFixture());
    const maps = await sampledMaps(renderer);
    expect(maps.map((map) => map.name)).toContain('SubViewport::target');
  });

  /**
   * A shared `World3D` (`Viewport::find_world_3d` walks up unless `own_world_3d`),
   * so Godot draws the sphere both on the quad and in the main view.
   */
  it('the sub-viewport subject still draws in the main view (shared World3D)', async () => {
    const renderer = await renderScene(unitFixture());
    expect(renderer.scene.findAllByProps({ name: 'Subject' })).toHaveLength(1);
  });

  /**
   * A `Node2D` root opens the 2D workspace, where 3D content never reaches the
   * canvas, yet the Sprite2D still shows the target.
   */
  it('a Sprite2D in the 2D workspace shows the target of a 3D sub-viewport', async () => {
    await renderScene(
      `[gd_scene format=3]

[sub_resource type="ViewportTexture" id="ViewportTexture_1"]
viewport_path = NodePath("SubViewport")

[sub_resource type="BoxMesh" id="BoxMesh_1"]

[node name="Stage" type="Node2D"]

[node name="SubViewport" type="SubViewport" parent="."]
transparent_bg = true
size = Vector2i(300, 300)
render_target_update_mode = 4

[node name="Subject" type="MeshInstance3D" parent="SubViewport"]
mesh = SubResource("BoxMesh_1")

[node name="Camera3D" type="Camera3D" parent="SubViewport"]

[node name="ViewportSprite" type="Sprite2D" parent="."]
texture = SubResource("ViewportTexture_1")
`,
      '2d'
    );
    const maps = drawnTextures();
    // A canvas item samples the plain view, which a 3D target serves as a copy of its bytes. The
    // sprite samples that view as it stands, so it reads the view itself.
    expect(maps.map((map) => map.name)).toContain('SubViewport::target::plain');
  });

  /**
   * The sprite's quad is sized from the target rect: a render target reports its
   * size through the same `image` shape as a loaded image.
   */
  it('the sprite quad is sized to the sub-viewport target', async () => {
    await renderScene(
      `[gd_scene format=3]

[sub_resource type="ViewportTexture" id="ViewportTexture_1"]
viewport_path = NodePath("SubViewport")

[sub_resource type="BoxMesh" id="BoxMesh_1"]

[node name="Stage" type="Node2D"]

[node name="SubViewport" type="SubViewport" parent="."]
size = Vector2i(300, 200)

[node name="Subject" type="MeshInstance3D" parent="SubViewport"]
mesh = SubResource("BoxMesh_1")

[node name="ViewportSprite" type="Sprite2D" parent="."]
texture = SubResource("ViewportTexture_1")
`,
      '2d'
    );
    const [command] = mountedSlots().flatMap((slot) => slot.commands);
    expect(command?.kind === 'rect' && command.region.rect).toMatchObject({ w: 300, h: 200 });
  });

  /**
   * A ViewportTexture naming a missing node resolves to nothing, not to the file
   * loader's missing-resource placeholder. Godot's `get_node_or_null` and
   * `ERR_FAIL_NULL_MSG` are likewise non-fatal.
   */
  it('a ViewportTexture naming a missing viewport leaves the slot empty', async () => {
    const renderer = await renderScene(`[gd_scene format=3]

[sub_resource type="QuadMesh" id="QuadMesh_1"]

[sub_resource type="ViewportTexture" id="ViewportTexture_1"]
viewport_path = NodePath("NoSuchViewport")

[sub_resource type="StandardMaterial3D" id="StandardMaterial3D_1"]
resource_local_to_scene = true
albedo_texture = SubResource("ViewportTexture_1")

[node name="Root" type="Node3D"]

[node name="Screen" type="MeshInstance3D" parent="."]
mesh = SubResource("QuadMesh_1")
surface_material_override/0 = SubResource("StandardMaterial3D_1")
`);
    expect(await sampledNames(renderer)).not.toContain('SubViewport::target');
    expect(await sampledNames(renderer)).not.toContain(PLACEHOLDER_NAME);
  });

  it("draws Godot's placeholder for a material a mesh holds that is not local to scene", async () => {
    const renderer = await renderScene(meshHeldMaterialScene('false'));
    expect(await sampledNames(renderer)).toContain(PLACEHOLDER_NAME);
  });

  /** Godot reports an unset ViewportTexture's size as 0 (`viewport.cpp:134-166`), so the sprite has no area. */
  it('draws no area for a SpriteFrames frame that is not local to scene', async () => {
    await renderScene(spriteFramesScene('false'), '2d');
    const [command] = mountedSlots().flatMap((slot) => slot.commands);

    expect(drawnTextures().map((texture) => texture.image)).toContain(texture2DPlaceholder().image);
    expect(command?.kind === 'rect' && command.region.rect).toMatchObject({ w: 0, h: 0 });
  });

  it('draws the viewport for a SpriteFrames frame that is local to scene', async () => {
    await renderScene(spriteFramesScene('true'), '2d');
    const images = drawnTextures().map((texture) => texture.image);
    expect(images.length).toBeGreaterThan(0);
    expect(images).not.toContain(texture2DPlaceholder().image);
  });

  it('draws the viewport for a material a mesh holds that is local to scene', async () => {
    const renderer = await renderScene(meshHeldMaterialScene('true'));
    const names = await sampledNames(renderer);
    expect(names).toContain('SubViewport::target');
    expect(names).not.toContain(PLACEHOLDER_NAME);
  });
});

/**
 * An AnimatedSprite2D whose SpriteFrames holds a ViewportTexture frame. Godot sets the frame up
 * only when the SpriteFrames is local to scene too (`core/io/resource.cpp:497-503`).
 */
function spriteFramesScene(isFramesLocal: 'true' | 'false'): string {
  return `[gd_scene format=3]

[sub_resource type="ViewportTexture" id="ViewportTexture_1"]
viewport_path = NodePath("SubViewport")

[sub_resource type="SpriteFrames" id="SpriteFrames_1"]
resource_local_to_scene = ${isFramesLocal}
animations = [{"frames": [{"duration": 1.0, "texture": SubResource("ViewportTexture_1")}], "loop": true, "name": &"default", "speed": 5.0}]

[node name="Stage" type="Node2D"]

[node name="SubViewport" type="SubViewport" parent="."]
size = Vector2i(4, 4)
render_target_update_mode = 4

[node name="Camera3D" type="Camera3D" parent="SubViewport"]

[node name="Sprite" type="AnimatedSprite2D" parent="."]
sprite_frames = SubResource("SpriteFrames_1")
`;
}

/**
 * A local material with a ViewportTexture albedo that the QuadMesh holds. Godot sets it up only
 * when the mesh is local to scene too (`core/io/resource.cpp:497-503`).
 */
function meshHeldMaterialScene(isMeshLocal: 'true' | 'false'): string {
  return `[gd_scene format=3]

[sub_resource type="ViewportTexture" id="ViewportTexture_1"]
viewport_path = NodePath("SubViewport")

[sub_resource type="StandardMaterial3D" id="StandardMaterial3D_1"]
resource_local_to_scene = true
albedo_texture = SubResource("ViewportTexture_1")

[sub_resource type="QuadMesh" id="QuadMesh_1"]
resource_local_to_scene = ${isMeshLocal}
material = SubResource("StandardMaterial3D_1")

[node name="Root" type="Node3D"]

[node name="SubViewport" type="SubViewport" parent="."]
size = Vector2i(4, 4)
render_target_update_mode = 4

[node name="Camera3D" type="Camera3D" parent="SubViewport"]

[node name="Screen" type="MeshInstance3D" parent="."]
mesh = SubResource("QuadMesh_1")
`;
}

/** The names of the textures a translated 3D material samples. */
async function sampledNames(renderer: Awaited<ReturnType<typeof renderScene>>): Promise<string[]> {
  return (await sampledMaps(renderer)).map((map) => map.name);
}
