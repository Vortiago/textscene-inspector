# A value a frame computes reaches the draw in that frame

- Status: Accepted.

## Context

Godot builds each canvas item's light list in the frame that draws it (`renderer_viewport.cpp:470`, `renderer_canvas_render_rd.cpp:2366`). The previewer handed some values from a `useFrame` callback to the draw through React state. R3F draws in the same animation frame, before React renders the state, so the draw read the value of the frame before. A pan that changed a light list drew the old list for one frame, which showed as a flicker.

## Decision

**A value that a frame computes reaches the draw without a React render, or with a render that finishes before the draw.**

- A frame writes the value into a ref or an object that the draw reads.
- Where the value must change what React renders, the frame sets it inside `flushSync` from `@react-three/fiber`, so React renders before the draw. `useFrameState` wraps this.
- A reader of the AnimationPlayer's pushed values folds them with `usePushedFold`, and the frame that pushes runs inside `flushSync`.
- The lint rule `state/no-frame-handoff` refuses a state setter called in a per-frame function, or handed to a call outside React, unless the call runs inside `flushSync`.
- The perf tests count React commits a frame (`reactCommits`) and hold each scene to its budget. A 2D pan across light edges holds 0.

## Departures from Godot

- A normal-mapped item shades its lights in a loop of 16, 32 or more slots that stops at the list's count, as Godot's loop of `MAX_LIGHTS_PER_ITEM` does (`canvas.glsl:768-771`). Godot's loop holds 16. The previewer keeps every light on a normal-mapped item in a buffer of its own, so a list can hold more. Cost: one more program for each step of 16.
- The perf harness installs React's DevTools hook to count commits. It runs only in the perf tests.

## Consequences

- A pan, an orbit or an animation that changes a list draws the new list in the frame that changes it. The e2e scenario 'pan light edge 2D' checks this by its pixels.
