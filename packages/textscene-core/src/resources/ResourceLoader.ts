/**
 * Event-based resource loader: one `createResourceProcessor` per resource type, so
 * a new type registers a processor, not new methods here. A caller that knows the
 * type uses a named accessor (`loader.textures`), a data-driven one `request(type, path)`.
 */

import * as THREE from 'three';
import type { ExtResource, TscnScene } from '../parser/types';
import type { FileData, FileEventBus } from './FileEventBus';
import type { ResourceProvider } from './ResourceProvider';
import { ResourceEventBus, type ResourceChange, type ResourceType } from './ResourceEventBus';
import { MetadataStore } from './MetadataStore';
import { createTextureProcessor } from './processors/createTextureProcessor';
import { createTexture3DProcessor } from './processors/createTexture3DProcessor';
import { createCubemapProcessor } from './processors/createCubemapProcessor';
import { createTexture2DArrayProcessor } from './processors/createTexture2DArrayProcessor';
import { createGLBProcessor } from './processors/createGLBProcessor';
import { createSceneProcessor } from './processors/createSceneProcessor';
import { createTresResourceProcessor } from './processors/createTresResourceProcessor';
import { createArrayMeshProcessor, type ArrayMeshResource } from './processors/createArrayMeshProcessor';
import { createFontProcessor } from './processors/createFontProcessor';
import { createThemeProcessor } from './processors/createThemeProcessor';
import { createDirectoryProcessor } from './processors/createDirectoryProcessor';
import { createLoadOutcomeProcessor } from './processors/createLoadOutcomeProcessor';
import type { LoadFacts, LoadOutcome } from './loadFailure/loadOutcome';
import { resourceFailingReads, sceneFailingReads } from './loadFailure/fileReads';
import { RES_SCHEME } from './resPath';
import { existsInListing, folderOf, listsImportSidecar } from './loadFailure/fileExists';
import { importSidecarPath } from '../godot/project/resourceFormats';
import { readImportSidecar } from './processors/readImportSidecar';
import { UnparsedTextError } from '../parser/unparsedTextError';
import { foldersAbove, type DirectoryListing } from './directoryListing';
import { runProvideFileSequence } from './provideFileSequence';
import type { FontResource } from './fonts/font/types';
import type { GltfExtensionRules } from './formats/glb/types';
import type { ThemeResource } from './styles/theme/types';
import './sliceRegistrations.js';
import type { ParsedResource } from '../parser/parsedResource';
import { PARSED_RESOURCES, type FileKind } from './fileKinds';
import { PEER_LOAD_TIMEOUT_MS, type ResourceProcessor } from './createResourceProcessor';
import { DependencyGraph, type Dependent } from './dependencyGraph';
import { sectionLoader, type SectionLoaderFn } from './resourceSection';
import { resourceFilePath } from './subResourcePath';
import { fileExtension } from './fileExtension';
import * as logger from '@textscene/utils/logger';
import type { CreateJobWorker } from '../workers/WorkerJobRunner';
import { resourceJobs, type ResourceJobs } from '../workers/resourceJobs';
import type { FaceLoader } from '../r3f/controls/native/text/settledFonts';

export interface ResourceLoaderOptions {
  /** Which glTF extensions a GLB loads with. Absent means `createGLBMesh`'s default. */
  gltfExtensions?: GltfExtensionRules;
  /** Starts the host's job worker. Without it, jobs run on the main thread. */
  createWorker?: CreateJobWorker;
  /** Turns a font file's bytes into a face. Absent registers a `FontFace` (`sceneFontLoad.ts`). */
  loadFace?: FaceLoader;
}

