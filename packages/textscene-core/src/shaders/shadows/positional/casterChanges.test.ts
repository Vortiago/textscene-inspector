import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CasterChanges } from './casterChanges.js';

describe('CasterChanges', () => {
  it('pairs a moved instanced caster at its new position even after its box was cached', () => {
    const scene = new THREE.Scene();
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 1);
    mesh.castShadow = true;
    scene.add(mesh);
    const changes = new CasterChanges();
    const next = new THREE.Box3(new THREE.Vector3(9, -1, -1), new THREE.Vector3(11, 1, 1));
    changes.update(scene);
    expect(changes.touches(next, 1)).toBe(false);
    mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(10, 0, 0));
    mesh.instanceMatrix.needsUpdate = true;
    changes.update(scene);
    expect(changes.touches(next, 1)).toBe(true);
    changes.update(scene);
    expect(changes.touches(next, 1)).toBe(false);
  });

  it('retains both old and new bounds and layers until the next pass', () => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry());
    mesh.castShadow = true;
    scene.add(mesh);
    const changes = new CasterChanges();
    changes.update(scene);
    mesh.position.x = 10;
    mesh.layers.set(1);
    scene.updateMatrixWorld();
    changes.update(scene);
    const old = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    const next = old.clone().translate(mesh.position);
    expect(changes.touches(old, 1)).toBe(true);
    expect(changes.touches(old, 2)).toBe(false);
    expect(changes.touches(next, 1)).toBe(false);
    expect(changes.touches(next, 2)).toBe(true);
    changes.update(scene);
    expect(changes.touches(next, 2)).toBe(false);
  });
});
