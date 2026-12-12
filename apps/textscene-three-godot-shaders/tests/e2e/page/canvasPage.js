import * as THREE from 'three';
import {
  attributesGeometry,
  attributesObject,
  attributesVariant,
  bindCanvasLightsEachDraw,
  bindSdfTexture,
  CANVAS_VARIANTS,
  CanvasLightsBlock,
  CanvasTextureBinding,
  DEFAULT_CANVAS_SHADER,
  InstanceUniforms,
  directionalLightRow,
  itemLightBitsIn,
  meshConstants,
  ninePatchInstanceData,
  pointLightRow,
  polygonCommand,
  polygonConstants,
  primitiveBatchObject,
  primitiveCommand,
  primitiveDraw,
  primitiveInstanceData,
  primitiveObject,
  quadBatchGeometry,
  rectInstanceData,
  specialiseCanvasDraw,
  textToVariant,
  textureRectRegion,
  transpileCanvasItem,
  triangleArrayCommand,
  writeCanvasBindings,
  writeDrawLights,
} from '@textscene/three-godot-shaders';
import { drawShadows, SHADOW_FILTERS } from './canvasShadows.js';
import { drawSdf } from './canvasSdf.js';
import { dataTexture } from './dataTexture.js';
import { framePixels, linearFramePixels } from './framePixels.js';
import { displayRenderer, shaderTime } from './godotView.js';
import { withSceneGlobals } from './sceneGlobals.js';

/** The faults of drawing `draw` once, which a program the GPU refuses to compile or link reports. */
function drawFaults(draw) {
  const faults = [];
  draw.material.onTranslatorFault = (fault) => faults.push(fault);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  const mesh = new THREE.Mesh(geometry, draw.material);
  mesh.frustumCulled = false;
  framePixels(displayRenderer, new THREE.Scene().add(mesh), new THREE.Camera(), { width: 4, height: 4 });
  geometry.dispose();
  return faults.map(({ message, log }) => ({ message, log }));
}

/** Each variant of Godot's default canvas shader, unlit and lit, with the faults its program reports. */
function canvasVariantFaults(item) {
  return CANVAS_VARIANTS.flatMap((variant) => {
    const draw = item.draw(variant);
    const linked = [false, true].map((useLighting) => {
      specialiseCanvasDraw(draw, { useLighting });
      return { variant, useLighting, faults: drawFaults(draw) };
    });
    draw.material.dispose();
    return linked;
  });
}

/** The faults of each variant, or the error that stopped the transpile, as `drawMesh` returns one. */
function linkCanvasVariants() {
  try {
    return { linked: canvasVariantFaults(transpileCanvasItem(DEFAULT_CANVAS_SHADER)) };
  } catch (error) {
    return { error: String(error.message ?? error) };
  }
}

/** Godot's default clear colour, which an sRGB 2D render target stores as it is. */
const CLEAR = 0.3;

const rgba = ([r, g, b, a]) => ({ r, g, b, a });
const rect2 = ([x, y, w, h]) => ({ x, y, w, h });
const vector2 = ([x, y]) => ({ x, y });

const f = Math.fround;

/** `Node2D`'s transform with no skew, in float as Godot's `real_t` rounds it (`transform_2d.cpp:107`). */
function itemTransform({ position: [tx, ty], rotation, scale: [sx, sy] }) {
  const angle = f(f(rotation) * f(Math.PI / 180));
  const [cos, sin] = [f(Math.cos(angle)), f(Math.sin(angle))];
  return {
    a: f(cos * f(sx)),
    b: f(sin * f(sx)),
    c: f(-sin * f(sy)),
    d: f(cos * f(sy)),
    tx: f(tx),
    ty: f(ty),
  };
}

const IDENTITY = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

/** A CanvasTexture's maps, with `specular_shininess` as the specular colour's alpha. */
function canvasMaps({ normal, specular, specularColor: [r, g, b], shininess }) {
  return {
    normal: dataTexture(normal),
    specular: dataTexture(specular),
    specularShininess: { r, g, b, a: shininess },
  };
}

