# Canvas items

A shader of `shader_type canvas_item` draws a 2D item. Godot links it into its canvas template, `canvas.glsl`, in the variant of the item's draw: a rect, a nine-patch, a primitive or a mesh with attributes, and the primitive and the mesh again as points. `transpileCanvasItem(text)` links the shader once, and `draw(variant)` gives the material of each variant, with its own uniforms and textures. Godot's default canvas shader, `DEFAULT_CANVAS_SHADER`, is the text with empty slots that draws an item with no material.

Each draw reads the item's transform, its final modulate and the render target's colour mode as a `CanvasItemDraw`. `writeCanvasBindings(draw, frame)` writes the template's `CanvasData` block from the render target's size, the canvas transform, the CanvasModulate colour, the time, the pixel snap and the colour mode. When the target shows Godot's viewport inside a larger area, `frame.viewport`, a `TargetViewport`, gives the viewport's top-left in target pixels, its size in viewport pixels, and target pixels per viewport pixel. `SCREEN_UV`, `SCREEN_PIXEL_SIZE`, `FRAGCOORD` and `POINT_SIZE` then count the viewport. Without it they count the whole target. `CANVAS_BINDINGS` names the line of Godot's C++ behind each one. `CanvasTextureBinding` binds the item's texture with the item's filter and repeat, or Godot's white default texture, and returns the texel size it writes. Each draw is one pass with Godot's mix blend, no cull and no depth.

A rect and a nine-patch draw as Godot's quad batch does. `textureRectRegion(rect, source, modulate, { transpose, clipUv })` is the rect command of `draw_texture_rect_region`: a negative size flips that axis. `rectInstanceData(command, item, texelSize)` and `ninePatchInstanceData(command, item, texelSize)` write Godot's 128-byte `InstanceData` record. `quadBatchGeometry(records)` gives the instanced quad that reads each record as the attributes `attrib_A` to `attrib_H`.

A primitive of `draw_primitive` draws as Godot's primitive batch does. `primitiveCommand(points, colors, uvs)` repeats the first colour for a point with none. `primitiveInstanceData(command, item)` writes one record for a point, a line or a triangle, and two for a quad, with each colour in half floats. `primitiveDraw(pointCount)` names the variant and the primitive, and `primitiveBatchGeometry(records, pointCount)` gives the geometry. `primitiveObject(primitive, geometry, material)` gives the three.js object that draws it: points, lines, a line strip, triangles or a triangle strip. `primitiveBatchObject(draw, records, pointCount)` gives the object of the draw's variant in one call.

A polygon and a mesh surface draw through the attributes variant, one draw each. `polygonCommand(points, colors, uvs)` cuts an outline into triangles, as `draw_polygon` does, and `triangleArrayCommand(indices, points, colors, uvs)` takes the triangles of a Polygon2D. `attributesGeometry(arrays, draw)` writes the vertex arrays, with Godot's default white colour and zero UV for a missing array. `polygonConstants(item)` and `meshConstants(item, { transform, modulate })` give the push constants, and `attributesObject(draw, geometry, primitive, constants)` writes them before each draw of the object.

A viewport with `use_hdr_2d` keeps colours linear. Set `usesLinearColors` on the frame, the item and the texture state: the template then turns the vertex colours linear, Godot's C++ turns the modulate colours linear, and the texture reads through its sRGB view. Without it, the texels and the colours reach the frame as they are stored.

A draw that a 2D light reaches is lit with `specialiseCanvasDraw(draw, { useLighting: true })`. `pointLightRow(placement)` and `directionalLightRow(placement)` give a light's row of `light_array` as Godot fills it. `new CanvasLightsBlock(lights).write(rows, directionalCount, shadowAtlas)` writes the rows of one canvas layer into a uniform block of `lights` lights, directional rows first, and returns the frame. `shadowAtlas` is the `{ texture, size }` of the 2D shadow atlas, with a null texture while no light casts a shadow. `bindCanvasLightsEachDraw(draw, framesOf)` points each lit draw at that frame. `itemLightBitsIn(frame, ordinals, shadowMasked)` gives the light count and indices of an item, and its shadow-masked bit for each ordinal in `shadowMasked`: the lights whose `item_shadow_mask` meets the item's light mask. `writeDrawLights(draw, bits)` writes them into the draw's `Params`, so each draw holds one item's lights. A PointLight2D's texture is read from Godot's decal atlas, which `CanvasTextureBinding.bind(texture, state, maps, lightAtlas)` binds. A light that casts a shadow reads Godot's 2D shadow atlas. `CanvasShadowAtlas(size)` draws it through `canvas_occlusion.glsl`: inside `drawing(renderer, work)`, `setOccluders(occluders)` takes each LightOccluder2D's `occluderGeometry(edges)`, cull mode and transform in viewport pixels, and `drawPositional` and `drawDirectional` draw one light's rows each. `lightShadowRow(shadow, { color, smooth }, size)` gives the shadow fields of that light's row.

A user's `canvas_item` shader links into the same template: `vertex()` fills the slot after the template reads the command's vertex, UV and colour, and `fragment()` fills the slot after the template samples the texture. Each built-in reads as the template's local for it. A shader's `render_mode` blend word sets the material's blend state, and `blend_disabled` blends nothing. Give `transpileCanvasItem` the option `rows: 'godot'` for a render target whose GL row 0 is Godot's top row, as the previewer's 2D frame is: the clip y and `FRAGCOORD` then keep Godot's direction.

Godot 4.6.3-stable (official), probed on llvmpipe (LLVM 20.1.2). Each table shows at most 8 of a probe's rows, picked to show as many mixes of zero, subnormal, normal, infinite and NaN values as fit. The real-GL test (`pnpm test:shaders:gpu`) checks every row, bit for bit, NaN lanes compared as NaN. Generated by `pnpm godot:shader-language`: do not edit by hand.

