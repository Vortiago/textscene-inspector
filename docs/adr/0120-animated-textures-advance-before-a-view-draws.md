# Animated textures advance before a view draws

## Context

Godot updates each AnimatedTexture on `frame_pre_draw` in the editor and in a running game. The first update reads the accepted start frame. Later updates accumulate real time in single precision. The frame advances when that time exceeds its duration after the speed scale is applied. See `scene/resources/animated_texture.cpp:36-85,276-278`.

A Sprite2D draw command keeps the source rectangle it recorded. A material samples the current texture through its resource identifier (RID). A PointLight2D reads the current RID size and samples a copy made by the decal atlas. The three reads can show different aspects of the same frame.

## Decision

The view owns a player for each authored AnimatedTexture that a consumer holds. Readers in a view share the player. Resources local to a scene have one player per scene instance. The resource reader resolves every frame in the file that declares it. The reader and playback arithmetic use plain data.

The view advances its players before the atlas update and before SubViewports draw. A hidden view supplies zero elapsed time. A visible demand view schedules a draw at the next frame boundary. Paused textures and finished one-shots need no clock wakeup.

Each sampler keeps one texture object. A frame change binds that object's GPU slot to the current frame with the sampler's filter, wrap and colour space. A drawable image uploads on first use. Readers that take a CPU copy can read the selected pixels without allocating a GPU sampler.

An atlas member that joins makes each AnimatedTexture copy its current pixels into the decal atlas. Membership and frame size have separate effects. A change in the point light's rectangle reaches the light pass through its quad transform.

## Consequences

The animation follows editor rendering. An AnimatedSprite2D continues to follow its animation controls as described in ADR-0015.

The capture settle time applies to scene simulation. AnimatedTexture advances on rendering time even when the scene tree is paused. The regression scenes either pause on their start frame or end in a one-shot before capture.
