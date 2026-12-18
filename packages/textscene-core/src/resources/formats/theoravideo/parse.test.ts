import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fixturesDir } from '../../../parser/testing/parserKit';
import { nodeReference } from '../../reading/scopedReference';
import { sceneTables } from '../../reading/reading.testkit';
import { snapshotOver } from '../../reading/snapshot';
import { VIDEO_STREAM_PICTURE_SIZE } from './kind';
import { parseTheoraVideo } from './parse';
import './index';

function clipBuffer(name: string): ArrayBuffer {
  const bytes = readFileSync(resolve(fixturesDir(), 'video', name));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

/** The picture size a stream file reports, read as the Control solve reads a VideoStreamPlayer's stream. */
function pictureSizeOf(name: string) {
  const parsed = parseTheoraVideo(clipBuffer(name));
  const snapshot = snapshotOver({ getCached: () => parsed });
  return snapshot.read(nodeReference('res://clip.ogv', sceneTables('')), VIDEO_STREAM_PICTURE_SIZE);
}

describe('parseTheoraVideo', () => {
  it('reads a Theora clip as a VideoStreamTheora that states its picture size', () => {
    expect(pictureSizeOf('clip-64x48.ogv').value).toEqual({ x: 64, y: 48 });
  });

  it('reads a file with no Theora stream as a VideoStreamTheora with no picture size', () => {
    const read = pictureSizeOf('vorbis-only.ogv');

    expect(read).toMatchObject({ status: 'unavailable', reason: 'undecodable', value: null });
  });
});
