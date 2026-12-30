import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { sourceServer } from '../sourceServer.mjs';
import { batchTimes } from './batchTimes.mjs';
import { sampleBatches, samplingInterval } from './batchAllocations.mjs';
import { centreOmniMask, observeCluster } from './clusterSample.mjs';
import { parseLightOptions } from './lightOptions.mjs';
import { lightPairSteps } from './lightPairs.mjs';

const width = 1920;
const height = 1080;
const lightCount = 64; // Eight rows of eight lights span two 32-bit masks.
const surfaceCount = 256; // A 16 by 16 grid gives each light several overlapping draws.
const options = parseLightOptions(process.argv.slice(2));
const warmup = options.warmup ?? 20; // Repeat each camera and lighting phase before starting the timer.
const samples = 80; // Eight observations in the upper tenth for the p90 measurement.
const spatial = '/packages/textscene-core/src/shaders/spatial/';

function lightAt(THREE, index) {
  return {
    isSpot: index % 3 === 1,
    transform: new THREE.Matrix4().makeTranslation((index % 8) * 3 - 10, 1, -5 - Math.floor(index / 8) * 3),
    energy: 1,
    color: new THREE.Color(1, 0.7, 0.3),
    range: 3,
    attenuation: 1,
    spotAngle: index % 2 ? 35 : 72,
    spotAttenuation: 1,
    size: 0,
    specular: 0.5,
    cullMask: 0xfffff,
    bakeMode: 0,
    volumetricFogEnergy: 1,
  };
}

function mixedLights(THREE, count) {
  const start = (lightCount - count) / 2;
  return Array.from({ length: count }, (_, i) => ({
    ...lightAt(THREE, start + i),
    isSpot: i % 2 === 1,
  }));
}

function surfaceBoxes(THREE) {
  return Array.from({ length: surfaceCount }, (_, i) =>
    new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3((i % 16) - 8, 0, -3 - Math.floor(i / 16)),
      new THREE.Vector3(1, 1, 1)
    )
  );
}

function workload(name, step, observe) {
  return { name, step, observe };
}

function warm(step) {
  for (let i = 0; i < warmup; i++) step(i % samples);
}

function checksumOf(checksum, value) {
  return (Math.imul(checksum, 31) + value) >>> 0;
}

function measure(name, step, observe) {
  warm(step);
  const times = [];
  let checksum = 0;
  const observation = observe?.();
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    const value = step(i);
    times.push(performance.now() - start);
    observation?.sample();
    checksum = checksumOf(checksum, value);
  }
  const timings = batchTimes(times.map((time) => Number(time.toFixed(4))));
  return { name, ...timings, checksum, ...observation?.summary() };
}

