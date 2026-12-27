import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { join } from 'node:path';

// main.cpp:4223-4229
export function stageParticleProbe(work) {
  return copyFile(join(import.meta.dirname, 'particleOrder.gd'), join(work, '__ref_bootstrap.gd'));
}

function canLink({ method, property, text = '' }) {
  return (
    Boolean(method) ||
    property === 'sub_emitter' ||
    property === 'script' ||
    /Resource\s*\(|(?:res|uid|user):\/\//.test(text)
  );
}

/** Ask Godot after import so it resolves UIDs without instantiating the scene. */
export function needsOrderedEmissions(runGodot, work, scene, { hostCalls, previews, inGame, writes }) {
  if (hostCalls.some(canLink)) return true;
  const mode = inGame ? 'game' : previews ? 'editor' : 'runtime';
  // The probe must never start a game's autoloads.
  if (mode === 'runtime' && writes.some(([key]) => /^autoload(?:_prepend)?\//.test(key))) return true;
  // Both output streams can be disabled by the project.
  const answer = join(work, `__ref_order_${randomUUID()}.txt`);
  const result = runGodot(['--headless', '--path', work, '--quit-after', '1', '--', scene, mode, answer], {
    display: false,
  });
  if (result.error) throw result.error;
  let value;
  if (existsSync(answer)) {
    value = readFileSync(answer, 'utf8');
    unlinkSync(answer);
  }
  if (result.status !== 0 || (value !== 'true' && value !== 'false')) {
    const reason = result.timedOut ? 'timed out' : result.wasKilled ? 'was killed' : `exit ${result.status}`;
    throw new Error(
      `Godot could not check sub-emitters in ${scene} (${reason})\n${result.stdout}\n${result.stderr}`
    );
  }
  // A failed helper can return false. Keep the reference drawable if an unrelated project script failed.
  return (
    value === 'true' || result.stdout.includes('SCRIPT ERROR:') || result.stderr.includes('SCRIPT ERROR:')
  );
}
