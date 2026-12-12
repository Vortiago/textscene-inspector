import { describe, expect, it } from 'vitest';
import { ResourceLoader } from '../ResourceLoader';
import { busServing } from '../testing/servingFileBus';
import type { SceneResources } from '../../r3f/SceneResourcesContext';
import type { Read, ResourceKind } from './read';
import { namedKind, resourceFile, sceneTables, type Named } from './reading.testkit';

/** A host as the suite drives it, over the loader the suite hands it. */
export interface SnapshotHostHarness {
  /**
   * Starts a reader of `ref`, a property of a node in a scene with `scene`'s tables, or replaces
   * it, and runs it as the host runs its readers.
   */
  run(ref: string, scene: SceneResources, kind: ResourceKind<Named>): void;
  /** Every answer the reader gave, in the order the host ran it. */
  runs(): readonly Read<Named>[];
  pending(): number;
  /** Lets the loads and runs the host started finish. */
  settle(): Promise<void>;
}

const A_FILE = 'res://a.tres';
const B_FILE = 'res://b.tres';
const EXT_A = `[ext_resource type="Resource" path="${A_FILE}" id="1_a"]`;

/** A loader over `files`, with the paths the provider was asked for. */
function servedLoader(files: Record<string, string>) {
  const { bus, provider, loads } = busServing(files);
  const loader = new ResourceLoader(bus);
  loader.setProvider(provider);
  return { loader, requested: () => loads };
}

function nameOf(read: Read<Named> | undefined): string | null {
  return read?.status === 'loaded' ? read.value.name : null;
}