## Showcase `canvas-rect-texture`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-texture-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-texture-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-region`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-region-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-region-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-flip-h`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-flip-h-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-flip-h-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-flip-v`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-flip-v-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-flip-v-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-flip-source`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-flip-source-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-flip-source-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-transposed`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-transposed-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-transposed-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-modulate`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-modulate-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-modulate-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-modulate-over-1`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-modulate-over-1-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-modulate-over-1-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-modulate-alpha-0`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-modulate-alpha-0-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-modulate-alpha-0-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-self-modulate-alpha`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-self-modulate-alpha-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-self-modulate-alpha-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-blend-alpha`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-blend-alpha-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-blend-alpha-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-linear`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-linear-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-linear-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-linear-clip-uv`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-linear-clip-uv-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-linear-clip-uv-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-linear-no-clip`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-linear-no-clip-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-linear-no-clip-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-repeat`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-repeat-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-repeat-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-mirror`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-mirror-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-mirror-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-clamp`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-clamp-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-clamp-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-rotated`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-rotated-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-rotated-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-rotated-linear`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-rotated-linear-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-rotated-linear-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-subpixel`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-subpixel-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-subpixel-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-subpixel-snapped`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-subpixel-snapped-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-subpixel-snapped-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-canvas-transform`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-canvas-transform-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-canvas-transform-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-canvas-modulate`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-canvas-modulate-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-canvas-modulate-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-batch`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-batch-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-batch-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-primitive-points`

Godot draws the scene's `draw_primitive` calls on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-primitive-points-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-primitive-points-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-primitive-lines`

Godot draws the scene's `draw_primitive` calls on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-primitive-lines-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-primitive-lines-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-primitive-triangle`

Godot draws the scene's `draw_primitive` calls on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-primitive-triangle-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-primitive-triangle-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-primitive-quad`

Godot draws the scene's `draw_primitive` calls on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-primitive-quad-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-primitive-quad-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-primitive-quad-textured`

Godot draws the scene's `draw_primitive` calls on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-primitive-quad-textured-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-primitive-quad-textured-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-primitive-modulate`

Godot draws the scene's `draw_primitive` calls on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-primitive-modulate-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-primitive-modulate-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-primitive-linear-canvas`

Godot draws the scene's `draw_primitive` calls on a Node2D of a 2D view with `use_hdr_2d`, whose image holds linear colours, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-primitive-linear-canvas-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-primitive-linear-canvas-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-polygon-vertex-colors`

Godot draws a Polygon2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-polygon-vertex-colors-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-polygon-vertex-colors-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-polygon-color`

Godot draws a Polygon2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-polygon-color-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-polygon-color-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-polygon-textured`

Godot draws a Polygon2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-polygon-textured-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-polygon-textured-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-polygon-textured-linear-filter`

Godot draws a Polygon2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-polygon-textured-linear-filter-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-polygon-textured-linear-filter-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-polygon-modulate`

Godot draws a Polygon2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-polygon-modulate-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-polygon-modulate-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-polygon-linear-canvas`

Godot draws a Polygon2D of a 2D view with `use_hdr_2d`, whose image holds linear colours, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-polygon-linear-canvas-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-polygon-linear-canvas-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-draw-polygon-one-color`

Godot draws the scene's `draw_polygon` call on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-draw-polygon-one-color-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-draw-polygon-one-color-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-draw-polygon-textured`

Godot draws the scene's `draw_polygon` call on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-draw-polygon-textured-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-draw-polygon-textured-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-mesh-triangles`

Godot draws an ArrayMesh of 2D vertices on a MeshInstance2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-mesh-triangles-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-mesh-triangles-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-mesh-textured`

Godot draws an ArrayMesh of 2D vertices on a MeshInstance2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-mesh-textured-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-mesh-textured-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-mesh-no-colors`

Godot draws an ArrayMesh of 2D vertices on a MeshInstance2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-mesh-no-colors-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-mesh-no-colors-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-mesh-strip`

Godot draws an ArrayMesh of 2D vertices on a MeshInstance2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-mesh-strip-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-mesh-strip-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-mesh-lines`

Godot draws an ArrayMesh of 2D vertices on a MeshInstance2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-mesh-lines-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-mesh-lines-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-mesh-points`

Godot draws an ArrayMesh of 2D vertices on a MeshInstance2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-mesh-points-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-mesh-points-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-mesh-modulate`

Godot draws an ArrayMesh of 2D vertices on a MeshInstance2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-mesh-modulate-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-mesh-modulate-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-mesh-linear-canvas`

Godot draws an ArrayMesh of 2D vertices on a MeshInstance2D of a 2D view with `use_hdr_2d`, whose image holds linear colours, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-mesh-linear-canvas-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-mesh-linear-canvas-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-ninepatch-stretch`

Godot draws a `canvas_item_add_nine_patch` on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-ninepatch-stretch-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-ninepatch-stretch-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-ninepatch-tile`

Godot draws a `canvas_item_add_nine_patch` on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-ninepatch-tile-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-ninepatch-tile-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-ninepatch-tile-fit`

Godot draws a `canvas_item_add_nine_patch` on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-ninepatch-tile-fit-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-ninepatch-tile-fit-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-ninepatch-no-centre`

Godot draws a `canvas_item_add_nine_patch` on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-ninepatch-no-centre-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-ninepatch-no-centre-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-ninepatch-region`

Godot draws a `canvas_item_add_nine_patch` on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-ninepatch-region-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-ninepatch-region-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-ninepatch-linear`

Godot draws a `canvas_item_add_nine_patch` on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-ninepatch-linear-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-ninepatch-linear-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-ninepatch-whole-texture`

Godot draws a `canvas_item_add_nine_patch` on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-ninepatch-whole-texture-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-ninepatch-whole-texture-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-ninepatch-no-texture`

Godot draws a `canvas_item_add_nine_patch` on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-ninepatch-no-texture-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-ninepatch-no-texture-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-linear-canvas`

Godot draws the scene's rects on a Node2D of a 2D view with `use_hdr_2d`, whose image holds linear colours, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-linear-canvas-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-linear-canvas-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-rect-linear-canvas-modulate`

