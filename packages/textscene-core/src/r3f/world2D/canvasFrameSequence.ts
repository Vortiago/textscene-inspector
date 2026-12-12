import { createContext, createElement, useContext, useLayoutEffect, type ReactNode } from 'react';
import type * as THREE from 'three';
import { withScenePose } from '../sceneRenderCamera';
import { withWorldFrame } from '../worldMatrixFrame';
import { withFrameStep } from '../frameProfile/frameProfile';

/** The steps one canvas runs for one frame. Each canvas holds one, and its steps register in it. */
export interface CanvasFrameSteps {
  /** The shadow casters and the light poses of this canvas (`renderer_viewport.cpp:556`, `:642`). */
  readonly shadowSamplers: Set<() => void>;
  /** The pass steps and the light accumulation of this canvas, or null with no light pass. */
  lightPass: (() => void) | null;
  /** Translated items' record writes: three uploads geometry before a draw hook (`WebGLRenderer.js:1912`). */
  readonly recordWriters: Set<() => void>;
}

export function createCanvasFrameSteps(): CanvasFrameSteps {
  return { shadowSamplers: new Set(), lightPass: null, recordWriters: new Set() };
}

/** A step around each canvas frame's draw, after its records are written. */
export interface AroundDraw {
  readonly before: () => void;
  readonly after: () => void;
}

/** Written only by `aroundCanvasDraws`: the batching, once a translated item joins it. */
const aroundDraws = new Set<AroundDraw>();

/**
 * Adds `step` around each canvas frame's draw, and answers how to take it off.
 * @notPerFrame a renderer adds its step once, when the first translated item joins
 */
export function aroundCanvasDraws(step: AroundDraw): () => void {
  aroundDraws.add(step);
  return () => aroundDraws.delete(step);
}

/** Written only by `runCanvasFrame` and `before`: the steps whose `before` ran in the frame drawing now. */
let begun = 0;
/** Written only by `runCanvasFrame` and `after`: the steps left to end, so a step never begun never ends. */
let toEnd = 0;

/** Written only by `runCanvasFrame`: the renderer of the running frame, whose profile times the records. */
let frameRenderer: THREE.WebGLRenderer | null = null;

/** @perFrame */
const run = (step: () => void) => step();

/**
 * Runs the shadow samplers, the light pass, the record writes, then draws (`renderer_viewport.cpp:688`).
 * @perFrame
 */
export function runCanvasFrame(
  renderer: THREE.WebGLRenderer,
  steps: CanvasFrameSteps,
  scene: THREE.Scene,
  drawItems: () => void
): void {
  const outerRenderer = frameRenderer;
  frameRenderer = renderer;
  let hasHeldPose: boolean;
  try {
    hasHeldPose = withWorldFrame(scene, runSteps, steps);
  } finally {
    frameRenderer = outerRenderer;
  }
  const outerBegun = begun;
  begun = 0;
  try {
    aroundDraws.forEach(before);
    // A held pose restores its bones after the frame's walk, so the render walks again to draw them at rest.
    if (hasHeldPose) drawItems();
    else drawOnFrameWalk(scene, drawItems);
  } finally {
    toEnd = begun;
    begun = outerBegun;
    aroundDraws.forEach(after);
  }
}

/** @perFrame */
const before = (step: AroundDraw) => {
  step.before();
  begun += 1;
};
/** @perFrame */
const after = (step: AroundDraw) => {
  if (toEnd-- > 0) step.after();
};

/**
 * True when the record writes held a pose of the scene.
 * @perFrame
 */
function runSteps(steps: CanvasFrameSteps, scene: THREE.Object3D): boolean {
  steps.shadowSamplers.forEach(run);
  steps.lightPass?.();
  if (steps.recordWriters.size === 0) return false;
  // A record reads the world matrix a pose writes only for the render, such as a posed Bone2D's.
  return withScenePose(scene, writeRecords, steps.recordWriters);
}

/** @perFrame */
function writeRecords(writers: Set<() => void>): void {
  withFrameStep(frameRenderer!, 'Canvas records', writeEach, writers);
}

/** @perFrame */
function writeEach(writers: Set<() => void>): void {
  writers.forEach(run);
}

/**
 * Draws with three's own walk of the scene off (r187 `WebGLRenderer.js:1667`): the frame walked it.
 * @perFrame
 */
function drawOnFrameWalk(scene: THREE.Scene, drawItems: () => void): void {
  const wasAutoUpdated = scene.matrixWorldAutoUpdate;
  scene.matrixWorldAutoUpdate = false;
  try {
    drawItems();
  } finally {
    scene.matrixWorldAutoUpdate = wasAutoUpdated;
  }
}

/** The steps of the canvas around a component, or null outside one, where no canvas runs a step. */
export const CanvasFrameStepsContext = createContext<CanvasFrameSteps | null>(null);

// Apart from the steps: a lighting boundary hides the light steps, and the drawing canvas writes the records.
const CanvasRecordWritersContext = createContext<Set<() => void> | null>(null);

/** Provides `steps` as the frame steps of the canvas inside, its record writers among them. */
export function CanvasFrameStepsProvider({
  steps,
  children,
}: {
  steps: CanvasFrameSteps;
  children: ReactNode;
}) {
  const writers = createElement(
    CanvasRecordWritersContext.Provider,
    { value: steps.recordWriters },
    children
  );
  return createElement(CanvasFrameStepsContext.Provider, { value: steps }, writers);
}

/** Runs `sample` as a shadow sampler of the enclosing canvas. */
export function useShadowSampler(sample: () => void): void {
  const steps = useContext(CanvasFrameStepsContext);
  useLayoutEffect(() => {
    if (!steps) return;
    steps.shadowSamplers.add(sample);
    return () => {
      steps.shadowSamplers.delete(sample);
    };
  }, [steps, sample]);
}

/** Runs `write` as a record writer of the enclosing canvas. */
export function useRecordWriter(write: (() => void) | null): void {
  const writers = useContext(CanvasRecordWritersContext);
  useLayoutEffect(() => {
    if (!writers || !write) return;
    writers.add(write);
    return () => {
      writers.delete(write);
    };
  }, [writers, write]);
}

/** Runs `lightPass` as the light pass of the enclosing canvas. */
export function useCanvasLightPass(lightPass: () => void): void {
  const steps = useContext(CanvasFrameStepsContext);
  useLayoutEffect(() => {
    if (!steps) return;
    steps.lightPass = lightPass;
    return () => {
      if (steps.lightPass === lightPass) steps.lightPass = null;
    };
  }, [steps, lightPass]);
}
