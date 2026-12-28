import { perObject } from '@textscene/utils/perObject';
import {
  DIRECTIONAL_LIGHT_LIMIT,
  DRAWS_POSITIONAL_LIGHTS,
  type EverySpecialisedField,
  type PairedLights,
  type SpecialisedRender,
} from './packedSpecialisation.js';
import type { ScreenSpaceEffects } from './screenSpaceEffects.js';
import type { TranspiledSpatial } from './transpileSpatial.js';

/** A scene feature a lit program draws without when its samplers pass the device's texture units. */
interface DroppableFeature {
  readonly name: string;
  readonly bit: number;
  /** The samplers the feature adds to a lit program that shows every other feature. */
  readonly units: number;
  readonly isShownIn: (render: SpecialisedRender) => boolean;
}

const SSR = 1 << 0;
const SSIL = 1 << 1;
const SSAO = 1 << 2;
const VOLUMETRIC_FOG = 1 << 3;
const DECALS = 1 << 4;
const LIGHT_PROJECTORS = 1 << 5;
const AREA_LIGHTS = 1 << 6;
const REFLECTION_PROBES = 1 << 7;
const POSITIONAL_SOFT_SHADOWS = 1 << 8;
const DIRECTIONAL_SOFT_SHADOWS = 1 << 9;

const SCREEN_SPACE = SSR | SSIL | SSAO;
const PAIRED_LIGHTS = LIGHT_PROJECTORS | POSITIONAL_SOFT_SHADOWS;

/** The order a program drops them in (ADR-0126): screen effects first, soft shadows last. */
const DROP_ORDER: readonly DroppableFeature[] = [
  {
    // scene_forward_clustered.glsl:2184-2195
    name: 'SSR',
    bit: SSR,
    units: 2,
    isShownIn: ({ screenSpaceEffects }) => Boolean(screenSpaceEffects?.reflection),
  },
  {
    // scene_forward_clustered.glsl:2169-2171
    name: 'SSIL',
    bit: SSIL,
    units: 1,
    isShownIn: ({ screenSpaceEffects }) => Boolean(screenSpaceEffects?.indirectLight),
  },
  {
    // scene_forward_clustered.glsl:2035-2037
    name: 'SSAO',
    bit: SSAO,
    units: 1,
    isShownIn: ({ screenSpaceEffects }) => screenSpaceEffects?.showsOcclusion === true,
  },
  {
    // scene_forward_clustered.glsl:1099
    name: 'volumetric fog',
    bit: VOLUMETRIC_FOG,
    units: 1,
    isShownIn: ({ volumetricFog }) => volumetricFog !== undefined,
  },
  {
    // scene_forward_clustered.glsl:1554-1645
    name: 'decals',
    bit: DECALS,
    units: 2,
    isShownIn: ({ holdsDecals }) => holdsDecals === true,
  },
  {
    // scene_forward_lights_inc.glsl:641-693, 877-896
    name: 'light projectors',
    bit: LIGHT_PROJECTORS,
    units: 1,
    isShownIn: ({ pairedLights }) => pairedLights?.hasProjector === true,
  },
  {
    // 4.7.2 scene_forward_lights_inc.glsl:957-1313
    name: 'area lights',
    bit: AREA_LIGHTS,
    units: 3,
    isShownIn: ({ drawsAreaLights }) => drawsAreaLights === true,
  },
  {
    // scene_forward_lights_inc.glsl:963, 988
    name: 'reflection probes',
    bit: REFLECTION_PROBES,
    units: 1,
    isShownIn: ({ holdsReflectionProbes }) => holdsReflectionProbes,
  },
  {
    // scene_forward_lights_inc.glsl:464-491, 770-789
    name: 'positional soft shadows',
    bit: POSITIONAL_SOFT_SHADOWS,
    units: 1,
    isShownIn: ({ pairedLights }) => pairedLights?.hasSoftShadows === true,
  },
  {
    // scene_forward_clustered.glsl:2310, 2617
    name: 'directional soft shadows',
    bit: DIRECTIONAL_SOFT_SHADOWS,
    units: 1,
    isShownIn: ({ drawsDirectionalSoftShadows }) => drawsDirectionalSoftShadows,
  },
];

/**
 * The bits of each feature `render` shows.
 * @perFrame
 */
function shownFeatures(render: SpecialisedRender): number {
  let shown = 0;
  // Indexed, not for...of: no iterator for each draw.
  for (let index = 0; index < DROP_ORDER.length; index++) {
    const feature = DROP_ORDER[index]!;
    if (feature.isShownIn(render)) shown |= feature.bit;
  }
  return shown;
}

/**
 * The next shown features that free `unitsOver` samplers, or nothing once every shown feature is dropped.
 * @notPerFrame a program past the limit refits once for each build
 */
