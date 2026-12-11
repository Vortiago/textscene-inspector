import { Buffer } from 'node:buffer';
import { glbOf } from '../../packages/textscene-core/src/godot/testing/glb.mjs';
import { writeFileSync } from 'node:fs';
import { SphereGeometry } from 'three';
import { PNG } from 'pngjs';

const extension = 'KHR_materials_pbrSpecularGlossiness';
const factor = { diffuseFactor: [0.8, 0.2, 0.2, 1] };

function gradient(size, specular, opaque) {
  const image = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = Math.round((255 * x) / (size - 1));
      const v = Math.round((255 * y) / (size - 1));
      image.data.set(specular ? [u, u, u, opaque ? 255 : v] : [u, v, 128, 255], 4 * (y * size + x));
    }
  }
  return PNG.sync.write(image);
}

const ramps = { size: 64, opaque: false };
const rows = {
  matte: { material: { ...factor, glossinessFactor: 0 } },
  satin: { material: { ...factor, glossinessFactor: 0.5 } },
  gloss: { material: { ...factor, glossinessFactor: 1 } },
  white: { material: { ...factor, specularFactor: [1, 1, 1] } },
  dielectric: { material: { ...factor, specularFactor: [0.04, 0.04, 0.04] } },
  ramp: { images: ramps },
  tinted: { material: { specularFactor: [0.5, 0.5, 0.5] }, images: ramps },
  half: { material: { glossinessFactor: 0.5 }, images: ramps },
  opaque: { images: { ...ramps, opaque: true } },
  resized: { images: { ...ramps, size: 32 } },
};

function sphereGlb(row) {
  const chunks = [];
  const views = [];
  let length = 0;
  function append(data) {
    const buffer = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    views.push({ buffer: 0, byteOffset: length, byteLength: buffer.length });
    const padding = Buffer.alloc((4 - (buffer.length % 4)) % 4);
    chunks.push(buffer, padding);
    length += buffer.length + padding.length;
    return views.length - 1;
  }
  const sphere = new SphereGeometry(1, 48, 32);
  const accessors = [];
  function accessor(array, componentType, type, count, bounds = {}) {
    accessors.push({ bufferView: append(array), componentType, count, type, ...bounds });
    return accessors.length - 1;
  }
  const attributes = {};
  for (const [name, semantic, type] of [
    ['position', 'POSITION', 'VEC3'],
    ['normal', 'NORMAL', 'VEC3'],
    ['uv', 'TEXCOORD_0', 'VEC2'],
  ]) {
    const { array, count } = sphere.getAttribute(name);
    attributes[semantic] = accessor(
      array,
      5126,
      type,
      count,
      name === 'position' ? { min: [-1, -1, -1], max: [1, 1, 1] } : {}
    );
  }
  const indices = accessor(sphere.index.array, 5123, 'SCALAR', sphere.index.count);
  const material = { ...row.material };
  const json = {
    asset: { version: '2.0' },
    extensionsUsed: [extension],
    extensionsRequired: [extension],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes, indices, material: 0 }] }],
    materials: [{ extensions: { [extension]: material } }],
    accessors,
    bufferViews: views,
  };
  if (row.images) {
    json.images = [gradient(64, false, true), gradient(row.images.size, true, row.images.opaque)].map(
      (image) => ({ bufferView: append(image), mimeType: 'image/png' })
    );
    json.textures = [{ source: 0 }, { source: 1 }];
    material.diffuseTexture = { index: 0 };
    material.specularGlossinessTexture = { index: 1 };
  }
  json.buffers = [{ byteLength: length }];
  return glbOf(json, Buffer.concat(chunks));
}

const row = process.argv[2] ?? 'ramp';
if (!Object.hasOwn(rows, row)) throw new Error(`Unknown material row "${row}"`);
const output =
  process.argv[3] ?? new URL('../../scenes/fixtures/meshes/specular-glossiness.glb', import.meta.url);
writeFileSync(output, sphereGlb(rows[row]));
