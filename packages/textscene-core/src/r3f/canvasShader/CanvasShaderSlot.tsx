import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { Rgba } from '../../godot/math/math';
import { canvasItemSamplerFilter, canvasItemSamplerRepeat } from '../../godot/scene/canvasItem';
import { TEXTURE_FILTER_WORDS } from '../../godot/rendering/materials/textureFilter';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import type { CanvasTextureRepeat, CanvasTextureState } from '../../shaders/canvas/canvasTexture';
import { useCanvasColorSpace } from '../canvasColorSpace';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import type { CanvasItemTextureSampler } from '../canvasItemTextureSampler';
import { useCanvasModulate } from '../canvasModulate';
import { useRecordWriter } from '../world2D/canvasFrameSequence';
import { useTemplateDrawClaim, useTemplateLighting } from '../components/LitCanvasItemPixels';
import { useSnaps2DVerticesToPixel } from '../contexts/PixelSnapContext';
import { samplerReferences, useShaderTextures } from '../shaderTextures/shaderTextures';
import { clearUnboundSamplers } from '../shaderTextures/samplerValues';
import { useCanvasInstanceValues } from '../instanceUniforms/canvasInstanceValues';
import { useNodeInstanceValues } from '../instanceUniforms/useNodeInstanceValues';
import { useInstanceMaterial } from '../instanceUniforms/useInstanceMaterial';
import { useNodePath } from '../contexts/NodePathContext';
import { useOptionalHierarchy } from '../contexts/HierarchyContext';
import { useByValue } from '../hooks/useByValue';
import { sameData } from '../../utils/sameData';
import { NO_INSTANCE_VALUES } from '../../godot/scene/instanceShaderParameters';
import { useShaderRefusalWarning, useShaderTranslator } from '../shaderTranslator/useShaderTranslator';
import { sameCommandLayout, type CanvasShaderCommand } from './canvasCommands';
import type { CanvasShaderDraw } from './canvasShaderDraw';
import { DEFAULT_SHADER } from './defaultShaders';
import { loadCanvasShaderDraw } from './loadCanvasShaderDraw';
import { useCanvasLinks } from './useCanvasLinks';
import { topDownTexture } from '../../resources/textures/topDownTexture';
import { useCanvasShaderMaps, type LackingMaps } from './useCanvasShaderMaps';
import { useTiledUploads } from '../tiledUpload/useTiledUploads';
import { TiledUploadContext } from '../tiledUpload/TiledUploadContext';
import type { CanvasItemTexture } from '../canvasItemTexture';
import { ScreenReader, useCanvasScreen, useScreenReader } from '../canvasBackBuffer/canvasScreen';
import { useCanvasLighting2D } from '../lighting2d/lightPassContext';

const LOAD_FAILURE =
  '[material] The previewer could not load its canvas shader translator, and draws nothing. Reload to try again.';

/** What an item draws through a canvas_item shader: its commands, and the texture they share. */
export interface CanvasItemCommands {
  readonly textureOwner?: object;
  readonly jobSlot?: object;
  /** In draw order. */
  readonly commands: readonly CanvasShaderCommand[];
  /** The texture the commands draw, or null for Godot's white default texture. */
  readonly texture: THREE.Texture | null;
  /** The item's CanvasTexture, whose maps the shader reads, or undefined for a plain texture. */
  readonly canvasTexture?: CanvasItemTexture;
  readonly sampler: CanvasItemTextureSampler;
}

interface CanvasShaderSlotProps extends CanvasItemCommands {
  shader: ShaderText;
  /** `Item::final_modulate`, in sRGB. */
  finalModulate: Rgba;
  /** The `renderOrder` of the first batch, which orders it inside the canvas item's group. */
  firstOrder: number;
  /** The buffer a group's rect or a clip mask reads as its screen texture, in place of the canvas's. */
  screenTexture?: THREE.Texture;
  /** Receives the draw, for a caller that sets its commands each frame. */
  drawRef?: { current: CanvasShaderDraw | null };
}