/** The side of a cell of Godot's decal atlas, twice a texture's margin (`texture_storage.cpp:3055`). */
const ATLAS_BORDER = 32;

/** The columns of an atlas of one texture under a cell: one row of eight (`texture_storage.cpp:3064`). */
const ATLAS_COLUMNS = 8;

/** The texels before a cell's texture on each axis, which leaves the texture the cell's other half. */
const ATLAS_MARGIN = ATLAS_BORDER / 2;

/** Godot's decal atlas of one light texture inside a cell's margin: zeros, the texture in its first cell. */
function lightAtlas({ width, height, texels }) {
  if (width > ATLAS_MARGIN || height > ATLAS_MARGIN)
    throw new Error(
      `expected a light texture of at most ${ATLAS_MARGIN} texels a side, got ${width} by ${height}`
    );
  const atlasWidth = ATLAS_COLUMNS * ATLAS_BORDER;
  const bytes = new Uint8Array(atlasWidth * ATLAS_BORDER * 4);
  texels.forEach((texel, index) => {
    const x = ATLAS_MARGIN + (index % width);
    const y = ATLAS_MARGIN + Math.floor(index / width);
    bytes.set(texel, (y * atlasWidth + x) * 4);
  });
  const texture = new THREE.DataTexture(bytes, atlasWidth, ATLAS_BORDER);
  texture.needsUpdate = true;
  const rect = {
    x: ATLAS_MARGIN / atlasWidth,
    y: ATLAS_MARGIN / ATLAS_BORDER,
    w: width / atlasWidth,
    h: height / ATLAS_BORDER,
  };
  return { texture, rect };
}

/** A transform of a turn of `degrees` at `position`, in float as `real_t` rounds it. */
const placedTransform = (position, degrees = 0) =>
  itemTransform({ position, rotation: degrees, scale: [1, 1] });

/** `a * b` of two 2D transforms in columns, in float as `real_t` rounds it. */
function multiplied(a, b) {
  return {
    a: f(a.a * b.a + a.c * b.b),
    b: f(a.b * b.a + a.d * b.b),
    c: f(a.a * b.c + a.c * b.d),
    d: f(a.b * b.c + a.d * b.d),
    tx: f(a.a * b.tx + a.c * b.ty + a.tx),
    ty: f(a.b * b.tx + a.d * b.ty + a.ty),
  };
}

/** `Light2D::BlendMode` by its scene name. */
const BLEND_MODES = { add: 0, sub: 1, mix: 2 };

/** A point light's transform in viewport pixels, `xform_cache`. */
const pointOnScreen = (light, canvasTransform) =>
  multiplied(canvasTransform, placedTransform(light.position));

/** A directional light's rotation under the canvas transform. */
const directionalOnScreen = (light, canvasTransform) =>
  multiplied(canvasTransform, placedTransform([0, 0], light.rotation));

/** `radius_cache`: the diagonal of the light texture's rect (`renderer_viewport.cpp:556`). */
const pointRadius = ({ texture, textureScale }) =>
  Math.hypot(texture.width * textureScale, texture.height * textureScale);

/** A light's `light_array` row, as `canvas_render_items` fills it on a canvas of `canvasTransform`. */
function lightRow(light, canvasTransform, atlas, shadow) {
  const values = {
    color: rgba(light.color),
    energy: light.energy,
    blendMode: BLEND_MODES[light.blendMode],
    shadowFilter: SHADOW_FILTERS[light.shadow?.filter ?? 'none'],
    height: light.height,
    shadow,
  };
  if (light.kind === 'directional')
    return directionalLightRow({ ...values, onScreen: directionalOnScreen(light, canvasTransform) });
  return pointLightRow({
    ...values,
    global: placedTransform(light.position),
    onScreen: pointOnScreen(light, canvasTransform),
    canvasTransform,
    textureSize: { width: light.texture.width, height: light.texture.height },
    textureScale: light.textureScale,
    textureOffset: { x: 0, y: 0 },
    atlasRect: atlas.rect,
  });
}

