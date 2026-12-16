/**
 * The read of a resource above the one inner seam, "what does the loader hold at this file":
 * the hop from a reference to the resource it names, the decode cache and the cycle guard. Both
 * adapters of the seam, the loader's cache and a fixed map of files, run this same code. No THREE
 * and no React.
 */

import { warn } from '@textscene/utils/logger';
import { perObject } from '@textscene/utils/perObject';
import { ridProperty } from '../../godot/variant/resourceRid';
import { RESOURCE_RID_SOURCE, inlineDpiRidSource } from './resourceRidSource';
import { indexProperties, samePropertyStrings } from './propertyStrings';
import type { ParsedResource } from '../../parser/parsedResource';
import type { CacheSource } from '../../r3f/cacheSources';
import { LOAD_OUTCOMES, type FileKind } from '../fileKinds';
import { refusesLoadHint, type LoadOutcome } from '../loadFailure/loadOutcome';
import { nativeTextureHint } from '../loadFailure/fileReads';
import { fileExtension } from '../fileExtension';
import { descendsFromClass } from '../../godot/classdb/classBaseTypes';
import { isGodotTextResourcePath } from '../../godot/project/resourceFormats';
import type { CachedFile } from '../useLoadedFiles';
import type { SceneResources } from '../../r3f/SceneResourcesContext';
import { holdsResource } from '../../godot/scene/resourceLiteral';
import { stringLiteral } from '../../godot/string/string';
import { defaultImportClass, nativeResourceClass } from '../../godot/project/nativeResourceClass';
import type { ResourceReference } from '../../godot/variant/variantValue';
import type { VariantReading } from '../../godot/variant/strToVar';
import { scopedSection } from '../resourceSection';
import { resourceFilePath, subResourcePath } from '../subResourcePath';
import {
  findExtResource,
  pathOfDeclaration,
  literalPathOf,
  findSubResource,
  parseResourceReference,
  loadsAsParsedResource,
  resolveExtResourcePath,
} from '../SubResourceResolver';
import { isLocalToScene } from '../textures/viewporttexture/localToScene';
import {
  IMPORTED_FILE,
  NONE,
  PENDING,
  UNAVAILABLE,
  type Follow,
  type HeldResource,
  type Read,
  type ResourceKind,
  type ResourceSnapshot,
} from './read';
import { referenceAddress, referenceHeldBy, type ScopedReference } from './scopedReference';

/** A resource a reference names, with what a nested reference written in it resolves in. */
interface Located {
  readonly held: HeldResource;
  /** The file address or scene sub-resource key of the reference that reached it. */
  readonly key: string;
  readonly resources: SceneResources;
  readonly origin: string | undefined;
}

/** A read a decode made, with its answer: a nested resource, an address or a processor's value. */
type FollowedRead =
  | { readonly kind: ResourceKind<unknown>; readonly ref: string | undefined; readonly answer: Read<unknown> }
  | { readonly addressOf: string | undefined; readonly answer: string }
  | { readonly resourceRef: string; readonly answer: Read<ResourceReference> }
  | { readonly fileKind: FileKind<object>; readonly address: string; readonly answer: Read<unknown> };

interface Decoded {
  readonly properties: Readonly<Record<string, string>>;
  readonly reads: readonly FollowedRead[];
  readonly answer: Read<unknown>;
}

const ANONYMOUS_SOURCE = {};

class SlotsByOwner<T> extends WeakMap<object, Map<string, T>> {
  keep(owner: object, slot: string, entry: T) {
    let slots = this.get(owner);
    if (!slots) this.set(owner, (slots = new Map()));
    slots.set(slot, entry);
  }
}

class DecodeCache {
  readonly owners = new SlotsByOwner<Decoded>();
  shared?: ReturnType<typeof weakDecodeSlots>;
}

const cacheOf = perObject((_source: object) =>
  perObject((_kind: ResourceKind<unknown>) => new DecodeCache())
);

// File adapters can read the same built-in section from different views of its tables.
const sameSectionOf = perObject((_kind: ResourceKind<unknown>) => new SlotsByOwner<WeakRef<Decoded>>());

