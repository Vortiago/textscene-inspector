import { CanvasShadowAtlas, lightShadowRow, occluderGeometry } from '@textscene/three-godot-shaders';

/** `rendering/2d/shadow_atlas/size`, the project setting's default (`rendering_server.cpp:3714`). */
export const SHADOW_ATLAS_SIZE = 2048;

/** `OccluderPolygon2D::CullMode` by its scene name. */
const CULL_MODES = { disabled: 0, clockwise: 1, counter_clockwise: 2 };

/** `Light2D::ShadowFilter` by its scene name. */
export const SHADOW_FILTERS = { none: 0, pcf5: 1, pcf13: 2 };

/** The edges of a closed polygon as `[ax, ay, bx, by, ...]`, with the closing edge Godot appends. */
function closedEdges(polygon) {
  return polygon.flatMap(([ax, ay], index) => {
    const [bx, by] = polygon[(index + 1) % polygon.length];
    return [ax, ay, bx, by];
  });
}

const shadowOccluder = ({ polygon, cullMode, onScreen }) => ({
  geometry: occluderGeometry(closedEdges(polygon)),
  cullMode: CULL_MODES[cullMode],
  onScreen,
});

/** Draws one light's rows of the atlas, as `renderer_viewport.cpp` hands the light to it. */
function drawLight(atlas, gl, index, light, occluders, everyOccluder, view) {
  if (light.kind === 'point') return atlas.drawPositional(gl, index, light, occluders, everyOccluder);
  const clip = { x: 0, y: 0, w: view.width, h: view.height };
  return atlas.drawDirectional(gl, index, { ...light, clip }, occluders);
}

/** The atlas read of `lights`, point lights first, with each light's shadow row; all in viewport pixels. */
export function drawShadows(gl, { lights, occluders, view }) {
  if (lights.length === 0)
    return { read: { texture: null, size: SHADOW_ATLAS_SIZE }, rows: [], dispose() {} };
  const atlas = new CanvasShadowAtlas(SHADOW_ATLAS_SIZE);
  const shadowOccluders = occluders.map(shadowOccluder);
  const everyOccluder = shadowOccluders.map((_, at) => at);
  const rows = [];
  atlas.drawing(gl, () => {
    atlas.setOccluders(shadowOccluders);
    lights.forEach((light, index) => {
      const shadow = drawLight(atlas, gl, index, light, shadowOccluders, everyOccluder, view);
      rows.push(lightShadowRow(shadow, light.shadow, SHADOW_ATLAS_SIZE));
    });
  });
  return {
    read: { texture: atlas.texture, size: SHADOW_ATLAS_SIZE },
    rows,
    dispose() {
      for (const { geometry } of shadowOccluders) geometry.dispose();
      atlas.dispose();
    },
  };
}
