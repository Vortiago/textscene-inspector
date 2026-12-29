import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { truncate } from '@textscene/utils/truncate';
import { bindTexture, type BindTexture } from '../uniforms/passTextures.js';
import { BLEND_SHAPES } from './blendShapeVertex.js';
import { INSTANCES_PER_DRAW } from './instanceData.js';
import type { TextureNode } from 'three/webgpu';
import { writeBindings, type Binding } from '../uniforms/bindingTable.js';
import { nestedRenderDepth, releaseAfterNestedRender } from '../pipeline/nodeFrameScope.js';
import { StatePerRender } from '../pipeline/statePerRender.js';
import { FrameRows } from '../template/frameRows.js';
import { CLUSTER_LAYOUT, ClusterLayout } from '../template/clusterTemplate.js';
import { placeholderOf } from '../template/placeholderTextures.js';
import { skyLayersTextureNode } from '../sky/radianceTextureNode.js';
import type { BuffersApart } from '../template/templateBuffers.js';
import type { RowBlock } from '../template/rowBlock.js';
import { ClusterElement } from '../../godot/rendering/clusterElement.js';
import {
  buildCluster,
  buildClusterMasks,
  ClusterWords,
  tilesAcross,
  type Cluster,
  type ClusterBox,
} from './cluster/cluster.js';
import { fitsClusterMasks } from './cluster/maskLimits.js';
import { DecalBuffer, type ShownDecals } from './decals.js';
import { bindLightmapTextures, lightmapWords, type LightmapSource } from './lightmaps.js';
import { reflectionWords, type ReflectionProbe, type ReflectionProbes } from './reflectionProbes.js';
import { PositionalLightWords, positionalLightWords, type PositionalLight } from './positionalLights.js';
import type { SceneTargets, SceneWrite, SceneWriters } from './spatialTemplate.js';
import type { SpatialScene } from './spatialBindings.js';
import type { TranspiledSpatial } from './transpileSpatial.js';

/** Every buffer one render writes for all its draws: the cluster and the rows it indexes. */
const FRAME_BUFFERS = [
  'cluster_buffer',
  'omni_lights',
  'spot_lights',
  'area_lights',
  'reflections',
  'decals',
  'lightmaps',
  'lightmap_captures',
] as const;

/** The Forward+ buffers apart from a program's rows: a draw's instances are a uniform block. */
export const FORWARD_BUFFERS_APART: BuffersApart = {
  frame: new Set(FRAME_BUFFERS),
  textures: new Set(['transforms', BLEND_SHAPES]),
  uniformBlocks: new Map([['instances', INSTANCES_PER_DRAW]]),
};

const DATA = 'implementation_data_block.data';

/** The members of `implementation_data` that place a fragment in the cluster. */
const CLUSTER_BINDINGS: readonly Binding<Cluster>[] = [
  { uniform: `${DATA}.cluster_shift`, godot: 'render_forward_clustered.cpp:711', value: (c) => c.shift },
  {
    uniform: `${DATA}.max_cluster_element_count_div_32`,
    godot: 'render_forward_clustered.cpp:712',
    value: (c) => c.maxElementsDiv32,
  },
  {
    uniform: `${DATA}.cluster_type_size`,
    godot: 'render_forward_clustered.cpp:716',
    value: (c) => c.typeSize,
  },
  { uniform: `${DATA}.cluster_width`, godot: 'render_forward_clustered.cpp:717', value: (c) => c.width },
];

/** What a render's elements were built from: the same again, the rows stand. */
interface ElementKey {
  readonly view: THREE.Matrix4;
  readonly projection: THREE.Matrix4;
  width: number;
  height: number;
  reflectionProbes: ReflectionProbes | undefined;
  decals: ShownDecals | undefined;
  lightmaps: readonly LightmapSource[] | undefined;
  lightmapCaptures: Uint32Array | undefined;
  positionalLights: readonly PositionalLight[] | undefined;
}

const NO_WORDS = new Uint32Array(0);
const NO_LIGHTS: readonly PositionalLight[] = [];
const NO_PROBES: readonly ReflectionProbe[] = [];
const NO_DECALS: ShownDecals['sources'] = [];

type FixedLayout = typeof ClusterLayout.LISTS | typeof ClusterLayout.MASKS;

/** Fog and colour use the same scene bounds across all views. @perFrame */
function clusterLayout(frame: SpatialScene): FixedLayout {
  return frame.fitsClusterMasks && !frame.areaLightTextures ? ClusterLayout.MASKS : ClusterLayout.LISTS;
}

