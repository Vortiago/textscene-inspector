import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import {
  gltfObjects,
  isGltfJsonObject,
  isTriangleList,
  type GltfJsonObject,
} from '../../../godot/import/gltf';
import { madeUpTangent } from '../../../godot/rendering/meshNormalTangent';
import { setShapeTangents } from '../../../shaders/spatial/shapeTangents';
import { primitiveJsonOf } from './primitiveJson';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** Each shape's `TANGENT` target, which GLTFLoader drops, added to the base's (`gltf_document.cpp:1856`). */
export async function addTargetTangents(
  root: THREE.Object3D,
  gltf: GLTF,
  ensuresTangents: boolean
): Promise<void> {
  const surfaces = new Map<THREE.BufferGeometry, (number | undefined)[]>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || surfaces.has(object.geometry)) return;
    if (!object.geometry.hasAttribute('position')) return;
    const primitive = primitiveJsonOf(object, gltf);
    const accessors = gltfObjects(primitive?.['targets']).map((target) =>
      typeof target['TANGENT'] === 'number' ? target['TANGENT'] : undefined
    );
    if (!primitive || accessors.every((index) => index === undefined)) return;
    const base = targetTangentBase(primitive, ensuresTangents);
    if (base === 'generated') return;
    if (base === 'madeUp') addMadeUpTangents(object.geometry);
    surfaces.set(object.geometry, accessors);
  });
  for (const [geometry, accessors] of surfaces)
    setShapeTangents(
      geometry,
      await Promise.all(accessors.map((index) => shapeOffsets(gltf, geometry, index)))
    );
}

/** The tangents a `TANGENT` target moves; a shape's generated ones win over it (`gltf_document.cpp:1898`). */
function targetTangentBase(
  primitive: GltfJsonObject,
  ensuresTangents: boolean
): 'own' | 'generated' | 'madeUp' {
  const attributes = isGltfJsonObject(primitive['attributes']) ? primitive['attributes'] : {};
  if (typeof attributes['TANGENT'] === 'number') return 'own';
  if (!ensuresTangents || !isTriangleList(primitive) || typeof attributes['NORMAL'] !== 'number')
    throw new Error('glTF: a primitive has a TANGENT target but no tangents (gltf_document.cpp:1859)');
  return typeof attributes['TEXCOORD_0'] === 'number' ? 'generated' : 'madeUp';
}

/** Without UVs the import's made-up tangents (`gltf_document.cpp:1720`) are the base the targets move. */
function addMadeUpTangents(geometry: THREE.BufferGeometry): void {
  const normal = geometry.getAttribute('normal');
  const tangents = new Float32Array(normal.count * 4);
  for (let vertex = 0; vertex < normal.count; vertex++)
    tangents.set(madeUpTangent([normal.getX(vertex), normal.getY(vertex), normal.getZ(vertex)]), vertex * 4);
  geometry.setAttribute('tangent', new THREE.BufferAttribute(tangents, 4));
}

/** A target without tangents moves none, so its shape keeps the base's. */
async function shapeOffsets(
  gltf: GLTF,
  geometry: THREE.BufferGeometry,
  accessor: number | undefined
): Promise<Attribute> {
  if (accessor !== undefined) return (await gltf.parser.getDependency('accessor', accessor)) as Attribute;
  return new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 3), 3);
}
