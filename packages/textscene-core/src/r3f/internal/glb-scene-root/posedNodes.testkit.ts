import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { rigScene } from './rigScene.testkit';

const QUARTER_TURN_ABOUT_Y = [0, Math.SQRT1_2, 0, Math.SQRT1_2];

/** Without joints: `Body` at x 5, `Part` at x 1 and `Turned`, a quarter turn about Y at scale 2. */
const POSED_NODES = nodesGlb([
  { name: 'Body', mesh: 0, translation: [5, 0, 0] },
  { name: 'Part', translation: [1, 0, 0] },
  { name: 'Turned', translation: [1, 2, 3], rotation: QUARTER_TURN_ABOUT_Y, scale: [2, 2, 2] },
]);

/** The live tree of a scene with {@link POSED_NODES} at `Root/Model` and the headings of `text`. */
export async function posedNodesTree(text: string) {
  return (await rigScene(text, await createGLBMesh(POSED_NODES, NO_SIDECAR))).tree;
}
