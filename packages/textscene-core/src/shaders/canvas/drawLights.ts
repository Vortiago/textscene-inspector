import type { Node } from 'three/webgpu';
import { BlockWords, UniformBlockNode } from '../uniforms/uniformBlock.js';
import type { ItemLightBits } from './canvasLights.js';

/** An item's light indices as one uniform of its draw, which every instance of the draw reads alike. */
export class DrawLights {
  readonly node = new UniformBlockNode(1);
  private readonly words = new BlockWords(1);
  /** The `uvec4` a fragment reads where Godot reads the instance's `varying_C` (`canvas.glsl:339`). */
  readonly value: Node = this.node.slot(0);

  constructor() {
    this.node.wordsOf = () => this.words;
  }

  write({ lights }: ItemLightBits): void {
    let isChanged = false;
    lights.forEach((word, index) => {
      isChanged = this.words.setWord(index, word) || isChanged;
    });
    if (isChanged) this.words.version += 1;
  }
}
