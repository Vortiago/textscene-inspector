const TRIANGLE = new Uint8Array(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer);
const PRIMITIVE = { attributes: { POSITION: 0 } };

const encoded = (gltf: object) => new TextEncoder().encode(JSON.stringify(gltf)).buffer;

const GLTF = {
  asset: { version: '2.0' },
  scene: 0,
  scenes: [{ nodes: [0, 1] }],
  nodes: [
    { name: 'Pair', mesh: 0 },
    { name: 'Eye', camera: 0 },
  ],
  meshes: [{ name: 'Halves', primitives: [PRIMITIVE, PRIMITIVE] }],
  cameras: [{ type: 'perspective', perspective: { yfov: 0.7, znear: 0.1, zfar: 50 } }],
  accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
  bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: TRIANGLE.byteLength }],
  buffers: [
    {
      byteLength: TRIANGLE.byteLength,
      uri: `data:application/octet-stream;base64,${btoa(String.fromCharCode(...TRIANGLE))}`,
    },
  ],
};

/** The bytes of a glTF of the mesh node Pair, whose mesh has two primitives, and the camera Eye. */
export const PAIR_AND_EYE_GLTF = encoded(GLTF);

/** The bytes of a glTF whose root is the mesh node Pair, of two primitives, with the child Tip. */
export const PAIR_ROOT_GLTF = encoded({
  ...GLTF,
  extensionsUsed: ['GODOT_single_root'],
  scenes: [{ nodes: [0] }],
  nodes: [{ name: 'Pair', mesh: 0, children: [1] }, { name: 'Tip' }],
});