export function describeSnapshotHost(
  name: string,
  makeHost: (loader: ResourceLoader) => SnapshotHostHarness
) {
  describe(`${name} as a snapshot host`, () => {
    it('answers a SubResource loaded, with no request', async () => {
      const { loader, requested } = servedLoader({});
      const host = makeHost(loader);

      const scene = sceneTables('[sub_resource type="Resource" id="r"]\nresource_name = "inline"');

      host.run('SubResource("r")', scene, namedKind().kind);
      await host.settle();

      expect(host.runs().map(nameOf)).toEqual(['inline']);
      expect(requested()).toEqual([]);
    });

    it('answers an ExtResource pending, requests its file once, and runs once more to loaded', async () => {
      const { loader, requested } = servedLoader({ [A_FILE]: resourceFile('resource_name = "from a"') });
      const host = makeHost(loader);

      host.run('ExtResource("1_a")', sceneTables(EXT_A), namedKind().kind);
      await host.settle();

      expect(host.runs().map((read) => read.status)).toEqual(['pending', 'loaded']);
      expect(nameOf(host.runs().at(-1))).toBe('from a');
      expect(requested()).toEqual([A_FILE]);
    });

    it('runs nothing for the load of a file the reader did not read', async () => {
      const { loader } = servedLoader({ [B_FILE]: resourceFile('') });
      const host = makeHost(loader);
      host.run('SubResource("r")', sceneTables('[sub_resource type="Resource" id="r"]'), namedKind().kind);
      await host.settle();

      loader.resources.request(B_FILE);
      await host.settle();

      expect(host.runs()).toHaveLength(1);
    });

    it('answers missing-file for a failed file', async () => {
      const { loader } = servedLoader({});
      const host = makeHost(loader);

      host.run('ExtResource("1_a")', sceneTables(EXT_A), namedKind().kind);
      await host.settle();

      expect(host.runs().at(-1)).toMatchObject({ status: 'unavailable', reason: 'missing-file' });
    });

    it('answers unknown-id for an address the loaded file does not declare', async () => {
      const { loader } = servedLoader({ [A_FILE]: resourceFile('') });
      const host = makeHost(loader);
      const address = `${A_FILE}::gone`;
      const ext = `[ext_resource type="Resource" path="${address}" id="1_gone"]`;

      host.run('ExtResource("1_gone")', sceneTables(ext), namedKind().kind);
      await host.settle();

      expect(host.runs().at(-1)).toMatchObject({ status: 'unavailable', reason: 'unknown-id' });
    });

    it('requests the second file of a nested reference once the first arrives', async () => {
      const { loader, requested } = servedLoader({
        [A_FILE]: resourceFile(
          'next = ExtResource("1_b")',
          `[ext_resource type="Resource" path="${B_FILE}" id="1_b"]`
        ),
        [B_FILE]: resourceFile('resource_name = "from b"'),
      });
      const host = makeHost(loader);

      host.run('ExtResource("1_a")', sceneTables(EXT_A), namedKind().kind);
      await host.settle();

      const outer = host.runs().at(-1);
      expect(outer?.status === 'loaded' && nameOf(outer.value.next)).toBe('from b');
      expect(requested()).toEqual([A_FILE, B_FILE]);
    });

    it('counts a reload only in the view that reads the file, even on a shared loader', async () => {
      const { loader } = servedLoader({ [A_FILE]: resourceFile(''), [B_FILE]: resourceFile('') });
      const one = makeHost(loader);
      const two = makeHost(loader);
      const { kind } = namedKind();
      const scene = sceneTables(`${EXT_A}\n[ext_resource type="Resource" path="${B_FILE}" id="1_b"]`);
      one.run('ExtResource("1_a")', scene, kind);
      two.run('ExtResource("1_b")', scene, kind);
      await one.settle();
      loader.provideFile(A_FILE);
      expect(one.pending()).toBeGreaterThan(0);
      expect(two.pending()).toBe(0);
      await one.settle();
    });

    it('keeps the first load in one view independent of another view on the same loader', async () => {
      const { bus, provider } = busServing({ [A_FILE]: resourceFile('') }, [A_FILE]);
      const loader = new ResourceLoader(bus);
      loader.setProvider(provider);
      const one = makeHost(loader);
      const two = makeHost(loader);
      one.run('ExtResource("1_a")', sceneTables(EXT_A), namedKind().kind);
      two.run('SubResource("r")', sceneTables('[sub_resource type="Resource" id="r"]'), namedKind().kind);
      await one.settle();
      expect(one.pending()).toBeGreaterThan(0);
      expect(two.pending()).toBe(0);
    });

    it('ends the wait after a committed read drops a reloading file', async () => {
      const held: string[] = [];
      const { bus, provider } = busServing({ [A_FILE]: resourceFile('') }, held);
      const loader = new ResourceLoader(bus);
      loader.setProvider(provider);
      const host = makeHost(loader);
      const { kind } = namedKind();
      host.run('ExtResource("1_a")', sceneTables(EXT_A), kind);
      await host.settle();
      held.push(A_FILE);
      loader.provideFile(A_FILE);
      expect(host.pending()).toBeGreaterThan(0);
      host.run('SubResource("r")', sceneTables('[sub_resource type="Resource" id="r"]'), kind);
      await host.settle();
      expect(host.pending()).toBe(0);
    });

    it('includes a second view that starts reading a file during its first load', async () => {
      const { bus, provider } = busServing({ [A_FILE]: resourceFile('') }, [A_FILE]);
      const loader = new ResourceLoader(bus);
      loader.setProvider(provider);
      const one = makeHost(loader);
      const two = makeHost(loader);
      const { kind } = namedKind();
      const scene = sceneTables(EXT_A);
      one.run('ExtResource("1_a")', scene, kind);
      two.run('SubResource("r")', sceneTables('[sub_resource type="Resource" id="r"]'), kind);
      await one.settle();
      expect(two.pending()).toBe(0);
      two.run('ExtResource("1_a")', scene, kind);
      await two.settle();
      expect(two.pending()).toBeGreaterThan(0);
    });

    it('does not resume waiting if an abandoned file changes again', async () => {
      const { loader } = servedLoader({ [A_FILE]: resourceFile('') });
      const host = makeHost(loader);
      const { kind } = namedKind();
      host.run('ExtResource("1_a")', sceneTables(EXT_A), kind);
      await host.settle();
      host.run('SubResource("r")', sceneTables('[sub_resource type="Resource" id="r"]'), kind);
      await host.settle();
      loader.provideFile(A_FILE);
      expect(host.pending()).toBe(0);
    });

    it('counts the work of a view that joins a reload already in flight', async () => {
      const held: string[] = [];
      const { bus, provider } = busServing({ [A_FILE]: resourceFile('') }, held);
      const loader = new ResourceLoader(bus);
      loader.setProvider(provider);
      const one = makeHost(loader);
      const two = makeHost(loader);
      const { kind } = namedKind();
      const scene = sceneTables(EXT_A);
      one.run('ExtResource("1_a")', scene, kind);
      two.run('SubResource("r")', sceneTables('[sub_resource type="Resource" id="r"]'), kind);
      await one.settle();
      held.push(A_FILE);
      loader.provideFile(A_FILE);
      two.run('ExtResource("1_a")', scene, kind);
      await two.settle();
      expect(two.pending()).toBeGreaterThan(0);
    });

    it('counts a reload while drawing the old answer, even for two quick edits', async () => {
      const files = { [A_FILE]: resourceFile('resource_name = "old"') };
      const { loader } = servedLoader(files);
      const host = makeHost(loader);
      host.run('ExtResource("1_a")', sceneTables(EXT_A), namedKind().kind);
      await host.settle();
      expect(host.pending()).toBe(0);
      files[A_FILE] = resourceFile('resource_name = "first edit"');
      loader.provideFile(A_FILE);
      files[A_FILE] = resourceFile('resource_name = "last edit"');
      loader.provideFile(A_FILE);
      expect(nameOf(host.runs().at(-1))).toBe('old');
      expect(host.pending()).toBeGreaterThan(0);
      await host.settle();
      expect(nameOf(host.runs().at(-1))).toBe('last edit');
      expect(host.pending()).toBe(0);
    });

    it('keeps the last answer of a file that reloads for a reader that replaces the last one', async () => {
      const { loader } = servedLoader({ [A_FILE]: resourceFile('resource_name = "from a"') });
      const host = makeHost(loader);
      const { kind } = namedKind();
      host.run('ExtResource("1_a")', sceneTables(EXT_A), kind);
      await host.settle();

      loader.resources.clearCache(A_FILE);
      host.run('ExtResource("1_a")', sceneTables(EXT_A), kind);

      expect(nameOf(host.runs().at(-1))).toBe('from a');
    });

    it('answers the same value for a second parse of the scene with equal resource text', async () => {
      const { loader } = servedLoader({});
      const host = makeHost(loader);
      const { kind } = namedKind();
      const text = '[sub_resource type="Resource" id="r"]\nresource_name = "inline"';

      host.run('SubResource("r")', sceneTables(text), kind);
      await host.settle();
      host.run('SubResource("r")', sceneTables(text), kind);
      await host.settle();

      const [first, second] = host.runs();
      expect(second?.value).toBe(first?.value);
    });
  });
}
