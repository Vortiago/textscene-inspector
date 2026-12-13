import { sourceServer } from './sourceServer.mjs';

const server = await sourceServer();
try {
  const { lintFixtures } = await server.ssrLoadModule('/scripts/githooks/lintFixtures.mjs');
  process.exitCode = await lintFixtures(process.argv.slice(2));
} finally {
  await server.close();
}
