import type * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import { BlockWords } from '../uniforms/uniformBlock.js';
import { writeInstanceWords, type DrawnInstance } from './instanceData.js';

/** Each member's record of a repeated draw, read through the frame of the draw under way. */
export class MemberRecords {
  /** The draw's frame with the member as its object. Written by `start` and `wordsOf`, cleared by `end`. */
  private readonly frame = {} as Record<string, unknown>;

  constructor(
    private readonly drawn: BlockWords,
    private readonly instanceOf: (object: THREE.Object3D, frame?: NodeFrame) => DrawnInstance
  ) {}

  /** @perFrame */
  start(frame: NodeFrame): void {
    Object.assign(this.frame, frame);
  }

  /** @perFrame */
  readonly wordsOf = (member: THREE.Object3D): Uint32Array => {
    this.frame.object = member;
    return this.recordOf(member, this.frame as unknown as NodeFrame);
  };

  /** The secondary list writes the same record ahead of the draw, without a colour frame.
   * @perFrame
   */
  readonly recordOf = (member: THREE.Object3D, frame?: NodeFrame): Uint32Array => {
    writeInstanceWords(this.drawn, this.instanceOf(member, frame));
    return this.drawn.words;
  };

  /**
   * Lets go of the draw's objects, so a member removed from the scene can be collected.
   * @perFrame
   */
  end(): void {
    for (const key in this.frame) this.frame[key] = undefined;
  }
}

/** Each run's record words, a power of two of its members: a full block would hold 93 records a run. */
export class RunWords {
  /** Written only by `of`: each run's words, replaced when the run outgrows them. */
  private readonly byMembers = new WeakMap<readonly THREE.Object3D[], BlockWords>();

  constructor(
    private readonly rowSlots: number,
    private readonly blockSlots: number
  ) {}

  /** @perFrame */
  of(members: readonly THREE.Object3D[]): BlockWords {
    const held = this.byMembers.get(members);
    const needed = members.length * this.rowSlots;
    if (held && held.slots >= needed) return held;
    const words = new BlockWords(Math.min(this.blockSlots, recordsFor(members.length) * this.rowSlots));
    this.byMembers.set(members, words);
    return words;
  }
}

/** The power of two at or above `count`. */
const recordsFor = (count: number): number => 2 ** Math.ceil(Math.log2(Math.max(count, 1)));
