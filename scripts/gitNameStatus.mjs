/** Every `change` an entry can carry, in the order a summary counts them. */
export const CHANGES = ['added', 'changed', 'removed'];

const CHANGE_OF_STATUS = { A: 'added', D: 'removed' };

/**
 * The `{ change, path }` of each entry: a type change or a rename is `changed`, and a rename adds `from`.
 *
 * @canonical Read `git diff --name-status` output
 */
export function changedEntries(nameStatus) {
  return nameStatus.split('\n').flatMap((line) => {
    const [status, path, renamedTo] = line.split('\t');
    if (!path) return [];
    const change = CHANGE_OF_STATUS[status] ?? 'changed';
    return [renamedTo ? { change, path: renamedTo, from: path } : { change, path }];
  });
}
