import type * as THREE from 'three';
import { batchGeometryLike, batchRecordsOf, type BatchRecords } from '../../../shaders/canvas/canvasInstance';

/** A run's records in one instance buffer, as Godot fills a batch (renderer_canvas_render_rd.cpp:2190). */
export class JoinedBatch {
  readonly geometry: THREE.InstancedBufferGeometry;
  private readonly records: BatchRecords;
  private readonly memberRecords: readonly BatchRecords[];
  private readonly firstCount: number;
  private readonly allCount: number;
  /** Written only by `uploadChanged`: each member's float and word versions at the last upload. */
  private readonly uploadedVersions: number[];

  /** `geometries` are the members' own. Each becomes a view of the batch's buffers: no copy a write. */
  constructor(
    readonly members: readonly THREE.Object3D[],
    geometries: readonly THREE.BufferGeometry[]
  ) {
    this.memberRecords = geometries.map(batchRecordsOf);
    const counts = this.memberRecords.map(({ floats }) => floats.array.length / floats.stride);
    this.firstCount = counts[0]!;
    this.allCount = counts.reduce((sum, count) => sum + count, 0);
    this.geometry = batchGeometryLike(geometries[0]!, this.allCount);
    this.records = batchRecordsOf(this.geometry);
    this.uploadedVersions = members.flatMap(() => [Number.NaN, Number.NaN]);
    let floatStart = 0;
    let wordStart = 0;
    for (const { floats, words } of this.memberRecords) {
      floatStart += shareInto(floats, this.records.floats, floatStart);
      wordStart += shareInto(words, this.records.words, wordStart);
    }
    this.drawFirst();
  }

  /** Whether the items `start` to `end` of `run` are the batch's members, in the same order. */
  holds(run: readonly { readonly object: THREE.Object3D }[], start: number, end: number): boolean {
    if (end - start !== this.members.length) return false;
    for (let index = start; index < end; index++)
      if (run[index]!.object !== this.members[index - start]) return false;
    return true;
  }

  /** Uploads the batch's buffers when a member wrote its records since the last upload. */
  uploadChanged(): void {
    for (let index = 0; index < this.memberRecords.length; index++) {
      const { floats, words } = this.memberRecords[index]!;
      if (this.moved(floats, 2 * index)) this.records.floats.needsUpdate = true;
      if (this.moved(words, 2 * index + 1)) this.records.words.needsUpdate = true;
    }
  }

  /** Draws every member's records: the run is whole in the list three draws. */
  drawAll(): void {
    this.geometry.instanceCount = this.allCount;
  }

  /** Draws the first member's records alone, which come first. */
  drawFirst(): void {
    this.geometry.instanceCount = this.firstCount;
  }

  /** Gives each member that still shares the batch's buffers a copy of its own. */
  dispose(): void {
    for (const { floats, words } of this.memberRecords) {
      ownCopy(floats, this.records.floats);
      ownCopy(words, this.records.words);
    }
    this.geometry.dispose();
  }

  private moved(buffer: THREE.InterleavedBuffer, slot: number): boolean {
    if (this.uploadedVersions[slot] === buffer.version) return false;
    this.uploadedVersions[slot] = buffer.version;
    return true;
  }
}

/** Copies `member` into `batch` at `start`, points `member` at that part, and answers its length. */
function shareInto(member: THREE.InterleavedBuffer, batch: THREE.InterleavedBuffer, start: number): number {
  const { length } = member.array;
  batch.array.set(member.array as never, start);
  member.array = batch.array.subarray(start, start + length);
  return length;
}

/** A newer batch may already share the member, so only a view of this batch's buffer is copied. */
function ownCopy(member: THREE.InterleavedBuffer, batch: THREE.InterleavedBuffer): void {
  if (member.array.buffer === batch.array.buffer) member.array = member.array.slice();
}
