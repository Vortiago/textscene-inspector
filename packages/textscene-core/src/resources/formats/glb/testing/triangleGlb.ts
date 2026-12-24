import { binChunk, glbOfChunks, jsonChunk } from '../../../../godot/testing/glb.mjs';
export { binChunk, glbOfChunks, jsonChunk, type GlbChunk } from '../../../../godot/testing/glb.mjs';

/** One float32 VEC3 per vertex, and one per instance for the instancing extension. */
const TRIANGLE = [0, 0, 0, 1, 0, 0, 0, 1, 0];
const INSTANCE_OFFSETS = [0, 0, 0, 5, 0, 0, 10, 0, 0];
const INSTANCING = 'EXT_mesh_gpu_instancing';

export interface TriangleGlb {
  extensionsUsed?: string[];
  extensionsRequired?: string[];
  /** Gives the node three instances through EXT_mesh_gpu_instancing, which it lists as used. */
  instanced?: boolean;
  /** The node's own translation. */
  translation?: [number, number, number];
  /** A glTF material definition for the triangle's one primitive. */
  material?: Record<string, unknown>;
  /** Keys laid over the triangle's one primitive, such as its `mode`. */
  primitive?: Record<string, unknown>;
  /** The textures that `material` names, and the images they sample. */
  textures?: Record<string, unknown>[];
  images?: Record<string, unknown>[];
  /** The node's `extras`, which three copies onto `userData`. */
  extras?: Record<string, unknown>;
}

function vec3Accessor(bufferView: number, values: number[]) {
  return { bufferView, componentType: 5126, count: values.length / 3, type: 'VEC3' };
}

/** A file must list every extension it uses, so an instanced node adds its own. */
function usedExtensions(listed: string[] = [], instanced = false): string[] {
  return instanced && !listed.includes(INSTANCING) ? [...listed, INSTANCING] : listed;
}

function gltfJson({
  extensionsUsed,
  extensionsRequired,
  instanced,
  translation,
  material,
  primitive,
  textures,
  images,
  extras,
}: TriangleGlb) {
  const floatBytes = TRIANGLE.length * 4;
  return {
    asset: { version: '2.0' },
    ...(extensionsUsed || instanced ? { extensionsUsed: usedExtensions(extensionsUsed, instanced) } : {}),
    ...(extensionsRequired ? { extensionsRequired } : {}),
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      {
        name: 'Triangle',
        mesh: 0,
        ...(translation ? { translation } : {}),
        ...(extras ? { extras } : {}),
        ...(instanced ? { extensions: { [INSTANCING]: { attributes: { TRANSLATION: 1 } } } } : {}),
      },
    ],
    meshes: [
      { primitives: [{ attributes: { POSITION: 0 }, ...(material ? { material: 0 } : {}), ...primitive }] },
    ],
    ...(material ? { materials: [material] } : {}),
    ...(textures ? { textures } : {}),
    ...(images ? { images } : {}),
    accessors: [
      { ...vec3Accessor(0, TRIANGLE), min: [0, 0, 0], max: [1, 1, 0] },
      vec3Accessor(1, INSTANCE_OFFSETS),
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: floatBytes },
      { buffer: 0, byteOffset: floatBytes, byteLength: floatBytes },
    ],
    buffers: [{ byteLength: floatBytes * 2 }],
  };
}

export function triangleGlb(options: TriangleGlb = {}): ArrayBuffer {
  const positions = new Uint8Array(new Float32Array([...TRIANGLE, ...INSTANCE_OFFSETS]).buffer);
  return glbOfChunks([jsonChunk(gltfJson(options)), binChunk(positions)]);
}
