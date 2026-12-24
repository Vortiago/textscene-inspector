import { describe, expect, it } from 'vitest';
import { gltfImportNames, type GltfImportOptions, parentlessGltfNodes } from './gltfImportNames';

const CURRENT: GltfImportOptions = {
  namingVersion: 2,
  importAsSkeletonBones: false,
  importsAnimations: true,
  fileName: 'robot',
};
const GODOT_4_0: GltfImportOptions = { ...CURRENT, namingVersion: 0 };

function names(json: unknown, options: GltfImportOptions = CURRENT): string[] {
  return gltfImportNames(json, options).nodes.map(({ name }) => name);
}

function isBones(json: unknown, options: GltfImportOptions = CURRENT): boolean[] {
  return gltfImportNames(json, options).nodes.map(({ bone }) => bone !== undefined);
}

describe('gltfImportNames: named nodes', () => {
  it('numbers a repeated name from 2', () => {
    expect(names({ nodes: [{ name: 'Cube' }, { name: 'Cube' }, { name: 'Cube' }] })).toEqual([
      'Cube',
      'Cube2',
      'Cube3',
    ]);
  });

  it('skips a number a node took by name', () => {
    const nodes = [{ name: 'Cube' }, { name: 'Cube3' }, { name: 'Cube' }, { name: 'Cube' }, { name: 'Cube' }];
    expect(names({ nodes })).toEqual(['Cube', 'Cube3', 'Cube2', 'Cube4', 'Cube5']);
  });

  it('replaces each character a node name may not hold', () => {
    expect(names({ nodes: [{ name: 'Cube.001' }, { name: 'a:b@c/d"e%f' }] })).toEqual([
      'Cube_001',
      'a_b_c_d_e_f',
    ]);
  });

  it('numbers a node named Skeleton3D, as the importer reserves that name', () => {
    expect(names({ nodes: [{ name: 'Skeleton3D' }] })).toEqual(['Skeleton3D2']);
  });

  it('numbers a name that clashes once validated', () => {
    expect(names({ nodes: [{ name: 'Cube_001' }, { name: 'Cube.001' }] })).toEqual(['Cube_001', 'Cube_0012']);
  });
});

describe('gltfImportNames: unnamed nodes', () => {
  it('names each by what it holds', () => {
    expect(names({ nodes: [{ mesh: 0 }, { camera: 0 }, {}, { mesh: 1 }] })).toEqual([
      'Mesh',
      'Camera',
      'Node',
      'Mesh2',
    ]);
  });

  it('takes each fallback twice before 4.2, so the first is numbered 2', () => {
    expect(names({ nodes: [{ mesh: 0 }, { camera: 0 }, {}, { mesh: 1 }] }, GODOT_4_0)).toEqual([
      'Mesh2',
      'Camera3D2',
      'Node2',
      'Mesh32',
    ]);
  });
});

describe('gltfImportNames: the scene name', () => {
  it('reserves the scene name before 4.2', () => {
    const json = { scenes: [{ name: 'Robot', nodes: [0] }], nodes: [{ name: 'Robot' }] };
    expect(names(json, GODOT_4_0)).toEqual(['Robot2']);
  });

  it('reserves the file name for a scene named Scene before 4.2', () => {
    const json = { scenes: [{ name: 'Scene', nodes: [0] }], nodes: [{ name: 'robot' }] };
    expect(names(json, GODOT_4_0)).toEqual(['robot2']);
  });

  it('leaves the node names free from 4.2', () => {
    const json = { scenes: [{ name: 'Robot', nodes: [0] }], nodes: [{ name: 'Robot' }] };
    expect(names(json)).toEqual(['Robot']);
  });
});

