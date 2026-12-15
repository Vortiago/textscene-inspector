import { imageSize, svgRasterDimension } from './imageSize';
import { scratchCanvas, type ScratchCanvas } from '../../../utils/scratchCanvas';

/** Rounded as `image_loader_svg.cpp:91-103` rounds. Null for an image with no size, or with no 2D canvas. */
export function drawnAtScale(image: CanvasImageSource, scale: number): ScratchCanvas | null {
  const size = imageSize(image);
  if (!size) return null;
  const canvas = scratchCanvas(svgRasterDimension(size.width, scale), svgRasterDimension(size.height, scale));
  const context = canvas?.getContext('2d') as CanvasRenderingContext2D | null | undefined;
  if (!canvas || !context) return null;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}
