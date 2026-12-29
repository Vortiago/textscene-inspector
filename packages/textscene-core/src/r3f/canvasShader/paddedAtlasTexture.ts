import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  paddedAtlasLayout,
  paddedAtlasSize,
  type AtlasPixels,
  type PaddedAtlasLayout,
} from '../../resources/tileset/paddedAtlas';
import { imageSize, type ImageSize } from '../../resources/formats/image/imagePixels';
import type { AtlasSourceModel } from '../../resources/tileset/types';
import type { Texture2DResult } from '../../resources/useTexture2D';
import { applyTexture } from '../../resources/textures/texelOrigin';
import { usePendingWhile } from '../../resources/usePendingWhile';
import { useResourceLoader } from '../../resources/ResourceLoaderContext';
import { vector2Equals } from '../../godot/math/vector';
import { perObject } from '@textscene/utils/perObject';
import { inThreadJobRunner, type ResourceJobs } from '../../workers/resourceJobs';
import { isAbortError } from '../../workers/localJob';
import { usePaddedAtlasStandIn } from '../paddedAtlasStandIn';
import { holdUntilReleased, isHeld, useDisposeOnRelease } from '../useDisposeOnRelease';
import { holdOwnFormatImage, ownFormatInput, type OwnFormatInput } from '../textureAtlas/godotImage';
import { useOptionalHierarchy } from '../contexts/HierarchyContext';
import type { JobInterest } from '../frameProfile/jobRecorder';
import { traceSharedJob } from '../../scene/jobStore';
import type { JobTrace } from '../../workers/jobTrace';
import { HOLD_TEXTURE, type HoldableTexture } from '../../resources/textures/textureHold';

type JobRunner = Pick<ResourceJobs, 'run'>;
type AtlasSlot = Pick<Texture2DResult, 'texture' | 'hasNoImage' | 'textureOwner' | 'jobSlot'> & {
  isArriving?: boolean;
};

/** What a padded run samples: the atlas, nothing while its copy builds, or nothing it can read. */
export type RuntimeAtlas = THREE.Texture | 'building' | 'unreadable';

interface AtlasDraw {
  readonly texture: RuntimeAtlas;
  readonly drawKey: number;
}

/** A texture whose pixels this previewer cannot read: the run samples it at its unpadded regions. */
const UNREADABLE = 'unreadable';

/** One padded copy of one version of a texture, which its last holder's release disposes. */
interface PaddedCopy {
  waiting?: Set<JobInterest>;
  trace?: JobTrace;
  readonly input: OwnFormatInput;
  readonly layout: PaddedAtlasLayout;
  readonly sources: WeakMap<AtlasSourceModel, boolean>;
  built: HoldableTexture | typeof UNREADABLE | undefined;
  readonly settled: Promise<THREE.Texture | typeof UNREADABLE>;
  dispose(): void;
}

interface Failure {
  readonly error: unknown;
  readonly input: OwnFormatInput;
  readonly source: AtlasSourceModel;
}

const paddedCopiesOf = perObject((_input: OwnFormatInput) => new Set<PaddedCopy>());

function matchingCopy(
  input: OwnFormatInput,
  source: AtlasSourceModel,
  textureSize: ImageSize
): PaddedCopy | undefined {
  for (const copy of paddedCopiesOf(input)) if (matchesSource(copy, source, textureSize)) return copy;
  return undefined;
}

function matchesSource(copy: PaddedCopy, source: AtlasSourceModel, textureSize: ImageSize): boolean {
  if (!sameSize(copy.layout.textureSize, textureSize)) return false;
  const known = copy.sources.get(source);
  if (known !== undefined) return known;
  // A fresh source gets another chance to read an image that hadn't loaded yet.
  const matches = copy.built !== UNREADABLE && sameLayout(copy.layout, source);
  copy.sources.set(source, matches);
  return matches;
}

const sameSize = (a: ImageSize, b: ImageSize) => a.width === b.width && a.height === b.height;

function sameGrid(a: PaddedAtlasLayout, b: AtlasSourceModel): boolean {
  return (
    vector2Equals(a.margins, b.margins) &&
    vector2Equals(a.separation, b.separation) &&
    vector2Equals(a.textureRegionSize, b.textureRegionSize)
  );
}