describe('gltfImportNames: bones', () => {
  /** Arm (0) holds the joints Upper (1) and Lower (2), and the skinned Body (3). */
  const rig = {
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'Arm', children: [1, 3] },
      { name: 'Upper', children: [2] },
      { name: 'Lower' },
      { name: 'Body', mesh: 0, skin: 0 },
    ],
    skins: [{ joints: [1, 2] }],
  };
  /** The joint Hand (0) holds the mesh Sword (1). */
  const sword = {
    nodes: [
      { name: 'Hand', children: [1] },
      { name: 'Sword', mesh: 0 },
    ],
    skins: [{ joints: [0] }],
  };

  it('marks a joint a bone', () => {
    expect(isBones(rig)).toEqual([false, true, true, false]);
  });

  it('names the nodes before the bones, so a bone takes a name a node holds with _2', () => {
    const json = { ...rig, nodes: [...rig.nodes, { name: 'Upper' }] };
    expect(names(json)).toEqual(['Arm', 'Upper_2', 'Lower', 'Body', 'Upper']);
  });

  it('makes a node between two joints a bone', () => {
    const json = {
      nodes: [{ name: 'Hip', children: [1] }, { name: 'Gap', children: [2] }, { name: 'Knee' }],
      skins: [{ joints: [0, 2] }],
    };
    expect(isBones(json)).toEqual([true, true, true]);
  });

  it('keeps a node under a joint a node from 4.5, and makes it a bone before', () => {
    expect(isBones(sword)).toEqual([true, false]);
    expect(isBones(sword, { ...CURRENT, namingVersion: 1 })).toEqual([true, true]);
  });

  it('makes every scene node but a leaf skinned mesh a bone under import_as_skeleton_bones', () => {
    expect(isBones(rig, { ...CURRENT, importAsSkeletonBones: true })).toEqual([true, true, true, false]);
  });

  it('names an unnamed bone bone, numbered from 2 past a node of that name', () => {
    const json = {
      nodes: [{ children: [1] }, { mesh: 0 }, { name: 'bone' }],
      skins: [{ joints: [0] }],
    };
    expect(names(json, { ...CURRENT, namingVersion: 1 })).toEqual(['bone_2', 'bone_3', 'bone']);
  });

  it('gives a bone the validated node name of its BoneAttachment3D', () => {
    const json = {
      ...sword,
      nodes: [
        { name: 'Cube.001', children: [1] },
        { name: 'Blade.001', mesh: 0 },
      ],
    };
    expect(names(json, { ...CURRENT, namingVersion: 1 })).toEqual(['Cube_001', 'Blade_001']);
  });

  it('numbers a repeated bone name across skeletons before 4.5, and within its own from 4.5', () => {
    // L (0) and R (1) each hold a joint Head of its own skin.
    const json = {
      nodes: [
        { name: 'L', children: [2] },
        { name: 'R', children: [3] },
        { name: 'Head', mesh: 0 },
        { name: 'Head', mesh: 1 },
      ],
      skins: [{ joints: [2] }, { joints: [3] }],
    };
    expect(names(json, { ...CURRENT, namingVersion: 1 })).toEqual(['L', 'R', 'Head', 'Head_2']);
    expect(names(json)).toEqual(['L', 'R', 'Head', 'Head']);
  });

  it('numbers a bone past the name its mesh import takes, which no node holds', () => {
    const json = {
      scenes: [{ nodes: [0] }],
      nodes: [{ name: 'robot_Blade', mesh: 0 }],
      meshes: [{ name: 'Blade' }],
      skins: [{ joints: [0] }],
    };
    expect(names(json)).toEqual(['robot_Blade_2']);
  });

  it('numbers a repeated bone name in the order the skeleton adds its bones', () => {
    const json = {
      nodes: [
        { name: 'Hand', children: [1] },
        { name: 'Hand', mesh: 0 },
        { name: 'Other', mesh: 1 },
      ],
      skins: [{ joints: [0] }],
    };
    expect(names(json, { ...CURRENT, namingVersion: 1 })).toEqual(['Hand', 'Hand_2', 'Other']);
    expect(names(json, { ...CURRENT, importAsSkeletonBones: true })).toEqual(['Hand', 'Hand_2', 'Other']);
    expect(names(json)).toEqual(['Hand_2', 'Hand', 'Other']);
  });
});

