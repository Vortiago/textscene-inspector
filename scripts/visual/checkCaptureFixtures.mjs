import { sourceServer } from '../sourceServer.mjs';

/** @canonical Check stored fixture poses before a visual build in the target checkout */
export async function checkCaptureFixtures(scenes, repoRoot) {
  const server = await sourceServer();
  try {
    const { checkCaptureFixtureTransforms } = await server.ssrLoadModule(
      '/scripts/visual/fixtureTransforms.mjs'
    );
    checkCaptureFixtureTransforms(scenes, { repoRoot });
  } finally {
    await server.close();
  }
}
