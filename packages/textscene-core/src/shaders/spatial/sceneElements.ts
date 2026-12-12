import * as THREE from 'three';
import { BLEND_SHAPES } from './blendShapeVertex.js';
import type { TextureNode } from 'three/webgpu';
import { writeBindings, type Binding } from '../uniforms/bindingTable.js';
import { FrameRows } from '../template/frameRows.js';
import { placeholderOf } from '../template/placeholderTextures.js';
import { skyLayersTextureNode } from '../sky/radianceTextureNode.js';
import type { BuffersApart } from '../template/templateBuffers.js';
import type { RowBlock } from '../template/rowBlock.js';
import { ClusterElement } from '../../godot/rendering/clusterElement.js';
import { buildCluster, tilesAcross, type Cluster, type ClusterBox } from './cluster/cluster.js';
import { DecalBuffer, type ShownDecals } from './decals.js';
import { bindLightmapTextures, lightmapWords, type LightmapSource } from './lightmaps.js';
import { reflectionWords, type ReflectionProbe, type ReflectionProbes } from './reflectionProbes.js';
import { positionalLightWords, type PositionalLight } from './positionalLights.js';
import type { SpatialFrame } from './spatialBindings.js';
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

/**
 * The Forward+ buffers apart from a program's rows: the instance is the one `base_index` picks (`:353`).
 */
export const FORWARD_BUFFERS_APART: BuffersApart = {
  frame: new Set(FRAME_BUFFERS),
  textures: new Set(['transforms', BLEND_SHAPES]),
  uniformBlocks: new Map([['instances', 1]]),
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
  readonly view: Float32Array;
  readonly projection: Float32Array;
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

/** The shader module imports no `utils/` (ADR-0072), so it keeps its own loops. */
function holdsFloats(held: Float32Array, elements: readonly number[]): boolean {
  for (let index = 0; index < held.length; index++)
    if (held[index] !== Math.fround(elements[index]!)) return false;
  return true;
}

function sameWords(a: Uint32Array, b: Uint32Array): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (a[index] !== b[index]) return false;
  return true;
}

/** A light's box scales with its node, which its row does not hold. */
function sameBoxes(a: readonly ClusterBox[], b: readonly ClusterBox[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) {
    const [boxA, boxB] = [a[index]!, b[index]!];
    if (!boxA.transform.equals(boxB.transform) || !boxA.halfSize.equals(boxB.halfSize)) return false;
  }
  return true;
}

/** The cluster and the rows of the elements one render shows. */
class ElementFrame {
  readonly rows = new FrameRows(FRAME_BUFFERS);
  private lightmapWords: Uint32Array = NO_WORDS;
  private omniWords: Uint32Array = NO_WORDS;
  private spotWords: Uint32Array = NO_WORDS;
  private areaWords: Uint32Array = NO_WORDS;
  private lightBoxes: readonly ClusterBox[] = [];
  /** Whether `cluster` marks any box. */
  private hasBoxes = false;
  private readonly decals = new DecalBuffer();
  cluster: Cluster;
  private readonly key: ElementKey = {
    view: new Float32Array(16),
    projection: new Float32Array(16),
    width: 0,
    height: 0,
    reflectionProbes: undefined,
    decals: undefined,
    lightmaps: undefined,
    lightmapCaptures: undefined,
    positionalLights: undefined,
  };

  constructor() {
    this.cluster = buildCluster({ camera: new THREE.PerspectiveCamera(), width: 1, height: 1 }, []);
    this.rows.write('cluster_buffer', this.cluster.words);
  }

  /** Builds the rows for `frame`, unless they were built for the same view and elements. */
  update(frame: SpatialFrame): void {
    if (this.holds(frame)) return;
    const isSameView = this.holdsView(frame);
    const isDecalsChanged = this.decals.pack(frame.decals?.sources ?? [], frame.camera.matrixWorld);
    const isLightsChanged = this.writeLights(frame);
    const isClusterHeld =
      isSameView &&
      !isDecalsChanged &&
      !isLightsChanged &&
      this.key.reflectionProbes === frame.reflectionProbes;
    if (!isSameView || this.key.lightmaps !== frame.lightmaps) this.writeLightmaps(frame);
    if (this.key.lightmapCaptures !== frame.lightmapCaptures)
      this.rows.write('lightmap_captures', frame.lightmapCaptures ?? NO_WORDS);
    this.remember(frame);
    if (!isClusterHeld) this.writeClusterElements(frame);
  }

  /** Each cull shows a new list of lightmaps, so only new words upload the texture. */
  private writeLightmaps({ lightmaps, camera }: SpatialFrame): void {
    const words = lightmapWords(lightmaps ?? [], camera.matrixWorld);
    if (sameWords(words, this.lightmapWords)) return;
    this.lightmapWords = words;
    this.rows.write('lightmaps', words);
  }