describe('gltfImportNames: the AnimationPlayer', () => {
  const clip = { name: 'idle', channels: [], samplers: [] };
  const scenePaths = (animations: unknown[], options: GltfImportOptions) => {
    const json = { scenes: [{ nodes: [0] }], nodes: [{ name: 'Arm' }], animations };
    return gltfImportNames(json, options).scene.map(({ path }) => path);
  };

  it('closes the scene of a file with a clip', () => {
    expect(scenePaths([clip], CURRENT)).toEqual(['Arm', 'AnimationPlayer']);
  });

  it('is left out where the options import no animations', () => {
    expect(scenePaths([clip], { ...CURRENT, importsAnimations: false })).toEqual(['Arm']);
  });

  it('is left out where the importer skips each animation', () => {
    expect(scenePaths([{ name: 'idle' }], CURRENT)).toEqual(['Arm']);
  });
});

describe('gltfImportNames: the visibility of the root', () => {
  const hidden = { name: 'Lamp', extensions: { KHR_node_visibility: { visible: false } } };
  const isRootVisible = (json: object) =>
    gltfImportNames({ scenes: [{ nodes: [0] }], ...json }, CURRENT).isRootVisible;

  it('is that of node 0 in a GODOT_single_root file', () => {
    expect(isRootVisible({ nodes: [hidden], extensionsUsed: ['GODOT_single_root'] })).toBe(false);
  });

  it('is on in a GODOT_single_root file that hides another node', () => {
    const nodes = [{ name: 'Room', children: [1] }, hidden];
    expect(isRootVisible({ nodes, extensionsUsed: ['GODOT_single_root'] })).toBe(true);
  });

  it('is on in a file whose root is no glTF node', () => {
    expect(isRootVisible({ nodes: [hidden] })).toBe(true);
  });
});

describe('gltfImportNames: the content classes', () => {
  const contentClasses = (json: object) =>
    Object.fromEntries(
      gltfImportNames({ scenes: [{ nodes: [0] }], meshes: [{}], ...json }, CURRENT).contentClasses
    );

  it('name the one content the importer builds for a node', () => {
    const cameras = [{ type: 'perspective' }];
    expect(contentClasses({ nodes: [{ mesh: 0, camera: 0 }], cameras })).toEqual({ 0: 'MeshInstance3D' });
  });

  it('hold the root of a GODOT_single_root file', () => {
    expect(contentClasses({ nodes: [{ mesh: 0 }], extensionsUsed: ['GODOT_single_root'] })).toEqual({
      0: 'MeshInstance3D',
    });
  });

  it('leave out a skinned mesh whose skeleton the loaded scene leaves out', () => {
    expect(contentClasses({ nodes: [{ mesh: 0, skin: 0 }, {}], skins: [{ joints: [1] }] })).toEqual({});
  });
});

describe('gltfImportNames: the lists of the document', () => {
  const lights = { KHR_lights_punctual: { light: 0 } };

  /** How often the import of `nodeCount` nodes of each content reads the key `list` of the document. */
  function readsOf(list: 'meshes' | 'cameras' | 'extensions', nodeCount: number): number {
    const contents = [{ mesh: 0 }, { camera: 0 }, { extensions: lights }];
    const json = {
      nodes: contents.flatMap((content) => Array.from({ length: nodeCount }, () => content)),
      meshes: [{}],
      cameras: [{ type: 'perspective' }],
      extensions: { KHR_lights_punctual: { lights: [{ type: 'point' }] } },
    };
    const value = json[list];
    let reads = 0;
    Object.defineProperty(json, list, { get: () => (reads++, value) });
    gltfImportNames(json, CURRENT);
    return reads;
  }

  it.each(['meshes', 'cameras', 'extensions'] as const)(
    'reads %s as often for one node as for ten',
    (list) => {
      expect(readsOf(list, 1)).toBeGreaterThan(0);
      expect(readsOf(list, 10)).toBe(readsOf(list, 1));
    }
  );
});

describe('gltfImportNames: malformed documents', () => {
  it('gives no names for a document that is not an object', () => {
    expect(names([{ name: 'Cube' }])).toEqual([]);
  });

  it('names an entry that is not an object as an empty node', () => {
    expect(names({ nodes: ['Cube', { name: 'Cube' }] })).toEqual(['Node', 'Cube']);
  });

  it('ignores a child index past the last node', () => {
    expect(names({ nodes: [{ name: 'Root', children: [5] }] })).toEqual(['Root']);
  });
});

