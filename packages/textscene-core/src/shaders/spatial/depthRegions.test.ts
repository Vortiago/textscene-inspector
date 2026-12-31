import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { generatedMaterial } from '../material/baseMaterialShader.js';
import { buffersRead, readScratch } from './buffersRead.js';
import { compileSpatial } from './compileSpatial.js';
import { DepthRegions } from './depthRegions.js';
import { VERTEX_ANGLE_ATTRIBUTE, withGodotAttributes } from './meshAttributes.js';
import {
  disposeSpatial,
  transpileSpatial,
  type SpatialOptions,
  type TranspiledSpatial,
} from './transpileSpatial.js';

const REMOTE = `shader_type spatial;
  render_mode unshaded;
  uniform sampler2D wall : hint_depth_texture, filter_nearest;
  void fragment() {
    ALBEDO = vec3(textureLod(wall, vec2(0.25, 0.7), 0.0).r);
  }`;

const made: TranspiledSpatial[] = [];

afterEach(() => {
  for (const spatial of made.splice(0)) disposeSpatial(spatial);
});

function authored(code: string) {
  const spatial = transpileSpatial(code);
  made.push(spatial);
  return spatial;
}

function fade(properties: Record<string, string> = {}, options: SpatialOptions = {}) {
  const shader = generatedMaterial(
    'StandardMaterial3D',
    {
      transparency: '1',
      shading_mode: '0',
      proximity_fade_enabled: 'true',
      ...properties,
    },
    {}
  );
  const result = compileSpatial(shader.surface.code, options, shader.depthVertex);
  if (!('spatial' in result)) throw new Error('expected a fading material', { cause: result });
  made.push(result.spatial);
  return result.spatial;
}

function view() {
  const camera = new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 100);
  camera.position.z = 10;
  camera.updateMatrixWorld();
  const target = new THREE.WebGLRenderTarget(800, 600, { samples: 4 });
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(withGodotAttributes(new THREE.PlaneGeometry()), fade().material);
  scene.add(mesh);
  const scratch = readScratch();
  const read = (from: THREE.Camera = camera) => {
    scene.updateMatrixWorld();
    return buffersRead(scene, from, scratch, target).depthRegions;
  };
  return { scene, mesh, target, camera, read };
}

function bounds(regions: readonly THREE.Box2[] | null): THREE.Box2 {
  expect(regions).toHaveLength(1);
  return regions![0]!;
}

function covers(box: THREE.Box2, x: number, y: number, width: number, height: number) {
  const drawn = new THREE.Box2(new THREE.Vector2(x, y), new THREE.Vector2(x + width, y + height));
  expect(box.containsBox(drawn)).toBe(true);
  const padding = box.getSize(new THREE.Vector2()).sub(drawn.getSize(new THREE.Vector2()));
  expect(Math.max(padding.x, padding.y)).toBeLessThan(12);
}

it('projects each fading mesh for the current camera', () => {
  const { mesh, camera, read, target } = view();
  mesh.position.set(2, 1, 0);
  covers(bounds(read()), 550, 350, 100, 100);
  camera.position.x = 2;
  camera.updateMatrixWorld();
  target.setSize(400, 300);
  covers(bounds(read()), 175, 175, 50, 50);
});

it('uses the framebuffer rows of each view that shares the scene', () => {
  const { mesh, camera, read } = view();
  mesh.position.y = 1;
  const inverted = camera.clone();
  inverted.projectionMatrix.elements[5] *= -1;
  covers(bounds(read(inverted)), 350, 150, 100, 100);
  covers(bounds(read()), 350, 350, 100, 100);
});

it('bounds the billboard in its drawn basis', () => {
  const { mesh, read } = view();
  mesh.rotation.y = Math.PI / 2;
  mesh.scale.set(3, 0.5, 1);
  mesh.material = fade({ billboard_mode: '1' }).material;
  covers(bounds(read()), 350, 250, 100, 100);
  mesh.material = fade({ billboard_mode: '1', billboard_keep_scale: 'true' }).material;
  covers(bounds(read()), 250, 275, 300, 50);
});

it('reads the latest positions and transform of the mesh', () => {
  const { mesh, read } = view();
  covers(bounds(read()), 350, 250, 100, 100);
  mesh.geometry.translate(1, 0, 0);
  mesh.scale.x = -2;
  covers(bounds(read()), 100, 250, 200, 100);
});

