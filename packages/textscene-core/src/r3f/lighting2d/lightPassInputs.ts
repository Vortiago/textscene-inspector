import { Material, Object3D } from 'three';
import type * as THREE from 'three';
import type { AccumulationList, PassMesh } from './lightAccumulationPass.js';
import { listWindow } from './lightListWindow.js';
import { LIGHT_PASS_LAYER } from './lightPassLayers.js';
import type { Rect2 } from '../../godot/math/rect2.js';
import { drawsInstances } from '../bounds.js';

/** What the pass draws from besides its targets. */
export interface LightPassFrame {
  readonly camera: THREE.Camera;
  readonly lists: readonly AccumulationList[];
  readonly passMeshes: ReadonlySet<PassMesh>;
  readonly canvasModulate: { r: number; g: number; b: number };
  readonly resolution: THREE.Vector2;
  readonly windows: ReadonlyMap<string, Rect2>;
}

/** The numbers of the last drawn frame: a frame that reads the same keeps its buffers (ADR-0095). */
export class LightPassInputs {
  /** Written by `drawIfChanged` once a draw returns, cleared by `forget`. */
  private keptLists: readonly AccumulationList[] | null = null;
  private kept = new FrameNumbers();
  private read = new FrameNumbers();

  /** Runs `draw` on `arg` unless `frame` reads as the kept frame, and keeps `frame` once `draw` returns. */
  drawIfChanged<A>(frame: LightPassFrame, draw: (arg: A) => void, arg?: A): void {
    this.read.clear();
    refreshWorldMatrices(frame);
    const isReadable = readFrame(frame, this.read);
    if (isReadable && this.keptLists === frame.lists && this.kept.equals(this.read)) return;
    // A draw that throws leaves part of a frame in the buffers, so nothing stays kept.
    this.forget();
    draw(arg as A);
    if (!isReadable) return;
    this.keptLists = frame.lists;
    const kept = this.read;
    this.read = this.kept;
    this.kept = kept;
  }

  /** Forgets the kept frame: the buffers no longer hold it. */
  forget(): void {
    this.keptLists = null;
  }
}

/** A frame's numbers in storage kept between frames: an array cleared to length 0 frees its storage. */
class FrameNumbers {
  private values = new Float64Array(256);
  private count = 0;
  /** False once a value that no number follows has been read. */
  isReadable = true;

  clear(): void {
    this.count = 0;
    this.isReadable = true;
  }

  add(value: number): this {
    if (this.count === this.values.length) {
      const grown = new Float64Array(this.values.length * 2);
      grown.set(this.values);
      this.values = grown;
    }
    this.values[this.count++] = value;
    return this;
  }

  addAll(numbers: ArrayLike<number>): this {
    for (let i = 0; i < numbers.length; i += 1) this.add(numbers[i]!);
    return this;
  }

  /** `Object.is`, so a NaN on both sides reads as the same. */
  equals(other: FrameNumbers): boolean {
    if (this.count !== other.count) return false;
    for (let i = 0; i < this.count; i += 1) if (!Object.is(this.values[i], other.values[i])) return false;
    return true;
  }
}

/** The array a class's `toArray` fills, kept for the class: it writes the same lanes each time. */
const lanesOfClass = new Map<unknown, number[]>();

/** @perFrame */
function lanesFor(value: object): number[] {
  let lanes = lanesOfClass.get(value.constructor);
  if (!lanes) lanesOfClass.set(value.constructor, (lanes = []));
  return lanes;
}

/**
 * A write this frame moves a light mesh before a render refreshes it. The host refreshes the camera.
 * @perFrame
 */
function refreshWorldMatrices({ passMeshes }: LightPassFrame): void {
  passMeshes.forEach(refreshWorldMatrix);
}

/** @perFrame */
function refreshWorldMatrix({ mesh }: PassMesh): void {
  mesh.updateWorldMatrix(true, false);
}

/**
 * False when the frame holds a value whose change its numbers cannot show.
 * @perFrame
 */
function readFrame(frame: LightPassFrame, out: FrameNumbers): boolean {
  const { camera, lists, passMeshes, canvasModulate, resolution, windows } = frame;
  out.add(resolution.x).add(resolution.y).add(canvasModulate.r).add(canvasModulate.g).add(canvasModulate.b);
  out.addAll(camera.projectionMatrix.elements);
  out.addAll(camera.matrixWorldInverse.elements);
  for (let i = 0; i < lists.length; i++) readWindow(listWindow(lists[i]!.placementIds, windows), out);
  passMeshes.forEach(readPassMeshInto, out);
  return out.isReadable;
}

