import { createHash } from 'node:crypto';

const width = 320;
const height = 180;
const side = 32;
const surfaceCount = side * side;
const splitCounts = [1, 2, 4];

// Each render moves the light, the camera and a box. The other instances spread across split boundaries.
const views = [
  { name: 'front', eye: [0, 0, 6], yaw: 0, sun: [-0.78, 0], angle: 0, moving: [0, 0, 0] },
  { name: 'soft', eye: [6, 2, -16], yaw: 0.62, sun: [-1.1, 0.38], angle: 3.5, moving: [-12, 1, -31] },
  { name: 'orthogonal', eye: [-3, 0, -9], yaw: -0.31, sun: [-0.91, -0.31], angle: 0, moving: [18, 6, 21] },
  { name: 'off-axis', eye: [1, -1, -12], yaw: 2.9, sun: [-0.46, 1.57], angle: 0, moving: [1, 0, -6] },
];

const core = '/packages/textscene-core/src/';
const directional = core + 'shaders/shadows/directional/';

async function workload(server, THREE) {
  const { livePlacement } = await server.ssrLoadModule(core + 'r3f/visibilityRange/placements.ts');
  const { CulledInstance } = await server.ssrLoadModule(core + 'r3f/visibilityRange/culledInstance.ts');
  const { applyShadowCasting, rangedShadowCastingEffects } = await server.ssrLoadModule(
    core + 'r3f/shadowCasting.ts'
  );
  const { setLens, fitToAspect } = await server.ssrLoadModule(core + 'r3f/viewportRender/projectionFit.ts');
  const { renderInGodotRows } = await server.ssrLoadModule(core + 'shaders/pipeline/godotRows.ts');
  const { directionalShadowDeclaration } = await server.ssrLoadModule(
    directional + 'godotShadowDeclaration.ts'
  );
  const { directionalShadowUserData } = await server.ssrLoadModule(directional + 'declaration.ts');
  const { DEFAULT_SHADOW_QUALITY } = await server.ssrLoadModule(
    core + 'godot/rendering/lights/softShadowKernel.ts'
  );
  const { fitSceneDirectionalShadows, releaseSceneLights } = await server.ssrLoadModule(
    directional + 'fitSceneDirectionalShadows.ts'
  );
  const { sceneLights } = await server.ssrLoadModule(directional + 'lightLists.ts');
  const { splitSunOf } = await server.ssrLoadModule(directional + 'splitSun.ts');

  const scene = new THREE.Scene();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial();
  const objects = Array.from({ length: surfaceCount }, (_, i) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(
      ((i % side) - 15.5) * 2.73,
      (((i * 13) % 17) - 8) * 0.94,
      14 - Math.floor(i / side) * 3.48
    );
    const instance = new CulledInstance();
    instance.hasBase = true;
    instance.placement = livePlacement({ current: mesh }, { current: mesh });
    applyShadowCasting(mesh, rangedShadowCastingEffects(1, instance));
    scene.add(mesh);
    return mesh;
  });
  const light = new THREE.DirectionalLight();
  light.position.set(0, 0, 0);
  light.castShadow = true;
  scene.add(light, light.target);
  scene.updateMatrixWorld();

  const poses = views.map((view) => {
    const ortho = view.name === 'orthogonal';
    const offset = view.name === 'off-axis';
    const lens = {
      projection: ortho ? 1 : offset ? 2 : 0,
      keepAspect: 1,
      fov: 75,
      size: offset ? 0.076 : 18.76,
      frustumOffset: offset ? { x: 0.015, y: -0.006 } : { x: 0, y: 0 },
    };
    const camera = ortho ? new THREE.OrthographicCamera() : new THREE.PerspectiveCamera();
    camera.near = 0.05;
    camera.far = 4000;
    camera.position.fromArray(view.eye);
    camera.rotation.y = view.yaw;
    setLens(camera, lens);
    fitToAspect(camera, width / height);
    camera.updateMatrixWorld();
    const modes = splitCounts.map((_, mode) =>
      directionalShadowUserData(
        directionalShadowDeclaration(
          { shadow_enabled: true, directional_shadow_mode: mode, light_angular_distance: view.angle },
          'forward_plus',
          DEFAULT_SHADOW_QUALITY.radius
        )
      )
    );
    return { view, camera, lens, modes };
  });

  const masks = new Uint8Array(surfaceCount);
  const selections = splitCounts.map(() => []);
  let draws = 0;

  // The real shadow map walks four slots, even when some are empty (WebGLShadowMap.js:289-360).
  function render(scene, camera) {
    fitSceneDirectionalShadows(scene, camera, sceneLights(scene));
    const sun = splitSunOf(light);
    sun.shadow.updateMatrices(sun);
    masks.fill(0);
    draws = 0;
    for (let slot = 0; slot < 4; slot++) {
      const volume = sun.shadow.getFrustum(slot);
      for (let i = 0; i < objects.length; i++) {
        if (objects[i].intersectsFrustum(volume)) {
          masks[i] |= 1 << slot;
          draws++;
        }
      }
    }
  }
  const renderer = { render };
  function place(mode, index) {
    const { view, modes } = poses[index];
    light.userData = modes[mode];
    light.rotation.set(view.sun[0], view.sun[1], 0, 'YXZ');
    light.target.position.set(0, 0, -1).applyQuaternion(light.quaternion);
    light.updateMatrixWorld();
    light.target.updateMatrixWorld();
    objects[0].position.fromArray(view.moving);
    objects[0].updateMatrixWorld();
    return poses[index];
  }
  function record(measure, mode) {
    function step(frame) {
      const { camera } = place(mode, frame % poses.length);
      renderInGodotRows(renderer, scene, camera);
      return draws;
    }
    function observe() {
      const hash = createHash('sha256');
      const shadowObjects = [];
      let frame = 0;
      return {
        sample() {
          hash.update(masks);
          const pose = frame++ % poses.length;
          const previous = selections[mode][pose];
          if (!previous) {
            shadowObjects[pose] = draws;
            selections[mode][pose] = masks.slice();
          } else if (!previous.every((value, i) => masks[i] === value)) {
            throw new Error('Different caster selection on returning to a view');
          }
        },
        summary: () => ({ casterSha256: hash.digest('hex'), shadowObjects }),
      };
    }
    return measure('directional shadow splits ' + splitCounts[mode], step, observe);
  }
  return {
    record,
    pose: (mode, index) => ({ ...place(mode, index), light, objects, masks: selections[mode][index] }),
    dispose() {
      releaseSceneLights(scene);
      geometry.dispose();
      material.dispose();
    },
  };
}

export async function measureShadows(server, THREE, measure, check) {
  const scene = await workload(server, THREE);
  try {
    const results = splitCounts.map((_, mode) => scene.record(measure, mode));
    if (check) await check(scene, results, width, height);
    return { width, height, surfaceCount, views, results };
  } finally {
    scene.dispose();
  }
}