it('limits the work for sparse and overlapping readers', () => {
  const { scene, mesh, read } = view();
  const other = mesh.clone();
  scene.add(other);
  expect(read()).toHaveLength(1);
  other.position.x = 3;
  const regions = read();
  expect(regions).toHaveLength(2);
  expect(regions!.some((box) => box.containsPoint(new THREE.Vector2(550, 300)))).toBe(false);
});

it('keeps every small reader in a bounded number of copies as the camera pulls back', () => {
  const { scene, mesh, read } = view();
  mesh.scale.setScalar(0.1);
  const centres: THREE.Vector2[] = [];
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 20; column++) {
      const centre = new THREE.Vector2(20 + column * 40, 75 + row * 150);
      centres.push(centre);
      const reader = centres.length === 1 ? mesh : mesh.clone();
      reader.position.set((centre.x - 400) / 100, (centre.y - 300) / 100, 0);
      scene.add(reader);
    }
  }
  const regions = read();
  expect(regions).not.toBeNull();
  expect(regions!.length).toBeLessThanOrEqual(16);
  for (const centre of centres) {
    const sprite = new THREE.Box2().setFromCenterAndSize(centre, new THREE.Vector2(10, 10));
    expect(regions!.some((box) => box.containsBox(sprite))).toBe(true);
  }
  const pixels = regions!.reduce((sum, box) => sum + (box.max.x - box.min.x) * (box.max.y - box.min.y), 0);
  expect(pixels).toBeLessThan((800 * 600) / 2);
});

it('keeps a single full copy when readers cover the viewport', () => {
  const { mesh, read } = view();
  mesh.scale.set(8, 6, 1);
  expect(read()).toBeNull();
});

it('keeps the complete depth for an unbounded material', () => {
  const { mesh, read } = view();
  expect(read()).toHaveLength(1);
  for (const name of ['grow', 'fixed_size', 'use_fov_override', 'use_point_size', 'use_z_clip_scale']) {
    mesh.material = fade({ [name]: 'true' }).material;
    expect(read(), name).toBeNull();
  }
  mesh.material = fade({ refraction_enabled: 'true', proximity_fade_enabled: 'false' }).material;
  expect(read()).toBeNull();
});

it('restores the entire frame when a nonlocal reader becomes visible', () => {
  const { scene, mesh, read } = view();
  const other = new THREE.Mesh(mesh.geometry, authored(REMOTE).material);
  other.visible = false;
  scene.add(other);
  expect(read()).toHaveLength(1);
  other.visible = true;
  expect(read()).toBeNull();
  other.material = mesh.material;
  expect(read()).toHaveLength(1);
});

it('does not infer a footprint from matching shader text', () => {
  const { mesh, read } = view();
  const { surface } = generatedMaterial('ORMMaterial3D', { proximity_fade_enabled: 'true' }, {});
  mesh.material = authored(surface.code).material;
  expect(read()).toBeNull();
});

describe('camera and target fallbacks', () => {
  it('keeps the entire depth across the eye plane', () => {
    const { mesh, read } = view();
    mesh.rotation.y = Math.PI / 4;
    mesh.frustumCulled = false;
    const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.1, 100);
    camera.position.z = 5;
    camera.updateMatrixWorld();
    expect(read(camera)).toHaveLength(1);
    // The front edge crosses the viewport while the back edge passes behind the eye.
    camera.position.z = 0.15;
    camera.updateMatrixWorld();
    expect(read(camera)).toBeNull();
  });

  it('uses a full resolve for array cameras even when the parent sees the mesh', () => {
    const { mesh, read } = view();
    mesh.frustumCulled = false;
    const camera = new THREE.PerspectiveCamera();
    camera.position.z = 5;
    camera.updateMatrixWorld();
    expect(read(camera)).toHaveLength(1);
    const array = new THREE.ArrayCamera([camera]);
    array.position.copy(camera.position);
    array.updateMatrixWorld();
    expect(read(array)).toBeNull();
  });

  it('uses a full resolve for layered targets', () => {
    const { mesh, camera } = view();
    const target = new THREE.WebGLArrayRenderTarget(800, 600, 4);
    const scene = new THREE.Scene().add(mesh);
    expect(buffersRead(scene, camera, readScratch(), target).depthRegions).toBeNull();
  });
});

