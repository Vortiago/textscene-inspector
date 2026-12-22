/**
 * A CSG node with an empty brush, such as a CSGMesh3D with no `mesh` (`modules/csg/csg_shape.cpp:1126`)
 * or with an open one, which manifold packs as empty (`:431`), bounds to a point at its origin. Its
 * `node_aabb` stays the default empty box, which Godot merges as a point, so drawing nothing must
 * still leave that point to frame on.
 */
import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../parser/TscnParser';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { useIsEmptyShape } from '../../../r3f/testing/undrawnStatus';
import { ViewStatusProvider } from '../../../r3f/viewStatus/ViewStatusContext';
import './csgbox3d/index.r3f';
import './csgcombiner3d/index.r3f';
import './csgmesh3d/index.r3f';
import './csgsphere3d/index.r3f';
import '../../base/node3d/index.r3f';
import { NodeTree } from '../../../r3f/testing/NodeTree';
import { framedTarget, mountScene as render } from '../../../r3f/testing/framedTarget';
import { drawnMeshes } from '../testing/reactThreeTestInstance';

const LONE_ROOT_SCENE = `[gd_scene format=3]

[node name="Root" type="Node3D"]

[node name="Box" type="CSGBox3D" parent="."]

[node name="NoMesh" type="CSGMesh3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 4, 0)
`;

const CONTRIBUTOR_SCENE = `[gd_scene format=3]

[node name="Root" type="CSGCombiner3D"]

[node name="Box" type="CSGBox3D" parent="."]

[node name="NoMesh" type="CSGMesh3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0)
`;

/** A flat mesh is open, so its brush is empty. */
const QUAD_MESH = `[sub_resource type="QuadMesh" id="Quad"]
size = Vector2(1.5, 1.5)
`;

/** An open mesh at `offset` beside a unit box, under a root of `rootType`. */
const sceneWithOpenMesh = (rootType: string, offset: string) => `[gd_scene format=3]

${QUAD_MESH}
[node name="Root" type="${rootType}"]

[node name="Box" type="CSGBox3D" parent="."]

[node name="OpenMesh" type="CSGMesh3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${offset})
mesh = SubResource("Quad")
`;

const TEXT_MESH_SCENE = `[gd_scene format=3]

[sub_resource type="TextMesh" id="Text"]

[node name="Root" type="CSGCombiner3D"]

[node name="Box" type="CSGBox3D" parent="."]

[node name="Text" type="CSGMesh3D" parent="."]
mesh = SubResource("Text")
`;

const DEGENERATE_SPHERE_SCENE = `[gd_scene format=3]

[node name="Root" type="CSGCombiner3D"]

[node name="Box" type="CSGBox3D" parent="."]

[node name="Sphere" type="CSGSphere3D" parent="."]
rings = 1
`;

const NO_MESH_ROOT_WITH_CHILD_SCENE = `[gd_scene format=3]

[node name="Root" type="CSGMesh3D"]

[node name="Box" type="CSGBox3D" parent="."]
`;

const OPEN_ROOT_WITH_CHILD_SCENE = `[gd_scene format=3]

${QUAD_MESH}
[node name="Root" type="CSGMesh3D"]
mesh = SubResource("Quad")

[node name="Box" type="CSGBox3D" parent="."]
`;

const OPEN_LONE_ROOT_SCENE = sceneWithOpenMesh('Node3D', '0, 4, 0');
const OPEN_CONTRIBUTOR_SCENE = sceneWithOpenMesh('CSGCombiner3D', '8, 0, 0');

/** Whether the inspector would show Godot's empty-shape warning, for each path asked. */
async function emptyShapes(source: string, paths: string[]): Promise<Record<string, boolean>> {
  const seen: Record<string, boolean> = {};
  function Probe({ path }: { path: string }) {
    seen[path] = useIsEmptyShape(path);
    return null;
  }
  const scene = new TscnParser().parse(source);
  const root = scene.nodes[0]!;
  await ReactThreeTestRenderer.create(
    <ViewStatusProvider>
      <SceneResourcesProvider internalResources={scene.internalResources}>
        <NodeTree node={root} path={root.name} />
      </SceneResourcesProvider>
      {paths.map((path) => (
        <Probe key={path} path={path} />
      ))}
    </ViewStatusProvider>
  );
  return seen;
}