// A new parse has new tables, so it can find the previous plain decode only by its strings.
function weakDecodeSlots() {
  const slots = new Map<string, Set<WeakRef<Decoded>>>();
  // A consumer can keep the Read or its value across a reparse.
  const observed = new WeakMap<object, Decoded>();
  const expired = new FinalizationRegistry<{ slot: string; ref: WeakRef<Decoded> }>(({ slot, ref }) => {
    const refs = slots.get(slot);
    if (refs?.delete(ref) && refs.size === 0) slots.delete(slot);
  });
  return {
    get: (slot: string) => slots.get(slot),
    clear(slot: string) {
      const refs = slots.get(slot);
      if (!refs) return;
      for (const ref of refs) expired.unregister(ref);
      refs.clear();
    },
    set(slot: string, entry: Decoded, ref = new WeakRef(entry)) {
      let refs = slots.get(slot);
      if (!refs) slots.set(slot, (refs = new Set()));
      if (refs.has(ref)) return ref;
      refs.add(ref);
      expired.register(entry, { slot, ref }, ref);
      const { answer } = entry;
      if (answer.status === 'loaded') {
        observed.set(answer, entry);
        const { value } = answer;
        if ((typeof value === 'object' && value !== null) || typeof value === 'function')
          observed.set(value, entry);
      }
      return ref;
    },
  };
}

function* decodeCandidates(
  candidates: Set<WeakRef<Decoded>> | undefined,
  parsed: WeakRef<Decoded> | undefined
) {
  if (candidates) yield* candidates;
  if (parsed && !candidates?.has(parsed)) yield parsed;
}

/** The loader's answer for each file path, undefined while it loads and null once it failed. */
export interface FileSource extends CacheSource<ParsedResource> {
  /**
   * The value the processor of `fileKind` built for `address`, undefined while it loads and null once
   * it failed. A source with no processors answers each one failed.
   */
  readonly loaded?: (
    fileKind: FileKind<object>,
    address: string,
    settlement?: 'required'
  ) => CachedFile<object>;
  /** Hears each `file::id` address a read found in a loaded file: the file, or null when it declares no such id. */
  readonly onAddress?: (address: string, file: ParsedResource | null) => void;
}

/** A snapshot over `files`. */
export function snapshotOver(files: FileSource): ResourceSnapshot {
  return {
    read: (reference, kind) => readAt(files, reference, kind, []),
    loaded: (fileKind, address) => loadedAt(files, fileKind, address),
  };
}

/** The loader's answer before any file loads, which `mayName` reads against. */
const NOTHING_LOADED: FileSource = { getCached: () => undefined, loaded: () => undefined };

/**
 * Whether `reference` can name a `kind` before any file loads: false for an unknown id and for a
 * resource of another class, as Godot refuses the property. A file still to load can name one.
 */
export function mayName(reference: ScopedReference, kind: ResourceKind<unknown>): boolean {
  const found = locate(NOTHING_LOADED, reference, kind.readsFilesWhole);
  if (!('held' in found)) return found.status === 'pending';
  return kind.accepts(found.held.type);
}

function readAt<T>(
  files: FileSource,
  reference: ScopedReference,
  kind: ResourceKind<T>,
  stack: readonly string[]
): Read<T> {
  const found = locate(files, reference, kind.readsFilesWhole);
  if (!('held' in found)) return found;
  if (!kind.accepts(found.held.type)) return UNAVAILABLE['wrong-type'];
  if (stack.includes(found.key)) return UNAVAILABLE.cycle;
  return decoded(files, found, kind, [...stack, found.key]);
}

/** One answer object for each value, so an unchanged value keeps the identity of its answer. */
const loadedAnswerOf = perObject((value: object): Read<object> => ({ status: 'loaded', value }));

function loadedAt<U extends object>(
  files: FileSource,
  fileKind: FileKind<U>,
  address: string,
  settlement?: 'required'
): Read<U> {
  const value = files.loaded ? files.loaded(fileKind as FileKind<object>, address, settlement) : null;
  if (value === undefined) return PENDING;
  if (value === null) return UNAVAILABLE['missing-file'];
  // The source answers from the cache of `fileKind`, which holds a U.
  return loadedAnswerOf(value) as Read<U>;
}

