import type { PaintRoom } from '../../../../r3f/canvasItemPass/paintRoom';

/** After its children a layer draws its y-sorted rows, its scene tiles and its collision shapes. */
export const tileMapLayerPaintRoom: PaintRoom = { reservesTail: () => true };
