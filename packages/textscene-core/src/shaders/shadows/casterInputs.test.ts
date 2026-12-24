import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { real } from '../../godot/variant/value/variant.js';
import { specialiseSpatial } from '../spatial/spatialBindings.js';
import { transpileSpatial } from '../spatial/transpileSpatial.js';
import { GlobalShaderUniforms } from '../uniforms/globalShaderUniforms.js';
import { InstanceUniforms } from '../uniforms/instanceUniforms.js';
import { setInstanceUniforms } from '../uniforms/instanceSlots.js';
import { parsedShader } from '../language/parseShader.js';
import { casterVersionOf } from './casterInputs.js';

function track(mesh: THREE.Mesh | THREE.Points | THREE.Line) {
  const scene = new THREE.Scene();
  mesh.castShadow = true;
  scene.add(mesh);
  let version = 0;
  function changed() {
    scene.updateMatrixWorld();
    const current = casterVersionOf(mesh);
    const changed = version !== current;
    version = current;
    return changed;
  }
  expect(changed()).toBe(true);
  return changed;
}

const shader = (source: string) => transpileSpatial('shader_type spatial;\n' + source);

describe('caster changes without a transform edit', () => {
  it('keeps refreshing a sampled render target whose writes are unknown to the host', () => {
    const target = new THREE.WebGLRenderTarget(4, 4);
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(),
      new THREE.MeshStandardMaterial({ map: target.texture, alphaTest: 0.5 })
    );
    const changed = track(mesh);
    expect(changed()).toBe(true);
    expect(changed()).toBe(true);
  });

  it('detects a changed vertex buffer or index with unchanged bounds', () => {
    const geometry = new THREE.BoxGeometry();
    const changed = track(new THREE.Mesh(geometry));
    expect(changed()).toBe(false);
    geometry.attributes.position!.needsUpdate = true;
    expect(changed()).toBe(true);
    geometry.index!.needsUpdate = true;
    expect(changed()).toBe(true);
    expect(changed()).toBe(false);
  });

  it('sees an instance or a morph weight move inside the same bounds', () => {
    const geometry = new THREE.BoxGeometry();
    const instances = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial(), 2);
    const changed = track(instances);
    expect(changed()).toBe(false);
    instances.setMatrixAt(0, new THREE.Matrix4().makeTranslation(1, 0, 0));
    instances.instanceMatrix.needsUpdate = true;
    expect(changed()).toBe(true);
    expect(changed()).toBe(false);
    instances.count = 1;
    expect(changed()).toBe(true);
    const morph = new THREE.BoxGeometry();
    morph.morphAttributes.position = [new THREE.BoxGeometry(2, 2, 2).attributes.position!];
    const mesh = new THREE.Mesh(morph);
    const deformed = track(mesh);
    expect(deformed()).toBe(false);
    mesh.morphTargetInfluences![0] = 0.5;
    expect(deformed()).toBe(true);
  });

  it('sees a bone move when the skeleton keeps its mesh and transform', () => {
    const bone = new THREE.Bone();
    const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry());
    mesh.add(bone);
    mesh.bind(new THREE.Skeleton([bone]));
    const changed = track(mesh);
    expect(changed()).toBe(false);
    bone.rotation.z = 0.5;
    expect(changed()).toBe(true);
    expect(changed()).toBe(false);
  });

  it('invalidates skinned lines and points when a joint moves behind a fixed instance box', () => {
    const bone = new THREE.Bone();
    const skeleton = new THREE.Skeleton([bone]);
    for (const part of [new THREE.Points(), new THREE.LineSegments()]) {
      part.add(bone);
      const changed = track(Object.assign(part, { godotSkeleton: skeleton }));
      expect(changed()).toBe(false);
      bone.position.x++;
      expect(changed()).toBe(true);
      expect(changed()).toBe(false);
    }
  });

  it('updates an animated vertex or discard without redrawing a static shadow for a colour animation', () => {
    for (const [source, animated] of [
      ['void vertex() { VERTEX.x += sin(TIME); }', true],
      ['void fragment() { if (TIME < 1.0) discard; }', true],
      ['void vertex() { VERTEX.y += 1.0; } void fragment() { ALBEDO.r = sin(TIME); }', false],
      ['void fragment() { ALBEDO = vec3(TIME); }', false],
    ] as const) {
      const changed = track(new THREE.Mesh(new THREE.BoxGeometry(), shader(source).material));
      expect(changed(), source).toBe(animated);
    }
  });

  it('keeps the same depth when a shared colour program specialises for a different projector', () => {
    for (const source of ['void fragment(){ALBEDO = vec3(0.5);}', 'void vertex(){VERTEX.y += 0.5;}']) {
      const program = shader(source);
      const changed = track(new THREE.Mesh(new THREE.BoxGeometry(), program.material));
      for (const hasProjector of [true, false]) {
        specialiseSpatial(program, {
          holdsReflectionProbes: false,
          directionalLights: [],
          drawsDirectionalSoftShadows: false,
          pairedLights: { hasProjector, hasSoftShadows: false },
        });
        expect(changed(), source).toBe(false);
      }
      program.material.shadowSide = THREE.DoubleSide;
      expect(changed()).toBe(true);
    }
  });

  it('observes shader parameters and texture writes while leaving identical values alone', () => {
    const program = shader(
      'uniform float lift; uniform sampler2D shape; void vertex() { VERTEX.y += lift * textureLod(shape, UV, 0.0).r; }'
    );
    const changed = track(new THREE.Mesh(new THREE.BoxGeometry(), program.material));
    const lift = program.parameters.get('lift')!;
    expect(changed()).toBe(false);
    lift.set(real(0.4));
    expect(changed()).toBe(true);
    lift.set(real(0.4));
    expect(changed()).toBe(false);
    const texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    program.parameters.get('shape')!.set(texture);
    expect(changed()).toBe(true);
    expect(changed()).toBe(false);
    texture.needsUpdate = true;
    expect(changed()).toBe(true);
  });

  it('observes global and instance shader parameters independently of unrelated writes', () => {
    const storage = new GlobalShaderUniforms();
    const globals = storage.parameters;
    globals.add('wind', 'float', real(1));
    globals.add('other', 'float', real(0));
    const source =
      'shader_type spatial; global uniform float wind; instance uniform float size; void vertex() { VERTEX.x += wind * size; }';
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), transpileSpatial(source, { globals }).material);
    const instance = new InstanceUniforms(storage);
    instance.materialsStart();
    instance.materialsAppend(parsedShader(source).tree.uniforms);
    instance.materialsFinish();
    setInstanceUniforms(mesh, instance);
    const changed = track(mesh);
    globals.set('other', real(1));
    expect(changed()).toBe(false);
    globals.set('wind', real(2));
    expect(changed()).toBe(true);
    instance.set('size', real(3));
    expect(changed()).toBe(true);
    expect(changed()).toBe(false);
  });
});
