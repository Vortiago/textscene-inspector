/**
 * Mesh primitives and the CSG operations over them: one golden per shape, per
 * boolean, and per material mapping.
 */

export const PRIMITIVE_SCENES = [
  // Mesh primitives and StandardMaterial3D features.
  { name: 'box-mesh', file: 'unit-box-mesh.tscn' },
  { name: 'box-mesh-texture-uv', file: 'unit-box-mesh-texture-uv.tscn' },
  { name: 'capsule-mesh', file: 'unit-capsule-mesh.tscn' },
  { name: 'capsule-mesh-texture-uv', file: 'unit-capsule-mesh-texture-uv.tscn' },
  { name: 'cylinder-mesh', file: 'unit-cylinder-mesh.tscn' },
  { name: 'cylinder-mesh-texture-uv', file: 'unit-cylinder-mesh-texture-uv.tscn' },
  // An ArrayMesh of lines: segments one pixel wide, lit as a +Z normal, a vertex-coloured strip, and a mesh of triangles and lines.
  { name: 'array-mesh-lines', file: 'unit-array-mesh-lines.tscn' },
  // The same surfaces under textured, emissive, metal, additive, alpha and vertex-colour materials, and an odd index count.
  { name: 'array-mesh-lines-materials', file: 'unit-array-mesh-lines-materials.tscn' },
  // The one variable: a rigid triangle followed by skinned points and a line strip.
  { name: 'array-mesh-skinned-parts', file: 'unit-array-mesh-skinned-parts.tscn', camera: 'Root/Camera3D' },
  { name: 'point-mesh', file: 'unit-point-mesh.tscn' },
  { name: 'point-mesh-gridmap', file: 'unit-point-mesh-gridmap.tscn' },
  // An ArrayMesh lines surface as a MeshLibrary item, at four cells, one turned a half turn about Y.
  { name: 'array-mesh-lines-gridmap', file: 'unit-array-mesh-lines-gridmap.tscn' },
  { name: 'prism-mesh', file: 'unit-prism-mesh.tscn' },
  { name: 'prism-mesh-texture-uv', file: 'unit-prism-mesh-texture-uv.tscn' },
  { name: 'quadmesh', file: 'unit-quadmesh.tscn' },
  { name: 'quadmesh-orientation', file: 'unit-quadmesh-orientation.tscn' },
  { name: 'sphere-mesh-texture-uv', file: 'unit-sphere-mesh-texture-uv.tscn' },
  { name: 'text-mesh', file: 'unit-text-mesh.tscn' },
  // The same scene under an OpenType-CFF font, whose outlines are cubic.
  { name: 'text-mesh-cff', file: 'unit-text-mesh-cff.tscn' },
  // The same scene with a FontVariation embolden on the font, which grows each outline before it is extruded.
  { name: 'text-mesh-embolden', file: 'unit-text-mesh-embolden.tscn' },
  // The same font at an embolden where Godot fails to triangulate the a and draws no face for it.
  { name: 'text-mesh-triangulation-failure', file: 'unit-text-mesh-triangulation-failure.tscn' },
  // The same scene under a variable `.woff2`, whose transformed `glyf` the reader rebuilds.
  { name: 'text-mesh-woff2', file: 'unit-text-mesh-woff2.tscn' },
  // The same font at small sizes, where the font's hints snap the outline to whole pixels.
  { name: 'text-mesh-hinting', file: 'unit-text-mesh-hinting.tscn' },
  // A variable font at its default and at wght 700, drawn through gvar and cvar.
  { name: 'text-mesh-variable-instance', file: 'unit-text-mesh-variable-instance.tscn' },
  // A proportional variable font at wght 800 and wdth 80, whose HVAR moves each advance.
  { name: 'text-mesh-variable-advance', file: 'unit-text-mesh-variable-advance.tscn' },
  // The same sizes under a font with no hints, which FreeType's auto-hinter snaps to whole pixels.
  { name: 'text-mesh-autohint', file: 'unit-text-mesh-autohint.tscn' },
  // The same scene with no `font`, which draws Godot's default font, and again in a project whose
  // `gui/theme/custom_font` names a CFF font.
  { name: 'text-mesh-default-font', file: 'unit-text-mesh-default-font.tscn' },
  { name: 'text-mesh-system-font', file: 'unit-text-mesh-system-font.tscn' },
  // The same scene, plus a Label3D, on a SystemFont as `gui/theme/custom_font`, which has no face:
  // each glyph draws a fallback quad, and the Label3D draws nothing.
  { name: 'text-mesh-custom-font-system-font', file: 'custom-font-system-font/unit-custom-font-system-font-3d.tscn' },
  // The variables: a tab, a break, a control and a joiner on that SystemFont, in a TextMesh and a Label3D.
  // Godot 4.6.3: 0 px over 2/255.
  {
    name: 'text-mesh-custom-font-system-font-control-characters',
    file: 'custom-font-system-font/unit-custom-font-system-font-control-characters-3d.tscn',
  },
  { name: 'text-mesh-project-default-font', file: 'project-default-font/unit-text-mesh-project-default-font.tscn' },
  // The one variable: a TextMesh's paragraph direction, language and structured override.
  { name: 'text-mesh-text-direction', file: 'unit-text-mesh-text-direction.tscn', camera: 'Root/Camera3D' },
  { name: 'torus-mesh', file: 'unit-torus-mesh.tscn' },
  { name: 'torus-mesh-texture-uv', file: 'unit-torus-mesh-texture-uv.tscn' },
  { name: 'tube-trail-mesh-texture-uv', file: 'unit-tube-trail-mesh-texture-uv.tscn' },
  { name: 'ribbon-trail-mesh-texture-uv', file: 'unit-ribbon-trail-mesh-texture-uv.tscn' },
  // A MeshInstance3D bound to a Skeleton3D bends the ribbon along the posed bones.
  { name: 'mesh-instance-3d-skinned-ribbon', file: 'unit-mesh-instance-3d-skinned-ribbon.tscn' },
  // An ArrayMesh whose skin_data binds it to the same kind of skeleton.
  { name: 'mesh-instance-3d-skinned-arraymesh', file: 'unit-mesh-instance-3d-skinned-arraymesh.tscn' },
  // The same skeleton bends a TubeTrailMesh, whose caps follow the first and the last bone.
  { name: 'mesh-instance-3d-skinned-tube', file: 'unit-mesh-instance-3d-skinned-tube.tscn' },
  // A CopyTransformModifier3D copies the rotation of b2 onto b4, so the ribbon bends a second time.
  { name: 'copy-transform-modifier-3d-ribbon', file: 'unit-copy-transform-modifier-3d-ribbon.tscn' },
  // The one variable: TwoBoneIK3D bends b1 and b3 toward a target on the side chosen by a pole.
  { name: 'two-bone-ik-3d-ribbon', file: 'unit-two-bone-ik-3d-ribbon.tscn' },
  // The one variable: b3 aims its negative Y axis at a node outside the skeleton.
  { name: 'aim-modifier-3d-ribbon', file: 'unit-aim-modifier-3d-ribbon.tscn' },
  // The one variable: LookAtModifier3D turns b2 toward the target node.
  { name: 'look-at-modifier-3d-ribbon', file: 'unit-look-at-modifier-3d-ribbon.tscn' },
  // The one variable: b4 maps the Z rotation of b2 onto a reversed angle range.
  { name: 'convert-transform-modifier-3d-ribbon', file: 'unit-convert-transform-modifier-3d-ribbon.tscn' },
  // The variables: a forward external seat and a modifier that reads a seated attachment.
  { name: 'bone-attachment-3d-entry-order', file: 'unit-bone-attachment-3d-entry-order.tscn' },
  // The one variable: which end of an external attachment its PathFollow3D carries.
  { name: 'bone-attachment-3d-path-follow', file: 'unit-bone-attachment-3d-path-follow.tscn' },
  { name: 'bone-attachment-3d-follow', file: 'unit-bone-attachment-3d-follow.tscn' },
  { name: 'bone-attachment-3d-override-pose', file: 'unit-bone-attachment-3d-override-pose.tscn' },
  { name: 'bone-attachment-3d-overrides', file: 'unit-bone-attachment-3d-overrides.tscn' },
  // The same ribbon and skeleton inside an instanced scene bend as they do in the host file.
  {
    name: 'mesh-instance-3d-skinned-ribbon-instanced',
    file: 'unit-mesh-instance-3d-skinned-ribbon-instanced.tscn',
  },
  // A Skin whose binds name the bones bends the ribbon along them, behind a root bone the automatic skin would bind.
  { name: 'mesh-instance-3d-skin-by-name', file: 'unit-mesh-instance-3d-skin-by-name.tscn' },
  // The tangent frame every ported builder writes, under a normal map and each light type.
  { name: 'primitive-mesh-normal-map', file: 'unit-primitive-mesh-normal-map.tscn' },
  // The steps PrimitiveMesh applies after every builder: the UV2 layout and `flip_faces`.
  { name: 'primitive-mesh-uv2', file: 'unit-primitive-mesh-uv2.tscn' },
  { name: 'primitive-mesh-flip-faces', file: 'unit-primitive-mesh-flip-faces.tscn' },
  { name: 'csg-box-3d', file: 'unit-csg-box.tscn' },
  { name: 'csg-sphere-3d', file: 'unit-csg-sphere.tscn' },
  { name: 'csg-cylinder-3d', file: 'unit-csg-cylinder.tscn' },
  // Godot's ring is in XZ with the hole on +Y, and `sides`/`ring_sides` mean the
  // opposite of three's TorusGeometry naming. Includes an all-defaults torus so a
  // wrong default cannot hide behind explicit dimensions.
  { name: 'csg-torus-3d', file: 'unit-csg-torus.tscn' },
  // A combiner draws nothing itself: the visible subtree is its CSGBox3D
  // children. The second, hidden combiner contributes nothing. If its sphere
  // appears, the node fell through to the generic fallback, which ignores `visible`.
  { name: 'csg-combiner-3d', file: 'unit-csg-combiner.tscn' },
  // The only end-to-end CSGMesh3D mesh resolution: no vendored scene has one.
  // The third node has no `mesh` and draws nothing rather than a placeholder.
  { name: 'csg-mesh-3d', file: 'unit-csg-mesh.tscn' },
  // The mesh sources: a .tres ArrayMesh, a .tres PrimitiveMesh and an inline ArrayMesh,
  // each drawn under its own surface materials, alone and inside a boolean.
  { name: 'csg-mesh-sources', file: 'unit-csg-mesh-sources.tscn' },
  // An open brush is an empty manifold: the quad and the open cylinder draw nothing, the
  // box beside them draws, and an open quad under a subtraction removes nothing.
  { name: 'csg-mesh-open-brush', file: 'unit-csg-mesh-open-brush.tscn' },
  // A TextMesh in a CSGMesh3D builds its brush from the glyph outlines once its font loads: the left
  // text draws as a solid, the right one cuts its letters out of a box.
  { name: 'csg-mesh-text-mesh', file: 'unit-csg-mesh-text-mesh.tscn' },
  // A texture on a brush: each shape's V must run the way Godot's does.
  { name: 'csg-texture-uv', file: 'unit-csg-texture-uv.tscn' },
  // DEPTH extrudes to local -Z over [-depth, 0], not to +Z and not centred. The
  // Staircase is concave, so its caps need a real triangulator. The last node
  // writes nothing, so a wrong default polygon makes it vanish.
  { name: 'csg-polygon-depth', file: 'unit-csg-polygon-depth.tscn' },
  // SPIN revolves about +Y sweeping +X toward -Z. A partial spin gets both end
  // caps. A full revolution gets none and closes on itself.
  { name: 'csg-polygon-spin', file: 'unit-csg-polygon-spin.tscn' },
  // PATH is the only scene that exercises the path_node resolution pass together
  // with the curve tessellation, and it covers both NodePath shapes the corpus
  // writes: a sibling and a child.
  { name: 'csg-polygon-path', file: 'unit-csg-polygon-path.tscn' },
  // The same polygons and Path3D nodes inside an instanced scene draw the same extrusions.
  { name: 'csg-polygon-path-instanced', file: 'unit-csg-polygon-path-instanced.tscn' },
  // The same scene with its Curve3D in a .tres: the live tree requests the file a pass reads.
  { name: 'csg-polygon-path-curve-file', file: 'unit-csg-polygon-path-curve-file.tscn' },
  // Real boolean evaluation (ADR-0027). If the three groups render the same, a
  // solid block beside a solid ball, the evaluator has stopped running.
  { name: 'csg-boolean-ops', file: 'unit-csg-boolean-ops.tscn' },
  // The only scene that can catch a group/materialIndex remap bug: with one
  // material everywhere a wrong slot mapping is invisible.
  { name: 'csg-multi-material', file: 'unit-csg-multi-material.tscn' },
  // Transparency, the one measured confounder no other CSG scene covers.
  { name: 'csg-transparency', file: 'unit-csg-transparency.tscn' },
  // The one variable: the `material_override` and `material_overlay` of a CSG root, which no other
  // CSG scene sets.
  { name: 'csg-instance-materials', file: 'unit-csg-instance-materials.tscn' },
];