function sameWords(a: Uint32Array, b: Uint32Array): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
}

/** The cluster and the rows of the elements one render shows. */
class ElementFrame {
  readonly rows = new FrameRows(FRAME_BUFFERS);
  private lightmapWords: Uint32Array = NO_WORDS;
  readonly lights = new PositionalLightWords();
  private readonly boxes: ClusterBox[] = [];
  private readonly probeBoxes: ClusterBox[] = [];
  /** Whether `cluster` marks any box. */
  private hasBoxes = false;
  readonly decals = new DecalBuffer();
  private readonly storage = new ClusterWords();
  private readonly tileMasks = new ClusterWords();
  /** A host can stop a write by throwing from a getter. The next view then needs every row. */
  private complete = true;
  private hasSources = false;
  private layout: FixedLayout = ClusterLayout.LISTS;
  cluster: Cluster;
  private readonly key: ElementKey = {
    view: new THREE.Matrix4(),
    projection: new THREE.Matrix4(),
    width: 0,
    height: 0,
    reflectionProbes: undefined,
    decals: undefined,
    lightmaps: undefined,
    lightmapCaptures: undefined,
    positionalLights: undefined,
  };

  constructor() {
    this.cluster = buildCluster(
      { camera: new THREE.PerspectiveCamera(), width: 1, height: 1 },
      [],
      undefined,
      this.storage
    );
    this.rows.write('cluster_buffer', this.cluster.words);
  }

  /** Keep the typed arrays and GPU texture for the next view at this level. @perFrame */
  releaseSources(): void {
    if (!this.hasSources) return;
    this.hasSources = false;
    const { key, lights, decals } = this;
    key.reflectionProbes = undefined;
    key.decals = undefined;
    key.lightmaps = undefined;
    key.lightmapCaptures = undefined;
    key.positionalLights = undefined;
    truncate(lights.omniLights, 0);
    truncate(lights.spotLights, 0);
    truncate(lights.areaLights, 0);
    decals.order.clear();
    truncate(decals.boxes, 0);
    truncate(this.boxes, 0);
    this.complete = false;
  }

  /** Builds the rows for `frame`, unless they were built for the same view and elements. */
  update(frame: SpatialScene, layout: FixedLayout): void {
    const { complete } = this;
    const sameLayout = complete && this.layout === layout;
    if (sameLayout && this.holds(frame)) return;
    this.complete = false;
    this.hasSources = true;
    const isSameView = complete && this.holdsView(frame);
    const isDecalsChanged = this.decals.pack(frame.decals?.sources ?? NO_DECALS, frame.camera.matrixWorld);
    const isLightCoverageChanged = this.writeLights(frame, complete);
    const isClusterHeld =
      sameLayout &&
      isSameView &&
      !isDecalsChanged &&
      !isLightCoverageChanged &&
      this.key.reflectionProbes === frame.reflectionProbes;
    if (!isSameView || this.key.lightmaps !== frame.lightmaps) this.writeLightmaps(frame);
    if (!complete || this.key.lightmapCaptures !== frame.lightmapCaptures)
      this.rows.write('lightmap_captures', frame.lightmapCaptures ?? NO_WORDS);
    this.layout = layout;
    this.remember(frame);
    if (!isClusterHeld) this.writeClusterElements(frame);
    this.complete = true;
  }

  /** Each cull shows a new list of lightmaps, so only new words upload the texture. */
  private writeLightmaps({ lightmaps, camera }: SpatialScene): void {
    const words = lightmaps?.length ? lightmapWords(lightmaps, camera.matrixWorld) : NO_WORDS;
    if (sameWords(words, this.lightmapWords)) return;
    this.lightmapWords = words;
    this.rows.write('lightmaps', words);
  }

  // Energy, colour and shadow changes update rows without changing the tiles that index them.
  private writeLights({ positionalLights, camera }: SpatialScene, complete: boolean): boolean {
    const { omni, spot, area } = this.lights;
    const lights = positionalLightWords(positionalLights ?? NO_LIGHTS, camera.matrixWorld, this.lights);
    if (!complete || omni.length || lights.omni.length) this.rows.write('omni_lights', lights.omni);
    if (!complete || spot.length || lights.spot.length) this.rows.write('spot_lights', lights.spot);
    if (!complete || area.length || lights.area.length) this.rows.write('area_lights', lights.area);
    return lights.coverageChanged;
  }

