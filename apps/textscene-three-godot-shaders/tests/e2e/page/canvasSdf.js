import { CanvasSdf, sdfShape } from '@textscene/three-godot-shaders';

/** `Viewport.sdf_oversize` and `sdf_scale`'s defaults, 120% and 50% (`viewport.h:331-332`). */
const DEFAULT_SDF = { oversize: 1, scale: 1 };

const vector2s = (points) => points.map(([x, y]) => ({ x, y }));

/** The SDF of the scene's occluders with `sdf_collision`, as `render_sdf` draws them, on screen at `onScreenOf`. */
export function drawSdf(gl, { occluders = [], sdf = DEFAULT_SDF, width, height }, onScreenOf) {
  const shapes = occluders
    .filter(({ sdfCollision = true }) => sdfCollision)
    .map((occluder) => ({ shape: sdfShape(vector2s(occluder.polygon), occluder.closed ?? true), occluder }))
    .filter(({ shape }) => shape);
  const canvasSdf = new CanvasSdf();
  const drawn = shapes.map(({ shape, occluder }) => ({ shape, onScreen: onScreenOf(occluder) }));
  canvasSdf.draw(gl, { width, height }, sdf, drawn);
  return {
    texture: canvasSdf.texture,
    dispose() {
      for (const { shape } of shapes) shape.geometry.dispose();
      canvasSdf.dispose();
    },
  };
}
