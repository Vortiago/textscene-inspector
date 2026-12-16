import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveVscodeTestCacheVersion } from './vscodeTestCacheVersion.mjs';

const enginesRange = '^1.105.0';

function transportError(code) {
  return Object.assign(new Error(code), { code });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('resolveVscodeTestCacheVersion', () => {
  it.each([
    ['min', '1.105.0'],
    ['1.110.1', '1.110.1'],
  ])('resolves %s without a network request', async (requested, expected) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(resolveVscodeTestCacheVersion(requested, enginesRange)).resolves.toBe(expected);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('uses the latest released stable version', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json(['1.148.0', '1.147.1']));
    vi.stubGlobal('fetch', fetch);
    await expect(resolveVscodeTestCacheVersion('stable', enginesRange)).resolves.toBe('1.148.0');
    expect(fetch).toHaveBeenCalledWith(
      'https://update.code.visualstudio.com/api/releases/stable?released=true',
      { signal: expect.any(AbortSignal) }
    );
  });

  it('recovers from a connection timeout across multiple addresses', async () => {
    vi.useFakeTimers();
    const cause = new AggregateError([transportError('ETIMEDOUT'), transportError('ENETUNREACH')]);
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed', { cause }))
      .mockResolvedValueOnce(Response.json(['1.148.0']));
    vi.stubGlobal('fetch', fetch);
    const check = expect(resolveVscodeTestCacheVersion(undefined, enginesRange)).resolves.toBe('1.148.0');
    await vi.runAllTimersAsync();
    await check;
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('backs off and sets a fresh deadline for each attempt', async () => {
    vi.useFakeTimers();
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
      .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
      .mockResolvedValueOnce(Response.json(['1.148.0']));
    vi.stubGlobal('fetch', fetch);
    const result = resolveVscodeTestCacheVersion('stable', enginesRange);
    await vi.advanceTimersByTimeAsync(249);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(499);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBe('1.148.0');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(timeout.mock.calls).toEqual([[15_000], [15_000], [15_000]]);
    expect(new Set(fetch.mock.calls.map(([, options]) => options.signal)).size).toBe(3);
  });

  it.each([408, 500, 502, 503, 504])('recovers after HTTP %i', async (status) => {
    vi.useFakeTimers();
    const response = new Response('busy', { status });
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce(Response.json(['1.148.0']));
    vi.stubGlobal('fetch', fetch);
    const result = resolveVscodeTestCacheVersion('stable', enginesRange);
    await vi.runAllTimersAsync();
    await expect(result).resolves.toBe('1.148.0');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(response.bodyUsed).toBe(true);
  });

  it('reports the final HTTP status after three attempts', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValue(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    const check = expect(resolveVscodeTestCacheVersion('stable', enginesRange)).rejects.toThrow('HTTP 503');
    await vi.runAllTimersAsync();
    await check;
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it.each([
    'ETIMEDOUT',
    'ENETUNREACH',
    'EHOSTUNREACH',
    'EAI_AGAIN',
    'ECONNRESET',
    'ECONNREFUSED',
    'EPIPE',
    'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_HEADERS_TIMEOUT',
    'UND_ERR_BODY_TIMEOUT',
    'UND_ERR_SOCKET',
  ])('retries a fetch failure caused by %s', async (code) => {
    vi.useFakeTimers();
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed', { cause: transportError(code) }))
      .mockResolvedValueOnce(Response.json(['1.148.0']));
    vi.stubGlobal('fetch', fetch);
    const check = expect(resolveVscodeTestCacheVersion('stable', enginesRange)).resolves.toBe('1.148.0');
    await vi.runAllTimersAsync();
    await check;
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['timed out', new DOMException('timeout', 'TimeoutError')],
    ['terminated', new TypeError('terminated', { cause: transportError('UND_ERR_SOCKET') })],
  ])('retries a %s response body', async (_, error) => {
    vi.useFakeTimers();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: vi.fn().mockRejectedValue(error) })
      .mockResolvedValueOnce(Response.json(['1.148.0']));
    vi.stubGlobal('fetch', fetch);
    const check = expect(resolveVscodeTestCacheVersion('stable', enginesRange)).resolves.toBe('1.148.0');
    await vi.runAllTimersAsync();
    await check;
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['invalid URL', new TypeError('Invalid URL')],
    ['unknown cause', new TypeError('fetch failed')],
    ['permanent DNS failure', new TypeError('fetch failed', { cause: transportError('ENOTFOUND') })],
    ['expired certificate', new TypeError('fetch failed', { cause: transportError('CERT_HAS_EXPIRED') })],
  ])('fails immediately on %s', async (_, error) => {
    vi.useFakeTimers();
    const fetch = vi.fn().mockRejectedValue(error);
    vi.stubGlobal('fetch', fetch);
    const check = expect(resolveVscodeTestCacheVersion('stable', enginesRange)).rejects.toBe(error);
    await vi.runAllTimersAsync();
    await check;
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('adds lookup context and preserves the final network error after three attempts', async () => {
    vi.useFakeTimers();
    const error = new TypeError('fetch failed', { cause: transportError('ENETUNREACH') });
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
      .mockRejectedValue(error);
    vi.stubGlobal('fetch', fetch);
    const result = resolveVscodeTestCacheVersion('stable', enginesRange).catch((failure) => failure);
    await vi.runAllTimersAsync();
    const failure = await result;
    expect(failure.message).toContain('Could not resolve stable VS Code after 3 attempts');
    expect(failure.cause).toBe(error);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it.each([400, 403, 404, 429, 501])('fails immediately on HTTP %i', async (status) => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status }));
    vi.stubGlobal('fetch', fetch);
    await expect(resolveVscodeTestCacheVersion('stable', enginesRange)).rejects.toThrow('HTTP ' + status);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('retains the HTTP status when discarding the body fails', async () => {
    const body = { cancel: vi.fn().mockRejectedValue(new Error('closed')) };
    const fetch = vi.fn().mockResolvedValue({ ok: false, status: 403, body });
    vi.stubGlobal('fetch', fetch);
    await expect(resolveVscodeTestCacheVersion('stable', enginesRange)).rejects.toThrow('HTTP 403');
    expect(body.cancel).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('fails immediately on malformed JSON', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('['));
    vi.stubGlobal('fetch', fetch);
    await expect(resolveVscodeTestCacheVersion('stable', enginesRange)).rejects.toThrow(SyntaxError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([
    { releases: [] },
    { releases: ['1.148.0\n'] },
    { releases: ['1.148.0\nOTHER_OUTPUT=value'] },
    { releases: { version: '1.148.0' } },
  ])('rejects an invalid stable release response $releases', async ({ releases }) => {
    const fetch = vi.fn().mockResolvedValue(Response.json(releases));
    vi.stubGlobal('fetch', fetch);
    await expect(resolveVscodeTestCacheVersion('stable', enginesRange)).rejects.toThrow(
      'Expected an exact VS Code version'
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