it('falls back on a partial viewport, a different position stream or an invalid coordinate', () => {
  const { mesh, read, target } = view();
  target.viewport.x = 8;
  expect(read()).toBeNull();
  target.viewport.x = 0;
  target.scissorTest = true;
  target.scissor.set(0, 0, 70, 80);
  expect(read()).toBeNull();
  target.scissorTest = false;
  const positions = mesh.geometry.getAttribute('position');
  mesh.geometry.setAttribute(VERTEX_ANGLE_ATTRIBUTE, positions.clone());
  expect(read()).toBeNull();
  mesh.geometry.setAttribute(VERTEX_ANGLE_ATTRIBUTE, positions);
  mesh.frustumCulled = false;
  positions.setX(0, NaN);
  expect(read()).toBeNull();
});

it('falls back when the billboard scale can overflow a float length', () => {
  const { mesh, camera, target } = view();
  mesh.scale.z = 2 ** 65;
  mesh.updateMatrixWorld();
  const depth = new DepthRegions();
  depth.add(mesh, 'scaled-billboard', camera, target);
  expect(depth.regions).toBeNull();
});

it('uses the full frame for instances and deformed vertices', () => {
  const { mesh, read } = view();
  for (const options of [
    { multiMesh: { is2D: false, usesColors: false, usesCustomData: false } },
    { skinned: true },
    { blendShapes: true },
    { renderingMethod: 'mobile' },
  ]) {
    mesh.material = fade({}, options).material;
    expect(read()).toBeNull();
  }
});

it('limits the number of projections in a dense scene', () => {
  class Positions extends THREE.Float32BufferAttribute {
    reads = 0;
    override getX(index: number): number {
      this.reads++;
      return super.getX(index);
    }
  }
  const { mesh, camera, target } = view();
  const positions = new Positions(mesh.geometry.getAttribute('position').array, 3);
  mesh.geometry.setAttribute('position', positions);
  mesh.geometry.setAttribute(VERTEX_ANGLE_ATTRIBUTE, positions);
  const depth = new DepthRegions();
  const addBatch = () => {
    for (let i = 0; i < 200; i++) depth.add(mesh, 'mesh', camera, target);
  };
  addBatch();
  expect(depth.regions).toBeNull();
  const reads = positions.reads;
  expect(reads).toBeGreaterThan(0);
  addBatch();
  expect(positions.reads).toBe(reads);
});

it('includes each corner of a tilted quad through an off-centre perspective lens', () => {
  const { mesh, target } = view();
  mesh.rotation.set(0.3, -0.8, 0.6);
  mesh.scale.set(-1, 0.8, 1);
  mesh.updateMatrixWorld();
  const camera = new THREE.PerspectiveCamera(65, 4 / 3, 0.1, 20);
  camera.setViewOffset(1000, 700, 30, 80, 800, 600);
  camera.position.set(3, 2, 4);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const depth = new DepthRegions();
  depth.add(mesh, 'mesh', camera, target);
  const box = bounds(depth.regions);
  for (const x of [-0.5, 0.5]) {
    for (const y of [-0.5, 0.5]) {
      const corner = mesh.localToWorld(new THREE.Vector3(x, y, 0)).project(camera);
      expect(box.containsPoint(new THREE.Vector2((corner.x + 1) * 400, (corner.y + 1) * 300))).toBe(true);
    }
  }
});

it('discards a fully clipped reader without dropping a visible one', () => {
  const { mesh, camera, target } = view();
  const depth = new DepthRegions();
  mesh.position.x = -12;
  mesh.updateMatrixWorld();
  depth.add(mesh, 'mesh', camera, target);
  mesh.position.x = 0;
  mesh.updateMatrixWorld();
  depth.add(mesh, 'mesh', camera, target);
  covers(bounds(depth.regions), 350, 250, 100, 100);
});

it('keeps an empty region set while only the bounding sphere intersects the view', () => {
  const { mesh, read } = view();
  const fade = mesh.material;
  expect(read()).toHaveLength(1);
  // The half width is 0.5 but the sphere extends 0.707 along X. The right clip plane is at 4.
  mesh.position.x = 4.6;
  expect(read()).toEqual([]);
  mesh.material = authored(REMOTE).material;
  expect(read()).toBeNull();
  mesh.material = fade;
  expect(read()).toEqual([]);
  mesh.position.x = 4.4;
  expect(read()).toHaveLength(1);
});

it('covers the full axis when opposite transforms can lose the projected position in float32', () => {
  const { mesh, camera, target } = view();
  mesh.position.x = camera.position.x = 1e8;
  mesh.updateMatrixWorld();
  camera.updateMatrixWorld();
  const depth = new DepthRegions();
  depth.add(mesh, 'mesh', camera, target);
  const region = bounds(depth.regions);
  expect(region.min.x).toBe(0);
  expect(region.max.x).toBe(800);
});