export class ResourceLoader {
  readonly metadata: MetadataStore;
  /** Which cached resources read which files, so a **Dependency hot-reload** reaches them. */
  private readonly dependencies = new DependencyGraph();
  /**
   * File path → the `busType:address` builds still reading its parse. Written only by
   * `holdParse` and `settleHold`. Cleared by `clear`, which drops the settle listener.
   */
  private readonly parseHolds = new Map<string, Set<string>>();
  /** Written only by `isReadable`. Cleared by `provideFile` and `clear`. */
  private readonly readableProbes = new Map<string, Promise<boolean>>();
  /** The bus types whose builds read a section. Written only by `sectionLoaderFor`. */
  private readonly sectionBusTypes: ResourceType[] = [];
  /** The one settle listener for every hold, subscribed by the first hold after a `clear`. */
  private unsubscribeHolds: (() => void) | null = null;
  /** Runs procedural texture builds, in the host's worker where it has one. */
  readonly jobRunner: ResourceJobs;
  readonly eventBus: ResourceEventBus;
  readonly textures: ResourceProcessor<THREE.Texture>;
  readonly glbMeshes: ResourceProcessor<THREE.Object3D>;
  readonly scenes: ResourceProcessor<TscnScene>;
  /** Each `.tres` parsed once: the parse every slice that decodes Godot text reads. */
  readonly resources: ResourceProcessor<ParsedResource>;
  /** ArrayMesh .tres decoded into geometry + per-surface material paths. */
  readonly arrayMeshes: ResourceProcessor<ArrayMeshResource>;
  /** FontFile/SystemFont/FontVariation, recursively resolved (base_font, fallbacks). */
  readonly fonts: ResourceProcessor<FontResource>;
  /** Turns a font file's bytes into a face for each view's settled fonts, the second stage after `fonts`. */
  readonly loadFace: FaceLoader | undefined;
  /** Theme .tres, font-relevant fields resolved (default_font, <Type>/fonts/<name>); everything else raw. */
  readonly themes: ResourceProcessor<ThemeResource>;
  /** The entries of each `res://` folder a Control lists, such as a FileDialog's file list. */
  readonly directories: ResourceProcessor<DirectoryListing>;
  /** Whether each file loads in Godot, or the chain of files that fails it. */
  readonly loadOutcomes: ResourceProcessor<LoadOutcome>;

  /** Type to processor. The named accessors above are entries of this map, so routing needs no per-type switch. */
  private readonly processors: Map<ResourceType, ResourceProcessor<unknown>>;

  private provider: ResourceProvider | null = null;

  private _fileEventBus: FileEventBus | null;

  /**
   * Await a peer processor's resource for `dependent`: answer from cache, else request
   * it and wait on that processor's bus slot. Rejects with the peer's failure. Bounded,
   * far above any real fetch: an unbounded await would leave a GLB whose peer never settles
   * neither appearing nor reporting missing.
   */
  private async peerRequire<T>(
    dependent: Dependent,
    processor: ResourceProcessor<T>,
    busType: ResourceType,
    path: string
  ): Promise<T> {
    // First, so a change to `path` reloads `dependent` whether this read hits, fails or waits.
    this.dependencies.record(dependent, path);
    const cached = processor.getCached(path);
    if (cached === null) throw processor.failure(path);
    if (cached !== undefined) return cached;
    processor.request(path);
    return this.eventBus.once<T>(busType, 'loaded', path, PEER_LOAD_TIMEOUT_MS);
  }

  /** {@link peerRequire}, with null for a peer that failed or never answered. */
  private async peerLoad<T>(
    dependent: Dependent,
    processor: ResourceProcessor<T>,
    busType: ResourceType,
    path: string
  ): Promise<T | null> {
    try {
      return await this.peerRequire(dependent, processor, busType, path);
    } catch {
      return null;
    }
  }

  /**
   * A file's bytes for a processor that routes by path before it fetches, read from the
   * byte layer's provider. Not `tryLoad`: it answers every failure as absence and drops
   * the provider's reason, and clearing its cached copy would drop a peer's flight too.
   */
  private async readFile(path: string, type: string): Promise<FileData> {
    const fileBus = this._fileEventBus;
    if (!fileBus) throw new Error(`No file bus to read ${path}`);
    const data = await fileBus.getProvider().loadResource(path, type);
    if (data === null) throw new Error(`File not found: ${path}`);
    return data;
  }

