import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { batchRecordsOf } from '../../../shaders/canvas/canvasInstance';
import { quadBatchGeometry } from '../../../shaders/canvas/canvasRect';
import { JoinedBatch } from './joinedBatch';
import { CANVAS_INSTANCE_DATA_BYTES } from '../../../godot/rendering/canvasRenderer';

/** A rect batch of `count` records, the first float of record `n` set to `first + n`. */
function memberOf(first: number, count: number): THREE.Mesh {
  const records = Array.from({ length: count }, (_, index) => {
    const bytes = new ArrayBuffer(CANVAS_INSTANCE_DATA_BYTES);
    new Float32Array(bytes)[0] = first + index;
    return bytes;
  });
  return new THREE.Mesh(quadBatchGeometry(records), new THREE.MeshBasicMaterial());
}

const batchOf = (members: readonly THREE.Mesh[]) =>
  new JoinedBatch(
    members,
    members.map(({ geometry }) => geometry)
  );

/** The first float of each record a batch holds. */
const firstFloats = (geometry: THREE.BufferGeometry) => {
  const { floats } = batchRecordsOf(geometry);
  return Array.from(floats.array as Float32Array).filter((_, lane) => lane % floats.stride === 0);
};

describe('JoinedBatch', () => {
  it("draws the members' records in their order, as one instance buffer", () => {
    const batch = batchOf([memberOf(10, 2), memberOf(20, 3)]);

    batch.uploadChanged();

    expect(firstFloats(batch.geometry)).toEqual([10, 11, 20, 21, 22]);
  });

  it("uploads a member's new records once, as they land in the batch with no copy", () => {
    const members = [memberOf(10, 1), memberOf(20, 1)];
    const batch = batchOf(members);
    batch.uploadChanged();
    const { floats } = batchRecordsOf(batch.geometry);
    const uploads = floats.version;
    const memberFloats = batchRecordsOf(members[1]!.geometry).floats;
    (memberFloats.array as Float32Array)[0] = 30;
    memberFloats.needsUpdate = true;

    batch.uploadChanged();

    expect([firstFloats(batch.geometry), floats.version - uploads]).toEqual([[10, 30], 1]);
  });

  it('uploads nothing while no member changes', () => {
    const batch = batchOf([memberOf(10, 1), memberOf(20, 1)]);
    batch.uploadChanged();
    const { floats, words } = batchRecordsOf(batch.geometry);
    const uploads = [floats.version, words.version];

    batch.uploadChanged();

    expect([floats.version, words.version]).toEqual(uploads);
  });

  it('gives each member its own records back when it goes', () => {
    const members = [memberOf(10, 1), memberOf(20, 1)];
    const batch = batchOf(members);
    batch.dispose();
    const memberFloats = batchRecordsOf(members[1]!.geometry).floats;

    (memberFloats.array as Float32Array)[0] = 30;

    expect([firstFloats(batch.geometry), firstFloats(members[1]!.geometry)]).toEqual([[10, 20], [30]]);
  });

  it("draws the first member's records alone until it draws them all", () => {
    const batch = batchOf([memberOf(10, 2), memberOf(20, 3)]);
    const counts = [batch.geometry.instanceCount];

    batch.drawAll();
    counts.push(batch.geometry.instanceCount);
    batch.drawFirst();

    expect([...counts, batch.geometry.instanceCount]).toEqual([2, 5, 2]);
  });

  it('holds a run of the same members in the same order, and no other', () => {
    const members = [memberOf(10, 1), memberOf(20, 1)];
    const batch = batchOf(members);

    const run = members.map((object) => ({ object }));
    expect([batch.holds(run, 0, 2), batch.holds([...run].reverse(), 0, 2), batch.holds(run, 1, 2)]).toEqual([
      true,
      false,
      false,
    ]);
  });
});
