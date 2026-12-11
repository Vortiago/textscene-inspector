/**
 * `materialProgramInputs()`: a material's props and its React `key` from one
 * merged object. three bakes slot presence and `defines` into the program at
 * first compile, so the key remounts a material whose program inputs or `attach` change.
 * A bare `:NNN` cites three 0.187.0's `WebGLPrograms.js`, where identity is decided.
 */
import * as THREE from 'three';
import { animatedFlowmapInjection } from './materials/animatedFlowmap';
import { GODOT_ALPHA_HASH } from './materials/godotAlphaHash';
import {
  alphaAntialiasingOf,
  coverOneSampleTarget,
  GODOT_ALPHA_ANTIALIASING,
} from './materials/godotAlphaAntialiasing';
import { mipmapBiasInjection, viewportSamplersUserData } from './materials/godotMipmapBias';
import { triplanarInjection } from './materials/godotTriplanar';
import { perObject } from '@textscene/utils/perObject';

/** The subset of three's `onBeforeCompile` argument an injection may touch. */
export interface ProgramShader {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, THREE.IUniform>;
}

/**
 * A shader patch and the cache-key contribution that identifies it, as one
 * value. `WebGLPrograms` does not key on `onBeforeCompile`, and three offers one
 * `customProgramCacheKey` slot, so the factory concatenates every injection's key.
 */
export interface ProgramInjection {
  /** Distinguishes this patched program from an unpatched one. */
  readonly cacheKey: string;
  /** three calls it as a method of the material it compiles, with itself (`WebGLRenderer.js:2272`). */
  readonly onBeforeCompile: (this: THREE.Material, shader: ProgramShader) => void;
}

/**
 * What the factory owns, intersected with a caller's bag: a constraint would
 * excess-check every material prop away and reject `CanvasItemFacing` as a weak
 * type. `onBeforeCompile` and `customProgramCacheKey` are banned so `injection`
 * is the only route in.
 */
export interface MaterialProgramBag {
  key?: never;
  onBeforeCompile?: never;
  onBeforeRender?: never;
  customProgramCacheKey?: never;
  injection?: ProgramInjection;
}

/**
 * What the factory adds when anything was injected, and omits when nothing was.
 * Exported so a module can write down the type of an exported `MaterialProgram`.
 */
export interface InjectedProps {
  onBeforeCompile?: ProgramInjection['onBeforeCompile'];
  onBeforeRender?: THREE.Material['onBeforeRender'];
  customProgramCacheKey?: () => string;
}

/**
 * Left-to-right merge of a tuple of prop bags, later parts winning. An `undefined`
 * part contributes nothing at runtime; its props stay in the type because the
 * result is only ever spread onto a material, where every one of them is optional.
 */
type Merged<T extends readonly unknown[]> = T extends readonly [infer Head, ...infer Rest]
  ? NonNullable<Head> & Merged<Rest>
  : unknown;

/**
 * The finished pair. `props` is the merged input type: one wide material-params
 * type compiles, since TypeScript does not excess-check a spread variable, and
 * then splats mesh-only props onto a `lineBasicMaterial` at runtime.
 */
export interface MaterialProgram<P> {
  /**
   * `<meshBasicMaterial key={program.key} {...program.props} />`, never inside `props`:
   * React 19 lets a spread `config.key` overwrite the explicit `key=`
   * (`react/cjs/react-jsx-runtime.development.js:242-245`).
   */
  readonly key: string;
  readonly props: P;
}

/**
 * The `> 0` feature booleans (`:140-147`), each its own layer bit (`:527-602`): a slider
 * inside the band stays a uniform and a crossing rebuilds, which the element-type switch
 * misses when a second feature holds the upgrade.
 */
const PHYSICAL_FEATURES = [
  'clearcoat',
  'sheen',
  'anisotropy',
  'transmission',
  'iridescence',
  'dispersion',
  'retroreflectivity',
  'diffuseRoughness',
] as const;

type PhysicalFeature = (typeof PHYSICAL_FEATURES)[number];

/**
 * Every `!! material.<slot>` presence term, keyed as its `…MapUv` term
 * (`:459-482`), with the feature three also requires (`:149-167`) or `null`. One
 * table, so no slot is added without its gate decided. It lists what three bakes,
 * bound here or not, except `bumpMap`: Godot binds no bump slot, and three reads
 * it as `!!bumpMap && wireframe === false` (`:132`), so keying it would key
 * `wireframe` for a slot nothing can fill.
 */
