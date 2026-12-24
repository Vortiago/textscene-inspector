import { describe, expect, it, vi } from 'vitest';
import '../r3f/sceneLiveTree.js';
import { openScene, type Scene } from './openScene';
import type { NodeHandle } from './nodeHandle';
import { variant } from './variant';
import { animatedGlb } from '../resources/formats/glb/testing/animatedGlb';
import { nodesGlb } from '../resources/formats/glb/testing/nodesGlb';
import { skinnedRigGlb } from '../resources/formats/glb/testing/skinnedRigGlb';

const transformAt = (x: number, y: number, z: number) => ({
  type: 'Transform3D',
  text: `Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, ${x}, ${y}, ${z})`,
});
const vector3 = (x: number, y: number, z: number) => ({
  type: 'Vector3',
  text: `Vector3(${x}, ${y}, ${z})`,
});

const LIGHTS = {
  point: { type: 'point', intensity: 50, color: [1, 0.5, 0.2], range: 7 },
  directional: { type: 'directional', intensity: 3 },
  spot: { type: 'spot', intensity: 20, range: 12, spot: { innerConeAngle: 0.3, outerConeAngle: 0.6 } },
};
const CAMERAS = {
  perspective: { type: 'perspective', perspective: { yfov: 0.7, znear: 0.1, zfar: 50 } },
  orthographic: { type: 'orthographic', orthographic: { xmag: 2, ymag: 1.5, znear: 0.2, zfar: 30 } },
};

const lightNode = (name: string, light: number) => ({
  name,
  extensions: { KHR_lights_punctual: { light } },
});

const sidecarOf = (params: string) => `[remap]\n\nimporter="scene"\n\n[params]\n\n${params}\n`;

/** The import keeps the scale on the root, and the nodes below it stay as the glTF has them. */
const SCALED_ROOT = sidecarOf('nodes/root_scale=0.5\nnodes/apply_root_scale=false');

/** A node of each kind the importer makes: Body holds one primitive and Pair two. */
const MODEL = nodesGlb(
  [
    { name: 'Body', mesh: 0, translation: [1.5, 0, 0], children: [1] },
    { name: 'Empty', translation: [0, 1, 0] },
    { name: 'Pair', mesh: 1 },
    lightNode('Lamp', 0),
    lightNode('Sun', 1),
    lightNode('Torch', 2),
    { name: 'Eye', camera: 0 },
    { name: 'Flat', camera: 1 },
  ],
  {
    cameras: [CAMERAS.perspective, CAMERAS.orthographic],
    extensionsUsed: ['KHR_lights_punctual'],
    extensions: { KHR_lights_punctual: { lights: [LIGHTS.point, LIGHTS.directional, LIGHTS.spot] } },
  }
);

const source = (headings = '') => `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://model.glb" id="model"]

[node name="Main" type="Node3D"]

[node name="Model" parent="." instance=ExtResource("model")]

${headings}`;

/** The open scene, once the nodes of the glTF stand below its instance. */
async function openWith(model: ArrayBuffer, headings = '', sidecar: string | null = null): Promise<Scene> {
  const scene = openScene({
    source: source(headings),
    provider: {
      loadResource: async (path) => {
        if (path === 'res://model.glb') return model;
        return path === 'res://model.glb.import' ? sidecar : null;
      },
    },
  });
  await vi.waitFor(() => expect(scene.getNodeOrNull('Model')?.getChildren()).not.toHaveLength(0));
  return scene;
}

const namesOf = (nodes: unknown) => (nodes as readonly NodeHandle[]).map((node) => node.name);

// Each class and value is what Godot 4.6.3 instantiates (measured).
describe('a node of an instanced glTF', () => {
  it.each([
    ['Body', 'MeshInstance3D'],
    ['Body/Empty', 'Node3D'],
    ['Pair', 'MeshInstance3D'],
    ['Lamp', 'OmniLight3D'],
    ['Sun', 'DirectionalLight3D'],
    ['Torch', 'SpotLight3D'],
    ['Eye', 'Camera3D'],
  ])('answers get_class of %s with %s', async (path, className) => {
    const scene = await openWith(MODEL);
    expect(await scene.getNode(`Model/${path}`).call('get_class')).toBe(className);
  });
});

