# Occlusion culling builds one BVH per occluder as a job

- Status: Accepted.
- Related: ADR-0075 (any Godot project), ADR-0122 (the render worker).

## Context

Godot culls a geometry instance that its occluders hide wholly from the camera (`renderer_scene_cull.cpp:2850`). `RaycastOcclusionCull` casts one Embree ray per pixel of a small buffer, sized by the rays each worker thread casts, and builds the occluder scene in a thread that the next frame uses. The previewer has no Embree and no thread pool on the page. A scene such as Godot's occlusion demo carries one occluder of about 191,000 triangles.

## Decision

**Each OccluderInstance3D keeps its own BVH, built by binned surface-area splits in a worker job. The occlusion buffer, its jitter, its mips and its test are Godot's.**

- One BVH per occluder, not Embree's one per scenario, so moving or hiding one occluder rebuilds no other. A hit counts on either face of a triangle, as Embree's does.
- The BVH builds as an `occluder-bvh` worker job, as Godot builds the scenario in a thread. Until it lands, the cast passes that occluder, and after a move it casts against the last BVH that landed. A move waits for the running build to land, then builds the newest pose. A landed build asks for a frame. Each build counts as the view's work, so the first draw of a scene and a capture wait for the first BVH.
- The buffer counts `navigator.hardwareConcurrency` as Godot's thread count (`os.h:335`), and casts all its rays in one thread.
- Each camera keeps its own buffer. The jitter and the occlusion timeouts count casts, one count for every camera, where Godot counts drawn frames.
- Only the colour pass of a geometry instance reads the result. A light, a decal and a reflection probe are not culled by occlusion (#2625).

## Consequences

- The culled instances match Godot's at every value the value check tried: occluder shapes, sizes, rotations, an orthographic camera and jitter on and off.
- No frame waits for a build: the demo's 191,000 triangles take about 640 ms in the job, and the Jobs panel shows it. Each frame then casts in about 2.5 ms, under the frame profile's Occlusion culling step.
- For the frames a build after a move runs, the view draws what the last landed BVH hides.
- A light, decal or probe hidden behind an occluder still costs its draw. It lights nothing a camera sees, so no pixel differs.
