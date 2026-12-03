import { promises as fs } from 'node:fs';
import path from 'node:path';

// A package's `postbuild` runs this with the package as its working directory.
const pkgRoot = process.cwd();
const srcRoot = path.join(pkgRoot, 'src');
const distRoot = path.join(pkgRoot, 'dist');

async function walk(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const out = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await walk(full)));
    } else if (entry.isFile() && entry.name.endsWith('.module.css')) {
      out.push(full);
    }
  }
  return out;
}

// tsc emits no CSS, and the compiled .js keeps its `./Foo.module.css` imports.
const files = await walk(srcRoot).catch((error) => {
  throw new Error(`expected a package's src/ in the working directory, found none at ${srcRoot}: ${error}`);
});
let copied = 0;
for (const srcFile of files) {
  const rel = path.relative(srcRoot, srcFile);
  const destFile = path.join(distRoot, rel);
  await fs.mkdir(path.dirname(destFile), { recursive: true });
  // Write to a per-process sibling then rename: a rename is atomic on POSIX, so a build
  // that reads the dist while this copy runs never sees a truncated stylesheet, and two
  // concurrent package builds' `prebuild`s cannot take each other's temp file. The copy
  // removes its own temp again, so a failed copy leaves no `.css-copy-*` in the dist the
  // pack would carry; a hard kill can still leave one, and its build failed visibly.
  const tempFile = `${destFile}.css-copy-${process.pid}`;
  try {
    await fs.copyFile(srcFile, tempFile);
    await fs.rename(tempFile, destFile);
  } finally {
    await fs.rm(tempFile, { force: true });
  }
  copied += 1;
}

console.log(`Copied ${copied} CSS Module file${copied === 1 ? '' : 's'} to dist/`);