  /** The cluster and the rows of the probes and decals it indexes beside the lights. */
  private writeClusterElements(frame: SpatialScene): void {
    const { camera, reflectionProbes } = frame;
    const probes = reflectionProbes?.probes ?? NO_PROBES;
    const boxes = this.clusterBoxes(probes);
    // Also check the rows about to be written. A stale bound must never truncate a standalone draw.
    const masks =
      this.layout === ClusterLayout.MASKS &&
      fitsClusterMasks(
        this.lights.omniLights.length,
        this.lights.spotLights.length,
        this.lights.areaLights.length,
        frame.decals?.sources.length ?? 0,
        probes.length
      );
    const changedLayout = masks !== this.cluster.packed;
    if (boxes.length > 0 || this.hasBoxes || changedLayout || !this.holdsTiles(frame)) {
      const previous = this.cluster.words.buffer;
      this.cluster = masks
        ? buildClusterMasks(frame, boxes, this.storage, this.tileMasks)
        : buildCluster(frame, boxes, undefined, this.storage);
      // RowStore keeps the largest region. Empty views within it already read zeros at every offset.
      if (boxes.length || this.hasBoxes || changedLayout || this.cluster.words.buffer !== previous)
        this.rows.write('cluster_buffer', this.cluster.words);
      this.hasBoxes = boxes.length > 0;
    }
    this.rows.write(
      'reflections',
      probes.length
        ? reflectionWords(probes, camera.matrixWorld, reflectionProbes?.renderExposure ?? null)
        : NO_WORDS
    );
    this.rows.write('decals', this.decals.words);
  }

  /** @perFrame */
  private clusterBoxes(probes: readonly ReflectionProbe[]): readonly ClusterBox[] {
    const { boxes, probeBoxes } = this;
    const lights = this.lights.boxes;
    const decals = this.decals.boxes;
    let count = 0;
    for (let i = 0; i < lights.length; i++) boxes[count++] = lights[i]!;
    for (let i = 0; i < probes.length; i++) {
      const probe = probes[i]!;
      const box = (probeBoxes[i] ??= new ProbeBox());
      box.transform.copy(probe.transform);
      box.halfSize.copy(probe.size).multiplyScalar(0.5);
      boxes[count++] = box;
    }
    for (let i = 0; i < decals.length; i++) boxes[count++] = decals[i]!;
    truncate(probeBoxes, probes.length);
    truncate(boxes, count);
    return boxes;
  }

  private holdsTiles({ width, height }: SpatialScene): boolean {
    return tilesAcross(width) === this.cluster.width && tilesAcross(height) === this.cluster.height;
  }

  /** Whether the rows were built for this render: each render shows a new set of decals. */
  private holds(frame: SpatialScene): boolean {
    return (
      this.key.decals === frame.decals &&
      this.key.lightmaps === frame.lightmaps &&
      this.key.lightmapCaptures === frame.lightmapCaptures &&
      this.key.reflectionProbes === frame.reflectionProbes &&
      this.key.positionalLights === frame.positionalLights &&
      this.holdsView(frame)
    );
  }

  private holdsView({ camera, width, height }: SpatialScene): boolean {
    const { key } = this;
    return (
      key.width === width &&
      key.height === height &&
      key.view.equals(camera.matrixWorld) &&
      key.projection.equals(camera.projectionMatrix)
    );
  }

  private remember(frame: SpatialScene): void {
    const { camera, width, height, reflectionProbes, decals, lightmaps, lightmapCaptures, positionalLights } =
      frame;
    const { key } = this;
    key.view.copy(camera.matrixWorld);
    key.projection.copy(camera.projectionMatrix);
    key.width = width;
    key.height = height;
    key.reflectionProbes = reflectionProbes;
    key.decals = decals;
    key.lightmaps = lightmaps;
    key.lightmapCaptures = lightmapCaptures;
    key.positionalLights = positionalLights;
  }
}

class ProbeBox implements ClusterBox {
  readonly type = ClusterElement.REFLECTION_PROBE;
  readonly transform = new THREE.Matrix4();
  readonly halfSize = new THREE.Vector3();
}

/** Fog, the program key and colour share one texture until a nested view needs other rows. */
const elementFrames = new StatePerRender(() => new ElementFrame());

/** A draw that resumes needs the light rows of its own pass. @perFrame */
function forView(): ElementFrame {
  const depth = nestedRenderDepth();
  const view = elementFrames.now(depth);
  if (depth) releaseAfterNestedRender(view);
  return view;
}

const passElements = perObject((_pass: SceneWrite) => forView());

/** The source order of the rows just bound to the Forward+ colour draw. */
export function boundSceneElements(): Pick<ElementFrame, 'lights' | 'decals'> {
  return elementFrames.now(nestedRenderDepth());
}

