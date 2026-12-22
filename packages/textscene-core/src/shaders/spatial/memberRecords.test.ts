import * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { BlockWords } from '../uniforms/uniformBlock';
import { MemberRecords } from './memberRecords';

const INSTANCE_SLOTS = 11;

/** Records whose instances keep each frame they were read through, as it stood. */
function recordsSeeing(frames: Partial<NodeFrame>[]): { records: MemberRecords; seen: NodeFrame[] } {
  const seen: NodeFrame[] = [];
  const records = new MemberRecords(new BlockWords(INSTANCE_SLOTS), (object, frame) => {
    frames.push({ ...frame });
    seen.push(frame);
    return { world: object.matrixWorld, layers: 1 };
  });
  return { records, seen };
}

describe('MemberRecords', () => {
  it("reads each member through the draw's frame, with the member as its object", () => {
    const frames: Partial<NodeFrame>[] = [];
    const { records } = recordsSeeing(frames);
    const scene = new THREE.Scene();
    const [first, second] = [new THREE.Mesh(), new THREE.Mesh()];

    records.start({ scene, object: first } as unknown as NodeFrame);
    records.wordsOf(first);
    records.wordsOf(second);

    expect(frames.map(({ scene, object }) => [scene, object])).toEqual([
      [scene, first],
      [scene, second],
    ]);
  });

  it("writes the member's world transform into the words it returns", () => {
    const { records } = recordsSeeing([]);
    const member = new THREE.Mesh();
    member.position.x = 3;
    member.updateMatrixWorld();

    records.start({} as NodeFrame);
    const words = records.wordsOf(member);

    expect(new Float32Array(words.buffer)[3]).toBe(3);
  });

  it("lets go of the draw's scene and its last member when the draw ends", () => {
    const { records, seen } = recordsSeeing([]);
    const member = new THREE.Mesh();

    records.start({ scene: new THREE.Scene(), object: member } as unknown as NodeFrame);
    records.wordsOf(member);
    records.end();

    expect([seen[0]!.scene, seen[0]!.object]).toEqual([undefined, undefined]);
  });
});
