import { sourceServer } from '../sourceServer.mjs';

const SOURCES = '/packages/textscene-core/src/r3f/frameProfile/functionTimes/profileSources.ts';

// Each node reports its own estimated bytes. Its children account for the allocations of callees.
export async function allocationReport(profile, frames, pageUrl) {
  const sites = [];
  const scripts = new Set();
  function visit({ callFrame, selfSize, children }) {
    if (selfSize > 0) {
      if (callFrame.url) scripts.add(callFrame.url);
      sites.push({ callFrame, bytes: selfSize });
    }
    for (const child of children) visit(child);
  }
  visit(profile.head);
  const resources = [...scripts];
  const server = await sourceServer();
  try {
    const { readSourceMaps, profileFrameLabel } = await server.ssrLoadModule(SOURCES);
    const maps = await readSourceMaps(resources, new URL(pageUrl));
    const rows = new Map();
    let total = 0;
    for (const { callFrame, bytes } of sites) {
      const { functionName, url, lineNumber, columnNumber } = callFrame;
      // DevTools positions start at zero. The panel reads one-based samples.
      const frame = {
        name: functionName,
        resourceId: url ? resources.indexOf(url) : undefined,
        line: lineNumber + 1,
        column: columnNumber + 1,
      };
      const label = profileFrameLabel(frame, resources, maps);
      const key = JSON.stringify(label);
      const row = rows.get(key) ?? { ...label, bytes: 0 };
      row.bytes += bytes;
      rows.set(key, row);
      total += bytes;
    }
    return {
      samples: profile.samples.length,
      bytes: total,
      bytesPerFrame: total / frames,
      sites: [...rows.values()]
        .sort((a, b) => b.bytes - a.bytes)
        .map((row) => ({ ...row, bytesPerFrame: row.bytes / frames })),
    };
  } finally {
    await server.close();
  }
}