/** Consume each workload before advancing. The next one can change the same lights or camera. */
function* lighting(THREE, pairing, showSceneElements, elements) {
  const lights = Array.from({ length: lightCount }, (_, index) => lightAt(THREE, index));
  yield* lightPairSteps(THREE, pairing, lights, surfaceBoxes(THREE));
  const camera = new THREE.PerspectiveCamera(60, width / height, 0.05, 100);
  const frame = {};
  const buffers = new Map([
    [
      'cluster_buffer',
      {
        place() {},
        readFrom(texture, firstRow) {
          frame.texture = texture;
          frame.firstRow = firstRow;
        },
      },
    ],
  ]);
  const observe = () => observeCluster(frame);
  const observeMasks = () => observeCluster(frame, elements);
  function draw(view = camera, w = width, h = height, active = lights) {
    const cluster = showSceneElements(buffers, {
      camera: view,
      width: w,
      height: h,
      positionalLights: active.slice(),
    });
    frame.cluster = cluster;
    return cluster.words[Math.floor(cluster.height / 2) * (cluster.typeSize / cluster.height)];
  }
  function pan(i) {
    camera.position.x = i / samples;
    camera.updateMatrixWorld();
  }
  // FrameRows retains its largest texture. Measure eligible views before the first full-sized cluster.
  for (const count of [8, lightCount]) {
    const active = mixedLights(THREE, count);
    const label = `${count / 2} omni and ${count / 2} spot lights`;
    const depth = -active[0].transform.elements[14];
    const slice = Math.floor((depth / camera.far) * elements.CLUSTER_Z_SLICES);
    const drawMasks = () => {
      frame.cluster = showSceneElements(buffers, {
        camera,
        width,
        height,
        positionalLights: active.slice(),
        fitsClusterMasks: true,
      });
      return centreOmniMask(frame.cluster, elements, slice);
    };
    yield workload('unchanged view with ' + label, drawMasks, observeMasks);
    yield workload(
      'pan camera with ' + label,
      (i) => {
        pan(i);
        return drawMasks();
      },
      observeMasks
    );
    pan(0);
  }
  yield workload('unchanged light values', () => draw(), observe);
  yield workload(
    'animate energy',
    (i) => {
      lights[0].energy = 1 + (i % 10) * 0.1;
      return draw();
    },
    observe
  );
  yield workload(
    'pan camera',
    (i) => {
      pan(i);
      return draw();
    },
    observe
  );
  pan(0);
  yield workload(
    'move and resize lights',
    (i) => {
      for (let j = 0; j < lights.length; j++) {
        const light = lights[j];
        const angle = ((i + j) / samples) * Math.PI * 2;
        const depth = Math.floor(j / 8) * 3 + 1;
        light.transform.makeRotationY(angle).setPosition((j % 8) * 3 - 10, 1, 5 * Math.sin(angle) - depth);
        light.range = 3 + Math.cos(angle);
        light.spotAngle = 45 + 25 * Math.sin(angle);
      }
      return draw();
    },
    observe
  );
  const parallel = new THREE.OrthographicCamera(-16, 16, 9, -9, 0.05, 100);
  for (let i = 0; i < lights.length; i += 8) {
    lights[i].isSpot = false;
    lights[i].area = { size: new THREE.Vector2(2, 1 + i / 16) };
  }
  yield workload(
    'zoom and switch projection',
    (i) => {
      const view = i % 20 < 10 ? camera : parallel;
      view.zoom = 0.75 + (i % 10) / 8;
      view.setViewOffset(width + 16, height + 16, i % 16, 15 - (i % 16), width, height);
      return draw(view);
    },
    observe
  );
  const small = new THREE.PerspectiveCamera(55, 1280 / 720, 0.05, 100);
  small.position.x = 2;
  small.updateMatrixWorld();
  camera.clearViewOffset();
  for (const active of [lights, []]) {
    yield workload(
      active.length ? 'alternate lit viewports' : 'alternate empty viewports',
      (i) => (i % 2 ? draw(small, 1280, 720, active) : draw(camera, width, height, active)),
      observe
    );
  }
}

function recordCameraRows(uniforms) {
  const names = ['projection_matrix', 'inv_projection_matrix', 'view_matrix', 'inv_view_matrix'];
  if (uniforms.has('scene_data_block.data.main_cam_inv_view_matrix')) names.push('main_cam_inv_view_matrix');
  const read = (name) => uniforms.get('scene_data_block.data.' + name);
  const entries = names.map(read);
  const perView = ['projection_matrix_view', 'inv_projection_matrix_view'].map(read).filter(Boolean);
  const viewport = read('viewport_size');
  const pixel = read('screen_pixel_size');
  const ambient = read('ambient_light_color_energy');
  const vectors = new Float64Array(8);
  const digest = createHash('sha256');
  const matrix = new Float64Array(16);
  return {
    sample() {
      for (const entry of entries) {
        matrix.set(entry.value.elements);
        digest.update(matrix);
      }
      for (const entry of perView) {
        matrix.set((entry.array ?? entry.value)[0].elements);
        digest.update(matrix);
      }
      viewport.value.toArray(vectors, 0);
      pixel.value.toArray(vectors, 2);
      ambient.value.toArray(vectors, 4);
      digest.update(vectors);
    },
    summary() {
      return { cameraSha256: digest.digest('hex') };
    },
  };
}

function sceneWithCamera(THREE) {
  const camera = new THREE.PerspectiveCamera(60, width / height, 0.05, 100);
  return {
    camera,
    width,
    height,
    time: 0,
    ambientLight: new THREE.Color(0.2, 0.3, 0.4),
    hasEnvironment: false,
    emissiveExposure: 1,
    directionalLights: [],
  };
}

function bindViews(THREE, name, uniforms, bind, perView = 1) {
  const scene = sceneWithCamera(THREE);
  const second = sceneWithCamera(THREE);
  second.width = 1280;
  second.height = 720;
  second.ambientLight.setRGB(0.75, 0.5, 0);
  second.camera.position.z = 3;
  second.camera.rotation.y = -0.4;
  second.camera.fov = 83;
  second.camera.updateProjectionMatrix();
  const { camera } = scene;
  function step(frame, alternate) {
    camera.position.x = frame / samples;
    camera.zoom = 1 + frame / samples;
    camera.updateProjectionMatrix();
    scene.width = width - 16 * (frame % 8);
    scene.height = height - 9 * (frame % 8);
    scene.ambientLight.r = frame / samples;
    scene.time = second.time = frame / 60;
    let checksum = 0;
    for (let index = 0; index < surfaceCount; index++) {
      // Reverse the order each frame so both cameras reach the digest outside the timer.
      const view = alternate && (Math.floor(index / perView) + frame) % 2 ? second : scene;
      const inverse = bind(view, index);
      checksum = Math.imul(checksum, 31) + Math.round(inverse.elements[0] * 1000);
    }
    return checksum;
  }
  const observe = () => recordCameraRows(uniforms);
  return [
    workload(name, (frame) => step(frame, false), observe),
    workload(
      name + (perView === 1 ? ' alternating cameras' : ' across two views'),
      (frame) => step(frame, true),
      observe
    ),
  ];
}

