/**
 * Snapshots over a real loader: a read that waits on a file, the identity of a value across
 * snapshots, and what a reload of a file renews.
 */

import { describe, expect, it, vi } from 'vitest';
import { ResourceLoader } from '../ResourceLoader';
import { busServing } from '../testing/servingFileBus';
import { loaderServing } from '../testing/servingResourceLoader';
import { createImmediateWorkCount } from '../workCount';
import { ENVIRONMENT } from '../environment/kind';
import { FONT_FILES } from '../fileKinds';
import { TILE_SET } from '../tileset/kind';
import { IMAGE } from '../textures/image/kind';
import { loaderSnapshots } from './loaderSnapshots';
import type { Read } from './read';
import { nodeReference } from './scopedReference';
import { namedKind, resourceFile, sceneTables, type Named } from './reading.testkit';

const A_FILE = 'res://a.tres';
const B_FILE = 'res://b.tres';
const EXT_A = `[ext_resource type="Resource" path="${A_FILE}" id="1_a"]`;
const EXT_B = `[ext_resource type="Resource" path="${B_FILE}" id="1_b"]`;

/** Lets a file read through the bus finish. */
const nextTick = () => new Promise<void>((resolve) => setTimeout(resolve));

async function loaded(loader: ResourceLoader, ...paths: string[]): Promise<void> {
  paths.forEach((path) => loader.resources.request(path));
  await nextTick();
}

