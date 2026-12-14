/** @canonical Count known WebGL transfer payloads separately from unpriced calls. */
export function uploadBytes(uploads) {
  let knownBytes = 0;
  let largestBytes = 0;
  let unknownCalls = 0;
  for (const { bytes } of uploads) {
    if (bytes === null) unknownCalls++;
    else {
      knownBytes += bytes;
      largestBytes = Math.max(largestBytes, bytes);
    }
  }
  return { knownBytes, largestBytes, unknownCalls };
}
