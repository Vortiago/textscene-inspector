import * as THREE from 'three';
import { TRAIL_MIN_BONE_WEIGHT } from '../../../../godot/rendering/particleFlags';
import { PARTICLE_COLOR_OFFSET } from '../../../shared/particles3d/particleBuffer';
import {
  VERTEX_STAGE_BONES_ATTRIBUTE,
  VERTEX_STAGE_WEIGHTS_ATTRIBUTE,
  vertexStageBones,
} from '../../../../shaders/spatial/meshAttributes';
import { PARTICLE_INSTANCE_FLOATS } from '../../../../godot/scene/cpuParticles.js';
import { fullIndexCount } from '../../../../resources/meshes/surfaceLods';

/** The attributes the skin rewrites. The rest copy to every particle as they are. */
const SKINNED = new Set([
  'position',
  'normal',
  'skinIndex',
  'skinWeight',
  VERTEX_STAGE_BONES_ATTRIBUTE,
  VERTEX_STAGE_WEIGHTS_ATTRIBUTE,
  'color',
]);

/** `source` once a particle, skinned in place by each write from its section rows with the bind pose. */
export class TrailSkin {
  readonly geometry = new THREE.BufferGeometry();
  private readonly skin: Skin;
  private readonly skinned: Skinned;

  constructor(
    source: THREE.BufferGeometry,
    private readonly particles: number
  ) {
    this.skin = skinOf(source);
    const vertexCount = this.skin.positions.count;
    this.skinned = {
      positions: new Float32Array(particles * vertexCount * 3),
      normals: this.skin.normals ? new Float32Array(particles * vertexCount * 3) : null,
      colours: new Float32Array(particles * vertexCount * 4),
    };
    const { geometry, skinned } = this;
    geometry.setAttribute('position', new THREE.BufferAttribute(skinned.positions, 3));
    if (skinned.normals) geometry.setAttribute('normal', new THREE.BufferAttribute(skinned.normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(skinned.colours, 4));
    for (const [name, attribute] of Object.entries(source.attributes)) {
      if (!SKINNED.has(name))
        geometry.setAttribute(name, repeated(attribute as THREE.BufferAttribute, particles));
    }
    geometry.setIndex(repeatedIndex(source, vertexCount, particles));
  }

  /**
   * Skins each copy by the `sections` rows of its particle in `copies`.
   * @perFrame
   */
  write(copies: Float32Array, sections: number): void {
    const { skin, skinned } = this;
    const vertexCount = skin.positions.count;
    skinned.colours.fill(0);
    for (let particle = 0; particle < this.particles; particle++) {
      for (let vertex = 0; vertex < vertexCount; vertex++)
        skinVertex(skin, vertex, copies, particle * sections, particle * vertexCount + vertex, skinned);
    }
    this.geometry.getAttribute('position').needsUpdate = true;
    this.geometry.getAttribute('color').needsUpdate = true;
    if (skinned.normals) this.geometry.getAttribute('normal').needsUpdate = true;
  }
}

interface Skin {
  positions: THREE.BufferAttribute;
  normals: THREE.BufferAttribute | null;
  colours: THREE.BufferAttribute | null;
  indices: THREE.BufferAttribute;
  weights: THREE.BufferAttribute;
}

/** What the skin writes: three arrays of `vertexCount * particles` entries. */
interface Skinned {
  positions: Float32Array;
  normals: Float32Array | null;
  colours: Float32Array;
}

function skinOf(source: THREE.BufferGeometry): Skin {
  // The trail shader reads `bone_attrib` and `weight_attrib`.
  const bones = vertexStageBones(source);
  if (!bones) throw new Error('expected a surface with bones and weights, got none');
  const indices = bones.indices as THREE.BufferAttribute;
  const weights = bones.weights as THREE.BufferAttribute;
  return {
    positions: source.getAttribute('position') as THREE.BufferAttribute,
    normals: (source.getAttribute('normal') as THREE.BufferAttribute | undefined) ?? null,
    colours: (source.getAttribute('color') as THREE.BufferAttribute | undefined) ?? null,
    indices,
    weights,
  };
}

/**
 * One vertex of one particle, written at `out`: `Σ weight * (M * position)`, `normalize(Σ weight *
 * (mat3(M) * normal))` and the vertex colour times `Σ weight * colour[bone]`, over the bone slots
 * that count.
 * @perFrame
 */
function skinVertex(
  skin: Skin,
  vertex: number,
  copies: Float32Array,
  firstRow: number,
  out: number,
  skinned: Skinned
): void {
  const { positions, normals, colours } = skinned;
  const x = skin.positions.getX(vertex);
  const y = skin.positions.getY(vertex);
  const z = skin.positions.getZ(vertex);
  const nx = skin.normals ? skin.normals.getX(vertex) : 0;
  const ny = skin.normals ? skin.normals.getY(vertex) : 0;
  const nz = skin.normals ? skin.normals.getZ(vertex) : 0;
  let px = 0;
  let py = 0;
  let pz = 0;
  let qx = 0;
  let qy = 0;
  let qz = 0;
  for (let slot = 0; slot < 4; slot++) {
    const weight = skin.weights.getComponent(vertex, slot);
    if (slot > 0 && weight <= TRAIL_MIN_BONE_WEIGHT) continue;
    const at = (firstRow + skin.indices.getComponent(vertex, slot)) * PARTICLE_INSTANCE_FLOATS;
    px += weight * (copies[at]! * x + copies[at + 1]! * y + copies[at + 2]! * z + copies[at + 3]!);
    py += weight * (copies[at + 4]! * x + copies[at + 5]! * y + copies[at + 6]! * z + copies[at + 7]!);
    pz += weight * (copies[at + 8]! * x + copies[at + 9]! * y + copies[at + 10]! * z + copies[at + 11]!);
    qx += weight * (copies[at]! * nx + copies[at + 1]! * ny + copies[at + 2]! * nz);
    qy += weight * (copies[at + 4]! * nx + copies[at + 5]! * ny + copies[at + 6]! * nz);
    qz += weight * (copies[at + 8]! * nx + copies[at + 9]! * ny + copies[at + 10]! * nz);
    for (let channel = 0; channel < 4; channel++) {
      colours[out * 4 + channel]! += weight * copies[at + PARTICLE_COLOR_OFFSET + channel]!;
    }
  }
  positions[out * 3] = px;
  positions[out * 3 + 1] = py;
  positions[out * 3 + 2] = pz;
  if (normals) {
    const length = Math.hypot(qx, qy, qz) || 1;
    normals[out * 3] = qx / length;
    normals[out * 3 + 1] = qy / length;
    normals[out * 3 + 2] = qz / length;
  }
  for (let channel = 0; channel < 4; channel++) {
    const own =
      skin.colours && channel < skin.colours.itemSize ? skin.colours.getComponent(vertex, channel) : 1;
    colours[out * 4 + channel]! *= own;
  }
}

function repeated(attribute: THREE.BufferAttribute, times: number): THREE.BufferAttribute {
  const array = new (attribute.array.constructor as new (length: number) => THREE.TypedArray)(
    attribute.array.length * times
  );
  for (let time = 0; time < times; time++) array.set(attribute.array, time * attribute.array.length);
  return new THREE.BufferAttribute(array, attribute.itemSize, attribute.normalized);
}

/** The index of `times` copies of the full surfaces, a typed array wide enough for every merged vertex. */
function repeatedIndex(
  source: THREE.BufferGeometry,
  vertexCount: number,
  times: number
): THREE.BufferAttribute {
  const index = source.getIndex();
  const length = index ? fullIndexCount(source) : vertexCount;
  const merged = new (times * vertexCount > 65535 ? Uint32Array : Uint16Array)(times * length);
  for (let time = 0; time < times; time++) {
    for (let i = 0; i < length; i++) {
      merged[time * length + i] = (index ? index.getX(i) : i) + time * vertexCount;
    }
  }
  return new THREE.BufferAttribute(merged, 1);
}