const TEXTURE_SLOT_GATES: Readonly<Record<string, PhysicalFeature | null>> = {
  map: null,
  alphaMap: null,
  aoMap: null,
  displacementMap: null,
  emissiveMap: null,
  gradientMap: null,
  lightMap: null,
  matcap: null,
  metalnessMap: null,
  normalMap: null,
  roughnessMap: null,
  specularMap: null,
  specularColorMap: null,
  specularIntensityMap: null,
  anisotropyMap: 'anisotropy',
  clearcoatMap: 'clearcoat',
  clearcoatNormalMap: 'clearcoat',
  clearcoatRoughnessMap: 'clearcoat',
  diffuseRoughnessMap: 'diffuseRoughness',
  iridescenceMap: 'iridescence',
  iridescenceThicknessMap: 'iridescence',
  sheenColorMap: 'sheen',
  sheenRoughnessMap: 'sheen',
  transmissionMap: 'transmission',
  thicknessMap: 'transmission',
};

/** Iterated per call, so the entry list is built once rather than per key. */
const TEXTURE_SLOT_ENTRIES = Object.entries(TEXTURE_SLOT_GATES);

export function materialProgramInputs<
  P extends object,
  M extends readonly (object | undefined)[] = [],
>(input: {
  props: P & MaterialProgramBag;
  /** Mapped rather than intersected whole, so the tuple and its order survive. */
  merge?: { [Part in keyof M]: (M[Part] & MaterialProgramBag) | undefined };
}): MaterialProgram<Omit<P & Merged<M>, 'injection'> & InjectedProps> {
  const injections: (ProgramInjection | undefined)[] = [];
  // Merged here, not at the call site: the last writer wins, and
  // `canvasItemLighting.ts` forces `transparent: true`, so a key from the site's
  // own value would describe a material that does not exist.
  const merged: Record<string, unknown> = {};

  // Copied wholesale and stripped once below, rather than rest-destructured per
  // bag: a rest spread rebuilds every key of every part to remove one that most
  // parts do not carry.
  Object.assign(merged, input.props);
  injections.push(input.props.injection);
  for (const bag of input.merge ?? []) {
    if (!bag) continue;
    injections.push((bag as MaterialProgramBag).injection);
    Object.assign(merged, bag);
  }
  injections.push(...stateInjections(merged));
  if (recordsAlphaAntialiasing(merged.userData)) merged.onBeforeRender = coverOneSampleTarget;

  const composed = composeInjections(injections);
  if (composed) {
    // `undefined` rather than `delete`: fiber 9.8's `applyProps` skips an
    // undefined value ("Ignore setting undefined props"), and deleting
    // deoptimises the object it is handed.
    merged.injection = undefined;
    merged.customProgramCacheKey = cacheKeyThunk(composed.cacheKey);
    merged.onBeforeCompile = composed.onBeforeCompile;
  }

  // A key rather than `needsUpdate`: `applyProps` never bumps it, and `setProgram`
  // re-derives only on a `version` move or its own re-check list, which a new map
  // or define is not on. A define that stops applying cannot even be cleared,
  // since `applyProps` skips `undefined`. The remount compiles the finished set.
  return {
    key: programKey(merged, composed?.cacheKey ?? ''),
    props: merged as Omit<P & Merged<M>, 'injection'> & InjectedProps,
  };
}

/**
 * `injection` on a material built outside JSX, which `materialProgramInputs` cannot reach, with
 * Godot's hash on a hashed one and its edge ramp on an antialiased one. The cache key is the
 * injections' own, so the patched program never serves an unpatched material.
 */
export function injectProgram(material: THREE.Material, injection: ProgramInjection | undefined): void {
  if (recordsAlphaAntialiasing(material.userData)) material.onBeforeRender = coverOneSampleTarget;
  const composed = composeInjections([injection, ...stateInjections(material)]);
  if (!composed) return;
  material.onBeforeCompile = composed.onBeforeCompile;
  material.customProgramCacheKey = cacheKeyThunk(composed.cacheKey);
}

/**
 * `injectProgram` for a 3D material that is not derived from a StandardMaterial3D bag: Godot reads
 * its textures through the viewport's samplers, so it carries the mipmap bias too.
 */
export function injectViewportProgram(
  material: THREE.Material,
  injection: ProgramInjection | undefined
): void {
  Object.assign(material.userData, viewportSamplersUserData());
  injectProgram(material, injection);
}

