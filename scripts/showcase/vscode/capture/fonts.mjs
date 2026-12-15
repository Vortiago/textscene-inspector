import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { fetchBytes, sha256 } from '../../../godot-templates/templateDownload.mjs';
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
  await Promise.all(FONTS.map(ensureFont));
  const config = `${FONT_DIR}/fonts.conf`;
  writeFileSync(config, fontConfigText(FONT_DIR));
  return config;
}

async function ensureFont(font) {
  const path = `${FONT_DIR}/${font.file}`;
  if (existsSync(path) && sha256(readFileSync(path)) === font.sha256) return;
  writeFileSync(path, checkedFont(await fetchBytes(font.url), font));
}

/** The fetched bytes of `font`. Throws, naming both sums, when they are not the pinned file. */
export function checkedFont(bytes, { url, sha256: expected }) {
  const found = sha256(bytes);
  if (found !== expected) throw new Error(`${url}: expected sha256 ${expected}, got ${found}`);
  return bytes;
}

export function fontConfigText(fontDir) {
  const dir = escapeXml(fontDir);
  return `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>
  <dir>${dir}</dir>
  <cachedir>${dir}/cache</cachedir>
</fontconfig>
`;
}

const XML_ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeXml = (text) => text.replace(/[&<>"]/g, (c) => XML_ENTITIES[c]);
