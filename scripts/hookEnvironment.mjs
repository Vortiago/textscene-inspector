import process from 'node:process';

/** Git reads these in place of the repository it would find from the directory. */
const HOOK_REPOSITORY_VARIABLES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE'];

/** @canonical The environment of a command without the repository that git sets for a hook */
export function withoutHookRepository(environment = process.env) {
  const kept = { ...environment };
  for (const name of HOOK_REPOSITORY_VARIABLES) delete kept[name];
  return kept;
}
