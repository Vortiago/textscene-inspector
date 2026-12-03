# A noise texture builds its first image on the calling thread

- Status: Accepted.
- Amends: ADR-0042 (procedural textures build in a blob-URL worker). Its worker now runs only the rebuilds.

## Context

Godot builds the first image of a NoiseTexture2D or a NoiseTexture3D on the calling thread (`modules/noise/noise_texture_2d.cpp:205-208`, `modules/noise/noise_texture_3d.cpp:198-201`). Only a later change runs on `noise_thread`, which keeps the old image until the new one is ready. So the first frame that draws the texture already holds its image.

ADR-0042 sent every build to the worker, the first one too. Until the worker answered, a slot drew empty: a FogVolume with a NoiseTexture3D `density_texture` added no fog, and a NoiseTexture2D slot drew nothing.

## Decision

**A slot that holds no image builds its first one on the calling thread, in the render that reads it, when the build fits in one long task.** The render sets the built texture as state, so React renders again before it commits, and the first commit holds the image. A slot that already holds an image sends the rebuild to the worker and keeps the old image until the new one lands, as Godot does.

- **The job table loads first.** The jobs bundle `fastnoise-lite`, so they stay out of the first paint. A slot that needs a first build loads the table and counts as pending module and texture work while it loads. Once the table is in, every later first build is synchronous.
- **One job, one result.** The calling thread runs the same job the worker runs, so both give the same bytes.
- **A large first build stays in the worker.** A NoiseTexture2D over 131,072 pixels (about 362x362) or a NoiseTexture3D over 65,536 texels (about 40x40x40) builds its first image in the worker, and its slot draws empty until it lands. This departs from Godot, which builds every first image on the calling thread. On the main thread, a 256x256x256 volume or a 4096x4096 noise would freeze the page for seconds, and the previewer keeps the page responsive (ADR-0042). Each limit is about 50 ms of noise on one desktop core, Chrome's long-task limit. A loading screen that holds the view until scene work settles would close the gap (#2328).

## Consequences

- A first build within the limits blocks the main thread as Godot's does. A NoiseTexture3D with Godot's default FastNoiseLite at frequency 0.08 takes, on one cloud CPU in Node 24 (only the first row builds at once):

  | Size | Previewer | Godot 4.6.3 `get_image_3d` |
  | --- | --- | --- |
  | 32x32x32 | 24-33 ms | 8 ms |
  | 64x64x64 | 155-244 ms | 67 ms |
  | 128x128x128 | 1.5 s | 0.49 s |
  | 256x256x256 | 11.7 s (15.2 s seamless) | 3.9 s |

- A scene's first noise texture on the web waits for the job table to download. The view counts that wait as loading work, as it counts an image file.