function featuresToDrop(render: SpecialisedRender, dropped: number, unitsOver: number): number {
  let freed = 0;
  let toDrop = 0;
  for (const feature of DROP_ORDER) {
    if (freed >= unitsOver) break;
    if ((dropped & feature.bit) !== 0 || !feature.isShownIn(render)) continue;
    toDrop |= feature.bit;
    freed += feature.units;
  }
  return toDrop;
}

type Writable<T> = { -readonly [Field in keyof T]: T[Field] };

/** The render a spatial's fitted draws write in place, so a fit adds no object to a draw. */
interface FittedRender {
  readonly render: Writable<EverySpecialisedField>;
  readonly screenSpaceEffects: Writable<ScreenSpaceEffects>;
  readonly pairedLights: Writable<PairedLights>;
}

/** @notPerFrame once for each spatial */
const newFittedRender = (): FittedRender => ({
  render: {
    fog: undefined,
    directionalLights: [],
    sky: undefined,
    screenSpaceEffects: undefined,
    volumetricFog: undefined,
    holdsDecals: false,
    holdsReflectionProbes: false,
    heldLights: undefined,
    holdsAtMostOneSun: undefined,
    drawsDirectionalSoftShadows: false,
    quality: undefined,
    usesLightmap: false,
    pairedLights: undefined,
    drawsAreaLights: false,
  },
  screenSpaceEffects: {
    showsOcclusion: false,
    occlusion: null,
    lightAffect: 0,
    aoChannelAffect: 0,
    indirectLight: null,
    reflection: null,
    reflectionMipLevel: null,
    resolvesReflection: false,
  },
  pairedLights: { hasProjector: false, hasSoftShadows: false },
});

/**
 * `render` without the features of `dropped`, written into `into`, or `render` itself when it drops none.
 * @perFrame
 */
function fittedRender(render: SpecialisedRender, dropped: number, into: FittedRender): SpecialisedRender {
  if (dropped === 0) return render;
  const fitted = into.render;
  fitted.fog = render.fog;
  fitted.directionalLights = render.directionalLights;
  fitted.sky = render.sky;
  fitted.screenSpaceEffects = fittedScreenSpace(render.screenSpaceEffects, dropped, into.screenSpaceEffects);
  fitted.volumetricFog = (dropped & VOLUMETRIC_FOG) === 0 ? render.volumetricFog : undefined;
  fitted.holdsDecals = (dropped & DECALS) === 0 && render.holdsDecals;
  fitted.holdsReflectionProbes = (dropped & REFLECTION_PROBES) === 0 && render.holdsReflectionProbes;
  fitted.heldLights = render.heldLights;
  fitted.holdsAtMostOneSun = render.holdsAtMostOneSun;
  fitted.drawsDirectionalSoftShadows =
    (dropped & DIRECTIONAL_SOFT_SHADOWS) === 0 && render.drawsDirectionalSoftShadows;
  fitted.quality = render.quality;
  fitted.usesLightmap = render.usesLightmap;
  fitted.pairedLights = fittedPairedLights(render.pairedLights, dropped, into.pairedLights);
  fitted.drawsAreaLights = (dropped & AREA_LIGHTS) === 0 && render.drawsAreaLights;
  return fitted;
}

/**
 * Only the members `screenSpaceFlags` reads change: the textures bind from the scene, not from a render.
 * @perFrame
 */
function fittedScreenSpace(
  effects: ScreenSpaceEffects | undefined,
  dropped: number,
  into: Writable<ScreenSpaceEffects>
): ScreenSpaceEffects | undefined {
  if (!effects || (dropped & SCREEN_SPACE) === 0) return effects;
  into.showsOcclusion = (dropped & SSAO) === 0 && effects.showsOcclusion;
  into.occlusion = effects.occlusion;
  into.lightAffect = effects.lightAffect;
  into.aoChannelAffect = effects.aoChannelAffect;
  into.indirectLight = (dropped & SSIL) === 0 ? effects.indirectLight : null;
  into.reflection = (dropped & SSR) === 0 ? effects.reflection : null;
  into.reflectionMipLevel = effects.reflectionMipLevel;
  into.resolvesReflection = effects.resolvesReflection;
  return into;
}

/** @perFrame */
function fittedPairedLights(
  lights: PairedLights | undefined,
  dropped: number,
  into: Writable<PairedLights>
): PairedLights | undefined {
  if (!lights || (dropped & PAIRED_LIGHTS) === 0) return lights;
  into.hasProjector = (dropped & LIGHT_PROJECTORS) === 0 && lights.hasProjector;
  into.hasSoftShadows = (dropped & POSITIONAL_SOFT_SHADOWS) === 0 && lights.hasSoftShadows;
  return into;
}

