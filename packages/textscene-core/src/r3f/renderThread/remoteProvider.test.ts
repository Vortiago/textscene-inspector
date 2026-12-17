import { describe, expect, it, vi } from 'vitest';
import type { ResourceProvider } from '../../resources/ResourceProvider';
import { channelPair } from './portChannel.testkit';
import type { RemoteProviderProtocol } from './remoteProvider';
import { pageMessageCounter, workerMessageCounter } from './messageCounter';
import { providerReach, remoteProvider, serveProvider } from './remoteProvider';

/** `hosted` served on one end of a channel, and the provider the other end reads it through. */
function across(hosted: ResourceProvider) {
  const { page: host, worker } = channelPair<RemoteProviderProtocol>();
  const stopServing = serveProvider(host, hosted);
  return { provider: remoteProvider(worker, providerReach(hosted)).provider, stopServing };
}

const NO_REACH = {
  canStamp: false,
  canListFiles: false,
  canListDirectory: false,
  canWatch: false,
  resolvesDeclaredPaths: false,
};

const files: Record<string, string | ArrayBuffer> = {
  'res://a.tres': '[gd_resource type="Resource" format=3]',
  'res://b.png': new Uint8Array([1, 2, 3]).buffer,
};

describe('remoteProvider', () => {
  it('reads a text file through the host', async () => {
    const { provider } = across({ loadResource: async (path) => files[path] ?? null });
    expect(await provider.loadResource('res://a.tres')).toBe(files['res://a.tres']);
  });

  it('reads a binary file through the host', async () => {
    const { provider } = across({ loadResource: async (path) => files[path] ?? null });
    const bytes = await provider.loadResource('res://b.png');
    expect([...new Uint8Array(bytes as ArrayBuffer)]).toEqual([1, 2, 3]);
  });

  it('passes the type and the byte cap to the host', async () => {
    const asked: unknown[] = [];
    const { provider } = across({
      loadResource: async (...args) => {
        asked.push(args);
        return null;
      },
    });
    await provider.loadResource('res://c.glb', 'PackedScene', 12);
    expect(asked).toEqual([['res://c.glb', 'PackedScene', 12]]);
  });

  it('lists no files where the host lists none', () => {
    const { provider } = across({ loadResource: async () => null });
    expect(provider.listFiles).toBeUndefined();
  });

  it('lists the files the host lists', async () => {
    const { provider } = across({
      loadResource: async () => null,
      listFiles: async () => ['res://x.gdextension'],
    });
    expect(await provider.listFiles!('gdextension')).toEqual(['res://x.gdextension']);
  });

  it('tells a watcher each path the host reports changed', async () => {
    let report: (path: string) => void = () => {};
    const { provider } = across({
      loadResource: async () => null,
      watch: (listener) => {
        report = listener;
        return () => {};
      },
    });
    const heard = new Promise((resolve) => provider.watch!(resolve));
    await Promise.resolve();
    report('res://a.tres');
    expect(await heard).toBe('res://a.tres');
  });

  it('stops watching the host when serving stops', () => {
    let isWatching = false;
    const { stopServing } = across({
      loadResource: async () => null,
      watch: () => {
        isWatching = true;
        return () => (isWatching = false);
      },
    });
    stopServing();
    expect(isWatching).toBe(false);
  });

  it('resolves a declared path with the worker’s resolver where the page’s provider resolves one', () => {
    const { page: host, worker } = channelPair<RemoteProviderProtocol>();
    const hosted: ResourceProvider = { loadResource: async () => null, resolveDeclaredPath: () => 'page' };
    serveProvider(host, hosted);

    const { provider } = remoteProvider(
      worker,
      providerReach(hosted),
      (file, relative) => `${file}|${relative}`
    );

    expect(provider.resolveDeclaredPath!('res://a.tscn', 'b.png')).toBe('res://a.tscn|b.png');
  });

  it('resolves no declared path where the page’s provider resolves none', () => {
    const { provider } = across({ loadResource: async () => null });

    expect(provider.resolveDeclaredPath).toBeUndefined();
  });

  it('refuses a page provider that resolves declared paths when the worker has no resolver', () => {
    const { worker } = channelPair<RemoteProviderProtocol>();
    const reach = providerReach({ loadResource: async () => null, resolveDeclaredPath: () => '' });

    expect(() => remoteProvider(worker, reach)).toThrow(
      'expected the worker to resolve declared paths as the page does, got no resolver'
    );
  });

  it('counts each file change the page forwards, after the worker’s watchers heard it', async () => {
    let notify: (path: string) => void = () => {};
    const order: string[] = [];
    const { page: host, worker } = channelPair<RemoteProviderProtocol>({
      page: pageMessageCounter({ commandSent: () => order.push('page counts'), viewChangeSent: () => {} }),
      worker: workerMessageCounter(() => order.push('worker counts')),
    });
    serveProvider(host, {
      loadResource: async () => null,
      watch: (listener) => {
        notify = listener;
        return () => {};
      },
    });
    const { provider } = remoteProvider(worker, { ...NO_REACH, canWatch: true });
    provider.watch!((path) => order.push(`watcher heard ${path}`));

    notify('res://shader.gdshader');

    await vi.waitFor(() =>
      expect(order).toEqual(['page counts', 'watcher heard res://shader.gdshader', 'worker counts'])
    );
  });

  it('hears the file changes of the next provider once the first stops', async () => {
    let notify: (path: string) => void = () => {};
    const { page: host, worker } = channelPair<RemoteProviderProtocol>();
    serveProvider(host, {
      loadResource: async () => null,
      watch: (listener) => {
        notify = listener;
        return () => {};
      },
    });
    remoteProvider(worker, { ...NO_REACH, canWatch: true }).stop();
    const { provider } = remoteProvider(worker, { ...NO_REACH, canWatch: true });
    const heard = new Promise((resolve) => provider.watch!(resolve));

    notify('res://shader.gdshader');

    expect(await heard).toBe('res://shader.gdshader');
  });
});
