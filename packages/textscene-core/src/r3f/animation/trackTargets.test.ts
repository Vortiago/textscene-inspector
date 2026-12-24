import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { AnimationClip, NumberKeyframeTrack, VectorKeyframeTrack } from 'three';
import * as logger from '@textscene/utils/logger';
import {
  bindJointTracks,
  bindClip,
  bindNamedTracks,
  isJointProperty,
  splitTrackName,
  trackTargetFinder,
  trackTargetPaths,
} from './trackTargets';
import { declaredTracks, publishDeclaredPose } from './declaredPose';
import { tagAsLoadedGlb } from '../../resources/formats/glb/testing/loadedGlbTags';
import { createGLBMesh } from '../../resources/formats/glb/glbProcessing';
import { RIG_GLB } from '../../resources/formats/glb/testing/rigGlb';
import { NO_SIDECAR } from '../../resources/formats/glb/testing/noSidecar';
import { GlbRegistry } from '../internal/glb-scene-root/glbRegistry';
import { flattenGlbObjects, glbRows } from '../internal/glb-scene-root/glbHierarchy';
import { addBoneRig } from '../internal/glb-scene-root/glbGraph.testkit';

/** The dispatcher's shape: an unnamed wrapper registered by path, around the node's named group. */
function mountNode(parent: THREE.Object3D, name: string): { wrapper: THREE.Object3D; group: THREE.Object3D } {
  const wrapper = new THREE.Group();
  const group = new THREE.Group();
  group.name = name;
  wrapper.add(group);
  parent.add(wrapper);
  return { wrapper, group };
}

/** A mounted glTF of the node Armature, the joint Hip below it and the mesh Sword on the joint. */
function mountRobot(): {
  robot: ReturnType<typeof mountNode>;
  armature: THREE.Object3D;
  sword: THREE.Object3D;
} {
  const robot = mountNode(new THREE.Scene(), 'Robot');
  const { armature, sword } = addBoneRig(robot.group);
  return { robot, armature, sword };
}

function mountedFinder(robot: ReturnType<typeof mountNode>, glb = robot.group) {
  const registry = new GlbRegistry();
  const entries = flattenGlbObjects(glb);
  const rows = glbRows(entries);
  registry.register('Root/Robot', rows);
  const objects = new Map([['Root/Robot', robot.wrapper]]);
  return trackTargetFinder(objects, registry);
}