  /** What the walk of `path`'s load outcome reads: the parse caches and the folder listings. */
  private loadFactsFor(path: string): LoadFacts {
    const dependent: Dependent = { busType: 'loadoutcome', key: path };
    return {
      failingReads: async (file) => {
        try {
          const { failing, parseStop } =
            fileExtension(file) === '.tscn'
              ? sceneFailingReads(file, await this.peerRequire(dependent, this.scenes, 'scene', file))
              : resourceFailingReads(
                  file,
                  await this.peerRequire(dependent, this.resources, 'resource', file)
                );
          const paths = failing.map(({ path, typeHint }) => (typeHint ? { path, typeHint } : path));
          return parseStop ? { unparsedAfter: paths } : paths;
        } catch (error) {
          return error instanceof UnparsedTextError ? 'unparsed' : 'unread';
        }
      },
      exists: async (file) => {
        // The file itself, so its creation or removal clears the outcome.
        this.dependencies.record(dependent, file);
        if (!file.startsWith(RES_SCHEME)) {
          this.dependencies.record(dependent, importSidecarPath(file));
          return this.isPresent(file);
        }
        const listing = await this.currentListing(dependent, folderOf(file));
        return listing === null ? this.isPresent(file) : existsInListing(file, listing);
      },
      readPrefix: async (file, maxBytes) => {
        const data = await this.provider?.loadResource(file, undefined, maxBytes);
        return data === undefined || typeof data === 'string' ? null : data;
      },
      importFile: async (file) => {
        if (file.startsWith(RES_SCHEME)) {
          const listing = await this.currentListing(dependent, folderOf(file));
          if (listing && !listsImportSidecar(file, listing)) return null;
        }
        return readImportSidecar({
          assetPath: file,
          dependent,
          fileEventBus: this._fileEventBus ?? undefined,
          dependencies: this.dependencies,
        });
      },
    };
  }

  /** For a host that cannot list: the file or its import sidecar, as `existsInListing` counts it. */
  private async isPresent(file: string): Promise<boolean> {
    return (await this.isReadable(file)) || this.isReadable(importSidecarPath(file));
  }

  /** One byte read, since a host stops a binary read there. */
  private isReadable(file: string): Promise<boolean> {
    let probe = this.readableProbes.get(file);
    if (!probe) {
      probe = Promise.resolve(this.provider?.loadResource(file, undefined, 1)).then(
        (data) => data != null,
        (error: unknown) => {
          this.readableProbes.delete(file);
          throw error;
        }
      );
      this.readableProbes.set(file, probe);
    }
    return probe;
  }

  /** The listing of `folder`, the one a refresh still loads rather than the one it replaces. */
  private async currentListing(dependent: Dependent, folder: string): Promise<DirectoryListing | null> {
    if (!this.directories.isLoading(folder))
      return this.peerLoad(dependent, this.directories, 'directory', folder);
    this.dependencies.record(dependent, folder);
    return this.eventBus
      .once<DirectoryListing>('directory', 'loaded', folder, PEER_LOAD_TIMEOUT_MS)
      .catch(() => null);
  }

  /** The section behind each address `busType` loads, from the `resource` slot's cached parse. */
  private sectionLoaderFor(busType: ResourceType): SectionLoaderFn {
    this.sectionBusTypes.push(busType);
    return sectionLoader((path) => {
      this.holdParse(busType, path);
      return this.peerRequire({ busType, key: path }, this.resources, 'resource', resourceFilePath(path));
    });
  }

  /**
   * Hold the parse of `address`'s file until `address` settles, then release it with the
   * last holder. A built resource then keeps no copy of its file's text beside it, and
   * overlapping builds, such as a MeshLibrary's meshes or a Theme's fonts, share one parse.
   */
  private holdParse(busType: ResourceType, address: string): void {
    const filePath = resourceFilePath(address);
    const holders = this.parseHolds.get(filePath) ?? new Set<string>();
    this.parseHolds.set(filePath, holders.add(`${busType}:${address}`));
    // One listener, not one per build: each emit would otherwise call every pending build's.
    // Synchronous, not `once`: a reader woken by the settle event already sees the parse gone.
    this.unsubscribeHolds ??= this.eventBus.onChange(this.sectionBusTypes, (change) =>
      this.settleHold(change)
    );
  }