/** A lightmap is never dropped, but its two units change what the other features must free. */
const LIGHTMAP_KEY = 1 << DROP_ORDER.length;
/** The last omni or spot light can free the shadow atlas sampler. */
const POSITIONAL_LIGHTS_KEY = LIGHTMAP_KEY << 1;

/** What one spatial's colour programs drop to fit the device's texture units. */
interface TextureUnitFit {
  /** Written by `dropNextFeatures` and by the call `dropsToRestore` answers: the drops of each render key. */
  readonly dropped: Map<number, number>;
  /** Written only by `fittedRenderOf`: the render the spatial's next program builds for. */
  render: SpecialisedRender | null;
  /** Written only by `dropNextFeatures`: the texture units of the device that refused a program. */
  limit: number;
  /** Written only by `fittedRender`, and read before the next `fittedRenderOf` of the spatial. */
  readonly fitted: FittedRender;
}

const fitOf = perObject((_spatial: TranspiledSpatial): TextureUnitFit => ({
  dropped: new Map(),
  render: null,
  limit: 0,
  fitted: newFittedRender(),
}));

/** @perFrame */
const renderKeyOf = (render: SpecialisedRender): number =>
  shownFeatures(render) |
  (render.usesLightmap === true ? LIGHTMAP_KEY : 0) |
  (DRAWS_POSITIONAL_LIGHTS.value(render) ? POSITIONAL_LIGHTS_KEY : 0);

/**
 * Keeps `render` as the last render of `spatial`, and answers it without its drops: read it at once.
 * @perFrame
 */
export function fittedRenderOf(spatial: TranspiledSpatial, render: SpecialisedRender): SpecialisedRender {
  const fit = fitOf(spatial);
  fit.render = render;
  if (fit.dropped.size === 0) return render;
  return fittedRender(render, fit.dropped.get(renderKeyOf(render)) ?? 0, fit.fitted);
}

/** @notPerFrame three can precompile before the frame identifies the draw */
export function precompileRenderOf(spatial: TranspiledSpatial): SpecialisedRender | null {
  if (!spatial.bindings.fit) return null;
  // The full lists can need another sampler, so start with the features before any drops.
  const { render } = fitOf(spatial);
  if (!render) return null;
  const { specialisations } = spatial;
  const heldLights = specialisations.has(DRAWS_POSITIONAL_LIGHTS.uniform) ? undefined : render.heldLights;
  const holdsAtMostOneSun = specialisations.has(DIRECTIONAL_LIGHT_LIMIT.uniform)
    ? undefined
    : render.holdsAtMostOneSun;
  if (heldLights === render.heldLights && holdsAtMostOneSun === render.holdsAtMostOneSun) return render;
  return { ...render, heldLights, holdsAtMostOneSun };
}

/**
 * Drops the next features of the last render of `spatial`: the render to specialise again, or null with none.
 * @notPerFrame a program past the limit refits once for each build
 */
export function dropNextFeatures(
  spatial: TranspiledSpatial,
  samplers: number,
  limit: number
): SpecialisedRender | null {
  const fit = fitOf(spatial);
  const { render } = fit;
  if (!render) return null;
  const key = renderKeyOf(render);
  const dropped = fit.dropped.get(key) ?? 0;
  const toDrop = featuresToDrop(render, dropped, samplers - limit);
  if (toDrop === 0) return null;
  fit.dropped.set(key, dropped | toDrop);
  fit.limit = limit;
  return render;
}

/**
 * A call that puts back what the last render of `spatial` drops now, and answers that render or null.
 * @notPerFrame only a program past the limit fits, once for each build
 */
export function dropsToRestore(spatial: TranspiledSpatial): () => SpecialisedRender | null {
  const fit = fitOf(spatial);
  const { render } = fit;
  if (!render) return () => null;
  const key = renderKeyOf(render);
  const dropped = fit.dropped.get(key);
  return () => {
    if (dropped === undefined) fit.dropped.delete(key);
    else fit.dropped.set(key, dropped);
    return render;
  };
}

/** The features the program of the last render of a spatial draws without, and the device's limit. */
export interface TextureUnitDrop {
  readonly features: readonly string[];
  readonly limit: number;
}

/**
 * What the last render of `spatial` drops, or null when it drops nothing.
 * @notPerFrame read once for each fitted build
 */
export function textureUnitDropOf(spatial: TranspiledSpatial): TextureUnitDrop | null {
  const { render, dropped, limit } = fitOf(spatial);
  const bits = render ? (dropped.get(renderKeyOf(render)) ?? 0) : 0;
  if (bits === 0) return null;
  const features = DROP_ORDER.filter(({ bit }) => (bits & bit) !== 0).map(({ name }) => name);
  return { features, limit };
}
