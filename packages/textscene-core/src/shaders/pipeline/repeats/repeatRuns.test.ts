import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { mergeRepeats, type RepeatableDraw } from './repeatRuns';
import { repeatedDrawOf, RepeatedDraws } from './repeatedDraw';
import { setRepeatInstance, setRepeatMaterial, type RepeatInstance } from './repeatSources';
import { fillSurfaceRepeat, RepeatView, SurfaceRepeat } from './surfaceRepeat';

const GEOMETRY = new THREE.BoxGeometry();
const CAMERA = new THREE.PerspectiveCamera(70, 1, 0.05, 4000);
const VIEW = new RepeatView();
VIEW.scene = new THREE.Scene();
VIEW.width = 800;
VIEW.lookThrough(CAMERA);

function drawnInstance(isDrawn = true): RepeatInstance {
  return { isDrawn: () => isDrawn, lodIndex: () => 0, worldBox: (box: THREE.Box3) => void box.makeEmpty() };
}

function repeatingMaterial(capacity = 93): THREE.Material {
  const material = new THREE.MeshBasicMaterial();
  setRepeatMaterial(material, { capacity, flagsOf: () => 0 });
  return material;
}

/** A mesh with its own hook, placed at `x`, as an instance of the scene cull draws. */
function instanceAt(x: number, material: THREE.Material, instance = drawnInstance()): THREE.Mesh {
  const mesh = new THREE.Mesh(GEOMETRY, material);
  mesh.onBeforeRender = () => {};
  setRepeatInstance(mesh.onBeforeRender, instance);
  mesh.position.set(x, 0, -5);
  mesh.updateMatrixWorld();
  return mesh;
}

/** The draws of `meshes` in order, with their repeat fields filled. */
function drawsOf(meshes: readonly THREE.Mesh[]): RepeatableDraw[] {
  return meshes.map((mesh) => {
    const draw: RepeatableDraw = {
      object: mesh,
      material: mesh.material as THREE.Material,
      group: null,
      geometry: mesh.geometry,
    };
    const repeat = new SurfaceRepeat();
    draw.repeat = fillSurfaceRepeat(repeat, draw, mesh.geometry, VIEW) ? repeat : null;
    return draw;
  });
}

function membersOf(draw: RepeatableDraw): readonly THREE.Object3D[] {
  return repeatedDrawOf(draw.geometry)?.members ?? [draw.object];
}

describe('mergeRepeats', () => {
  it('draws a run of equal surfaces as one instanced draw of every member', () => {
    const material = repeatingMaterial();
    const meshes = [0, 0.1, 0.2].map((x) => instanceAt(x, material));
    const draws = drawsOf(meshes);

    mergeRepeats(draws, new RepeatedDraws());

    expect(draws).toHaveLength(1);
    expect(membersOf(draws[0]!)).toEqual(meshes);
    expect((draws[0]!.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(3);
  });

  it('draws the run with the source buffers', () => {
    const material = repeatingMaterial();
    const draws = drawsOf([instanceAt(0, material), instanceAt(0.1, material)]);

    mergeRepeats(draws, new RepeatedDraws());

    expect(draws[0]!.geometry!.attributes).toBe(GEOMETRY.attributes);
    expect(draws[0]!.geometry!.index).toBe(GEOMETRY.index);
  });

  it('keeps draws of different materials apart', () => {
    const draws = drawsOf([instanceAt(0, repeatingMaterial()), instanceAt(0.1, repeatingMaterial())]);

    mergeRepeats(draws, new RepeatedDraws());

    expect(draws).toHaveLength(2);
  });

  it('keeps a mirrored instance apart from an unmirrored one', () => {
    const material = repeatingMaterial();
    const mirrored = instanceAt(0.1, material);
    mirrored.scale.x = -1;
    mirrored.updateMatrixWorld();
    const draws = drawsOf([instanceAt(0, material), mirrored]);

    mergeRepeats(draws, new RepeatedDraws());

    expect(draws).toHaveLength(2);
  });

  it('keeps an instance with its own buffers apart', () => {
    const material = repeatingMaterial();
    const skinned = instanceAt(0.1, material);
    (skinned as unknown as { isSkinnedMesh: boolean }).isSkinnedMesh = true;
    const draws = drawsOf([instanceAt(0, material), skinned]);

    mergeRepeats(draws, new RepeatedDraws());

    expect(draws).toHaveLength(2);
  });

  it('leaves out a draw its hooks skip', () => {
    const material = repeatingMaterial();
    const shown = instanceAt(0, material);
    const draws = drawsOf([shown, instanceAt(0.1, material, drawnInstance(false))]);

    mergeRepeats(draws, new RepeatedDraws());

    expect(draws.map((draw) => draw.object)).toEqual([shown]);
  });

  it('starts a new draw once a run holds as many instances as one draw reads', () => {
    const material = repeatingMaterial(2);
    const draws = drawsOf([0, 0.1, 0.2].map((x) => instanceAt(x, material)));

    mergeRepeats(draws, new RepeatedDraws());

    expect(draws.map((draw) => membersOf(draw).length)).toEqual([2, 1]);
  });

  it('keeps a draw whose material never repeats as it is', () => {
    const mesh = instanceAt(0, new THREE.MeshBasicMaterial());
    const draws = drawsOf([mesh, instanceAt(0.1, mesh.material as THREE.Material)]);

    mergeRepeats(draws, new RepeatedDraws());

    expect(draws.map((draw) => draw.geometry)).toEqual([GEOMETRY, GEOMETRY]);
  });
});

describe('RepeatedDraws', () => {
  it('gives each run of a source since the reset its own draw, and the same draws after a reset', () => {
    const repeated = new RepeatedDraws();
    const first = repeated.take(GEOMETRY);
    const second = repeated.take(GEOMETRY);
    repeated.reset();

    expect(second).not.toBe(first);
    expect(repeated.take(GEOMETRY)).toBe(first);
  });
});
