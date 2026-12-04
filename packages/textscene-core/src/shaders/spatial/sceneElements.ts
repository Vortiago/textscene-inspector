import * as THREE from 'three';
import type { TextureNode } from 'three/webgpu';
import { writeBindings, type Binding } from '../uniforms/bindingTable.js';
import { FrameRows } from '../template/frameRows.js';
import { placeholderOf } from '../template/placeholderTextures.js';
import { skyLayersTextureNode } from '../sky/radianceTextureNode.js';
import type { BuffersApart } from '../template/templateBuffers.js';
import { buildCluster, ClusterElement, type Cluster, type ClusterBox } from './cluster/cluster.js';
import { reflectionWords, type ReflectionProbes } from './reflectionProbes.js';
import type { SpatialFrame } from './spatialBindings.js';
import type { TranspiledSpatial } from './transpileSpatial.js';

/** Every buffer one render writes for all its draws: the cluster and the rows it indexes. */
const FRAME_BUFFERS = [
  'cluster_buffer',
  'omni_lights',
  'spot_lights',
  'reflections',
  'decals',
  'lightmaps',
  'lightmap_captures',
] as const;

/** The Forward+ buffers held apart from a program's own rows: one texture a frame, one sampler. */
export const FORWARD_BUFFERS_APART: BuffersApart = { frame: new Set(FRAME_BUFFERS) };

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
}

/** The cluster and the rows of the elements one render shows. */
class ElementFrame {
  readonly rows = new FrameRows(FRAME_BUFFERS);
  cluster: Cluster;
  private readonly key: ElementKey = {
    view: new Float32Array(16),
    projection: new Float32Array(16),
    width: 0,
    height: 0,
    reflectionProbes: undefined,
  };

  constructor() {
    this.cluster = buildCluster({ camera: new THREE.PerspectiveCamera(), width: 1, height: 1 }, []);
    this.rows.write('cluster_buffer', this.cluster.words);
  }

  /** Builds the rows for `frame`, unless they were built for the same view and elements. */
  update(frame: SpatialFrame): void {
    if (this.holds(frame)) return;
    const { camera, reflectionProbes } = frame;
    const boxes: ClusterBox[] = (reflectionProbes?.probes ?? []).map((probe) => ({
      type: ClusterElement.REFLECTION_PROBE,
      transform: probe.transform,
      halfSize: probe.size.clone().multiplyScalar(0.5),
    }));
    this.cluster = buildCluster(frame, boxes);
    this.rows.write('cluster_buffer', this.cluster.words);
    const probes = reflectionProbes?.probes ?? [];
    this.rows.write(
      'reflections',
      reflectionWords(probes, camera.matrixWorld, reflectionProbes?.renderExposure ?? null)
    );
    this.remember(frame);
  }

  private holds({ camera, width, height, reflectionProbes }: SpatialFrame): boolean {
    const { key } = this;
    return (
      key.width === width &&
      key.height === height &&
      key.reflectionProbes === reflectionProbes &&
      sameElements(key.view, camera.matrixWorld.elements) &&
      sameElements(key.projection, camera.projectionMatrix.elements)
    );
  }

  private remember({ camera, width, height, reflectionProbes }: SpatialFrame): void {
    const { key } = this;
    key.view.set(camera.matrixWorld.elements);
    key.projection.set(camera.projectionMatrix.elements);
    key.width = width;
    key.height = height;
    key.reflectionProbes = reflectionProbes;
  }
}

function sameElements(held: Float32Array, elements: readonly number[]): boolean {
  for (let index = 0; index < held.length; index++)
    if (held[index] !== Math.fround(elements[index]!)) return false;
  return true;
}

/** Written only by `bindSceneElements`: the elements of the last render a draw read. */
const elementFrame = new ElementFrame();

/** Points `spatial` at the cluster, the rows and the atlases of the elements `frame` shows. */
export function bindSceneElements(spatial: TranspiledSpatial, frame: SpatialFrame): void {
  elementFrame.update(frame);
  elementFrame.rows.show(spatial.buffers);
  writeBindings(CLUSTER_BINDINGS, spatial.uniforms, elementFrame.cluster);
  bindReflectionAtlas(spatial.textures, frame.reflectionProbes);
}

export const REFLECTION_ATLAS = 'reflection_atlas';

const NO_ATLAS = (): THREE.DataArrayTexture => placeholderOf('texture2DArray') as THREE.DataArrayTexture;

/** The template's `reflection_atlas`: the capture bakes each texel at its Godot row, as a sky's. */
export function reflectionAtlasNode(): TextureNode {
  return skyLayersTextureNode(NO_ATLAS());
}

/** Binds the probes' atlas, or a placeholder for a render with none, which reads no probe. */
function bindReflectionAtlas(textures: ReadonlyMap<string, TextureNode>, probes?: ReflectionProbes): void {
  const node = textures.get(REFLECTION_ATLAS);
  if (node) node.value = probes?.atlas ?? NO_ATLAS();
}