/** `DirectionalLight2D::max_distance`'s default, the reach of its shadow. */
const MAX_DISTANCE = 10000;

/** The shadow inputs of a light with a shadow: its on-screen transform and the light's reach. */
function shadowedLight(light, canvasTransform) {
  const { color, smooth } = light.shadow;
  const shadow = { color: rgba(color), smooth };
  if (light.kind === 'point')
    return {
      kind: 'point',
      onScreen: pointOnScreen(light, canvasTransform),
      radius: pointRadius(light),
      shadow,
    };
  const onScreen = { ...directionalOnScreen(light, canvasTransform), tx: 0, ty: 0 };
  return { kind: 'directional', onScreen, cullDistance: MAX_DISTANCE, shadow };
}

/** The scene's `light_array`, directional first, and the item's bits. Its point lights share a texture. */
class SceneLights {
  constructor({ lights, occluders = [], width, height }, canvasTransform) {
    const points = lights.filter(({ kind }) => kind === 'point');
    const directionals = lights.filter(({ kind }) => kind === 'directional');
    // By text, not by reference: the scene reaches the page as JSON.
    const textures = new Set(points.map(({ texture }) => JSON.stringify(texture)));
    if (textures.size > 1)
      throw new Error(`expected one texture for every point light, got ${textures.size}`);
    this.atlas = points.length > 0 ? lightAtlas(points[0].texture) : null;
    this.block = new CanvasLightsBlock();
    // The atlas orders its rows as the previewer does: point lights, then directional ones.
    const shadowedLights = [...points, ...directionals].filter(({ shadow }) => shadow);
    this.shadows = drawShadows(displayRenderer, {
      lights: shadowedLights.map((light) => shadowedLight(light, canvasTransform)),
      occluders: occluders.map((occluder) => ({
        ...occluder,
        onScreen: multiplied(canvasTransform, placedTransform(occluder.position)),
      })),
      view: { width, height },
    });
    const shadowRowOf = new Map(shadowedLights.map((light, index) => [light, this.shadows.rows[index]]));
    const rows = [...directionals, ...points].map((light) =>
      lightRow(light, canvasTransform, this.atlas, shadowRowOf.get(light) ?? null)
    );
    this.frame = this.block.write(rows, directionals.length, this.shadows.read);
    const ordinals = points.map((_, index) => directionals.length + index);
    const shadowMasked = new Set(ordinals.filter((_, index) => points[index].shadow));
    this.bits = itemLightBitsIn(this.frame, ordinals, shadowMasked);
  }

  dispose() {
    this.shadows.dispose();
    this.atlas?.texture.dispose();
  }
}

/** The draws of one scene: one per variant, each with the frame's bindings and its texture binding. */
class SceneDraws {
  constructor(spec) {
    this.spec = spec;
    this.item = transpileCanvasItem(spec.source, { usesLinearColors: spec.linear });
    this.texture = dataTexture(spec.texture);
    this.maps = spec.maps && canvasMaps(spec.maps);
    this.bindings = [];
    this.materials = new Set();
    this.faults = [];
    const [a, b, c, d, tx, ty] = spec.canvasTransform;
    this.lights = spec.lights ? new SceneLights(spec, { a, b, c, d, tx, ty }) : null;
    // Godot draws the SDF only for a render that called `texture_sdf` (`renderer_viewport.cpp:397-435`).
    this.sdf = this.item.usesSdf
      ? drawSdf(displayRenderer, spec, ({ position }) =>
          multiplied({ a, b, c, d, tx, ty }, placedTransform(position))
        )
      : null;
    this.frame = {
      width: spec.width,
      height: spec.height,
      canvasTransform: { a, b, c, d, tx, ty },
      canvasModulate: rgba(spec.canvasModulate),
      time: shaderTime(spec.clock),
      snapVerticesToPixel: spec.snapVertices,
      usesLinearColors: spec.linear,
      sdfOversize: spec.sdf?.oversize,
    };
    const { modulate, selfModulate } = spec.item;
    const finalModulate = rgba(modulate.map((channel, index) => channel * selfModulate[index]));
    this.instanceUniforms = instanceUniformsOf(this.item, spec.instance);
    this.itemDraw = {
      transform: itemTransform(spec.item),
      finalModulate,
      usesLinearColors: spec.linear,
      instanceUniformsLocation: this.instanceUniforms.location,
    };
  }

