# TextScene Inspector

This glossary names the project's own concepts for parsing Godot text-scene (`.tscn`) files and rendering them with react-three-fiber. It holds no general programming terms.

## Language

### Format & parsing

**TSCN**:
Godot's text scene file format: a sequence of `[heading key=value]` sections of the kinds `node`, `ext_resource` and `sub_resource`.
_Avoid_: "scene file", "godot file".

**Heading** (`godot/variant/tagReader.ts`):
A `[name field=value …]` tag that opens a section, read as `VariantParser::parse_tag` reads it. The tag runs across lines up to its `]`, with comments skipped, and any text after the `]` is the section's body. The core scan reads each one this way, and draws what it can of one Godot refuses.
_Avoid_: reading a heading as one line.

**Node**:
One entry in a scene tree, with a `type`, `name`, parent path, `properties`, optional `instance` reference and `children`, which the parser emits as `TscnNode`.
_Avoid_: "element", "entity".

**Node type** (`type` on a **Node**, a **Live step**'s node and a **node handle**):
The Godot class of a node, under the name that the `type=` field of a heading gives it. In Godot, a node with `instance=` takes the class of the root it instances, whatever its own heading states.
A parsed Node with `instance=` and no `type=` reads `Node`, because its file cannot tell the class. The **Live scene tree** settles it. A node inside a GLB has the class that Godot's glTF importer gives it, whatever three's class is.
_Avoid_: the name of what draws a node. `godotType` or `godotClass` for the field.

**SceneGraph** (`core/SceneGraph.ts`):
The parsed tree of Nodes for one authored root scene, built at parse time and read from `HierarchyContext`.
_Avoid_: "scene tree" for the data structure (it names the UI panel, `SceneTreeViewer`).

**Live scene tree** (`r3f/liveSceneTree.ts`):
The runtime tree the user navigates, in one node-path space. It is the **SceneGraph** roots with **PackedScene instancing** folded in, and the **Imported scene tree** of each **GLB root** below it.
Every consumer that renders a subtree descends this tree, because a **SceneGraph** child list shows an instance as a childless node.
_Avoid_: **SceneGraph** or "scene tree" for this tree.

**Live step** (`LiveStep` in `r3f/liveSceneTree.ts`, from `LiveTree.stepOf`):
One node of the **Live scene tree** as a reader needs it: the node as shown, the **Authored scope** its refs resolve in, and the child groups below it.
A reader takes all three from the one call, because the authored node and its group's scope are the wrong ones for an instance root and for a grafted node.
_Avoid_: reading a node's merge, scope or children in separate calls.

**Live tree snapshot** (`LiveTreeContext` in `r3f/liveSceneTree.ts`, shared by `useSharedLiveTree`):
The **Live scene tree** over one written graph and one snapshot of the loader's caches. A host write or a load can give the readers a new tree. A reader renders when its selection changes.
It reads each scene path once, composes each inherited sub-scene once, and holds the one tree and owner walk that every path question asks.
It also carries the project's **Physics clock**, so one snapshot answers for one project.
_Avoid_: a live tree or a context per consumer, per question.

**Authored scope** (`LiveNode.scope`, read through `scopeOf` and `LiveTree.stepOf`):
The resource pools of the file that wrote a node. A host node grafted into an instanced sub-scene keeps the host's, so its ids resolve there although both files number their resources from 1.
Every reader of the **Live scene tree** resolves a node's refs in its **Authored scope**, never in the pools of the group the node sits in.
_Avoid_: resolving a grafted node's ids in the sub-scene's pools.

**Live scene pass** (`LiveScenePass`, `r3f/liveScenePass.ts`, ADR-0060):
A scene pass that reads the whole **Live scene tree** and answers per live node path, so a NodePath binds across an instance border as Godot's `get_node_or_null` does.
A component reads its result by its own node path, because the nodes of a sub-scene are shared by every instance of it.
_Avoid_: writing a pass's result into a node. A pass that runs before the sub-scenes load, for a path that may cross an instance.

**Node patch** (`NodePatch`, `r3f/nodePatch.ts`, ADR-0060):
The property values a **Live scene pass** lays over one node of the **Live scene tree**, found by the node's live path. `patchedNode` returns the node with its patch over its properties.
_Avoid_: a pass mutating a node it was handed.

**Transform flush** (`replayTransformFlushes` in `godot/scene/transformFlushes.ts`):
One walk of Godot's transform-change list, which sends `NOTIFICATION_TRANSFORM_CHANGED` to each node queued since the last walk. Godot runs three in each process frame and two in each physics tick.
A RemoteTransform pushes each time a flush reaches it, so the RemoteTransform pass replays flushes, not the file order.
_Avoid_: "update", "tick" for a flush.

**Harness frame** (`HARNESS_CAPTURE` in `godot/scene/transformFlushes.ts`):
The process frame at which `pnpm ref:godot` captures a scene whose transforms never hold still. The previewer draws such a scene at this frame, so both sides show the same pose.
_Avoid_: "last frame", "the capture time".

**Relay cycle** (`relayCycles.ts` in `nodes/shared/remotetransform/`):
RemoteTransform relays whose pushes lead back to the first. When the cycle holds a relay in global coordinates, Godot pushes it on every **Transform flush** without end, so the previewer draws the **Harness frame**. A cycle of local relays recurses inside one push, and Godot overflows its stack. The linter warns on each relay of either kind.
_Avoid_: "ring", "feedback loop".

**Physics clock** (`PhysicsClock` in `godot/scene/physicsTicks.ts`):
The two **Project settings** that pace physics ticks: `physics_ticks_per_second` and `physics_jitter_fix`. With the harness's fixed frame rate, they decide how many **Transform flushes** run by the **Harness frame**.
_Avoid_: "tick rate" alone, since the jitter fix moves ticks too.

**Instance name table** (`resources/instanceNameTable.ts`):
An instance root's `%Name` table, which the merge composes as instantiate builds it: the sub-scene's own names, then each host `unique_name_in_owner` setting at its heading, in file order.
The merged node keeps it, and the render path's per-owner tables read it. A `%Name` that the table lacks at the instance root reads the table of the instance's owner next, which the file above answers.
An inherited root's table lands this file's root-owned settings after the base's names, so the base's first claimant keeps a name (`node.cpp:2222-2233`). The parse answers a path below this file's claimant as unknowable.
A setting whose `owner=` walk enters one instance, and whose `owner_uid_path=` names an owner in another or the file root, carries an **Owner hand-off**.
_Avoid_: a second composer of an instance's table.

**Owner hand-off** (`OwnerHandOff`, `resources/ownerHandOff.ts`):
The link between a setting in the table of the instance an `owner=` walk enters and its copy in the table of the owner the `owner_uid_path=` finds. Godot takes the trail's owner only where the walk finds no node (`packed_scene.cpp:157-168`).
The first instance collapses before the second, and its graft reports what it decided for each hand-off. The copy lands only where the walk found nothing. Where the trail's owner is the file root, the live tree decides the claim, and the parse answers a path through that `%Name`, or below its claimant, as unknowable.
_Avoid_: deciding the owner in the parse, which cannot see the instance.

**ExtResource**:
An external file reference, written `ExtResource("id")` and declared by an `[ext_resource]` heading with a `uid=` and a `path="res://…"`.
_Avoid_: "asset", "import".

**Import sidecar**:
The `.import` file Godot writes beside a source asset to record its importer and parameters.
No scene references it, so a missing one is an ordinary outcome and not a **Missing resource**.
_Avoid_: "import file" for the asset itself.

**Picture size** (`resources/formats/theoravideo/pictureSize.ts`):
The width and height an Ogg Theora file's identification header states for its visible picture, inside the larger coded frame. A `VideoStreamPlayer` takes it as its texture size, and as its minimum size while `expand` is off.
_Avoid_: "video size" and "frame size", which suggest the coded frame.

**Imported mip chain** (`resources/processing/mipChain.ts`):
The levels Godot's texture importer builds on the CPU for an image whose **Import sidecar** sets `mipmaps/generate`: each level averages the bytes of the one above, renormalised for a normal map.
The texture carries them as its own levels, so the GPU builds no chain over them.
_Avoid_: "mipmaps" for a chain the GPU generates.

**Noise mip chain** (`resources/textures/noisetexture2d/pixels.ts`):
The **Imported mip chain** of a NoiseTexture2D whose `generate_mipmaps` is on, built in the noise job beside the pixels. No level is renormalised.

**Stored mip chain** (`resources/textures/image/decode.ts`):
The levels below the top one that a saved `Image` holds in its bytes when its `mipmaps` is on, down to 1 × 1.
The texture uploads them as saved and builds none, so a level that is not the average of the one above draws as saved.
_Avoid_: **Imported mip chain** for a saved `Image`, whose levels no importer built.

**Roughness limiter** (`resources/processing/roughnessLimit.ts`):
The pass Godot's texture importer runs on a roughness map's **Imported mip chain** when its **Import sidecar** names a normal map: each level's roughness rises by the spread of the normals it covers.
_Avoid_: the bare name for the **Screen-space roughness limiter**.

**Screen-space roughness limiter** (`godot/rendering/roughnessLimiter.ts`):
The shader step that raises a pixel's roughness by how far its normal differs from the normal of its pixel pair.

**Scene shading** (`SceneShading`, `godot/rendering/sceneShading.ts`):
The two project settings a renderer builds every scene shader with. `force_vertex_shading` lights each surface at its vertices, as `render_mode vertex_lighting` does. Specular occlusion `enabled` off acts as `specular_occlusion_disabled` on each surface.
_Avoid_: "shading mode", which is one BaseMaterial3D's property.

**Texture view** (`resources/textures/textureView.ts`):
The texture a consumer samples: a shared source with the sampler state the consumer states laid over it.
It is the source itself when the source already samples that way, and one clone that the consumer owns when it does not.
_Avoid_: "texture clone", which names how a view is made, not what it is.

**Texture copy** (`shaders/uniforms/textureCopies.ts`):
The texture a translated shader samples: one copy of a material texture for each sampler state, with its own `Source`, that follows the texture's updates.
Every holder of one sampler state shares the copy, and the last holder to let it go frees it. Godot binds the texture itself with the sampler a draw picks.
_Avoid_: "texture view" for it, which is the classic path's clone.

**Uniform block node** (`shaders/uniforms/uniformBlock.ts`):
A `uvec4` array in a uniform block of its own, bound before each draw to a buffer that uploads only when its words change (ADR-0101).
The canvas `light_array` is one.

**Global uniform buffer** (`GlobalShaderUniforms`, `shaders/uniforms/globalShaderUniforms.ts`):
Godot's one buffer of `vec4` slots that every translated shader reads as `global_shader_uniforms`: the project's `buffer_size` slots (65536 by default) in an RGBA32UI texture.
Each WebGL context holds a buffer of its own, sized by the project it draws, as Godot gives each RenderingDevice its buffer.
A write marks its row of 1024 slots dirty. The next draw in each renderer uploads only the dirty rows, or the whole buffer when a quarter of the rows are dirty.

**Global shader parameter** (`GlobalParameters`, `shaders/uniforms/globalParameters.ts`):
A name, a type and a value from the project's `[shader_globals]` section, held in slots of the **global uniform buffer** that every material with a `global uniform` of that name reads.
A material holds only the slot index, so a name the project does not declare reads slot 0.
The active ShaderGlobalsOverride's `params/<name>` replaces the value while it stays in the tree.
_Avoid_: "global uniform" for the value: a `global uniform` is the declaration in a shader.

**Instance uniforms** (`InstanceUniforms`, `shaders/uniforms/instanceUniforms.ts`):
One GeometryInstance3D's or canvas item's values of the `instance uniform`s its materials declare: 16 slots of the **global uniform buffer**, whose first slot the draw's instance record holds.
The node's `instance_shader_parameters` set the values, and a name no value sets takes the default of the first material that declares it.
_Avoid_: "per-instance uniform" for a value a material sets, which every node that draws the material shares.

**Template block** (`shaders/template/templateBlock.ts`):
A template's interface block, or a plain array uniform, held as a uniform block node at std140, with a writer for each member a binding writes (ADR-0102).

**Draw hook** (`DrawHooks` in `shaders/template/templateUniforms.ts`):
Work a draw does once, in the update of its block nodes, before its uniform blocks upload: for example `bindCanvasData` (ADR-0102).

**Mipmap bias** (`r3f/materials/godotMipmapBias.ts`):
The offset a viewport adds to the mip level that each of its 3D material samplers picks: the project's `texture_mipmap_bias`, or a SubViewport's own.
It changes only a texture that has levels to choose between.
_Avoid_: "LOD bias", which suggests mesh level of detail.

**Anisotropic filtering level** (`r3f/viewportAnisotropy.ts`):
The `Viewport.AnisotropicFiltering` value, 0 to 4, that sets `1 << level` taps for a texture on an anisotropic `texture_filter`: the project's `anisotropic_filtering_level`, or a SubViewport's own.
Like the **Mipmap bias**, each 3D draw applies the level of its viewport, so one texture samples at a different level in each viewport. A canvas draw keeps Godot's default of 4 taps.

**Unwrap cache**:
The `.unwrap_cache` file Godot's importer writes beside a source asset it unwraps for lightmaps: each mesh's UV2 layout, keyed by the MD5 of the mesh as the unwrap received it.
Like an **Import sidecar**, no scene references it, and a missing one is an ordinary outcome.
_Avoid_: "lightmap cache", which suggests the baked lightmap.

**Lightmap atlas** (`resources/lightmapgidata/build.ts`):
Every layer of a bake's lightmap textures, stacked in order into one texture array. A surface reads its own slice of it through UV2.
_Avoid_: "lightmap texture" for the whole stack: a bake can save several.

**Shadowmask** (`r3f/lightmap/lightmapProgram.ts`):
The second atlas a bake saves, one byte per texel: how much of a sun's light reaches that texel. A LightmapGI's shadowmask mode sets how it meets the sun's real-time shadow. Replace puts it in the place of the real-time shadow where that fades out, Overlay multiplies it with the real-time shadow, and Only uses it alone.
_Avoid_: "shadow map", which is the real-time depth map of a light.

**Stored depth** (`shaders/language/storedDepthReads.ts`):
The depth three writes in a texture, where Godot's shader expects its own depth. A program that reads such a texture maps each read: a compare takes the reference in three's depth, and a raw read decodes the depth and maps it to Godot's (ADR-0094). The directional shadow atlas is the one stored depth, read as `g = 1 - t`.
_Avoid_: "shadow depth" for the stored value, which is three's depth, not Godot's.

**Lightmap assignment** (`r3f/lightmap/sceneLightmaps.ts`):
The LightmapGI a node takes its light from, with the node's entry in that bake: its UV scale and slice. It is the last LightmapGI in ready order whose data names the node (ADR-0054). The instance holds it, not a surface: `instanceLightmap` (`r3f/lightmap/instanceLightmap.ts`) reads it for a GeometryInstance3D base and for a mesh of a GLB clone.

**Project settings**:
`project.godot` at a project's `res://` root, read under the names `ProjectSettings.get_setting()` uses.
Only settings the previewer honours get a typed reader, and a scene without the file renders at Godot's defaults.
A reader takes a setting through its feature overrides (`projectSetting`), such as `rendering_method.pc`. The features are those of a game that the desktop editor runs, in the web previewer too.
The **In-game mode** reads them under the project's **override files**, and the editor's modes do not.
_Avoid_: "config file" for a `.tscn`. A general settings store.

**Override file** (`godot/project/overrideFiles.ts`):
A settings file that a game loads over `project.godot`: `res://override.cfg`, then the file that `application/config/project_settings_override` names. Godot's editor loads neither. A missing one is no **Missing resource**.
_Avoid_: "feature override" for it, which is one setting under a feature's suffix.

**Project default font** (`resources/fonts/font/projectFonts.ts`):
The font that the **Project settings** name in `gui/theme/custom_font`. A font lookup that no theme answers ends at it, before the bundled Open Sans. A path that does not load keeps the bundled font and is a **Missing resource**.
_Avoid_: "custom font", which a node's `theme_override_fonts` also is. "fallback font" for the bundled one.

**BMFont**:
A bitmap font a `FontFile` loads from an AngelCode `.fnt` or `.font` descriptor and the page images it names. Each glyph is a rectangle of a page, drawn at the font's fixed size and scaled to the requested size by its scale mode.
_Avoid_: "sprite font", "pixel font".

**Fallback chain** (`fallbackChain` in `r3f/controls/native/text/sceneFontResolution.ts`):
The faces a font tries for each glyph, in order: its own face, then each of its `fallbacks` and theirs, depth first (`Font::_update_rids`). The shaper draws a character from the first face that has it. A character no face has stays in the first face.
_Avoid_: "fallback font" for the bundled Open Sans, which is the **Project default font**'s last resort.

**Settled font** (`SettledFont` in `r3f/controls/native/text/settledFonts.ts`, `readSettledFont` in `sceneFontLoader.ts`, `useSettledFont`):
A font of the scene once the face of each font of its **Fallback chain** has loaded: its face, with the chain's faces as its fallbacks, and the chain. Each preview loads its fonts through the settled fonts its `ResourceLoaderProvider` holds (`settledFonts.ts`). A settle there wakes the readers of that font in that preview, and no reader of another preview. Until then the font is loading and draws nothing. No font set is none, and draws the bundled font.
_Avoid_: "the font metrics" for the whole answer, which holds the chain too.

**Cluster** (`GlyphPlacement.char` and `sourceIndex` in `r3f/controls/native/text/textLayout.ts`):
The characters of a run that draw as one unit: a base and the marks typed after it, or the characters of a **Shaped glyph**. The layout places each cluster once, with the cluster's text as its `char`. A line break and a reveal step fall only at the edge of a cluster, as Godot's glyph `start` and `end` set them.
_Avoid_: "grapheme", which Unicode segments by other rules.

**Shaped glyph** (`RunCluster` in `r3f/controls/native/text/glyphRun.ts`):
A glyph the `GSUB` lookups of a run give a **Cluster** in place of the `cmap` glyph of each character: a ligature, or a glyph a contextual lookup swaps by its neighbours. Godot shapes each span's run whole (`text_server_adv.cpp:7401`), so a lookup reads every character of the run. The cluster takes the glyph's own advance and draws by its glyph id.
_Avoid_: "ligature" for a swap of one character, which joins nothing.

**Decomposed glyph** (`normalisedCharacters` in `r3f/controls/native/text/canonicalGlyphs.ts`):
A **Cluster** that HarfBuzz's normalisation draws as other characters of the face: a character the face lacks splits into a base and marks by its canonical decomposition, the marks sort by combining class, and a typed base and mark join into the composite the face has (`canonicalGlyphs.ts`). Each mark sits at the offset of the face's `GPOS` mark lookups (`markPositioning.ts`), or against the ink of the base where the face has no `GPOS` script (`fallbackMarkPositioning.ts`). The face then counts as having the character, so its cluster stays in the face and out of the **Fallback chain**.
_Avoid_: "composed glyph", which names one step of it.

**Drawn-apart character** (`FontMetrics.drawsApart` in `r3f/controls/native/text/fontMetrics.ts`):
A character the layout draws as a glyph of its own, outside the run shaping, at the advance its face gives the character: the `[img]` and `[hr]` placeholder of a RichTextLabel. Godot gives an embedded object such a glyph, as wide as the object (`text_server_adv.cpp:7368-7387`). The run shaping is the one source of the advance of every other glyph, so a face wrapper changes an advance only through this.
_Avoid_: "image glyph", which names one use of it.

**Project fonts** (`resources/fonts/font/projectFonts.ts`):
The two files the **Project settings** name for every font lookup, the project theme (`gui/theme/custom`) and the **Project default font**, with the **Default theme table** at the project's `gui/theme/default_theme_scale`. The Control solve tree, TextMesh and Label3D each resolve them from one source.
_Avoid_: "theme context", which Godot's `ThemeContext` also names.

**Default theme table** (`defaultThemeAt` in `godot/scene/defaultTheme/defaultTheme.ts`):
Godot's default theme (`ThemeDB.get_default_theme()`) at one theme scale: the colours, constants, font sizes and StyleBoxes of each type it holds, as plain data. The theme lookup reads it last, after every scene and project Theme, so a Control reads `n.colors`, `n.constants` and `n.styleBoxes` with no fallback of its own. `defaultTheme.godot.json` holds Godot's own values, and a test compares the table with them.
_Avoid_: "fallback theme", which Godot's `ThemeDB.get_fallback_theme()` names: the theme a lookup reads after the default theme, which answers `Color()` or 0 for an item no theme holds.

**Default-theme variation** (`DEFAULT_THEME_VARIATION_BASES` in `godot/scene/defaultTheme/variations.ts`):
A `theme_type_variation` that Godot's default theme registers, such as `FlatButton` or `HeaderSmall`, with its base type. A Control that names one reads its items under the variation and its base before its own class, after every scene and project Theme. The **Default theme table** holds its items.
_Avoid_: "style variant". "scene variation" for one a scene Theme registers, which `ThemeResource.typeVariations` holds.

**Style face** (`nodes/2d/ui/richtextlabel/styleFaces.ts`):
The font a RichTextLabel draws a `[b]`, `[i]` or `[b][i]` span in: the theme's `bold_font`, `italics_font` or `bold_italics_font`. Where no theme sets the key, it is a `FontVariation` over the **Project default font** with embolden 1.2, skew 0.2, or both.
_Avoid_: "synthetic bold" for a face a theme sets.

**Glyph painter** (`GlyphPainter` in `r3f/controls/native/text/glyphPainter.ts`):
The one rasteriser that draws every glyph of a canvas text run. The run takes it by its face: a face with outlines takes the outline painter (`outlineGlyphPainter.ts`), which draws each glyph from its contours and a glyph with no contour as nothing. A face whose outlines the previewer cannot read takes the browser text painter (`browserTextPainter.ts`), the only code that calls `fillText` or `strokeText`. A face with neither takes the blank painter, which draws nothing. The painter also gives the reach and the quad rectangle of each glyph (ADR-0077).
_Avoid_: "the text path" or "the bitmap path" for one glyph of a run: a run never mixes the two.

**Glyph hinting** (`r3f/controls/native/text/sfntOutlines.ts`):
How a glyph's outline is fitted to the pixel grid at its font size before TextMesh tessellates it, as FreeType does when Godot loads it. A TrueType font with its own hinting programs runs them, a CFF font uses its charstring hints, and any other TrueType font goes through the **Auto-hinter**.
_Avoid_: "font smoothing" or "antialiasing", which act on the rasterised glyph.

**Auto-hinter** (`r3f/controls/native/text/autofit/`):
FreeType's hinter that finds a glyph's stems and blue zones from the outline alone, per script. It takes a TrueType font with no font program and a control value program of at most 7 bytes, and any font that is not tricky when its `FontFile` sets `force_autohinter`.
_Avoid_: "autohint" as a verb for the native TrueType hinter.

**Text paragraph** (`TextLineLayout.paragraphIndex` in `r3f/controls/native/text/textLayout.ts`):
The text up to a separator, which Godot shapes as its own `TextParagraph`: a `\n` ends one in a Label (`paragraph_separator`) and in a RichTextLabel. Autowrap splits a paragraph into lines, and `justification_flags` count their lines inside the paragraph, so each fits or skips its own last line (`justifyParagraphs`).
_Avoid_: "line" for it, and a count of lines over the whole text.

**Paragraph inset** (`TextLineLayout.indentPx` in `r3f/controls/native/text/textLayout.ts`, set by `nodes/2d/ui/richtextlabel/listing.ts`):
How far a RichTextLabel paragraph sits from the edge its text starts at: the margin of every `[indent]`, `[ul]` and `[ol]` around it, plus the width of its list's widest **List marker**. The paragraph wraps and aligns in the width left of it (`l.indent`).
_Avoid_: "indent" for the sum, which names the tag and its margin alone.

**List marker** (`ListMarker` in `nodes/2d/ui/richtextlabel/listing.ts`):
The bullet or number a `[ul]` or `[ol]` item draws before its first line (`text_prefix`). It is shaped in the item's font, drawn at the line's top and right-aligned against the text, and an empty item draws one too.
_Avoid_: "prefix", which is the engine's name for the marker's text.

**Text buffer** (`textBufferPlacement` in `r3f/controls/native/text/textOverrun.ts`, which `trimSoloLine` trims by):
A Control's own `TextLine` or `TextParagraph`, its `text_buf`, which Button, LinkButton, the FoldableContainer title and each ItemList item draw. Its fill draws in the set direction (`shaped_text_draw`) and its outline in the **inferred direction** (`shaped_text_draw_outline`), so a trimmed AUTO line that resolves right-to-left draws a different glyph set in each. Label draws its own lines in the inferred direction for both.
_Avoid_: "text line" for it, which names one shaped line.

**Inferred direction** (`TextLineLayout.isRtl`):
The direction the text server resolves for a paragraph, `shaped_text_get_inferred_direction`: the set direction, or for AUTO the direction of the first strong character. The overrun trim always cuts by it (`text_server_adv.cpp:6053`).
_Avoid_: "set direction" for it, which is the `text_direction` a Control passes.

**Asset re-import**:
What the previewer does in place of Godot's import pipeline: it loads the source asset (`.gltf`, `.glb`, `.obj`) and re-derives the scene from it.
ADR-0028 holds the decision and the allowlist of **Import sidecar** parameters it honours.
_Avoid_: "Godot's importer" for this.

**SubResource**:
An embedded resource, written `SubResource("id")` and declared by a `[sub_resource]` heading in the scene's internal-resources list.
_Avoid_: "asset", "inline resource".

**Sub-resource path** (`resources/subResourcePath.ts`):
`res://file.tres::SubId`: Godot's notation for a **SubResource** of a `.tres` other than the previewed scene (ADR-0046).
The whole address is the resource identity, and only its `filePath` half reaches the byte layer, because only real files can be fetched.
_Avoid_: "composite path", "synthetic path". A `fetch` of the whole address.

**Resource section** (`resources/resourceSection.ts`):
The part of a parsed `.tres` that a path addresses: the `[resource]` body for a plain path, or the named `[sub_resource]` for a **Sub-resource path**.
_Avoid_: "the resource" or "the body" for a `[sub_resource]`.

**ParsedResource** (`parser/parsedResource.ts`):
The one parsed form every Godot resource serialisation normalises to: the header type, the resource tables and the `[resource]` body as raw value strings.
The slice's `decode.ts` owns what the values mean.
_Avoid_: decoding values at parse time.

**Scoped reference** (`ScopedReference`, `resources/reading/scopedReference.ts`):
A reference on its way to a read: the `SubResource`, `ExtResource` or `res://` text, the tables it resolves in, the file those tables belong to, and whether every holder passed on the way is local to scene.
A node's own property starts one with `nodeReference`, in the tables of the file that wrote the node (ADR-0051). A caller that holds a resource's tables but no snapshot read yet starts one with `referenceHeldBy`, which the source scan lists.
_Avoid_: a bare reference string handed past the tables it belongs to.

**Held resource** (`HeldResource`, `resources/reading/read.ts`):
A resource as a decode receives it: its class, its raw property strings, its address, and how it is held. It exposes no table, so a decode reads a nested reference only through `Follow`.
A file the loader imports, not parses (an image, a mesh), is held as the class `IMPORTED_FILE`, with no properties and the file as its address.
A file of a kind that reads its files whole is held the same way, with the class its `[ext_resource]` states.
_Avoid_: "scoped resource" for this. A `ScopedResource` carries the tables.

**Resource kind** (`ResourceKind`, `resources/reading/read.ts`):
One decode for one family of Godot classes, for every origin, with the classes it accepts. `CURVE_2D`, `CURVE_3D`, `CURVE`, `GRADIENT`, `PARTICLE_PROCESS_MATERIAL`, `PARTICLES_SHADER_MATERIAL` (a ShaderMaterial of `shader_type particles`), `SHAPE_2D`, `OCCLUDER_POLYGON_2D`, `NAVIGATION_POLYGON`, `FAST_NOISE_LITE`, `IMAGE`, `TEXTURE_2D`, `TEXTURE_3D`, `MATERIAL`, `SKY`, `ENVIRONMENT`, `CAMERA_ATTRIBUTES` and `FONT` are kinds. `MATERIAL` accepts every Material class and declines one the previewer does not build, the same from either arrival (ADR-0041).
A kind that **reads its files whole** (`readsFilesWhole`) takes a file's value from a loader processor through `Follow.loaded`, and decodes only a resource built into a file's text. `FONT` is one: the font processor reads a font file with its import sidecar and the fonts it names.
_Avoid_: one decode for each origin.

**Resource snapshot** (`ResourceSnapshot`, `resources/reading/read.ts`):
One consistent view of what the loader holds. Each read on it answers `loaded`, `none`, `pending` or `unavailable`, and records each file it touched, a miss included.
_Avoid_: reading the loader's cache directly in a reader.

**Snapshot host** (`describeSnapshotHost`, `resources/reading/snapshotHost.testkit.ts`):
Code that owns snapshots for a reader: it requests and pins each file the reader's reads touched, runs the reader again when one of them loads, fails or reloads. The hook host is the one behind `useNodeResource`, and `useSnapshotHost` runs any reader on it. The Control solve reads its fonts through `useSnapshotHost`. The live files (`r3f/liveFiles.ts`) are the host of the live scene tree, its passes and `useLiveFilesRead`: one snapshot for each loader that all of them share.
_Avoid_: a reader that requests, pins or reports a file itself.

**UID reference**:
Godot 4's stable `uid://…` identifier, which the previewer ignores because every ExtResource here pairs it with an authoritative `res://` path.
_Avoid_: "id".

**Lenient parser** (`TscnParser`):
The recovering parser for rendering, which logs issues, emits what it can and keeps unknown Node types.
_Avoid_: "the parser".

**Strict parser** (`StrictTscnParser`):
The validating parser for linting, which reports every syntax and format error as a `ParseError` with line and column through a **ParseObserver**.
_Avoid_: "validator".

**ParseObserver** (`parser/TscnParserCore.ts`):
The optional hook **seam** (`onError`, `onSectionStart`, `onProperty`, `onSectionBuilt`) on the one shared scanning loop.
The lenient parser passes none, and the strict parser passes one that collects errors and runs validators.
_Avoid_: "callback API", "strict mode flag".

**Seating** (`seatScene` in `parser/sceneTreeBuilder.ts`):
The scene tree the `[node]` headings form once each sits under the node its `parent=` names, in declaration order as instantiate places them, every owner's `%Name` claims and releases in file order, and the one walk that resolves a root-relative node path over it.
Both parsers seat through it, the linter and the **Language-feature engine** read the node each heading sits under (`seatedParents`) for `parent=` and resolve every **Connection end** through its walk, and every `%Name` reader, the instance graft included, reads its claims.
_Avoid_: a second path table or `%Name` claim table over the headings.

**Connection end** (`connectionEndResolver` in `parser/connectionEnd.ts`):
The `from=` or `to=` of a `[connection]` heading, and the node it names: the node its simplified path walks to in the **Seating**, else the heading its `from_uid_path=` or `to_uid_path=` lands on.
The linter and the **Language-feature engine** both resolve an end through the one resolver.
_Avoid_: resolving an end by path alone in one reader and with the id trail in another.

**Value decoder** (`parser/valueParsers.ts`):
The lenient parser's shared primitives (`intOr`, `floatOr`, `parseOptionalFloat` and the others) that read a raw property string into a typed scalar or vector.
The grammar is shared, but the absent/error contract may **fork** per slice.
_Avoid_: per-node `intOr` or `floatOr` copies. "validator". `FLOAT_PATTERN_SOURCE` in a validator (it refuses `inf` and `nan`, which Godot writes).

### Linting

**Diagnostic**:
One linter finding: a **Severity**, a message, the node, the name of the check and usually a line and column.
A finding with no line is about the whole file.
_Avoid_: "error" for a diagnostic of unknown severity, "issue".

**Validator** (format check):
A per-property format or range check that judges one property's value alone during strict parsing and inherits down the node base-type chain.
Its **Severity** comes from what the engine does (`linter/validators/v/grounding.ts`), and its **Diagnostic** is named `format:<property>`, with the key as the file writes it.
_Avoid_: "validator" for a **Value decoder**.

**Property descriptor** (`godot/classdb/propertyDescriptor.ts`):
What this repository knows about one Godot property: its ClassDB capture row (Variant type, hint, hint string, the setter's argument type, whether it has a setter) and an optional **Hand row**.
A key no hand **Validator** answers takes the check its descriptor implies (`linter/descriptorValidator.ts`), so a class needs no hand table to be checked.
_Avoid_: "property info", "schema".

**Hand row** (`PropertyFacts`, registered with `registerPropertyFacts`):
The part of a **Property descriptor** that states only what the engine source says and ClassDB cannot report: the setter's refusal with its `file:line`, a message, or the enum constant names.
_Avoid_: a hand row that restates a hint or a C++ width, or one under a key a hand **Validator** answers, where nothing reads it.

**Format-only validator**:
A **Validator** marked `formatOnly`, which cites nothing because it refuses only unreadable text or a whole value of a type the slot does not convert.
The `formatOnlyCorpus` ledger checks that it never errors on a literal Godot stores.
_Avoid_: `formatOnly` on a refusal of a value the setter receives.

**Lint rule** (semantic check):
A per-node-type check on the parsed scene for a condition no single property settles, matched to its exact node type with no base-type inheritance.
_Avoid_: bare "rule" for a **Validator**.

**Resource rule** (`linter/ResourceRuleRegistry.ts`):
A per-resource-type check on one `[sub_resource]` or `.tres` body, for a condition Godot reports when it loads that resource, whatever holds it. It reports once per section, on the line of the property it names, and declares its **Rule arm**s in `emits` as a **Lint rule** does.
_Avoid_: a **Lint rule** on each node that holds the resource.

**Raw view** (`RawNode`, `RawScene` in `parser/types.ts`):
A node or scene with `rawProperties` and no `properties`, which is what a **Lint rule** receives. Both parsers publish the same `rawProperties`, so a helper typed on the view reads the same values from either tree.
_Avoid_: reading `properties` in a rule, or casting it to a string map.

**Heading facts** (`HeadingFacts` in `parser/types.ts`):
What the `[node]` and `[connection]` headings state that the scene tree does not hold: orphaned nodes, a root with a `parent=`, `parent=""` headings, each connection heading, the **Connection end** resolver over them and instances outside a node body.
Only the linter reads them, so only the strict parser's `StrictScene` carries them. The strict parser builds them from the headings the core returns beside the scene and from its own observer.
_Avoid_: putting a linter-only field on `TscnScene`.

**Re-rooted node** (`reRoot` in `parser/sceneTreeBuilder.ts` and in `resources/seatEscaped.ts`):
A node whose `parent=` path names nothing and which Godot moves under the scene root, renamed `<path>#<name>`. The tree builder does the same on a copy of the heading's node, which keeps the heading's name in `authoredName`. A path through an instance is walked by the live tree, where the instance's graft hands the node back and the file that wrote it re-roots it.
A node below it re-roots on its own, since the old path no longer exists. Godot does not re-root in a scene it refuses to instantiate, nor where a `parent_id_path=` lands the node.
_Avoid_: "dropped node", which names a node left out of the tree.

**Landed node** (`seatLanded` in `parser/sceneTreeBuilder.ts`):
A node whose `parent=` path names nothing and whose `parent_id_path=` finds a heading of this file or a node in the content of an instance. Godot seats it under that node and keeps its name (`packed_scene.cpp:161-163`).
The **Seating** does the same, and still counts the node among the orphans, since it is not at the path it declares.
_Avoid_: "re-rooted node" for a node that keeps its name.

**Content trail** (`followContentTrail` in `godot/scene/packedScene.ts`):
The ids of an `owner_uid_path=` or `parent_id_path=` that follow the id of an instance heading. The trail continues in that instance's scene, and in its base scene where its own headings lack the id (`packed_scene.cpp:1947-2005`).
The **Seating** seats the node under the instance heading with the rest of the trail, and the instance's graft follows it over the cached scene. A trail that finds nothing there re-roots the node and gives it no owner. A `parent=` or `owner=` walk that enters an instance and finds nothing takes the trail the same way, through an **Owner hand-off** where the owner is outside that instance.
_Avoid_: resolving the ids of a trail against the headings of one file alone.

**Rule arm** (`linter/ruleArms.ts`):
One diagnostic a **Lint rule** or a **Resource rule** can report, declared with its rule name, its **Severity** and the `EmitGrounding` that fixes that severity.
A rule reports only through its arms (`reportArm`, `armDiagnostic`), and `armEmits` derives its `emits` from them.
_Avoid_: a hand-written diagnostic object in a rule.

**Indexed family** (`IndexedFamily` in `godot/classdb/indexedFamily.ts`):
The array a class serialises as `<prefix><N>/<leaf>`, declared once with its prefix, index parse, count key and out-of-bounds policy. The family validator, the past-count **Lint rule** or **Resource rule** and the parser grouping all derive from that declaration.
_Avoid_: restating a prefix, a count key or a policy beside a validator or a rule.

**Range advisory** (`linter/rangeAdvisory.ts`):
A warning **Lint rule** that the shared `rangeAdvisories` combinator emits when one numeric property falls outside a table of cited thresholds.
_Avoid_: a range advisory that errors. A cross-field check as a range advisory.

**Severity**:
One of three levels, fixed by what the engine does with the value (ADR-0032, `severityFixedBy`), never chosen per rule.
An **error** means Godot refuses or alters the value or cannot load the file, or a rule threw. Only an error fails the CLI and CI.
A **warning** means the value is legal but suspect: Godot's editor warns about it, it sits outside the property's editor hint, or the claim is about the file.
An **info** means the engine reads the value and leaves it inert (`engine-inert`), or the finding is about this previewer rather than the scene.
_Avoid_: advisory conditions as errors. Severity as presentation.

**Live lint, settled render**:
The cross-host contract that every lint surface describes the text as typed, while the rendered scene follows committed text.
_Avoid_: gating lint on a clean parse. Rendering the raw mid-edit buffer.

**Instance-opaque linting**:
The rule that existence checks never look inside an instanced sub-scene, so a reference across an `instance=` boundary stays silent.
_Avoid_: resolving instance internals in the linter.

**Viewport scope**:
The nearest Viewport ancestor of a node, or null for the scene's own viewport, which bounds per-viewport state such as the current-camera slot.
An ancestor of unknown type puts the node in no scope.
_Avoid_: a per-viewport rule scoped to the whole scene.

### Language features

**Language-feature engine** (`languageFeatures/`):
The React- and THREE-free core area that answers editor requests for one `.tscn`: hover, completion, quick fixes, folding, document highlights and the references of a `res://` path.
It reads the text through a **ParseObserver** on the scanning loop, seats the `[node]` headings through the **Seating**, and reads the `godot/` captures.
Every result is host-neutral with zero-based ranges, so the VS Code extension and the `tscn-lsp` server share it (ADR-0049).
_Avoid_: "LSP" for the engine. LSP names the protocol, which the `tscn-lsp` server speaks. "Language service".

**Res root** (`resources/resRoots.ts`):
The directory a scene's `res://` paths resolve under: the nearest `project.godot` above the scene, else the scene's own directory when it lies inside the workspace, else none.
A scene with the second kind is a loose scene, and Godot has no `res://` for it.
_Avoid_: "project root" for the second kind.

**Agent tool**:
A tool the VS Code extension registers through `vscode.lm` for a coding agent in chat.
The agent tools lint a scene, read its node tree, open or capture its preview, and list its missing resources.
_Avoid_: "action" for an agent tool.

**Preview visibility** (`r3f/contexts/PreviewVisibilityContext.tsx`):
Whether the host shows the preview: the VS Code panel's `visible`, or the web page's `document.visibilityState`.
A hidden preview renders no frame and runs no frame callback, except while its scene still loads.
A capture of a hidden preview renders one frame with no time passed.
_Avoid_: "active" for a VS Code panel, which means it has focus. A panel in an unfocused window is still visible.

### Code organisation

**Vertical slice**:
All code for one Node type in one folder: parser, linter, formatter, render component and tests.
_Avoid_: "module", "feature folder".

**Resource slice**:
All code for one resource type in `resources/<category>/<type>/`, the resource-side sibling of the **Vertical slice** (ADR-0031).
A Godot-text slice splits a pure `decode.ts` from `build.ts`, and a foreign-format slice declares its real parser instead.
_Avoid_: "processor" for the slice. A hollow `decode.ts` on a foreign format.

**Godot surface**:
One triangle surface in Godot's mesh arrays: positions, normals, tangents, UV and UV2, with front faces clockwise and V from the image top.
A decoded ArrayMesh, a PrimitiveMesh builder and a CSGMesh3D brush share it, and `godotSurfacesGeometry` alone turns it into three's winding and V.
A PointMesh builds the one surface that is not triangles: a single position with no indices, flagged `isPoints`, which three draws as `THREE.Points`.
_Avoid_: "three-space surface". "mesh data".

**React-free linter boundary**:
The invariant that the linter bundle never imports React or THREE, even transitively, which a **conformance guard** checks on the import graph.
_Avoid_: "linter isolation".

**Slice entry points**:
The three thin registration files per slice: `index.ts` (parser and formatter), `index.linter.ts` (validators and lint rules, `.ts` only) and `index.r3f.ts` (the only importer of `./Component`).
_Avoid_: "barrel" (it names `parser/TscnParser.ts`, `r3f/nodes/index.ts`, `linter/index.ts` and `resources/sliceRegistrations.ts`).

**NodeRegistry**:
The parser-domain singleton that maps `typeName` to `{parser, propertyFormatter}`, filled by side-effect imports in `TscnParser.ts`.
_Avoid_: "parser registry".

**NodeComponentRegistry**:
The render-domain singleton that maps `typeName` to a React component, which `NodeDispatcher` consults before it falls back to `GenericNodeFallback`.
_Avoid_: "renderer registry".

**ControlComponentRegistry**:
The 2D-UI analogue of NodeComponentRegistry, which maps a Control `typeName` to a native canvas painter and falls back to the outline `ControlFallback`.
_Avoid_: "UI registry", "DOM component".

**Seam**:
The place where a module's interface lives, so behaviour can change behind it without an edit to the callers.
Two adapters make a seam real, and one makes it hypothetical.
_Avoid_: "boundary". A seam nothing varies across.

**Depth**:
How much behaviour a caller or test can exercise per unit of interface it must learn.
_Avoid_: bare "depth" for a dependency-chain distance or a test suite's size.

**Conformance guard**:
A test that walks a registry or scrapes source to prove every registered thing has its promised shape (`barrelCompleteness`, `parserBarrelCompleteness`, `resourceSliceConformance`, `baseChainCompleteness`, `reactFree`, `noDependencies`, `engineFactRoutes`, `packageExports`).
Its failure list is the work list, and a green guard proves only what it scraped.
_Avoid_: a per-slice test as a substitute. "coverage" for a guard.

### Rendering

**Start frame** (`resources/textures/animatedtexture/decode.ts`)
The frame index that an AnimatedTexture holds after its file setters run and before its first draw.

**AnimatedTexture player** (`resources/textures/animatedtexture/player.ts`)
The view's playback state and texture bindings for one AnimatedTexture. It shares a frame clock across readers with different samplers.

**NodeDispatcher**:
The recursive walker that turns SceneGraph root Nodes into a react-three-fiber tree, with each Node in a pickable `<group>`.
_Avoid_: "renderer".

**ControlCanvasWalker** (`r3f/controls/native/ControlCanvasWalker.tsx`):
The native analogue of NodeDispatcher for Controls: it runs the **Control rect solve** and emits one named `<group>` per Control at its solved rect (ADR-0037).
A painter draws only its node's own chrome, and children render as solved siblings, never as its React children.
_Avoid_: "UI renderer", "ControlDispatcher".

**Control rect solve** (`r3f/controls/native/controlRectSolver.ts`):
The two-phase pass that computes every Control's `Rect2` before anything paints: minimum sizes bottom-up, then placement top-down.
It is a line-by-line port of Godot 4.6.3's `scene/gui/control.cpp` (ADR-0037).
_Avoid_: "layout solve".

**Label effect layer** (`nodes/2d/ui/label/effectLayers.ts`):
One shadow, stacked shadow, stacked outline or outline that a Label draws behind its fill, in Godot's order.
A ring layer strokes the glyph contour. A plain layer draws the glyphs at an offset.
_Avoid_: "effect pass", "decoration".

**Painter view** (`r3f/controls/native/solveTree.ts`'s `painterView`/`PainterView`):
The node properties a native Control painter may see: all except `modulate` and `selfModulate`, which **ControlCanvasWalker** has already applied.
`painterViewConformance.test.ts` forbids a painter to read them from `solveNode.node.properties`.
_Avoid_: "the painter's props" for this.

**Solve handoff** (`r3f/controls/native/solveHandoff.ts`):
What a Control's solver computes and hands to its painter, so neither computes it twice.
A **share** reads only the node and `theme` and is memoised per `(SolveNode, theme)`, and a **channel** is solve output sealed by a `ContainerLayoutFn`.
A **rect share** is a share that also reads the node's size, memoised for the last two sizes of each node and theme: the second solve pass and the painted rect.
_Avoid_: "meta" for either form. "cache" for a share.

**Canvas paint order** (`r3f/canvasPaintOrder.ts`):
Where a canvas item draws in the 2D canvas, as Godot decides it: `(canvas layer, z_final, draw sequence)` in that precedence, whatever the node type (ADR-0036).
_Avoid_: "z order", "z offset".

**Draw sequence**:
An item's position in Godot's single pre-order walk of the canvas, the third and weakest term of **canvas paint order**.
_Avoid_: "paint index".

**CanvasItem state** (`r3f/canvasItemState.tsx`):
What one canvas item draws with and passes down, whatever its node type: its tint, `z_final`, draw-order key, material, texture sampler and light mask.
A Node2D-family item and a Control resolve it the same way, because Godot culls both in one walk.
_Avoid_: "Control tint", "item context".

**Canvas item pass** (`canvasItemPass`, `r3f/canvasItemPass/`):
The **Live scene pass** that gives each canvas item its parent item and the **CanvasItem state** it hands its children, by live path, as `_cull_canvas_item` folds it in one walk.
A chain starts where the parent is no CanvasItem, at a `top_level` item and below a CanvasLayer. The pass holds no solved Control rect: a caller composes it.
_Avoid_: folding a chain of ancestors by hand. Reading a CanvasItem field outside `canvasItemFieldsOf`.

**Pixel snap** (`CanvasItemPixels` in `r3f/canvasItemPixels.ts`, `vertexSnapInjection` in `r3f/vertexSnap.ts`, ADR-0129):
The rounding a viewport does under `snap_2d_transforms_to_pixel`, of the origin of each canvas item, or under `snap_2d_vertices_to_pixel`, of each drawn vertex. It moves what an item draws, never the item its lights, occluders and children read.
_Avoid_: "snap" alone, which can also mean `snap_controls_to_pixels` or an editor grid.

**Modulate cull** (`isCanvasItemCulled`, `r3f/canvasItemPass/canvasItemPass.ts`):
A canvas item whose `modulate` product has an alpha under 0.007 draws nothing, and nor does its subtree, as `_cull_canvas_item` returns before both.
A light below a culled item still lights: a canvas light is no item of the walk.
_Avoid_: "invisible item", which is `visible`, a separate test.

**Node2D group** (`Node2DGroup`, `r3f/node2dGroup.ts`):
The three group of a Node2D. Its matrix is Godot's float `Transform2D` of its parts, so `matrixWorld` turns by Godot's float cosines, animated or not.
_Avoid_: a bare `<group>` with a Euler `rotation` for a Node2D.

**Sub-order**:
A key between a canvas item's key and the next one, for a piece the item draws as an internal child item that the scene tree does not list, such as a scrollbar or a toolbar.
Each piece owns a slot inside its parent's, so a piece can hand out sub-orders of its own.
_Avoid_: "render-order offset", "fraction".

**Canvas colour space** (`r3f/canvasColorSpace.ts`):
Whether a canvas multiplies sRGB numbers or linear values, and whether its target stores 8 bits or half floats. A viewport with `use_hdr_2d` draws a linear canvas in half floats: a SubViewport, the canvas over its 3D world, and the root under `rendering/viewport/hdr_2d`. Under `gl_compatibility` that canvas keeps sRGB numbers, in half floats. Its target, texture views, material defines and tint all follow this one value.
_Avoid_: "HDR mode", "linear mode".

**Flipbook cell** (`r3f/particlesFlipbook.ts`):
The one cell of a `particles_animation` sheet that a canvas item draws. The item shrinks to the cell and windows its UV to it, and `INSTANCE_CUSTOM.z` picks it.
A CPUParticles2D particle, a MultiMeshInstance2D instance and a MeshInstance2D (which has no custom data, so cell 0) share it.
_Avoid_: "frame", which is a Sprite2D's `frame` of `hframes`.

**Drawn instance** (`resources/meshes/multimesh/types.ts`):
One of the instances a MultiMesh draws: the first `visible_instance_count`, or all of them for -1, each with its transform, its colour when `use_colors` and its custom data when `use_custom_data`.
_Avoid_: "visible instance" for the record, which names only the count.

**Canvas mesh body** (`CanvasMeshBody`, `r3f/canvasMesh/`):
The module a Node2D mesh drawer draws through: Sprite2D, AnimatedSprite2D, Polygon2D, Line2D, MeshInstance2D, MultiMeshInstance2D and CPUParticles2D. A drawer states its texture with `useCanvasMeshTexture` and hands over its **canvas surfaces**. The body holds the texture's load state, the placeholder for a ViewportTexture in a pass cycle, the CanvasTexture hand-back to the lighting, the light read, the material colour, the defines and the one material.
_Avoid_: "canvas mesh item", "sprite material".

**Canvas surface** (`CanvasSurface`, `r3f/canvasMesh/canvasSurface.ts`):
One geometry a canvas mesh body draws, with the one array colour its draw carries (Polygon2D `color`, Line2D `default_color`) and what its `color` attribute holds: the authored sRGB numbers or colours decoded and times an instance colour.
_Avoid_: "part", "tint shape".

**Canvas frame** (`r3f/world2D/canvasFrame.ts`):
The render target a 2D canvas draws into, the root's or a SubViewport's. It is y-down like Godot's, and it copies to the target bound before it with its rows reversed. It has one sample, or the `msaa_2d` count (ADR-0057). It stores sRGB numbers, or linear half floats in a linear canvas colour space, which the root's copy to the drawing buffer converts to sRGB. Under `render_target_clear_mode` NEVER it takes the bytes of the target first and draws over them.
_Avoid_: "MSAA frame".

**Canvas SDF** (`CanvasSdf`, `shaders/canvas/canvasSdf.ts`; `TemplateSdf`, `r3f/lighting2d/templateSdf.ts`):
The signed distance from each texel of a viewport's SDF rect to the nearest LightOccluder2D or tile occluder with `sdf_collision`, which `texture_sdf` reads. A render draws it while a shown item's shader calls `texture_sdf`, and only when the occluders, their places, the view size or the SDF settings change (ADR-0116). Without it, a read gets 0.
_Avoid_: "distance field", "occluder SDF".

**Group window** (`r3f/canvasGroup/canvasGroupPass.ts`):
The draw-order keys a CanvasGroup collects into its buffer: its run at its own `z_final`, without its own key, where its composite rect draws. A child at another `z_final` falls outside the window and draws on the canvas.
_Avoid_: "group range", "group layer".

**Clip group** (`r3f/canvasGroup/canvasGroupPass.ts`):
The canvas group of a `clip_children` owner. The pass copies the canvas drawn so far into a buffer. It draws the owner's group window there, with the owner first in CLIP_AND_DRAW. It then draws the owner over the frame, with the pixels of the buffer under the owner's own alpha. An owner that draws nothing has no clip group.
_Avoid_: "clip mask", "stencil".

**Back buffer** (`BackBufferBinding`, `shaders/uniforms/backBuffer.ts`):
The texture a uniform of `hint_screen_texture`, `hint_depth_texture` or `hint_normal_roughness_texture` reads: Godot's `color_buffer`, `depth_buffer` or `normal_roughness_buffer`. A spatial shader reads the **frame copies**. A canvas draw reads the **canvas back buffer**, and a draw inside a group reads the canvas as drawn before the group. A CanvasGroup's rect and a **clip group**'s owner bind the group's buffer as the screen texture, and a read maps `SCREEN_UV` of Godot's viewport into the target. The read filters and repeats in the viewport's texels as the uniform's hints say, over a buffer stored nearest.
_Avoid_: "screen copy", "grab pass".

**Canvas back buffer** (`CanvasBackBuffer`, `r3f/canvasBackBuffer/canvasBackBuffer.ts`):
The **back buffer** of one 2D canvas: a copy of the canvas target with Godot's blurred levels. The canvas pass copies into it before the first screen reader of each canvas layer and at each BackBufferCopy, as `canvasCopyPlan` plans. It blurs the levels when a reader's filter asks for mipmaps.
_Avoid_: "screen grab", "backbuffer texture".

**Frame copies** (`createBackBuffers`, `shaders/spatial/backBuffers.ts`):
The **back buffers** of a spatial render. At the end of three's opaque list, after the sky, the render copies the screen with its mip levels and the depth. Before the list, the **normal-roughness prepass** draws the normal and roughness. Each runs only while a surface the camera sees reads its buffer.
_Avoid_: "screen grab", "G-buffer".

**Frame AABB** (`FrameAabb`, `r3f/components/NodeAabb.tsx`):
The `get_aabb()` of a GeometryInstance3D, in node space, that the camera frames the scene on (`r3f/editorView/frameSceneBounds.ts`). An empty one still frames, as the point at the node origin that `AABB()` is. The selection and hover boxes do not read it.
_Avoid_: "bounds proxy".

**Rendering quadrant** (`resources/tileset/renderingQuadrants.ts`):
The cells of a tile layer that Godot draws together: a `rendering_quadrant_size` square of cells, or one tile row on a y-sorted layer (`tile_map_layer.cpp:546-554`).
_Avoid_: "chunk", "tile batch".

**Physics quadrant** (`nodes/2d/tiles/tilemaplayer/collisionShapes/tileCollisionBodies.ts`):
A `physics_quadrant_size` square of cells whose tiles share physics bodies (`tile_map_layer.cpp:751`). Each body merges the collision polygons of one physics layer, constant velocity and one-way setting, then splits the union into convex pieces. One-way polygons merge along a row only.
_Avoid_: "collision chunk".

**Debug quadrant** (`nodes/2d/tiles/tilemaplayer/collisionShapes/collisionDebugMeshes.ts`):
The canvas item that draws the collision shapes of the **physics quadrants** which start in one 16 by 16 square of cells (`tile_map_layer.cpp:61`). Its coordinates seed the colours.

**Joined batch** (`JoinedBatch`, `r3f/canvasShader/batching/joinedBatch.ts`):
A run of translated canvas rect draws that Godot would add to one batch, drawn as one instanced draw through its first member (`renderer_canvas_render_rd.cpp:2190`). The run breaks where Godot's batch breaks (ADR-0105), and where the light list changes (ADR-0111).
_Avoid_: "merged mesh", "draw group".

**Tile canvas item** (`resources/tileset/tileCanvasItems.ts`):
One canvas item of a **rendering quadrant**: a run of its cells that share a tile material and `z_index`, with its own light list and z.
_Avoid_: "quadrant" for this, "sub-quadrant".

**Drawable cell** (`resources/tileset/drawableCell.ts`):
A placed tile cell whose atlas source, tile and alternative tile all exist, so Godot draws it (`tile_map_layer.cpp:527-531`).
_Avoid_: "valid cell".

**Scene tile** (`resources/tileset/sceneTileCells.ts`):
A cell that names a tile of a `TileSetScenesCollectionSource`. Its layer instantiates the tile's scene as a child at the cell (`tile_map_layer.cpp:1569-1659`).
_Avoid_: "scene cell", "instance tile".

**Runtime atlas** (`useRuntimeCanvasTexture` in `r3f/canvasShader/runtimeCanvasTexture.ts`):
The textures a tile draw of an atlas source samples. With `use_texture_padding`, they are the padded copies that Godot builds once from the source's images, each tile with a one-texel border. A CanvasTexture source pads its diffuse, normal and specular maps on the one grid of its diffuse (`tile_set.cpp:5622-5721`). Without padding, the draw samples the source's own textures. The draw waits until every copy is built. While an edit changes a map, the draw keeps the last copies, as long as the tiles, the grid, the padding setting and the size of the diffuse stay the same, and the diffuse is the same resource or the same image. When the previewer cannot read one of the images, the draw samples them all unpadded.
_Avoid_: "padded texture" for the hook's result, which can be the unpadded texture or the placeholder.

**Unowned node** (`LiveNode.isUnowned`):
A node that a layer adds to the live tree and the edited scene does not own. The Scene dock lists no row for it, and a click on it selects its owner (`scene_tree_editor.cpp:278-290`).
_Avoid_: "internal node" for this, "hidden node".

**Viewport mode**:
The single `'2D' | '3D' | 'in-game'` display state of the centre viewport, and the `mode` of the one view `<TscnCanvas>`: `3D` is the editor's 3D view, `2D` the pannable 2D stage, and `in-game` the **In-game mode**.
A heuristic on the scene root type picks 2D or 3D, never In-game, and the toolbar toggle overrides it.
_Avoid_: "2D mode" alone.

**In-game mode** (`<TscnCanvas mode="in-game">`, `r3f/gameView/`, ADR-0006):
The mode of the one view that draws the root viewport as the game starts it: the scene's own cameras, the game's lighting, no **editor hint** and no input. The root viewport draws through the pass a **sub-viewport** draws through, with the game's **viewport description**. Scripts do not run. It shows the **root window**, fitted to the pane at one scale.
_Avoid_: "game view" for a component of its own: one view draws every mode. "Play mode", "runtime view".

**Standalone view** (`mountScene`, `r3f/mountScene.tsx`):
The one view mounted in a page element by `mountScene`, with a React root of its own, for a page with no React code. It draws a **scene** from `openScene` in a mode, `in-game` by default. It answers `settled` once a frame shows the scene whole, and `captureImage()` gives a PNG of the **root window** at the window's size. `dispose()` loses its WebGL context and leaves the scene open.
_Avoid_: "headless view": a browser draws it. "Embed" for the React `<TscnCanvas>`.

**View status** (`ViewStatus` in `r3f/viewStatus/viewStatus.ts`, `view.status()`, `onStatusChange`):
What one view reports of itself now: its settled value or null, the resources, textures and fonts it still waits for, its last window of frame numbers, with the objects and primitives of Godot's editor monitor and, while `show.performance` is on, the timings, each **Undrawn node**, and whether the browser draws its WebGL in software. Each view keeps its own: the view's store is inside the `TscnCanvas`, unless the host gives one, as `mountScene` does. `onStatusChange` tells of each change but the frame numbers. The previewer reads its view only through it.
_Avoid_: "scene status": the files a scene loads are **Scene file**s, a fact of the scene and not of the view.

**Render worker** (`renderWorker` of `<TscnCanvas>` and the shell, `r3f/renderThread/`, ADR-0122):
A Web Worker that draws a view's stage on the canvas the page transferred to it, so the page's thread stays free for input and the panels. It opens its own copy of the page's **scene** and applies each **scene command** in the page's order. The page keeps the view's status, the chrome, the 2D stage's pan and zoom and the browser's default actions, and forwards the rest of the input. A worker that fails hands the view to the page.
_Avoid_: "offscreen view" (the canvas shows on the page). "Background renderer".

**View stage** (`r3f/viewStage/viewStage.ts`):
What a view mode's canvas is: its renderer options, its pixel ratio, its frame loop, whether it picks nodes and what it shows. The page's `<Canvas>` and a **render worker**'s root both read it, so a mode's rules are stated once.
_Avoid_: "canvas config", "stage options".

**Render channel protocol** (`ViewProtocol` and each relay's protocol, `r3f/renderThread/`):
The names and payloads of the messages one part of the page and its **render worker** send, and the requests each serves, as a type map. Both ends of a **render worker**'s channel take their types from it.
_Avoid_: "message schema".

**Scene command** (`SceneCommand` in `scene/sceneCommands.ts`, ADR-0122):
One thing a host did to an open **scene** since its text, as data: a new source, a property set, or a call on a node handle. A **render worker** applies them in order to its own copy of the scene, and its status counts how many it applied, so a status from before the last command settles nothing.
_Avoid_: "patch", "diff" (a command names the act, not a text change).

**Undrawn node** (`UndrawnNode` in `r3f/viewStatus/undrawnNodes.ts`):
A node of the scene that the view does not draw as authored. The reason is a mesh of a type no slice draws, an empty CSG brush, which Godot warns of (`csg_shape.cpp:982`), a failed shader, or a type with no component. The view reads the types from the live scene tree, so it reports one whether or not it mounts the node. The node's details name each reason. The path is absolute, as a node handle gives it.

**Root window** (`rootWindow`, `r3f/gameView/rootWindow.ts`, ADR-0087):
The window the project opens: its size from `display/window/size/*`, and how `display/window/stretch/*` maps the root viewport into it, with the black bars around it. The pane is not the root window: a pane resize changes only the fit.
_Avoid_: "game window" for the pane, "screen".

**Editor hint** (`EditorHintContext`, `RunningGameScope`):
Godot's `Engine::is_editor_hint()`: true in the editor's views, false where the game runs. It is the one intent every editor-only drawer reads. The view's **show** reads as the game draws where it is false, and a node with `editor_only` draws only where it is true.
_Avoid_: "game flag", a per-node "in game" prop.

**Show** (`ViewShow` in `@textscene/utils/viewShow`, ADR-0006):
The editor helpers a view draws over the scene, one boolean each: `grid`, `gizmos`, `collisions`, `labels`, `navigation`, `previewSun`, `previewEnvironment`, `fog`, `performance` and `playShaders`. A host gives it as the `show` option, and the toolbar writes it in the shell.
_Avoid_: "toggles" or "display flags" for the option, a separate option for each helper.

**Scene** (`Scene` from `openScene` in `scene/openScene.ts`, ADR-0086):
An open `.tscn` text with its resource provider: one parse, made the first time a view reads it, one resource loader, and the **host writes**. It is the seam of the renderer: a host's code finds a node with `getNode` and reads and writes its properties through a **node handle**, and every view draws the parse with the writes laid on. It holds no React and no three.js.
_Avoid_: "scene context", "document". "scene graph" for the parse.

**Node handle** (`NodeHandle`, `scene/nodeHandle.ts`):
A node of a **scene** as a script holds it: by identity for the life of the text, with `get`, `set` and the NodePath walk of `get_node`. Two lookups of one node give one handle. After a new text the handle answers `isInsideTree() === false`.
_Avoid_: a node path string as a handle, "node reference".

**File properties** (`scene.fileProperties(path)`, `scene/sceneNodes.ts`):
The names of the properties a node's files set, in file order, as Godot's `SceneState::get_node_property_name` lists them (`packed_scene.cpp:2104-2112`). It has no surface override that the node's own property list leaves out for want of a mesh (`mesh_instance_3d.cpp:105-109`). A GLB root keeps them unless a file or a host write sets its `mesh` to null, since its glTF node can be a mesh. The inspector shows a row only for these, and reads each value through the **node handle**'s `get`.
_Avoid_: "raw properties" or "authored properties" for the names. Reading a value from the file text.

**Inspected node** (`InspectedNode`, `packages/textscene-previewer/src/NodeDetailsPanel/formatters/inspectedNode.ts`):
What a formatter of the inspector reads: the **file properties** of one node, its `get` answers, asked once for each property in one inspection, and its `call`. A formatter spells no Godot literal grammar.
_Avoid_: a formatter that reads the parsed scene or a node's property texts.

**Current camera** (`ViewportCameras`, `scene/viewportCameras.ts`):
The Camera3D and the Camera2D a viewport draws through, as Godot's `Viewport` holds them: one of each for the root window and for each **sub-viewport**. The enter rule fills it, and `make_current`, `clear_current`, `set('current')` and `set('enabled')` move it. The In-game mode reads it, and the editor's 3D view does not.
_Avoid_: "elected camera", "active camera".

**Host write** (`WriteStore`, `scene/sceneWrites.ts`):
A property value a host's code gave `set`, kept as Variant text by live path and laid over the file as an instance override, so every reader of the **Live scene tree** reads it as a file value. The layers are, lowest first: the file, the host writes, the animated values, the **Live scene passes**.
_Avoid_: "patch" for a host write. A **node patch** is a pass result laid over the tree.

**Frame profile** (`r3f/frameProfile/`):
The measurement of every frame on one renderer while the Performance toggle is on: frame rate, frame interval, the **scene renders**, and the CPU time, GPU time and draw calls of each **render step**, averaged over half a second (ADR-0053).
_Avoid_: "profiler" for the overlay. "stats" for the timing itself.

**First load** (`FirstLoadGate`, `FirstLoadHold`, `r3f/firstLoad/`):
A view's load of its scene until no resource, texture, font or module work has been in flight for a few frames. The view's canvas draws nothing until then, as Godot draws a scene only once loaded (ADR-0119). A later load draws as it arrives.
_Avoid_: "warm-up" (no frame is drawn to warm anything).

**Loading state** (`ViewStatus.loading`, `ViewLoading`, `LoadingScreen`):
A view's state from its scene's attach until its first settled frame, with the project's boot splash (`BootSplash`). A host shows its loading screen while it is set, as Godot shows its boot splash until the first scene has loaded (ADR-0121).
_Avoid_: "splash screen" for the previewer's screen (Godot's splash is the project setting it draws).

**Converging view** (`isConverging` of the view's status store, `noteFramesToConverge`, ADR-0122):
A settled view whose next frame draws another picture though nothing changes. Its volumetric fog adds the next of 16 jitters, or its reflection probes wait to capture again. Its scene is whole, so the loading screen leaves. The canvas stays busy and a capture waits until the last of those frames. A playing view changes in each frame and never converges, so it counts as final after 17 frames.
_Avoid_: "settling" (a view settles once its scene is whole). "Pending" (a pending view still waits for work).

**Frame recording** (`recordFrames`):
A recording averages the **frame profile** over the requested frames for each view with Performance on. It can time each draw, clear and framebuffer blit on the GPU.

In the web previewer's console, use `await textscene.profile({ frames: 120, draws: true })`. To measure the cost of the 2D shadow atlas and its sampling, compare with a recording that sets `without: 'shadows'`. On a device without a console, open the page with `?without=shadows`. Each recording gives the **busy share** when measurable and the number of frames per display frame. Request a **saturated recording** to draw extra frames.
_Avoid_: "trace" (the recording summarises the frames).

**Busy share**:
The mean time the GPU spent on a view's frame divided by the mean interval between frames. A low share can indicate time for the GPU to idle.
_Avoid_: "GPU utilization" (the share covers only the view's own commands).

**Saturated recording**:
A **frame recording** that draws several frames of the live view per display frame to reduce GPU idle time. A display frame is one opportunity for the browser to update the screen.
_Avoid_: "uncapped FPS" (the view draws a chosen count for each display frame).

**Performance run**:
The Performance panel's Record run button starts a **frame recording** for each view, then a second recording for draws, clears and blits. The browser's sampling profiler times JavaScript functions during the first recording and the build's source maps give their names. Send to GitHub opens a new issue with the results, even on a phone without a console.

For whole frames, the recorder waits three display intervals for the next frame. It keeps the wait between 5 s and 15 s. For per-call timing, it waits 15 s because the earlier interval excludes the extra queries. A stalled recording with at least two frames keeps them and marks the run as partial. A stall in the first recording skips the second, and a stall in the second keeps the first.
_Avoid_: "telemetry" (nothing leaves the page until the person submits the issue).

**Render step**:
A named part of a frame that a **frame profile** times, such as Shadows or Fog. Its time and draw calls are its own: a step nested in it keeps its own.
_Avoid_: "pass" (a pass is one render, and a step can hold many). "phase".

**Scene render**:
A React render of a scene tree, counted per frame by the **frame profile** at each commit of `NodeDispatcher`. It runs outside the frame, so the frame's CPU time leaves it out. A scene at rest and a pan or zoom make none. A host write makes none while the root names and canvas-wide values stay the same (ADR-0053).
_Avoid_: "re-render" for a frame's draw. A frame draws the scene, and a scene render rebuilds its React tree.

**Work budget**:
The draw calls and **scene renders** per frame, and the runs and draw calls of each **render step** per frame, that a budget scene may reach in `scripts/perf/budgets.json`. `pnpm test:perf` fails on a scene over its budget (ADR-0053).
_Avoid_: "performance budget" (it holds counts, not times). "baseline" (a golden's image).

**Sub-viewport**:
Godot's `SubViewport` Node, a canvas boundary but not a world boundary: it owns its World2D and shares the parent's World3D unless `own_world_3d` is set (ADR-0033).
_Avoid_: bare "viewport" or the unhyphenated "subviewport" for the Godot node. "offscreen subtree".

**Canvas over world**:
The pass of a 3D **sub-viewport** that draws its 2D items and Controls over the tonemapped world, in the same target (`CanvasOverWorld.tsx`, ADR-0033).
_Avoid_: "overlay". "HUD pass".

**Canvas backdrop**:
The canvas layers a 3D **sub-viewport** under `BG_CANVAS` draws first, up to `background_canvas_max_layer`, into a target the world shows as its background (`canvasBackdrop.ts`).
_Avoid_: "background canvas".

**Viewport surface**:
What displays a **sub-viewport**'s render target (a `SubViewportContainer` or a `ViewportTexture` consumer), and the one place its canvas subtree is dispatched.
_Avoid_: "viewport container" for the concept. "render target" for the surface.

**Viewport description** (`ViewportDescription` in `r3f/viewportRender/viewportDescription.ts`, ADR-0078):
What a viewport gives each render it draws: its MSAA, debanding, transparent background, mipmap bias, positional shadow atlas, anisotropic level, debug draw rules and fallback Environment, and its rules for the camera, the editor chrome and the preview environment. An adapter builds it from a source: `rootViewportDescription` from the project settings with the editor's rules, `gameViewportDescription` with the game's, and `subViewportDescription` from a SubViewport's properties.
_Avoid_: "viewport config", "viewport settings" for the value. A `project*` read beside a render.

**Debug draw rules** (`debugDrawRulesOf` in `r3f/debugDraw/debugDrawRules.ts`):
What a viewport's `debug_draw` changes in its 3D frame: the camera effects, the lists a surface reads, the background, the mesh LODs and the surfaces. A reader takes them from the viewport description of the render under way, and no reader compares a mode number. A mode that the renderer or the previewer lacks has the rules of Disabled.
_Avoid_: "debug mode flags".

**Debug replacement** (`shaders/pipeline/debugSurfaces.ts`):
The material that a debug mode draws in place of a surface's own: Godot's default material, the overdraw material or the white shadow split material. It keeps the deforms and the instances of the surface. Shadow maps draw the surface's own material.
_Avoid_: "override material".

**Embedded window** (`nodes/windows/window/`):
A visible Window, Popup or PopupPanel that a viewport draws on its own canvas instead of the system's. The window's Controls draw into its target as a **sub-viewport**'s do, rooted at the window itself (ADR-0033).
_Avoid_: "dialog" for the base case. "native window", which Godot draws through the system.

**Internal Control** (`r3f/controls/native/internalControls.ts`):
A Control a class's constructor `memnew`s and adds with `INTERNAL_MODE_FRONT` or `INTERNAL_MODE_BACK`, which no scene serialises, such as a dialog's message label and button row. The class declares a spec tree once. The one rect solve places it and **ControlCanvasWalker** paints it. Its path is `parent/@Name`, and it has no live node. The items its parent sets on it with `add_theme_*_override` are its **pushed** items, and they win over its own Theme lookup. It draws as a child canvas item: the parent's inherited modulate without the parent's `self_modulate`. No Node2D stands between it and its parent, so a container lays it out also when the parent's own parent is a Node2D.
_Avoid_: "synthetic Control", "fake node". A second solve or walker in a painter.

**Dialog body** (`nodes/windows/filedialog/body.ts`):
The **Internal Control** a dialog class builds in the content rect beside its message label, such as a FileDialog's `main_vbox`.
_Avoid_: "dialog content", which is the rect that authored children fill.

**Embedder**:
The viewport that draws an **Embedded window**: the nearest viewport above it with `gui_embed_subwindows`, the root through `display/window/subwindows/embed_subwindows`. A window below an embedding root embeds only when `force_native` (`window.cpp:1534-1537`), whatever it authors. The embedder draws each window's frame, title, close icon and target on its subwindow canvas, layer 1024, in stack order (`viewport.cpp:342-401`). The **Live scene tree** holds the root's answer (`LiveTreeContext.project`), and `windowEmbedder.ts` answers each reader from the tree.
_Avoid_: "parent viewport", which may not embed.

**Pass gate** (`PassGate` in `r3f/contexts/ViewportPassRegistryContext.tsx`, `r3f/viewportRender/renderGate.ts`):
What decides whether a **sub-viewport**'s pass renders in a frame: its effective `render_target_update_mode` (a `SubViewportContainer` parent replaces the authored mode), the viewport it sits in, and whether a mounted consumer sampled its target. The same gate decides what a render clears, from `render_target_clear_mode` and the renders the viewport has had.
_Avoid_: "visibility cull". "throttle".

**ViewportTextureRegistry**:
The `nodePath → { texture, size }` lookup that a **sub-viewport** publishes its render target into and every **viewport surface** resolves against.

**Holder node**:
The node whose property holds a resource chain down to a `ViewportTexture`: a `WorldEnvironment` or a `Camera3D` for an Environment's panorama and `glow_map`. The `ViewportTexture` counts its path from the holder node's local scene, and Godot sets it up only when every resource in the chain is local to scene (`packed_scene.cpp:701-704`, `core/io/resource.cpp:497-503`). So a slot resolves inside the holder node's component, never at the world scope.
_Avoid_: "owner", which is Godot's scene owner.

**Live target**:
A render target texture that a **sub-viewport** pass redraws, which every reader shares (`liveTargets.ts`). A reader that copies it once, as a sky bake does, waits for the pass's first draw and follows each later draw.

**Light pass host** (`r3f/lighting2d/lightPassHost.ts`):
The scene, camera, buffer size and clip rect that one `CanvasLightPass` accumulates and shades through, and the call that runs it. The 2D stage and each **sub-viewport** with 2D content are hosts, and each one's lights, occluders and CanvasModulate act on its own items alone (ADR-0033). The stage's clip rect is the whole view its camera shows, not the project rect, as Godot's editor viewport is its panel.

**Light pass inputs** (`r3f/lighting2d/lightPassInputs.ts`):
Everything the 2D light pass draws from, read as numbers each frame: the camera, the buffer size, the canvas modulate, the lists and their windows, and each light mesh's matrix, material and uniform values. A frame whose inputs match the last drawn frame's keeps the light buffers and draws nothing (ADR-0095).

**Template shadows** (`r3f/lighting2d/templateShadows.ts`):
A **light pass host**'s 2D shadow atlas for the canvas template's lit draws: each shadowed light's occluders drawn through `canvas_occlusion.glsl` into Godot's atlas rows, and each light's row of it. It draws only while a lit template draw reads the pass. The classic draw keeps its own shadow map (ADR-0030).

**Light kept apart** (`r3f/lighting2d/apartLight.ts`):
A light on a list that a normal-mapped canvas item reads, drawn alone into its own layer instead of the list's accumulation buffer, with where it sits and its height, so the item shades it by its own normal term (ADR-0062).
_Avoid_: "per-light buffer" for the light itself. The layer is its buffer.

**List attachments** (`ListAttachments` in `r3f/lighting2d/itemLightList.ts`):
Which attachment of a light list's one render target holds each buffer its items read: the light, the `shadow_color` and the Light Only buffer, at attachments 0, 1 and 2. A light quad writes all three outputs in one draw, and an output with no attachment is dropped (ADR-0067).
_Avoid_: "tint pass", which no longer exists. The `shadow_color` buffer is an attachment.

**ViewportPassRegistry**:
The pass-ordering half of the same seam (`ViewportPassRegistryContext.tsx`): one `<ViewportPassOrchestrator>` per canvas runs every registered sub-viewport pass in dependency order each frame.
A pass in a dependency cycle never runs, and `useViewportPassCycle` lets a consumer fall back.
_Avoid_: treating it as a resource cache.

**layout_mode**:
The Godot Control property that records how a node is positioned: `0` free, `1` anchors, `2` container-managed.
The **Control rect solve** leaves it unread and treats a Control as container-managed when the `ContainerLayoutFn` of its parent gives it a rect.
_Avoid_: saying the solve branches on `layout_mode`.

**Anchor / offset**:
The Godot Control layout properties (`anchors_preset`, `anchor_*`, `offset_*`, `grow_*`) that place a Control to which no `ContainerLayoutFn` gives a rect. A child of a hidden VBoxContainer is one, because the box does not sort it.
_Avoid_: "margin". CSS `calc()` or absolute-positioning language.

**StyleBox**:
A Godot Control theme resource (`StyleBoxFlat` or `StyleBoxEmpty`) for background, border and corner radius, drawn as a vertex-coloured mesh ported from `StyleBoxFlat::draw`.
_Avoid_: "style". CSS `background`, `border` or `border-radius` language.

**Program input** (`r3f/materialProgramInputs.ts`):
A material prop that decides which shader program a material draws with, so a change to it remounts the material (ADR-0038, ADR-0039).
A **uniform**, such as a colour, changes freely and stays out of the remount key.
_Avoid_: bare "key". "recompile" for a React remount.

**Triplanar mapping** (`shaders/material/fragmentFunction.ts`):
A UV set that samples each of its textures at the vertex position on the three axis planes and blends the samples by the normal, as Godot's `uv1_triplanar` and `uv2_triplanar` do. The position is the mesh's own, or the world's under `*_world_triplanar`.
_Avoid_: "triplanar UV", "box mapping".

**Collision-shape resource**:
A `[sub_resource]` that carries collision geometry (`BoxShape3D`, `ConvexPolygonShape3D`, `ConcavePolygonShape3D`), referenced by a **CollisionShape3D** Node through `shape`.
_Avoid_: "collision mesh".

**Collision gizmo**:
The outline and the faint fill of a CollisionShape3D's collision-shape resource, or of each convex piece of a CollisionPolygon3D, in the 3D viewport. It is off by default and driven by `show.collisions`. It draws as in a running game: a `disabled` node and one with no CollisionObject3D parent draw none, and a hidden node draws one. It is part of the scene, so a nearer surface hides it, unlike a gizmo of the Gizmos toggle. Nodes on one shape share its colour and its fill.
_Avoid_: "debug shape", "wireframe".

**Shape drawing** (`resources/shapes/shape2d/drawing.ts`):
The commands that a Shape2D class, a CollisionPolygon2D, a cast, a 2D joint or a VisibleOnScreenNotifier2D puts on the canvas item, in draw order: fills, one pixel lines and strokes. Each colour is a role against the colour the node gives, so the drawing holds no colour. The node draws it as its own lit pixels. CollisionShape2D, CollisionPolygon2D and TouchScreenButton draw while `show.collisions` is on. RayCast2D, ShapeCast2D and the 2D joints also draw while `show.gizmos` is on, and the rect of a VisibleOnScreenNotifier2D draws for that toggle alone (ADR-0056).
_Avoid_: "outline", because a polygon shape draws a fill as well.

**Node icon** (`r3f/nodeIcon/`):
Godot's billboard icon at the origin of a node, at a fixed size on screen. A node type declares it through `editorIcon` in its registration. It follows the Gizmos toggle and is faint while the node is unselected (ADR-0056).
_Avoid_: "sprite", "label".

**CSG root**:
The `CSGShape3D` whose direct parent is not a `CSGShape3D`, and the only node in a CSG subtree that draws a mesh (ADR-0027).
_Avoid_: "CSG parent", "combiner".

**Geometry contributor**:
A CSG node inside a **CSG root**'s subtree that draws nothing itself but supplies its solid and its `operation` to the root's boolean result.
_Avoid_: "brush", "child shape".

**Contribution**:
One **geometry contributor**'s solid in CSG-root-local space, with its `operation` and its material.
It is distinct from `three-bvh-csg`'s `Brush` and from Godot's `CSGBrush`.
_Avoid_: "brush".

**Open brush**:
A CSG shape's own solid whose edges, after `isClosedBrush` welds every vertex within `CSG_MERGE_TOLERANCE`, do not each carry faces that run both ways along them. Godot's manifold packs it as empty, so it draws nothing and empties the whole fold of its node.
_Avoid_: "non-manifold brush", since the previewer finds only this form of non-manifold input.

**CSG plan**:
The pure, React-free description of a **CSG root**'s subtree that `evaluateCsgPlan` consumes: contributions in evaluation order with matrices, operations, materials and a cache key.
_Avoid_: "CSG tree".

**CSG-as-primitive**:
The degraded fallback when boolean evaluation fails: each CSG node draws its own base geometry and ignores `operation` (ADR-0027).
_Avoid_: this term for intended behaviour.

**Transform-only group**:
A node rendered as an invisible `<group>` that positions its children and draws nothing, the render intent for a non-visual type whose Godot effect is nil or already implemented (ADR-0005, ADR-0008).
_Avoid_: "physics body" implying simulation. "transform container". "placeholder".

**Render intent**:
Which render outcome a node type declares, a visible renderer or a **transform-only group**, so "renders nothing" is a choice and not an accident (ADR-0006, ADR-0008).
The **AnimationPlayer**, a **geometry contributor** and a **sub-viewport** are transform-only groups that are not inert.
_Avoid_: "placeholder", "not implemented". "inert" for those three roles.

**Pending** (render intent):
A node type whose Godot effect, an own visual or the drive of a **Driver**, is not implemented yet, registered on an **invisible base** with `renderIntent: 'pending'` (a `Control`-based gap registers no component) and the sheet status `unimplemented` (ADR-0045).
_Avoid_: bare "pending" for a resource load (say "load pending").

**Invisible base**:
A base component that places a node's transform for its children and draws nothing, or only an editor gizmo: Node3D, Node2D, Node, an undrawn GeometryInstance3D and the three SpringBoneCollision3D shapes.
`NodeComponentRegistry` refuses a **Pending** registration on any other component, and a `draws` registration on an invisible base, so the badge cannot call a drawn node a gap or a gap drawn.
_Avoid_: "fallback" (that is the dispatcher's `GenericNodeFallback` for an unregistered type).

**Driver**:
A node with no geometry of its own that moves, deforms or animates other nodes, such as AnimationPlayer, RemoteTransform3D and a SkeletonModifier3D.
A drive the previewer does not run registers **Pending** and is `unimplemented`, never `linter-only` (ADR-0045).
_Avoid_: "controller" (collides with `XRController3D`). "inert".

**Layer** (`scripts/layers/layers.mjs`, ADR-0092):
One of the parts of core that import only downward: the Scene and View, the **Editor view**, the renderer entry, the previewer and the core entry. The ESLint rule `layers/import-down` holds the table.
_Avoid_: "tier", which names a diagnostic's severity.

**Editor view** (`r3f/editorView/`, ADR-0092):
The **Layer** of the editor's 3D and 2D modes over the code that draws the scene: the **Editor camera**, its navigation, Godot's view keys and the two stages. The In-game mode mounts none of it.
_Avoid_: "editor mode" for the code, which names the `3D` and `2D` values of the mode.

**Editor cursor** (`r3f/editorView/godotEditorCursor.ts`):
Godot's `Cursor`, an orbit focus point plus the pitch, yaw and radius of the eye, from which every 3D gesture rebuilds the camera.
_Avoid_: "camera state". "orbit target" for the whole cursor.

**Editor camera** (`r3f/editorView/editorCamera/`, `r3f/editorView/EditorControlsHandle.ts`):
The view's own camera node in an editor mode: a Camera3D in 3D, which the **Editor cursor** drives, and a Camera2D in 2D. It is never in the scene, so no gesture moves an authored camera. A host reaches it as `view.editorCamera` (ADR-0091).
_Avoid_: "default camera", "orbit camera".

**Editor pose** (`packages/textscene-previewer/src/SceneOpening/`):
The pose an **Editor camera** was left at in one scene: `transform`, `projection`, the orbit `distance` and the clip planes a framing narrowed in 3D, `position` and `zoom` in 2D. The previewer stores it per scene of each project and writes it back when the scene opens, as Godot's editor state does (`editor_paths.cpp:87`, `editor_node.cpp:4816`). A scene with none, or an upload, which has no project, opens at Godot's fixed orbit in 3D, and fitted to the frame in 2D.
_Avoid_: "camera state", "saved view".

**Freelook** (`r3f/editorView/freelook.ts`):
Godot's flight navigation of the 3D viewport: the mouse turns the **Editor camera** in place and keys move it, at a speed the wheel changes. It is on while the right button is held, or from the Shift+F toggle until the pointer lock ends.
_Avoid_: "fly mode", "first-person camera", "WASD mode".

**Camera preview**:
The state in which the 3D viewport draws through a scene Camera3D, as Godot's **Preview** checkbox does. Navigation is off, and the **Editor camera** keeps its pose until the preview ends. A host starts it with the view's `camera` option, and `camera: null` ends it with the **Editor camera** at the pose it had before, as in Godot.
_Avoid_: "use this camera", and "current camera", which is Godot's `current` property.

**Preview sun**:
The stand-in directional light from Godot's editor that the previewer adds to a scene with no `DirectionalLight3D` (ADR-0025).
_Avoid_: "default light", "fill light".

**Preview environment**:
The stand-in **WorldEnvironment** from Godot's editor, a procedural sky for background and ambient light, added to a scene with no `WorldEnvironment` (ADR-0025).
_Avoid_: "default environment", "skybox". Coupling it to the **Preview sun**.

**Clear-colour ambient** (`useFallbackEnvironment` in `r3f/environment/fallbackEnvironment.ts`):
The ambient light of a world with no Environment: the viewport's clear colour at energy 1, as Godot gives it (`render_scene_data_rd.cpp:225-235`). A transparent viewport's world takes none.
_Avoid_: "default ambient", "fallback light".

**Yield** (of preview lighting):
What a preview element does when the scene has a node of its type anywhere in the **Live scene tree**: it does not mount.
_Avoid_: "override", "fallback".

**Sky ambient**:
The illumination a sky background gives the scene, which in Godot is a radiance map that both lights and reflects, unlike the flat `AMBIENT_SOURCE_COLOR`.
_Avoid_: "ambient light" alone for the sky case. "IBL" in user-facing text.

**Exposure factor** (`r3f/environment/worldExposure.tsx`):
The `exposure_multiplier` of the CameraAttributes that a world renders with. A world with no CameraAttributes has none, which a baked lightmap tells from the factor 1.
_Avoid_: "exposure" alone, which `tonemap_exposure` also names. "Brightness".

**Pass attributes** (`ViewportPassAttributes` in `r3f/environment/worldExposure.tsx`):
The CameraAttributes a viewport pass draws with: those of the camera it elects, else those of its world. A light holds its energy, and a pass draws the world at the **Exposure factor** of its own **Pass attributes**, so two viewports of one world draw one frame at two exposures.
_Avoid_: "viewport exposure", "camera exposure".

**Exposure follower** (`followSceneExposure` in `r3f/exposure/sceneExposure.ts`):
A consumer that writes its state for the **Exposure factor** of each render of a scene, such as the sky, a lightmap or the probe rows. A draw at another factor shows it too, so no consumer reads a held factor at render time.
_Avoid_: "exposure stage", "exposure listener".

**Pass Environment** (`ViewportPassEnvironment` in `r3f/environment/WorldEnvironmentScope.tsx`):
The Environment a viewport pass draws with: that of the camera it elects, else its world's own. A world's scene shows one Environment, and a pass puts its own **Pass Environment** on the scene for its draw only, so two viewports of one world draw one frame with two backgrounds.
_Avoid_: "camera environment" for the choice, "view environment".

**Environment part** (`registerEnvironmentPart` in `r3f/environment/sceneEnvironment.tsx`):
One piece of state an Environment writes on its scene, such as the background, the sky, the flat ambient or the fog, which goes on with its Environment and comes off with a restore.
_Avoid_: "environment layer" for one piece, "environment effect".

**Auto exposure** (`shaders/effects/luminance.ts`):
The exposure divided by the **Frame luminance** over `auto_exposure_scale`, in the tone-map pass and the glow's bright pass. The luminance steps from the last frame's towards this frame's at `auto_exposure_speed` times the seconds between them.
_Avoid_: "eye adaptation", "adaptive exposure".

**Frame luminance**:
The one value the **Auto exposure** reads: the largest channel of the HDR frame, averaged in 8-texel blocks over the top left region the last level reaches, held between the luminance range of the CameraAttributes.
_Avoid_: "brightness", "average colour". The mean of the whole frame, which Godot's blocks do not compute.

**Radiance layer**:
One of the blurred copies of a sky's radiance that Godot bakes, each for a wider roughness, which rough reflections and the **Sky ambient** read.
_Avoid_: "mip" for a layer, "PMREM" for Godot's layers.

**Sky radiance** (`r3f/sky/skyRadiance.ts`):
The **Radiance layers** of the sky a scene shows, with the energy and the rotation it was baked at, which the surfaces, the depth fog's aerial perspective and the volumetric fog's ambient all read. A scene without a sky reads black.
_Avoid_: "environment map", "fog radiance". A second filtered copy for one reader.

**Radiance cube** (`resources/sky/cubeRadiance.ts`, ADR-0097):
The cube a gl_compatibility sky bakes for its surfaces: GLES3's six faces of the sky, filtered one mip for each roughness. The sky also keeps its **Radiance layers**.
_Avoid_: "cubemap" alone, which also names a sky shader's cubemap pass.

**Fast filter**:
Godot's tap-table filter that bakes the **Radiance layers** of a sky in Real-Time process mode, in place of GGX importance sampling.
_Avoid_: "real-time filter", "low-quality filter".

**Reflection probe capture** (`r3f/reflectionProbe/`):
The six 90-degree renders of the scene from a ReflectionProbe's `origin_offset`, with its `cull_mask` and its `interior` rule, that the previewer bakes into **Radiance layers** as Godot does.
_Avoid_: "probe cubemap", "probe bake".

**Reflection atlas** (`shaders/sky/radiance/skyLayers.ts`):
The array texture that holds every **Reflection probe capture**, one layer per probe, each with its **Radiance layers** as mips.
_Avoid_: "probe texture", "cube array".

**Screen-space reflection**:
The Environment's `ssr_*` reflection: each smooth opaque surface traces its mirror direction through the depth of the frame and shows the colour of the **last frame** where the ray lands.
_Avoid_: "SSR pass", "mirror reflection", which a planar mirror or a **Reflection probe capture** gives.

**Last frame**:
The finished colour of a world buffer's last render, which the next **screen-space reflection** reads, so a still scene shows its reflection from the second frame on.
_Avoid_: "previous frame", "frame before", "history buffer".

**Normal-roughness prepass** (`r3f/screenSpaceEffects/normalRoughnessPrepass.ts`, `shaders/spatial/normalRoughnessBuffer.ts`):
The draw of each opaque surface's depth, view normal and roughness before the colour pass, which every **screen-space effect** and every `hint_normal_roughness_texture` read of a render reads, as Godot's depth prepass writes them. A translated surface draws the depth variant of its template that writes the buffer.
_Avoid_: "G-buffer", "normal pass".

**Shadow pass hooks** (`shaders/shadows/shadowPassHooks.ts`, `r3f/previewerShadowPass.ts`):
What the previewer adds to the shader package's shadow pass: the frame profile's timing, the draw count, the rows its classic lit programs read, and its classic depth materials. A plain three.js app keeps the default hooks, which add nothing (ADR-0114).
_Avoid_: "shadow plugin", "shadow callbacks".

**Screen-space effect**:
A pass that reads the **normal-roughness prepass** of a render and shows its result to that render's opaque surfaces: the **screen-space reflection** and the **screen-space ambient occlusion**.
_Avoid_: "post effect", which runs on the finished frame.

**Screen-space ambient occlusion**:
The Environment's `ssao_*` occlusion: Godot's port of Intel's ASSAO, which darkens each opaque surface by how much of the frame's depth around it blocks its ambient light.
_Avoid_: "SSAO pass", "AO" alone, which is also the material's own `ao_texture`.

**Subsurface scattering**:
A StandardMaterial3D's `subsurf_scatter_*` or a shader's SSS_STRENGTH: the screen-space pass blurs the diffuse light of each opaque scattering surface over the frame's depth, and adds its **separate specular** back.
_Avoid_: "SSS" alone, "skin shader". Transmittance is a separate property.

**Separate specular** (`r3f/subsurfaceScattering/specularPass.ts`, `shaders/spatial/spatialSeparateSpecular.ts`):
The specular light and signed strength of each scattering surface, drawn in a second pass over the frame's depth, as Godot's `MODE_SEPARATE_SPECULAR` colour pass writes them. The frame's colour less it is the diffuse light the **subsurface scattering** blurs.
_Avoid_: "specular buffer" for the whole pass, "pass B".

**Depth fog**:
The Environment's `fog_*` fog, which fades a surface towards the fog colour with its distance from the camera.
_Avoid_: "screen-space fog". Bare "fog" where **volumetric fog** is on too.

**Volumetric fog**:
The Environment's `volumetric_fog_*` medium. It fills a volume of **froxels** in front of the camera, scatters the lights and the ambient, and hazes every surface and the background behind it.
_Avoid_: "fog volume", which names the FogVolume node.

**Froxel**:
One cell of the volume that **volumetric fog** fills: a screen tile at one depth slice, shaped like a piece of the camera frustum.
_Avoid_: "voxel", which names a cube in world space.

**Fog volume**:
A FogVolume node's shape, which runs its **fog shader** over every **froxel** it covers and adds the density, albedo and emission the shader writes. A negative density removes fog.
_Avoid_: "local fog", "fog area".

**Fog shader**:
A shader of `shader_type fog`, which a **fog volume** runs once for each **froxel** it covers. A FogMaterial runs the fog shader Godot generates for it, and any other material runs Godot's default fog shader.
_Avoid_: "fog material", which names the FogMaterial resource.

**Fog density maps** (`shaders/fog/fogDensityMaps.ts`):
Godot's `density_only_map`, `emissive_only_map` and `light_only_map`, which every **fog shader** of a frame adds into. They are the three lanes of one texel of an atlas of the **froxel** grid's layers, and the **volumetric fog**'s light pass reads them.
_Avoid_: "density atlas", "fog rows".

**Texel pass** (`shaders/template/compute/texelPasses.ts`):
A compute shader that adds into `r32ui` images, lowered to a fragment pass whose fragment at a texel runs the invocation that owns that texel. The pass draws from a copy of its images (ADR-0103).
_Avoid_: "compute pass" alone, which also names a point pass.

**Compute runner** (`shaders/compute/computeRunner.ts`):
What runs one dispatch of a user's compute file: as WebGL2 draws where they run the whole program, or else on the CPU in workers, split by workgroup (ADR-0123).
_Avoid_: "compute engine", "executor".

**Compute session** (`shaders/compute/computeSession.ts`):
A compute file under edit. Each revision is its source and its dispatches. A newer revision stops the one before, and resources persist between revisions (ADR-0123).
_Avoid_: "live compute", "compute job".

**Group tile** (`shaders/template/compute/groupTiles.ts`):
One workgroup of a compute shader that shares memory between its invocations, lowered to a fragment pass over a target of one texel per invocation. Each `barrier()` ends a phase, and each phase is a draw that reads the shared arrays the last one wrote (ADR-0111).
_Avoid_: "workgroup pass", "tile pass".

**Godot's rows** (`shaders/pipeline/godotRows.ts`):
The order in which Godot's Vulkan targets store rows: the top row of the image on row 0. Every 3D world render draws in Godot's rows, through a camera whose clip y `renderInGodotRows` turns, so the world frame, its prepass buffers and the post-process chain all store the top row first (ADR-0117). A camera whose projection element 5 is negative draws Godot's rows. A shadow caster draws in the rows of its light's camera, not the render's.
_Avoid_: "flipped", which does not say which side is first.

**Lowered template** (`shaders/template/loweredTemplates.ts`):
A Godot template file with exact spans of its text replaced, for a feature WebGL 2 lacks, such as an atomic count. A change in Godot's text fails the build (ADR-0107).
_Avoid_: "patched template", "template fork".

**Emission capture** (`shaders/particles/particleEmissions.ts`):
The pass that reads each `emit_subparticle` call of a parent's last step, one call of each particle a round, for the **sub-emitter** that takes them (ADR-0107).
_Avoid_: "emission readback".

**Sub-emitter** (`r3f/subEmitters/sceneSubEmitters.ts`):
The GPUParticles3D or GPUParticles2D that a parent of the same type names in its `sub_emitter`. It emits no particle of its own. Its first settle step takes the parent's emissions, and so does the first step of each frame that steps it.
_Avoid_: "child emitter", which suggests the scene tree.

**Density texture**:
The 3D texture a FogMaterial multiplies a **fog volume**'s density by, sampled across the volume's size.
_Avoid_: "fog texture", "noise volume".

**Area light atlas** (`r3f/areaLight/areaLightAtlas.ts`, `atlasLayout.ts`, `atlasMipmaps.ts`):
The one texture that holds the `area_texture` of every AreaLight3D, each in a cell with a border and a chain of blurred mips, as Godot 4.7.2 builds it.
A surface reads the mip its distance to the light asks for, so a far surface sees the texture's average colour.
_Avoid_: "projector atlas", which names the omni and spot lights' `light_projector` textures.

**Decal term** (`r3f/decal/`):
The part of every 3D program's fragment shader that mixes the decals into the surface, as Godot's clustered shader does: the albedo of every program, and the normal, roughness, metallic, occlusion and emission of a lit one. It reads the decals' band of the Scene rows, which each render of a scene packs, and the Decal atlas.
_Avoid_: "decal projection", which names the baked mesh the term replaced.

**Scene rows** (`r3f/sceneRows/`):
The one float texture that holds the rows of a scene's Reflection probes and Decals: the probes' first, the decals' after them. Each row is one probe or decal, as the shader fetches it.
Both share it because a fragment shader has 16 texture units.
_Avoid_: "probe rows" and "decal rows", which name one band of it.

**Frame rows** (`shaders/template/frameRows.ts`):
The one `RGBA32UI` texture that holds Godot's element buffers for a render, which every translated spatial program of the frame reads: the element cluster, the lights, the probes, the decals, the lightmaps and the lightmap captures (ADR-0108).
_Avoid_: "Scene rows", which is the float texture of the previewer's own 3D programs.

**Texture unit fit** (`shaders/spatial/textureUnitFit.ts`):
The scene features a Forward+ or Mobile program drops, in a fixed order, when it declares more samplers than the device has texture units. A material keeps the features it dropped for each set of shown features and lightmap (ADR-0126).
_Avoid_: "texture budget", which names no part of the code.

**Element cluster** (`shaders/spatial/cluster/cluster.ts`):
Godot's `cluster_buffer`: for each 32-pixel tile, a bit per element that touches it and the element range of each of 32 depth slices. The CPU builds it from each omni light, spot light, decal and probe box (ADR-0108).
_Avoid_: "Cluster", which is a run of text characters.

**Lamp**:
An OmniLight3D or a SpotLight3D: a light with a place and a range. A DirectionalLight3D is a sun.

**Light pairing** (`shaders/spatial/positionalLights.ts`):
The omni and spot lights whose box overlaps an instance's world box and whose cull mask holds its layers (`renderer_scene_cull.cpp:166-211`). A paired light with a size or a projector turns on that branch of the instance's program. In a gl_compatibility project an instance pairs with at most 8 lights of each type, picked by score. A tie keeps the lights Godot pairs first: the ones after the instance in the scene by **Pairing rank**, then the ones before it, last first.
_Avoid_: "Light culling", which is the cluster's work per fragment.

**Pairing rank** (`r3f/surfaceLight/pairingOrder.ts`):
The place of a light in the order Godot pairs lights with an object that comes before them all in the scene. It is the leaf order of Godot's bounding volume tree of lights (`dynamic_bvh.cpp:61-98`).

**Lightmap capture** (`r3f/lightmap/lightmapCaptures.ts`):
The spherical harmonics a dynamic GeometryInstance3D takes from a LightmapGI's probes at its centre, blended towards each frame's target at `probe_capture_update_speed`.
_Avoid_: "light probe", which is a ReflectionProbe or a LightmapProbe node.

**Decal atlas** (`nodes/3d/decal/decalAtlas.ts`, `decalAtlasLayout.ts`, `decalAtlasLevels.ts`):
The one texture that holds the albedo, normal, ORM and emission textures of every Decal, each in a cell with a border of transparent texels, as Godot builds it. Its five levels each halve the whole level above.
The Decal term reads each Decal's rectangle of each map, so the rim of a projection blends the border, and a small level can blend a neighbouring texture.
_Avoid_: "decal texture", which names one Decal's own `texture_albedo`.

**Geometry instance**:
A drawn 3D Node (a GeometryInstance3D) whose own render state, such as `transparency` and `cast_shadow`, applies to every surface it draws.
_Avoid_: bare "instance", which names **PackedScene instancing**.

**Geometry base**:
The mesh, multimesh or particles a **geometry instance** hands Godot's renderer to draw. A MeshInstance3D has one only with a mesh, and a CSG shape only as a root. Godot's scene cull indexes an instance only when it has one and its AABB has a surface.
_Avoid_: "drawn", which says what the previewer draws, not what Godot holds.

**Visibility range**:
The camera distances between which a **geometry instance** draws, measured to the centre of its world AABB. Fade mode SELF blends it in across the margins.
_Avoid_: "LOD", which names mesh level of detail.

**Mesh LOD** (`resources/meshes/surfaceLods.ts`, `r3f/meshLod/`):
A coarser index list of one **Godot surface**, with the edge length it costs. Godot generates them when a glTF imports, and an ArrayMesh stores them. Each draw picks the coarsest one whose edge length, scaled by the instance's scale and `lod_bias` and divided by its distance, stays under the viewport's `mesh_lod_threshold` pixels. The indices follow the surface's own in one index buffer.
_Avoid_: "LOD" alone for a **visibility range**, and "mip" for a mesh LOD.

**LOD view** (`r3f/meshLod/sceneLodViews.ts`):
The camera one render picks mesh LODs from: its position, projection and threshold. A shadow pass picks from the main camera's view, as Godot does.
_Avoid_: "LOD camera".

**Occluder** (`SceneOccluders` in `r3f/occlusion/sceneOccluders.ts`):
The triangles of one OccluderInstance3D's Occluder3D, in world space. It draws nothing. Each one keeps its own BVH, built again only when its node moves (ADR-0124).
_Avoid_: "occluder mesh" for a drawn mesh, and "LightOccluder2D", which casts 2D shadows.

**Occlusion buffer** (`HzBuffer` in `godot/rendering/occlusion/hzBuffer.ts`):
One camera's depth of the **occluders**, cast as one ray per pixel at a few thousand pixels, with a mip chain of the farthest depth. A render with occlusion culling on hides each **geometry instance** whose world AABB lies wholly behind it, from the colour pass alone (ADR-0124).
_Avoid_: "depth buffer", which is the GPU's, and "HZB" alone.

**Repeated draw** (`RepeatedDraw` in `shaders/pipeline/repeats/repeatedDraw.ts`):
One instanced draw of a run of equal surfaces. A run is consecutive draws in a sorted list with one material, mesh, surface, depth layer, lightmap, projector and soft-shadow flags, LOD and mirror. Godot calls a run's members repeats. The colour pass, the alpha pass and the depth prepass draw them. Each member keeps its own instance record (ADR-0125).
_Avoid_: "batch" and "joined batch", which name 2D canvas draws, and "MultiMesh", whose instances one node owns.

**Arena range** (`BlockArena` in `shaders/uniforms/blockArena.ts`):
The place of one uniform block's words in a page, for words smaller than the block the program declares. A page is a buffer of a fixed size that the blocks of a context share. A draw binds the whole block from the range's offset (ADR-0125).
_Avoid_: "pool", "slab".

**Visibility parent**:
The **geometry instance** whose **visibility range** decides whether another draws. A dependant draws only while the camera is short of its parent's begin, or inside a DEPENDENCIES margin, where it fades in. A Node3D without its own `visibility_parent` takes its Node3D parent's. A parent the scene cull does not index, with no **geometry base** or a flat AABB, is no parent.
_Avoid_: "LOD parent", "HLOD parent".

**Fade alpha**:
The alpha a **geometry instance**'s `transparency` and **visibility range** fade give every surface it draws, as Godot stores it in a byte. The surface's own alpha multiplies it.
_Avoid_: "instance alpha", "instance transparency".

**Alpha pass**:
Godot's sorted, blended draw of a surface after the opaque pass. A material's alpha mode, or a **fade alpha** below 0.999, sends a surface there. It draws a lower `render_priority` first, then the greater **sort depth** first, then by **draw place** (ADR-0128).
_Avoid_: "transparent pass".

**Sort depth** (`godot/rendering/sortDepth.ts`):
The depth the **alpha pass** sorts a **geometry instance** by: the distance from the camera to the centre of its box, or to the node's origin when `sorting_use_aabb_center` is off, less `sorting_offset`. An orthogonal camera measures from its near plane. Every draw of the instance shares it.
_Avoid_: "z", which is three's depth of one object's position.

**Draw place** (`shaders/pipeline/drawPlace.ts`):
Where a draw stands among the draws of its **geometry instance**: Godot's index of its surface, counted on over the draw passes of an emitter, and its pass. Pass 0 is the surface's own material, then each `next_pass` link, the overlay and the overlay's links. At one priority and **sort depth** the later surface draws first, then the later pass. A draw that no instance placed, such as a 2D canvas draw, is at surface 0 and pass 0.
_Avoid_: "render order", which is three's.

**Instance material** (`useInstanceDraw` in `r3f/visibilityRange/geometryInstance.tsx`):
The `material_override` or the `material_overlay` of a **geometry instance**. The override draws every surface in place of that surface's own material. The overlay draws every surface one more time, one draw for each surface. The base resolves both and hands them to its leaf.
_Avoid_: "node material", "global material".

**Extra draw** (`r3f/materials/extraDraw.ts`):
A draw of a surface beside its own: a `next_pass` link or the overlay **instance material**. It shares the surface's geometry, casts nothing, and in the **alpha pass** it draws before the surface it covers at one priority, as its **draw place** is a later pass.
_Avoid_: "second pass", "overlay pass".

**Surfaced mesh drawer** (`r3f/surfacedMeshDrawer/`):
The module that draws a decoded mesh with the material of each surface. It draws the mesh once as a body, or at every instance of a buffer of instances. It owns each draw's object, the surface slots, every **extra draw**, the shadow hooks, the layers and the instance buffer. MeshInstance3D, the CSG shapes, GridMap, MultiMeshInstance3D and the CPU particle draw call it. A mesh inside a cloned GLB takes its extra draws from the module's adapter for a cloned object.
_Avoid_: "mesh renderer", "surface stack".

**Resource event bus** / `useResource`:
The async resource pipeline: a component calls `useResource(path, type)`, the host `ResourceLoader` fetches, and a `loaded` or `missing` event resolves the hook.
_Avoid_: "asset loader".

**PackedScene instancing**:
A Node with `instance = ExtResource("scene_id")` whose `.tscn` or `.glb` is loaded and composed into the host tree.
_Avoid_: "include", "prefab".

**Instance root merge** (`mergeInstanceRoot`, applied through `LiveTree.stepOf`):
The collapse of a single-root `.tscn` instance, where the instance Node becomes the sub-scene's root and its own properties win per key.
Every consumer takes the merge from its **Live step** so node paths agree. A lone `.glb` instance is not merged: the node that instances a `.glb` is the **GLB root**. An instance of a scene that Godot refuses to instantiate is not merged either: the node stays as authored, with its own children, and draws as a failed load.
_Avoid_: "wrapper node", "prefab flattening", "compose". A merge decision derived again in a consumer.

**GLB root**:
The node that instances a `.glb`, or a `.tscn` whose root inherits one, or the root of a `.glb` opened on its own, as in Godot. Its **Node type** is Node3D. Each imported node has the path of the GLB root followed by its own, and no row stands for the **GLBSceneRoot** that draws it.
The children of an imported node or of the GLB root stand in one order. A child is an imported node, an attached node or a node of the instancing scene. The rows and the viewport share that order.
_Avoid_: A path segment for the GLB file name. Two paths for one imported node. A second order for a GLB child.

**Imported scene tree** (`godot/import/gltfImportScene.ts`):
The nodes Godot's glTF importer builds from a `.glb`, each with its full path below the **GLB root**. It holds a Skeleton3D, a BoneAttachment3D for each bone with a child, and a skinned mesh below its Skeleton3D, which three's graph does not. Each node has a **Node type** and the values the importer sets. Each Node3D has a transform, except a BoneAttachment3D, which takes the pose of its bone. An override heading and a **Live scene pass** write over them.
_Avoid_: A match on three's names or levels. A nearest-ancestor or ordered-subsequence match. A second tree of import poses.

**GLB part** (`GlbPart`, `NodeHandle.getGlbParts`):
A primitive of a glTF mesh with more than one, or a bone of an imported Skeleton3D. Godot makes no node of it. It has a row in the scene tree panel but no **node handle**.
_Avoid_: "node" for a part. A **Node type** for its `GLBMesh` or `GLBBone`.

**Frame group** (`resources/formats/glb/frameGroups.ts`):
The `THREE.Group` that stands for a Skeleton3D or a BoneAttachment3D of the **Imported scene tree**. A Skeleton3D group holds the root bones of its skeleton. A BoneAttachment3D group holds the nodes that hang on its bone. A property written to the node lands on its group, and a path through the group is the path without it.
_Avoid_: A stand-in object. A path segment for the group.

**Automatic skin** (`automaticSkinMatrices`, `nodes/3d/skeleton3d/skeletonPose.ts`):
The skin Godot builds from the global rest of each bone when a MeshInstance3D names a Skeleton3D and sets no `skin` (`skeleton_3d.cpp:975-1014`). A bone's matrix is its global pose times the inverse of its global rest. The model is three-free, and the **Live scene pass** in `skeletonBindings.ts` hands the matrices to the mesh by its live path, so the mesh draws as a SkinnedMesh.
_Avoid_: A CPU bake of the vertices. A pose kept in three bones.

**Skin binding** (`resolveBinds`, `bindMatrices`, `nodes/3d/skeleton3d/skeletonPose.ts`):
The skin of a MeshInstance3D that sets `skin`: one matrix for each bind of the Skin resource, the global pose of the bind's bone times the bind pose (`skeleton_3d.cpp:363-403`). A bind finds its bone by name, else by index, and a bind that finds none takes bone 0. The **Automatic skin** is the same product, with bind `i` on bone `i` and the inverse of its global rest as the bind pose.
_Avoid_: A second composition for the automatic skin. A bind matched on bone order.

**Pose modifier** (`PoseModifier`, `nodes/3d/skeleton3d/skeletonPose.ts`):
The edit a SkeletonModifier3D child makes to the bone poses of its Skeleton3D, and its `influence`. The Skeleton3D pass runs the edits in child order on a copy of the file pose, before it makes the **Automatic skin**, as `Skeleton3D::_process_modifiers` does (`skeleton_3d.cpp:1166-1204`). The file pose is kept. A type registers a reader from its node to its edit as `poseModifier`.
An active PhysicalBoneSimulator3D takes its place in the pass and writes nothing (`readsOnly`). The body it binds on each bone reads the pose at that place (`physical_bone_simulator_3d.cpp:366-380`). Each Skeleton3D also adds its own simulator as its last child (`skeleton_3d.cpp:274-285`). The pass counts that simulator where a PhysicalBone3D stands straight under the skeleton. It runs an edit only while `animate_physical_bones` is on. A SpringBoneSimulator3D reads the pose at its place in the same way, for the SpringBoneCollision3D children that may stand on a bone.
_Avoid_: A write to the bone table. A modifier that draws.

**Bone pose** (`BonePose`, `AnimatedPose`, `nodes/3d/skeleton3d/skeletonPose.ts`):
The position, rotation and scale of one bone, each part optional. An AnimationPlayer writes the poses its bone tracks sample, and the Skeleton3D pass lays them over the file pose before the **Pose modifier** edits run (`animation_mixer.cpp:1878-1891`). A part no track keys keeps the file pose.
_Avoid_: A write to the bone table. A pose kept in three bones.

**Bone seat** (`BoneSeat`, `nodes/3d/skeleton3d/useSeatedGroup.ts`):
Where a node stands on a bone of a Skeleton3D. A BoneAttachment3D stands on the bone's global pose. A PhysicalBone3D that does not simulate stands on the skeleton's global transform times the bone's global pose times its `body_offset`, orthonormalised (`physical_bone_3d.cpp:96-106`). Where an active simulator binds it, the pose is the one at the simulator's place among the modifiers. Otherwise it is the pose before any modifier. A SpringBoneCollision3D with a bone, straight under an active SpringBoneSimulator3D, stands on the bone's pose at that simulator with its two offsets (`spring_bone_collision_3d.cpp:140-151`). A **Live scene pass** answers the seat by the node's live path, and a clip's **Bone pose** moves the node in place. The patches lay each PhysicalBone3D seat over its transform on entry, then each SpringBoneCollision3D seat, then a RemoteTransform3D push, then the reset of an active simulator of either kind.
_Avoid_: The stored transform of a PhysicalBone3D under a simulator. "Seating", which is the parser's.

**Polygon skin** (`skinnedPoints`, `nodes/2d/polygon2d/polygonSkin.ts`):
A Polygon2D that a Skeleton2D deforms. Each vertex keeps its four heaviest `bones` weights, and moves by `T * (sum of weight * bone matrix) * T^-1`, with `T` the polygon's global inverse times the skeleton's (`skeleton.glsl:157-182`). A bone's matrix is its pose in skeleton space times the inverse of its rest there. The **Live scene pass** in `skeletonBinding.ts` hands the polygon its weights by bone index. Each render then reads the **Skeleton2D pose** and writes the vertices again where it moved, as Godot's skeleton pass writes a vertex buffer before the canvas draws.
_Avoid_: A pose read from the file alone, which an AnimationPlayer never moves. A skin that derives the bone matrices itself.

**Skeleton2D rig** (`bindSkeleton2DRigs`, `nodes/2d/skeleton2d/skeletonRig.ts`):
The bones of one Skeleton2D in Godot's order, each with its parent, the inverse of its rest in skeleton space and its reach (`skeleton_2d.cpp:519-548`). A **Live scene pass** builds one for each skeleton from the scene tree. The polygon skin, the bone kites and the modification stack name a bone by its index in the rig.
_Avoid_: A second walk of the Bone2D chain. A bone named by its node path at draw time.

**Skeleton2D pose** (`Skeleton2DPose`, `nodes/2d/skeleton2d/skeletonPose.ts`):
The drawn pose of the bones of one Skeleton2D, which the skeleton owns. Before each render it reads the transforms the scene and an AnimationPlayer gave the bones, runs the **Modification stack** on them, and writes the solved transforms onto the bone objects. After the render it puts the bone transforms back, as Godot keeps the cache transform of a bone beside its override (`skeleton_2d.cpp:786-805`). The **Polygon skin** and the bone kites read this one pose.
_Avoid_: A pose each reader derives. A solved transform left on a bone after the render.

**Solved bones** (`solveSkeleton2DBones`, `nodes/2d/skeleton2d/solvedBones.ts`):
The Bone2Ds that a **Modification stack** moves. The pass solves them on the **Live scene tree** from the transforms the scene file stores, and gives a **Node patch** for each moved bone. The RemoteTransform pass reads them, so a relay below a bone pushes the pose Godot's skeleton gives the bone (`skeleton_2d.cpp:786-796`). The Cameras panel reads them for a Camera2D below a bone. A stack in the scene file solves, and so does one in a `.tres` file once the loader holds it. No AnimationPlayer pose reaches the solve. The inspector shows the stored transform, as Godot saves it (`skeleton_2d.cpp:181-187`).
_Avoid_: A solved transform in the patches the inspector reads. A second builder of the solve scene: `buildStackScene` serves this pass and the **Skeleton2D pose**.

**Modification stack** (`solveStack`, `nodes/2d/skeleton2d/modificationStack/stackRun.ts`):
The SkeletonModificationStack2D of a Skeleton2D: LookAt, TwoBoneIK, CCDIK, FABRIK and StackHolder modifications that pose the bones (`skeleton_2d.cpp:769-815`). Godot runs it each frame on the pose the frame before left, so the solve steps through frames until the pose repeats or the frame of the Harness capture comes. Jiggle, PhysicalBones and a modification in the physics mode need simulated time and move no bone.
_Avoid_: One pass of each modification. A solve that starts from the solved pose of the last render.

**Override re-homing** (`rehomeOverride`, carried as `LiveNode.scope`):
The copy of each resource an override names into the scope of the node it reaches, under a fresh id where that id is taken, so each property resolves in the file that wrote it (ADR-0051).
_Avoid_: one scope stamped over a node two files wrote. A scope tag on `TscnNode`.

**Cyclic instancing** (`SceneScope.instancedScenePaths`):
An instance of a PackedScene that already encloses it, directly or through other instances.
Godot's loader refuses it, so the **Live scene tree** keeps the instance as a leaf and the viewport draws the magenta placeholder of a failed load.
_Avoid_: "recursive scene". A depth limit to stop it.

**Sprite-frame composition** (`r3f/spriteFrame.ts`):
The shared region_rect plus hframes/vframes UV maths for SpriteBase nodes, which each slice calls with its own wrap mode (`SpriteWrapMode`).
_Avoid_: region or frames maths inlined in a slice. A default wrap mode. "clip" or "crop" for an oversized region.

**Stated-consumer-default wrapping**:
The rule that each consumer chooses a shared texture's wrapping at bind time, never the loader (`textureProcessing.ts`), which leaves three's clamp-to-edge default.
_Avoid_: wrapping set in the loader. A shared cache entry's wrapping changed in place.

**Synthetic render type**:
A render-only component with no parser and no linter (`GenericNodeFallback`, `GLBSceneRoot`), kept in `r3f/internal/`. It draws a node and is never a **Node type**.
_Avoid_: "default node".

**Shader module** (`shaders/`, ADR-0072):
Godot's shaders for a three.js `WebGLRenderer`, with no React: the scene shader as TSL node materials, the passes that feed it, and the transpiler that turns Godot's shading language into TSL for a user's shader. It imports only three.js, `godot/` and its own files, and `@textscene/three-godot-shaders` publishes it.
_Avoid_: "TSL spike", "node materials folder". A node file under `r3f/`.

**Surface outputs** (ADR-0072, ADR-0076):
The values Godot's `fragment()` writes, such as `ALBEDO`, `ROUGHNESS` and `NORMAL`. The lighting model of the **Shader module** reads only them, whatever surface fills them, until the transpiled scene **Template** reads them under the names Godot's compiler gives.
_Avoid_: "material inputs" for these.

**Pipeline input** (ADR-0072):
A value a pass makes and a node of the **Shader module** reads, such as the shadow atlas or the sky radiance. The pass belongs to the **Shader module** too. Each one is optional: without it, the surface draws what Godot draws without that feature.
_Avoid_: a node that imports the owner of a value. "host input": the caller of the package must supply none.

**Shading language** (ADR-0076):
The language of a `.gdshader` file: Godot's GLSL-like text with `shader_type`, render modes, uniforms and stage functions. The transpiler of the **Shader module** reads it.
_Avoid_: "GDShader language", "Godot GLSL".

**Shading language error** (`ShadingLanguageError`, `shaders/language/shadingLanguageError.ts`):
A text Godot refuses, with Godot's message and its line. The user's shader is at fault: Godot does not compile it either.
_Avoid_: "compile error" for a **Translator fault**.

**Translator fault** (`TranslatorFault`, `shaders/fault/translatorFault.ts`):
A program the GPU refuses for a text Godot compiles, with the shader's text, its address and the driver's log. The transpiler is at fault, not the user's shader.
_Avoid_: "shader error", which does not say who is at fault.

**Instruction** (`shaders/language/instructionTable.generated.ts`, ADR-0076):
One row of the instruction table: a type, a keyword, an operator signature, a statement, a tree node, a built-in function overload, a built-in, a render mode, a hint or a preprocessor directive. `pnpm godot:shader-language` reads the rows from Godot's source. A row is transpiled when a **Probe** names it, and an open row names the issue that transpiles it.

**Template** (ADR-0076):
One of Godot's renderer GLSL files, such as `scene_forward_clustered.glsl` or `sky.glsl`, which the compiled **Shading language** code is linked into.
_Avoid_: "base shader".

**Template edit** (`TemplateEdit`, `shaders/template/templateText.ts`, ADR-0106):
A span of a **Template**'s text that the translator reads in another form, which draws the same pixels and costs a driver less.
_Avoid_: "template patch", "shader hack".

**Compatibility template** (`shaders/spatial/compatibility/`, ADR-0096):
The **Template** that a spatial shader in a gl_compatibility project links into: Godot's GLES3 `scene.glsl`.
_Avoid_: "GLES3 path", "WebGL template".

**Directional pass** (`shaders/spatial/compatibility/directionalPasses.ts`, ADR-0096):
One of the draws in which the **Compatibility template** lights a surface: the base pass, then one pass for each later shadowed sun. The previewer sums the passes' colour in one draw, except for a `blend_mul` surface, which draws the later passes in a second draw that adds.
_Avoid_: "additive pass", "light pass" (the 2D **Light pass host** is another thing).

**Slot** (ADR-0076):
A place in a **Template** where compiled **Shading language** code goes, such as `#CODE : FRAGMENT`, `#GLOBALS` or `#MATERIAL_UNIFORMS`.

**Variant** (ADR-0076):
A **Template** with one define set.

**Mode table** (ADR-0076):
The renames and defines that link one shader type to its **Template**: `ALBEDO` to `albedo`, and a define for each used built-in and render mode.

**Generator** (ADR-0076):
A function that writes **Shading language** text for a built-in material, as `BaseMaterial3D::_update_shader` does. Its proof is text equal to Godot's.

**Emitter** (`shaders/language/emitter.ts`, ADR-0076):
The step that turns the typed tree of the parser into TSL node objects. It builds nodes, never JavaScript text.
_Avoid_: "code generator", "transpiler".

**Binding table** (ADR-0076):
For one **Template**, the three value behind each block, texture, attribute and output.

**Probe** (`apps/textscene-three-godot-shaders/tests/probes/`, ADR-0076):
A **Shading language** function that applies one **Instruction** to a table of inputs. `pnpm godot:probes` records Godot's answers as float bits, and `pnpm test:shaders:gpu` compares the transpilation's bits with them.
_Avoid_: "golden" for a probe: a probe holds values, not an image.

**Random program** (`apps/textscene-three-godot-shaders/tests/random/`):
A **Probe** function that a seeded generator writes from the signatures of the transpiled **Instruction** rows, correct by type. The fixed-seed set runs on each pull request, and a program that differs from Godot is reduced to a small one that still differs.
_Avoid_: "fuzz case": the programs are correct by type, and Godot accepts each one.

**Corpus shader** (`apps/textscene-three-godot-shaders/tests/corpus/`):
A whole shader from Godot's generators, demo projects or documentation, or one made from such a shader by one change, with its source, its licence and Godot's verdict. The transpiler's answer puts it in one of three states: transpiled, refused as Godot refuses, or not transpiled yet with the owner of the open row.

**Known difference** (`tests/random/knownDifferences.mjs`, `tests/corpus/knownMismatches.mjs`):
A **Random program** or **Corpus shader** on which the transpiler disagrees with Godot now, listed with its owner. The list only shrinks: an unlisted disagreement fails the test, and so does a listed one that agrees.

### Shell & editing

**Source pane**:
The web previewer's editable `.tscn` text view beside the preview shell, whose one buffer feeds both the linter and the rendered scene (ADR-0020).
Edits stay in the browser until a "Download .tscn" export.
_Avoid_: "code editor", "Monaco", "CodeMirror".

**Host (app)**:
An embedding application, the web previewer or the VS Code extension, that mounts the shared preview shell over its own resource loader and source-text feed.
_Avoid_: bare "host" for VS Code's extension-host process. Bare "frontend" or "app".

**Hold-last-valid** (web):
The **Source pane**'s edit gate: the viewport keeps the last cleanly parsed buffer while mid-edit text is broken.
_Avoid_: "debounce" for the gate. Gating the linter.

**Preview panel** (VS Code):
The per-document webview the extension opens beside the editor, pinned to one `.tscn` document (ADR-0023).
_Avoid_: "preview tab", bare "webview". Follow mode.

**Save-driven refresh** (VS Code):
The **Preview panel**'s update contract: it refreshes in place on save and on disk changes, never on unsaved keystrokes (ADR-0021).
_Avoid_: "reload".

**Dependency hot-reload** (VS Code):
A disk change to a dependency refreshes only that resource in every open **Preview panel** that resolved it, at any dependency depth.
_Avoid_: "HMR", "direct dependencies".

**Progressive fill-in**:
How both **Host**s update after a parse: the scene renders at once from the text, then each resource appears as its load lands.
_Avoid_: loading-screen framing. A missing resource as a scene error.

**Corpus root** (web):
The active fixture's `res://` namespace, which scopes every resource lookup and **Resource upload** so two corpora never share bytes.
_Avoid_: "fixture folder".

### Content intake (web)

**Fixture**:
A built-in scene the web previewer ships as a static file, copied from `scenes/` into `apps/textscene-web/public/fixtures`.
_Avoid_: "sample", "template".

**Fixture catalog**:
The browsable, categorised manifest of every **Fixture**, generated by `pnpm generate:fixtures`.
_Avoid_: "scene library".

**Fixture project**:
A `scenes/fixtures` subdirectory with its own `project.godot`, for a **Fixture** that needs a project setting no `.tscn` can carry. The subdirectory is its **Corpus root**, so the setting reaches no other fixture.
_Avoid_: "nested fixture".

**Uploaded scene**:
A user's `.tscn` opened as the active scene, kept only in the browser (ADR-0022).
_Avoid_: "imported scene".

**Resource upload**:
A user file that fulfils one `res://` reference, added from a **Missing resource** row or by **Multi-file matching**, and scoped to the active corpus.
_Avoid_: **Uploaded scene** for this.

**Multi-file matching**:
The one-gesture drop or select contract: the root-most `.tscn` becomes the **Uploaded scene**, and every other file fulfils a `res://` reference by case-insensitive basename. An **Import sidecar**, `project.godot` and an **override file** count as references.
_Avoid_: "import wizard".

**Load outcome** (`resources/loadFailure/`):
Whether Godot's loader loads a file. A text file fails when a `[sub_resource]` or `[resource]` property, or a `Resource()` literal, reads a file that is missing, does not parse or fails in turn. A `[node]` property that reads such a file gets null, and an instance of such a scene is dropped. A failed outcome holds the chain of files down to the first failed one.
_Avoid_: "broken dependency", "missing dependency" for a file that exists and fails through another.

**Missing resource**:
A `res://` reference or **Sub-resource path** whose load failed. Its consumer may draw a magenta placeholder. A **Sub-resource path** into a file that loads but declares no such `[sub_resource]` is one too, since Godot's load of it fails.
A text file that parses but has a **Load outcome** that fails is one too. Its row names the chain and takes an upload of the file that failed first.
A missing resource is a **Scene file** in the state `missing`. The missing-resources panel shows one row per such file, with the addresses asked inside it.
_Avoid_: "broken scene", "load error".

**Scene file** (`scene/sceneFiles.ts`, `resources/sceneFiles/`):
One `res://` file a scene loads, as a row of Godot's Load Errors dialog: its path, type, state (`loading`, `loaded` or `missing`), the files that name it, the reason it fails and the **Sub-resource path**s asked inside it. `scene.files()` gives them by path. The loader's parses and **Load outcome**s fill them, so no view needs to draw.
The walk starts at the values of the scene after the host's writes, and follows each text file to the files its values read. A file that a heading declares and no value reads is in no list, as in Godot. `res://project.godot` and the files its settings name for every scene are rows too. While an **In-game mode** view shows the scene, the settings are those of the game, so each **override file** it loads is a row as well.

**Scene failure** (`resources/loadFailure/sceneFailure.ts`):
The failure through which the game refuses to load the whole scene: Godot's error line with its number, the chain from the file the scene reads, and the cause. `scene.sceneFailure()` gives it for the scene, not for a **Scene file**: it is the first failure in the scene's read order. A `[sub_resource]` read, a `Resource("…")` literal, a `[connection]` `binds=` and the base scene of an inherited scene fail the scene. An `ExtResource` read of any other `[node]` does not (resource_format_text.cpp:647-650).

A value at which the parse fails, such as an id no heading before it declares, fails it with an empty chain. So does a heading out of the loader's order: `[ext_resource]`, then `[sub_resource]`, then the `[node]` or `[resource]` tags, and a **Heading** the tag parser refuses, at the line where it stops. The failure is judged on the file's text, so a host write does not change it. The load banner shows it.

Godot also refuses a file with no tag, an unrecognised first tag, or a format version newer than Godot supports. These failures have an empty chain. The previewer draws the lenient scene tree.
_Avoid_: "load error" for the whole scene.

### Animation

**GodotAnimation**:
One named Godot animation: a `[sub_resource type="Animation"]` with `length`, `loop_mode`, `step` and value **Track**s, built into a `THREE.AnimationClip` for playback.
_Avoid_: "AnimationClip" for the parsed form. Bare "clip".

**Animation library**:
The `[sub_resource type="AnimationLibrary"]` whose `_data` maps clip names to **GodotAnimation**s, referenced through `libraries/<name>`.
_Avoid_: bare "library".

**Track**:
One animated property of a **GodotAnimation**, which targets `NodePath("Node:property")` with ordered **Keyframe**s.
The `THREE.AnimationMixer` drives transform tracks, and the **AnimatedValue push registry** drives the wired non-transform ones (ADR-0016, ADR-0017).
_Avoid_: "channel".

**AnimatedValue push registry** (`r3f/contexts/AnimatedValueContext.tsx`):
The registry, keyed by `${nodePath}:${property}`, through which the active **AnimationPlayer** pushes sampled non-transform **Track** values to their target.
_Avoid_: "AnimatedFrame registry", "mixer", "central value context".

**Clip time**:
The time inside a **GodotAnimation** that playback shows, from zero to its `length`.
On the return pass of a ping-pong loop it runs back. The **Clip playback** moves it, and the mixer only samples it (ADR-0011).
_Avoid_: "action time".

**Blend program** (`r3f/animation/clipPlayback/blendProgram.ts`):
The clips that a driver plays at once, each with its weight and its time scale (ADR-0019). A player's program is its one selected clip at weight 1. The lead clip is the heaviest one, whose time the Animation tab shows.
_Avoid_: a clip of a program twice. The loop mode as a part of it, because the clip carries that.

**Clip playback** (`r3f/animation/clipPlayback/`):
The module that plays the **Blend program** of an **AnimationPlayer**, a **GLB animation driver** or an **AnimationTree driver** on its transport. It keeps the playhead of each clip, by the rules of the Godot class that the driver plays as (ADR-0011).
_Avoid_: a frame loop, a mixer or a playhead of a driver's own. AnimatedSprite2D as one of its drivers (ADR-0015).

**Animation transport**:
The play, pause and scrub state (`AnimationTransportContext`) and its dock-tab UI, bound to the one driver selected in the scene tree.
It starts stopped, and a change of selection stops playback and restores the authored pose.
_Avoid_: "scene-level transport". "timeline" or "player controls" for the whole transport.

**Scene playback** (`scene/playback/scenePlayback.ts`):
What a host's playback calls leave on an AnimationPlayer or AnimatedSprite2D: the assigned animation, whether it plays, its speed, and the clip time where the next frame sets the playhead. It also keeps the clip time the view drew last, which the calls read as Godot's `pos` (ADR-0100).
_Avoid_: **Animation transport** for this state. It belongs to the scene, not to a view.

**Runtime transport** (`r3f/animation/runtimeTransport.tsx`):
The transport the In-game view gives each driver, read from the **Scene playback** in place of the **Animation transport** (ADR-0100). It also gives the pass of a ping-pong clip that another view drew.
_Avoid_: a second set of drivers for the running game.

**RESET animation**:
Godot's rest-pose animation named exactly `RESET`, which the **Animation transport** picks by default only when it is the sole clip.
_Avoid_: `RESET` as an ordinary playable clip.

**Animation root** (`root_node`):
The scene node a clip's **Track** NodePaths resolve from, by default `..`, the player's parent (ADR-0011).
_Avoid_: "target root".

**GLB-embedded clip**:
An animation authored inside a `.glb` or `.gltf` that the glTF loader delivers as a ready-made `THREE.AnimationClip`, never a **GodotAnimation**.
_Avoid_: "GodotAnimation" for these. Bare "imported animation".

**GLB animation driver**:
A **GLBSceneRoot** that plays its **GLB-embedded clip**s with a mixer rooted on the group of the instance, activated by the imported AnimationPlayer node (ADR-0014).
_Avoid_: the **AnimationPlayer** slice as what plays these clips.

**AnimationTree driver**:
An **AnimationTree** that owns no clips and drives the driver its `anim_player` names with a **Blend program** evaluated at the authored `parameters/*` state (ADR-0019).
It plays nothing where the evaluation reaches a clip that driver lacks, and its **Animation transport** entry then holds the reason.
_Avoid_: **AnimationPlayer** for this driver. A selectable clip list.

**AnimationDriverRegistry** (`AnimationDriverContext`):
The `nodePath` to `{ object, clips, bind }` lookup that an **AnimationPlayer** or **GLB animation driver** publishes into once its clips load. `bind` gives the clips bound to the objects they move now.
It is two contexts: a stable register function and a reactive drivers map.
_Avoid_: **Animation transport** for this registry.

**Playback step** (`r3f/animation/`):
The pure per-frame decision of AnimatedSprite2D of which transition fires: ensure-playing, seek, hold-paused, stop-and-restore or none.
_Avoid_: this decision for a driver that plays clips, whose edges the **Clip playback** reads.

## Relationships

- A **SceneGraph** holds **Node**s, and its roots feed the **NodeDispatcher**. In 2D **viewport mode**, the **ControlCanvasWalker** draws Control subtrees in the same canvas.
- A **Node** references **ExtResource**s and **SubResource**s by id, and the **resource event bus** resolves a `.tres`'s own SubResources under a **Sub-resource path** (ADR-0046).
- A **CollisionShape3D** Node references one **collision-shape resource**, which the **collision gizmo** draws. A **CollisionPolygon3D** Node holds its own polygon.
- The three registries (**NodeRegistry**, **NodeComponentRegistry**, **ControlComponentRegistry**) share `typeName` keys but stay separate to keep the **React-free linter boundary**.
- A **vertical slice** exposes its behaviour through three **slice entry points**, one per registry domain.
- **Label3D**, **Label** and **RichTextLabel** share one shaping engine and font, but each run draws as Godot's text server draws it: FreeType's coverage of each outline (ADR-0069).
- An **AnimationPlayer** references an **Animation library**, whose **GodotAnimation**s carry the **Track**s that the **Animation transport** plays (ADR-0011).
- An **AnimationTree driver** drives the **AnimationPlayer** or **GLB animation driver** that it finds through the **AnimationDriverRegistry** (ADR-0019).
- A **sub-viewport** publishes into the **ViewportTextureRegistry**, and only its **viewport surface** dispatches its canvas subtree (ADR-0033).
- Both **Host (app)**s mount the same preview shell. VS Code feeds it by **Save-driven refresh**, and the web feeds it from the **Source pane** under **Hold-last-valid**.

## Flagged ambiguities

- "Shape": the CollisionShape3D Node holds a `shape` reference, and the **collision-shape resource** carries the geometry.
- "Transform container": physics bodies are **transform-only groups**, and "Container" means the 2D layout Controls.
- "Type": on a node it is the **Node type**, a Godot class. A Variant type is the kind of a value.
- "Registry": say **NodeRegistry** (parse), **NodeComponentRegistry** (3D render) or **ControlComponentRegistry** (2D render).
- "id": **UID reference** is the global `uid://`, and `id=` is the per-file resource handle.
- "AnimationClip": the parsed form is **GodotAnimation**, and the runtime object is always `THREE.AnimationClip`.
- "GLB AnimationPlayer": the AnimationPlayer node of the **Imported scene tree**, not the GLB root, activates the **Animation transport** (ADR-0014).
- "AnimatedFrame": the term is retired. The value-push path is the **AnimatedValue push registry** (ADR-0016, ADR-0017).
- "Zoom": always qualify it. In 2D it is a CSS scale factor (0.1–4), and in 3D it is the **Editor cursor**'s orbit radius in world units. A wheel zoom anchors to the pointer in both, and a touch pinch anchors only in 2D.
- "Host": **Host (app)** is the embedding application, and VS Code's process is always "extension host".
- "Viewport": bare "viewport" is the previewer's centre panel, and the Godot node is the hyphenated **sub-viewport** (ADR-0033).
- "Offscreen": only the canvas half of a **sub-viewport** is hidden from the parent (ADR-0033).
- "Key": React's remount key and three's `customProgramCacheKey` derive from one prop bag, and **Program input** names what they depend on (ADR-0038).
- "Transparency": a **geometry instance**'s `transparency` is a 0–1 fade, and a material's `transparency` is its alpha mode. Qualify it every time.
- "ControlDispatcher": the term is retired. The Control walker is **ControlCanvasWalker** (ADR-0037).
