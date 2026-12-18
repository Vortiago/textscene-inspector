import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { setRepeatInstance, setRepeatMaterial, type RepeatInstance } from './repeatSources';
import {
  fillSurfaceFields,
  fillSurfaceRepeat,
  fillViewFields,
  REPEAT_LIGHTMAP,
  REPEAT_PROJECTOR,
  REPEAT_SOFT_SHADOW,
  RepeatView,
  SurfaceRepeat,
} from './surfaceRepeat';

const GEOMETRY = new THREE.BoxGeometry(2, 2, 2);
const SCENE = new THREE.Scene();

function material(flags = 0): THREE.Material {
  const made = new THREE.MeshBasicMaterial();
  setRepeatMaterial(made, { capacity: 93, flagsOf: () => flags });
  return made;
}

function instanceAt(z: number, drawn: THREE.Material, instance?: RepeatInstance): THREE.Mesh {
  const mesh = new THREE.Mesh(GEOMETRY, drawn);
  mesh.onBeforeRender = () => {};
  setRepeatInstance(mesh.onBeforeRender, instance ?? { isDrawn: () => true, lodIndex: () => 0 });
  mesh.position.set(0, 0, z);
  mesh.updateMatrixWorld();
  return mesh;
}

function filled(mesh: THREE.Mesh, view: RepeatView): SurfaceRepeat | null {
  const repeat = new SurfaceRepeat();
  const draw = { object: mesh, material: mesh.material as THREE.Material, group: null };
  return fillSurfaceRepeat(repeat, draw, mesh.geometry, view) ? repeat : null;
}

function viewThrough(camera: THREE.Camera, pass: RepeatView['pass'] = 'colour'): RepeatView {
  camera.updateMatrixWorld();
  const view = new RepeatView(pass);
  view.scene = SCENE;
  view.width = 800;
  view.lookThrough(camera);
  return view;
}

const PERSPECTIVE = viewThrough(new THREE.PerspectiveCamera(70, 1, 1, 161));

describe('fillSurfaceRepeat', () => {
  it('fills nothing for a material whose draws never repeat', () => {
    expect(filled(instanceAt(-5, new THREE.MeshBasicMaterial()), PERSPECTIVE)).toBeNull();
  });

  it.each([
    [-9, 0],
    [-11, 1],
    [-79, 7],
    [-500, 15],
  ])('puts an instance %d units ahead in depth layer %d of 16 over the far minus near', (z, layer) => {
    expect(filled(instanceAt(z, material()), PERSPECTIVE)!.key.depthLayer).toBe(layer);
  });

  it('measures an orthogonal depth from the near plane to the box point nearest it', () => {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 161);

    // The box's near face is 9 units ahead, 8 past the near plane: 8 * 16 / 160 is layer 0.
    expect(filled(instanceAt(-10, material()), viewThrough(camera))!.key.depthLayer).toBe(0);
    expect(filled(instanceAt(-12, material()), viewThrough(camera))!.key.depthLayer).toBe(1);
  });

  it('reads the flags the material gives the draw', () => {
    const key = filled(instanceAt(-5, material(REPEAT_PROJECTOR | REPEAT_LIGHTMAP)), PERSPECTIVE)!.key;

    expect([key.usesProjector, key.usesLightmap, key.usesSoftShadow]).toEqual([true, true, false]);
  });

  it('reads the soft shadow flag', () => {
    expect(filled(instanceAt(-5, material(REPEAT_SOFT_SHADOW)), PERSPECTIVE)!.key.usesSoftShadow).toBe(true);
  });

  it("reads the LOD and the cull of the view's pass", () => {
    const instance: RepeatInstance = {
      isDrawn: (pass) => pass === 'shadow',
      lodIndex: (pass) => (pass === 'shadow' ? 2 : 1),
    };
    const shadow = filled(
      instanceAt(-5, material(), instance),
      viewThrough(new THREE.PerspectiveCamera(), 'shadow')
    )!;

    expect([shadow.isDrawn, shadow.key.lodIndex]).toEqual([true, 2]);
    expect(filled(instanceAt(-5, material(), instance), PERSPECTIVE)!.isDrawn).toBe(false);
  });

  it('numbers the surface by its draw group', () => {
    const geometry = new THREE.BoxGeometry();
    const mesh = new THREE.Mesh(geometry, [material(), material()]);
    const repeat = new SurfaceRepeat();
    const draw = {
      object: mesh,
      material: (mesh.material as THREE.Material[])[1]!,
      group: geometry.groups[3]!,
    };

    fillSurfaceRepeat(repeat, draw, geometry, PERSPECTIVE);

    expect(repeat.key.surfaceIndex).toBe(3);
  });

  it('repeats no instance without its own draw hooks', () => {
    const mesh = new THREE.Mesh(GEOMETRY, material());

    expect(filled(mesh, PERSPECTIVE)!.canRepeat).toBe(false);
  });

  it('repeats no surface with blend shapes', () => {
    const geometry = new THREE.BoxGeometry();
    geometry.morphAttributes.position = [geometry.attributes.position!.clone()];
    const mesh = instanceAt(-5, material());
    mesh.geometry = geometry;

    expect(filled(mesh, PERSPECTIVE)!.canRepeat).toBe(false);
  });
});

describe('fillSurfaceFields', () => {
  it('fills nothing for a material whose draws never repeat', () => {
    const mesh = instanceAt(-5, new THREE.MeshBasicMaterial());
    const draw = { object: mesh, material: mesh.material as THREE.Material, group: null };

    expect(fillSurfaceFields(new SurfaceRepeat(), draw, GEOMETRY, SCENE)).toBe(false);
  });
});

describe('fillViewFields', () => {
  it('measures each view afresh from the fields its pass filled once', () => {
    const mesh = instanceAt(-9, material());
    const draw = { object: mesh, material: mesh.material as THREE.Material, group: null };
    const repeat = new SurfaceRepeat();
    fillSurfaceFields(repeat, draw, GEOMETRY, SCENE);
    const far = new THREE.PerspectiveCamera(70, 1, 1, 161);
    far.position.z = 70;

    fillViewFields(repeat, null, GEOMETRY, PERSPECTIVE);
    const near = repeat.key.depthLayer;
    fillViewFields(repeat, null, GEOMETRY, viewThrough(far));

    expect([near, repeat.key.depthLayer]).toEqual([0, 7]);
  });

  it('reads the cull of the view it measures', () => {
    const instance: RepeatInstance = { isDrawn: (pass) => pass === 'colour', lodIndex: () => 0 };
    const mesh = instanceAt(-5, material(), instance);
    const repeat = new SurfaceRepeat();
    fillSurfaceFields(
      repeat,
      { object: mesh, material: mesh.material as THREE.Material, group: null },
      GEOMETRY,
      SCENE
    );

    fillViewFields(repeat, null, GEOMETRY, viewThrough(new THREE.PerspectiveCamera(), 'shadow'));

    expect(repeat.isDrawn).toBe(false);
  });
});
