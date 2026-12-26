/** @canonical Read a canvas or viewport size in whole pixels from a command line option */
export function pixelSize(flag, value) {
  const match = /^(\d+)x(\d+)$/.exec(value);
  const width = Number(match?.[1]);
  const height = Number(match?.[2]);
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1)
    throw new Error(`${flag} needs WIDTHxHEIGHT in whole positive pixels`);
  return { width, height };
}