describe('a snapshot over the loader', () => {
  it('answers pending for a resource whose nested read waits on a file', async () => {
    const loader = loaderServing(
      { [A_FILE]: resourceFile('next = ExtResource("1_b")', EXT_B), [B_FILE]: resourceFile('') },
      [B_FILE]
    );
    await loaded(loader, A_FILE);

    const read = loaderSnapshots(loader)
      .current()
      .read(nodeReference('ExtResource("1_a")', sceneTables(EXT_A)), namedKind().kind);

    expect(read.status).toBe('pending');
  });

  it('keeps the snapshot, and the value, while no file it read changes', async () => {
    const loader = loaderServing({
      [A_FILE]: resourceFile('resource_name = "a"'),
      [B_FILE]: resourceFile(''),
    });
    await loaded(loader, A_FILE);
    const source = loaderSnapshots(loader);
    const { kind } = namedKind();
    const read = () =>
      source.current().read(nodeReference('ExtResource("1_a")', sceneTables(EXT_A)), kind).value;
    const first = read();
    const snapshot = source.current();

    await loaded(loader, B_FILE);

    expect(source.current()).toBe(snapshot);
    expect(read()).toBe(first);
  });

  it('keeps the unchanged Environment of each project at the same path', async () => {
    const project = async (mode: number) => {
      const text = `[gd_resource type="Environment" format=3]\n\n[resource]\nbackground_mode = ${mode}\n`;
      const loader = loaderServing({ [A_FILE]: text });
      await loaded(loader, A_FILE);
      const source = loaderSnapshots(loader);
      const ref = nodeReference(A_FILE, sceneTables(''));
      return () => source.current().read(ref, ENVIRONMENT);
    };
    const [readFirst, readSecond] = await Promise.all([project(1), project(2)]);
    const first = readFirst();
    const second = readSecond();

    expect(first.value?.properties.background_mode).toBe(1);
    expect(second.value?.properties.background_mode).toBe(2);
    expect(readFirst()).toBe(first);
    expect(readSecond()).toBe(second);
  });

  it('keeps a built-in value across reparses in each live project', () => {
    const project = (mode: number) => {
      const source = loaderSnapshots(loaderServing({}));
      return () => {
        source.restart();
        const tables = sceneTables(`[sub_resource type="Environment" id="env"]\nbackground_mode = ${mode}`);
        return source.current().read(nodeReference('SubResource("env")', tables), ENVIRONMENT);
      };
    };
    const readFirst = project(1);
    const readSecond = project(2);
    const first = readFirst();
    const second = readSecond();

    expect(readFirst()).toBe(first);
    expect(readSecond()).toBe(second);
  });

  it('keeps each loader’s answer when a second loader reads the same parsed section', () => {
    const text = '[sub_resource type="Environment" id="env"]';
    const ref = () => nodeReference('SubResource("env")', sceneTables(text));
    const common = ref();
    const a = loaderSnapshots(loaderServing({})).current();
    const b = loaderSnapshots(loaderServing({})).current();
    const first = a.read(common, ENVIRONMENT);
    const second = b.read(ref(), ENVIRONMENT);

    expect(second).not.toBe(first);
    expect(b.read(common, ENVIRONMENT)).toBe(second);
    expect(a.read(ref(), ENVIRONMENT)).toBe(first);
  });

  it('keeps both Images when different pixel strings have the same lookup hash', () => {
    const source = loaderSnapshots(loaderServing({}));
    const read = (pixels: string) => {
      source.restart();
      const tables = sceneTables(`[sub_resource type="Image" id="im"]
data = {"data": PackedByteArray("${pixels}"), "format": "RGB8", "height": 1, "mipmaps": false, "width": 1}`);
      return source.current().read(nodeReference('SubResource("im")', tables), IMAGE);
    };
    const first = read('AaAA');
    const second = read('BBAA');

    expect(first.value?.dictionary).toContain('"AaAA"');
    expect(second.value?.dictionary).toContain('"BBAA"');
    expect(read('AaAA')).toBe(first);
    expect(read('BBAA')).toBe(second);
  });

  it('applies aliased TileSet sources in their written order on each reparse', () => {
    const source = loaderSnapshots(loaderServing({}));
    const read = (...properties: string[]) => {
      source.restart();
      const tables = sceneTables(
        [
          '[sub_resource type="TileSetAtlasSource" id="large"]',
          'texture_region_size = Vector2i(16, 16)',
          '[sub_resource type="TileSetAtlasSource" id="small"]',
          'texture_region_size = Vector2i(4, 4)',
          '[sub_resource type="TileSet" id="ts"]',
          ...properties,
        ].join('\n')
      );
      return source.current().read(nodeReference('SubResource("ts")', tables), TILE_SET);
    };
    const large = 'sources/1 = SubResource("large")';
    const small = 'sources/01 = SubResource("small")';
    const first = read(large, small);
    const edited = read(large, small, 'resource_name = "intermediate"');
    const reversed = read(small, large);

    expect(
      [first, edited, reversed].map((answer) => answer.value?.sources.get(1)?.textureRegionSize.x)
    ).toEqual([4, 4, 16]);
    expect(read(large, small)).toBe(first);
    expect(read(small, large)).toBe(reversed);
  });

  it('reuses the refreshed nested answer across two scopes after a reload', async () => {
    const loader = loaderServing({ [A_FILE]: resourceFile('resource_name = "part"') });
    await loaded(loader, A_FILE);
    const source = loaderSnapshots(loader);
    const { kind } = namedKind();
    const tables = sceneTables(
      EXT_A + '\n[sub_resource type="Resource" id="parent"]\nnext = ExtResource("1_a")'
    );
    const a = nodeReference('SubResource("parent")', tables);
    const b = nodeReference('SubResource("parent")', { ...tables });
    const first = source.current().read(a, kind);
    expect(source.current().read(b, kind)).toBe(first);

    loader.resources.clearCache(A_FILE);
    await loaded(loader, A_FILE);
    const refreshed = source.current().read(a, kind);

    expect(refreshed).not.toBe(first);
    expect(source.current().read(b, kind)).toBe(refreshed);
  });

  it('gives a new value to each decode that read a reloaded file, and to no other', async () => {
    const { bus, provider, files } = busServing({
      [A_FILE]: resourceFile('resource_name = "a"'),
      [B_FILE]: resourceFile('resource_name = "b"'),
    });
    const loader = new ResourceLoader(bus);
    loader.setProvider(provider);
    await loaded(loader, A_FILE, B_FILE);
    const { kind } = namedKind();
    const scene = sceneTables(`${EXT_A}\n${EXT_B}`);
    const read = (ref: string): Read<Named> =>
      loaderSnapshots(loader).current().read(nodeReference(ref, scene), kind);
    const [a, b] = [read('ExtResource("1_a")').value, read('ExtResource("1_b")').value];

    files[A_FILE] = resourceFile('resource_name = "a"');
    loader.resources.clearCache(A_FILE);
    await loaded(loader, A_FILE);

    expect(read('ExtResource("1_a")').value).not.toBe(a);
    expect(read('ExtResource("1_b")').value).toBe(b);
  });

  it('runs again for a reload of a file it read, and keeps the last answer while the file reloads', async () => {
    const loader = loaderServing({ [A_FILE]: resourceFile('resource_name = "a"') });
    await loaded(loader, A_FILE);
    const source = loaderSnapshots(loader);
    const { kind } = namedKind();
    const read = () => source.current().read(nodeReference('ExtResource("1_a")', sceneTables(EXT_A)), kind);
    let stale = 0;
    source.subscribe(() => stale++);
    read();

    loader.resources.clearCache(A_FILE);
    const whileReloading = read().status;
    await nextTick();

    expect(whileReloading).toBe('loaded');
    expect(stale).toBeGreaterThan(0);
  });

  async function mountedReads() {
    const held: string[] = [];
    const files: Record<string, string> = { [A_FILE]: resourceFile(''), [B_FILE]: resourceFile('') };
    const loader = loaderServing(files, held);
    await loaded(loader, A_FILE, B_FILE);
    const source = loaderSnapshots(loader);
    const pending = createImmediateWorkCount();
    const stop = source.subscribe(vi.fn(), pending);
    source.parsedFiles().getCached(A_FILE);
    source.request();
    return { held, files, loader, source, pending, stop };
  }

  it('ignores a reload of a file outside the read set', async () => {
    const { loader, pending } = await mountedReads();
    loader.provideFile(B_FILE);
    expect(pending.pending()).toBe(0);
  });

  it('keeps the reload through a restart before the reader runs again', async () => {
    const { held, loader, source, pending } = await mountedReads();
    held.push(A_FILE);
    loader.provideFile(A_FILE);
    source.restart();
    source.request();
    expect(pending.pending()).toBe(1);
    source.parsedFiles().getCached(A_FILE);
    source.request();
    expect(pending.pending()).toBe(1);
  });

  it('releases an abandoned reload when the file leaves the pins', async () => {
    const { held, loader, source, pending } = await mountedReads();
    held.push(A_FILE);
    loader.provideFile(A_FILE);
    for (let index = 0; index < 2; index++) {
      source.restart();
      source.parsedFiles().getCached(B_FILE);
      source.request();
    }
    expect(pending.pending()).toBe(0);
  });

  it('counts a reload again on resubscription while the previous value still draws', async () => {
    const { held, loader, source, pending, stop } = await mountedReads();
    held.push(A_FILE);
    loader.provideFile(A_FILE);
    stop();
    expect(pending.pending()).toBe(0);
    const detach = source.subscribe(vi.fn(), pending);
    expect(pending.pending()).toBe(1);
    detach();
    expect(pending.pending()).toBe(0);
  });

  it('counts a reload that began between a restart and a new read', async () => {
    const { held, loader, source, pending } = await mountedReads();
    held.push(A_FILE);
    source.restart();
    loader.provideFile(A_FILE);
    source.parsedFiles().getCached(A_FILE);
    source.request();
    expect(pending.pending()).toBe(1);
  });

  it('keeps the old answer pending until the replacement has been read', async () => {
    const { files, loader, source, pending } = await mountedReads();
    files[A_FILE] = resourceFile('resource_name = "new"');
    loader.provideFile(A_FILE);
    await nextTick();
    expect(pending.pending()).toBe(1);
    source.parsedFiles().getCached(A_FILE);
    source.request();
    expect(pending.pending()).toBe(0);
  });

  it('ignores the commit of an older snapshot after a post-render check started a new one', async () => {
    const { files, loader, source, pending } = await mountedReads();
    const before = source.current();
    files[A_FILE] = resourceFile('resource_name = "new"');
    loader.provideFile(A_FILE);
    await nextTick();
    const current = source.current();
    expect(current).not.toBe(before);
    source.request(before);
    expect(pending.pending()).toBe(1);
    source.parsedFiles().getCached(A_FILE);
    source.request(current);
    expect(pending.pending()).toBe(0);
  });

  it('keeps the second reload pending after reading the first replacement', async () => {
    const { held, loader, source, pending } = await mountedReads();
    source.parsedFiles().getCached(B_FILE);
    source.request();
    held.push(B_FILE);
    loader.provideFile(A_FILE);
    loader.provideFile(B_FILE);
    await nextTick();
    source.parsedFiles().getCached(A_FILE);
    source.parsedFiles().getCached(B_FILE);
    source.request();
    expect(pending.pending()).toBe(1);
  });

  it('releases just the subscriber that leaves during a reload', async () => {
    const { held, loader, source, pending, stop } = await mountedReads();
    const other = createImmediateWorkCount();
    source.subscribe(vi.fn(), other);
    held.push(A_FILE);
    loader.provideFile(A_FILE);
    stop();
    expect([pending.pending(), other.pending()]).toEqual([0, 1]);
  });

  it('releases a failed reload after the reader sees the failure', async () => {
    const { files, loader, source, pending } = await mountedReads();
    delete files[A_FILE];
    loader.provideFile(A_FILE);
    await nextTick();
    expect(source.parsedFiles().getCached(A_FILE)).toBeNull();
    source.request();
    expect(pending.pending()).toBe(0);
  });

  it('answers each address into a loaded file with the file, or null for an id it does not declare', async () => {
    const loader = loaderServing({ [A_FILE]: resourceFile('', '[sub_resource type="Resource" id="here"]') });
    await loaded(loader, A_FILE);
    const source = loaderSnapshots(loader);
    const { kind } = namedKind();
    const read = (path: string) => source.current().read(nodeReference(path, sceneTables('')), kind);
    read(`${A_FILE}::here`);
    read(`${A_FILE}::gone`);

    const files = source.files();

    expect(files.get(`${A_FILE}::here`)).toBe(files.get(A_FILE));
    expect(files.get(`${A_FILE}::gone`)).toBeNull();
  });
});