function locate(
  files: FileSource,
  reference: ScopedReference,
  readsFilesWhole = false
): Located | Read<never> {
  const { ref, resources } = reference;
  if (!holdsResource(ref)) return NONE;
  const parsed = parseResourceReference(ref!);
  if (parsed?.type === 'SubResource') {
    const section = findSubResource(resources.internalResources, parsed.id);
    if (!section) return UNAVAILABLE['unknown-id'];
    const key = subResourcePath(reference.origin ?? '', parsed.id);
    const address = reference.origin === undefined ? null : key;
    return {
      held: heldOf(section.type, section.data, address, reference.isHeldLocally),
      key,
      resources,
      origin: reference.origin,
    };
  }
  const ext =
    parsed?.type === 'ExtResource' ? findExtResource(resources.externalResources, parsed.id) : undefined;
  if (parsed?.type === 'ExtResource' && !ext) return UNAVAILABLE['unknown-id'];
  const path = ext
    ? pathOfDeclaration(ext, reference.origin)
    : resolveExtResourcePath(ref, resources.externalResources);
  const filePath = path && resourceFilePath(path);
  if (!path || !filePath) return UNAVAILABLE['wrong-type'];
  if (readsFilesWhole) return heldWhole(path, ext?.type ?? IMPORTED_FILE, reference);
  // The module reads no file it does not parse: an image is held with no properties, for its reader to load.
  if (!loadsAsParsedResource(filePath)) return heldWhole(path, IMPORTED_FILE, reference);
  const file = files.getCached(filePath);
  if (file === undefined) return PENDING;
  if (file === null || failsToLoad(files, filePath)) return UNAVAILABLE['missing-file'];
  // Scoped per parse, so the tables keep their identity while the file holds.
  const section = scopedSection(file, path);
  if (path !== filePath) files.onAddress?.(path, section ? file : null);
  if (!section) return UNAVAILABLE['unknown-id'];
  const { type, data } = section.resource;
  return {
    held: heldOf(type, data, path, reference.isHeldLocally),
    key: path,
    resources: section.resources,
    origin: filePath,
  };
}

// A refused loader hint fails the containing section (resource_format_text.cpp:146-159).
const FAILED_SECTION_REFERENCE: Read<never> = { status: 'unavailable', reason: 'undecodable', value: null };

function variantResourceAt(
  files: FileSource,
  ref: ScopedReference,
  previous?: Read<ResourceReference>
): Read<ResourceReference> {
  const found = locate(files, ref);
  if (!('held' in found)) return found;
  const path = found.key;
  let className: string | undefined = found.held.type;
  if (className === IMPORTED_FILE) {
    const outcome = loadedAt(files, LOAD_OUTCOMES, resourceFilePath(path), 'required');
    if (outcome.status !== 'loaded') return outcome;
    if (outcome.value.isFailed) return UNAVAILABLE['missing-file'];
    if (
      outcome.value.requiredHintBase &&
      refusesLoadHint(outcome.value, nativeTextureHint(path, ref.resources.externalResources, ref.origin))
    )
      return FAILED_SECTION_REFERENCE;
    let importedClass = outcome.value.resourceType;
    if (importedClass === undefined) {
      const extension = fileExtension(path);
      importedClass = nativeResourceClass(extension) ?? defaultImportClass(extension);
    }
    if (importedClass === null) return UNAVAILABLE.undecodable;
    className = importedClass;
  }
  if (previous?.value?.path === path && previous.value.className === className) return previous;
  return { status: 'loaded', value: { path, className } };
}

/** An outcome still to load, and a source with none, loads. */
function failsToLoad(files: FileSource, filePath: string): boolean {
  if (!files.loaded || !isGodotTextResourcePath(filePath)) return false;
  const outcome = files.loaded(LOAD_OUTCOMES as FileKind<object>, filePath) as LoadOutcome | null | undefined;
  return outcome?.isFailed === true;
}

const NO_PROPERTIES: Readonly<Record<string, string>> = Object.freeze({});

