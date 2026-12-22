import { fileURLToPath } from 'node:url';
import { normalizePath } from 'vite';

const COUNTED = '?counted-exports';
const RECORDER = normalizePath(fileURLToPath(new URL('countedExport.mjs', import.meta.url)));

const withoutQuery = (id) => id.replace(/\?.*$/, '');

/** A module that re-exports `file` with each name of `exports` counted. */
function countedModule(file, { path, names }) {
  const counted = names.map(
    (name, index) =>
      `const counted${index} = countedExport(${JSON.stringify(`${path}#${name}`)}, real[${JSON.stringify(name)}]);\n` +
      `export { counted${index} as ${name} };`
  );
  return [
    `import { countedExport } from ${JSON.stringify(RECORDER)};`,
    `import * as real from ${JSON.stringify(file)};`,
    `export * from ${JSON.stringify(file)};`,
    // `export *` leaves out the default export, which a test may import beside a counted name.
    ...(names.includes('default') ? [] : ["export default 'default' in real ? real.default : undefined;"]),
    ...counted,
  ].join('\n');
}

const isTestOfAny = (modules, file) => modules.values().some(({ tests }) => tests.has(file));

/** Counts the exports of each module for its own tests alone: a mock of it in another test stays whole. */
export const countedExportsPlugin = (modules) => ({
  name: 'counted-exports',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    const testFile = importer && withoutQuery(importer);
    if (!testFile || !isTestOfAny(modules, testFile)) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved && modules.get(resolved.id)?.tests.has(testFile) ? resolved.id + COUNTED : null;
  },
  load(id) {
    if (!id.endsWith(COUNTED)) return null;
    const file = withoutQuery(id);
    return countedModule(file, modules.get(file));
  },
});