describe('gltfImportNames: meshes', () => {
  const scene = { scenes: [{ name: 'Scene', nodes: [0] }], scene: 0 };

  it("names a mesh after the file and the glTF mesh, as godot_ball's sidecar keys it", () => {
    const json = {
      ...scene,
      nodes: [{ name: 'OBJ_GodotBall', mesh: 0 }],
      meshes: [{ name: 'MSH_GodotBall' }],
    };

    expect(gltfImportNames(json, { ...CURRENT, fileName: 'godot_ball' }).meshes).toEqual([
      'godot_ball_MSH_GodotBall',
    ]);
  });

  it('numbers a mesh name a node already took', () => {
    const json = { ...scene, nodes: [{ name: 'robot_Arm', mesh: 0 }], meshes: [{ name: 'Arm' }] };

    expect(gltfImportNames(json, CURRENT).meshes).toEqual(['robot_Arm2']);
  });

  it('names an unnamed mesh mesh (edge case)', () => {
    expect(gltfImportNames({ ...scene, nodes: [], meshes: [{}] }, CURRENT).meshes).toEqual(['robot_mesh']);
  });
});

describe('gltfImportNames: animations', () => {
  const animation = (name?: string, extra: object = {}) => ({
    ...(name === undefined ? {} : { name }),
    channels: [],
    samplers: [],
    ...extra,
  });
  const animationNames = (animations: unknown[]) =>
    gltfImportNames({ animations }, CURRENT).animations.map((entry) => entry?.name);

  it.each([
    ['idle_root.001', 'idle_root_001'],
    ['a:b', 'a_b'],
    ['a/b', 'a_b'],
    ['a,b', 'a_b'],
    ['a[b', 'a_b'],
  ])('replaces the characters of %s that an animation name cannot carry', (name, stored) => {
    expect(animationNames([animation(name)])).toEqual([stored]);
  });

  it('numbers a repeated name from 2, with no separator', () => {
    expect(animationNames([animation('walk'), animation('walk'), animation('walk')])).toEqual([
      'walk',
      'walk2',
      'walk3',
    ]);
  });

  it.each(['Walk_Loop', 'loopWalk', 'run-cycle', 'CycleRun'])(
    'loops %s, which begins or ends with loop or cycle',
    (name) => {
      expect(gltfImportNames({ animations: [animation(name)] }, CURRENT).animations[0]?.loops).toBe(true);
    }
  );

  it('does not loop a name that only contains loop', () => {
    expect(gltfImportNames({ animations: [animation('a_loop_b')] }, CURRENT).animations[0]?.loops).toBe(
      false
    );
  });

  it('reads the loop word in the name the glTF wrote, before the replacement', () => {
    const [entry] = gltfImportNames({ animations: [animation('loop.001')] }, CURRENT).animations;
    expect(entry).toEqual({ name: 'loop_001', loops: true });
  });

  it('keeps generated names distinct even when explicit names follow them', () => {
    expect(
      animationNames([animation(), animation(''), animation('Animation'), animation('Animation2')])
    ).toEqual(['Animation3', 'Animation4', 'Animation', 'Animation2']);
  });

  it('skips animations missing channels or samplers', () => {
    const noChannels = { name: 'a', samplers: [] };
    const noSamplers = { name: 'b', channels: [] };
    expect(gltfImportNames({ animations: [noChannels, noSamplers] }, CURRENT).animations).toEqual([
      null,
      null,
    ]);
  });

  it('names none for a document with no animations', () => {
    expect(gltfImportNames({ nodes: [] }, CURRENT).animations).toEqual([]);
  });
});

describe('parentlessGltfNodes', () => {
  it('lists each node with no parent, in the loaded scene or not', () => {
    const json = { scenes: [{ nodes: [2] }], nodes: [{ children: [1] }, {}, {}] };
    expect(parentlessGltfNodes(json)).toEqual([0, 2]);
  });

  it('lists none for a document with no nodes', () => {
    expect(parentlessGltfNodes({})).toEqual([]);
  });

  it('ignores a child that the document does not have (edge case)', () => {
    expect(parentlessGltfNodes({ nodes: [{ children: [5] }] })).toEqual([0]);
  });
});
