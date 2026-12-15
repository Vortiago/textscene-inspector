import { createHash } from 'node:crypto';

/**
 * The hex SHA-256 of `bytes`.
 *
 * @canonical Check a downloaded file against a pinned sum
 */
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * The bytes at `url`. Throws, naming the status, on a response that is not OK.
 *
 * @canonical Download a file into memory
 */
export async function fetchBytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`expected ${url} to answer 200, got ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}
