import { mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { withoutHookRepository } from './hookEnvironment.mjs';

/**
 * The environment for a git command that must act on `dir` alone. The ceiling hides a repository
 * above `dir`, and a hook's `GIT_DIR` goes. With either, `git apply` skips every file and exits 0,
 * and `git init` makes no repository in `dir`. Git ignores a ceiling that is not an absolute path.
 */
export function gitEnvironmentFor(dir) {
  return { ...withoutHookRepository(), GIT_CEILING_DIRECTORIES: dirname(resolve(dir)) };
}

/** Git waits for ever on a connection that sends nothing, which would hold an install open. */
const STALL_SECONDS = '60';

/** Makes a repository in `dest` with `url` as its origin. Returns the function that runs git in it. */
function initRepository(url, ref, dest) {
  mkdirSync(dest, { recursive: true });
  const env = gitEnvironmentFor(dest);
  const git = (...args) => {
    try {
      execFileSync('git', ['-C', dest, ...args], { stdio: 'pipe', env });
    } catch (error) {
      throw new Error(`expected to fetch ${ref} from ${url}, got: ${error.message}`, { cause: error });
    }
  };
  git('init', '-q');
  git('remote', 'add', 'origin', url);
  git('config', 'http.lowSpeedLimit', '1');
  git('config', 'http.lowSpeedTime', STALL_SECONDS);
  return git;
}

function writeFetchedFiles(git, dest) {
  git('checkout', '-q', 'FETCH_HEAD');
  rmSync(join(dest, '.git'), { recursive: true, force: true });
}

/** Shallow-fetches one ref (branch, tag or commit) into `dest`, with no history and no .git. */
export function fetchShallow(url, ref, dest) {
  const git = initRepository(url, ref, dest);
  git('fetch', '-q', '--depth', '1', 'origin', ref);
  writeFetchedFiles(git, dest);
}

/** Fetches as `fetchShallow` does, and writes the files at `paths` alone. */
export function fetchShallowPaths(url, ref, dest, paths) {
  const git = initRepository(url, ref, dest);
  // Without its leading slash, a pattern matches the name in every folder.
  git('sparse-checkout', 'set', '--no-cone', ...paths.map((path) => `/${path}`));
  // The fetch brings no file text, and the checkout then asks for that of `paths` together.
  git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', ref);
  writeFetchedFiles(git, dest);
}