function sameLayout(a: PaddedAtlasLayout, b: AtlasSourceModel): boolean {
  if (!sameGrid(a, b) || a.tiles.size !== b.tiles.size) return false;
  // Overlapping tiles overwrite earlier texels, so a lookup by coordinate would miss a change.
  const entries = b.tiles.entries();
  for (const [key, tile] of a.tiles) {
    const other = entries.next().value!;
    if (other[0] !== key || !vector2Equals(tile.sizeInAtlas, other[1].sizeInAtlas)) return false;
  }
  return true;
}

/** The slot's texture, its padded copy or a stand-in. A map's slot passes the size of the diffuse. */
export function useRuntimeAtlasTexture(
  slot: AtlasSlot,
  source: AtlasSourceModel,
  diffuseSize?: ImageSize
): AtlasDraw {
  const standIn = usePaddedAtlasStandIn(slot, source, diffuseSize);
  const pads = source.usesTexturePadding;
  const copied = usePaddedCopy(pads && !standIn ? slot : null, source, diffuseSize);
  if (!pads) return { texture: slot.texture ?? 'building', drawKey: 0 };
  return standIn ? { texture: standIn, drawKey: 0 } : copied;
}

/** The padded copy every run of `source` shares, built as a worker job, the last one shown until it lands. */
function usePaddedCopy(
  slot: AtlasSlot | null,
  source: AtlasSourceModel,
  diffuseSize: ImageSize | undefined
): AtlasDraw {
  const view = useOptionalHierarchy()?.jobs;
  const runner = useResourceLoader()?.jobRunner ?? inThreadJobRunner;
  const [, landed] = useReducer((count: number) => count + 1, 0);
  const [failure, setFailure] = useState<Failure | null>(null);
  // Explicit disposal can cancel a copy another view still needs.
  const [rejoins, rejoin] = useReducer((count: number) => count + 1, 0);
  const owner = slot?.textureOwner ?? slot?.texture;
  const pixels = slot?.texture && ownFormatInput(slot.texture);
  // A procedural slot shows its old texture during a rebuild. Never start a job for those pixels.
  const input = slot?.isArriving ? null : pixels;
  const { width = 0, height = 0 } = diffuseSize ?? pixels ?? {};
  const textureSize = useMemo(() => ({ width, height }), [width, height]);
  const lastShown = useRef<{ copy: PaddedCopy; owner: typeof owner; drawKey: number } | undefined>(undefined);
  const jobSlot = slot?.jobSlot ?? lastShown;
  if (failure && failure.input === input && failure.source === source) throw failure.error;
  useEffect(() => {
    if (!input) return undefined;
    let current = true;
    const { copy, release } = joinPaddedCopy(input, source, textureSize, runner);
    const interest = copy.built ? undefined : view?.interest();
    if (interest) {
      if (copy.trace) interest.start(copy.trace);
      else (copy.waiting ??= new Set()).add(interest);
    }
    copy.settled.then(
      (built) => {
        if (!current) return;
        if (built !== UNREADABLE) interest?.delivered(built, jobSlot);
        if (copy !== lastShown.current?.copy) landed();
      },
      (error: unknown) => {
        if (!current) return;
        if (isAbortError(error)) rejoin();
        else setFailure({ error, input, source });
      }
    );
    return () => {
      current = false;
      if (interest) {
        copy.waiting?.delete(interest);
        interest.release();
      }
      release();
    };
  }, [input, source, textureSize, runner, rejoins, view, jobSlot]);
  const wanted = input ? matchingCopy(input, source, textureSize) : undefined;
  const isBuilt = wanted?.built !== undefined;
  const previous = lastShown.current;
  // Even a cached replacement may still be uploading. The draw can keep only a compatible sheet.
  const compatible =
    previous &&
    pixels &&
    previous.owner === owner &&
    (previous.copy === wanted || placesCellsAlike(previous.copy, pixels, source, textureSize));
  const shown = isBuilt ? wanted : compatible ? previous.copy : undefined;
  const drawKey = compatible ? previous.drawKey : (previous?.drawKey ?? 0) + 1;
  useEffect(() => {
    lastShown.current = shown && { copy: shown, owner, drawKey };
  }, [shown, owner, drawKey]);
  // A draw still sampling this copy while its replacement uploads holds it independently.
  useDisposeOnRelease(shown);
  const built = shown?.built;
  useEffect(
    () => (built && built !== UNREADABLE ? view?.hold(built, jobSlot) : undefined),
    [view, built, jobSlot]
  );
  const isBuilding = !!input && !isBuilt;
  usePendingWhile(isBuilding);
  usePendingWhile(isBuilding, 'textures');
  return { texture: built ?? 'building', drawKey };
}