function bindSurfaces(THREE, spatialFrameOf, SCENE_BINDINGS, writeBindings) {
  const uniforms = new Map(SCENE_BINDINGS.map(({ uniform }) => [uniform, { value: null }]));
  return bindViews(THREE, 'bind scene uniforms per surface', uniforms, (scene, index) => {
    const draw = spatialFrameOf(scene, index % 4 === 0);
    writeBindings(SCENE_BINDINGS, uniforms, draw);
    return draw.inverseProjection;
  });
}

function* bindProgram(
  THREE,
  { transpileSpatial, disposeSpatial },
  { specialiseSpatial, writeSpatialBindings },
  renderingMethod
) {
  const shaders = [];
  function material() {
    const shader = transpileSpatial('shader_type spatial; void fragment() { ALBEDO = vec3(0.5); }', {
      renderingMethod,
    });
    shaders.push(shader);
    specialiseSpatial(shader, {
      drawsDirectionalSoftShadows: false,
      directionalLights: [],
      holdsReflectionProbes: false,
    });
    return shader;
  }
  try {
    const shader = material();
    const inverse = shader.uniforms.get('scene_data_block.data.inv_projection_matrix');
    const name = renderingMethod === 'gl_compatibility' ? 'Compatibility' : 'Forward+';
    // The Forward+ cluster belongs to a view, so bind each viewport's draws together.
    const perView = renderingMethod === 'forward_plus' ? surfaceCount / 2 : 1;
    yield* bindViews(
      THREE,
      `bind ${name} scene per surface`,
      shader.uniforms,
      (scene) => {
        writeSpatialBindings(shader, scene);
        return inverse.value;
      },
      perView
    );
    if (renderingMethod === 'gl_compatibility') {
      while (shaders.length < 8) material();
      yield* bindPositional(THREE, shaders, writeSpatialBindings);
    }
  } finally {
    for (const shader of shaders) disposeSpatial(shader);
  }
}

function recordPositional(shaders) {
  const digest = createHash('sha256');
  function record({ blocks, uniforms }, block, type) {
    const count = uniforms.get(type + '_light_count').value;
    const indices = uniforms.get(type + '_light_indices').array;
    digest.update(blocks.get(block).node.wordsOf({}).words);
    digest.update(Uint32Array.of(count, ...indices.slice(0, count)));
  }
  return {
    sample() {
      for (const shader of shaders) {
        record(shader, 'OmniLightData', 'omni');
        record(shader, 'SpotLightData', 'spot');
      }
    },
    summary() {
      return { packedSha256: digest.digest('hex') };
    },
  };
}

function bindPositional(THREE, shaders, writeSpatialBindings) {
  const scene = sceneWithCamera(THREE);
  // Keep all 32 lights of each type in view so every row in both blocks is active.
  scene.camera.position.z = 8;
  scene.camera.updateMatrixWorld();
  const lights = mixedLights(THREE, lightCount);
  scene.positionalLights = lights;
  const objects = surfaceBoxes(THREE).map((box) => ({ box, layers: 1, lightsBefore: 0 }));
  const moving = { box: new THREE.Box3(), layers: 1, lightsBefore: 0 };
  const materials = shaders.map((shader) => ({
    shader,
    omni: shader.uniforms.get('omni_light_count'),
    spot: shader.uniforms.get('spot_light_count'),
  }));
  function step(frame, edit, move = false) {
    if (edit) {
      lights[0].energy = lights[1].energy = 1 + (frame % 10) * 0.1;
      // Some source checkouts use the list identity to detect edits between batches.
      scene.positionalLights = lights.slice();
    }
    let checksum = 0;
    // Rotate the final eight draws so every surface reaches the digest.
    const offset = frame * materials.length;
    for (let draw = 0; draw < surfaceCount; draw++) {
      const { shader, omni, spot } = materials[draw % materials.length];
      const object = objects[(draw + offset) % surfaceCount];
      if (move) moving.box.copy(object.box);
      scene.pairedObject = move ? moving : object;
      writeSpatialBindings(shader, scene);
      checksum = checksumOf(checksumOf(checksum, omni.value), spot.value);
    }
    return checksum;
  }
  const observe = () => recordPositional(shaders);
  return [
    workload('bind unchanged Compatibility lights', (frame) => step(frame, false), observe),
    workload('bind moving objects to Compatibility lights', (frame) => step(frame, false, true), observe),
    workload('bind edited Compatibility lights', (frame) => step(frame, true), observe),
  ];
}

