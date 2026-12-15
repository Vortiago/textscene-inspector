import { execFileSync } from 'node:child_process';

// The README shows a GIF at most this wide, and a wider one only adds bytes.
const GIF_WIDTH = 960;

/** One palette for every frame, so the colours hold still from frame to frame. */
export function writeGif(frameDir, gif, framesPerSecond) {
  const filter = `scale=${GIF_WIDTH}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=sierra2_4a`;
  try {
    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-framerate',
      String(framesPerSecond),
      '-i',
      `${frameDir}/%03d.png`,
      '-vf',
      filter,
      '-loop',
      '0',
      gif,
    ]);
  } catch (e) {
    throw new Error(`ffmpeg could not write ${gif} (is ffmpeg on PATH?): ${e.message}`, { cause: e });
  }
}
