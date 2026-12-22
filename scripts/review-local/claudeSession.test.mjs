import process from 'node:process';
import { describe, expect, it } from 'vitest';
import { answerOf } from './claudeSession.mjs';

/** A program in the place of `claude`. */
const sessionOf = (script, fields) =>
  answerOf({
    command: process.execPath,
    args: ['-e', script],
    prompt: 'review a.ts',
    limitMs: 60_000,
    ...fields,
  });

describe('answerOf', () => {
  it('gives what the session writes after it reads its prompt', async () => {
    await expect(sessionOf('process.stdin.pipe(process.stdout)')).resolves.toBe('review a.ts');
  });

  it('says how a session ended that reads no prompt, however large (edge case)', async () => {
    const prompt = 'a'.repeat(1_000_000);
    await expect(sessionOf('console.log("usage limit"); process.exitCode = 3', { prompt })).rejects.toThrow(
      'claude ended with 3: usage limit'
    );
  });

  it.each([
    ['its errors', { subtype: 'error_max_turns', usage: 'a'.repeat(400), errors: ['too many turns'] }],
    ['its result', { usage: 'a'.repeat(400), result: 'too many turns' }],
    ['the last message of a verbose one', [{ type: 'system' }, { type: 'result', result: 'too many turns' }]],
  ])('gives the reason of a failed session from %s, wherever its answer holds it', async (_, answer) => {
    const script = `console.log(${JSON.stringify(JSON.stringify(answer))}); process.exitCode = 1`;
    await expect(sessionOf(script)).rejects.toThrow('claude ended with 1: too many turns');
  });

  it('names the messages of a failed verbose session that holds no result', async () => {
    const script = `console.log('[{"type":"system"},{"type":"assistant"}]'); process.exitCode = 1`;
    await expect(sessionOf(script)).rejects.toThrow(
      'claude ended with 1: expected a message with the result, found system, assistant'
    );
  });

  it('says that a session passed its limit', async () => {
    await expect(sessionOf('setInterval(() => {}, 1000)', { limitMs: 100 })).rejects.toThrow(
      'claude passed its limit of 0.1 seconds'
    );
  });

  it.each([
    ['takes no signal to end', `process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)`],
    [
      'has a child that holds its output open',
      `require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10_000)'], { stdio: 'inherit' })`,
    ],
  ])('ends the wait for a session that %s', async (_, script) => {
    await expect(sessionOf(script, { limitMs: 300 })).rejects.toThrow('claude passed its limit');
  });

  it('names the signal that ended a session from outside', async () => {
    await expect(sessionOf(`process.kill(process.pid, 'SIGKILL')`)).rejects.toThrow(
      'claude ended with SIGKILL'
    );
  });

  it('says which program it needs when the command does not start', async () => {
    await expect(sessionOf('', { command: 'no-such-claude' })).rejects.toThrow(
      /^expected `claude` on the PATH.*ENOENT/
    );
  });
});