const SPOT_VALUES = {
  light_energy: 20,
  spot_range: 12,
  spot_attenuation: 2,
  spot_angle: 34.37747,
  spot_angle_attenuation: 0.3,
};

describe('the import values of a node of an instanced glTF', () => {
  it.each([
    ['Body', 'transform', transformAt(1.5, 0, 0)],
    ['Body/Empty', 'transform', transformAt(0, 1, 0)],
    ['Body/Empty', 'global_position', vector3(1.5, 1, 0)],
    ['Pair', 'transform', transformAt(0, 0, 0)],
  ])('answers %s %s', async (path, property, value) => {
    const scene = await openWith(MODEL);
    expect(await scene.getNode(`Model/${path}`).get(property)).toMatchObject(value);
  });

  it.each([
    ['Lamp', { light_energy: 50, omni_range: 7, omni_attenuation: 2 }],
    ['Sun', { light_energy: 3 }],
    ['Torch', SPOT_VALUES],
    ['Eye', { fov: 40.107044, near: 0.1, far: 50, projection: 0 }],
    ['Flat', { projection: 1, size: 3, near: 0.2, far: 30 }],
  ])('answers the values of %s', async (path, values: Record<string, number>) => {
    const node = (await openWith(MODEL)).getNode(`Model/${path}`);
    for (const [property, value] of Object.entries(values)) {
      expect(await node.get(property), property).toBeCloseTo(value, 5);
    }
  });

  it('answers the colour of a light', async () => {
    const scene = await openWith(MODEL);
    expect(await scene.getNode('Model/Lamp').get('light_color')).toMatchObject({
      type: 'Color',
      text: 'Color(1, 0.735357, 0.48452926, 1)',
    });
  });

  it('answers null for the mesh, which no text of the project holds', async () => {
    expect(await (await openWith(MODEL)).getNode('Model/Body').get('mesh')).toMatchObject({
      type: 'Object',
      text: 'null',
    });
  });
});

describe('an override heading on a node of an instanced glTF', () => {
  it('answers the last heading that writes a property, and the import for the rest', async () => {
    const scene = await openWith(
      MODEL,
      `[node name="Lamp" parent="Model" index="3"]
light_energy = 4.0
omni_range = 9.0

[node name="Lamp" parent="Model" index="3"]
light_energy = 5.0
`
    );
    const lamp = scene.getNode('Model/Lamp');
    expect(await lamp.get('light_energy')).toBe(5);
    expect(await lamp.get('omni_range')).toBe(9);
    expect(await lamp.get('omni_attenuation')).toBe(2);
  });

  it('answers the class default a heading writes, not the import', async () => {
    const heading = `[node name="Body" parent="Model" index="0"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)
`;
    const scene = await openWith(MODEL, heading);
    expect(await scene.getNode('Model/Body').get('transform')).toMatchObject(transformAt(0, 0, 0));
    expect(await scene.getNode('Model/Body/Empty').get('global_position')).toMatchObject(vector3(0, 1, 0));
  });

  it('adds a typed heading below an imported node after its imported children', async () => {
    const scene = await openWith(MODEL, '[node name="Extra" type="Node3D" parent="Model/Body"]\n');
    expect(namesOf(scene.getNode('Model/Body').getChildren())).toEqual(['Empty', 'Extra']);
  });

  it('adds a typed heading below the imported AnimationPlayer', async () => {
    const animated = animatedGlb(nodesGlb([{ name: 'Body', mesh: 0 }]));
    const scene = await openWith(
      animated,
      '[node name="Extra" type="Node3D" parent="Model/AnimationPlayer"]\n'
    );
    expect(namesOf(scene.getNode('Model').getChildren())).toEqual(['Body', 'AnimationPlayer']);
    expect(namesOf(scene.getNode('Model/AnimationPlayer').getChildren())).toEqual(['Extra']);
  });
});