// A refused shader draws Godot's default (`renderer_canvas_render_rd.cpp:2319-2323`), a loading one nothing.
export function CanvasShaderSlot(props: CanvasShaderSlotProps) {
  const {
    shader,
    commands,
    texture,
    textureOwner,
    canvasTexture,
    sampler,
    finalModulate,
    firstOrder,
    screenTexture,
    drawRef,
  } = props;
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const translator = useShaderTranslator(loadCanvasShaderDraw, shader, LOAD_FAILURE);
  const module = translator?.module ?? null;
  const sampling = translator?.sampling;
  const usesLinearColors = useCanvasColorSpace().isLinear;
  const canvasScreen = useCanvasScreen().backBuffer.target.texture;
  const program = useByValue(
    useMemo(() => module?.canvasShaderInputs(shader, samplerReferences), [module, shader]),
    sameData
  );
  const compiled = useMemo(
    () =>
      translator &&
      translator.module.canvasShaderOf(program!, {
        ...translator.options,
        sampling: translator.sampling,
        usesLinearColors,
        globals: translator.globals,
      }),
    [translator, program, usesLinearColors]
  );
  const shaded = compiled && 'item' in compiled ? compiled : null;
  const item = shaded?.item ?? null;
  useDisposeOnRelease(shaded);
  useEffect(() => {
    if (item) module!.warnOnTranslatorFault(shader, item);
  }, [module, shader, item]);
  const refusal = compiled && 'refusal' in compiled ? compiled.refusal : null;
  useShaderRefusalWarning(shader, refusal);
  // A buffer the caller binds is no copy of the canvas, so its draw plans none.
  const reader = useMemo(
    () =>
      item?.screenRead && !screenTexture
        ? new ScreenReader(item.screenRead.asksLevels, item.bindScreenTexture, canvasScreen)
        : null,
    [item, screenTexture, canvasScreen]
  );
  useLayoutEffect(() => {
    if (!reader) item?.bindScreenTexture(screenTexture ?? canvasScreen);
    invalidate();
  }, [item, reader, screenTexture, canvasScreen, invalidate]);

  const canvasModulate = useCanvasModulate();
  const textureState = useMemo(
    () => canvasTextureState(sampler, usesLinearColors),
    [sampler, usesLinearColors]
  );
  const { maps, lacking } = useCanvasShaderMaps(canvasTexture);
  // A new frame of an animation keeps its draw: only a new layout builds new batches.
  const layout = useCommandLayout(commands);
  const { sdf } = useCanvasLighting2D();
  const snapsVerticesToPixel = useSnaps2DVerticesToPixel();
  const material = useRef(shader);
  // What a draw is built from, except its maps.
  const setup = useMemo(
    () =>
      module && item && sampling
        ? {
            module,
            gl,
            item,
            unmapped: { textureState, sampling, material, sdf, snapsVerticesToPixel },
            layout,
            textureOwner,
          }
        : null,
    [module, gl, item, textureState, sampling, sdf, snapsVerticesToPixel, layout, textureOwner]
  );
  const plan = useMemo(() => {
    if (!setup) return null;
    const { unmapped, ...rest } = setup;
    return { ...rest, bound: { ...unmapped, maps } };
  }, [setup, maps]);
  const samplers = shaded?.samplers ?? null;
  const [loaded, textureSlots, slotStates] = useShaderTextures(
    useMemo(() => samplers && { references: shader.textures, samplers }, [samplers, shader.textures])
  );
  const textures = useByValue(loaded, module?.sameCanvasSamplers ?? Object.is);
  const drawnTexture = texture && topDownTexture(texture);
  const queue = useContext(TiledUploadContext);
  // The last draw stays only while its sheet or its maps change.
  const slot = useMemo(() => setup && { setup, textures, queue }, [setup, textures, queue]);
  const otherMaps = useMemo(() => {
    const inputs = [maps.normal, maps.specular, ...Object.values(textures).flat()];
    return inputs.filter((input): input is THREE.Texture => !!input && !!queue?.needsTiling(input));
  }, [maps, textures, queue]);
  const upload = useMemo(() => {
    if (!plan || !queue) return null;
    const diffuse = drawnTexture && queue.needsTiling(drawnTexture) ? drawnTexture : null;
    if (!diffuse && !otherMaps.length) return null;
    const { module, item, bound, layout } = plan;
    const holdViews = (tiled: readonly THREE.Texture[]) =>
      module.holdCanvasViews(item, bound, layout, diffuse, tiled);
    return { sources: diffuse ? [diffuse, ...otherMaps] : otherMaps, holdViews };
  }, [plan, otherMaps, queue, drawnTexture]);
  const isUploaded = useTiledUploads(upload?.sources ?? NO_SOURCES, upload?.holdViews);
  // The layout effect below writes each plan it binds, and clears it when `slot` changes.
  const shown = useRef<{ slot: typeof slot; plan: typeof plan; lacking: LackingMaps } | null>(null);
  const last = slot && shown.current?.slot === slot ? shown.current : null;
  const lacksNewMap =
    last && ((lacking.normal && !last.lacking.normal) || (lacking.specular && !last.lacking.specular));
  const kept = last && (!isUploaded || lacksNewMap) ? last.plan : null;
  const drawnPlan = kept ?? plan;
  const isBindable = isUploaded && drawnPlan === plan;
  const tiled = upload !== null;
  const links = useMemo(
    () => (tiled && module && shaded ? module.canvasLinkSteps(shaded, layout) : null),
    [module, shaded, tiled, layout]
  );
  const linked = useCanvasLinks(links);
  const draw = useMemo(
    () =>
      linked && drawnPlan
        ? drawnPlan.module.canvasShaderDraw(drawnPlan.gl, drawnPlan.item, drawnPlan.bound, drawnPlan.layout)
        : null,
    [linked, drawnPlan]
  );
  useDisposeOnRelease(draw);
  // After the commit that detaches the fallback's meshes, so a receiver ends on the draw's.
  useLayoutEffect(() => draw?.handOver(), [draw]);
  useLayoutEffect(() => {
    draw?.setFirstOrder(firstOrder);
    invalidate();
  }, [draw, firstOrder, invalidate]);
  useLayoutEffect(() => {
    draw?.setColors({ finalModulate, canvasModulate });
    invalidate();
  }, [draw, finalModulate, canvasModulate, invalidate]);
  const claimTemplateDraw = useTemplateDrawClaim();
  useLayoutEffect(() => (draw ? claimTemplateDraw?.() : undefined), [draw, claimTemplateDraw]);
  const lighting = useTemplateLighting();
  useLayoutEffect(() => {
    draw?.setLighting(lighting?.isLit ? lighting : null);
    invalidate();
  }, [draw, lighting, invalidate]);
  const ownInstanceValues = useNodeInstanceValues(NO_INSTANCE_VALUES);
  const owner = useCanvasInstanceValues();
  const path = useNodePath();
  const instanceValues = owner ?? ownInstanceValues;
  useInstanceMaterial(module, instanceValues, owner ? path : null, item?.parameters, gl, invalidate);
  useLayoutEffect(() => {
    draw?.setInstanceUniforms(instanceValues);
    invalidate();
  }, [draw, instanceValues, invalidate]);
  useRecordWriter(draw?.writeRecords ?? null);
  useLayoutEffect(() => {
    if (!draw || !item?.usesSdf) return undefined;
    invalidate();
    return sdf.addReader(draw.object, module!.newCanvasSdf);
  }, [module, sdf, item, draw, invalidate]);
  useScreenReader(draw?.object ?? null, reader);

  useLayoutEffect(() => {
    material.current = shader;
    if (!item) return;
    clearUnboundSamplers(item.parameters, slotStates.byKey);
    module!.setMaterialParameters(item.parameters, shader.parameters, textures);
    invalidate();
  }, [module, item, shader, textures, slotStates, invalidate]);

  useLayoutEffect(() => {
    if (shown.current?.slot !== slot) shown.current = null;
    if (!draw) return;
    if (isBindable) {
      draw.setSource(drawnTexture, commands);
      shown.current = { slot, plan, lacking };
    } else if ((draw.source ?? null) === drawnTexture) draw.setCommands(commands);
    else return;
    invalidate();
    // A retained draw can play new frames only while it still samples the same sheet.
    if (!drawRef) return;
    drawRef.current = draw;
    return () => {
      drawRef.current = null;
    };
  }, [draw, drawnTexture, commands, invalidate, slot, plan, lacking, isBindable, drawRef]);

  const jobs = useOptionalHierarchy()?.jobs;
  const visible = isUploaded || kept !== null;
  const sampled = draw && visible && (isBindable ? drawnTexture : draw.source);
  const { jobSlot } = props;
  useEffect(() => (sampled ? jobs?.holdDraw(sampled, jobSlot) : undefined), [jobs, sampled, jobSlot]);

  if (refusal && shader !== DEFAULT_SHADER) return <CanvasShaderSlot {...props} shader={DEFAULT_SHADER} />;
  if (!draw) return textureSlots;
  return (
    <>
      {visible && <primitive object={draw.object} />}
      {textureSlots}
    </>
  );
}

const NO_SOURCES: readonly THREE.Texture[] = [];

/** The first of the command lists given since the layout last changed. */
function useCommandLayout(commands: readonly CanvasShaderCommand[]): readonly CanvasShaderCommand[] {
  const [layout, setLayout] = useState(commands);
  if (layout !== commands && !sameCommandLayout(layout, commands)) {
    setLayout(commands);
    return commands;
  }
  return layout;
}

/** The template's sampler state of the item's effective filter and repeat. */
function canvasTextureState(
  sampler: CanvasItemTextureSampler,
  usesLinearColors: boolean
): CanvasTextureState {
  return {
    filter: TEXTURE_FILTER_WORDS[canvasItemSamplerFilter(sampler.filter)],
    repeat: REPEAT_WORDS[canvasItemSamplerRepeat(sampler.repeat)],
    usesLinearColors,
  };
}

const REPEAT_WORDS: Readonly<Record<'clamp' | 'repeat' | 'mirror', CanvasTextureRepeat>> = {
  clamp: 'disabled',
  repeat: 'enabled',
  mirror: 'mirror',
};
