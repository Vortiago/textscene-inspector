import * as THREE from 'three';
import { WebGLRenderLists } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { describe, expect, it, vi } from 'vitest';
import { installListRepeats } from './listRepeats';
import { repeatedDrawOf } from './repeatedDraw';
import type { RepeatableDraw } from './repeatRuns';
import { repeatInstanceOf, setRepeatInstance, setRepeatMaterial } from './repeatSources';
import type { TransparentDraw } from '../transparentOrder';
import { skinnedCubeAt } from '../../spatial/skinnedCube.testkit';

const GEOMETRY = new THREE.BoxGeometry();
const CAMERA = new THREE.PerspectiveCamera(70, 1, 0.05, 4000);
const ONE = new THREE.Vector3(1, 1, 1);

/** A renderer with three's own lists, which is all the install reads. */
function rendererWithLists(): THREE.WebGLRenderer {
  const renderer = {
    renderLists: new (WebGLRenderLists as unknown as new () => THREE.WebGLRenderLists)(),
    domElement: Object.assign(new EventTarget(), { width: 800 }),
  } as unknown as THREE.WebGLRenderer;
  installListRepeats(renderer);
  return renderer;
}

function instanceAt(x: number, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(GEOMETRY, material);
  mesh.onBeforeRender = () => {};
  setRepeatInstance(mesh.onBeforeRender, {
    isDrawn: () => true,
    lodIndex: () => 0,
    worldBox: (box: THREE.Box3) => void box.makeEmpty(),
  });
  mesh.position.set(x, 0, -5);
  mesh.updateMatrixWorld();
  return mesh;
}

/** three's push as its JavaScript has it: its types lack the camera (`WebGLRenderLists.js:122`). */
type Push = (
  ...item: [THREE.Object3D, THREE.BufferGeometry, THREE.Material, number, number, null, THREE.Camera]
) => void;

type TransparentSort = (a: TransparentDraw, b: TransparentDraw) => number;

/** Lists `meshes` as three's projection does, then sorts the list, the alpha draws by `transparentSort`. */
function sortedList(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  meshes: THREE.Mesh[],
  transparentSort: TransparentSort | null = null
): THREE.WebGLRenderList {
  const list = renderer.renderLists.get(scene, 0);
  list.init();
  for (const mesh of meshes) {
    const material = mesh.material as THREE.Material;
    (list.push as unknown as Push)(mesh, GEOMETRY, material, 0, -mesh.position.z, null, CAMERA);
  }
  list.sort(null as never, transparentSort as never, false);
  return list;
}

