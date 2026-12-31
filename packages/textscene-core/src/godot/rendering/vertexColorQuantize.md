# Which draws pass the vertex-colour cast

`vertexColorQuantize.ts` reproduces the `uint8_t` cast of a mesh surface's vertex colour. A Polygon2D
fill, the collision shapes of tiles and the outline and fill of a 3D collision shape pass this cast. Every cite is Godot 4.6.3 source.

- ColorRect keeps a float modulate (`drivers/gles3/rasterizer_canvas_gles3.h:212`).
- Line2D uploads GL_FLOAT colours (`drivers/gles3/rasterizer_canvas_gles3.cpp:2467-2469`).
