import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { text } from 'node:stream/consumers';
import { REPO_ROOT } from '../repoRoot.mjs';

/**
 * What one session writes. It starts in the repository root, where `/code-review` finds REVIEW.md.
 *
 * @param {{ command?: string, args: string[], prompt: string, limitMs: number }} session
 */
export async function answerOf({ command = 'claude', args, prompt, limitMs }) {
  const session = spawn(command, args, {
    cwd: REPO_ROOT,
    stdio: ['pipe', 'pipe', 'inherit'],
    timeout: limitMs,
  });
  // A session that ends early breaks the pipe of its prompt. Its exit code says why it ended.
  session.stdin.on('error', () => {});
  session.stdin.end(prompt);
  const [answer, [code]] = await Promise.all([text(session.stdout), once(session, 'close')]);
  if (session.killed) throw new Error(`claude passed its limit of ${limitMs / 1000} seconds`);
  if (code !== 0) throw new Error(`claude ended with ${code}: ${answer.slice(0, 300)}`);
  return answer;
}