describe('a CSG node with an empty brush', () => {
  it('frames a point at the origin of a lone root', async () => {
    // `godot --emit-bounds`: position [-0.5,-0.5,-0.5], size [1,4.5,1], the unit box plus (0,4,0).
    const target = await framedTarget(LONE_ROOT_SCENE);

    expect(target.y).toBeCloseTo(1.75, 5);
  });

  it('frames a point at the origin of a contributor', async () => {
    // `godot --emit-bounds`: position [-0.5,-0.5,-0.5], size [8.5,1,1], the unit box plus (8,0,0).
    const target = await framedTarget(CONTRIBUTOR_SCENE);

    expect(target.x).toBeCloseTo(3.75, 5);
  });

  it('frames a point at the origin of an open lone root', async () => {
    // `godot --emit-bounds`: position [-0.5,-0.5,-0.5], size [1,4.5,1], the unit box plus (0,4,0).
    const target = await framedTarget(OPEN_LONE_ROOT_SCENE);

    expect(target.y).toBeCloseTo(1.75, 5);
  });

  it('frames a point at the origin of an open contributor', async () => {
    // `godot --emit-bounds`: position [-0.5,-0.5,-0.5], size [8.5,1,1], the unit box plus (8,0,0).
    const target = await framedTarget(OPEN_CONTRIBUTOR_SCENE);

    expect(target.x).toBeCloseTo(3.75, 5);
  });

  it('draws the box beside an open lone root, and nothing for the open mesh', async () => {
    const renderer = await render(OPEN_LONE_ROOT_SCENE);

    expect(drawnMeshes(renderer.scene)).toHaveLength(1);
  });

  it('warns on an open contributor and not on its closed sibling', async () => {
    const seen = await emptyShapes(OPEN_CONTRIBUTOR_SCENE, ['Root/OpenMesh', 'Root/Box']);

    expect(seen).toEqual({ 'Root/OpenMesh': true, 'Root/Box': false });
  });

  it('warns on a mesh node with no mesh, whose brush is empty (csg_shape.cpp:981)', async () => {
    const seen = await emptyShapes(CONTRIBUTOR_SCENE, ['Root/NoMesh']);

    expect(seen['Root/NoMesh']).toBe(true);
  });

  it('does not warn on a node with no solid whose children fill its brush', async () => {
    const seen = await emptyShapes(NO_MESH_ROOT_WITH_CHILD_SCENE, ['Root', 'Root/Box']);

    expect(seen).toEqual({ Root: false, 'Root/Box': false });
  });

  it('warns on a sphere with one ring, which has no face (csg_shape.cpp:1329)', async () => {
    const seen = await emptyShapes(DEGENERATE_SPHERE_SCENE, ['Root/Sphere']);

    expect(seen['Root/Sphere']).toBe(true);
  });

  it('does not warn on a mesh type the previewer does not build, which Godot draws', async () => {
    const seen = await emptyShapes(TEXT_MESH_SCENE, ['Root/Text']);

    expect(seen['Root/Text']).toBe(false);
  });

  it('warns on an open lone root', async () => {
    const seen = await emptyShapes(OPEN_LONE_ROOT_SCENE, ['Root/OpenMesh']);

    expect(seen['Root/OpenMesh']).toBe(true);
  });

  it('warns on a closed child of an open root, as Godot walks up the parent shapes', async () => {
    const seen = await emptyShapes(OPEN_ROOT_WITH_CHILD_SCENE, ['Root', 'Root/Box']);

    expect(seen).toEqual({ Root: true, 'Root/Box': true });
  });

  it('does not warn on a closed shape', async () => {
    const seen = await emptyShapes(CONTRIBUTOR_SCENE, ['Root', 'Root/Box']);

    expect(seen).toEqual({ Root: false, 'Root/Box': false });
  });
});
