import type { ResourceProvider } from '../../resources/ResourceProvider';
import { nodesGlb } from '../../resources/formats/glb/testing/nodesGlb';

const EYE_GLB = nodesGlb([{ name: 'Eye', camera: 0 }], {
  cameras: [{ type: 'perspective', perspective: { yfov: 0.7, znear: 0.1 } }],
});

/** Holds `res://eye.glb`, a glTF model with the camera Eye below its root. */
export const EYE_FILE: ResourceProvider = {
  loadResource: async (path) => (path === 'res://eye.glb' ? EYE_GLB : null),
};
