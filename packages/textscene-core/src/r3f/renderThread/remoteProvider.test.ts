import { MessageChannel } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import type { ResourceProvider } from '../../resources/ResourceProvider';
import { createPortChannel, type PortChannel } from './portChannel';
import { providerReach, remoteProvider, serveProvider } from './remoteProvider';

const opened: PortChannel[] = [];
afterEach(() => opened.splice(0).forEach((channel) => channel.close()));

/** `hosted` served on one end of a channel, and the provider the other end reads it through. */
function across(hosted: ResourceProvider) {
  const { port1, port2 } = new MessageChannel();
  const host = createPortChannel(port1 as unknown as MessagePort);
  const worker = createPortChannel(port2 as unknown as MessagePort);
  opened.push(host, worker);
  const stopServing = serveProvider(host, hosted);
  return { provider: remoteProvider(worker, providerReach(hosted)), stopServing };
}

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
});
