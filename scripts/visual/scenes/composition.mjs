/**
 * Whole-scene composition and projection: integration scenes, sub-scene
 * instancing, physics bodies and their collision gizmos, decals, texture
 * filtering, curve-following and where a Node3D's parent link ends.
 */

export const SCENE_COMPOSITION_SCENES = [
  // No nodes: the grid and the prompt the empty canvas draws.
  // Chapter: what the whole view draws with no nodes, not a canvas item.
  { name: 'empty-scene-prompt', file: 'unit-empty-scene.tscn' },
  { name: 'mixed-nodes', file: 'integration-mixed-nodes.tscn' },
  { name: 'hallway-mockup', file: 'example-hallway-mockup.tscn' },
  // The one variable: a sky shader whose cubemap loads with the scene, from a cold load of a demo game.
  { name: 'platformer-game', file: 'demos/3d/platformer/game.tscn', settleTimeout: 120000 },
  // Instance root merge (ADR-0013): two instances of unit-instance-child.tscn
  // collapse into Area3D coins at x=±1.5, pinning the wrapper collapse and the
  // transform replace.
  { name: 'instanced-subscene', file: 'integration-instanced-subscene.tscn' },
  // A node seated through a `%Name` inside an instance (`parent="Player/%Pivot"`).
  {
    name: 'instanced-unique-parent',
    file: 'integration-instanced-unique-parent.tscn',
  },
  // A `%Hat` claim seated through `Player/%Pivot`, which a later heading releases. The quad's
  // ViewportTexture finds Hat where instantiate placed it, before the release.
  {
    name: 'instanced-unique-parent-released',
    file: 'integration-instanced-unique-parent-released.tscn',
  },
  // A host heading whose walk through an instance finds nothing (`Player/Inner/%Q`). Godot
  // re-roots it under the file root, so the orange box sits left of the origin, not under Inner.
  { name: 'escaped-heading-reroot', file: 'integration-escaped-heading-reroot.tscn' },
  // A host heading whose `%Lamp` walk leaves the instance. Godot seats it under Lamp, so the
  // orange box sits up and to the right, not under the instance.
  { name: 'escaped-heading-lamp', file: 'integration-escaped-heading-lamp.tscn' },
  // An `owner_uid_path` that ends inside an instance: the trail finds the owner table of
  // `Player/Inner`, which holds `%Lamp`, so the orange box sits under Lamp, left and up.
  { name: 'trail-owner-in-content', file: 'integration-trail-owner-in-content.tscn' },
  // A `parent_id_path` that ends inside an instance: the orange box is seated under `Player/Inner`
  // beside its blue box, not re-rooted to the file root.
  { name: 'trail-parent-in-content', file: 'integration-trail-parent-in-content.tscn' },
  // A `%Name` claimed by a heading that a trail seated inside an instance: the green box sits under it.
  { name: 'trail-name-in-content', file: 'integration-trail-name-in-content.tscn' },
  // An `owner=` walk that finds nothing in an instance: the trail's owner holds `%Lamp`, so Shade sits under Lamp.
  { name: 'trail-owner-fallback', file: 'integration-trail-owner-fallback.tscn' },
  // An `owner=` walk that finds nothing in one instance, with a trail owner in another: that owner holds `%Lamp`.
  { name: 'trail-owner-other-instance', file: 'integration-trail-owner-other-instance.tscn' },
  // An `owner=` walk that finds nothing in an instance, with the root as trail owner: the root holds `%Lamp`.
  { name: 'trail-owner-root-fallback', file: 'integration-trail-owner-root-fallback.tscn' },
  // A heading below a trail seat whose `owner=` names Player: Player's table holds `%Brim`, so the green box sits under it.
  { name: 'trail-foreign-owner-in-content', file: 'integration-trail-foreign-owner-in-content.tscn' },
  // A name an inherited root's base claimed first: the green box sits on the base's blue box, not the orange one.
  { name: 'trail-inherited-root-claim', file: 'integration-trail-inherited-root-claim.tscn' },
  // An instance of an inherited scene: its root owns the base's `%View`, which the quad's
  // ViewportTexture reads from that root.
  {
    name: 'instanced-inherited-unique-viewport',
    file: 'integration-instanced-inherited-unique-viewport.tscn',
  },
  // A typed node under a path inside an instanced `.glb`: the red box takes `Torso`'s transform
  // (moved, turned and halved), not the instance's. Rendered nowhere, the frame holds the grey
  // torso alone. Measured against Godot 4.6.3.
  { name: 'glb-typed-child', file: 'unit-glb-typed-child.tscn' },
  // The same attached nodes name a proxy by `%Name` as their visibility parent: the red box names
  // the proxy that draws and hides, the green box names the one that hides and draws.
  { name: 'glb-typed-child-visibility-parent', file: 'unit-glb-typed-child-visibility-parent.tscn' },
  // The one variable: the instanced scene inherits a `.glb`. A magenta box is a model that did not load, a
  // left model at the origin lost the inheriting root's transform, and a missing green box lost its seat.
  { name: 'glb-inherited', file: 'unit-glb-inherited.tscn' },
  // The variables: visible, top_level and a RemoteTransform3D on the root of an instanced `.glb`. A model in the
  // middle column is a hidden root that draws, and one at x = 0.6 is a root that its relay did not move.
  { name: 'glb-root-properties', file: 'unit-glb-root-properties.tscn' },
  // The one variable: a RemoteTransform3D names a mesh node inside an instanced `.glb`.
  { name: 'glb-relay-target', file: 'unit-glb-relay-target.tscn' },
  // The variables: a relay and the path of a CSGPolygon3D, each below a `.glb` node with an import pose.
  { name: 'glb-import-pose', file: 'unit-glb-import-pose.tscn' },
  // A type-less override of a GLB node sets its properties and adds no node: the model moves to the
  // right and its torso halves.
  { name: 'glb-property-override', file: 'unit-glb-property-override.tscn' },
  // The one variable: a type-less override whose path runs through the Skeleton3D and the
  // BoneAttachment3D Godot's importer builds, which the red box moves up through.
  { name: 'glb-skeleton-override', file: 'unit-glb-skeleton-override.tscn' },
  // The properties of the nodes the importer builds: the left model moves its Skeleton3D and halves
  // its skinned mesh by an override, the right lifts a node Godot makes a bone above its rest pose.
  { name: 'glb-frames', file: 'unit-glb-frames.tscn' },
  // The one variable: bone_idx seats the imported Sword attachment on Hip.
  { name: 'glb-bone-attachment', file: 'unit-glb-bone-attachment.tscn' },
  // The one variable: Hip turns both the skinned mesh and the attached Sword.
  { name: 'glb-skeleton-bone-pose', file: 'unit-glb-skeleton-bone-pose.tscn' },
  // The one variable: the Hip track moves an imported SHADOWS_ONLY mesh after its first shadow.
  {
    name: 'glb-skinned-shadow-only',
    file: 'unit-glb-skinned-shadow-only.tscn',
    mode: 'in-game',
    canvas: { width: 1152, height: 648 },
    hostCalls: [
      { settle: true },
      { path: 'AnimationPlayer', method: 'play', args: ['"slide"'] },
      { path: 'AnimationPlayer', method: 'advance', args: ['1.0'] },
    ],
  },
  // The one variable: CopyTransformModifier3D turns Sword with Hip inside an instanced GLB.
  { name: 'glb-skeleton-modifier', file: 'unit-glb-skeleton-modifier.tscn' },
  // Thin collision-gizmo lines are the most AA-sensitive content in the set.
  { name: 'physics-bodies', file: 'unit-physics-bodies.tscn' },
  // Collision gizmos on: `physics-bodies` leaves the toggle off. Catches a
  // capsule, sphere or cylinder falling through to a 1x1x1 box, and a gizmo
  // green whatever its `debug_color`. Thin wireframe lines, AA-sensitive.
  {
    name: 'collision-shapes',
    file: 'unit-collision-shapes.tscn',
    collisions: true,
  },
  // The one variable against `collision-shapes`: WorldBoundaryShape3D, drawn as Godot's filled square
  // and normal ray in four planes, one with a non-unit normal. Thin lines, AA-sensitive.
  {
    name: 'collision-world-boundary',
    file: 'unit-collision-world-boundary.tscn',
    collisions: true,
    camera: 'WorldBoundaryRoot/Camera',
  },
  // The one variable against `collision-shapes`: HeightMapShape3D, drawn as Godot's grid edges,
  // cell diagonals and filled cells in three grids, negative heights included. Thin lines, AA-sensitive.
  {
    name: 'collision-height-map',
    file: 'unit-collision-height-map.tscn',
    collisions: true,
    camera: 'HeightMapRoot/Camera',
  },
  // The one variable against `collision-shapes`: SeparationRayShape3D, drawn as Godot's single
  // segment along +Z in three lengths. Thin lines, AA-sensitive.
  {
    name: 'collision-separation-ray',
    file: 'unit-collision-separation-ray.tscn',
    collisions: true,
    camera: 'SeparationRayRoot/Camera',
  },
  // The other variable against `collision-shapes`: ConvexPolygonShape3D and ConcavePolygonShape3D,
  // drawn as Godot's edges and filled faces, a prism, a cube and a shared-edge soup.
  {
    name: 'collision-polygon-shapes',
    file: 'unit-collision-polygon-shapes.tscn',
    collisions: true,
    camera: 'PolygonRoot/Camera',
  },
  // The variables: the fill of every Shape3D class, `debug_fill` off, and a shape two nodes colour.
  {
    name: 'collision-fill',
    file: 'unit-collision-fill.tscn',
    collisions: true,
    camera: 'CollisionFill/Camera',
  },
  // The variables: a hidden node and a disabled one, and the prisms of two CollisionPolygon3D nodes.
  {
    name: 'collision-visibility',
    file: 'unit-collision-visibility.tscn',
    collisions: true,
    camera: 'CollisionVisibility/Camera',
  },
  // Decal projects a local SVG checkerboard onto the floor its box intersects
  // (mixed per fragment), one plain and one tinted. The box gizmo
  // is a gizmo, which a capture draws only with `gizmos: true` (ADR-0056), so this is the runtime
  // view: projection only. The projection edges are AA-sensitive.
  { name: 'decal', file: 'unit-decal.tscn' },
  // The one variable against `decal`: a receiver on `layers = 2` under a
  // `cull_mask` that clears layer 2. Godot's rule is `decal.cull_mask &
  // instance.layers`, so the left floor shows bare albedo and the right one the
  // checkerboard. `unit-decal.tscn` uses cull_mask = 1048575, which excludes nothing.
  { name: 'decal-cull-mask', file: 'unit-decal-cull-mask.tscn' },
  // The one variable against `decal`: the floor's subdivision. Godot mixes a decal per fragment,
  // so a floor of two triangles shows the same checkerboard as a fine one. A per-vertex mix draws
  // nothing on the coarse floor.
  { name: 'decal-triangulation', file: 'unit-decal-triangulation.tscn' },
  // The one variable against `decal`: a roughness texture on the receiver. Godot keeps it under a
  // decal, so the highlight of the smooth end runs through the footprint. A scalar roughness cuts it
  // off at the box.
  { name: 'decal-roughness-receiver', file: 'unit-decal-roughness-receiver.tscn' },
  // The one variable against `decal`: the project's `rendering/textures/decals/filter`, Nearest. An
  // 8 by 8 texture magnified over the floor keeps hard texel edges. The default filter blurs them.
  { name: 'decal-filter', file: 'decal-filter/unit-decal-filter.tscn' },
  // The one variable against `decal`: `texture_normal`. Godot mixes the map into the receiver's
  // normal by the decal's alpha, so the footprint shows bumps in the light.
  { name: 'decal-normal-map', file: 'unit-decal-normal-map.tscn' },
  // The one variable against `decal`: `texture_orm`. A smooth metal map turns the footprint into a
  // mirror that takes the omni light as one highlight.
  { name: 'decal-orm-map', file: 'unit-decal-orm-map.tscn' },
  // The one variable against `decal`: `texture_emission` with no albedo. Godot adds the emission
  // beside the albedo branch, so the footprint glows in the pattern of the texture.
  { name: 'decal-emission-map', file: 'unit-decal-emission-map.tscn' },
  // One image, two StandardMaterial3D sub-resources differing only in
  // `texture_filter` (0 NEAREST, 3 LINEAR_WITH_MIPMAPS): the one scene that sees
  // per-material texture cloning. The loader caches one THREE.Texture per path,
  // so filter state written onto it renders both quads the same.
  { name: 'material-texture-filter', file: 'unit-material-texture-filter.tscn' },
  // The one variable: `texture_filter` 2 to 5 over stripes at a grazing angle. Nearest with Mipmaps and
  // Anisotropic needs the GPU write of `viewportAnisotropy.ts`, which three skips under a nearest magnification.
  { name: 'material-texture-filter-anisotropic', file: 'unit-material-texture-filter-anisotropic.tscn' },
  // `anisotropy_flowmap` as a real PNG: the one scene where a decoded image
  // reaches the repack (Godot keeps strength in alpha, three.js reads blue),
  // through a canvas readback no headless unit test can do. Without it the right
  // sphere copies the left one. Without the repack its highlight flattens.
  {
    name: 'material-anisotropy-flowmap',
    file: 'unit-material-anisotropy-flowmap.tscn',
  },
  // A PathFollow2D places a polygon along its parent's curve at the authored progress.
  { name: 'pathfollow2d-follow', file: 'unit-pathfollow2d.tscn', mode: '2d' },
  // The one variable: a follower as a direct child or beneath a plain Node2D.
  { name: 'pathfollow2d-parent', file: 'unit-pathfollow2d-parent.tscn', mode: '2d' },
  // A BoxMesh PathFollow3D at progress_ratio 0.5 along its Path3D. The curve
  // gizmo is off in a capture without `gizmos: true` (ADR-0056), so this pins the follower's
  // placement.
  { name: 'pathfollow3d-follow', file: 'unit-pathfollow-3d.tscn' },
  // The variables: rotation_mode and tilt_enabled on a banked curve, with a fin to show roll.
  { name: 'pathfollow3d-tilt-on', file: 'unit-pathfollow-3d-tilt-on.tscn' },
  // The variables: the same five rotation modes with the tilt off, so only the curve frame turns the fin.
  { name: 'pathfollow3d-tilt-off', file: 'unit-pathfollow-3d-tilt-off.tscn' },
  // The two follow scenes with the curve in a `.tres`: each must match its inline twin.
  // Chapter: a curve from a .tres file, beside the follow scenes it must match.
  { name: 'path2d-curve-file', file: 'unit-path2d-curve-file.tscn', mode: '2d' },
  // Chapter: a curve from a .tres file, beside the follow scenes it must match.
  { name: 'path3d-curve-file', file: 'unit-path3d-curve-file.tscn' },
  // Where a Node3D's parent link ends (ADR-0008): a plain Node between two
  // Node3Ds drops the transform, and a hidden one no longer hides; top_level
  // drops the transform alone. Each box lands beside the grey reference.
  { name: 'node3d-plain-node-transform', file: 'unit-node3d-plain-node-transform.tscn' },
  { name: 'node3d-plain-node-visibility', file: 'unit-node3d-plain-node-visibility.tscn' },
  { name: 'node3d-top-level', file: 'unit-node3d-top-level.tscn' },
  // A Node3D under a moved, hidden Node2D is a root of the world: the orange box beside the grey one.
  { name: 'node3d-below-node2d', file: 'unit-node3d-below-node2d.tscn' },
  // A `parent="Gone"` that does not walk, and a `parent_id_path` naming `Moved`: the orange box sits
  // under Moved at x = 1.5, right of the grey reference, not under the root at x = 0.5.
  // Chapter: where the parent link ends, not a node icon.
  { name: 'node-parent-id-path', file: 'unit-node-parent-id-path.tscn' },
  // A hidden AudioListener3D over an orange box: a type that draws nothing of
  // its own still hides its subtree, so only the grey reference draws.
  { name: 'transform-only-3d-hidden', file: 'unit-transform-only-3d-hidden.tscn' },
];