Godot draws the scene's rects on a Node2D of a 2D view with `use_hdr_2d`, whose image holds linear colours, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-rect-linear-canvas-modulate-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-rect-linear-canvas-modulate-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-fragment-uv`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(UV, 0.5, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-fragment-uv-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-fragment-uv-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-fragment-texture`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(texture(TEXTURE, UV + vec2(TEXTURE_PIXEL_SIZE.x, 0.0)).bgr, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-fragment-texture-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-fragment-texture-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-fragment-vertex`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(fract(VERTEX / 8.0), 0.0, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-fragment-vertex-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-fragment-vertex-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-fragcoord`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(FRAGCOORD.xy / vec2(64.0, 48.0), FRAGCOORD.z, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-fragcoord-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-fragcoord-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-screen-uv`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(SCREEN_UV, SCREEN_PIXEL_SIZE.x * 32.0, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-screen-uv-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-screen-uv-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-region-rect`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(REGION_RECT.xy * 2.0, REGION_RECT.zw);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-region-rect-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-region-rect-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-normal-map`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	NORMAL_MAP = vec3(UV, 1.0);
	NORMAL_MAP_DEPTH = 0.5;
	COLOR = vec4(NORMAL * 0.5 + 0.5, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-normal-map-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-normal-map-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-normal-specular-textures`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(texture(NORMAL_TEXTURE, UV).rg, texture(SPECULAR_SHININESS_TEXTURE, UV).b * SPECULAR_SHININESS.a, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-normal-specular-textures-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-normal-specular-textures-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-canvas-texture-maps`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(texture(NORMAL_TEXTURE, UV).rg, texture(SPECULAR_SHININESS_TEXTURE, UV).b * SPECULAR_SHININESS.a, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-canvas-texture-maps-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-canvas-texture-maps-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-light-vertex`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	LIGHT_VERTEX.z = 0.5;
	SHADOW_VERTEX += vec2(1.0);
	COLOR = vec4(fract(LIGHT_VERTEX.xy / 8.0), LIGHT_VERTEX.z + fract(SHADOW_VERTEX.x / 16.0) * 0.25, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-light-vertex-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-light-vertex-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-at-light-pass`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

varying float vertex_pass;

void vertex() {
	vertex_pass = AT_LIGHT_PASS ? 1.0 : 0.25;
}

void fragment() {
	COLOR = vec4(AT_LIGHT_PASS ? 1.0 : 0.5, vertex_pass, 0.0, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-at-light-pass-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-at-light-pass-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-vertex-moved`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void vertex() {
	VERTEX += vec2(4.0, -2.0);
	UV = UV.yx;
	COLOR = vec4(1.0, 0.5, 0.25, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-vertex-moved-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-vertex-moved-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-vertex-matrices`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void vertex() {
	COLOR = vec4(MODEL_MATRIX[0].y + 0.5, CANVAS_MATRIX[3].x / -20.0, SCREEN_MATRIX[0].x * 16.0, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-vertex-matrices-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-vertex-matrices-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-vertex-ids`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void vertex() {
	COLOR = vec4(float(VERTEX_ID) / 4.0, float(INSTANCE_ID) / 3.0 + 0.25, INSTANCE_CUSTOM.x + CUSTOM0.x + CUSTOM1.x + 0.5, TEXTURE_PIXEL_SIZE.x * 8.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-vertex-ids-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-vertex-ids-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-constants`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(PI / 4.0, TAU / 8.0, E / 4.0, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-constants-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-constants-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-time`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(fract(TIME), fract(TIME * 0.5), 0.5, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-time-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-time-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-skip-vertex-transform`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

render_mode skip_vertex_transform;

void vertex() {
	VERTEX = (MODEL_MATRIX * vec4(VERTEX, 0.0, 1.0)).xy + vec2(6.0, 0.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-skip-vertex-transform-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-skip-vertex-transform-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-world-vertex-coords`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

render_mode world_vertex_coords;

void vertex() {
	VERTEX.x += 6.0;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-world-vertex-coords-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-world-vertex-coords-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-unshaded`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

render_mode unshaded;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-unshaded-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-unshaded-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-light-only`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

render_mode light_only;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-light-only-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-light-only-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-mesh-customs`

Godot draws an ArrayMesh of 2D vertices on a MeshInstance2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void vertex() {
	COLOR = vec4(CUSTOM0.xy, CUSTOM1.z, CUSTOM0.w + CUSTOM1.w * 0.5);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-mesh-customs-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-mesh-customs-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-point-size-mesh`

Godot draws an ArrayMesh of 2D vertices on a MeshInstance2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void vertex() {
	POINT_SIZE = 2.0 + float(VERTEX_ID) * 1.5;
}

void fragment() {
	COLOR = vec4(POINT_COORD, COLOR.b, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-point-size-mesh-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-point-size-mesh-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-point-size-primitive`

Godot draws the scene's `draw_primitive` calls on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void vertex() {
	POINT_SIZE = 3.0 + float(INSTANCE_ID) * 2.0;
}

void fragment() {
	COLOR = vec4(POINT_COORD.x, COLOR.g, POINT_COORD.y, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-point-size-primitive-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-point-size-primitive-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-blend-mix`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

render_mode blend_mix;

void fragment() {
	COLOR.rgb *= 0.75;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-blend-mix-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-blend-mix-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-blend-add`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

render_mode blend_add;

void fragment() {
	COLOR.rgb *= 0.75;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-blend-add-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-blend-add-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-blend-sub`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

render_mode blend_sub;

void fragment() {
	COLOR.rgb *= 0.75;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-blend-sub-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-blend-sub-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-blend-mul`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

render_mode blend_mul;

void fragment() {
	COLOR.rgb *= 0.75;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-blend-mul-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-blend-mul-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-blend-premul-alpha`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

render_mode blend_premul_alpha;

void fragment() {
	COLOR.rgb *= 0.75;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-blend-premul-alpha-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-blend-premul-alpha-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-blend-disabled`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

render_mode blend_disabled;

void fragment() {
	COLOR.rgb *= 0.75;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-blend-disabled-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-blend-disabled-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-source-color`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

uniform vec4 tint : source_color = vec4(0.5, 0.25, 0.75, 1.0);

void fragment() {
	COLOR = tint;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-source-color-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-source-color-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-source-color-linear`

Godot draws the scene's rects on a Node2D of a 2D view with `use_hdr_2d`, whose image holds linear colours, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

uniform vec4 tint : source_color = vec4(0.5, 0.25, 0.75, 1.0);

void fragment() {
	COLOR = tint;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-source-color-linear-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-source-color-linear-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-lit-default`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-lit-default-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-lit-default-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-lit-blend-modes`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-lit-blend-modes-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-lit-blend-modes-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-write`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void light() {
	LIGHT = vec4(LIGHT_COLOR.rgb * COLOR.rgb * LIGHT_ENERGY, LIGHT_COLOR.a);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-write-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-write-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-direction`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void light() {
	LIGHT = vec4(LIGHT_DIRECTION * 0.5 + 0.5, 1.0) * (LIGHT_IS_DIRECTIONAL ? 0.25 : 0.75);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-direction-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-direction-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-position`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void light() {
	LIGHT = vec4(fract(LIGHT_POSITION.xy / 32.0), LIGHT_POSITION.z / 32.0, 1.0) * 0.5 + vec4(fract(LIGHT_VERTEX.xy / 16.0), LIGHT_VERTEX.z, 0.0) * 0.25;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-position-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-position-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-normal`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	NORMAL_MAP = vec3(UV, 1.0);
}

void light() {
	LIGHT = vec4(NORMAL * 0.5 + 0.5, 1.0) * 0.5;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-normal-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-normal-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-specular`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void light() {
	LIGHT = vec4(SPECULAR_SHININESS.rgb, 1.0) * SPECULAR_SHININESS.a;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-specular-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-specular-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-screen`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void light() {
	LIGHT = vec4(SCREEN_UV, FRAGCOORD.x / 64.0, 1.0) * 0.5;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-screen-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-screen-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-texture`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void light() {
	LIGHT = vec4(texture(TEXTURE, UV + vec2(TEXTURE_PIXEL_SIZE.x, 0.0)).bgr, 1.0) * 0.5;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-texture-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-texture-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-shadow-modulate`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void light() {
	SHADOW_MODULATE = vec4(0.5);
	LIGHT = LIGHT_COLOR * 0.5;
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-shadow-modulate-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-shadow-modulate-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-shadow-filter-none`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-shadow-filter-none-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-shadow-filter-none-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-shadow-filter-pcf5`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-shadow-filter-pcf5-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-shadow-filter-pcf5-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-shadow-filter-pcf13-smooth`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-shadow-filter-pcf13-smooth-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-shadow-filter-pcf13-smooth-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-shadow-colour-alpha`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-shadow-colour-alpha-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-shadow-colour-alpha-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-shadow-cull-disabled`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-shadow-cull-disabled-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-shadow-cull-disabled-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-shadow-cull-clockwise`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-shadow-cull-clockwise-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-shadow-cull-clockwise-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-shadow-cull-counter-clockwise`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-shadow-cull-counter-clockwise-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-shadow-cull-counter-clockwise-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-shadow-directional`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-shadow-directional-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-shadow-directional-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-light-point-coord`

Godot draws an ArrayMesh of 2D vertices on a MeshInstance2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void vertex() {
	POINT_SIZE = 5.0;
}

void light() {
	LIGHT = vec4(POINT_COORD, 0.5, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-light-point-coord-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-light-point-coord-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-instance-uniforms`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

instance uniform vec4 tint : source_color = vec4(0.2, 0.4, 0.6, 1.0);
instance uniform float strength = 0.5;
instance uniform int steps : instance_index(9) = 2;
instance uniform uint mask = 1u;
instance uniform bool inverted;
instance uniform bvec2 lanes;
instance uniform ivec2 cells;
instance uniform vec2 shift;

void vertex() {
	VERTEX += shift * 8.0;
}

void fragment() {
	vec3 shade = tint.rgb * strength + vec3(float(steps) * 0.1, float(mask & 3u) * 0.2, float(cells.x - cells.y) * 0.1);
	shade.b += lanes.x ? 0.25 : 0.0;
	shade.g += lanes.y ? 0.25 : 0.0;
	COLOR = vec4(inverted ? vec3(1.0) - shade : shade, tint.a);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-instance-uniforms-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-instance-uniforms-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-instance-uniform-defaults`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

instance uniform vec4 tint : source_color = vec4(0.2, 0.4, 0.6, 1.0);
instance uniform float strength = 0.5;
instance uniform int steps : instance_index(9) = 2;
instance uniform uint mask = 1u;
instance uniform bool inverted;
instance uniform bvec2 lanes;
instance uniform ivec2 cells;
instance uniform vec2 shift;

void vertex() {
	VERTEX += shift * 8.0;
}

void fragment() {
	vec3 shade = tint.rgb * strength + vec3(float(steps) * 0.1, float(mask & 3u) * 0.2, float(cells.x - cells.y) * 0.1);
	shade.b += lanes.x ? 0.25 : 0.0;
	shade.g += lanes.y ? 0.25 : 0.0;
	COLOR = vec4(inverted ? vec3(1.0) - shade : shade, tint.a);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-instance-uniform-defaults-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-instance-uniform-defaults-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-instance-uniform-edges`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

instance uniform vec4 tint : source_color = vec4(0.2, 0.4, 0.6, 1.0);
instance uniform float strength = 0.5;
instance uniform int steps : instance_index(9) = 2;
instance uniform uint mask = 1u;
instance uniform bool inverted;
instance uniform bvec2 lanes;
instance uniform ivec2 cells;
instance uniform vec2 shift;

void vertex() {
	VERTEX += shift * 8.0;
}

void fragment() {
	vec3 shade = tint.rgb * strength + vec3(float(steps) * 0.1, float(mask & 3u) * 0.2, float(cells.x - cells.y) * 0.1);
	shade.b += lanes.x ? 0.25 : 0.0;
	shade.g += lanes.y ? 0.25 : 0.0;
	COLOR = vec4(inverted ? vec3(1.0) - shade : shade, tint.a);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-instance-uniform-edges-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-instance-uniform-edges-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-instance-uniforms-mesh`

Godot draws an ArrayMesh of 2D vertices on a MeshInstance2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

instance uniform vec4 tint : source_color = vec4(0.2, 0.4, 0.6, 1.0);
instance uniform float strength = 0.5;
instance uniform int steps : instance_index(9) = 2;
instance uniform uint mask = 1u;
instance uniform bool inverted;
instance uniform bvec2 lanes;
instance uniform ivec2 cells;
instance uniform vec2 shift;

void vertex() {
	VERTEX += shift * 8.0;
}

void fragment() {
	vec3 shade = tint.rgb * strength + vec3(float(steps) * 0.1, float(mask & 3u) * 0.2, float(cells.x - cells.y) * 0.1);
	shade.b += lanes.x ? 0.25 : 0.0;
	shade.g += lanes.y ? 0.25 : 0.0;
	COLOR = vec4(inverted ? vec3(1.0) - shade : shade, tint.a);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-instance-uniforms-mesh-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-instance-uniforms-mesh-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-globals`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

global uniform vec4 gtint : source_color;
global uniform float gamount;
global uniform vec3 gvec;
global uniform bool gflag;
global uniform bvec3 gbits;
global uniform int gcount;
global uniform ivec2 gcells;
global uniform uint gmask;
global uniform uvec3 gsteps;
global uniform vec2 gpair;
global uniform vec4 gquad;
global uniform vec4 gbox;
global uniform ivec4 gcell;
global uniform mat2 gturn;
global uniform mat3 gbasis;
global uniform mat4 gprojection;
global uniform mat3 gplane;
global uniform mat4 gspace;
global uniform sampler2D gtex : filter_nearest;
global uniform float gmissing;

vec3 global_cell(vec2 uv) {
	int cell = int(uv.x * 4.0) + 4 * int(uv.y * 4.0);
	vec2 inner = fract(uv * 4.0);
	if (cell == 0) return gtint.rgb;
	if (cell == 1) return vec3(gamount);
	if (cell == 2) return gvec;
	if (cell == 3) return vec3(gflag ? 1.0 : 0.0, gbits.x ? 0.5 : 0.0, gbits.y ? 0.5 : 0.0) + (gbits.z ? 0.25 : 0.0);
	if (cell == 4) return vec3(float(gcount) * -0.25, float(gcells.x) * 0.25, float(gcells.y) * -0.5);
	if (cell == 5) return vec3(float(gmask) * 0.125, vec2(gsteps.yz) * 0.25);
	if (cell == 6) return vec3(gpair, gquad.w);
	if (cell == 7) return gquad.xyz;
	if (cell == 8) return gbox.xyz + gbox.w * 0.5;
	if (cell == 9) return vec3(gcell.xyz) * 0.25 + float(gcell.w) * 0.0625;
	if (cell == 10) return vec3(gturn * vec2(0.25, 0.75), 0.5);
	if (cell == 11) return gbasis * vec3(0.2, 0.5, 0.8);
	if (cell == 12) return (gprojection * vec4(0.4, 0.8, 0.6, 1.0)).xyz;
	if (cell == 13) return gplane * vec3(0.25, 0.25, 1.0);
	if (cell == 14) return (gspace * vec4(0.2, 0.3, 0.4, 1.0)).xyz;
	if (cell == 15) return texture(gtex, inner).rgb * 0.5 + vec3(gmissing) * 0.5;
	return vec3(0.0);
}

void fragment() {
	COLOR = vec4(global_cell(UV), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-globals-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-globals-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-shader-globals-overridden`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

global uniform vec4 gtint : source_color;
global uniform float gamount;
global uniform vec3 gvec;
global uniform bool gflag;
global uniform bvec3 gbits;
global uniform int gcount;
global uniform ivec2 gcells;
global uniform uint gmask;
global uniform uvec3 gsteps;
global uniform vec2 gpair;
global uniform vec4 gquad;
global uniform vec4 gbox;
global uniform ivec4 gcell;
global uniform mat2 gturn;
global uniform mat3 gbasis;
global uniform mat4 gprojection;
global uniform mat3 gplane;
global uniform mat4 gspace;
global uniform sampler2D gtex : filter_nearest;
global uniform float gmissing;

vec3 global_cell(vec2 uv) {
	int cell = int(uv.x * 4.0) + 4 * int(uv.y * 4.0);
	vec2 inner = fract(uv * 4.0);
	if (cell == 0) return gtint.rgb;
	if (cell == 1) return vec3(gamount);
	if (cell == 2) return gvec;
	if (cell == 3) return vec3(gflag ? 1.0 : 0.0, gbits.x ? 0.5 : 0.0, gbits.y ? 0.5 : 0.0) + (gbits.z ? 0.25 : 0.0);
	if (cell == 4) return vec3(float(gcount) * -0.25, float(gcells.x) * 0.25, float(gcells.y) * -0.5);
	if (cell == 5) return vec3(float(gmask) * 0.125, vec2(gsteps.yz) * 0.25);
	if (cell == 6) return vec3(gpair, gquad.w);
	if (cell == 7) return gquad.xyz;
	if (cell == 8) return gbox.xyz + gbox.w * 0.5;
	if (cell == 9) return vec3(gcell.xyz) * 0.25 + float(gcell.w) * 0.0625;
	if (cell == 10) return vec3(gturn * vec2(0.25, 0.75), 0.5);
	if (cell == 11) return gbasis * vec3(0.2, 0.5, 0.8);
	if (cell == 12) return (gprojection * vec4(0.4, 0.8, 0.6, 1.0)).xyz;
	if (cell == 13) return gplane * vec3(0.25, 0.25, 1.0);
	if (cell == 14) return (gspace * vec4(0.2, 0.3, 0.4, 1.0)).xyz;
	if (cell == 15) return texture(gtex, inner).rgb * 0.5 + vec3(gmissing) * 0.5;
	return vec3(0.0);
}

void fragment() {
	COLOR = vec4(global_cell(UV), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-shader-globals-overridden-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-shader-globals-overridden-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-distance`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(vec3(texture_sdf(screen_uv_to_sdf(SCREEN_UV)) / 48.0 + 0.5), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-distance-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-distance-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-normal`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(texture_sdf_normal(screen_uv_to_sdf(SCREEN_UV)) * 0.5 + 0.5, step(0.0, texture_sdf(screen_uv_to_sdf(SCREEN_UV))), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-normal-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-normal-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-to-screen-uv`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(sdf_to_screen_uv(screen_uv_to_sdf(SCREEN_UV) * 0.5 + vec2(8.0)), 0.5, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-to-screen-uv-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-to-screen-uv-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-light-distance`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void light() {
	LIGHT = vec4(vec3(texture_sdf(screen_uv_to_sdf(SCREEN_UV)) / 48.0 + 0.5), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-light-distance-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-light-distance-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-light-normal`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void light() {
	LIGHT = vec4(texture_sdf_normal(screen_uv_to_sdf(SCREEN_UV)) * 0.5 + 0.5, step(0.0, texture_sdf(screen_uv_to_sdf(SCREEN_UV))), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-light-normal-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-light-normal-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-light-screen-uv`

Godot draws the scene's rects on a Node2D of a 2D view, with a ShaderMaterial of this shader (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void light() {
	LIGHT = vec4(sdf_to_screen_uv(screen_uv_to_sdf(SCREEN_UV) * 0.5 + vec2(8.0)), 0.5, 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-light-screen-uv-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-light-screen-uv-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-canvas-transform`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(vec3(texture_sdf(screen_uv_to_sdf(SCREEN_UV)) / 48.0 + 0.5), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-canvas-transform-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-canvas-transform-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-flipped-canvas`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(vec3(texture_sdf(screen_uv_to_sdf(SCREEN_UV)) / 48.0 + 0.5), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-flipped-canvas-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-flipped-canvas-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-oversize-100-scale-100`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(vec3(texture_sdf(screen_uv_to_sdf(SCREEN_UV)) / 48.0 + 0.5), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-oversize-100-scale-100-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-oversize-100-scale-100-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-oversize-200-scale-25`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(vec3(texture_sdf(screen_uv_to_sdf(SCREEN_UV)) / 48.0 + 0.5), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-oversize-200-scale-25-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-oversize-200-scale-25-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-open-polygon`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(vec3(texture_sdf(screen_uv_to_sdf(SCREEN_UV)) / 48.0 + 0.5), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-open-polygon-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-open-polygon-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-no-collision`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(vec3(texture_sdf(screen_uv_to_sdf(SCREEN_UV)) / 48.0 + 0.5), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-no-collision-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-no-collision-three.png" width="256" alt="Transpilation"> |

## Showcase `canvas-sdf-no-occluder`

Godot draws the scene's rects on a Node2D of a 2D view, with no material, so Godot's default canvas shader draws it (`tests/e2e/canvasScenes.mjs`). A plain three.js page draws the same commands through the transpiled canvas template with the same values. `pnpm test:shaders:e2e` draws both again and fails on any pixel over 2/255 apart.

```glsl
shader_type canvas_item;

void fragment() {
	COLOR = vec4(vec3(texture_sdf(screen_uv_to_sdf(SCREEN_UV)) / 48.0 + 0.5), 1.0);
}
```

| Godot | Transpilation on three.js |
| --- | --- |
| <img src="showcase/canvas-sdf-no-occluder-godot.png" width="256" alt="Godot"> | <img src="showcase/canvas-sdf-no-occluder-three.png" width="256" alt="Transpilation"> |

## `COLOR` and `UV` in `fragment()`

`COLOR` starts as the vertex colour times the texture's texel at `UV`, and `fragment()` writes the colour the item blends. `UV` is the texture coordinate, read only: the rect's source in 0 to 1, clamped half a texel inside a region with `clipUv` (`canvas.glsl:292-297`).

The transpiler emits the template's locals `color` and `uv`. Rows: `canvas_item.fragment.UV`, `canvas_item.fragment.COLOR`. Godot source: `servers/rendering/shader_types.cpp:294`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `TEXTURE` and `TEXTURE_PIXEL_SIZE` in `fragment()`

`TEXTURE` is the item's texture with the item's filter and repeat, or Godot's white default texture. `TEXTURE_PIXEL_SIZE` is one over the texture's size in texels (`renderer_canvas_render_rd.cpp:1791-1792`).

The transpiler emits the template's texture `color_texture` and the record's texel size. Rows: `canvas_item.fragment.TEXTURE`, `canvas_item.fragment.TEXTURE_PIXEL_SIZE`. Godot source: `servers/rendering/shader_types.cpp:296`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `VERTEX` in `fragment()`

`VERTEX` in `fragment()` is the pixel's place after the item's transform and the canvas transform, in the render target's pixels (`canvas.glsl:290-296`, `canvas.glsl:572`).

The transpiler emits the template's local `vertex`, from the varying `uv_vertex_interp.zw`. Rows: `canvas_item.fragment.VERTEX`. Godot source: `servers/rendering/shader_types.cpp:287`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `FRAGCOORD`

`FRAGCOORD` is the pixel's window coordinate, with y down from the render target's top row, as Godot's Vulkan frame counts it (`renderer_canvas_render_rd.cpp:1799`).

The transpiler emits `screenCoordinate`, counted from the top row for a target of Godot's rows. It subtracts the viewport's top-left in the target and divides by the viewport's pixel scale, since a previewer draws Godot's viewport inside a larger target. Rows: `canvas_item.fragment.FRAGCOORD`. Godot source: `servers/rendering/shader_types.cpp:290`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `SCREEN_UV` and `SCREEN_PIXEL_SIZE`

`SCREEN_PIXEL_SIZE` is one over the render target's size in pixels. `SCREEN_UV` is `FRAGCOORD.xy` times it, from 0 to 1 across the target (`canvas.glsl:684-688`).

The transpiler emits the template's local `screen_uv` and the block member `canvas_data.screen_pixel_size`, which holds one over the viewport's size, not the WebGL target's. Rows: `canvas_item.fragment.SCREEN_UV`, `canvas_item.fragment.SCREEN_PIXEL_SIZE`. Godot source: `servers/rendering/shader_types.cpp:301`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `REGION_RECT`

`REGION_RECT` is the rect's source region in uv: its corner, then its size. A primitive, a polygon and a mesh read the whole texture, `(0, 0, 1, 1)` (`canvas.glsl:575-579`).

The transpiler emits the template's local `region_rect`. Rows: `canvas_item.fragment.REGION_RECT`. Godot source: `servers/rendering/shader_types.cpp:302`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `NORMAL`, `NORMAL_MAP` and `NORMAL_MAP_DEPTH`

`NORMAL` starts as the item's normal texture at `UV`, or `(0, 0, 1)` with none. After `fragment()`, a written `NORMAL_MAP` replaces it, mixed from `(0, 0, 1)` by `NORMAL_MAP_DEPTH` (`canvas.glsl:654-705`). Only a 2D light reads the normal.

The transpiler emits the template's locals `normal`, `normal_map` and `normal_map_depth`. Rows: `canvas_item.fragment.NORMAL`, `canvas_item.fragment.NORMAL_MAP`, `canvas_item.fragment.NORMAL_MAP_DEPTH`. Godot source: `servers/rendering/shader_types.cpp:291`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `NORMAL_TEXTURE`, `SPECULAR_SHININESS_TEXTURE` and `SPECULAR_SHININESS`

`NORMAL_TEXTURE` and `SPECULAR_SHININESS_TEXTURE` are the item's CanvasTexture maps, or Godot's default normal and white textures. `SPECULAR_SHININESS` is the specular texture at `UV` times the item's specular colour and shininess (`canvas.glsl:667-682`).

The transpiler emits the template's textures `normal_texture` and `specular_texture`, and its local `specular_shininess`. Rows: `canvas_item.fragment.NORMAL_TEXTURE`, `canvas_item.fragment.SPECULAR_SHININESS_TEXTURE`, `canvas_item.fragment.SPECULAR_SHININESS`. Godot source: `servers/rendering/shader_types.cpp:298`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `LIGHT_VERTEX` and `SHADOW_VERTEX`

`LIGHT_VERTEX` starts as `vec3(VERTEX, 0.0)` and `SHADOW_VERTEX` as `VERTEX`. A 2D light reads the first for its direction and the second for its shadow (`canvas.glsl:690-691`).

The transpiler emits the template's locals `light_vertex` and `shadow_vertex`. Rows: `canvas_item.fragment.SHADOW_VERTEX`, `canvas_item.fragment.LIGHT_VERTEX`. Godot source: `servers/rendering/shader_types.cpp:288`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `texture_sdf`, `texture_sdf_normal`, `sdf_to_screen_uv` and `screen_uv_to_sdf`

The functions read the canvas's signed distance field: the distance in SDF pixels to the nearest LightOccluder2D with `sdf_collision`, negative inside one (`canvas.glsl:366-397`). `CanvasSdf` draws the occluders over the viewport grown by `sdf_oversize` and runs Godot's jump flood at `sdf_scale` (`texture_storage.cpp:4272-4345`). The flood's process images are `RG32I`, and the field is half float rounded to the steps of Godot's `r16_snorm`, as WebGL 2 renders into neither `rg16i` from ints nor `r16_snorm`. Before a field exists, `texture_sdf` reads Godot's zero texture (`texture_storage.cpp:4127-4142`).

The transpiler emits the template's functions over its texture `sdf_texture` and the members `sdf_to_tex`, `screen_to_sdf`, `sdf_to_screen` and `tex_to_sdf` of `canvas_data`. Rows: `canvas_item.fragment.texture_sdf(vec2)`, `canvas_item.light.texture_sdf(vec2)`, `canvas_item.fragment.sdf_to_screen_uv(vec2)`, `canvas_item.light.sdf_to_screen_uv(vec2)`, `canvas_item.fragment.texture_sdf_normal(vec2)`, `canvas_item.light.texture_sdf_normal(vec2)`, `canvas_item.fragment.screen_uv_to_sdf(vec2)`, `canvas_item.light.screen_uv_to_sdf(vec2)`. Godot source: `servers/rendering/shader_types.cpp:314`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `AT_LIGHT_PASS`

`AT_LIGHT_PASS` is always false: Godot draws an item's lights in the item's one pass (`renderer_canvas_render_rd.cpp:1784`).

The transpiler emits `false`. Rows: `canvas_item.vertex.AT_LIGHT_PASS`, `canvas_item.fragment.AT_LIGHT_PASS`. Godot source: `servers/rendering/shader_types.cpp:280`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `LIGHT`, `LIGHT_COLOR`, `LIGHT_ENERGY` and `COLOR` in `light()`

`light()` runs once for each light that reaches the pixel, and `LIGHT` starts at zero (`canvas.glsl:416`). The light's blend mode then adds, subtracts or mixes `LIGHT` into the colour by its alpha (`canvas.glsl:760`, `canvas.glsl:847`). `LIGHT_COLOR` is a directional light's colour with its alpha times its energy, or a PointLight2D's texel times its colour. `LIGHT_ENERGY` is that alpha times energy. `COLOR` is the colour `fragment()` wrote, before the CanvasModulate colour (`canvas.glsl:736`, `canvas.glsl:791`).

The transpiler emits the parameters `light_color`, `light_energy` and `color` of the template's `light_compute`, and its local `light`. Rows: `canvas_item.light.COLOR`, `canvas_item.light.LIGHT_COLOR`, `canvas_item.light.LIGHT_ENERGY`, `canvas_item.light.LIGHT`. Godot source: `servers/rendering/shader_types.cpp:334`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `LIGHT_DIRECTION` and `LIGHT_IS_DIRECTIONAL`

`LIGHT_DIRECTION` points from the pixel toward the light. For a directional light it is the light's direction lifted toward the viewer by its height (`canvas.glsl:419-424`). `LIGHT_IS_DIRECTIONAL` is true in the call for a directional light.

The transpiler emits the local `light_direction` and the parameter `is_directional` of `light_compute`. Rows: `canvas_item.light.LIGHT_DIRECTION`, `canvas_item.light.LIGHT_IS_DIRECTIONAL`. Godot source: `servers/rendering/shader_types.cpp:339`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `LIGHT_POSITION` and `LIGHT_VERTEX` in `light()`

`LIGHT_POSITION` is a PointLight2D's place in the render target's pixels with its height as z, or zero for a directional light (`canvas.glsl:421`). `LIGHT_VERTEX` is the `LIGHT_VERTEX` that `fragment()` left.

The transpiler emits the parameters `light_position` and `light_vertex` of `light_compute`. Rows: `canvas_item.light.LIGHT_POSITION`, `canvas_item.light.LIGHT_VERTEX`. Godot source: `servers/rendering/shader_types.cpp:338`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `NORMAL` and `SPECULAR_SHININESS` in `light()`

`NORMAL` is the normal after `fragment()`, turned by the item's transform and the canvas transform (`canvas.glsl:707-712`). `SPECULAR_SHININESS` is the value `fragment()` left.

The transpiler emits the parameters `normal` and `specular_shininess` of `light_compute`. Rows: `canvas_item.light.NORMAL`, `canvas_item.light.SPECULAR_SHININESS`. Godot source: `servers/rendering/shader_types.cpp:333`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `SCREEN_UV` and `FRAGCOORD` in `light()`

Each is the pixel's place, as in `fragment()` (`renderer_canvas_render_rd.cpp:1796-1799`).

The transpiler emits the parameter `screen_uv` of `light_compute`, and the pixel's window coordinate as in `fragment()`. Rows: `canvas_item.light.FRAGCOORD`, `canvas_item.light.SCREEN_UV`. Godot source: `servers/rendering/shader_types.cpp:332`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `UV`, `TEXTURE` and `TEXTURE_PIXEL_SIZE` in `light()`

Each is the value of `fragment()`: `UV` as `fragment()` left it, and the item's texture and its texel size (`renderer_canvas_render_rd.cpp:1774`, `renderer_canvas_render_rd.cpp:1791-1792`).

The transpiler emits the parameter `uv` of `light_compute`, the texture `color_texture` and the record's texel size. Rows: `canvas_item.light.UV`, `canvas_item.light.TEXTURE`, `canvas_item.light.TEXTURE_PIXEL_SIZE`. Godot source: `servers/rendering/shader_types.cpp:335`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `SHADOW_MODULATE`

`SHADOW_MODULATE` starts at one and tints the shadow colour of a light that casts a shadow (`canvas.glsl:541`). With no shadow it changes nothing.

The transpiler emits the parameter `shadow_modulate` of `light_compute`. Rows: `canvas_item.light.SHADOW_MODULATE`. Godot source: `servers/rendering/shader_types.cpp:344`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `POINT_COORD` in `light()`

`POINT_COORD` is the place in the point, as in `fragment()` (`renderer_canvas_render_rd.cpp:1800`).

The transpiler emits the same point coordinate as in `fragment()`. Rows: `canvas_item.light.POINT_COORD`. Godot source: `servers/rendering/shader_types.cpp:348`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `VERTEX`, `UV` and `COLOR` in `vertex()`

`VERTEX` is the vertex in the item's local pixels, `UV` its texture coordinate and `COLOR` its colour times the final modulate. After `vertex()`, the template moves `VERTEX` by the item's transform and the canvas transform (`canvas.glsl:268-300`).

The transpiler emits the template's locals `vertex`, `uv` and `color`. Rows: `canvas_item.vertex.VERTEX`, `canvas_item.vertex.UV`, `canvas_item.vertex.COLOR`. Godot source: `servers/rendering/shader_types.cpp:269`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `MODEL_MATRIX`, `CANVAS_MATRIX` and `SCREEN_MATRIX`

`MODEL_MATRIX` is the item's transform to the canvas, `CANVAS_MATRIX` the canvas transform to the render target's pixels, and `SCREEN_MATRIX` the pixels to clip space (`renderer_canvas_render_rd.cpp:1777-1779`).

The transpiler emits the template's local `model_matrix` and the block members `canvas_data.canvas_transform` and `canvas_data.screen_transform`. Rows: `canvas_item.vertex.MODEL_MATRIX`, `canvas_item.vertex.CANVAS_MATRIX`, `canvas_item.vertex.SCREEN_MATRIX`. Godot source: `servers/rendering/shader_types.cpp:274`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `VERTEX_ID`, `INSTANCE_ID`, `INSTANCE_CUSTOM`, `CUSTOM0`, `CUSTOM1` and `TEXTURE_PIXEL_SIZE` in `vertex()`

`VERTEX_ID` and `INSTANCE_ID` are the draw's vertex and instance index: a quad batch draws one instance for each rect. `INSTANCE_CUSTOM` is a MultiMesh instance's custom data, and `CUSTOM0` and `CUSTOM1` a mesh's custom arrays, each zero with none (`canvas.glsl:139-188`). `attributesGeometry` takes them as `customs`, four lanes a vertex. It binds only those in the draw's `customsRead`, as `canvas.glsl:12-18` declares no other.

The transpiler emits `vertexIndex`, `instanceIndex` and the template's locals `instance_custom`, `custom0` and `custom1`. Rows: `canvas_item.vertex.INSTANCE_CUSTOM`, `canvas_item.vertex.INSTANCE_ID`, `canvas_item.vertex.VERTEX_ID`, `canvas_item.vertex.TEXTURE_PIXEL_SIZE`, `canvas_item.vertex.CUSTOM0`, `canvas_item.vertex.CUSTOM1`. Godot source: `servers/rendering/shader_types.cpp:277`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `POINT_SIZE` and `POINT_COORD`

A point of a one-point primitive or of a mesh of `PRIMITIVE_POINTS` draws in a points variant, which writes `POINT_SIZE` as the point's size in pixels, 1 when `vertex()` leaves it (`canvas.glsl:268, 300-302`). `POINT_COORD` runs from 0 to 1 across the point, with y down (`renderer_canvas_render_rd.cpp:1800`). three's node shaders write a size of 1 to every point, so a shader that names `POINT_SIZE` draws each point as an instance of six vertices, at the corners of a square of `POINT_SIZE` pixels: `CanvasDraw.emulatesPoints` is then true. `attributesObject` and `primitiveBatchObject` build that draw. A size below 1, 0 or a negative size draws as 1 pixel, as Vulkan draws it.

The transpiler emits `devicePoints`: the square's corner of `vertexIndex` and a varying of it for `gl_PointCoord`, or three's `pointUV` turned for a point of 1 pixel. Rows: `canvas_item.vertex.POINT_SIZE`, `canvas_item.fragment.POINT_COORD`. Godot source: `servers/rendering/shader_types.cpp:272`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `PI`, `TAU` and `E`

Each constant is the number that Godot writes in the text of the shader (`renderer_canvas_render_rd.cpp:1781-1783`).

The transpiler emits `a float literal`. Rows: `canvas_item.constants.PI`, `canvas_item.constants.TAU`, `canvas_item.constants.E`. Godot source: `servers/rendering/shader_types.cpp:265`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `TIME`

`TIME` is the shader time in seconds, with the same sum and wrap as a sky's `TIME`. `writeCanvasBindings(draw, { time })` writes it (`renderer_canvas_render_rd.cpp:1780`).

The transpiler emits the block member `canvas_data.time`. Rows: `canvas_item.global.TIME`. Godot source: `servers/rendering/shader_types.cpp:264`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `skip_vertex_transform` and `world_vertex_coords`

`skip_vertex_transform` leaves the item's transform to `vertex()`. `world_vertex_coords` moves `VERTEX` by the item's transform before `vertex()` instead of after (`canvas.glsl:270-283`).

The transpiler emits the template's defines `SKIP_TRANSFORM_USED` and `USE_WORLD_VERTEX_COORDS`. Rows: `canvas_item render_mode skip_vertex_transform`, `canvas_item render_mode world_vertex_coords`. Godot source: `servers/rendering/shader_types.cpp:354`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## `unshaded` and `light_only`

`unshaded` leaves out the CanvasModulate colour and the 2D lights. `light_only` draws the item only where a 2D light reaches it, so with no light it draws nothing (`canvas.glsl:717-721`, `canvas.glsl:861-863`).

The transpiler emits the template's defines `MODE_UNSHADED` and `MODE_LIGHT_ONLY`. Rows: `canvas_item render_mode unshaded`, `canvas_item render_mode light_only`. Godot source: `servers/rendering/shader_types.cpp:356`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).


## Blend modes

A blend word sets the blend of the item's pass, as on a spatial material. `blend_disabled` writes the colour and its alpha as they are (`renderer_canvas_render_rd.cpp:1502-1516`, `renderer_canvas_render_rd.cpp:1566-1571`).

The transpiler emits the material's blend state from `canvasBlendState(tree)`. Rows: `canvas_item render_mode blend_mix`, `canvas_item render_mode blend_add`, `canvas_item render_mode blend_sub`, `canvas_item render_mode blend_mul`, `canvas_item render_mode blend_premul_alpha`, `canvas_item render_mode blend_disabled`. Godot source: `servers/rendering/shader_types.cpp:355`.

Every row is native on WebGL 2. WebGPURenderer runs the same nodes and is untested (#1788).