  private settleHold({ busType, key }: ResourceChange): void {
    const filePath = resourceFilePath(key);
    const holders = this.parseHolds.get(filePath);
    // Still loading after the event: a consumer re-requested on `invalidated`, so the build goes on.
    if (!holders || this.processors.get(busType)?.isLoading(key)) return;
    holders.delete(`${busType}:${key}`);
    if (holders.size > 0) return;
    this.parseHolds.delete(filePath);
    this.resources.release(filePath);
  }

  constructor(fileEventBus?: FileEventBus, options: ResourceLoaderOptions = {}) {
    this._fileEventBus = fileEventBus || null;
    this.jobRunner = resourceJobs(options.createWorker);
    this.loadFace = options.loadFace;
    this.eventBus = new ResourceEventBus();
    this.metadata = new MetadataStore();

    // An image's **Import sidecar** decides the format its texture holds after import.
    this.textures = createTextureProcessor(fileEventBus, this.eventBus, this.dependencies);

    // A GLB's **Import sidecar** can repoint a glTF material at an external `.tres`. The
    // processor tags the surface, and the scene root draws that `.tres` like any material.
    this.glbMeshes = createGLBProcessor(
      fileEventBus,
      this.eventBus,
      this.dependencies,
      options.gltfExtensions
    );

    // PackedScene loads directly (`loadDirectly`). The id-to-path translation reads the
    // shared MetadataStore.
    this.scenes = createSceneProcessor({
      eventBus: this.eventBus,
      resolveMetadata: (idOrPath) => {
        const meta = this.metadata.get(idOrPath);
        if (meta) return { path: meta.path, type: meta.type };
        // A raw `res://` `instance` names no ExtResource, so nothing registers
        // it: the address is its own path, and its type is unknown. Callers request
        // the simplified address (`resolveInstancePath`), the processor's cache key.
        return idOrPath.startsWith('res://') ? { path: idOrPath, type: null } : null;
      },
      getProvider: () => this.provider,
    });

    this.resources = createTresResourceProcessor(fileEventBus, this.eventBus);
    this.arrayMeshes = createArrayMeshProcessor(this.eventBus, this.sectionLoaderFor('arraymesh'));
    this.fonts = createFontProcessor(
      this.eventBus,
      this.sectionLoaderFor('font'),
      (path) => this.readFile(path, 'FontFile'),
      this.dependencies,
      fileEventBus
    );

    // A Theme's font refs resolve through the FONT processor (a different peer, unlike a
    // Font's own self-recursion).
    this.themes = createThemeProcessor(
      this.eventBus,
      this.sectionLoaderFor('theme'),
      (themeKey) => (address) =>
        this.peerLoad({ busType: 'theme', key: themeKey }, this.fonts, 'font', address)
    );

    this.directories = createDirectoryProcessor(this.eventBus, async (folder) => {
      const listDirectory = this.provider?.listDirectory;
      if (!listDirectory) throw new Error(`The resource provider cannot list ${folder}`);
      return listDirectory.call(this.provider, folder);
    });

    this.loadOutcomes = createLoadOutcomeProcessor(this.eventBus, (path) => this.loadFactsFor(path));

    this.processors = new Map<ResourceType, ResourceProcessor<unknown>>([
      ['texture', this.textures as ResourceProcessor<unknown>],
      [
        'texture3d',
        createTexture3DProcessor(
          fileEventBus,
          this.eventBus,
          this.dependencies
        ) as ResourceProcessor<unknown>,
      ],
      [
        'texture2darray',
        createTexture2DArrayProcessor(
          fileEventBus,
          this.eventBus,
          this.dependencies
        ) as ResourceProcessor<unknown>,
      ],
      [
        'cubemap',
        createCubemapProcessor(fileEventBus, this.eventBus, this.dependencies) as ResourceProcessor<unknown>,
      ],
      ['glb', this.glbMeshes as ResourceProcessor<unknown>],
      ['scene', this.scenes as ResourceProcessor<unknown>],
      ['resource', this.resources as ResourceProcessor<unknown>],
      ['arraymesh', this.arrayMeshes as ResourceProcessor<unknown>],
      ['font', this.fonts as ResourceProcessor<unknown>],
      ['theme', this.themes as ResourceProcessor<unknown>],
      ['directory', this.directories as ResourceProcessor<unknown>],
      ['loadoutcome', this.loadOutcomes as ResourceProcessor<unknown>],
    ]);
  }

