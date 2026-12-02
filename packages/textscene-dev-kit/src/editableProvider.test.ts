import { describe, expect, it, vi } from 'vitest';
import { EditableProvider } from './editableProvider';

describe('EditableProvider', () => {
  it('serves the file a test wrote', async () => {
    const provider = new EditableProvider();
    provider.write('res://a.tscn', 'text');

    expect(await provider.loadResource('res://a.tscn')).toBe('text');
  });

  it('answers null for a file it never held or removed', async () => {
    const provider = new EditableProvider();
    provider.write('res://a.tscn', 'text');
    provider.remove('res://a.tscn');

    expect(await provider.loadResource('res://a.tscn')).toBeNull();
    expect(await provider.loadResource('res://b.tscn')).toBeNull();
  });

  it('tells each watcher of a change until it stops watching', () => {
    const provider = new EditableProvider();
    const heard = vi.fn();
    const stop = provider.watch(heard);
    provider.changed('res://a.tscn');
    stop();
    provider.changed('res://a.tscn');

    expect(heard).toHaveBeenCalledTimes(1);
    expect(provider.watcherCount()).toBe(0);
  });

  it('holds a read until release, and answers the file as it was when the read began (edge case)', async () => {
    const provider = new EditableProvider();
    provider.write('res://a.tscn', 'before');
    provider.hold('res://a.tscn');
    const read = provider.loadResource('res://a.tscn');
    provider.write('res://a.tscn', 'after');
    provider.release('res://a.tscn');

    expect(await read).toBe('before');
  });
});