describe('trackTargetFinder', () => {
  it('finds the named group inside the wrapper the path registers', () => {
    const scene = new THREE.Scene();
    const arm = mountNode(scene, 'Arm');
    const objects = new Map([['Root/Right/Arm', arm.wrapper]]);
    expect(trackTargetFinder(objects)('Root/Right/Arm')).toBe(arm.group);
  });

  it('tells two same-named nodes apart by their paths', () => {
    const scene = new THREE.Scene();
    const left = mountNode(scene, 'Arm');
    const right = mountNode(scene, 'Arm');
    const objects = new Map([
      ['Root/Left/Arm', left.wrapper],
      ['Root/Right/Arm', right.wrapper],
    ]);
    expect(trackTargetFinder(objects)('Root/Right/Arm')).toBe(right.group);
  });

  it('prefers the node’s own group to a same-named descendant', () => {
    const scene = new THREE.Scene();
    const outer = mountNode(scene, 'Arm');
    mountNode(outer.group, 'Arm');
    expect(trackTargetFinder(new Map([['Root/Arm', outer.wrapper]]))('Root/Arm')).toBe(outer.group);
  });

  it('walks one name for each segment into content no path registers, where it holds no glTF', () => {
    const scene = new THREE.Scene();
    const root = mountNode(scene, 'Scene');
    const child = mountNode(root.group, 'Child');
    const sub = mountNode(child.group, 'Sub');
    expect(trackTargetFinder(new Map([['Scene', root.wrapper]]))('Scene/Child/Sub')).toBe(sub.group);
  });

  it('walks into a glTF by the paths Godot’s importer gives its nodes', () => {
    const { robot, armature, sword } = mountRobot();
    const find = mountedFinder(robot);
    expect(find('Root/Robot/Armature')).toBe(armature);
    expect(find('Root/Robot/Armature/Skeleton3D/Hip/Sword')).toBe(sword);
  });

  describe('on an imported rig', () => {
    async function findInImportedRig() {
      const glb = await createGLBMesh(RIG_GLB, NO_SIDECAR);
      const robot = mountNode(new THREE.Scene(), 'Robot');
      robot.group.add(glb);
      return { glb, find: mountedFinder(robot, glb) };
    }

    it('drops a transform on a bone row with a warning', async () => {
      const { glb, find } = await findInImportedRig();
      const bone = glbRows(flattenGlbObjects(glb)).find((row) => row.kind === 'bone')!;
      const path = 'Root/Robot/' + bone.path;
      const target = find(path);
      expect(target).toBeNull();
      const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
      const clip = new AnimationClip('bend', 1, [
        new VectorKeyframeTrack(path + '.position', [0], [0, 0, 0]),
      ]);
      expect(bindClip(clip, new Map(target ? [[path, target]] : [])).tracks).toEqual([]);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(path));
      warn.mockRestore();
    });

    it('finds the group of a Skeleton3D, which holds the transform of the node', async () => {
      const { find } = await findInImportedRig();

      const skeleton = find('Root/Robot/Armature/Skeleton3D');

      expect(skeleton?.children.map((child) => child.name)).toEqual(['Hip']);
    });

    it('finds nothing for a BoneAttachment3D, which takes the pose of its bone', async () => {
      const { find } = await findInImportedRig();

      expect(find('Root/Robot/Armature/Skeleton3D/Hip')).toBeNull();
    });
  });

  it('finds nothing in a glTF for a path the importer builds no node at', () => {
    const { robot } = mountRobot();
    expect(mountedFinder(robot)('Root/Robot/Armature/Hip/Sword')).toBeNull();
  });

  it('walks into unregistered content only below a typed scene child inside a GLB', () => {
    const { robot, armature } = mountRobot();
    const rig = 'Root/Robot/Armature';
    const registry = new GlbRegistry();
    registry.register('Root/Robot', glbRows(flattenGlbObjects(robot.group)));
    const child = mountNode(armature, 'Child');
    const unregistered = mountNode(child.group, 'Tip');
    mountNode(armature, 'Tip');
    const find = trackTargetFinder(
      new Map([
        [rig, armature],
        [rig + '/Child', child.wrapper],
      ]),
      registry
    );
    expect(find(rig + '/Child/Tip')).toBe(unregistered.group);
    expect(find(rig + '/Tip')).toBeNull();
  });

  it('walks into a glTF scene by the names Godot’s importer gives its nodes', () => {
    const scene = new THREE.Scene();
    const model = mountNode(scene, 'Model');
    const cube = new THREE.Object3D();
    cube.name = 'Cube001';
    model.group.add(cube);
    tagAsLoadedGlb(model.group, { gltfNames: { Cube001: 'Cube.001' } });
    const objects = new Map([['Root/Model', model.wrapper]]);
    expect(trackTargetFinder(objects)('Root/Model/Cube_001')).toBe(cube);
  });

  it('finds nothing for a path whose ancestor does not exist', () => {
    const scene = new THREE.Scene();
    const arm = mountNode(scene, 'Arm');
    const objects = new Map([['Root/Right/Arm', arm.wrapper]]);
    expect(trackTargetFinder(objects)('Root/Nope/Arm')).toBeNull();
  });

  it('never walks into another node’s subtree for a node that is not mounted', () => {
    const scene = new THREE.Scene();
    const root = mountNode(scene, 'Scene');
    const other = mountNode(root.group, 'Other');
    const deeper = mountNode(other.group, 'Sprite');
    const objects = new Map([
      ['Root', root.wrapper],
      ['Root/Other', other.wrapper],
      ['Root/Other/Sprite', deeper.wrapper],
    ]);
    expect(trackTargetFinder(objects)('Root/Sprite')).toBeNull();
  });

  it('finds nothing for a path no registered prefix covers', () => {
    expect(trackTargetFinder(new Map())('Root/Arm')).toBeNull();
  });
});