describe('the import options of an instanced glTF', () => {
  it.each([
    [0, 0],
    [1, 1],
    [2, 1],
    [3, 2],
  ])('meshes/light_baking=%d gives each mesh the gi_mode %d', async (baking, giMode) => {
    const scene = await openWith(MODEL, '', sidecarOf(`meshes/light_baking=${baking}`));
    expect(await scene.getNode('Model/Body').get('gi_mode')).toBe(giMode);
    expect(await scene.getNode('Model/Pair').get('gi_mode')).toBe(giMode);
  });

  it.each([
    [true, ['Body', 'AnimationPlayer']],
    [false, ['Body']],
  ])('animation/import=%s decides on the AnimationPlayer', async (isImported, names) => {
    const animated = animatedGlb(nodesGlb([{ name: 'Body', mesh: 0 }]));
    const scene = await openWith(animated, '', sidecarOf(`animation/import=${isImported}`));
    expect(namesOf(scene.getNode('Model').getChildren())).toEqual(names);
  });
});

// Each mask is what Godot 4.6.3 instantiates (measured).
describe('the mesh_instance/layers of an import sidecar', () => {
  const LAYERED = nodesGlb(
    [
      { name: 'Body', mesh: 0, children: [1] },
      { name: 'Head', mesh: 0 },
      { name: 'Empty' },
      { name: 'Hip', children: [5] },
      { name: 'Skin', mesh: 0, skin: 0 },
      { name: 'Sword', mesh: 0 },
    ],
    { skins: [{ joints: [3] }] }
  );
  const openLayered = (nodePath: string, mask: number) =>
    openWith(
      LAYERED,
      '',
      sidecarOf(`_subresources={
"nodes": {
"PATH:${nodePath}": {
"mesh_instance/layers": ${mask}
}
}
}`)
    );

  it.each([
    ['Body', 2, 2],
    ['Body/Head', 6, 6],
    ['Skeleton3D/Skin', -1, 4294967295],
    ['Skeleton3D/Hip/Sword', 4, 4],
  ])('give %s the mask %d', async (path, mask, layers) => {
    const node = (await openLayered(path, mask)).getNode(`Model/${path}`);
    expect(await node.get('layers')).toBe(layers);
  });

  it('leave each other mesh its default', async () => {
    const scene = await openLayered('Body', 2);
    expect(await scene.getNode('Model/Body/Head').get('layers')).toBe(1);
    expect(scene.fileProperties('Model/Body/Head')).toEqual([]);
  });

  it('are no value of the file where they are the class default', async () => {
    expect((await openLayered('Body', 1)).fileProperties('Model/Body')).toEqual([]);
  });

  it('give nothing to a node that is no mesh', async () => {
    expect((await openLayered('Empty', 4)).fileProperties('Model/Empty')).toEqual([]);
  });
});

describe('a primitive of an instanced glTF', () => {
  it('is no child of its mesh node', async () => {
    const pair = (await openWith(MODEL)).getNode('Model/Pair');
    expect(pair.getChildren()).toEqual([]);
  });

  it('is in no answer of find_children', async () => {
    const found = await (
      await openWith(MODEL)
    )
      .getNode('Model')
      .call('find_children', '*', 'MeshInstance3D', true, false);
    expect(namesOf(found)).toEqual(['Body', 'Pair']);
  });
});

describe('the skeleton of an instanced glTF', () => {
  const openRig = () => openWith(skinnedRigGlb([1, 2, 3]));
  const RIG = 'Model/Armature/Skeleton3D';

  it('holds no node for a bone', async () => {
    const scene = await openRig();
    expect(namesOf(scene.getNode(RIG).getChildren())).toEqual(['Body']);
    expect(scene.getNodeOrNull(`${RIG}/Hip`)).toBeNull();
  });

  it('answers its bones', async () => {
    const skeleton = (await openRig()).getNode(RIG);
    expect(await skeleton.call('get_bone_count')).toBe(1);
    expect(await skeleton.get('bones/0/name')).toBe('Hip');
  });

  it('is what the skinned mesh below it names', async () => {
    const body = (await openRig()).getNode(`${RIG}/Body`);
    expect(await body.call('get_class')).toBe('MeshInstance3D');
    expect(await body.get('skeleton')).toMatchObject({ type: 'NodePath', text: 'NodePath("..")' });
    expect(await body.get('transform')).toMatchObject(transformAt(0, 0, 0));
  });
});

