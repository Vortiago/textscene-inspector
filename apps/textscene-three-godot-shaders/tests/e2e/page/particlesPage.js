import * as THREE from 'three';
import { disposeParticles, ParticleProcess, transpileParticles } from '@textscene/three-godot-shaders';
import { framePixels } from './framePixels.js';
import { displayRenderer, godotCamera, linear, shaderTime } from './godotView.js';
import { withSceneGlobals } from './sceneGlobals.js';

const GODOT_CLEAR_COLOR = linear([0.3, 0.3, 0.3]);

/** `while (todo >= 0)` runs one step past the preprocess (`particles_storage.cpp:1559`). */
function settleSteps(seconds, frameTime) {
  let steps = 0;
  for (let todo = seconds; todo >= 0; todo -= frameTime) steps++;
  return steps;
}

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Each step's `FrameParams` as `_particles_process` writes it (`particles_storage.cpp:822-870`). */
function* frames(emitter, time) {
  const frameTime = 1 / emitter.fixedFps;
  let phase = 0;
  let cycle = 0;
  const steps = settleSteps(emitter.preprocess, frameTime);
  for (let frame = 0; frame < steps; frame++) {
    const next = (phase + frameTime / emitter.lifetime) % 1;
    if (frame > 0 && next < phase) cycle++;
    yield {
      emitting: true,
      system_phase: next,
      prev_system_phase: phase,
      cycle,
      explosiveness: emitter.explosiveness,
      randomness: emitter.randomness,
      time,
      delta: frameTime,
      frame,
      amount_ratio: 1,
      random_seed: emitter.seed,
      emission_transform: IDENTITY,
      emitter_velocity: [0, 0, 0],
      interp_to_end: 0,
    };
    phase = next;
  }
}

/** The particles after the first frame's steps, one row a particle. */
function settledParticles(particles, emitter, time) {
  const process = new ParticleProcess(particles, emitter.amount, 1);
  let clear = true;
  for (const frame of frames(emitter, time)) {
    const push = {
      lifetime: emitter.lifetime,
      clear,
      total_particles: emitter.amount,
      use_fractional_delta: true,
      sub_emitter_mode: false,
      can_emit: false,
    };
    process.step(displayRenderer, [particles.frameWords(frame)], push);
    clear = false;
  }
  const words = process.read(displayRenderer);
  process.dispose();
  return words;
}

const PARTICLE_FLAG_ACTIVE = 1;

/** A quad of the draw pass's size for each live particle, posed and tinted as the copy stage hands it on. */
function particleQuads(words, { stride, offsets }, emitter) {
  const floats = new Float32Array(words.buffer);
  const live = [];
  for (let start = 0; start < words.length; start += stride)
    if (words[start + offsets.get('flags')] & PARTICLE_FLAG_ACTIVE) live.push(start);
  const mesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(emitter.quad, emitter.quad),
    new THREE.MeshBasicMaterial(),
    live.length
  );
  live.forEach((start, index) => {
    const xform = offsets.get('xform');
    mesh.setMatrixAt(index, new THREE.Matrix4().fromArray(floats, start + xform));
    const color = start + offsets.get('color');
    mesh.setColorAt(index, new THREE.Color(floats[color], floats[color + 1], floats[color + 2]));
  });
  return mesh;
}

/** The pixels of `spec`'s particles, or `{ error }` when the transpilation refuses the shader. */
function drawParticles(spec) {
  let particles;
  try {
    particles = transpileParticles(spec.source);
  } catch (error) {
    return { error: String(error.message ?? error) };
  }
  const words = settledParticles(particles, spec.emitter, shaderTime(spec.clock));
  const scene = new THREE.Scene();
  scene.add(particleQuads(words, particles.particleLayout, spec.emitter));
  const { width, height } = spec;
  displayRenderer.setClearColor(GODOT_CLEAR_COLOR, 1);
  const pixels = framePixels(displayRenderer, scene, godotCamera(spec), {
    width,
    height,
    colorSpace: THREE.SRGBColorSpace,
  });
  disposeParticles(particles);
  return { pixels: Array.from(pixels) };
}

globalThis.drawParticles = withSceneGlobals(drawParticles);