describe('trackTargetPaths', () => {
  it('selects only glTF joint transform tracks across clips', () => {
    const move = new AnimationClip('move', 1, [
      new VectorKeyframeTrack('Hip.position', [0], [0, 0, 0]),
      new NumberKeyframeTrack('Body.morphTargetInfluences[0]', [0], [1]),
      new VectorKeyframeTrack('Arm.scale', [0], [1, 1, 1]),
    ]);
    const turn = new AnimationClip('turn', 1, [
      new THREE.QuaternionKeyframeTrack('Head.quaternion', [0], [0, 0, 0, 1]),
    ]);
    expect(trackTargetPaths([move, turn], isJointProperty)).toEqual(['Hip', 'Arm', 'Head']);
    expect(trackTargetPaths([new AnimationClip('empty', 1, [])], isJointProperty)).toEqual([]);
    expect(trackTargetPaths([], isJointProperty)).toEqual([]);
  });

  it('lists each scene path a clip’s tracks name, once', () => {
    const clip = new AnimationClip('a', 1, [
      new NumberKeyframeTrack('Root/A.rotation[x]', [0], [0]),
      new NumberKeyframeTrack('Root/A.rotation[y]', [0], [0]),
      new VectorKeyframeTrack('Root/B.position', [0], [0, 0, 0]),
    ]);
    expect(trackTargetPaths([clip])).toEqual(['Root/A', 'Root/B']);
  });
});

describe('bindClip', () => {
  it('keeps a mesh track local under the joint Godot makes of the mesh', () => {
    const { robot, sword } = mountRobot();
    sword.position.set(1.5, 0.5, 0);
    tagAsLoadedGlb(robot.group, { namingVersion: 1 });
    const clip = new AnimationClip('lift', 1, [
      new VectorKeyframeTrack(
        'Root/Robot/Armature/Skeleton3D/Sword/Sword.position',
        [0, 1],
        [0, 0, 0, 0, 1.5, 0]
      ),
    ]);
    const find = mountedFinder(robot);

    const bound = bindClip(
      clip,
      new Map([
        ['Root/Robot/Armature/Skeleton3D/Sword/Sword', find('Root/Robot/Armature/Skeleton3D/Sword/Sword')!],
      ])
    );

    expect(Array.from(bound.tracks[0]!.values)).toEqual([0, 0, 0, 0, 1.5, 0]);
  });

  it('renames each track to its target’s uuid, which PropertyBinding matches exactly', () => {
    const target = new THREE.Object3D();
    const clip = new AnimationClip('slide', 1, [
      new VectorKeyframeTrack('Root/A.position', [0, 1], [0, 0, 0, 1, 0, 0]),
    ]);
    const bound = bindClip(clip, new Map([['Root/A', target]]));
    expect(bound.tracks.map((t) => t.name)).toEqual([`${target.uuid}.position`]);
  });

  it('keeps the clip’s name and duration', () => {
    const clip = new AnimationClip('slide', 2.5, []);
    const bound = bindClip(clip, new Map());
    expect([bound.name, bound.duration]).toEqual(['slide', 2.5]);
  });

  it('drops a track whose target is not in the scene, with a warning, and keeps its siblings', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const target = new THREE.Object3D();
    const clip = new AnimationClip('a', 1, [
      new VectorKeyframeTrack('Root/Gone.position', [0], [0, 0, 0]),
      new VectorKeyframeTrack('Root/A.position', [0], [0, 0, 0]),
    ]);
    const bound = bindClip(clip, new Map([['Root/A', target]]));
    expect(bound.tracks.map((t) => t.name)).toEqual([`${target.uuid}.position`]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Root/Gone'));
    warn.mockRestore();
  });

  it('drives the exact target through a mixer rooted above it', () => {
    const scene = new THREE.Scene();
    const left = mountNode(scene, 'Arm');
    const right = mountNode(scene, 'Arm');
    const clip = new AnimationClip('reach', 1, [
      new VectorKeyframeTrack('Root/Right/Arm.position', [0, 1], [5, 0, 0, 5, 0, 0]),
    ]);
    const bound = bindClip(clip, new Map([['Root/Right/Arm', right.group]]));
    const mixer = new THREE.AnimationMixer(scene);
    mixer.clipAction(bound).play();
    mixer.update(0.5);
    expect([left.group.position.x, right.group.position.x]).toEqual([0, 5]);
  });
});

