import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileBytes } from '@textscene/dev-kit';
import { expect, it } from 'vitest';
import { repoRoot } from '../../../../parser/testing/parserKit';
import { TscnParser } from '../../../../parser/TscnParser';
import { importGltfNaming, parseImportFile } from '../../../../parser/importParser';
import { createGLBMesh } from '../../../../resources/formats/glb/glbProcessing';
import { NO_SIDECAR } from '../../../../resources/formats/glb/testing/noSidecar';
import { synthesiseGLBScene } from '../../../../resources/processors/createSceneProcessor';
import { liveTreeOf } from '../../../../r3f/liveSceneTree';
import { contextOver, runPass } from '../../../../r3f/liveSceneTree.testkit';
import { liveNodePatches } from '../../../../r3f/liveNodePatches';
import { liveGlobalTransform3D } from '../../../../r3f/liveGlobalTransform';
import { poseTree } from '../../../../r3f/internal/glb-scene-root/glbPoseTree';
import { multiplyTransform3D } from '../../../../godot/math/transform3d';
import { seatPhysicalBones } from './physicalBoneSeats';
import './index';
import '../../../3d/skeleton3d/index';
import '../../../3d/skeleton/physicalbonesimulator3d/index';
import '../../../3d/skeleton/physicalbonesimulator3d/index.r3f';

const characters = join(repoRoot(), 'scenes/demos/3d/ragdoll_physics/characters');
const glbPath = 'res://characters/mannequiny.glb';
const simulator = 'Mannequiny/root/root_001/Skeleton3D/PhysicalBoneSimulator3D';

it('seats the ragdoll thigh_l at the global transform Godot gives it', async () => {
  const main = new TscnParser().parse(readFileSync(join(characters, 'mannequiny_ragdoll.tscn'), 'utf8'));
  const sidecar = parseImportFile(readFileSync(join(characters, 'mannequiny.glb.import'), 'utf8'));
  const glb = await createGLBMesh(fileBytes(join(characters, 'mannequiny.glb')), {
    ...NO_SIDECAR,
    naming: { ...importGltfNaming(sidecar), fileName: 'mannequiny' },
  });
  const tree = liveTreeOf(
    main.nodes,
    contextOver(main, { [glbPath]: synthesiseGLBScene(glbPath) }, { [glbPath]: glb })
  );

  const seat = runPass(seatPhysicalBones, tree).get(`${simulator}/Physical Bone thigh_l`)!;
  const parent = liveGlobalTransform3D(poseTree(tree), simulator, runPass(liveNodePatches, tree))!;
  const global = multiplyTransform3D(parent, seat.localUnder(null));

  // Godot 4.6.3 runs mannequiny_ragdoll.tscn headless, with its script removed, one frame after entry.
  const rows = [
    [0.115132, 0.987564, -0.107063],
    [-0.129402, 0.121772, 0.984087],
    [0.984886, -0.099446, 0.141813],
  ];
  const read = (v: { x: number; y: number; z: number }) => [v.x, v.y, v.z];
  [global.basis_x, global.basis_y, global.basis_z].forEach((row, i) =>
    read(row).forEach((value, j) => expect(value).toBeCloseTo(rows[i]![j]!, 5))
  );
  read(global.origin).forEach((value, i) => expect(value).toBeCloseTo([0.111954, 0.74422, 0.195756][i]!, 5));
});
