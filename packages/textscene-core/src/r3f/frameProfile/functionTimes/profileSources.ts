import { originalPositionOf, type SourceMap } from './sourceMap.js';

export type ProfileFrame = { name: string; resourceId?: number; line?: number; column?: number };

export interface FrameLabel {
  name: string;
  source: string;
}

/** @canonical Name a sampled function and its source from a one-based profile frame */
export function profileFrameLabel(
  frame: ProfileFrame,
  resources: readonly string[],
  sourceMaps: ReadonlyMap<string, SourceMap>
): FrameLabel {
  const script = frame.resourceId === undefined ? undefined : resources[frame.resourceId];
  if (script === undefined || frame.line === undefined || frame.column === undefined) {
    return { name: nameOrAnonymous(frame.name), source: 'browser' };
  }
  const map = sourceMaps.get(script);
  // The profiler counts lines and columns from 1, a source map from 0.
  const original = map && originalPositionOf(map, frame.line - 1, frame.column - 1);
  if (!original) {
    return {
      name: nameOrAnonymous(frame.name),
      source: `${fileNameOf(script)}:${frame.line}:${frame.column}`,
    };
  }
  // An anonymous function's start maps to whatever name comes first in it, such as a parameter's.
  return {
    name: frame.name ? (original.name ?? frame.name) : nameOrAnonymous(frame.name),
    source: `${repoPathOf(original.source)}:${original.line + 1}`,
  };
}

function nameOrAnonymous(name: string): string {
  return name || '(anonymous)';
}

function fileNameOf(url: string): string {
  return url.slice(url.lastIndexOf('/') + 1);
}

/** A source path as a package path: a dependency's after its store's folders, a workspace's as named. */
function repoPathOf(source: string): string {
  const dependency = source.lastIndexOf('node_modules/');
  if (dependency >= 0) return source.slice(dependency + 'node_modules/'.length);
  return /^(?:\.\.\/)*(?:packages\/textscene-|apps\/textscene-)?(.*)$/.exec(source)![1]!;
}

/** @canonical Read the source maps of a profile's own built scripts */
export async function readSourceMaps(
  scripts: readonly string[],
  page: Pick<Location, 'href' | 'origin'> | undefined = globalThis.location
): Promise<Map<string, SourceMap>> {
  const maps = new Map<string, SourceMap>();
  if (!page) return maps;
  await Promise.all(
    scripts.map(async (script) => {
      const mapUrl = mapUrlOf(script, page);
      const map = mapUrl && (await readSourceMap(mapUrl));
      if (map) maps.set(script, map);
    })
  );
  return maps;
}

/** The map beside a built script of the page's own site, or null for a page, a module or another site. */
function mapUrlOf(script: string, page: Pick<Location, 'href' | 'origin'>): string | null {
  if (!URL.canParse(script, page.href)) return null;
  const url = new URL(script, page.href);
  const isOwnBuiltScript = url.origin === page.origin && url.pathname.endsWith('.js');
  return isOwnBuiltScript ? `${url.origin}${url.pathname}.map` : null;
}

async function readSourceMap(mapUrl: string): Promise<SourceMap | null> {
  try {
    const response = await fetch(mapUrl);
    return response.ok ? sourceMapOf(await response.json()) : null;
  } catch {
    // A script without a map keeps the minified name and the built file's line and column.
    return null;
  }
}

/** `json` as a source map, or null for JSON that is not one, such as a site's page for a missing file. */
function sourceMapOf(json: unknown): SourceMap | null {
  const map = json as Partial<SourceMap> | null;
  const isSourceMap =
    typeof map?.mappings === 'string' && Array.isArray(map.sources) && Array.isArray(map.names);
  return isSourceMap ? (map as SourceMap) : null;
}