describe('a bone attachment of an instanced glTF', () => {
  const HIP = 'Model/Armature/Skeleton3D/Hip';
  const HELD_SWORD = nodesGlb(
    [
      { name: 'Armature', children: [1, 2] },
      { name: 'Hip', translation: [0, 1, 0], children: [3] },
      { name: 'Body', mesh: 0, skin: 0 },
      { name: 'Sword', mesh: 0 },
    ],
    { skins: [{ joints: [1] }] }
  );

  it.each(['', '[node name="Hip" parent="Model/Armature/Skeleton3D"]\noverride_pose = true\n'])(
    'stands at the pose of its bone %s',
    async (heading) => {
      const scene = await openWith(HELD_SWORD, heading);
      expect(await scene.getNode(HIP).get('transform')).toMatchObject(transformAt(0, 1, 0));
      expect(await scene.getNode(`${HIP}/Sword`).get('global_position')).toMatchObject(vector3(0, 1, 0));
    }
  );
});

describe('surface_material_override of an imported mesh', () => {
  const material = `[sub_resource type="StandardMaterial3D" id="mat"]\n\n`;
  const heading = (name: string, lines: string) => `[node name="${name}" parent="Model"]\n${lines}\n`;
  const overridesOf = async (scene: Scene, path: string) =>
    Promise.all(
      [0, 1, 2].map(async (index) => {
        const value = await scene.getNode(path).get(`surface_material_override/${index}`);
        return value && (value as { text: string }).text;
      })
    );

  it('answers the material a heading sets, for each surface of the mesh', async () => {
    const lines = 'surface_material_override/1 = SubResource("mat")';
    const scene = await openWith(MODEL, material + heading('Pair', lines));
    expect(await overridesOf(scene, 'Model/Pair')).toEqual(['null', expect.stringContaining('::mat'), null]);
  });

  it('drops a material past the one surface of the mesh', async () => {
    const lines = 'surface_material_override/1 = SubResource("mat")';
    const scene = await openWith(MODEL, material + heading('Body', lines));
    expect(await overridesOf(scene, 'Model/Body')).toEqual(['null', null, null]);
  });

  it('is listed for an instance whose GLB root is a mesh', async () => {
    const box = nodesGlb(
      [
        { name: 'Box', mesh: 0, children: [1] },
        { name: 'Lid', mesh: 0 },
      ],
      {
        extensionsUsed: ['GODOT_single_root'],
      }
    );
    const scene = await openWith(box, 'surface_material_override/0 = null');
    expect(scene.fileProperties('Model')).toContain('surface_material_override/0');
  });

  it('is listed for the mesh of the import, which no file names', async () => {
    const lines = 'surface_material_override/0 = SubResource("mat")';
    const scene = await openWith(MODEL, material + heading('Body', lines));
    expect(scene.fileProperties('Model/Body')).toContain('surface_material_override/0');
  });

  it('keeps each material once a heading clears the mesh', async () => {
    const lines = 'mesh = null\nsurface_material_override/0 = SubResource("mat")';
    const scene = await openWith(MODEL, material + heading('Body', lines));
    expect(await overridesOf(scene, 'Model/Body')).toEqual([expect.stringContaining('::mat'), null, null]);
  });

  it('keeps a material that a heading sets before a mesh with that surface', async () => {
    const box = `[sub_resource type="BoxMesh" id="box"]\n\n`;
    const lines = 'surface_material_override/0 = SubResource("mat")\nmesh = SubResource("box")';
    const scene = await openWith(MODEL, material + box + heading('Pair', lines));
    expect(await overridesOf(scene, 'Model/Pair')).toEqual([expect.stringContaining('::mat'), null, null]);
  });
});