/** @perFrame */
function readPassMeshInto(this: FrameNumbers, passMesh: PassMesh): void {
  if (this.isReadable && !readPassMesh(passMesh, this)) this.isReadable = false;
}

/** @perFrame */
function readWindow(window: Rect2 | null, out: FrameNumbers): void {
  if (window) out.add(1).add(window.x).add(window.y).add(window.w).add(window.h);
  else out.add(0);
}

/** The camera mask the pass draws with, which a mesh or a group must share to count in it. */
const PASS_LAYER_MASK = 1 << LIGHT_PASS_LAYER;

/** @perFrame */
function readPassMesh({ mesh, ordinal, role }: PassMesh, out: FrameNumbers): boolean {
  if (isUnreadableObject(mesh)) return false;
  out
    .add(mesh.id)
    .add(ordinal)
    .add(role === 'lit' ? 1 : 0)
    .add(mesh.renderOrder)
    .add(mesh.layers.mask);
  out.add(mesh.frustumCulled ? 1 : 0);
  readAncestors(mesh, out);
  out.addAll(mesh.matrixWorld.elements);
  const { geometry, material } = mesh as THREE.Object3D & {
    geometry?: THREE.BufferGeometry;
    material?: THREE.Material | THREE.Material[];
  };
  if (geometry && !readGeometry(geometry, out)) return false;
  if (Array.isArray(material)) return false;
  return material ? readMaterial(material, out) : true;
}

/**
 * Instances, bones and a render hook, which a batch draws through, are state no number here follows.
 * @perFrame
 */
function isUnreadableObject(mesh: THREE.Object3D): boolean {
  const kind = mesh as Partial<Record<'isInstancedMesh' | 'isSkinnedMesh', boolean>>;
  if (kind.isInstancedMesh || kind.isSkinnedMesh || drawsInstances(mesh)) return true;
  const hooks = Object3D.prototype;
  return mesh.onBeforeRender !== hooks.onBeforeRender || mesh.onAfterRender !== hooks.onAfterRender;
}

/**
 * Ancestors shown, the root, and the nearest pass-layer group's order (r187 `WebGLRenderer.js:1877`).
 * @perFrame
 */
function readAncestors(mesh: THREE.Object3D, out: FrameNumbers): void {
  let isShown = true;
  let groupOrder = 0;
  let hasGroup = false;
  let root = mesh;
  for (let parent = mesh.parent; parent; parent = parent.parent) {
    root = parent;
    if (!parent.visible) isShown = false;
    if (!hasGroup && (parent as THREE.Group).isGroup && (parent.layers.mask & PASS_LAYER_MASK) !== 0) {
      groupOrder = parent.renderOrder;
      hasGroup = true;
    }
  }
  out
    .add(isShown ? 1 : 0)
    .add(groupOrder)
    .add(root.id);
}

/**
 * An attribute swapped in starts at version 0 again, so each one reads as its id and version.
 * @perFrame
 */
function readGeometry(geometry: THREE.BufferGeometry, out: FrameNumbers): boolean {
  // Morph targets weigh in through the mesh's influences, which no version follows.
  for (const name in geometry.morphAttributes)
    if (Object.hasOwn(geometry.morphAttributes, name)) return false;
  const { drawRange, index, groups } = geometry;
  out.add(drawRange.start).add(drawRange.count);
  readBoundingSphere(geometry, out);
  out.add((geometry as THREE.InstancedBufferGeometry).instanceCount ?? NaN);
  for (let i = 0; i < groups.length; i++)
    out
      .add(groups[i]!.start)
      .add(groups[i]!.count)
      .add(groups[i]!.materialIndex ?? -1);
  if (index) out.add(index.id).add(index.version);
  for (const name in geometry.attributes) {
    const attribute = geometry.attributes[name]!;
    // An interleaved attribute has no id of its own, so its swap shows in no number.
    if ('isInterleavedBufferAttribute' in attribute) return false;
    out.add(attribute.id).add(attribute.version).add(attribute.count).add(attribute.itemSize);
    out
      .add(attribute.normalized ? 1 : 0)
      .add((attribute as THREE.InstancedBufferAttribute).meshPerAttribute ?? NaN);
  }
  return true;
}

