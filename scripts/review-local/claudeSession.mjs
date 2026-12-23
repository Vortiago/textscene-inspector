import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { text } from 'node:stream/consumers';
import { REPO_ROOT } from '../repoRoot.mjs';

/** On Windows an npm install writes a script, and Node starts none without a shell. */
const NOT_FOUND = 'expected `claude` on the PATH, on Windows the `claude.exe` of the native install';

/** Why the session of a JSON answer failed: some answers hold a list of errors beside no result. */
export const failureReason = ({ result, errors, subtype }) => result || errors?.join(', ') || subtype;

/** With `verbose` on in a user's own settings, the answer is every message, and its result is the last. */
export function resultOf(answer) {
  if (!Array.isArray(answer)) return answer;
  const result = answer.findLast(({ type }) => type === 'result');
  if (result) return result;
  throw new Error(`expected a message with the result, found ${answer.map(({ type }) => type).join(', ')}`);
}

/** A session that fails before its review writes plain words, with the reason near their start. */
const PLAIN_REASON_CHARS = 300;

/** The reason stands behind the numbers of the session's use, so the start of an answer does not show it. */
function reasonIn(answer) {
  try {
    return failureReason(resultOf(JSON.parse(answer)));
  } catch (error) {
    return error instanceof SyntaxError ? answer.slice(0, PLAIN_REASON_CHARS) : error.message;
  }
}

/** What `session` writes. A child of it can hold its output open, so the limit also ends the wait. */
async function outputOf(session, limitMs) {
  const limit = AbortSignal.timeout(limitMs);
  try {
    const [answer, [code, signal]] = await Promise.all([
      text(session.stdout),
      once(session, 'close', { signal: limit }),
    ]);
    if (code !== 0) throw new Error(`claude ended with ${signal ?? code}: ${reasonIn(answer)}`);
    return answer;
  } catch (error) {
    if (limit.aborted)
      throw new Error(`claude passed its limit of ${limitMs / 1000} seconds`, { cause: error });
    if (error.code === 'ENOENT') throw new Error(`${NOT_FOUND}: ${error.message}`, { cause: error });
    throw error;
  } finally {
    session.kill('SIGKILL');
    session.stdout.destroy();
  }
}

/**
 * What one session writes. It starts in the repository root, where `/code-review` finds REVIEW.md.
 *
 * @param {{ command?: string, args: string[], prompt: string, limitMs: number }} session
 */
export async function answerOf({ command = 'claude', args, prompt, limitMs }) {
  const session = spawn(command, args, { cwd: REPO_ROOT, stdio: ['pipe', 'pipe', 'inherit'] });
  // A session that ends early breaks the pipe of its prompt. Its exit code says why it ended.
  session.stdin.on('error', () => {});
  session.stdin.end(prompt);
  return outputOf(session, limitMs);
}