function recordPacked(block) {
  const digest = createHash('sha256');
  return {
    sample() {
      digest.update(block.words().words);
    },
    summary() {
      return { packedSha256: digest.digest('hex') };
    },
  };
}

function packLightRows(THREE, TemplateBlock, dense) {
  const block = new TemplateBlock(
    'lighting',
    [
      { name: 'rows', type: 'vec4', arraySize: lightCount },
      { name: 'energy', type: 'float' },
    ],
    () => undefined
  );
  const rows = block.writers.get('lighting.rows').array;
  const energy = block.writers.get('lighting.energy');
  for (let i = 0; i < lightCount; i++) rows[i] = new THREE.Vector4(i, 1, 2, 3);
  return workload(
    dense ? 'pack every light row' : 'pack one scalar beside light rows',
    (frame) => {
      let checksum = 0;
      for (let draw = 0; draw < surfaceCount; draw++) {
        const value = (frame * surfaceCount + draw) / surfaceCount;
        energy.value = value;
        if (dense) for (let i = 0; i < lightCount; i++) rows[i].set(value + i, value, 1 - value, 2 * value);
        const packed = block.words();
        checksum = Math.imul(checksum, 31) + packed.words[lightCount * 4];
        checksum = Math.imul(checksum, 31) + packed.words[(draw % lightCount) * 4 + 2];
      }
      return checksum;
    },
    () => recordPacked(block)
  );
}

function packMaterialInputs(THREE, TemplateBlock) {
  const fields = [
    ['world', 'mat4', () => new THREE.Matrix4()],
    ['basis', 'mat3', () => new THREE.Matrix3()],
    ['tint', 'vec4', () => new THREE.Color(1, 0.25, 0.5)],
    ['scale', 'vec2', () => new THREE.Vector2(1, 1)],
    ['offset', 'vec3', () => new Float32Array([0, 0, 1])],
    ['enabled', 'bvec2', () => [true, false]],
    ['layers', 'uint', () => 0xffffffff],
    ['strength', 'float', () => 1],
  ];
  const count = 8; // Eight entries of each type put 64 fields in a draw.
  const members = fields.map(([name, type]) => ({ name, type, arraySize: count }));
  const block = new TemplateBlock('material', members, () => undefined);
  const values = Object.fromEntries(
    fields.map(([name, , create]) => {
      const { array } = block.writers.get('material.' + name);
      for (let i = 0; i < count; i++) array[i] = create();
      return [name, array];
    })
  );
  return workload(
    'pack mixed material inputs',
    (frame) => {
      let checksum = 0;
      for (let draw = 0; draw < surfaceCount; draw++) {
        const index = draw % count;
        const value = frame + draw / surfaceCount;
        values.world[index].elements[12] = value;
        values.tint[index].r = 1 - draw / surfaceCount;
        values.offset[index][1] = -value;
        values.enabled[index][1] = draw % 3 === 0;
        values.strength[index] = draw % 5 === 0 ? undefined : value;
        const { words } = block.words();
        checksum = Math.imul(checksum, 31) + words[index * 16 + 12];
        checksum = Math.imul(checksum, 31) + words[words.length - 4];
      }
      return checksum;
    },
    () => recordPacked(block)
  );
}

/** A host checks the method table before every read and write, including a property with no method. */
function accessors(find) {
  const edits = [
    ['Camera3D', 'current'],
    ['Camera2D', 'enabled'],
    ['OmniLight3D', 'light_energy'],
    ['SpotLight3D', 'spot_angle'],
    ['MeshInstance3D', 'instance_shader_parameters/strength'],
    ['ColorRect', 'instance_shader_parameters/user_color'],
  ];
  return workload('resolve host property methods', (frame) => {
    let checksum = 0;
    for (let index = 0; index < surfaceCount; index++) {
      const [type, property] = edits[(frame + index) % edits.length];
      const get = find(type, 'getter', property);
      const set = find(type, 'setter', property);
      checksum = Math.imul(checksum, 31) + (get?.name.length ?? 0);
      checksum = Math.imul(checksum, 31) + (set?.name.length ?? 0);
    }
    return checksum;
  });
}

