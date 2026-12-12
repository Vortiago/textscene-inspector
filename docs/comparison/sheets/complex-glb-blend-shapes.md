---
type: Instanced GLB blend shapes
category: Complex Scenes
status: done
fixture: unit-glb-blend-shapes.tscn
image: unit-glb-blend-shapes
renders_as: two instances of a GLB mesh with independent blend shape weights
---

# Instanced GLB blend shapes

An imported GLB starts every blend shape at zero, as the left instance shows.
The right instance applies its own `blend_shapes/lift` weight of `0.5`.