  /** The draw of `variant` with the scene's texture bound, or none, and the texel size it binds. */
  draw(variant, isTextured) {
    const draw = this.item.draw(variant);
    writeCanvasBindings(draw, this.frame);
    const binding = new CanvasTextureBinding(draw);
    const state = { filter: this.spec.filter, repeat: this.spec.repeat, usesLinearColors: this.spec.linear };
    const atlas = this.lights?.atlas?.texture ?? null;
    const texelSize = isTextured
      ? binding.bind(this.texture, state, this.maps, atlas)
      : binding.bind(undefined, state, undefined, atlas);
    if (this.lights) this.light(draw);
    bindSdfTexture(draw, this.sdf?.texture ?? null);
    this.bindings.push(binding);
    this.materials.add(draw.material);
    draw.material.onTranslatorFault = (fault) => this.faults.push(fault);
    return { draw, texelSize };
  }

  /** Specialises `draw` lit, points its `light_array` at the scene's lights and writes the item's list. */
  light(draw) {
    specialiseCanvasDraw(draw, { useLighting: true });
    const { frame, bits } = this.lights;
    bindCanvasLightsEachDraw(draw, () => frame);
    writeDrawLights(draw, bits);
  }

  dispose() {
    this.instanceUniforms.free();
    this.lights?.dispose();
    this.sdf?.dispose();
    for (const binding of this.bindings) binding.dispose();
    this.texture.dispose();
    this.maps?.normal.dispose();
    this.maps?.specular.dispose();
    for (const material of this.materials) material.dispose();
  }
}

/** The instance uniforms of the scene's item, a node of `item`'s material, with `values` as text. */
function instanceUniformsOf(item, values = {}) {
  const instance = new InstanceUniforms();
  for (const [name, text] of Object.entries(values)) instance.set(name, textToVariant(text));
  instance.materialsStart();
  instance.materialsAppend([...item.parameters.values()].map(({ declaration }) => declaration));
  instance.materialsFinish();
  return instance;
}

/** The quad batch of the scene's rects. */
function rectObjects(draws, { rects }) {
  const { draw, texelSize } = draws.draw('quad', true);
  const records = rects.map(({ rect, source, modulate, transpose, clipUv }) =>
    rectInstanceData(
      textureRectRegion(rect2(rect), rect2(source), rgba(modulate), { transpose, clipUv }),
      draws.itemDraw,
      texelSize
    )
  );
  return [primitiveObject('triangles', quadBatchGeometry(records), draw.material)];
}

/** One batch for each run of primitives of one point count, as Godot breaks a batch at a new count. */
function primitiveObjects(draws, { primitives, isTextured }) {
  const runs = [];
  for (const { points, colors, uvs } of primitives) {
    const command = primitiveCommand(points.map(vector2), colors.map(rgba), uvs.map(vector2));
    const records = primitiveInstanceData(command, draws.itemDraw);
    const last = runs.at(-1);
    if (last?.count === points.length) last.records.push(...records);
    else runs.push({ count: points.length, records });
  }
  return runs.map(({ count, records }) => {
    const { draw } = draws.draw(primitiveDraw(count).variant, isTextured);
    return primitiveBatchObject(draw, records, count);
  });
}

/** `Polygon2D`'s draw (`polygon_2d.cpp:221-320`): its vertex colours or its colour, UVs over the texture. */
function polygonObjects(draws, { polygon, texture }) {
  const points = polygon.points.map(vector2);
  const colors = polygon.colors.length === points.length ? polygon.colors : points.map(() => polygon.color);
  const uvs = polygon.isTextured
    ? polygon.uvs.map(([x, y]) => ({ x: x / texture.width, y: y / texture.height }))
    : [];
  const command = triangleArrayCommand(triangulateOutline(points), points, colors.map(rgba), uvs);
  return [polygonObject(draws, command, polygon.isTextured)];
}

