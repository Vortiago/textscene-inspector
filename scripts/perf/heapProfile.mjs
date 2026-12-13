import { sourceServer } from '../sourceServer.mjs';

const SOURCES = '/packages/textscene-core/src/r3f/frameProfile/functionTimes/profileSources.ts';

// Each node reports its own estimated bytes. Its children account for the allocations of callees.
export function allocationSites(profile) {
  const sites = [];
  function visit({ callFrame, selfSize, children }) {
    if (selfSize > 0) sites.push({ callFrame, bytes: selfSize });
    for (const child of children) visit(child);
  }
  visit(profile.head);
  return sites;
}

export function allocationRows(sites, labelOf, frames) {
  const rows = new Map();
  let total = 0;
  for (const { callFrame, bytes } of sites) {
    const label = labelOf(callFrame);
    const key = JSON.stringify(label);
    const row = rows.get(key) ?? { ...label, bytes: 0 };
    row.bytes += bytes;
    rows.set(key, row);
    total += bytes;
  }
  return {
    bytes: total,
    bytesPerFrame: total / frames,
    sites: [...rows.values()]
      .sort((a, b) => b.bytes - a.bytes)
      .map((row) => ({ ...row, bytesPerFrame: row.bytes / frames })),
  };
}

export async function allocationReport(profile, frames, pageUrl) {
  const sites = allocationSites(profile);
  const resources = [...new Set(sites.map(({ callFrame }) => callFrame.url).filter(Boolean))];
  const server = await sourceServer();
  try {
    const { readSourceMaps, profileFrameLabel } = await server.ssrLoadModule(SOURCES);
    const maps = await readSourceMaps(resources, new URL(pageUrl));
    const labelOf = ({ functionName, url, lineNumber, columnNumber }) => {
      // DevTools positions start at zero. The panel reads one-based samples.
      const frame = {
        name: functionName,
        resourceId: url ? resources.indexOf(url) : undefined,
        line: lineNumber + 1,
        column: columnNumber + 1,
      };
      return profileFrameLabel(frame, resources, maps);
    };
    return { samples: profile.samples.length, ...allocationRows(sites, labelOf, frames) };
  } finally {
    await server.close();
  }
}
