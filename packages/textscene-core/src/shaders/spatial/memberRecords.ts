import type * as THREE from 'three';
import type { NodeFrame } from 'three/webgpu';
import type { BlockWords } from '../uniforms/uniformBlock.js';
import { writeInstanceWords, type DrawnInstance } from './instanceData.js';

/** Each member's record of a repeated draw, read through the frame of the draw under way. */
export class MemberRecords {
  /** The draw's frame with the member as its object. Written by `start` and `wordsOf`, cleared by `end`. */
  private readonly frame = {} as Record<string, unknown>;

  constructor(
    private readonly drawn: BlockWords,
    private readonly instanceOf: (object: THREE.Object3D, frame: NodeFrame) => DrawnInstance
  ) {}

  /** @perFrame */
  start(frame: NodeFrame): void {
    Object.assign(this.frame, frame);
  }

  /** @perFrame */
  readonly wordsOf = (member: THREE.Object3D): Uint32Array => {
    this.frame.object = member;
    writeInstanceWords(this.drawn, this.instanceOf(member, this.frame as unknown as NodeFrame));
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
