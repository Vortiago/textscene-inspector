import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchBytes, sha256 } from './download.mjs';

describe('sha256', () => {
  it('gives the hex digest of the bytes', () => {
    expect(sha256(Buffer.from('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });

  it('gives the digest of nothing for empty bytes', () => {
    expect(sha256(Buffer.alloc(0))).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
});

describe('fetchBytes', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('returns the body as a Buffer', async () => {
    vi.stubGlobal('fetch', async () => new Response('font'));
    expect((await fetchBytes('https://x/f.ttf')).toString()).toBe('font');
  });

  it('throws, naming the URL and the status, on a response that is not OK', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await expect(fetchBytes('https://x/f.ttf')).rejects.toThrow(
      'expected https://x/f.ttf to answer 200, got 404'
    );
  });

  it('returns empty bytes for an empty body', async () => {
    vi.stubGlobal('fetch', async () => new Response(''));
    expect((await fetchBytes('https://x/f.ttf')).length).toBe(0);
  });
});
