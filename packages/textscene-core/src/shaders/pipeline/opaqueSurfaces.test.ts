import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { drawSurface, drawsOutsideList, visibleSurfaces } from './opaqueSurfaces';

function camera(): THREE.PerspectiveCamera {
  const view = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  view.position.set(0, 0, 5);
  view.updateMatrixWorld();
  return view;
}

function scene(...objects: THREE.Object3D[]): THREE.Scene {
  const root = new THREE.Scene();
  root.add(...objects);
  root.updateMatrixWorld();
  return root;
}

const box = () => new THREE.BoxGeometry();
const isAny = () => true;

describe('visibleSurfaces', () => {
  it("gives each surface its nearest Group's render order, as three's list holds it", () => {
    const [outer, inner, holder] = [new THREE.Group(), new THREE.Group(), new THREE.Object3D()];
    outer.renderOrder = 1;
    inner.renderOrder = 2;
    holder.renderOrder = 9;
    const [loose, grouped, deep] = [0, 1, 2].map(() => new THREE.Mesh(box(), new THREE.MeshBasicMaterial()));
    outer.add(grouped!, inner);
    inner.add(holder);
    holder.add(deep!);

    const surfaces = visibleSurfaces(scene(loose!, outer), camera(), isAny);

    expect(surfaces.map(({ object, groupOrder }) => [object, groupOrder])).toEqual([
      [loose, 0],
      [grouped, 1],
      [deep, 2],
    ]);
  });

  it('keeps each surface the filter keeps', () => {
    const kept = new THREE.MeshBasicMaterial();
    const mesh = new THREE.Mesh(box(), kept);

    expect(visibleSurfaces(scene(mesh), camera(), (material) => material === kept)).toMatchObject([
      { object: mesh, material: kept, group: null, geometry: mesh.geometry, groupOrder: 0 },
    ]);
  });

  it('gives each draw group whose material the mesh holds its own surface', () => {
    const geometry = box();
    const mesh = new THREE.Mesh(geometry, [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial()]);

    expect(visibleSurfaces(scene(mesh), camera(), isAny).map((s) => s.group)).toEqual(
      geometry.groups.slice(0, 2)
    );
  });

  it('keeps the surfaces of points and lines, which Godot draws in its prepass too', () => {
    const points = new THREE.Points(box(), new THREE.PointsMaterial());
    const lines = new THREE.LineSegments(box(), new THREE.LineBasicMaterial());

    expect(visibleSurfaces(scene(points, lines), camera(), isAny).map((s) => s.object)).toEqual([
      points,
      lines,
    ]);
  });

  it('skips a surface whose material three hides (edge case)', () => {
    const hidden = new THREE.MeshBasicMaterial({ visible: false });
    const mesh = new THREE.Mesh(box(), hidden);

    expect(visibleSurfaces(scene(mesh), camera(), isAny)).toEqual([]);
  });

  it('skips a mesh outside the frustum', () => {
    const mesh = new THREE.Mesh(box(), new THREE.MeshBasicMaterial());
    mesh.position.set(0, 0, 50);

    expect(visibleSurfaces(scene(mesh), camera(), isAny)).toEqual([]);
  });

  it('skips a mesh outside the camera layers', () => {
    const mesh = new THREE.Mesh(box(), new THREE.MeshBasicMaterial());
    mesh.layers.set(3);

    expect(visibleSurfaces(scene(mesh), camera(), isAny)).toEqual([]);
  });

  it('skips a hidden mesh (edge case)', () => {
    const mesh = new THREE.Mesh(box(), new THREE.MeshBasicMaterial());
    mesh.visible = false;

    expect(visibleSurfaces(scene(mesh), camera(), isAny)).toEqual([]);
  });
});

describe('drawsOutsideList', () => {
  it("holds over the before-hook of a surface drawn outside three's list, and only there", () => {
    const material = new THREE.MeshBasicMaterial();
    const mesh = new THREE.Mesh(box(), material);
    const during: boolean[] = [];
    mesh.onBeforeRender = () => during.push(drawsOutsideList());
    const renderer = { renderBufferDirect: () => {} } as unknown as THREE.WebGLRenderer;

    const [surface] = visibleSurfaces(scene(mesh), camera(), isAny);
    drawSurface(renderer, scene(mesh), camera(), surface!, material);

    expect([...during, drawsOutsideList()]).toEqual([true, false]);
  });

  it('does not hold before any surface is drawn', () => {
    expect(drawsOutsideList()).toBe(false);
  });

  it('does not hold over the hook of the material the surface is drawn with', () => {
    const material = new THREE.MeshBasicMaterial();
    const drawn = new THREE.MeshBasicMaterial();
    const mesh = new THREE.Mesh(box(), material);
    const during: boolean[] = [];
    drawn.onBeforeRender = () => during.push(drawsOutsideList());
    const renderer = { renderBufferDirect: () => {} } as unknown as THREE.WebGLRenderer;

    const [surface] = visibleSurfaces(scene(mesh), camera(), isAny);
    drawSurface(renderer, scene(mesh), camera(), surface!, drawn);

    expect(during).toEqual([false]);
  });

  it('stops holding when the before-hook of the surface throws', () => {
    const material = new THREE.MeshBasicMaterial();
    const mesh = new THREE.Mesh(box(), material);
    mesh.onBeforeRender = () => {
      throw new Error('hook failed');
    };
    const renderer = { renderBufferDirect: () => {} } as unknown as THREE.WebGLRenderer;
    const [surface] = visibleSurfaces(scene(mesh), camera(), isAny);

    expect(() => drawSurface(renderer, scene(mesh), camera(), surface!, material)).toThrow('hook failed');
    expect(drawsOutsideList()).toBe(false);
  });
});
