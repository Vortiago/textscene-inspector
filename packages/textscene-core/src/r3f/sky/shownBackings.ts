import type { Texture } from 'three';
import type { ChangingTexture } from '../../shaders/uniforms/changingBacking';

/** A new backing dirties the radiance: a proxy update erases the material's uniform set (`sky.cpp:1042`). */
export class ShownBackings {
  /** Written only by `noteChange`. None at first, so the first render that shows a backing bakes it. */
  private readonly shown: (Texture | undefined)[];

  constructor(private readonly textures: readonly ChangingTexture[]) {
    this.shown = textures.map(() => undefined);
  }

  /** @perFrame */
  noteChange(): boolean {
    let isChanged = false;
    for (let index = 0; index < this.textures.length; index++) {
      const pixels = this.textures[index]!.currentPixels;
      if (pixels === this.shown[index]) continue;
      this.shown[index] = pixels;
      isChanged = true;
    }
    return isChanged;
  }
}
