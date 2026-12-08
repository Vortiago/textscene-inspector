export function ddsFile(
  caps = 0,
  depth = 0,
  dx10?: readonly [dimension: number, flags: number, layers: number],
  width = 1
): ArrayBuffer {
  const layers = (caps & 0x200 ? 6 : Math.max(1, depth)) * (dx10?.[2] ?? 1);
  const start = dx10 ? 148 : 128;
  const bytes = new ArrayBuffer(start + layers * width * width * 4);
  const header = new DataView(bytes);
  const words = [
    0x20534444,
    124,
    0x100f | (depth ? 0x800000 : 0),
    width,
    width,
    width * 4,
    depth,
    0,
    ...Array<number>(11).fill(0),
    ...(dx10 ? [32, 4, 0x30315844, 0, 0, 0, 0, 0] : [32, 0x41, 0, 32, 0xff, 0xff00, 0xff0000, 0xff000000]),
    0x1000 | (layers > 1 ? 8 : 0),
    caps,
    0,
    0,
    0,
  ];
  if (dx10) words.push(28, ...dx10, 0);
  words.forEach((word, index) => header.setUint32(index * 4, word, true));
  new Uint8Array(bytes, start).fill(255);
  return bytes;
}
