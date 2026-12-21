import { preview } from 'vite';

// Pin IPv4 so a browser resolving localhost cannot reach a different listener.
const [, , port, strict] = process.argv;
try {
  const server = await preview({
    logLevel: 'error',
    preview: { host: '127.0.0.1', port: Number(port), strictPort: strict === 'true' },
  });
  process.send({ baseUrl: `http://127.0.0.1:${server.httpServer.address().port}` });
} catch (error) {
  process.send({ error: error.message });
  process.exitCode = 1;
}
