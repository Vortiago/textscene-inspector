import { sourceServer } from './sourceServer.mjs';

const server = await sourceServer();
try {
  const { lintFixtures } = await server.ssrLoadModule('/scripts/githooks/lintFixtures.mjs');
  process.exitCode = await lintFixtures(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await server.close();
}
