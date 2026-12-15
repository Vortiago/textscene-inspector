import { readFileSync } from 'node:fs';
import {
  VSCODE_VERSION_ENV,
  vscodeTestVersion,
} from '../../apps/textscene-vscode/src/test/integration/integrationLaunch.ts';

const retryableStatuses = new Set([408, 429, 500, 502, 503, 504]);
const retryDelays = [250, 500];

async function stableReleases() {
  for (let attempt = 0; ; attempt++) {
    const delay = retryDelays[attempt];
    try {
      const response = await fetch('https://update.code.visualstudio.com/api/releases/stable?released=true', {
        signal: AbortSignal.timeout(15_000),
      });
      if (response.ok) return await response.json();
      await response.body?.cancel().catch(() => {});
      if (delay === undefined || !retryableStatuses.has(response.status)) {
        throw new Error(`Could not resolve stable VS Code: HTTP ${response.status}`);
      }
    } catch (error) {
      if (delay === undefined || !(error instanceof TypeError || error.name === 'TimeoutError')) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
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