describe('getGlbParts', () => {
  it('lists the primitives of a mesh with more than one', async () => {
    const pair = (await openWith(MODEL)).getNode('Model/Pair');
    expect(pair.getGlbParts()).toEqual([
      { name: 'mesh_1', type: 'GLBMesh', parts: [] },
      { name: 'mesh_1_1', type: 'GLBMesh', parts: [] },
    ]);
  });

  it('lists the surfaces of a skinned mesh that holds a child, whose node stands apart', async () => {
    const scene = await openWith(skinnedRigGlb([0, 0.5, 0], { bodyChild: true, primitives: 2 }));
    const partsAt = (path: string) => scene.getNode(`Model/Armature/${path}`).getGlbParts().length;
    expect([partsAt('Skeleton3D/Body'), partsAt('Body')]).toEqual([2, 0]);
  });

  it('lists the bones of a skeleton, each below its parent bone', async () => {
    const nodes = [{ name: 'Hip', children: [1] }, { name: 'Knee' }, { name: 'Body', mesh: 0, skin: 0 }];
    const scene = await openWith(nodesGlb(nodes, { skins: [{ joints: [0, 1] }] }));
    expect(scene.getNode('Model/Skeleton3D').getGlbParts()).toEqual([
      { name: 'Hip', type: 'GLBBone', parts: [{ name: 'Knee', type: 'GLBBone', parts: [] }] },
    ]);
  });

  it('lists the primitives of a mesh that is the root of its glTF', async () => {
    const single = { extensionsUsed: ['GODOT_single_root'] };
    const scene = await openWith(
      nodesGlb([{ name: 'Pair', mesh: 1, children: [1] }, { name: 'Leaf' }], single)
    );
    const names = scene
      .getNode('Model')
      .getGlbParts()
      .map(({ name }) => name);
    expect(names).toEqual(['mesh_1', 'mesh_1_1']);
  });

  it('lists nothing for a node, a light or a mesh with one primitive', async () => {
    const scene = await openWith(MODEL);
    for (const path of ['.', 'Model', 'Model/Body', 'Model/Sun', 'Model/Body/Empty'])
      expect(scene.getNode(path).getGlbParts(), path).toEqual([]);
  });

  it('gives a primitive a name that no node beside it has', async () => {
    const scene = await openWith(MODEL, '[node name="mesh_1" type="Node3D" parent="Model/Pair"]\n');
    const names = scene
      .getNode('Model/Pair')
      .getGlbParts()
      .map(({ name }) => name);
    expect(names).toEqual(['mesh_1@1', 'mesh_1_1']);
  });
});

describe('a heading of an outer scene on a node of an instanced glTF', () => {
  const INNER = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://model.glb" id="model"]

[node name="Inner" type="Node3D"]

[node name="Model" parent="." instance=ExtResource("model")]

[node name="Lamp" parent="Model" index="3"]
light_energy = 4.0
omni_range = 9.0

[editable path="Model"]
`;
  const OUTER = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://inner.tscn" id="inner"]

[node name="Main" type="Node3D"]

[node name="Inner" parent="." instance=ExtResource("inner")]

[node name="Lamp" parent="Inner/Model" index="3"]
light_energy = 5.0

[editable path="Inner"]
[editable path="Inner/Model"]
`;
  const files: Record<string, ArrayBuffer | string> = { 'res://model.glb': MODEL, 'res://inner.tscn': INNER };

  it('lays its values over the values of the inner scene and the import', async () => {
    const scene = openScene({
      source: OUTER,
      provider: { loadResource: async (path) => files[path] ?? null },
    });
    await vi.waitFor(() => expect(scene.getNodeOrNull('Inner/Model/Lamp')).not.toBeNull());
    const lamp = scene.getNode('Inner/Model/Lamp');
    expect(await lamp.get('light_energy')).toBe(5);
    expect(await lamp.get('omni_range')).toBe(9);
    expect(await lamp.get('omni_attenuation')).toBe(2);
  });
});

describe('a write on a node of an instanced glTF', () => {
  it('answers the written transform, and the global position below it', async () => {
    const scene = await openWith(MODEL);
    const body = scene.getNode('Model/Body');
    await body.set('position', variant('Vector3(5, 0, 0)'));
    expect(await body.get('transform')).toMatchObject(transformAt(5, 0, 0));
    expect(await scene.getNode('Model/Body/Empty').get('global_position')).toMatchObject(vector3(5, 1, 0));
  });

  it('keeps the import values it does not write', async () => {
    const lamp = (await openWith(MODEL)).getNode('Model/Lamp');
    await lamp.set('light_energy', 2);
    expect(await lamp.get('light_energy')).toBe(2);
    expect(await lamp.get('omni_range')).toBe(7);
  });
});

