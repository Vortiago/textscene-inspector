import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { TMP } from './paths.mjs';

const FONT_DIR = `${TMP}/capture-fonts`;

/** The glyphs the previewer's chrome draws that a bare Linux host lacks: ⊞ and ⊟, and the 👁️ emoji. */
const FONTS = [
  {
    file: 'NotoSansMath-Regular.ttf',
    url: 'https://raw.githubusercontent.com/notofonts/notofonts.github.io/0e03236297f1d4827976821753e93efc2bce365a/fonts/NotoSansMath/hinted/ttf/NotoSansMath-Regular.ttf',
    sha256: 'd51afd5739c7ba6c44fcab35a88160e25dfb69a2d4ad0bd99533f8d894af1f96',
  },
  {
    file: 'NotoColorEmoji.ttf',
    url: 'https://raw.githubusercontent.com/googlefonts/noto-emoji/v2.047/fonts/NotoColorEmoji.ttf',
    sha256: '39ee3c587e10e89669b9ff32703261d10d5f9c4dd5ad147b6b5a1c5200591817',
  },
];

/** A fontconfig file that adds the pinned fonts, fetched once into `.tmp/`, to the system fonts. */
export async function captureFontConfig() {
  mkdirSync(FONT_DIR, { recursive: true });
  for (const font of FONTS) await ensureFont(font);
  const config = `${FONT_DIR}/fonts.conf`;
  writeFileSync(config, fontConfigText(FONT_DIR));
  return config;
}

async function ensureFont({ file, url, sha256 }) {
  const path = `${FONT_DIR}/${file}`;
  if (existsSync(path) && sha256Of(readFileSync(path)) === sha256) return;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`fetch ${url}: expected 200, got ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const found = sha256Of(bytes);
  if (found !== sha256) throw new Error(`${url}: expected sha256 ${sha256}, got ${found}`);
  writeFileSync(path, bytes);
}

const sha256Of = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function fontConfigText(fontDir) {
  return `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>
  <dir>${fontDir}</dir>
  <cachedir>${fontDir}/cache</cachedir>
</fontconfig>
`;
}
