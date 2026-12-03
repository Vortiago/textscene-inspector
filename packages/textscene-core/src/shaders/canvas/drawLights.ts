import type * as THREE from 'three';
import type { Node, NodeFrame } from 'three/webgpu';
import { BlockWords, UniformBlockNode } from '../uniforms/uniformBlock.js';
import { batchLightsOf } from './canvasInstance.js';

/** An item's light indices as one uniform of its draw, which every instance of the draw reads alike. */
export class DrawLights {
  readonly node = new UniformBlockNode(1);
  private readonly words = new BlockWords(1);
  /** The `uvec4` a fragment reads where Godot reads the instance's `varying_C` (`canvas.glsl:339`). */
  readonly value: Node = this.node.slot(0);

  constructor() {
    this.node.wordsOf = (frame) => this.wordsOf(frame);
  }

  /** The drawn batch's light indices, at a new version only when a word changed. */
  private wordsOf({ object }: NodeFrame): BlockWords | null {
    const lights = object && batchLightsOf((object as THREE.Mesh).geometry);
    if (!lights) return null;
    let isChanged = false;
    lights.forEach((word, index) => {
      isChanged = this.words.setWord(index, word) || isChanged;
    });
    if (isChanged) this.words.version += 1;
    return this.words;
  }
}