function* retainShadows(THREE, ViewportShadowAtlas) {
  const atlas = new ViewportShadowAtlas();
  const lights = new Set(Array.from({ length: lightCount }, () => new THREE.PointLight()));
  for (const light of lights) atlas.bindShadow(light.shadow);
  try {
    yield workload('retain shadow maps', () => {
      atlas.retain(lights);
      return lights.size;
    });
  } finally {
    atlas.dispose();
  }
}

async function runCpu(root, { shadows, godot, eachCaster, shadowDraws, allocations }) {
  const server = await sourceServer(root);
  try {
    // The source loader and Node can hold different three.js constructors even at the same revision.
    const THREE = await server.ssrLoadModule('three');
    const setup = {
      node: process.version,
      threeRevision: THREE.REVISION,
      root,
      cpu: cpus()[0]?.model,
      warmup,
      samples,
    };
    if (shadows) {
      const { measureShadows } = await import('./directionalShadows.mjs');
      let check;
      if (godot) {
        const { checkShadowCounts } = await import('./shadowReference.mjs');
        check = (scene, results, width, height) =>
          checkShadowCounts(scene, results, width, height, eachCaster, shadowDraws);
      }
      return { ...setup, ...(await measureShadows(server, THREE, measure, check)) };
    }
    const pairing = await server.ssrLoadModule(spatial + 'positionalLights.ts');
    const { showSceneElements } = await server.ssrLoadModule(spatial + 'sceneElements.ts');
    const elements = await server.ssrLoadModule(
      '/packages/textscene-core/src/godot/rendering/clusterElement.ts'
    );
    const bindings = await server.ssrLoadModule(spatial + 'spatialBindings.ts');
    const spatialFrameOf =
      bindings.spatialFrameOf ?? (await server.ssrLoadModule(spatial + 'spatialFrame.ts')).spatialFrameOf;
    const { writeBindings } = await server.ssrLoadModule(
      '/packages/textscene-core/src/shaders/uniforms/bindingTable.ts'
    );
    const { TemplateBlock } = await server.ssrLoadModule(
      '/packages/textscene-core/src/shaders/template/templateBlock.ts'
    );
    const { ViewportShadowAtlas } = await server.ssrLoadModule(
      '/packages/textscene-core/src/shaders/shadows/positional/viewportShadowAtlas.ts'
    );
    const compiler = await server.ssrLoadModule(spatial + 'transpileSpatial.ts');
    const methods = await server.ssrLoadModule('/packages/textscene-core/src/scene/nodeMethods.ts');
    function* workloads() {
      yield* lighting(THREE, pairing, showSceneElements, elements);
      yield* bindSurfaces(THREE, spatialFrameOf, bindings.SCENE_BINDINGS, writeBindings);
      yield* bindProgram(THREE, compiler, bindings, 'gl_compatibility');
      yield packLightRows(THREE, TemplateBlock, false);
      yield packLightRows(THREE, TemplateBlock, true);
      yield packMaterialInputs(THREE, TemplateBlock);
      yield* retainShadows(THREE, ViewportShadowAtlas);
      yield accessors(methods.findPortedAccessor);
      yield* bindProgram(THREE, compiler, bindings, 'forward_plus');
    }

    const results = [];
    for (const { name, step, observe } of workloads()) results.push(measure(name, step, observe));
    if (allocations) {
      let index = 0;
      for (const { name, step } of workloads()) {
        const result = results[index++];
        warm(step);
        let checksum = 0;
        result.allocations = await sampleBatches((frame) => {
          checksum = checksumOf(checksum, step(frame));
        }, samples);
        if (result.name !== name || result.checksum !== checksum)
          throw new Error(`Allocation run differs from the timed batch for ${name}`);
      }
    }
    return {
      ...setup,
      ...(allocations && { samplingInterval }),
      width,
      height,
      lightCount,
      surfaceCount,
      results,
    };
  } finally {
    await server.close();
  }
}

const { output, root, webgl, frames, godot } = options;
let report;
if (webgl) {
  const { recordLightEdits } = await import('./lightEdits.mjs');
  report = await recordLightEdits(webgl, frames);
} else report = await runCpu(root, options);

const json = JSON.stringify(report, null, 2);
if (output) await writeFile(output, `${json}\n`);
else console.log(json);
if (
  godot &&
  report.results.some((row) =>
    row.reference.some((r) => r.gap !== 0 || r.casters?.differences.length || (r.webgl && r.webgl.gap !== 0))
  )
) {
  console.error('Directional caster counts differ from Godot. Inspect the reference rows in the report.');
  process.exitCode = 1;
}
