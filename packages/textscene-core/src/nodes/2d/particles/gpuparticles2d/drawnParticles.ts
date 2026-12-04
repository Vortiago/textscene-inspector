import type { ImageSize } from '../../../../resources/formats/image/imagePixels';

/** What a GPUParticles2D draws: its copied rows, its texture's size and its trail mesh. */
export interface DrawnParticles {
  /** The copied rows in draw order, a trail's sections together. */
  readonly copies: Float32Array;
  /** The texture's size, or undefined while it draws untextured. */
  readonly size: ImageSize | undefined;
  /** The ribbon each particle draws, or null for a quad. */
  readonly trail: { readonly sections: number; readonly subdivisions: number } | null;
}
