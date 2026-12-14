import { sourceServer } from '../sourceServer.mjs';

const SOURCES = '/packages/textscene-core/src/r3f/frameProfile/functionTimes/profileSources.ts';

/** @canonical Resolve zero-based DevTools call frames to the same sources as the editor. */
export async function profileLabels(urls, pageUrl) {
  const resources = [...new Set(urls.filter(Boolean))];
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
    return labelOf;
  } finally {
    await server.close();
  }
}