/** The old copy must place its cells where the new draw samples them. */
function placesCellsAlike(
  copy: PaddedCopy,
  input: OwnFormatInput,
  source: AtlasSourceModel,
  textureSize: ImageSize
): boolean {
  if (copy.input.width !== input.width || copy.input.height !== input.height) return false;
  if (!matchesSource(copy, source, textureSize)) return false;
  // The unreadable draw samples the texture itself, at its own size.
  if (!(copy.built instanceof THREE.Texture)) return copy.input.texture === input.texture;
  const padded = paddedAtlasSize(source, textureSize);
  const size = imageSize(copy.built.image);
  return size?.width === padded.width && size?.height === padded.height;
}

function joinPaddedCopy(
  input: OwnFormatInput,
  source: AtlasSourceModel,
  textureSize: ImageSize,
  runner: JobRunner
): { copy: PaddedCopy; release: () => void } {
  const held = matchingCopy(input, source, textureSize);
  if (held) return { copy: held, release: holdUntilReleased(held) };
  const copies = paddedCopiesOf(input);
  const controller = new AbortController();
  const layout = paddedAtlasLayout(source, textureSize);
  const copy: PaddedCopy = {
    input,
    layout,
    sources: new WeakMap([[source, true]]),
    built: undefined,
    settled: buildPaddedCopy(input, layout, runner, controller.signal, () => copy),
    dispose: () => {
      copies.delete(copy);
      controller.abort();
      disposeBuilt(copy.built);
    },
  };
  // Registered before any holder's, so a holder that hears the build land reads `built`.
  copy.settled.then(
    (built) => keepBuiltCopy(copy, built),
    () => copies.delete(copy)
  );
  copies.add(copy);
  return { copy, release: holdUntilReleased(copy) };
}

/** A build that lands after its last holder let go has no holder left to dispose it. */
function keepBuiltCopy(copy: PaddedCopy, built: HoldableTexture | typeof UNREADABLE): void {
  copy.trace = undefined;
  if (!isHeld(copy)) return disposeBuilt(built);
  copy.built = built;
  if (built !== UNREADABLE) built[HOLD_TEXTURE] = () => holdUntilReleased(copy);
}

function disposeBuilt(built: PaddedCopy['built']): void {
  if (!built || built === UNREADABLE) return;
  delete built[HOLD_TEXTURE];
  built.dispose();
}

/** Reads the pixels after the commit that asked: no React render waits on the readback. */
async function buildPaddedCopy(
  read: OwnFormatInput,
  layout: PaddedAtlasLayout,
  runner: JobRunner,
  signal: AbortSignal,
  current: () => PaddedCopy
): Promise<THREE.Texture | typeof UNREADABLE> {
  // A task, not a microtask: a copy released in the commit's task aborts first and reads nothing.
  await new Promise((resume) => setTimeout(resume));
  if (signal.aborted) throw signal.reason;
  const { texture } = read;
  if (ownFormatInput(texture) !== read) throw new DOMException('The atlas image changed', 'AbortError');
  const { image, release } = holdOwnFormatImage(read);
  try {
    if (!image) return UNREADABLE;
    const input = { pixels: image, layout };
    const copy = current();
    const view = copy.waiting?.values().next().value?.view;
    const trace = traceSharedJob(view, 'padded-atlas', input, texture);
    copy.trace = trace;
    if (copy.waiting) {
      for (const interest of copy.waiting) interest.start(trace);
      copy.waiting = undefined;
    }
    const padded = await runner.run('padded-atlas', input, signal, trace);
    return trace ? applyTexture(trace, () => paddedTexture(padded, read)) : paddedTexture(padded, read);
  } finally {
    release();
  }
}

function paddedTexture(padded: AtlasPixels, input: OwnFormatInput): THREE.DataTexture {
  const atlas = new THREE.DataTexture(padded.data, padded.width, padded.height);
  atlas.type = padded.data instanceof Uint16Array ? THREE.HalfFloatType : THREE.UnsignedByteType;
  // Top row first, as Godot's image: `flipY` marks it so, and the shader samples it with no copy.
  atlas.flipY = true;
  atlas.colorSpace = input.colorSpace;
  atlas.needsUpdate = true;
  return atlas;
}
