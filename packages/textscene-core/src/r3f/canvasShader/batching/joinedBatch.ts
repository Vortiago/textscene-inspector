import type * as THREE from 'three';
import { batchGeometryLike, batchRecordsOf, type BatchRecords } from '../../../shaders/canvas/canvasInstance';

/** A run's records in one instance buffer, as Godot fills a batch (renderer_canvas_render_rd.cpp:2190). */
export class JoinedBatch {
  readonly geometry: THREE.InstancedBufferGeometry;
  private readonly records: BatchRecords;
  private readonly memberRecords: readonly BatchRecords[];
  private readonly firstCount: number;
  private readonly allCount: number;
  /** Written only by `copyRecords`: each member's float and word versions at its last copy. */
  private readonly copied: number[];

  /** `geometries` are the members' own, which the first member does not draw while it draws the batch. */
  constructor(
    readonly members: readonly THREE.Object3D[],
    geometries: readonly THREE.BufferGeometry[]
  ) {
    const counts = geometries.map((geometry) => (geometry as THREE.InstancedBufferGeometry).instanceCount);
    this.firstCount = counts[0]!;
    this.allCount = counts.reduce((sum, count) => sum + count, 0);
    this.geometry = batchGeometryLike(geometries[0]!, this.allCount);
    this.records = batchRecordsOf(this.geometry);
    this.memberRecords = geometries.map(batchRecordsOf);
    this.copied = members.flatMap(() => [Number.NaN, Number.NaN]);
    this.drawFirst();
  }

  /** Whether the items `start` to `end` of `run` are the batch's members, in the same order. */
  holds(run: readonly { readonly object: THREE.Object3D }[], start: number, end: number): boolean {
    if (end - start !== this.members.length) return false;
    for (let index = start; index < end; index++)
      if (run[index]!.object !== this.members[index - start]) return false;
    return true;
  }

  /** Copies the records of each member that changed since the last copy, and uploads only then. */
  copyRecords(): void {
    let floatStart = 0;
    let wordStart = 0;
    for (let index = 0; index < this.memberRecords.length; index++) {
      const { floats, words } = this.memberRecords[index]!;
      floatStart += this.copy(floats, this.records.floats, floatStart, 2 * index);
      wordStart += this.copy(words, this.records.words, wordStart, 2 * index + 1);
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

  dispose(): void {
    this.geometry.dispose();
  }

  /** Copies `from` into `to` at `start` when its version moved, and answers its length. */
  private copy(
    from: THREE.InterleavedBuffer,
    to: THREE.InterleavedBuffer,
    start: number,
    slot: number
  ): number {
    if (this.copied[slot] !== from.version) {
      to.array.set(from.array as never, start);
      to.needsUpdate = true;
      this.copied[slot] = from.version;
    }
    return from.array.length;
  }
}