/**
 * Points `spatial` at the cluster, the rows and the atlases of the elements `frame` shows.
 * @perFrame
 */
export function bindSceneElements(
  spatial: TranspiledSpatial,
  frame: SpatialScene,
  writers: SceneWriters | null = spatial.uniforms,
  bind: BindTexture | null = bindTexture,
  targets: SceneTargets = spatial,
  pass?: SceneWrite
): void {
  // After the last host read, bind the cluster, lightmap and shadow mask.
  if (bind) {
    bindReflectionAtlas(targets.textures, frame.reflectionProbes, bind);
    bindDecalAtlases(targets.textures, frame, bind);
  }
  const { drawnLightmap } = frame;
  const lightmap = drawnLightmap?.lightmap;
  const shadowmask = drawnLightmap?.shadowmask;
  const layout = spatial.specialisations.get(CLUSTER_LAYOUT);
  const cluster = elementsOf(
    frame,
    layout ? clusterLayout(frame) : ClusterLayout.LISTS,
    spatial.buffers,
    pass
  );
  if (layout && layout.value !== ClusterLayout.FROM_DRAW)
    layout.value = cluster.packed ? ClusterLayout.MASKS : ClusterLayout.LISTS;
  if (writers) writeBindings(CLUSTER_BINDINGS, writers, cluster);
  bindLightmapTextures(targets.textures, lightmap, shadowmask);
}

/**
 * Points `buffers` at the rows of the elements `frame` shows, and answers the cluster that indexes them.
 * @perFrame
 */
export function showSceneElements(
  buffers: ReadonlyMap<string, RowBlock>,
  frame: SpatialScene,
  layout = clusterLayout(frame)
): Cluster {
  return elementsOf(frame, layout, buffers);
}

/** A getter can write a second view even outside a render. @perFrame */
function elementsOf(
  frame: SpatialScene,
  layout: FixedLayout,
  buffers?: ReadonlyMap<string, RowBlock>,
  pass?: SceneWrite
): Cluster {
  const current = pass ? passElements(pass) : forView();
  elementFrames.enter();
  try {
    current.update(frame, layout);
    if (buffers) current.rows.show(buffers);
    return current.cluster;
  } finally {
    elementFrames.leave(nestedRenderDepth())?.releaseSources();
  }
}

/**
 * Three can key a draw before it binds the rows. Both steps need the same layout.
 * @perFrame
 */
export function specialiseCluster(spatial: TranspiledSpatial, frame?: SpatialScene): void {
  const layout = spatial.specialisations.get(CLUSTER_LAYOUT);
  if (!layout || layout.value === ClusterLayout.FROM_DRAW) return;
  const cluster = frame && elementsOf(frame, clusterLayout(frame));
  layout.value = cluster?.packed ? ClusterLayout.MASKS : ClusterLayout.LISTS;
}

export const REFLECTION_ATLAS = 'reflection_atlas';

const NO_ATLAS = (): THREE.DataArrayTexture => placeholderOf('texture2DArray') as THREE.DataArrayTexture;

/** The template's `reflection_atlas`: the capture bakes each texel at its Godot row, as a sky's. */
export function reflectionAtlasNode(): TextureNode {
  return skyLayersTextureNode(NO_ATLAS());
}

/**
 * Binds the probes' atlas, or a placeholder for a render with none, which reads no probe.
 * @perFrame
 */
function bindReflectionAtlas(
  textures: ReadonlyMap<string, TextureNode>,
  probes: ReflectionProbes | undefined,
  bind: BindTexture
): void {
  const node = textures.get(REFLECTION_ATLAS);
  if (node) bind(node, probes?.atlas ?? NO_ATLAS());
}

const NO_DECAL_ATLAS = (): THREE.Texture => placeholderOf('texture2D');

/** Binds each view of the decal atlas, or placeholders for a render with no decals or projectors. */
function bindDecalAtlases(
  textures: ReadonlyMap<string, TextureNode>,
  { decals, lightProjectorAtlas }: SpatialScene,
  bind: BindTexture
): void {
  const linear = textures.get('decal_atlas');
  if (linear) bind(linear, decals?.linearAtlas ?? NO_DECAL_ATLAS());
  const srgb = textures.get('decal_atlas_srgb');
  if (srgb) bind(srgb, decals?.atlas ?? NO_DECAL_ATLAS());
  const projector = textures.get('light_projector_atlas');
  if (projector) bind(projector, lightProjectorAtlas ?? decals?.atlas ?? NO_DECAL_ATLAS());
}
