import { createReadStream } from 'node:fs';
import { opendir } from 'node:fs/promises';
import { extname, join } from 'node:path';

// A binary scene or native script can link emitters without spelling the property in a text scene.
const OPAQUE = new Set(['.scn', '.res', '.pck', '.gdextension', '.gdc', '.cs']);
const TEXT = new Set(['.tscn', '.tres', '.gd']);

// A packed mesh can occupy a single line much larger than the rest of the scene.
async function containsAny(path, markers) {
  const overlap = Math.max(...markers.map((word) => word.length)) - 1;
  let tail = '';
  for await (const chunk of createReadStream(path, { encoding: 'utf8' })) {
    const text = tail + chunk;
    if (markers.some((word) => text.includes(word))) return true;
    tail = text.slice(-overlap);
  }
  return false;
}

/** Check the staged project so that nested and inherited scenes count too. */
export async function needsOrderedEmissions(work, { hostCalls, previews, inGame }) {
  if (hostCalls.some(({ method, property }) => method || property === 'sub_emitter')) return true;
  const markers = ['sub_emitter'];
  // A script that can run on entry can create the link dynamically.
  if (!inGame) markers.push(previews ? '@tool' : 'GDScript');
  for await (const entry of await opendir(work, { recursive: true })) {
    if (!entry.isFile()) continue;
    const ext = extname(entry.name).toLowerCase();
    if (OPAQUE.has(ext)) return true;
    if (!previews && !inGame && ext === '.gd') return true;
    if (!TEXT.has(ext)) continue;
    if (await containsAny(join(entry.parentPath, entry.name), markers)) return true;
  }
  return false;
}
