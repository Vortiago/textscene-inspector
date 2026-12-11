import { Buffer } from 'node:buffer';
import { GLB_BIN_CHUNK, GLB_JSON_CHUNK, GLB_MAGIC } from '../import/gltf.ts';

/** A chunk body padded to four bytes with `pad`, as the GLB container requires. */
function padded(bytes, pad) {
  const out = new Uint8Array(Math.ceil(bytes.length / 4) * 4).fill(pad);
  out.set(bytes);
  return out;
}

/** A JSON chunk holding `json`, padded with spaces as the container requires. */
export function jsonChunk(json) {
  return { type: GLB_JSON_CHUNK, bytes: padded(Buffer.from(JSON.stringify(json)), 0x20) };
}

/** A BIN chunk holding `bytes`, padded with zeros. */
export function binChunk(bytes) {
  return { type: GLB_BIN_CHUNK, bytes: padded(bytes, 0) };
}

/**
 * Packs chunks in the given order, including invalid orders for refusal tests.
 * @canonical Pack chunks into a binary glTF fixture
 */
export function glbOfChunks(chunks) {
  const total = chunks.reduce((length, chunk) => length + 8 + chunk.bytes.length, 12);
  const glb = new ArrayBuffer(total);
  const view = new DataView(glb);
  view.setUint32(0, GLB_MAGIC, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  let offset = 12;
  for (const { type, bytes } of chunks) {
    view.setUint32(offset, bytes.length, true);
    view.setUint32(offset + 4, type, true);
    new Uint8Array(glb, offset + 8, bytes.length).set(bytes);
    offset += 8 + bytes.length;
  }
  return glb;
}

export function glbOf(json, binary) {
  return Buffer.from(glbOfChunks([jsonChunk(json), binChunk(binary)]));
}