/** A file the module does not parse, held with no properties for a processor to read. */
function heldWhole(path: string, type: string, reference: ScopedReference): Located {
  return {
    held: {
      type,
      properties: NO_PROPERTIES,
      address: path,
      isLocalToScene: false,
      isHeldLocally: reference.isHeldLocally,
    },
    key: path,
    resources: reference.resources,
    origin: undefined,
  };
}

function heldOf(
  type: string,
  properties: Readonly<Record<string, string>>,
  address: string | null,
  isHeldLocally: boolean
): HeldResource {
  return {
    type,
    properties,
    address,
    isLocalToScene: isLocalToScene({ id: '', type, data: properties }),
    isHeldLocally,
  };
}

/** A reference written in the resource `holder` names: the holder's tables, and the holder joins the chain. */
function nestedReference(holder: Located, ref: string | undefined): ScopedReference {
  return referenceHeldBy(
    ref,
    holder.resources,
    holder.held.isHeldLocally && holder.held.isLocalToScene,
    holder.origin
  );
}

function decoded<T>(
  files: FileSource,
  located: Located,
  kind: ResourceKind<T>,
  stack: readonly string[]
): Read<T> {
  const { held } = located;
  const isWholeFile = held.properties === NO_PROPERTIES;
  const shared = held.address === null || isWholeFile;
  const source = shared ? (files.owner ?? (isWholeFile ? files : ANONYMOUS_SOURCE)) : ANONYMOUS_SOURCE;
  const cache = cacheOf(source)(kind);
  const slots = cache.owners.get(located.resources);
  // A slot for each holding: a resource read both ways keeps both values, and its texture with them.
  const slot = `${held.type}|${located.key}|${held.isHeldLocally ? 'local' : 'shared'}`;
  const owned = slots?.get(slot);
  if (owned && stillHolds(owned, located, files, stack)) return owned.answer as Read<T>;
  const section = held.address === null ? sameSectionOf(kind) : undefined;
  const parsed = section?.get(held.properties)?.get(slot);
  let key: string | undefined;
  const sharedSlot = () => (key ??= section ? `${slot}\0${indexProperties(held.properties).hash}` : slot);
  const candidates = shared ? cache.shared?.get(sharedSlot()) : undefined;
  for (const ref of decodeCandidates(candidates, parsed)) {
    const kept = ref.deref();
    if (!kept || kept === owned || !stillHolds(kept, located, files, stack)) continue;
    if (!isWholeFile) cache.owners.keep(located.resources, slot, kept);
    if (ref === parsed) (cache.shared ??= weakDecodeSlots()).set(sharedSlot(), kept, ref);
    else section?.keep(held.properties, slot, ref);
    return kept.answer as Read<T>;
  }

  const reads: FollowedRead[] = [];
  let handsOnReference = false;
  let isWaiting = false;
  let failedSection = false;
  let ridRefs: Map<ResourceReference, string> | undefined;
  let variantResources: Map<string, Read<ResourceReference>> | undefined;
  function resourceAt(ref: string) {
    const known = variantResources?.get(ref);
    if (known) return known.value;
    const answer = variantResourceAt(files, nestedReference(located, ref));
    (variantResources ??= new Map()).set(ref, answer);
    if (answer.value?.className && ridProperty(answer.value.className))
      (ridRefs ??= new Map()).set(answer.value, ref);
    reads.push({ resourceRef: ref, answer });
    if (answer.status === 'pending') isWaiting = true;
    if (answer === FAILED_SECTION_REFERENCE) failedSection = true;
    return answer.value;
  }
  const variantReading: VariantReading = {
    ridSourceOf: (value) =>
      'type' in value
        ? inlineDpiRidSource(value.properties ?? [])
        : follow.read(RESOURCE_RID_SOURCE, ridRefs?.get(value)).value?.owner,
    isScript: ({ className }) => className !== undefined && descendsFromClass(className, 'Script'),
    resourceAt: (path) => resourceAt(literalPathOf(path)),
    resourceOf: (kind, id) => resourceAt(`${kind}(${stringLiteral(id)})`),
  };
  const follow: Follow = {
    variantReading,
    read(innerKind, ref) {
      const answer = follow.readWithoutWaiting(innerKind, ref);
      if (answer.status === 'pending') isWaiting = true;
      return answer;
    },
    readWithoutWaiting(innerKind, ref) {
      const answer = readAt(files, nestedReference(located, ref), innerKind, stack);
      reads.push({ kind: innerKind, ref, answer });
      return answer;
    },
    reference(ref) {
      handsOnReference = true;
      return nestedReference(located, ref);
    },
    address(ref) {
      // A reparse can keep the decoded pixels but change the file that owns the same literal.
      const answer = referenceAddress(nestedReference(located, ref));
      reads.push({ addressOf: ref, answer });
      return answer;
    },
    loaded(fileKind, resolvedAddress) {
      const address = resolvedAddress ?? located.held.address;
      if (address === null) return NONE;
      const answer = loadedAt(files, fileKind, address, 'required');
      reads.push({ fileKind: fileKind as FileKind<object>, address, answer });
      if (answer.status === 'pending') isWaiting = true;
      return answer;
    },
  };
  const value = decodeOnce(kind, located.held, follow);
  // Pending spreads upward: the value waits for the file a nested read named, and is not kept.
  if (isWaiting) return PENDING;
  if (failedSection) return FAILED_SECTION_REFERENCE;
  const built = isWholeFile && reads.find((read) => 'fileKind' in read && read.answer.value === value);
  const answer: Read<T> =
    value === null ? declined(reads) : built ? (built.answer as Read<T>) : { status: 'loaded', value };
  const entry: Decoded = {
    properties: located.held.properties,
    reads,
    answer,
  };
  if (!isWholeFile || handsOnReference) cache.owners.keep(located.resources, slot, entry);
  else slots?.delete(slot);
  if (shared && !handsOnReference) {
    if (isWholeFile) cache.shared?.clear(slot);
    const ref = (cache.shared ??= weakDecodeSlots()).set(sharedSlot(), entry);
    section?.keep(held.properties, slot, ref);
  }
  return answer;
}

