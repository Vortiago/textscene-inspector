/**
 * Starts, reaches and stops the `vite preview` server, and refuses to capture from one this
 * harness did not start.
 */

import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { once } from 'node:events';
import { onHarnessExit } from './onHarnessExit.mjs';
import { REPO_ROOT } from './paths.mjs';

/** @canonical Check for a free capture port without connecting to an existing server */
export function isPortFree(port) {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen({ port, host: '0.0.0.0', exclusive: true });
  });
}

/** Fixed ports used by external programs cannot move on collision. */
export async function assertPortFree(port, envVarName = 'VISUAL_PORT') {
  if (!(await isPortFree(port))) {
    console.error(
      `\n[preview] port ${port} is already in use by another process — refusing to capture ` +
        `against an unverified server (it may be a leftover preview from a previous run, or a ` +
        `concurrent worktree on this host also running a capture harness). Free the port, or ` +
        `set ${envVarName}=<free-port> to use a different one.\n`
    );
    process.exit(1);
  }
}

export function startPreview(port, ownerPath, strictPort = true) {
  // The child is the listening process on Windows and POSIX.
  const cwd = join(REPO_ROOT, 'apps/textscene-web');
  const proc = spawn(
    process.execPath,
    [
      '--import',
      new URL('./childBuildLock.mjs', import.meta.url).href,
      fileURLToPath(new URL('./serve.mjs', import.meta.url)),
      String(port),
      String(strictPort),
    ],
    {
      cwd,
      env: { ...process.env, TEXTSCENE_PREVIEW_LOCK_OWNER: ownerPath, TEXTSCENE_PREVIEW_SERVER: '1' },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      detached: true,
    }
  );
  reapPreviewGroupOnExit(proc);
  return proc;
}

export function reapPreviewGroupOnExit(proc) {
  // A synchronous exit cannot wait for Vite's graceful shutdown.
  const unregister = onHarnessExit((reason) =>
    killPreviewGroup(proc, reason === 'exit' ? 'SIGKILL' : 'SIGTERM')
  );
  proc.once('exit', unregister);
}

export async function killPreviewGroup(proc, signal = 'SIGTERM') {
  if (proc.exitCode !== null || proc.signalCode !== null) return;
  const stopped = once(proc, 'exit');
  try {
    process.kill(process.platform === 'win32' ? proc.pid : -proc.pid, signal);
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
  await stopped;
}

// Only the child can confirm that it claimed a socket. An HTTP probe can reach a foreign build.
export function waitForServer(proc, port, portEnvName, timeoutMs = 40000) {
  return new Promise((resolve, reject) => {
    const fail = (reason) => {
      cleanup();
      reject(new Error(`preview on port ${port} (${portEnvName}) failed: ${reason}`));
    };
    const timer = setTimeout(() => fail('startup timed out'), timeoutMs);
    function ready(message) {
      if (message.error) return fail(message.error);
      cleanup();
      resolve(message.baseUrl);
    }
    function cleanup() {
      clearTimeout(timer);
      proc.off('error', fail);
      proc.off('exit', fail);
      proc.off('message', ready);
    }
    proc.once('error', fail);
    proc.once('exit', fail);
    proc.once('message', ready);
  });
}