/** `materialProgramInputs` for a 3D material outside a StandardMaterial3D bag, as `injectViewportProgram`. */
export function viewportProgramInputs<
  P extends { userData?: object },
  M extends readonly (object | undefined)[] = [],
>(input: {
  props: P & MaterialProgramBag;
  merge?: { [Part in keyof M]: (M[Part] & MaterialProgramBag) | undefined };
}) {
  const userData = { ...input.props.userData, ...viewportSamplersUserData() };
  return materialProgramInputs<P, M>({ ...input, props: { ...input.props, userData } });
}

/**
 * The injections a material's own state turns on: Godot's hash, its edge ramp, its triplanar
 * mapping, then the mipmap bias. The triplanar mapping and the bias come last, as each inlines the
 * chunks that sample a texture, which the patches before them match by their `#include`. The bias
 * then finds each projection's sample.
 */
function stateInjections(state: {
  alphaHash?: unknown;
  userData?: unknown;
  anisotropy?: number;
  anisotropyMap?: THREE.Texture | null;
}): ProgramInjection[] {
  const injections: ProgramInjection[] = [];
  if (state.alphaHash === true) injections.push(GODOT_ALPHA_HASH);
  if (recordsAlphaAntialiasing(state.userData)) injections.push(GODOT_ALPHA_ANTIALIASING);
  const flowmap = animatedFlowmapInjection(state);
  if (flowmap) injections.push(flowmap);
  const triplanar = triplanarInjection(state);
  if (triplanar) injections.push(triplanar);
  const bias = mipmapBiasInjection(state);
  if (bias) injections.push(bias);
  return injections;
}

/** The cache key of the injections a material's own state turns on, empty for none. */
export function stateInjectionKey(material: THREE.Material): string {
  return composeInjections(stateInjections(material))?.cacheKey ?? '';
}

/** Whether a material's `userData` records the alpha antialiasing whose edge ramp it compiles with. */
function recordsAlphaAntialiasing(userData: unknown): boolean {
  return typeof userData === 'object' && userData !== null && alphaAntialiasingOf({ userData }) !== null;
}

/** The injection that defines `define` in the fragment shader, its cache key the define's name. */
export function defining(define: string): ProgramInjection {
  return {
    cacheKey: define.toLowerCase(),
    onBeforeCompile(shader) {
      shader.fragmentShader = `#define ${define}\n${shader.fragmentShader}`;
    },
  };
}

/**
 * One injection that applies each present part in order, or none when no part is present. One
 * part passes straight through, so `useSurfaceLighting`'s memo still reaches the material.
 */
export function composeInjections(
  parts: readonly (ProgramInjection | undefined)[]
): ProgramInjection | undefined {
  let composed: ProgramInjection | undefined;
  for (const part of parts) {
    if (part) composed = composed ? pairsWith(composed)(part) : part;
  }
  return composed;
}

/**
 * Each pair composed so far, keyed by its parts' identity rather than their cache keys, since
 * `useSurfaceLighting` gives each instance its own patch under one key. Stable parts then
 * compose to a stable injection on every render. Collected with the first part.
 */
const pairsWith = perObject((first: ProgramInjection) =>
  perObject((second: ProgramInjection) => pairOf(first, second))
);

function pairOf(first: ProgramInjection, second: ProgramInjection): ProgramInjection {
  // A method, so each part reads the material three compiles.
  return {
    cacheKey: `${first.cacheKey}+${second.cacheKey}`,
    onBeforeCompile(shader) {
      first.onBeforeCompile.call(this, shader);
      second.onBeforeCompile.call(this, shader);
    },
  };
}

/**
 * One thunk per composed contribution, a handful of module literals. A fresh
 * closure per render recompiles nothing, since `applyProps` never bumps
 * `needsUpdate`, but it would overwrite the stable function `useSurfaceLighting`
 * memoises.
 */
const CACHE_KEY_THUNKS = new Map<string, (this: THREE.Material) => string>();

function cacheKeyThunk(cacheKey: string): () => string {
  const existing = CACHE_KEY_THUNKS.get(cacheKey);
  if (existing) return existing;
  // A method, not an arrow, since it reads the material three calls it on. This own property
  // shadows the prototype key, so it appends that key.
  const thunk = function (this: THREE.Material): string {
    return cacheKey + THREE.Material.prototype.customProgramCacheKey.call(this);
  };
  CACHE_KEY_THUNKS.set(cacheKey, thunk);
  return thunk;
}