/**
 * The answer of a decode that declines: the failure of the holder's own file when the decode read it
 * whole, so a font file that failed reads as missing-file, else undecodable.
 */
function declined(reads: readonly FollowedRead[]): Read<never> {
  const ownFile = reads.find((read) => 'fileKind' in read && read.answer.status === 'unavailable');
  return (ownFile?.answer as Read<never> | undefined) ?? UNAVAILABLE.undecodable;
}

/** The decode's value, or null for a decode that declines or throws. A kept answer warns no more. */
function decodeOnce<T>(kind: ResourceKind<T>, held: HeldResource, follow: Follow): T | null {
  try {
    return kind.decode(held, follow);
  } catch (error) {
    warn(
      `[reading] ${kind.name} cannot decode the ${held.type} at ${held.address ?? 'the scene'}: ${String(error)}`
    );
    return null;
  }
}

/**
 * Whether the kept decode still describes the resource. A built-in resource is confirmed by its
 * strings, since each parse of the scene allocates it anew. A file resource is confirmed by the
 * object its parse holds, so a reload gives a new value. The slot already names the class.
 */
function stillHolds(kept: Decoded, located: Located, files: FileSource, stack: readonly string[]): boolean {
  const { held } = located;
  const sameProperties =
    kept.properties === held.properties ||
    (held.address === null && samePropertyStrings(kept.properties, held.properties));
  return sameProperties && kept.reads.every((read) => readAgain(files, located, read, stack) === read.answer);
}

/** The answer `read` gets now, for a decode kept from an earlier snapshot. */
function readAgain(
  files: FileSource,
  located: Located,
  read: FollowedRead,
  stack: readonly string[]
): Read<unknown> | string {
  if ('addressOf' in read) return referenceAddress(nestedReference(located, read.addressOf));
  if ('fileKind' in read) return loadedAt(files, read.fileKind, read.address, 'required');
  if ('resourceRef' in read)
    return variantResourceAt(files, nestedReference(located, read.resourceRef), read.answer);
  return readAt(files, nestedReference(located, read.ref), read.kind, stack);
}
