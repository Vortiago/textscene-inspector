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
    const empty = changes.revision;
    changes.update(scene, null, 1);
    expect(changes.touches(next, 1, empty)).toBe(false);
    mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(10, 0, 0));
    mesh.instanceMatrix.needsUpdate = true;
    const added = changes.revision;
    changes.update(scene, null, 2);
    expect(changes.touches(next, 1, added)).toBe(true);
    const moved = changes.revision;
    changes.update(scene, null, 3);
    expect(changes.touches(next, 1, moved)).toBe(false);
  });

  it('checks only changes since each light last visited, even after later views miss the caster', () => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry());
    mesh.castShadow = true;
    scene.add(mesh);
    const changes = new CasterChanges();
    const origin = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    const middle = origin.clone().translate(new THREE.Vector3(5, 0, 0));
    const end = origin.clone().translate(new THREE.Vector3(10, 0, 0));
    changes.update(scene, null, 1);
    const first = changes.revision;
    mesh.position.x = 10;
    mesh.layers.set(1);
    scene.updateMatrixWorld();
    changes.update(scene, null, 1);
    const second = changes.revision;
    scene.remove(mesh);
    changes.update(scene, null, 1);
    changes.update(scene, null, 2);
    expect(changes.touches(origin, 1, first)).toBe(true);
    expect(changes.touches(origin, 1, second)).toBe(false);
    expect(changes.touches(middle, 3, first)).toBe(false);
    expect(changes.touches(end, 1, first)).toBe(false);
    expect(changes.touches(end, 2, second)).toBe(true);
    expect(changes.touches(end, 2, changes.revision)).toBe(false);
    changes.update(scene, null, 3);
    expect(changes.touches(origin, 1, first)).toBe(true);
    expect(changes.touches(middle, 3, first)).toBe(true);
    expect(changes.touches(middle, 3, changes.revision)).toBe(false);
  });

  it('retains both old and new bounds and layers until the next pass', () => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry());
    mesh.castShadow = true;
    scene.add(mesh);
    const changes = new CasterChanges();
    changes.update(scene, null, 1);
    mesh.position.x = 10;
    mesh.layers.set(1);
    scene.updateMatrixWorld();
    const added = changes.revision;
    changes.update(scene, null, 2);
    const old = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    const next = old.clone().translate(mesh.position);
    expect(changes.touches(old, 1, added)).toBe(true);
    expect(changes.touches(old, 2, added)).toBe(false);
    expect(changes.touches(next, 1, added)).toBe(false);
    expect(changes.touches(next, 2, added)).toBe(true);
    const moved = changes.revision;
    changes.update(scene, null, 3);
    expect(changes.touches(next, 2, moved)).toBe(false);
  });
});
