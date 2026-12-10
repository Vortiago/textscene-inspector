/**
 * Godot's 2D canvas light pass (`drivers/gles3/shaders/canvas.glsl`). The albedo enters every light
 * term, so `color.rgb = albedo × S`: S starts at a seed, then each light on the item's list adds
 * `rgb * a`, subtracts it or mixes toward `rgb` by `a`, in list order. S depends only on the seed
 * and on the list, so it is accumulated once per (seed, list) offscreen, and each item multiplies
 * by its own. A MIX over an ADD does not commute, so a list's lights must share one buffer.
 */
/*
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 */

import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { CanvasModulateContext } from '../canvasModulate.js';
import { canvasNumbersOf, CanvasColorSpaceProvider, type CanvasColorSpace } from '../canvasColorSpace.js';
import { ShadowCasterStage } from './ShadowCasterStage.js';
import { CanvasLightSequenceProvider } from './useLightSequence.js';
import type { PassMeshRole } from './itemLightList.js';
import {
  CanvasLighting2DContext,
  type ApartPlacer,
  type CanvasLighting2D,
  type LightPassStep,
} from './lightPassContext.js';
import type { LightPassHost } from './lightPassHost.js';
import { PlacementRegistry, useLightRegistry } from './lightRegistry.js';
import { accumulatorType } from './lightAccumulationTargets.js';
import { LightListBook } from './lightListBook.js';
import { createSeedMaterial, LightAccumulatorSeed } from './lightSeedQuad.js';
import { renderLightLists, type PassMesh } from './lightAccumulationPass.js';
import { capItemLights, type CappedItem } from './itemLightCap.js';
import { LightPassInputs } from './lightPassInputs.js';
import type { Rect2 } from '../../godot/math/rect2.js';
import type { Rgba } from '../../godot/math/math.js';
import { useDisposeOnRelease } from '../useDisposeOnRelease.js';
import type { CanvasLightRows } from './lightRows.js';
import { createShadowCasterRegistry } from './shadowCasterRegistry.js';
import { TemplateSdf } from './templateSdf.js';
import { useSdfSettings } from '../contexts/SdfSettingsContext.js';
import { useShadowAtlasSize } from './shadowMap/useShadowAtlasSize.js';
import { TemplateShadows } from './templateShadows.js';
import { contextCanvasLights } from '../../shaders/rendererShaderOptions.js';

interface CanvasLightPassProps {
  /** The canvas the pass lights, and the caller that runs it. */
  host: LightPassHost;
  /**
   * The canvas tint, where `S` starts for an ordinary item. It is the `useCanvasModulateColor(nodes)`
   * of this canvas, which the pass publishes to the items, so the seed and the tint they divide out agree.
   */
  canvasModulate: Rgba;
  /** The space the canvas draws in. The pass provides it to everything inside, so the seed and the items agree. */
  space: CanvasColorSpace;
  children: ReactNode;
}

/** @perFrame */
const bindItemList = (_handed: readonly number[] | null, item: CappedItem) => item.bindList();

/** @perFrame */
const bindMovedList = (item: CappedItem) => item.bindList();

/**
 * One canvas's 2D light pass. The host runs it once a frame, as the light step of its canvas frame
 * (`runCanvasFrame`): after the shadow samples and the camera framing, before the items draw.
 *
 * @canonical The 2D light pass of a canvas
 */