/**
 * Composed strings only: a patch's function identity never enters the key. Not
 * keyed, as `setProgram` re-checks them: `clippingPlanes` (`:367`, `WebGLRenderer.js:2516-2518`),
 * and `envMap`, `vertexAlphas`, `vertexTangents`, scene `fog` and tone mapping
 * (`WebGLRenderer.js:2451-2559`).
 */
function programKey(props: Record<string, unknown>, cacheKey: string): string {
  let key = '';
  /**
   * Every term is labelled and `|`-separated, so an absent one reads "at its
   * default" while no `defines` value or `cacheKey` holds a `|`. An empty key is
   * fine: it separates a material from its own past self, not from its siblings.
   */
  const add = (term: string): void => {
    key = key === '' ? term : `${key}|${term}`;
  };
  const active = (name: string): boolean => Number(props[name] ?? 0) > 0;

  const alphaToCoverage = props.alphaToCoverage === true;
  const blending = props.blending ?? THREE.NormalBlending;
  // The `opaque` composite (`:272`, one boolean at `:603`), as its negation so the
  // opaque default costs no token. `blending` enters only here, so on a transparent
  // material it is per-draw GL state. `alphaToCoverage` is also its own term (`:218`,
  // layer `:611`).
  if (props.transparent === true || blending !== THREE.NormalBlending || alphaToCoverage) add('blended');
  if (alphaToCoverage) add('a2c');
  // `alphaHash` (`:175`, published `:276`) is a plain field (`Material.js:135`).
  // `alphaTest` (`:173`) is not keyed: its `> 0` crossing bumps `version` itself
  // (`Material.js:495-503`).
  if (props.alphaHash === true) add('ahash');
  // `side` (`:382-383`) has one default across material types, so it is normalised.
  // `combine` (`:278`) and `fog` (`:324`) do not. Also keyed: `vertexColors` (`:319`),
  // `premultipliedAlpha` (`:380`), `dithering` (`:370`).
  const side = props.side ?? THREE.FrontSide;
  if (side !== THREE.FrontSide) add(`side:${String(side)}`);
  if (props.vertexColors === true) add('vcol');
  if (props.premultipliedAlpha === true) add('premul');
  if (props.combine !== undefined) add(`combine:${String(props.combine)}`);
  if (props.dithering === true) add('dither');
  if (props.fog !== undefined) add(`fog:${String(props.fog)}`);
  // `:328`, first arm only: the second reads geometry and the material's brand,
  // out of reach like `vertexAlphas`. `wireframe` alone reaches only this and the
  // `bumpMap` term (`:132`), a slot this factory declines.
  if (props.flatShading === true && props.wireframe !== true) add('flat');

  let features = '';
  for (const feature of PHYSICAL_FEATURES)
    if (active(feature)) features += features === '' ? feature : `+${feature}`;
  if (features !== '') add(`feat:${features}`);

  // Presence only: a swapped texture compiles to the same program. The one
  // identity-dependent term, `decodeVideoTexture` (`:377`), cannot fire: no map is a
  // `THREE.VideoTexture`, and `canvas2DTextureDecode.ts` retags canvas maps `NoColorSpace`.
  let slots = '';
  for (const [slot, gate] of TEXTURE_SLOT_ENTRIES) {
    if (!props[slot]) continue;
    if (gate !== null && !active(gate)) continue;
    slots += slots === '' ? slot : `+${slot}`;
  }
  if (slots !== '') add(`slots:${slots}`);

  // Keys and values both (`:426-433`).
  const defines = props.defines as Record<string, string> | undefined;
  if (defines !== undefined && defines !== null) {
    let declared = '';
    for (const name of Object.keys(defines).sort())
      declared += `${declared === '' ? '' : '+'}${name}=${defines[name]}`;
    if (declared !== '') add(`defines:${declared}`);
  }

  // The injections' part of `customProgramCacheKey()` (`:395`, pushed at `:445`). Its curve term
  // stays out: a curve swap marks the material dirty, which compiles it without a remount.
  if (cacheKey !== '') add(`inject:${cacheKey}`);
  // Not a program input, but mount-only the same way: fiber applies `attach` only at
  // mount (`RESERVED_PROPS` in `@react-three/fiber` 9.8.0), so a moved target remounts.
  if (typeof props.attach === 'string') add(`attach:${props.attach}`);
  return key;
}
