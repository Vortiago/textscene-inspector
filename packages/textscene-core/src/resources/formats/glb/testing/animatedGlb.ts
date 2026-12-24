import { GLB_BIN_CHUNK, gltfJsonText } from '../../../../godot/import/gltf';
import { glbOfChunks, jsonChunk } from './triangleGlb';

const HEADER_BYTES = 12;
const CHUNK_HEADER_BYTES = 8;

/** `glb` with an empty glTF animation, for which Godot adds an AnimationPlayer. A test gives it its clips. */
export function animatedGlb(glb: ArrayBuffer): ArrayBuffer {
  const json = JSON.parse(gltfJsonText(glb)!);
  const jsonBytes = new DataView(glb).getUint32(HEADER_BYTES, true);
  const binary = new Uint8Array(glb, HEADER_BYTES + CHUNK_HEADER_BYTES + jsonBytes + CHUNK_HEADER_BYTES);
  return glbOfChunks([
    jsonChunk({ ...json, animations: [{ channels: [], samplers: [] }] }),
    { type: GLB_BIN_CHUNK, bytes: binary },
  ]);
}