describe('installListRepeats', () => {
  it("sorts items that three unshifts, which have no camera and so no key, in three's own order", () => {
    const list = rendererWithLists().renderLists.get(new THREE.Scene(), 0);
    const material = new THREE.MeshBasicMaterial({ transparent: true });
    const [near, far] = [instanceAt(0, material), instanceAt(1, material)];
    list.init();
    list.unshift(far, GEOMETRY, material, 0, 2, null);
    list.unshift(near, GEOMETRY, material, 0, 1, null);
    const readsKeys = (a: TransparentDraw, b: TransparentDraw) =>
      a.transparentKey!.depth - b.transparentKey!.depth;
    list.sort(null as never, readsKeys as never, false);

    expect(list.transparent.map(({ object }) => object)).toEqual([far, near]);
  });

  it('repeats in the lists three makes on a context restore', () => {
    const renderer = rendererWithLists();
    renderer.renderLists = new (WebGLRenderLists as unknown as new () => THREE.WebGLRenderLists)();
    renderer.domElement.dispatchEvent(new Event('webglcontextrestored'));
    const material = new THREE.MeshBasicMaterial();
    setRepeatMaterial(material, { capacity: 93, flagsOf: () => 0 });

    const list = sortedList(
      renderer,
      new THREE.Scene(),
      [0, 0.1].map((x) => instanceAt(x, material))
    );

    expect(list.opaque).toHaveLength(1);
  });

  it('draws equal opaque surfaces of a list as one draw of every instance', () => {
    const renderer = rendererWithLists();
    const material = new THREE.MeshBasicMaterial();
    setRepeatMaterial(material, { capacity: 93, flagsOf: () => 0 });
    const meshes = [0, 0.1, 0.2].map((x) => instanceAt(x, material));

    const list = sortedList(renderer, new THREE.Scene(), meshes);

    expect(list.opaque).toHaveLength(1);
    expect(repeatedDrawOf(list.opaque[0]!.geometry)?.members).toEqual(meshes);
  });

  it('draws equal transparent surfaces of a list as one draw', () => {
    const renderer = rendererWithLists();
    const material = new THREE.MeshBasicMaterial({ transparent: true });
    setRepeatMaterial(material, { capacity: 93, flagsOf: () => 0 });

    const list = sortedList(renderer, new THREE.Scene(), [
      instanceAt(0, material),
      instanceAt(0.1, material),
    ]);

    expect(list.transparent).toHaveLength(1);
  });

  it('keeps equal transparent surfaces of two depth layers apart', () => {
    const renderer = rendererWithLists();
    const material = new THREE.MeshBasicMaterial({ transparent: true });
    setRepeatMaterial(material, { capacity: 93, flagsOf: () => 0 });
    const far = instanceAt(0, material);
    far.position.z = -600;
    far.updateMatrixWorld();

    const list = sortedList(renderer, new THREE.Scene(), [instanceAt(0, material), far]);

    expect(list.transparent).toHaveLength(2);
  });

  it('measures each repeated alpha draw once a render, for its key and its depth layer', () => {
    const renderer = rendererWithLists();
    const material = new THREE.MeshBasicMaterial({ transparent: true });
    setRepeatMaterial(material, { capacity: 93, flagsOf: () => 0 });
    const mesh = instanceAt(0, material);
    const worldBox = vi.spyOn(repeatInstanceOf(mesh)!, 'worldBox');

    sortedList(renderer, new THREE.Scene(), [mesh]);

    expect(worldBox).toHaveBeenCalledOnce();
  });

  it('keys each alpha draw by its depth before three sorts the list', () => {
    const renderer = rendererWithLists();
    const glass = new THREE.MeshBasicMaterial({ transparent: true });
    const meshes = [-5, -9].map((z) => {
      const mesh = new THREE.Mesh(GEOMETRY, glass);
      mesh.position.set(0, 0, z);
      mesh.updateMatrixWorld();
      return mesh;
    });
    const depthsAtSort: number[] = [];
    const recordDepths: TransparentSort = (a, b) => {
      depthsAtSort.push(a.transparentKey!.depth, b.transparentKey!.depth);
      return 0;
    };

    sortedList(renderer, new THREE.Scene(), meshes, recordDepths);

    expect(depthsAtSort.map(Math.round).sort((x, y) => x - y)).toEqual([5, 9]);
  });

  it('keys a skinned alpha draw by its pose until the instance supplies its own bounds', () => {
    const renderer = rendererWithLists();
    const mesh = Object.assign(skinnedCubeAt(-10), {
      material: new THREE.MeshBasicMaterial({ transparent: true }),
    });
    const bounds = new THREE.Box3();
    mesh.onBeforeRender = () => {};
    setRepeatInstance(mesh.onBeforeRender, {
      isDrawn: () => true,
      lodIndex: () => 0,
      worldBox: (box) => void box.copy(bounds),
    });
    const depth = () => {
      const list = sortedList(renderer, new THREE.Scene(), [mesh]);
      return (list.transparent[0] as TransparentDraw).transparentKey?.depth;
    };

    expect(depth()).toBeCloseTo(10);
    bounds.setFromCenterAndSize(new THREE.Vector3(0, 0, -3), ONE);
    expect(depth()).toBeCloseTo(3);
  });

  it('keys each transmissive draw, which three sorts in the alpha order', () => {
    const renderer = rendererWithLists();
    const mesh = new THREE.Mesh(GEOMETRY, new THREE.MeshPhysicalMaterial({ transmission: 1 }));
    mesh.position.set(0, 0, -7);
    mesh.updateMatrixWorld();

    const list = sortedList(renderer, new THREE.Scene(), [mesh]);

    expect((list.transmissive[0] as TransparentDraw).transparentKey?.depth).toBeCloseTo(7);
  });

  it("draws each surface alone under the scene's override material", () => {
    const renderer = rendererWithLists();
    const material = new THREE.MeshBasicMaterial();
    setRepeatMaterial(material, { capacity: 93, flagsOf: () => 0 });
    const scene = new THREE.Scene();
    scene.overrideMaterial = new THREE.MeshDepthMaterial();

    const list = sortedList(renderer, scene, [instanceAt(0, material), instanceAt(0.1, material)]);

    expect(list.opaque).toHaveLength(2);
    expect(repeatedDrawOf(list.opaque[0]!.geometry)).toBeUndefined();
  });

  it('releases a run when the next list draws only one member of its source', () => {
    const renderer = rendererWithLists();
    const scene = new THREE.Scene();
    const material = new THREE.MeshBasicMaterial();
    setRepeatMaterial(material, { capacity: 93, flagsOf: () => 0 });
    const first = instanceAt(0, material);
    const second = instanceAt(0.1, material);
    scene.add(first, second);
    const list = sortedList(renderer, scene, [first, second]);
    const run = repeatedDrawOf(list.opaque[0]!.geometry)!;
    expect(run.members).toEqual([first, second]);

    scene.remove(second);
    sortedList(renderer, scene, [first]);

    expect(list.opaque[0]!.geometry).toBe(GEOMETRY);
    expect(run.members).toEqual([]);

    scene.add(second);
    sortedList(renderer, scene, [first, second]);

    expect(list.opaque[0]!.geometry).toBe(run.geometry);
    expect(run.members).toEqual([first, second]);
  });

  it('fills no repeat fields for a draw whose material never repeats, on a reused item too', () => {
    const [renderer, scene] = [rendererWithLists(), new THREE.Scene()];
    const material = new THREE.MeshBasicMaterial();
    setRepeatMaterial(material, { capacity: 93, flagsOf: () => 0 });
    sortedList(renderer, scene, [instanceAt(0, material)]);

    const list = sortedList(renderer, scene, [instanceAt(0, new THREE.MeshBasicMaterial())]);

    expect((list.opaque[0] as unknown as RepeatableDraw).repeat).toBeNull();
  });

  it('clears the repeat fields a pooled item kept when it draws a transmissive surface next', () => {
    const renderer = rendererWithLists();
    const scene = new THREE.Scene();
    const material = new THREE.MeshBasicMaterial();
    setRepeatMaterial(material, { capacity: 93, flagsOf: () => 0 });
    sortedList(renderer, scene, [instanceAt(0, material)]);

    const glass = new THREE.MeshPhysicalMaterial({ transmission: 1 });
    const list = sortedList(renderer, scene, [instanceAt(0, glass)]);

    expect((list.transmissive[0] as RepeatableDraw).repeat).toBeNull();
  });

  it('lists the same surfaces again on the next render', () => {
    const renderer = rendererWithLists();
    const material = new THREE.MeshBasicMaterial();
    setRepeatMaterial(material, { capacity: 93, flagsOf: () => 0 });
    const meshes = [instanceAt(0, material), instanceAt(0.1, material)];
    const scene = new THREE.Scene();
    const first = sortedList(renderer, scene, meshes).opaque[0]!.geometry;

    const again = sortedList(renderer, scene, meshes).opaque[0]!.geometry;

    expect(again).toBe(first);
    expect((again as THREE.InstancedBufferGeometry).instanceCount).toBe(2);
  });
});
