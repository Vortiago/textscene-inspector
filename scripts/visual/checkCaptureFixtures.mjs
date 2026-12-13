import { sourceServer } from '../sourceServer.mjs';

/** @canonical Check stored fixture poses before a visual build in the target checkout */
export async function checkCaptureFixtures(scenes, repoRoot) {
  const server = await sourceServer();
  try {
    const { checkFixtureTransforms } = await server.ssrLoadModule('/scripts/visual/fixtureTransforms.mjs');
    checkFixtureTransforms(scenes, undefined, { repoRoot });
  } finally {
    await server.close();
  }
}