/** `draw_polygon` (`canvas_item.cpp:970`): the outline cut into triangles, its colours and UVs as given. */
function drawnPolygonObjects(draws, { polygon }) {
  const command = polygonCommand(
    polygon.points.map(vector2),
    polygon.colors.map(rgba),
    polygon.uvs.map(vector2)
  );
  return [polygonObject(draws, command, polygon.isTextured)];
}

/** One polygon command through the attributes variant, with the item's push constants. */
function polygonObject(draws, command, isTextured) {
  const { draw } = draws.draw('attributes', isTextured);
  const geometry = attributesGeometry(command, draw);
  return attributesObject(draw, geometry, 'triangles', polygonConstants(draws.itemDraw));
}

/** `Geometry2D::triangulate_polygon`, which `polygonCommand` runs. */
const triangulateOutline = (points) => polygonCommand(points, [], []).indices;

/** `MeshInstance2D`'s `draw_mesh` (`mesh_instance_2d.cpp:39`): its surface with no transform or modulate. */
function meshObjects(draws, { surface, isTextured }) {
  const arrays = {
    primitive: surface.primitive,
    indices: surface.indices ?? undefined,
    points: surface.vertices.map(vector2),
    colors: surface.colors.map(rgba),
    uvs: surface.uvs.map(vector2),
    customs: surface.customs.map((lanes) => Float32Array.from(lanes)),
  };
  const { draw } = draws.draw(attributesVariant(surface.primitive), isTextured);
  const constants = meshConstants(draws.itemDraw, { transform: IDENTITY, modulate: WHITE });
  return [attributesObject(draw, attributesGeometry(arrays, draw), surface.primitive, constants)];
}

/** The quad batch of the scene's one nine-patch. */
function ninePatchObjects(draws, { patch }) {
  const { draw, texelSize } = draws.draw('ninepatch', patch.isTextured);
  const command = {
    rect: rect2(patch.rect),
    source: rect2(patch.source),
    modulate: rgba(patch.modulate),
    margins: patch.margins,
    axisX: patch.axisX,
    axisY: patch.axisY,
    drawsCenter: patch.drawsCenter,
  };
  const record = ninePatchInstanceData(command, draws.itemDraw, texelSize);
  return [primitiveObject('triangles', quadBatchGeometry([record]), draw.material)];
}

const OBJECTS_OF_KIND = {
  rect: rectObjects,
  primitive: primitiveObjects,
  polygon: polygonObjects,
  drawPolygon: drawnPolygonObjects,
  mesh: meshObjects,
  ninepatch: ninePatchObjects,
};

/** The pixels of the scene's item drawn through its canvas shader, or `{ faults }`. */
function drawCanvas(spec) {
  const draws = new SceneDraws(spec);
  const scene = new THREE.Scene();
  // Godot draws the batches of an item in the order of its commands.
  OBJECTS_OF_KIND[spec.kind](draws, spec).forEach((object, index) => {
    object.renderOrder = index;
    scene.add(object);
  });
  const clear = spec.linear ? srgbToLinear(CLEAR) : CLEAR;
  displayRenderer.setClearColor(new THREE.Color(clear, clear, clear), 1);
  const read = spec.linear ? linearFramePixels : framePixels;
  const pixels = read(displayRenderer, scene, new THREE.Camera(), spec);
  scene.traverse((object) => object.geometry?.dispose());
  draws.dispose();
  const { faults } = draws;
  if (faults.length > 0) return { faults: faults.map(({ name, message, log }) => ({ name, message, log })) };
  return { pixels: [...pixels] };
}

/** `Color::srgb_to_linear` of one channel (`color.h:192`). */
const srgbToLinear = (c) => (c < 0.04045 ? c * (1 / 12.92) : Math.pow((c + 0.055) * (1 / 1.055), 2.4));

globalThis.linkCanvasVariants = linkCanvasVariants;
globalThis.drawCanvas = withSceneGlobals(drawCanvas);
