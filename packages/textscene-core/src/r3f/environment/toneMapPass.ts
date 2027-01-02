import { useCallback, useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { glowParamsFor } from '../../resources/environment/godotGlow';
import { NO_ENVIRONMENT_TONE_MAPPING } from '../../godot/rendering/environment/toneMapping';
import { projectRenderingMethod } from '../../parser/projectSettingsParser.js';
import { rendererOf } from '../../shaders/preprocessor/renderingMethod.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';
import { useMultisampledTarget } from '../offscreen/multisampledTarget';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen';
import { createPassTarget } from './passTarget';
import { isAnyStencilMaterialLive } from '../../shaders/pipeline/stencilState';
import { useGodotToneMapper } from './useGodotToneMapper';
import { useViewQuality } from '../viewShow/ViewShowContext';
import { usePassToneMap } from './passToneMap';
import { renderScene3D } from '../sceneCull/renderScene3D';

/**
 * The world buffer's texel type. Godot draws every 3D frame into RGBA16F
 * (`renderer_scene_render_rd.cpp:1128`), and its rounding shows (ADR-0061).
 */
const SCENE_BUFFER_TYPE = THREE.HalfFloatType;

export interface ToneMapPass {
  /** The buffer the world draws into, at the viewport's `msaa_3d` samples. */
  prepareWorldBuffer: () => THREE.WebGLRenderTarget;
  /**
   * Renders `scene` into `worldBuffer`, cleared by the render itself, and leaves the renderer as it
   * found it. Three applies the clear colour in the bound target's colour space only inside a
   * render's own clear (r187 `WebGLBackground.js:53`), so a clear before it writes the canvas's sRGB value.
   */
  drawWorld: (scene: THREE.Scene, camera: THREE.Camera) => void;
  /** Tonemaps `worldBuffer` into the target and restores the renderer. `camera` is the world's, or null. */
  toneMap: (camera: THREE.Camera | null) => void;
}

export interface ToneMapPassOptions {
  /** The target the pass writes, null for the canvas. */
  target: THREE.WebGLRenderTarget | null;
  /** Godot's `msaa_3d` mode. */
  msaaMode: number;
  width: number;
  height: number;
  /** Whether the target keeps the buffer's alpha: the viewport's transparent background. */
  transparentBackground: boolean;
  /** The viewport's `use_debanding`. */
  usesDebanding: boolean;
  /** The viewport's `screen_space_aa` at FXAA. */
  usesFxaa: boolean;
  /** `renderer_scene_render_rd.cpp:978-1025` */
  drawsEffects: boolean;
  /** The name the buffer's texture carries. */
  name: string;
}

/**
 * @canonical Godot's tonemap pass of a viewport
 */
export function useToneMapPass(options: ToneMapPassOptions): ToneMapPass {
  const { target, msaaMode, width, height, transparentBackground, usesDebanding, usesFxaa, name } = options;
  const { drawsEffects } = options;
  const passToneMap = usePassToneMap();
  const { settings } = passToneMap;
  const quality = useViewQuality();
  const dofBlur = drawsEffects && quality.dof && !transparentBackground ? passToneMap.dofBlur : null;
  const glow = useMemo(
    () => (drawsEffects && quality.glow && settings ? glowParamsFor(settings) : null),
    [drawsEffects, quality.glow, settings]
  );
  const toneMapper = useGodotToneMapper({
    glow,
    adjustments: (drawsEffects && settings?.adjustments) || null,
    toneMapping: settings?.toneMapping ?? NO_ENVIRONMENT_TONE_MAPPING,
    autoExposure: drawsEffects && quality.autoExposure ? passToneMap.autoExposure : null,
    dofBlur,
    transparentBackground,
    usesDebanding,
    usesFxaa,
    glowMap: glow ? passToneMap.glowMap : null,
    colorCorrection: drawsEffects ? passToneMap.colorCorrection : null,
  });
  const worldBuffer = useWorldBuffer(msaaMode, width, height, name, dofBlur !== null);
  const gl = useThree((state) => state.gl);
  const project = useProjectSettings();
  const sharesDepth =
    !worldBuffer.samples && rendererOf(projectRenderingMethod(project.settings)) === 'forward_plus';
  return useMemo(() => {
    let sceneToRender: THREE.Scene;
    let cameraToRender: THREE.Camera;
    let cameraToToneMap: THREE.Camera | null = null;
    /** @perFrame */
    const prepareWorldBuffer = () => {
      // A SubViewport can keep the last frame's colour. Keep its stencil so a new material cannot discard it.
      matchDepthToFrame(worldBuffer, sharesDepth, target !== null || isAnyStencilMaterialLive());
      return worldBuffer;
    };
    /** @perFrame */
    const renderPending = () => renderWorld(gl, prepareWorldBuffer(), sceneToRender, cameraToRender);
    /** @perFrame */
    const toneMapDraw = () => toneMapper?.render(gl, worldBuffer, target, cameraToToneMap);
    return {
      prepareWorldBuffer,
      /** @perFrame */
      drawWorld: (scene, camera) => {
        sceneToRender = scene;
        cameraToRender = camera;
        drawOffscreen(gl, renderPending);
      },
      /** @perFrame */
      toneMap: (camera) => {
        cameraToToneMap = camera;
        drawOffscreen(gl, toneMapDraw);
      },
    };
  }, [gl, toneMapper, worldBuffer, target, sharesDepth]);
}

/** @perFrame */
function renderWorld(
  gl: THREE.WebGLRenderer,
  worldBuffer: THREE.WebGLRenderTarget,
  scene: THREE.Scene,
  camera: THREE.Camera
): void {
  gl.autoClear = true;
  gl.setRenderTarget(worldBuffer);
  renderScene3D(gl, scene, camera);
}

function useWorldBuffer(
  msaaMode: number,
  width: number,
  height: number,
  name: string,
  readsDepth: boolean
): THREE.WebGLRenderTarget {
  const createWorldBuffer = useCallback(() => worldBufferOf(name, readsDepth), [name, readsDepth]);
  const worldBuffer = useMultisampledTarget(msaaMode, createWorldBuffer);
  useLayoutEffect(() => worldBuffer.setSize(width, height), [worldBuffer, width, height]);
  return worldBuffer;
}

/** Built with a stencil buffer, so its MSAA samples are those of Godot's depth format, which has one. */
function worldBufferOf(name: string, readsDepth: boolean): THREE.WebGLRenderTarget {
  const buffer = createPassTarget(`${name}::world`, { type: SCENE_BUFFER_TYPE });
  buffer.depthBuffer = true;
  buffer.stencilBuffer = true;
  // Alpha reads the earlier opaque copy. Only depth of field samples depth after the world draw.
  buffer.resolveDepthBuffer = readsDepth;
  // Resolving packed depth without its stencil changes the blur on ANGLE with lavapipe.
  buffer.resolveStencilBuffer = readsDepth;
  return buffer;
}

// render_scene_buffers_rd.cpp:732-744
function depthTextureOf(buffer: THREE.WebGLRenderTarget, sharesDepth: boolean): THREE.DepthTexture {
  const depth = new THREE.DepthTexture(buffer.width, buffer.height);
  if (buffer.stencilBuffer) {
    depth.format = THREE.DepthStencilFormat;
    depth.type = THREE.UnsignedInt248Type;
  }
  if (sharesDepth) depth.type = THREE.FloatType;
  return depth;
}

/** @perFrame */
function matchDepthToFrame(
  buffer: THREE.WebGLRenderTarget,
  sharesDepth: boolean,
  needsStencil: boolean
): void {
  const needsTexture = sharesDepth || buffer.resolveDepthBuffer;
  const correctType = sharesDepth === (buffer.depthTexture?.type === THREE.FloatType);
  if (buffer.stencilBuffer === needsStencil && !!buffer.depthTexture === needsTexture && correctType) return;
  // Three chooses the attachment format when it creates the framebuffer.
  buffer.dispose();
  buffer.stencilBuffer = needsStencil;
  buffer.depthTexture = needsTexture ? depthTextureOf(buffer, sharesDepth) : null;
}