export function CanvasLightPass({ host, canvasModulate, space, children }: CanvasLightPassProps) {
  const gl = useThree((s) => s.gl);
  const { scene, camera, readBufferSize, readClip } = host;
  const seedModulate = useMemo(() => canvasNumbersOf(space, canvasModulate), [space, canvasModulate]);

  const [lights, registerLight] = useLightRegistry();
  const placements = useMemo(() => new PlacementRegistry(), []);

  // Read by the pass each frame, like the pass meshes.
  const apartPlacers = useRef(new Map<number, ApartPlacer>()).current;
  const registerApartPlacer = useCallback(
    (ordinal: number, placer: ApartPlacer) => {
      apartPlacers.set(ordinal, placer);
      return () => {
        if (apartPlacers.get(ordinal) === placer) apartPlacers.delete(ordinal);
      };
    },
    [apartPlacers]
  );
  // Read by the template draws each render. The lights follow each new state before the draws read them.
  const lightRows = useRef<CanvasLightRows | null>(null);
  lightRows.current ??= { lights, shadows: new TemplateShadows() };
  lightRows.current.lights = lights;
  const rows = lightRows.current;
  useDisposeOnRelease(rows.shadows);
  // Occluders matter to the lights and to the canvas SDF, so their registry and the SDF live with this pass.
  const casterRegistry = useMemo(createShadowCasterRegistry, []);
  const sdf = useMemo(() => new TemplateSdf(), []);
  useDisposeOnRelease(sdf);
  const sdfSettings = useSdfSettings();
  const atlasSize = useShadowAtlasSize();
  const bufferSize = useRef(new THREE.Vector2()).current;
  // One per ordinal, kept for the canvas's life, so an item binds it once: ordinals are dense and
  // reused, so the map stays as small as the most lights the canvas has held at once.
  const apartPlaces = useRef(new Map<number, THREE.Vector3>()).current;
  const apartPlace = useCallback(
    (ordinal: number) => {
      let place = apartPlaces.get(ordinal);
      if (!place) {
        place = new THREE.Vector3();
        apartPlaces.set(ordinal, place);
      }
      return place;
    },
    [apartPlaces]
  );
  // One target per list holds the buffers its items read, and one draw fills them all: a light's
  // shadow is evaluated once per fragment, as in Godot (`canvas.glsl:839`). The buffers are floats,
  // since blending onto the canvas would clamp before the albedo multiply and flatten `energy = 2`.
  const book = useMemo(() => new LightListBook(accumulatorType(gl), apartPlace), [gl, apartPlace]);
  useDisposeOnRelease(book);

  // Read by the pass each frame, so a mesh needs no re-render of the provider to join it.
  const passMeshes = useRef(new Set<PassMesh>()).current;
  const registerPassMesh = useCallback(
    (mesh: THREE.Object3D, ordinal: number, role: PassMeshRole) => {
      const entry = { mesh, ordinal, role };
      passMeshes.add(entry);
      return () => {
        passMeshes.delete(entry);
      };
    },
    [passMeshes]
  );

  // Read by the cap each frame, like the pass meshes, with what each item was last handed.
  const cappedItems = useRef(new Map<CappedItem, readonly number[] | null>()).current;
  const registerCappedItem = useCallback(
    (item: CappedItem) => {
      cappedItems.set(item, null);
      return () => {
        cappedItems.delete(item);
      };
    },
    [cappedItems]
  );
  // Written by the cap each frame, read by the pass that follows it.
  const windows = useRef(new Map<string, Rect2>()).current;
  // Written by the cap each frame: the items it moved to another list, which bind it once it is planned.
  const moved = useRef(new Set<CappedItem>()).current;

  // Read by the pass each frame, like the pass meshes.
  const passSteps = useRef(new Set<LightPassStep>()).current;
  const registerPassStep = useCallback(
    (step: LightPassStep) => {
      step(camera, readClip());
      passSteps.add(step);
      return () => {
        passSteps.delete(step);
      };
    },
    [camera, readClip, passSteps]
  );

  const seedMaterial = useMemo(createSeedMaterial, []);
  useDisposeOnRelease(seedMaterial);

  const resolution = useRef(new THREE.Vector2(1, 1)).current;

  const inputs = useRef(new LightPassInputs()).current;
  const perRender = useMemo(() => contextCanvasLights(gl.getContext() as WebGL2RenderingContext), [gl]);
  // A restored context holds blank targets, which the kept inputs would not draw again.
  useEffect(() => {
    const forget = () => {
      inputs.forget();
      sdf.forget();
    };
    gl.domElement.addEventListener('webglcontextrestored', forget);
    return () => gl.domElement.removeEventListener('webglcontextrestored', forget);
  }, [gl, inputs, sdf]);

  // Each frame, the steps and the cap measure first, so the lists follow the rects of the frame
  // before, and the accumulation draws after.
  const run = useCallback(() => {
    // A host that moves its camera this frame leaves `matrixWorldInverse` a frame old, and the
    // list windows project through it before the first draw refreshes it.
    camera.updateWorldMatrix(true, false);
    const clip = readClip();
    for (const step of passSteps) step(camera, clip);
    capItemLights({ lights, items: cappedItems, passMeshes, viewport: clip.rect, windows, perRender, moved });
    if (book.plan(lights, placements)) cappedItems.forEach(bindItemList);
    else moved.forEach(bindMovedList);
    moved.clear();
    for (const ordinal of book.apartOrdinals) apartPlacers.get(ordinal)?.(apartPlace(ordinal));
    readBufferSize(bufferSize);
    const view = { camera, size: { width: bufferSize.x, height: bufferSize.y } };
    rows.shadows.draw(gl, view, lights, casterRegistry.casters(), atlasSize);
    sdf.draw(gl, view, casterRegistry.casters(), sdfSettings);
    renderLightLists({
      gl,
      scene,
      camera,
      lists: book.accumulation,
      passMeshes,
      seedMaterial,
      canvasModulate: seedModulate,
      resolution,
      readBufferSize,
      windows,
      inputs,
    });
  }, [
    gl,
    scene,
    camera,
    readBufferSize,
    readClip,
    passSteps,
    rows,
    casterRegistry,
    atlasSize,
    sdf,
    sdfSettings,
    bufferSize,
    lights,
    cappedItems,
    passMeshes,
    windows,
    moved,
    placements,
    book,
    apartPlacers,
    apartPlace,
    seedMaterial,
    seedModulate,
    resolution,
    inputs,
    perRender,
  ]);
  useEffect(() => {
    host.run.current = run;
    return () => {
      host.run.current = null;
    };
  }, [host, run]);

  const value = useMemo<CanvasLighting2D>(
    () => ({
      lists: book.lists,
      lights,
      resolution,
      registerLight,
      registerItem: placements.declare,
      registerCappedItem,
      registerApartPlacer,
      lightRows: rows,
      sdf,
      registerPassMesh,
      registerPassStep,
    }),
    [
      book,
      lights,
      resolution,
      registerLight,
      placements,
      registerCappedItem,
      registerApartPlacer,
      rows,
      sdf,
      registerPassMesh,
      registerPassStep,
    ]
  );

  return (
    <CanvasColorSpaceProvider value={space}>
      <CanvasLighting2DContext.Provider value={value}>
        {lights.size > 0 && <LightAccumulatorSeed material={seedMaterial} />}
        {/* The light list's order is a canvas-wide fact, derived once here, not by each light. */}
        <CanvasLightSequenceProvider viewportPath={host.canvasPath}>
          <CanvasModulateContext.Provider value={canvasModulate}>
            <ShadowCasterStage registry={casterRegistry}>{children}</ShadowCasterStage>
          </CanvasModulateContext.Provider>
        </CanvasLightSequenceProvider>
      </CanvasLighting2DContext.Provider>
    </CanvasColorSpaceProvider>
  );
}
