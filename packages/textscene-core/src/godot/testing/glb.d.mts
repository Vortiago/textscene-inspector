import type { Buffer } from 'node:buffer';

export interface GlbChunk {
  type: number;
  bytes: Uint8Array;
}
export function jsonChunk(json: object): GlbChunk;
export function binChunk(bytes: Uint8Array): GlbChunk;
export function glbOfChunks(chunks: GlbChunk[]): ArrayBuffer;
export function glbOf(json: object, binary: Uint8Array): Buffer;
