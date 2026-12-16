import { readFile, realpath, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { fixtureFileUrl } from '../src/corpusRoot.ts';

// Vite's static middleware uses decodeURI, which keeps these delimiters escaped.
const reserved = new RegExp([...';,/?:@&=+$#'].map(encodeURIComponent).join('|'), 'i');

async function listedFiles(directory, listing) {
  const files = new Map();
  for (const [folder, names] of Object.entries(JSON.parse(await readFile(listing, 'utf8')))) {
    for (const name of names) {
      if (name.endsWith('/')) continue;
      const file = folder ? `${folder}/${name}` : name;
      const url = fixtureFileUrl(file);
      if (reserved.test(url)) files.set(url, join(directory, 'fixtures', file));
    }
  }
  return files;
}

// Share one read per generated listing, including among concurrent requests and misses.
function fixtureIndex(directory) {
  const listing = join(directory, 'fixtures-listing.json');
  let cached;
  return async (url) => {
    const { ino, mtimeNs, size } = await stat(listing, { bigint: true });
    const version = `${ino}:${mtimeNs}:${size}`;
    if (cached?.version !== version) {
      const files = listedFiles(directory, listing);
      cached = { version, files };
      files.catch(() => {
        if (cached?.files === files) cached = undefined;
      });
    }
    const canonical = url.replace(/%[a-f0-9]{2}/gi, (escape) => escape.toUpperCase());
    return (await cached.files).get(canonical);
  };
}

function serveMirror({ config, middlewares }, directory) {
  if (!config.publicDir) return;
  const base = config.rawBase.replace(/\/$/, '');
  const prefix = base + fixtureFileUrl('');
  const mirror = join(directory, 'fixtures');
  const lookup = fixtureIndex(directory);
  middlewares.use(async (req, res, next) => {
    if (!req.url.startsWith(prefix) || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
    const url = req.url.slice(base.length).split('?', 1)[0];
    if (!reserved.test(url)) return next();

    // Falling through on a miss could return a different file with a literal "%2B" in its name.
    const missing = () => res.writeHead(404).end();
    try {
      const file = await lookup(url);
      if (!file) return missing();
      const [root, target] = await Promise.all([realpath(mirror), realpath(file)]);
      if (!target.startsWith(root + sep)) return missing();
      const body = await readFile(target);
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      if (error.code === 'ENOENT') return missing();
      next(error);
    }
  });
}

/** @returns {import('vite').Plugin} */
export function fixtureMirror() {
  return {
    name: 'textscene-fixture-mirror',
    configureServer(server) {
      serveMirror(server, server.config.publicDir);
    },
    configurePreviewServer(server) {
      serveMirror(server, resolve(server.config.root, server.config.build.outDir));
    },
  };
}
