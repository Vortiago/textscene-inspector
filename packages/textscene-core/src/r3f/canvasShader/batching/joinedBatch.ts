import type * as THREE from 'three';
import { batchGeometryLike, batchRecordsOf, type BatchRecords } from '../../../shaders/canvas/canvasInstance';

/** A rect batch's mesh, whose instanced geometry holds its records. */
type Member = THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;

/** The records of a run of members in one instance buffer, as Godot fills a batch (`renderer_canvas_render_rd.cpp:2190`). */
export class JoinedBatch {
  readonly geometry: THREE.InstancedBufferGeometry;
  private readonly records: BatchRecords;
  private readonly firstCount: number;
  private readonly allCount: number;
  /** Written only by `copyRecords`: each member's float and word versions at its last copy. */
  private readonly copied: number[];

  constructor(readonly members: readonly Member[]) {
    const counts = members.map(({ geometry }) => (geometry as THREE.InstancedBufferGeometry).instanceCount);
    this.firstCount = counts[0]!;
    this.allCount = counts.reduce((sum, count) => sum + count, 0);
    this.geometry = batchGeometryLike(members[0]!.geometry, this.allCount);
    this.records = batchRecordsOf(this.geometry);
    this.copied = members.flatMap(() => [Number.NaN, Number.NaN]);
    this.drawFirst();
  }

  /** Whether the batch holds `run`, the same members in the same order. */
  holds(run: readonly THREE.Object3D[]): boolean {
    if (run.length !== this.members.length) return false;
    for (let index = 0; index < run.length; index++) if (run[index] !== this.members[index]) return false;
    return true;
  }

  /** Copies the records of each member that changed since the last copy, and uploads only then. */
  copyRecords(): void {
    let floatStart = 0;
    let wordStart = 0;
    this.members.forEach(({ geometry }, index) => {
      const { floats, words } = batchRecordsOf(geometry);
      floatStart += this.copy(floats, this.records.floats, floatStart, 2 * index);
      wordStart += this.copy(words, this.records.words, wordStart, 2 * index + 1);
    });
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