describe('splitTrackName', () => {
  it('splits at the first dot, since a node name holds none', () => {
    expect(splitTrackName('Root/Arm.rotation[x]')).toEqual({ path: 'Root/Arm', property: '.rotation[x]' });
  });
});

describe('bindJointTracks', () => {
  const joint = new THREE.Bone();
  const targets = new Map([['Sword', joint]]);
  it('binds the joint transform and preserves imported clip settings', () => {
    const track = new THREE.VectorKeyframeTrack('Sword.scale', [0], [1, 2, 3], THREE.InterpolateDiscrete);
    const clip = new THREE.AnimationClip('lift', 1, [track]);
    clip.userData.loop = 1;
    const bound = bindJointTracks(clip, targets);
    expect(bound.tracks[0]!.name).toBe(joint.uuid + '.scale');
    expect(bound.tracks[0]!.getInterpolation()).toBe(THREE.InterpolateDiscrete);
    expect(bound.userData).toEqual(clip.userData);
    expect(track.name).toBe('Sword.scale');
  });
  it('keeps a morph track on the mesh', () => {
    const track = new THREE.NumberKeyframeTrack('Sword.morphTargetInfluences', [0], [1]);
    expect(bindJointTracks(new THREE.AnimationClip('raise', 1, [track]), targets).tracks[0]).toBe(track);
  });
  it('drops the transform and keeps the morph track of a skinned mesh', () => {
    const position = new THREE.VectorKeyframeTrack('Body.position', [0], [1, 2, 3]);
    const morph = new THREE.NumberKeyframeTrack('Body.morphTargetInfluences', [0], [1]);
    const clip = new THREE.AnimationClip('lift', 1, [position, morph]);
    expect(bindJointTracks(clip, new Map([['Body', 'skip']])).tracks).toEqual([morph]);
  });
  it('keeps the binding of an unrelated track', () => {
    const track = new THREE.VectorKeyframeTrack('Other.position', [0], [1, 2, 3]);
    expect(bindJointTracks(new THREE.AnimationClip('lift', 1, [track]), targets).tracks[0]).toBe(track);
  });
});

describe('bindNamedTracks', () => {
  const thing = new THREE.Mesh();
  const objectOf = (name: string) => (name === 'Thing' ? thing : undefined);
  const morph = new THREE.NumberKeyframeTrack('Thing.morphTargetInfluences', [0], [1]);

  it('binds a track of each kind to the object its name gives', () => {
    const position = new THREE.VectorKeyframeTrack('Thing.position', [0], [1, 2, 3]);
    const bound = bindNamedTracks(new THREE.AnimationClip('move', 1, [position, morph]), objectOf);
    expect(bound.tracks.map(({ name }) => name)).toEqual([
      `${thing.uuid}.position`,
      `${thing.uuid}.morphTargetInfluences`,
    ]);
  });

  it('keeps a track whose name gives no object', () => {
    const track = new THREE.VectorKeyframeTrack('Other.position', [0], [1, 2, 3]);
    expect(bindNamedTracks(new THREE.AnimationClip('move', 1, [track]), objectOf).tracks[0]).toBe(track);
  });

  it('keeps what an earlier binding declared, with its sampler (edge case)', () => {
    const joint = new THREE.Bone();
    const sampler = { write: () => {}, advanceHeld: () => {} };
    const lift = new THREE.VectorKeyframeTrack('Arm.position', [0], [1, 2, 3]);
    const earlier = bindJointTracks(
      new THREE.AnimationClip('lift', 1, [lift, morph]),
      new Map([['Arm', joint]]),
      sampler
    );
    expect(declaredTracks.get(bindNamedTracks(earlier, objectOf))).toEqual({
      tracks: new Map([[joint, new Set(['.position'])]]),
      afterMix: sampler,
    });
  });

  it('declares no morph track, which leaves the basis of its mesh to the file (edge case)', () => {
    const mesh = new THREE.Mesh();
    publishDeclaredPose(mesh, () => {});
    const position = new THREE.VectorKeyframeTrack('Thing.position', [0], [1, 2, 3]);
    const bound = bindNamedTracks(new THREE.AnimationClip('move', 1, [position, morph]), () => mesh);
    expect(declaredTracks.get(bound)?.tracks).toEqual(new Map([[mesh, new Set(['.position'])]]));
  });
});
