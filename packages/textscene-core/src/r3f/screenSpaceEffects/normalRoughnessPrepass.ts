import * as THREE from 'three';
import {
  sampleJitter,
  standardSampleLocations,
  type SampleLocation,
} from '../../godot/rendering/msaaSampleLocations.js';
import { perObject } from '@textscene/utils/perObject';
import { visibleSurfaces, type Surface } from '../../shaders/pipeline/opaqueSurfaces';
import { nextScenePass } from '../../shaders/pipeline/scenePass.js';
import { drawPrepass, type PrepassDraw } from '../../shaders/pipeline/depthPrepass';
import { normalRoughnessDrawOf } from '../../shaders/pipeline/normalRoughnessDraws.js';
import { clearToZero } from '../../shaders/pipeline/clearToZero.js';
import { withFrameStep } from '../frameProfile/frameProfile.js';
import { fillBestFitNormalsTable } from '../../shaders/pipeline/bestFitNormalsTable.js';
import { resolveSamples, type PrepassBuffers } from './prepassBuffers.js';

/** Scratch for one prepass: three renders one scene at a time. */
const ndcOffset = new THREE.Matrix4();

/**
 * Draws the prepass of `camera`'s view of `scene` into `buffers`: each sample of the frame into its
 * own target, then the samples resolved into one frame. The caller restores the renderer's target.
 */
export function drawNormalRoughnessPrepass(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  buffers: PrepassBuffers
): void {
  withFrameStep(renderer, 'Normal-roughness prepass', () => {
    fillBestFitNormalsTable(renderer);
    drawSamplePrepasses(renderer, scene, camera, buffers.samplePrepasses);
    resolveSamples(renderer, buffers);
  });
}

/**
 * Draws the prepass of each sample of the frame into its target of `prepasses`, through `camera`
 * moved so each pixel's centre lands on the sample's standard location. A surface's normal and
 * roughness are those at the sample, where a multisampled draw of Godot's reads them at the
 * pixel's centre: one value across a flat face. The jitter stays under a pixel, so every sample
 * draws the surfaces `camera` sees.
 */
function drawSamplePrepasses(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  prepasses: readonly THREE.WebGLRenderTarget[]
): void {
  const surfaces = visibleSurfaces(scene, camera, hasPrepassDraw);
  if (prepasses.length === 1) {
    drawNormalRoughness(renderer, scene, camera, surfaces, prepasses[0]!);
    return;
  }
  const locations = standardSampleLocations(prepasses.length);
  prepasses.forEach((prepass, i) => {
    const jitter = sampleJitter(locations[i]!, prepass.width, prepass.height);
    drawNormalRoughness(renderer, scene, jitteredCamera(camera, jitter, i), surfaces, prepass);
  });
}

/**
 * Written only by `jitteredCamera`: per camera, one stand-in per sample. Each stand-in inherits the
 * camera and owns its projection, and three uploads a projection only for a camera it has not drawn
 * through since its last program change (`WebGLRenderer.js` `setProgram`), so each sample needs its own.
 */
const standInsOf = perObject((_camera: THREE.Camera) => new Map<number, THREE.Camera>());

function jitteredCamera(camera: THREE.Camera, jitter: SampleLocation, sample: number): THREE.Camera {
  const standIns = standInsOf(camera);
  let standIn = standIns.get(sample);
  if (!standIn) {
    standIn = Object.create(camera) as THREE.Camera;
    standIn.projectionMatrix = new THREE.Matrix4();
    standIns.set(sample, standIn);
  }
  // A translation by the jitter in clip space adds it to every point's NDC.
  ndcOffset.makeTranslation(jitter.x, jitter.y, 0);
  standIn.projectionMatrix.multiplyMatrices(ndcOffset, camera.projectionMatrix);
  return standIn;
}

/**
 * Draws the prepass of `surfaces` into `target`, cleared first to Godot's clear of zero and the
 * far plane (`render_forward_clustered.cpp:1916`).
 */
function drawNormalRoughness(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  surfaces: readonly Surface[],
  target: THREE.WebGLRenderTarget
): void {
  renderer.setRenderTarget(target);
  clearToZero(renderer);
  nextScenePass(renderer);
  for (const surface of surfaces)
    drawPrepass(renderer, scene, camera, surface, prepassDrawOf(surface.material)!);
}

/** @perFrame */
function hasPrepassDraw(material: THREE.Material): boolean {
  return prepassDrawOf(material) !== null;
}

/** @perFrame */
function prepassDrawOf(material: THREE.Material): PrepassDraw | null {
  return material.visible && material.colorWrite ? normalRoughnessDrawOf(material) : null;
}