describe('a snapshot of a file Godot fails to load', () => {
  const FAILING_A = resourceFile(
    'texture = ExtResource("1_gone")',
    '[ext_resource type="Texture2D" path="res://gone.png" id="1_gone"]'
  );

  async function readOnceSettled(loader: ResourceLoader) {
    const source = loaderSnapshots(loader);
    const unsubscribe = source.subscribe(() => {});
    const read = () =>
      source.current().read(nodeReference('ExtResource("1_a")', sceneTables(EXT_A)), namedKind().kind);
    read();
    source.request();
    await vi.waitFor(() => expect(loader.loadOutcomes.getCached(A_FILE)).toBeDefined());
    const settled = read();
    unsubscribe();
    return { settled, files: source.files(), source };
  }

  it('reads a .tres whose [resource] reads a missing file as missing-file', async () => {
    const loader = loaderServing({ [A_FILE]: FAILING_A });
    await loaded(loader, A_FILE);

    const { settled } = await readOnceSettled(loader);

    expect(settled).toMatchObject({ status: 'unavailable', reason: 'missing-file' });
  });

  it('reports the .tres as missing', async () => {
    const loader = loaderServing({ [A_FILE]: FAILING_A });
    await loaded(loader, A_FILE);

    const { files } = await readOnceSettled(loader);

    expect(files.get(A_FILE)).toBeNull();
  });

  it('reports the .tres as missing when another kind of file read it after', async () => {
    const loader = loaderServing({ [A_FILE]: FAILING_A });
    await loaded(loader, A_FILE);
    const { source } = await readOnceSettled(loader);

    source.current().loaded(FONT_FILES, A_FILE);

    expect(source.files().get(A_FILE)).toBeNull();
  });

  it('reads the .tres once the file it reads exists', async () => {
    const loader = loaderServing({ [A_FILE]: FAILING_A, 'res://gone.png': '' });
    await loaded(loader, A_FILE);

    const { settled, files } = await readOnceSettled(loader);

    expect(settled.status).toBe('loaded');
    expect(files.get(A_FILE)).not.toBeNull();
  });
});