  /** Only new words upload the texture, as each render shows a new list. True when a word or box changed. */
  private writeLights({ positionalLights, camera }: SpatialFrame): boolean {
    const { omni, spot, area, boxes } = positionalLightWords(
      positionalLights ?? NO_LIGHTS,
      camera.matrixWorld
    );
    const isBoxesChanged = !sameBoxes(boxes, this.lightBoxes);
    this.lightBoxes = boxes;
    const isOmniChanged = !sameWords(omni, this.omniWords);
    const isSpotChanged = !sameWords(spot, this.spotWords);
    const isAreaChanged = !sameWords(area, this.areaWords);
    if (isOmniChanged) this.rows.write('omni_lights', (this.omniWords = omni));
    if (isSpotChanged) this.rows.write('spot_lights', (this.spotWords = spot));
    if (isAreaChanged) this.rows.write('area_lights', (this.areaWords = area));
    return isOmniChanged || isSpotChanged || isAreaChanged || isBoxesChanged;
  }

  /** The cluster and the rows of the probes and decals it indexes beside the lights. */
  private writeClusterElements(frame: SpatialFrame): void {
    const { camera, reflectionProbes } = frame;
    const probes = reflectionProbes?.probes ?? [];
    const boxes = [...this.lightBoxes, ...probes.map(probeBox), ...this.decals.boxes];
    // A cluster of no box is all zeros for any view of the same tiles.
    if (boxes.length > 0 || this.hasBoxes || !this.holdsTiles(frame)) {
      this.cluster = buildCluster(frame, boxes);
      this.rows.write('cluster_buffer', this.cluster.words);
      this.hasBoxes = boxes.length > 0;
    }
    this.rows.write(
      'reflections',
      reflectionWords(probes, camera.matrixWorld, reflectionProbes?.renderExposure ?? null)
    );
    this.rows.write('decals', this.decals.words);
  }

  private holdsTiles({ width, height }: SpatialFrame): boolean {
    return tilesAcross(width) === this.cluster.width && tilesAcross(height) === this.cluster.height;
  }

  /** Whether the rows were built for this render: each render shows a new set of decals. */
  private holds(frame: SpatialFrame): boolean {
    return (
      this.key.decals === frame.decals &&
      this.key.lightmaps === frame.lightmaps &&
      this.key.lightmapCaptures === frame.lightmapCaptures &&
      this.key.reflectionProbes === frame.reflectionProbes &&
      this.key.positionalLights === frame.positionalLights &&
      this.holdsView(frame)
    );
  }

  private holdsView({ camera, width, height }: SpatialFrame): boolean {
    const { key } = this;
    return (
      key.width === width &&
      key.height === height &&
      holdsFloats(key.view, camera.matrixWorld.elements) &&
      holdsFloats(key.projection, camera.projectionMatrix.elements)
    );
  }

  private remember(frame: SpatialFrame): void {
    const { camera, width, height, reflectionProbes, decals, lightmaps, lightmapCaptures, positionalLights } =
      frame;
    const { key } = this;
    key.view.set(camera.matrixWorld.elements);
    key.projection.set(camera.projectionMatrix.elements);
    key.width = width;
    key.height = height;
    key.reflectionProbes = reflectionProbes;
    key.decals = decals;
    key.lightmaps = lightmaps;
    key.lightmapCaptures = lightmapCaptures;
    key.positionalLights = positionalLights;
  }
}

function probeBox(probe: ReflectionProbe): ClusterBox {
  return {
    type: ClusterElement.REFLECTION_PROBE,
    transform: probe.transform,
    halfSize: probe.size.clone().multiplyScalar(0.5),
  };
}

/** Written only by `bindSceneElements`: the elements of the last colour draw's render. */
const elementFrame = new ElementFrame();

/**
 * Points `spatial` at the cluster, the rows and the atlases of the elements `frame` shows.
 * @perFrame
 */
export function bindSceneElements(spatial: TranspiledSpatial, frame: SpatialFrame): void {
  writeBindings(CLUSTER_BINDINGS, spatial.uniforms, showSceneElements(spatial.buffers, frame));
  bindReflectionAtlas(spatial.textures, frame.reflectionProbes);
  bindDecalAtlases(spatial.textures, frame);
  bindLightmapTextures(spatial.textures, frame.drawnLightmap);
}

/**
 * Points `buffers` at the rows of the elements `frame` shows, and answers the cluster that indexes them.
 * @perFrame
 */
export function showSceneElements(buffers: ReadonlyMap<string, RowBlock>, frame: SpatialFrame): Cluster {
  elementFrame.update(frame);
  elementFrame.rows.show(buffers, frame.renderer);
  return elementFrame.cluster;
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
function bindReflectionAtlas(textures: ReadonlyMap<string, TextureNode>, probes?: ReflectionProbes): void {
  const node = textures.get(REFLECTION_ATLAS);
  if (node) node.value = probes?.atlas ?? NO_ATLAS();
}

const NO_DECAL_ATLAS = (): THREE.Texture => placeholderOf('texture2D');

/** Binds each view of the decal atlas, or placeholders for a render with no decals or projectors. */
function bindDecalAtlases(
  textures: ReadonlyMap<string, TextureNode>,
  { decals, lightProjectorAtlas }: SpatialFrame
): void {
  const linear = textures.get('decal_atlas');
  if (linear) linear.value = decals?.linearAtlas ?? NO_DECAL_ATLAS();
  const srgb = textures.get('decal_atlas_srgb');
  if (srgb) srgb.value = decals?.atlas ?? NO_DECAL_ATLAS();
  const projector = textures.get('light_projector_atlas');
  if (projector) projector.value = lightProjectorAtlas ?? decals?.atlas ?? NO_DECAL_ATLAS();
}