describe('a relay on a node of an instanced glTF', () => {
  const relay = (lines: string) => `[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 7, 0)
remote_path = NodePath("../Model/Body")
${lines}`;

  it.each([
    ['', 'Transform3D(2, 0, 0, 0, 2, 0, 0, 0, 2, 0, 7, 0)', vector3(0, 9, 0)],
    ['update_scale = false\n', transformAt(0, 7, 0).text, vector3(0, 8, 0)],
    ['update_position = false\n', 'Transform3D(2, 0, 0, 0, 2, 0, 0, 0, 2, 1.5, 0, 0)', vector3(1.5, 2, 0)],
  ])('answers the written transform, and the global position below it, %s', async (lines, text, below) => {
    const scene = await openWith(MODEL, relay(lines));
    expect(await scene.getNode('Model/Body').get('transform')).toMatchObject({ text });
    expect(await scene.getNode('Model/Body/Empty').get('global_position')).toMatchObject(below);
  });

  it('gives the import transform back once the relay names no node', async () => {
    const scene = await openWith(MODEL, relay(''));
    await scene.getNode('Relay').set('remote_path', variant('NodePath("")'));
    expect(await scene.getNode('Model/Body').get('transform')).toMatchObject(transformAt(1.5, 0, 0));
  });
});

describe('the root of an instanced glTF', () => {
  const HALF = 'Transform3D(0.5, 0, 0, 0, 0.5, 0, 0, 0, 0.5, 0, 0, 0)';
  const openScaled = async (headings = '') => {
    return openWith(MODEL, headings, SCALED_ROOT);
  };

  it('answers the scale the import gives it', async () => {
    const scene = await openScaled();
    expect(await scene.getNode('Model').get('transform')).toMatchObject({ text: HALF });
    expect(await scene.getNode('Model/Body').get('global_position')).toMatchObject(vector3(0.75, 0, 0));
    expect(scene.fileProperties('Model')).toEqual(['transform']);
  });

  it('answers the visibility that a single root node of the glTF has', async () => {
    const hidden = nodesGlb(
      [
        { name: 'Top', children: [1], extensions: { KHR_node_visibility: { visible: false } } },
        { name: 'Leaf' },
      ],
      { extensionsUsed: ['GODOT_single_root', 'KHR_node_visibility'] }
    );
    const model = (await openWith(hidden)).getNode('Model');
    expect(await model.get('visible')).toBe(false);
    await model.set('visible', true);
    expect(await model.get('visible')).toBe(true);
  });

  it('answers the transform its heading writes', async () => {
    const heading = `[node name="Model" parent="." instance=ExtResource("model")]\n`;
    const written = `${heading}transform = ${transformAt(0, 3, 0).text}\n`;
    const scene = openScene({
      source: source().replace(heading, written),
      provider: { loadResource: async (path) => (path === 'res://model.glb' ? MODEL : null) },
    });
    await vi.waitFor(() => expect(scene.getNodeOrNull('Model/Body')).not.toBeNull());
    expect(await scene.getNode('Model/Body').get('global_position')).toMatchObject(vector3(1.5, 3, 0));
  });
});

describe('fileProperties of an instanced glTF', () => {
  it('names the values the importer sets on a node', async () => {
    const scene = await openWith(MODEL);
    expect(scene.fileProperties('Model/Body')).toEqual(['transform']);
    expect(scene.fileProperties('Model/Pair')).toEqual([]);
  });

  it('names what a heading adds after them', async () => {
    const scene = await openWith(MODEL, '[node name="Body" parent="Model" index="0"]\nvisible = false\n');
    expect(scene.fileProperties('Model/Body')).toEqual(['transform', 'visible']);
  });
});

describe('a camera of an instanced glTF', () => {
  it('is no camera a view can draw through', async () => {
    const scene = await openWith(MODEL);
    expect([...scene.cameras().keys()]).toEqual([]);
    expect(scene.currentCamera3D(null)).toBeNull();
  });

  it('is not current, and clearing it changes nothing', async () => {
    const eye = (await openWith(MODEL)).getNode('Model/Eye');
    expect(await eye.call('is_current')).toBe(false);
    expect(await eye.get('current')).toBe(false);
    await eye.call('clear_current');
    expect(await eye.set('current', false)).toBe(true);
  });

  it('refuses make_current with the reason', async () => {
    const eye = (await openWith(MODEL)).getNode('Model/Eye');
    await expect(eye.call('make_current')).rejects.toThrow(
      'expected a camera that a view can draw through at Main/Model/Eye, found none'
    );
  });
});
