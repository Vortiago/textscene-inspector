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

const CLIP_ADDRESS = 'res://clip.ogv';

function clip() {
  const bytes = readFileSync(resolve(fixturesDir(), 'video', 'clip-64x48.ogv'));
  return parseTheoraVideo(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

describe('VIDEO_STREAM_PICTURE_SIZE', () => {
  it('reads the picture size of the clip a VideoStreamTheora names by its file', () => {
    const parsed = clip();
    const snapshot = snapshotOver({
      getCached: (address) => (address === CLIP_ADDRESS ? parsed : undefined),
    });
    const stream = sceneTables(
      `[sub_resource type="VideoStreamTheora" id="stream"]\nfile = "${CLIP_ADDRESS}"`
    );

    const read = snapshot.read(nodeReference('SubResource("stream")', stream), VIDEO_STREAM_PICTURE_SIZE);

    expect(read.value).toEqual({ x: 64, y: 48 });
  });

  it('declines a VideoStreamTheora that names no file', () => {
    const snapshot = snapshotOver({ getCached: () => undefined });
    const stream = sceneTables('[sub_resource type="VideoStreamTheora" id="stream"]');

    const read = snapshot.read(nodeReference('SubResource("stream")', stream), VIDEO_STREAM_PICTURE_SIZE);

    expect(read).toMatchObject({ status: 'unavailable', reason: 'undecodable' });
  });
});