describe("a snapshot's read of a processor's value", () => {
  const FONT_FILE = 'res://font.tres';
  const FONT_TEXT =
    '[gd_resource type="SystemFont" format=3]\n\n[resource]\nfont_names = PackedStringArray("Serif")\n';

  it('requests the file from the cache of its kind, not from the resource files', () => {
    const loader = loaderServing({ [FONT_FILE]: FONT_TEXT });
    const source = loaderSnapshots(loader);

    expect(source.current().loaded(FONT_FILES, FONT_FILE).status).toBe('pending');
    source.request();

    expect(loader.fonts.isLoading(FONT_FILE) || loader.fonts.getCached(FONT_FILE) !== undefined).toBe(true);
    expect(loader.resources.getCached(FONT_FILE)).toBeUndefined();
  });

  it('goes stale on a load on the bus of its kind, and answers the value', async () => {
    const loader = loaderServing({ [FONT_FILE]: FONT_TEXT });
    const source = loaderSnapshots(loader);
    let staleCount = 0;
    const unsubscribe = source.subscribe(() => staleCount++);
    source.current().loaded(FONT_FILES, FONT_FILE);
    source.request();

    await nextTick();
    await nextTick();

    expect(staleCount).toBeGreaterThan(0);
    expect(source.current().loaded(FONT_FILES, FONT_FILE)).toMatchObject({
      status: 'loaded',
      value: { kind: 'system', fontNames: ['Serif'] },
    });
    unsubscribe();
  });

  it('lists a failed file among the files the snapshot read', async () => {
    const loader = loaderServing({});
    const source = loaderSnapshots(loader);
    const unsubscribe = source.subscribe(() => {});
    source.current().loaded(FONT_FILES, FONT_FILE);
    source.request();
    await nextTick();
    await nextTick();

    source.current().loaded(FONT_FILES, FONT_FILE);

    expect(source.files().get(FONT_FILE)).toBeNull();
    unsubscribe();
  });

  it('keeps a file pinned across a new snapshot that has not read it yet', async () => {
    const loader = loaderServing({ [A_FILE]: resourceFile('') });
    const source = loaderSnapshots(loader);
    const unsubscribe = source.subscribe(() => {});
    source.current().read(nodeReference('ExtResource("1_a")', sceneTables(EXT_A)), namedKind().kind);
    source.request();
    const unpin = vi.spyOn(loader.resources, 'unpin');

    source.restart();
    source.request();

    expect(unpin).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('unpins a file one snapshot after its last read', async () => {
    const loader = loaderServing({ [A_FILE]: resourceFile('') });
    const source = loaderSnapshots(loader);
    const unsubscribe = source.subscribe(() => {});
    source.current().read(nodeReference('ExtResource("1_a")', sceneTables(EXT_A)), namedKind().kind);
    source.request();
    const unpin = vi.spyOn(loader.resources, 'unpin');

    source.restart();
    source.restart();
    source.request();

    expect(unpin).toHaveBeenCalledWith(A_FILE);
    unsubscribe();
  });
});