  /**
   * The byte layer, for a file found by convention rather than declared by a scene
   * (`project.godot`, an `.import` sidecar), read with `tryLoad`, whose miss is an
   * ordinary answer, not a **Missing resource**. What a scene names goes through a processor.
   */
  get fileEventBus(): FileEventBus | null {
    return this._fileEventBus;
  }

  /** Register an external resource from parsed TSCN data. */
  register(resource: ExtResource): void {
    this.metadata.register(resource);
  }

  setProvider(provider: ResourceProvider): void {
    this.provider = provider;
  }

  /** The processor serving `type`, for a consumer that reads, requests and pins by path. */
  processor<T>(type: ResourceType): ResourceProcessor<T> | undefined {
    return this.processors.get(type) as ResourceProcessor<T> | undefined;
  }

  /** Request a resource through the processor for `type`. */
  request(type: ResourceType, path: string): void {
    const proc = this.processors.get(type);
    if (!proc) {
      logger.warn(`[ResourceLoader] Unknown resource type: ${type}`);
      return;
    }
    proc.request(path);
  }

  /** The parse of a `.tres` or `.res` file, or null where the load fails or never answers. */
  parsedResource(path: string): Promise<ParsedResource | null> {
    return this.settledFile(PARSED_RESOURCES, path);
  }

  /** A host read through the same processor as a mounted view, including its failure and timeout. */
  async settledFile<T extends object>(kind: FileKind<T>, path: string): Promise<T | null> {
    const processor = kind.cacheOf(this);
    const cached = processor.getCached(path);
    if (cached !== undefined) return cached;
    const answer = this.eventBus.once<T>(kind.busTypes[0]!, 'loaded', path, PEER_LOAD_TIMEOUT_MS);
    processor.request(path);
    return answer.catch(() => null);
  }

  /** Read a cached resource. Returns undefined when never requested. */
  getCached<T>(type: ResourceType, path: string): T | null | undefined {
    const proc = this.processors.get(type);
    if (!proc) return undefined;
    return proc.getCached(path) as T | null | undefined;
  }

  /**
   * Clear all caches, metadata and subscribers, and announce no `invalidated`,
   * since no subscriber is left to hear it.
   */
  clear(): void {
    this.metadata.clear();
    this.dependencies.clear();
    this.parseHolds.clear();
    this.readableProbes.clear();
    this.unsubscribeHolds = null;
    for (const proc of this.processors.values()) {
      proc.clearCache();
    }
    this.eventBus.clear();
    logger.info('[ResourceLoader] Cleared all caches');
  }

  /**
   * A file changed, appeared or went away (a **Dependency hot-reload**, a **Resource
   * upload** or its removal): drop and announce every resource built from it or that
   * read it. A mounted consumer requests each again. An address names its whole file.
   */
  provideFile(path: string): void {
    logger.info(`[ResourceLoader] provideFile: ${path}`);
    this.readableProbes.delete(path);
    // A refresh keeps a dialog's old listing, and runs first so an outcome waits for the new one.
    for (const folder of foldersAbove(path)) {
      if (this.directories.isCached(folder) || this.directories.isLoading(folder))
        this.directories.refresh(folder);
    }
    runProvideFileSequence({
      path,
      processors: this.processors,
      fileBus: this._fileEventBus ?? undefined,
      dependencies: this.dependencies,
    });
  }
}
