import { readFileSync } from 'node:fs';
import {
  VSCODE_VERSION_ENV,
  vscodeTestVersion,
} from '../../apps/textscene-vscode/src/test/integration/integrationLaunch.ts';

const retryableStatuses = new Set([408, 500, 502, 503, 504]);
const retryableCodes = new Set([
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
]);
const attemptDelaysMs = [0, 250, 500];
// A 15s deadline leaves room for three attempts and backoff within one minute of CI time.
const attemptTimeoutMs = 15_000;

function isTransient(error) {
  if (error?.name === 'TimeoutError') return true;
  if (!(error instanceof TypeError)) return false;
  const { cause } = error;
  return (
    retryableCodes.has(cause?.code) ||
    (cause instanceof AggregateError && cause.errors.some((failure) => retryableCodes.has(failure?.code)))
  );
}

async function stableReleases() {
  for (const [index, delay] of attemptDelaysMs.entries()) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const lastAttempt = index + 1 === attemptDelaysMs.length;
    let response;
    try {
      response = await fetch('https://update.code.visualstudio.com/api/releases/stable?released=true', {
        signal: AbortSignal.timeout(attemptTimeoutMs),
      });
      if (response.ok) return await response.json();
    } catch (error) {
      if (!isTransient(error)) throw error;
      if (lastAttempt) {
        throw new Error(`Could not resolve stable VS Code after ${attemptDelaysMs.length} attempts`, {
          cause: error,
        });
      }
      continue;
    }
    // The HTTP status decides the outcome even if discarding the unused body fails.
    await response.body?.cancel().catch(() => {});
    if (lastAttempt || !retryableStatuses.has(response.status)) {
      throw new Error(`Could not resolve stable VS Code: HTTP ${response.status}`);
    }
  }
}

export async function resolveVscodeTestCacheVersion(requested, enginesRange) {
  let version = vscodeTestVersion(requested, enginesRange);
  if (version === 'stable') {
    const releases = await stableReleases();
    version = Array.isArray(releases) ? releases[0] : undefined;
  }
  if (typeof version !== 'string' || /^\d+\.\d+\.\d+$/.exec(version)?.[0] !== version) {
    throw new Error(`Expected an exact VS Code version, got ${JSON.stringify(version)}`);
  }
  return version;
}

if (import.meta.main) {
  const manifest = JSON.parse(
    readFileSync(new URL('../../apps/textscene-vscode/package.json', import.meta.url), 'utf8')
  );
  console.log(await resolveVscodeTestCacheVersion(process.env[VSCODE_VERSION_ENV], manifest.engines.vscode));
}