/**
 * Culling and the depth sort read the sphere, which a write replaces with no version.
 * @perFrame
 */
function readBoundingSphere(geometry: THREE.BufferGeometry, out: FrameNumbers): void {
  // Computed here as three would at the draw, so the first read and the next one agree.
  if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
  const { center, radius } = geometry.boundingSphere!;
  out.add(center.x).add(center.y).add(center.z).add(radius);
}

type PassMaterial = THREE.ShaderMaterial & { transmission?: number };

/** @perFrame */
function readMaterial(material: THREE.Material, out: FrameNumbers): boolean {
  if (isUnreadableMaterial(material)) return false;
  const shader = material as PassMaterial;
  readBlend(shader, out);
  readDepthAndStencil(shader, out);
  out
    .add(shader.id)
    .add(shader.version)
    .add(shader.visible ? 1 : 0)
    .add(shader.side)
    .add(shader.forceSinglePass ? 1 : 0);
  out
    .add(shader.transparent ? 1 : 0)
    .add(shader.transmission ?? 0)
    .add(shader.colorWrite ? 1 : 0);
  out
    .add(shader.alphaTest)
    .add(shader.alphaToCoverage ? 1 : 0)
    .add(shader.wireframe ? 1 : 0)
    .add(shader.wireframeLinewidth);
  for (const name in shader.uniforms) if (!readValue(shader.uniforms[name]!.value, out)) return false;
  return true;
}

/**
 * Inputs outside `uniforms`, scene lights, fog, clipping, uniform groups and hooks show in no number.
 * @perFrame
 */
function isUnreadableMaterial(material: THREE.Material): boolean {
  const shader = material as Partial<THREE.ShaderMaterial>;
  if (!shader.isShaderMaterial || shader.lights || shader.fog || shader.clipping) return true;
  if ((shader.clippingPlanes?.length ?? 0) > 0 || (shader.uniformsGroups?.length ?? 0) > 0) return true;
  return material.onBeforeRender !== Material.prototype.onBeforeRender;
}

/** @perFrame */
function readBlend(material: THREE.Material, out: FrameNumbers): void {
  out.add(material.blending).add(material.blendEquation).add(material.blendSrc).add(material.blendDst);
  out
    .add(material.blendEquationAlpha ?? -1)
    .add(material.blendSrcAlpha ?? -1)
    .add(material.blendDstAlpha ?? -1);
  out.add(material.blendAlpha).add(material.premultipliedAlpha ? 1 : 0);
  const { r, g, b } = material.blendColor;
  out.add(r).add(g).add(b);
}

/** @perFrame */
function readDepthAndStencil(material: THREE.Material, out: FrameNumbers): void {
  out
    .add(material.depthTest ? 1 : 0)
    .add(material.depthWrite ? 1 : 0)
    .add(material.depthFunc);
  out
    .add(material.polygonOffset ? 1 : 0)
    .add(material.polygonOffsetFactor)
    .add(material.polygonOffsetUnits);
  out
    .add(material.stencilWrite ? 1 : 0)
    .add(material.stencilFunc)
    .add(material.stencilRef)
    .add(material.stencilFuncMask);
  out
    .add(material.stencilWriteMask)
    .add(material.stencilFail)
    .add(material.stencilZFail)
    .add(material.stencilZPass);
}

/**
 * A refill bumps a texture's version, but a render target's texels change with none.
 * @perFrame
 */
function readValue(value: unknown, out: FrameNumbers): boolean {
  if (typeof value === 'number') out.add(value);
  else if (typeof value === 'boolean') out.add(value ? 1 : 0);
  else if (value === null || value === undefined) out.add(NaN);
  else if (Array.isArray(value)) {
    // The length first, so an array that shrinks beside one that grows reads as a change.
    out.add(value.length);
    for (let i = 0; i < value.length; i++) if (!readValue(value[i], out)) return false;
    return true;
  } else if ((value as THREE.Texture).isTexture) {
    const texture = value as THREE.Texture;
    if (texture.isRenderTargetTexture) return false;
    out.add(texture.id).add(texture.version);
  } else if (typeof (value as { toArray?: unknown }).toArray === 'function') {
    const lanes = lanesFor(value);
    (value as { toArray(array: number[], offset: number): unknown }).toArray(lanes, 0);
    out.addAll(lanes);
  } else return false;
  return true;
}
