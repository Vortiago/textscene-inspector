import { describe, expect, it } from 'vitest';
import { parseTresFile } from '../../../parser/parsedResource';
import { nodeReference } from '../../reading/scopedReference';
import { sceneTables } from '../../reading/reading.testkit';
import { snapshotOver } from '../../reading/snapshot';
import { extResourceTexture2DSize, inlineTexture2DSize } from '../../texture2DSize';
import { KNOWN_TEXTURE_2D_SIZE } from './sizeAtLoad';

const late = '[ext_resource type="GradientTexture2D" path="res://late.tres" id="late"]';
const frame = '[sub_resource type="GradientTexture2D" id="still"]\nwidth = 19\nheight = 23';
const writes =
  'frames = 2\ncurrent_frame = 1\nframe_0/texture = ExtResource("late")\nframe_1/texture = SubResource("still")';
const movie = '[sub_resource type="AnimatedTexture" id="movie"]\n' + writes;
const wrap = '[sub_resource type="AtlasTexture" id="wrap"]\natlas = SubResource("movie")';
const known = { x: 19, y: 23 };

describe('AnimatedTexture size at load', () => {
  it('reads an inline or standalone start frame within its own file', () => {
    const tables = sceneTables([late, frame, movie, wrap].join('\n\n'));
    expect(inlineTexture2DSize('SubResource("wrap")', tables.internalResources)).toEqual(known);
    const saved = parseTresFile(
      '[gd_resource type="AnimatedTexture" format=3]\n' + late + '\n' + frame + '\n[resource]\n' + writes
    );
    expect(extResourceTexture2DSize(saved)).toEqual(known);
  });

  it('reads a nested start frame while an unused external frame is pending', () => {
    const files = snapshotOver({ getCached: () => undefined });
    const tables = sceneTables([late, frame, movie, wrap].join('\n\n'));
    const read = files.read(nodeReference('SubResource("wrap")', tables), KNOWN_TEXTURE_2D_SIZE);
    expect(read.value).toEqual(known);
  });

  it('distinguishes an empty start frame from one whose file is pending', () => {
    const files = snapshotOver({ getCached: () => undefined });
    const read = (body: string) =>
      files.read(
        nodeReference(
          'SubResource("movie")',
          sceneTables(late + '\n[sub_resource type="AnimatedTexture" id="movie"]\n' + body)
        ),
        KNOWN_TEXTURE_2D_SIZE
      );
    expect(read('').value).toEqual({ x: 1, y: 1 });
    expect(read('frame_0/texture = ExtResource("late")').status).toBe('pending');
  });
});
