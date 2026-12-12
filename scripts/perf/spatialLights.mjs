import { deepStrictEqual } from 'node:assert';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { cpus } from 'node:os';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { findRepoRoot, REPO_ROOT } from '../repoRoot.mjs';
import { sourceServer } from '../sourceServer.mjs';

const width = 1920;
const height = 1080;
const lightCount = 64;
const surfaceCount = 256;
const warmup = 20;
const samples = 80;
const spatial = '/packages/textscene-core/src/shaders/spatial/';

function lightAt(index) {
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

function measure(name, step, observe) {
  for (let i = 0; i < warmup; i++) step(i);
  const times = [];
  let checksum = 0;
  const observation = observe?.();
  for (let i = 0; i < samples; i++) {
    const start = performance.now();
    const value = step(i);
    times.push(performance.now() - start);
    observation?.sample();
    checksum = (Math.imul(checksum, 31) + value) >>> 0;
  }
  times.sort((a, b) => a - b);
  const ms = (fraction) => Number(times[Math.ceil(samples * fraction) - 1].toFixed(4));
  return { name, medianMs: ms(0.5), p90Ms: ms(0.9), checksum, ...observation?.summary() };
}

function record({ pairedLightsOf, RenderLightPairs }, showSceneElements) {
  const lights = Array.from({ length: lightCount }, (_, index) => lightAt(index));
  const surfaces = Array.from({ length: surfaceCount }, (_, i) =>
    new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3((i % 16) - 8, 0, -3 - Math.floor(i / 16)),
      new THREE.Vector3(1, 1, 1)
    )
  );
  function pair(prepared) {
    prepared?.update(lights);
    let score = 0;
    for (const box of surfaces) {
      const flags = prepared ? prepared.forBox(box, 1) : pairedLightsOf(lights, box, 1);
      score += Number(flags.hasProjector) + 2 * Number(flags.hasSoftShadows);
    }
    return score;
  }
  const results = [measure('pair plain lights', () => pair())];
  for (let i = 0; i < lights.length; i += 4) {
    lights[i].size = 0.2;
    lights[i + 1].projectorRect = new THREE.Vector4(0, 0, 1, 1);
  }
  results.push(measure('pair mixed lights', () => pair()));
  // A comparison checkout may only have the package entry point.
  if (RenderLightPairs) {
    const pairs = new RenderLightPairs();
    pairs.update(lights);
    for (const box of surfaces) deepStrictEqual(pairs.forBox(box, 1), pairedLightsOf(lights, box, 1));
    results.push(measure('pair mixed lights per render', () => pair(pairs)));
  }
  const camera = new THREE.PerspectiveCamera(60, width / height, 0.05, 100);
  let texture;
  let cluster;
  const buffers = new Map([
    [
      'cluster_buffer',
      {
        place() {},
        readFrom(rows) {
          texture = rows;
        },
      },
    ],
  ]);
  function observe() {
    let last = cluster.words;
    let allocatedBytes = 0;
    return {
      sample() {
        if (cluster.words !== last) allocatedBytes += cluster.words.byteLength;
        last = cluster.words;
      },
      summary() {
        return {
          replacedClusterBytes: allocatedBytes,
          finalRowsSha256: createHash('sha256').update(texture.image.data).digest('hex'),
        };
      },
    };
  }
  function draw() {
    cluster = showSceneElements(buffers, { camera, width, height, positionalLights: lights.slice() });
    return cluster.words[Math.floor(cluster.height / 2) * (cluster.typeSize / cluster.height)];
  }
  results.push(measure('unchanged light values', draw, observe));
  results.push(
    measure(
      'animate energy',
      (i) => {
        lights[0].energy = 1 + (i % 10) * 0.1;
        return draw();
      },
      observe
    )
  );
  results.push(
    measure(
      'pan camera',
      (i) => {
        camera.position.x = i / samples;
        camera.updateMatrixWorld();
        return draw();
      },
      observe
    )
  );
  return results;
}

function bindSurfaces({ spatialFrameOf, SCENE_BINDINGS }, writeBindings) {
  const camera = new THREE.PerspectiveCamera(60, width / height, 0.05, 100);
  const scene = {
    camera,
    width,
    height,
    time: 0,
    ambientLight: new THREE.Color(0.2, 0.3, 0.4),
    hasEnvironment: false,
    emissiveExposure: 1,
    directionalLights: [],
  };
  const uniforms = new Map(SCENE_BINDINGS.map(({ uniform }) => [uniform, { value: null }]));
  return measure('bind scene uniforms per surface', (frame) => {
    camera.position.x = frame / samples;
    camera.zoom = 1 + frame / samples;
    camera.updateProjectionMatrix();
    let checksum = 0;
    for (let index = 0; index < surfaceCount; index++) {
      const draw = spatialFrameOf({ ...scene, time: frame / 60 }, index % 4 === 0);
      writeBindings(SCENE_BINDINGS, uniforms, draw);
      checksum += Math.round(draw.inverseProjection.elements[0] * 1000);
    }
    return checksum;
  });
}

function retainShadows(ViewportShadowAtlas) {
  const atlas = new ViewportShadowAtlas();
  const lights = new Set(Array.from({ length: lightCount }, () => new THREE.PointLight()));
  for (const light of lights) atlas.bindShadow(light.shadow);
  try {
    return measure('retain shadow maps', () => {
      atlas.retain(lights);
      return lights.size;
    });
  } finally {
    atlas.dispose();
  }
}

async function runCpu(root) {
  const server = await sourceServer(root);
  try {
    const pairing = await server.ssrLoadModule(spatial + 'positionalLights.ts');
    const { showSceneElements } = await server.ssrLoadModule(spatial + 'sceneElements.ts');
    const bindings = await server.ssrLoadModule(spatial + 'spatialBindings.ts');
    const { writeBindings } = await server.ssrLoadModule(
      '/packages/textscene-core/src/shaders/uniforms/bindingTable.ts'
    );
    const { ViewportShadowAtlas } = await server.ssrLoadModule(
      '/packages/textscene-core/src/shaders/shadows/positional/viewportShadowAtlas.ts'
    );
    const results = record(pairing, showSceneElements);
    results.push(bindSurfaces(bindings, writeBindings));
    results.push(retainShadows(ViewportShadowAtlas));
    return {
      node: process.version,
      root,
      cpu: cpus()[0]?.model,
      width,
      height,
      lightCount,
      surfaceCount,
      warmup,
      samples,
      results,
    };
  } finally {
    await server.close();
  }
}

const args = process.argv.slice(2);
const output = args[0] === '--out' ? args.splice(0, 2)[1] : null;
if (output !== null && (!output || output.startsWith('--'))) throw new Error('--out needs a JSON file path');
let report;
if (args.length === 0) report = await runCpu(REPO_ROOT);
else if (args.length === 2 && args[0] === '--source') {
  const root = resolve(args[1]);
  if (findRepoRoot(root) !== root) throw new Error(`Expected a checkout root at ${root}`);
  report = await runCpu(root);
} else if (args[0] === '--webgl') {
  const { recordLightEdits } = await import('./lightEdits.mjs');
  report = await recordLightEdits(args.slice(1));
} else
  throw new Error(
    'Usage: pnpm perf:lights [--out <report.json>] [--source <checkout> | --webgl [<scene> --set <path>:<property>=<value> ...]]'
  );

const json = JSON.stringify(report, null, 2);
if (output) await writeFile(output, `${json}\n`);
else console.log(json);
