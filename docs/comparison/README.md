# Godot ⇄ TextScene: node comparison sheets

Each sheet shows how this previewer renders one Godot node type against real
Godot 4.6.3, from the same camera.
`pnpm recapture` renders the images again. The
gallery is generated and untracked. `pnpm docs:gallery` writes it to `index.html` here,
and the dev site serves it at `/parity/`. `pnpm docs:gallery --check` builds it without writing
and fails when the build fails, in `validate` and CI.

Each sheet lives beside the code it documents, as `<slice>/comparison.md`.

## How to read a sheet's Linting chapter

Every sheet carries a generated `## Linting` block (`pnpm docs:lint-sections`,
verified in CI). It lists the validators and rules that reach that node type.
Hand-written prose below it says what the lenient parser does instead. The four
facts below are true of every node, so this file states them once.

**The two parsers disagree on purpose.** `TscnParser` renders what it can.
`StrictTscnParser` reports everything. Where strict rejects a value, lenient
substitutes a documented default and continues. Each sheet's prose describes
that substitution.

**The lenient parser reports four structural errors only to its observer**:
`INVALID_HEADING_FORMAT`, `INVALID_PROPERTY_FORMAT`, `MISSING_HEADING_FIELD` and
`MISPLACED_HEADING`. The last one marks a heading that Godot takes elsewhere or
not at all, such as an `[editable]` heading before the first node. The strict
parser adds `MISSING_NODE_NAME`, `MISSING_NODE_IDENTIFIER` and
`INSTANCE_PLACEHOLDER_ROOT`. Where Godot stops the load, such as at a refused
heading, the scene records the stop as `headingStop`. The lenient parser still
builds the nodes it reads, and the load failure names Godot's error from the
stop.

**Two classes of property are never format-checked, even by strict.**
`propertyRefusal` skips validation for a value whose text runs over several
lines (shader source, long label text) and for any property whose owning type
is unknown. A value on the line after its key is one line, so it is checked.
A property override on an instanced child (`instance=`) is therefore never
validated. Existence checks stay silent across an instance boundary on purpose.

**Semantic rules run on every scene the strict parser could build.** A format
error does not withhold the tree, so a file reports its parse errors and the
semantic findings under them together. A pre-current format header is the one
exception. It reports a single `legacy-format-version` info and nothing else.

## What a RemoteTransform relay cycle shows

`RemoteTransform2D` and `RemoteTransform3D` share one implementation and one set
of limitations, so this file records them once.

A relay pushes its transform each time its own global transform changes, in the
order of Godot's transform-change list. A chain of relays settles in the first
frames. A relay cycle never settles, because Godot moves it on every frame.
The previewer draws the frame that `pnpm ref:godot` captures, and the project's
physics tick rate decides how far the cycle has moved by then. A 3D mesh in the
cycle draws where its last transform notification left it, which can be a push
behind its node.

## Why a 2D background reads 77 here and 76 in Godot

Both sides clear a 2D scene to `default_clear_color`, 0.3 grey. Godot hands that
float to the driver as the clear colour (`renderer_canvas_render_rd.cpp`),
so the driver picks the byte. In float32, 0.3 × 255 is exactly 76.5, a tie.
`pnpm ref:godot` renders on Vulkan through lavapipe, which gives 76.
`--rendering-driver opengl3` gives 77, and so does the previewer's WebGL clear. This
1/255 gap is not a parity defect. A translucent fill over that clear reads one level higher on lavapipe, which rounds a blend differently from SwiftShader.

## Where the previewer's side renders

`pnpm ref:godot` renders on lavapipe, Mesa's software Vulkan driver, and every capture that measures against Godot renders on it too: Chromium runs ANGLE's Vulkan backend over lavapipe (`launchGodotComparisonBrowser`). The visual goldens keep SwiftShader, so their baselines are equal on every host.

A comparison picture can change with the Mesa version. Between 25.2.8 and 26.1.5, a lit 2D canvas moves by at most 2/255 in Godot, and the previewer moves with it. `pnpm recapture` leaves an image alone when its pixels stay the same.

The two drivers rasterise differently. SwiftShader snaps each vertex to 1/16 px and lavapipe to 1/256 px, so a quad edge within 1/32 px of a pixel centre covers that pixel on one and not on the other. That gap shows as lone edge pixels, for example on a CPUParticles2D quad. The launch fails when WebGL does not report an llvmpipe renderer, and never falls back to SwiftShader.

## Why a sampled sRGB texture can read one step off in Godot

Godot defines no sRGB decode on this path. A `source_color` sampler reads the texture's sRGB view (`rd_texture_srgb` in `material_storage.cpp`), which is `DATA_FORMAT_R8G8B8A8_SRGB` for an RGB8 or RGBA8 image and for a ViewportTexture's render target (`texture_storage.cpp`). The driver decodes the texel.

`pnpm ref:godot` runs on lavapipe, which decodes with a cubic polynomial (`lp_bld_format_srgb.c`, called from `lp_bld_format_soa.c`, Mesa 25.2.8). The polynomial is a fraction of a step from the exact decode, so an unscaled texel keeps its byte. A texel that light, exposure, a tone map or filtering scales can land one step off, up or down. Godot's canvas samples the plain texture format unless its 2D target is HDR (`texture_storage.cpp:754`), and the previewer's canvas does the same, so a 2D texture carries no decode offset. A 3D `source_color` slot samples the sRGB view in both, so lavapipe's offset appears on the previewer's side only. A GPU decodes exactly. This gap is not a parity defect.

## Why anisotropic filtering can differ from the Godot reference

`pnpm ref:godot` samples on lavapipe, which implements the anisotropic algorithm that the Vulkan specification suggests. It takes `ceil(rho_max / rho_min)` taps, capped at `1 << anisotropic_filtering_level`, spaced `1 / (N + 1)` of the longer screen-space gradient apart. Each tap is trilinear at the level of `rho_max / N` (`lp_bld_sample.c`, `lp_bld_sample_soa.c`, Mesa 25.2.8).

The previewer asks the browser's driver for the same maximum. A comparison capture runs on lavapipe too, so both sides take the same taps. A GPU's pattern differs from lavapipe's, so a previewer on a GPU differs from this reference. That gap is not a parity defect.

## 3D

- [AimModifier3D](../../packages/textscene-core/src/nodes/3d/skeleton/aimmodifier3d/comparison.md): nothing (a transform-only modifier that edits the Skeleton3D pose)
- [AnimatableBody3D](../../packages/textscene-core/src/nodes/physics/3d/animatablebody3d/comparison.md): nothing (a transform-only group)
- [AnimatedSprite3D](../../packages/textscene-core/src/nodes/3d/animatedsprite3d/comparison.md): the authored SpriteFrames frame on a textured quad
- [AnimationPlayer](../../packages/textscene-core/src/nodes/animation/animationplayer/comparison.md): no geometry of its own, a working driver of other nodes' properties
- [AnimationTree](../../packages/textscene-core/src/nodes/animation/animationtree/comparison.md): no geometry of its own, a working blend-tree driver
- [Area3D](../../packages/textscene-core/src/nodes/physics/3d/area3d/comparison.md): an invisible transform-only group
- [AreaLight3D](../../packages/textscene-core/src/nodes/3d/lights/arealight3d/comparison.md): a THREE.RectAreaLight shaded as Godot 4.7.2's area light
- [AudioListener3D](../../packages/textscene-core/src/nodes/3d/audiolistener3d/comparison.md): a billboard icon on a transform-only group
- [AudioStreamPlayer3D](../../packages/textscene-core/src/nodes/audio/audiostreamplayer3d/comparison.md): a billboard icon, and a range and cone gizmo for the selected node
- [BoneAttachment3D](../../packages/textscene-core/src/nodes/3d/skeleton/boneattachment3d/comparison.md): nothing (a transform-only group whose children ride their bone)
- [BoneConstraint3D](../../packages/textscene-core/src/nodes/3d/skeleton/boneconstraint3d/comparison.md): nothing (the base class makes no edit to the pose)
- [BoneTwistDisperser3D](../../packages/textscene-core/src/nodes/3d/skeleton/bonetwistdisperser3d/comparison.md): nothing yet, Godot disperses one bone's twist up its chain, the previewer does not
- [Camera3D](../../packages/textscene-core/src/nodes/3d/camera3d/comparison.md): Godot's editor frustum gizmo, drawn for every camera
- [CCDIK3D](../../packages/textscene-core/src/nodes/3d/skeleton/ccdik3d/comparison.md): nothing yet, Godot solves its chain onto the target each frame, the previewer does not
- [CharacterBody3D](../../packages/textscene-core/src/nodes/physics/3d/characterbody3d/comparison.md): a transform-only Node3D group
- [CollisionPolygon3D](../../packages/textscene-core/src/nodes/physics/3d/collisionpolygon3d/comparison.md): nothing (a transform-only group)
- [CollisionShape3D](../../packages/textscene-core/src/nodes/physics/3d/collisionshape3d/comparison.md): a toggle-gated collision wireframe
- [ConeTwistJoint3D](../../packages/textscene-core/src/nodes/physics/3d/conetwistjoint3d/comparison.md): a transform group with a cone for each body for every node
- [ConvertTransformModifier3D](../../packages/textscene-core/src/nodes/3d/skeleton/converttransformmodifier3d/comparison.md): nothing (a transform-only modifier that edits the Skeleton3D pose)
- [CopyTransformModifier3D](../../packages/textscene-core/src/nodes/3d/skeleton/copytransformmodifier3d/comparison.md): nothing (a transform-only modifier that edits the pose of the Skeleton3D above it)
- [CPUParticles3D](../../packages/textscene-core/src/nodes/3d/particles/cpuparticles3d/comparison.md): one instance of the mesh per particle, in a settled pose
- [CSGBox3D](../../packages/textscene-core/src/nodes/3d/csg/csgbox3d/comparison.md): a solid box mesh
- [CSGCombiner3D](../../packages/textscene-core/src/nodes/3d/csg/csgcombiner3d/comparison.md): a grouping node whose children fold into one solid
- [CSGCylinder3D](../../packages/textscene-core/src/nodes/3d/csg/csgcylinder3d/comparison.md): a solid cylinder or cone mesh
- [CSGMesh3D](../../packages/textscene-core/src/nodes/3d/csg/csgmesh3d/comparison.md): a solid built from an arbitrary Mesh resource
- [CSGPolygon3D](../../packages/textscene-core/src/nodes/3d/csg/csgpolygon3d/comparison.md): a 2D profile swept into a solid
- [CSGSphere3D](../../packages/textscene-core/src/nodes/3d/csg/csgsphere3d/comparison.md): a solid sphere mesh
- [CSGTorus3D](../../packages/textscene-core/src/nodes/3d/csg/csgtorus3d/comparison.md): a solid torus mesh
- [Decal](../../packages/textscene-core/src/nodes/3d/decal/comparison.md): a texture projected onto the surfaces its box intersects
- [DirectionalLight3D](../../packages/textscene-core/src/nodes/3d/lights/directionallight3d/comparison.md): a THREE.DirectionalLight
- [FABRIK3D](../../packages/textscene-core/src/nodes/3d/skeleton/fabrik3d/comparison.md): nothing yet, Godot drags its chain onto the target each frame, the previewer does not
- [FogVolume](../../packages/textscene-core/src/nodes/3d/fogvolume/comparison.md): density, scattering and emission added to the volumetric fog
- [Generic6DOFJoint3D](../../packages/textscene-core/src/nodes/physics/3d/generic6dofjoint3d/comparison.md): a transform group with the travel of each axis and a circle per axis for each body for every node
- [GeometryInstance3D](../../packages/textscene-core/src/nodes/3d/geometryinstance3d/comparison.md): a transform-only group
- [GPUParticles3D](../../packages/textscene-core/src/nodes/3d/particles/gpuparticles3d/comparison.md): each draw pass at every particle, in a settled pose
- [GPUParticlesAttractorBox3D](../../packages/textscene-core/src/nodes/3d/particles/attractors/gpuparticlesattractorbox3d/comparison.md): a force on the particles inside its box
- [GPUParticlesAttractorSphere3D](../../packages/textscene-core/src/nodes/3d/particles/attractors/gpuparticlesattractorsphere3d/comparison.md): a force on the particles inside its sphere
- [GPUParticlesAttractorVectorField3D](../../packages/textscene-core/src/nodes/3d/particles/attractors/gpuparticlesattractorvectorfield3d/comparison.md): a force on the particles inside its field
- [GPUParticlesCollisionBox3D](../../packages/textscene-core/src/nodes/3d/particles/collisions/gpuparticlescollisionbox3d/comparison.md): a collider for the particles
- [GPUParticlesCollisionHeightField3D](../../packages/textscene-core/src/nodes/3d/particles/collisions/gpuparticlescollisionheightfield3d/comparison.md): a collider for the particles
- [GPUParticlesCollisionSDF3D](../../packages/textscene-core/src/nodes/3d/particles/collisions/gpuparticlescollisionsdf3d/comparison.md): a collider for the particles
- [GPUParticlesCollisionSphere3D](../../packages/textscene-core/src/nodes/3d/particles/collisions/gpuparticlescollisionsphere3d/comparison.md): a collider for the particles
- [GridMap](../../packages/textscene-core/src/nodes/3d/gridmap/comparison.md): a THREE.InstancedMesh per MeshLibrary item surface in each octant, one THREE.Points per points surface, one THREE.LineSegments per lines surface
- [HingeJoint3D](../../packages/textscene-core/src/nodes/physics/3d/hingejoint3d/comparison.md): a transform group with the hinge axis and a circle for each body for every node
- [ImporterMeshInstance3D](../../packages/textscene-core/src/nodes/3d/importermeshinstance3d/comparison.md): nothing (a transform-only group)
- [JacobianIK3D](../../packages/textscene-core/src/nodes/3d/skeleton/jacobianik3d/comparison.md): nothing yet, Godot converges its chain onto the target each frame, the previewer does not
- [Label3D](../../packages/textscene-core/src/nodes/3d/label3d/comparison.md): canvas-rasterised glyph quads, billboard-able
- [LightmapGI](../../packages/textscene-core/src/nodes/3d/lightmapgi/comparison.md): the baked lightmap on each mesh its data names
- [LightmapProbe](../../packages/textscene-core/src/nodes/3d/lightmapprobe/comparison.md): nothing yet, Godot samples it to light dynamic objects, the previewer does not
- [LimitAngularVelocityModifier3D](../../packages/textscene-core/src/nodes/3d/skeleton/limitangularvelocitymodifier3d/comparison.md): a rotation speed limit on the bones of the parent Skeleton3D
- [LookAtModifier3D](../../packages/textscene-core/src/nodes/3d/skeleton/lookatmodifier3d/comparison.md): nothing (a transform-only modifier that edits the Skeleton3D pose)
- [Marker3D](../../packages/textscene-core/src/nodes/3d/marker3d/comparison.md): an axis-cross gizmo for every node
- [MeshInstance3D](../../packages/textscene-core/src/nodes/3d/meshinstance3d/comparison.md): a THREE.Mesh
- [ModifierBoneTarget3D](../../packages/textscene-core/src/nodes/3d/skeleton/modifierbonetarget3d/comparison.md): nothing yet, Godot mirrors its bone onto its transform, the previewer does not
- [MultiMeshInstance3D](../../packages/textscene-core/src/nodes/3d/multimeshinstance3d/comparison.md): a THREE.InstancedMesh of the MultiMesh's mesh
- [NavigationAgent3D](../../packages/textscene-core/src/nodes/3d/navigationagent3d/comparison.md): nothing (non-visual navigation helper)
- [NavigationLink3D](../../packages/textscene-core/src/nodes/3d/navigationlink3d/comparison.md): nothing (a transform-only group)
- [NavigationObstacle3D](../../packages/textscene-core/src/nodes/3d/navigationobstacle3d/comparison.md): a transform-only group (no runtime visual)
- [NavigationRegion3D](../../packages/textscene-core/src/nodes/3d/navigationregion3d/comparison.md): a translucent green navmesh overlay
- [Node3D](../../packages/textscene-core/src/nodes/base/node3d/comparison.md): an invisible transform group
- [OccluderInstance3D](../../packages/textscene-core/src/nodes/3d/occluderinstance3d/comparison.md): nothing of its own, a culler of the meshes wholly behind its occluder
- [OmniLight3D](../../packages/textscene-core/src/nodes/3d/lights/omnilight3d/comparison.md): a THREE.PointLight
- [OpenXRCompositionLayerCylinder](../../packages/textscene-core/src/nodes/3d/xr/openxrcompositionlayercylinder/comparison.md): nothing yet, outside an OpenXR session Godot draws a curved cylinder section, the previewer does not
- [OpenXRCompositionLayerEquirect](../../packages/textscene-core/src/nodes/3d/xr/openxrcompositionlayerequirect/comparison.md): nothing yet, outside an OpenXR session Godot draws an equirectangular sphere section, the previewer does not
- [OpenXRCompositionLayerQuad](../../packages/textscene-core/src/nodes/3d/xr/openxrcompositionlayerquad/comparison.md): nothing yet, outside an OpenXR session Godot draws a flat quad, the previewer does not
- [OpenXRHand](../../packages/textscene-core/src/nodes/3d/xr/openxrhand/comparison.md): nothing yet, Godot poses hand bones from tracking, the previewer does not
- [OpenXRRenderModel](../../packages/textscene-core/src/nodes/3d/xr/openxrrendermodel/comparison.md): nothing yet, Godot mounts the runtime's glTF model as a child, the previewer does not
- [OpenXRRenderModelManager](../../packages/textscene-core/src/nodes/3d/xr/openxrrendermodelmanager/comparison.md): nothing yet, Godot spawns a render model per tracked device, the previewer does not
- [OpenXRVisibilityMask](../../packages/textscene-core/src/nodes/3d/xr/openxrvisibilitymask/comparison.md): nothing yet, Godot masks the lens-hidden part of the render, the previewer does not
- [Path3D](../../packages/textscene-core/src/nodes/paths/path3d/comparison.md): a curve gizmo for every node
- [PathFollow3D](../../packages/textscene-core/src/nodes/paths/pathfollow3d/comparison.md): a curve-positioned transform group
- [PhysicalBone3D](../../packages/textscene-core/src/nodes/physics/3d/physicalbone3d/comparison.md): a transform group with a joint gizmo
- [PhysicalBoneSimulator3D](../../packages/textscene-core/src/nodes/3d/skeleton/physicalbonesimulator3d/comparison.md): nothing yet, Godot drives its ragdoll through the physics server, the previewer does not
- [PinJoint3D](../../packages/textscene-core/src/nodes/physics/3d/pinjoint3d/comparison.md): a transform group with a pin cross for every node
- [RayCast3D](../../packages/textscene-core/src/nodes/physics/3d/raycast3d/comparison.md): a ray line and pyramid gizmo for every node
- [ReflectionProbe](../../packages/textscene-core/src/nodes/3d/reflectionprobe/comparison.md): a capture of the scene, baked into an atlas layer that lit surfaces in its box read
- [RemoteTransform3D](../../packages/textscene-core/src/nodes/3d/remotetransform3d/comparison.md): nothing (a transform-only group that drives its target)
- [RetargetModifier3D](../../packages/textscene-core/src/nodes/3d/skeleton/retargetmodifier3d/comparison.md): nothing yet, Godot retargets poses onto child skeletons, the previewer does not
- [RigidBody3D](../../packages/textscene-core/src/nodes/physics/3d/rigidbody3d/comparison.md): an invisible transform-only group
- [RootMotionView](../../packages/textscene-core/src/nodes/3d/rootmotionview/comparison.md): nothing (a transform-only group)
- [ShapeCast3D](../../packages/textscene-core/src/nodes/physics/3d/shapecast3d/comparison.md): a sweep line and shape wireframe gizmo for every node
- [Skeleton3D](../../packages/textscene-core/src/nodes/3d/skeleton3d/comparison.md): nothing (a transform-only group that poses the meshes bound to it)
- [SkeletonIK3D](../../packages/textscene-core/src/nodes/3d/skeleton/skeletonik3d/comparison.md): nothing yet, Godot solves its deprecated chain onto the target, the previewer does not
- [SkeletonModifier3D](../../packages/textscene-core/src/nodes/3d/skeleton/skeletonmodifier3d/comparison.md): nothing (the base class makes no edit to the pose)
- [SliderJoint3D](../../packages/textscene-core/src/nodes/physics/3d/sliderjoint3d/comparison.md): a transform group with the slider travel and a circle for each body for every node
- [SoftBody3D](../../packages/textscene-core/src/nodes/physics/3d/softbody3d/comparison.md): a THREE.Mesh with a wireframe gizmo for every node
- [SplineIK3D](../../packages/textscene-core/src/nodes/3d/skeleton/splineik3d/comparison.md): nothing yet, Godot lays its bone chain along the path, the previewer does not
- [SpotLight3D](../../packages/textscene-core/src/nodes/3d/lights/spotlight3d/comparison.md): a THREE.SpotLight
- [SpringArm3D](../../packages/textscene-core/src/nodes/physics/3d/springarm3d/comparison.md): a transform group with a length line for every node
- [SpringBoneCollision3D](../../packages/textscene-core/src/nodes/3d/skeleton/springbonecollision3d/comparison.md): nothing yet, Godot's spring solver collides bones with it, the previewer does not
- [SpringBoneCollisionCapsule3D](../../packages/textscene-core/src/nodes/3d/skeleton/springbonecollisioncapsule3d/comparison.md): nothing yet, Godot's spring solver collides bones with it, the previewer does not
- [SpringBoneCollisionPlane3D](../../packages/textscene-core/src/nodes/3d/skeleton/springbonecollisionplane3d/comparison.md): nothing yet, Godot's spring solver pushes bones off its plane, the previewer does not
- [SpringBoneCollisionSphere3D](../../packages/textscene-core/src/nodes/3d/skeleton/springbonecollisionsphere3d/comparison.md): nothing yet, Godot's spring solver collides bones with it, the previewer does not
- [SpringBoneSimulator3D](../../packages/textscene-core/src/nodes/3d/skeleton/springbonesimulator3d/comparison.md): nothing yet, Godot wobbles its bone chains each frame, the previewer does not
- [Sprite3D](../../packages/textscene-core/src/nodes/3d/sprite3d/comparison.md): a textured THREE.Mesh quad
- [StaticBody3D](../../packages/textscene-core/src/nodes/physics/3d/staticbody3d/comparison.md): a transform-only group
- [SubViewport](../../packages/textscene-core/src/nodes/viewport/subviewport/comparison.md): an offscreen render target, plus a boundary that scopes its canvas subtree
- [TwoBoneIK3D](../../packages/textscene-core/src/nodes/3d/skeleton/twoboneik3d/comparison.md): nothing (a transform-only modifier that edits the Skeleton3D pose)
- [VehicleBody3D](../../packages/textscene-core/src/nodes/physics/3d/vehiclebody3d/comparison.md): an invisible transform-only group
- [VehicleWheel3D](../../packages/textscene-core/src/nodes/physics/3d/vehiclewheel3d/comparison.md): a transform group with a wheel gizmo for every wheel
- [VisibleOnScreenEnabler3D](../../packages/textscene-core/src/nodes/3d/visibleonscreenenabler3d/comparison.md): a box gizmo for every node
- [VisibleOnScreenNotifier3D](../../packages/textscene-core/src/nodes/3d/visibleonscreennotifier3d/comparison.md): a box gizmo for every node
- [VisualInstance3D](../../packages/textscene-core/src/nodes/3d/visualinstance3d/comparison.md): a transform-only group
- [VoxelGI](../../packages/textscene-core/src/nodes/3d/voxelgi/comparison.md): nothing yet, Godot lights the scene from its voxel bake, the previewer does not
- [WorldEnvironment](../../packages/textscene-core/src/nodes/3d/worldenvironment/comparison.md): the scene's background and environment lighting
- [XRAnchor3D](../../packages/textscene-core/src/nodes/3d/xr/xranchor3d/comparison.md): nothing (a transform-only group)
- [XRBodyModifier3D](../../packages/textscene-core/src/nodes/3d/skeleton/xrbodymodifier3d/comparison.md): nothing (a transform-only modifier that has no XR tracker to read)
- [XRCamera3D](../../packages/textscene-core/src/nodes/3d/xr/xrcamera3d/comparison.md): a frustum gizmo for every camera, as Camera3D
- [XRController3D](../../packages/textscene-core/src/nodes/3d/xr/xrcontroller3d/comparison.md): nothing (a transform-only group)
- [XRFaceModifier3D](../../packages/textscene-core/src/nodes/3d/xr/xrfacemodifier3d/comparison.md): nothing yet, Godot writes tracked face poses into blend shapes, the previewer does not
- [XRHandModifier3D](../../packages/textscene-core/src/nodes/3d/skeleton/xrhandmodifier3d/comparison.md): nothing (a transform-only modifier that has no XR tracker to read)
- [XRNode3D](../../packages/textscene-core/src/nodes/3d/xr/xrnode3d/comparison.md): nothing (a transform-only group)
- [XROrigin3D](../../packages/textscene-core/src/nodes/3d/xr/xrorigin3d/comparison.md): nothing (a transform-only group)

## 2D

- [AnimatableBody2D](../../packages/textscene-core/src/nodes/physics/2d/animatablebody2d/comparison.md): nothing (a transform-only group)
- [AnimatedSprite2D](../../packages/textscene-core/src/nodes/2d/animatedsprite2d/comparison.md): a textured quad
- [Area2D](../../packages/textscene-core/src/nodes/physics/2d/area2d/comparison.md): a transform-only Node2D group
- [AspectRatioContainer](../../packages/textscene-core/src/nodes/2d/ui/aspectratiocontainer/comparison.md): each child scaled and aligned to a fixed ratio
- [AudioListener2D](../../packages/textscene-core/src/nodes/2d/audiolistener2d/comparison.md): nothing (a transform-only group)
- [AudioStreamPlayer2D](../../packages/textscene-core/src/nodes/audio/audiostreamplayer2d/comparison.md): an invisible Node2D transform group
- [BackBufferCopy](../../packages/textscene-core/src/nodes/2d/backbuffercopy/comparison.md): nothing of its own, the screen readers after it read its copy
- [BaseButton](../../packages/textscene-core/src/nodes/2d/ui/basebutton/comparison.md): nothing of its own
- [Bone2D](../../packages/textscene-core/src/nodes/2d/bone2d/comparison.md): a kite gizmo for every bone
- [BoxContainer](../../packages/textscene-core/src/nodes/2d/ui/boxcontainer/comparison.md): children laid out along its own `vertical`-chosen axis
- [Button](../../packages/textscene-core/src/nodes/2d/ui/button/comparison.md): a StyleBox quad with a centred text run
- [Camera2D](../../packages/textscene-core/src/nodes/2d/camera2d/comparison.md): a 2D view frame with no drawn geometry
- [CanvasGroup](../../packages/textscene-core/src/nodes/2d/canvasgroup/comparison.md): its children drawn into one buffer, composited by one rect
- [CanvasLayer](../../packages/textscene-core/src/nodes/2d/ui/canvaslayer/comparison.md): a full-rect passthrough layer hosting Control children
- [CanvasModulate](../../packages/textscene-core/src/nodes/2d/canvasmodulate/comparison.md): a colour multiply applied to the whole canvas
- [CenterContainer](../../packages/textscene-core/src/nodes/2d/ui/centercontainer/comparison.md): a rect centred inside its own
- [CharacterBody2D](../../packages/textscene-core/src/nodes/physics/2d/characterbody2d/comparison.md): a transform-only group
- [CheckBox](../../packages/textscene-core/src/nodes/2d/ui/checkbox/comparison.md): a theme icon followed by a text run
- [CheckButton](../../packages/textscene-core/src/nodes/2d/ui/checkbutton/comparison.md): a toggle-switch icon followed by a text run
- [CodeEdit](../../packages/textscene-core/src/nodes/2d/ui/codeedit/comparison.md): a TextEdit with a line-number gutter
- [CollisionPolygon2D](../../packages/textscene-core/src/nodes/physics/2d/collisionpolygon2d/comparison.md): nothing (a transform-only group)
- [CollisionShape2D](../../packages/textscene-core/src/nodes/physics/2d/collisionshape2d/comparison.md): a toggle-gated collision shape
- [ColorPicker](../../packages/textscene-core/src/nodes/2d/ui/colorpicker/comparison.md): the shape row, the sample row, the RGB/HSV/Linear mode row, the channel slider grid, the hex field and the swatches rows
- [ColorPickerButton](../../packages/textscene-core/src/nodes/2d/ui/colorpickerbutton/comparison.md): a Button with a checkerboard + colour swatch over its face
- [ColorRect](../../packages/textscene-core/src/nodes/2d/ui/colorrect/comparison.md): a flat-filled quad
- [Container](../../packages/textscene-core/src/nodes/2d/ui/container/comparison.md): nothing of its own; children stay at their own free/anchored rects
- [Control](../../packages/textscene-core/src/nodes/2d/ui/control/comparison.md): a full-rect layout region
- [CPUParticles2D](../../packages/textscene-core/src/nodes/2d/cpuparticles2d/comparison.md): one merged quad mesh holding a settled particle pose
- [DampedSpringJoint2D](../../packages/textscene-core/src/nodes/physics/2d/dampedspringjoint2d/comparison.md): a transform group with an editor marker for every node
- [DirectionalLight2D](../../packages/textscene-core/src/nodes/2d/directionallight2d/comparison.md): one term over the whole light buffer that every lit CanvasItem multiplies in
- [FlowContainer](../../packages/textscene-core/src/nodes/2d/ui/flowcontainer/comparison.md): children flowed along one axis and wrapped into lines
- [FoldableContainer](../../packages/textscene-core/src/nodes/2d/ui/foldablecontainer/comparison.md): a collapsible titled panel (accordion)
- [GPUParticles2D](../../packages/textscene-core/src/nodes/2d/particles/gpuparticles2d/comparison.md): the texture quad at every particle, in a settled pose
- [GraphEdit](../../packages/textscene-core/src/nodes/2d/ui/graphedit/comparison.md): a background panel, grid, toolbar, scrollbars and minimap, with GraphElement children placed by position_offset, scaled by zoom and the whole rect clipped
- [GraphElement](../../packages/textscene-core/src/nodes/2d/ui/graphelement/comparison.md): an invisible container that fits its children into its own rect
- [GraphFrame](../../packages/textscene-core/src/nodes/2d/ui/graphframe/comparison.md): a titled frame around its own content rect
- [GraphNode](../../packages/textscene-core/src/nodes/2d/ui/graphnode/comparison.md): a titled panel with slot rows and left/right port icons
- [GridContainer](../../packages/textscene-core/src/nodes/2d/ui/gridcontainer/comparison.md): children packed into a fixed column count
- [GrooveJoint2D](../../packages/textscene-core/src/nodes/physics/2d/groovejoint2d/comparison.md): a transform group with an editor marker for every node
- [HBoxContainer](../../packages/textscene-core/src/nodes/2d/ui/hboxcontainer/comparison.md): children laid out along a row
- [HFlowContainer](../../packages/textscene-core/src/nodes/2d/ui/hflowcontainer/comparison.md): children flowed left to right, wrapping to a new row
- [HScrollBar](../../packages/textscene-core/src/nodes/2d/ui/hscrollbar/comparison.md): a horizontal track with a rectangular grabber
- [HSeparator](../../packages/textscene-core/src/nodes/2d/ui/hseparator/comparison.md): a thin horizontal quad
- [HSlider](../../packages/textscene-core/src/nodes/2d/ui/hslider/comparison.md): a horizontal track with a round grabber
- [HSplitContainer](../../packages/textscene-core/src/nodes/2d/ui/hsplitcontainer/comparison.md): two children side by side, split at a computed offset
- [ItemList](../../packages/textscene-core/src/nodes/2d/ui/itemlist/comparison.md): a panel StyleBox plus a packed grid of icon/label rows
- [Label](../../packages/textscene-core/src/nodes/2d/ui/label/comparison.md): a shaped text run on the canvas
- [LightOccluder2D](../../packages/textscene-core/src/nodes/2d/lightoccluder2d/comparison.md): an outline of its occluder polygon for every node, it occludes 2D light
- [Line2D](../../packages/textscene-core/src/nodes/2d/line2d/comparison.md): a stroked mesh polyline
- [LineEdit](../../packages/textscene-core/src/nodes/2d/ui/lineedit/comparison.md): a single-line text box
- [LinkButton](../../packages/textscene-core/src/nodes/2d/ui/linkbutton/comparison.md): a text run with an optional underline stroke
- [MarginContainer](../../packages/textscene-core/src/nodes/2d/ui/margincontainer/comparison.md): a child inset by four margin constants
- [Marker2D](../../packages/textscene-core/src/nodes/2d/marker2d/comparison.md): a cross gizmo for every node
- [MenuBar](../../packages/textscene-core/src/nodes/2d/ui/menubar/comparison.md): one StyleBox + text run per PopupMenu-child title
- [MenuButton](../../packages/textscene-core/src/nodes/2d/ui/menubutton/comparison.md): a StyleBox quad with a centred text run and optional icon
- [MeshInstance2D](../../packages/textscene-core/src/nodes/2d/meshinstance2d/comparison.md): a THREE.Mesh per surface, or THREE.Points for a points surface
- [MultiMeshInstance2D](../../packages/textscene-core/src/nodes/2d/multimeshinstance2d/comparison.md): a THREE.Mesh per surface, or THREE.Points for a points surface, with every instance merged
- [NavigationAgent2D](../../packages/textscene-core/src/nodes/2d/navigationagent2d/comparison.md): nothing (a transform-only group)
- [NavigationLink2D](../../packages/textscene-core/src/nodes/2d/navigationlink2d/comparison.md): nothing (a transform-only group)
- [NavigationObstacle2D](../../packages/textscene-core/src/nodes/2d/navigationobstacle2d/comparison.md): nothing (a transform-only group)
- [NavigationRegion2D](../../packages/textscene-core/src/nodes/2d/navigationregion2d/comparison.md): a translucent green navigation-mesh overlay
- [NinePatchRect](../../packages/textscene-core/src/nodes/2d/ui/ninepatchrect/comparison.md): a 9-sliced textured quad in the control's rect
- [Node2D](../../packages/textscene-core/src/nodes/base/node2d/comparison.md): a transform-only THREE.Group
- [OpenXRBindingModifierEditor](../../packages/textscene-core/src/nodes/2d/ui/openxrbindingmodifiereditor/comparison.md): nothing yet, not implemented
- [OpenXRInteractionProfileEditor](../../packages/textscene-core/src/nodes/2d/ui/openxrinteractionprofileeditor/comparison.md): nothing, editor-only UI that no exported game scene ever instantiates
- [OptionButton](../../packages/textscene-core/src/nodes/2d/ui/optionbutton/comparison.md): a collapsed dropdown box
- [Panel](../../packages/textscene-core/src/nodes/2d/ui/panel/comparison.md): a StyleBox quad
- [PanelContainer](../../packages/textscene-core/src/nodes/2d/ui/panelcontainer/comparison.md): a StyleBox panel around its child
- [Parallax2D](../../packages/textscene-core/src/nodes/2d/parallax2d/comparison.md): a Node2D scrolled by the camera, repeated over repeat_size
- [ParallaxBackground](../../packages/textscene-core/src/nodes/2d/parallaxbackground/comparison.md): a viewport-anchored group holding its ParallaxLayer children
- [ParallaxLayer](../../packages/textscene-core/src/nodes/2d/parallaxlayer/comparison.md): a Node2D transform group, repeated once per mirrored axis
- [Path2D](../../packages/textscene-core/src/nodes/2d/path2d/comparison.md): nothing at runtime, a curve gizmo for every node
- [PathFollow2D](../../packages/textscene-core/src/nodes/2d/pathfollow2d/comparison.md): a transform-only follower with a dot for the selected node
- [PhysicalBone2D](../../packages/textscene-core/src/nodes/physics/2d/physicalbone2d/comparison.md): a transform-only Node2D group
- [PinJoint2D](../../packages/textscene-core/src/nodes/physics/2d/pinjoint2d/comparison.md): a transform group with an editor marker for every node
- [PointLight2D](../../packages/textscene-core/src/nodes/2d/pointlight2d/comparison.md): the light's cookie multiplied into every CanvasItem beneath it
- [Polygon2D](../../packages/textscene-core/src/nodes/2d/polygon2d/comparison.md): a filled, optionally textured mesh
- [Popup](../../packages/textscene-core/src/nodes/windows/popup/comparison.md): its viewport's target, drawn by its embedder with no frame
- [PopupMenu](../../packages/textscene-core/src/nodes/windows/popupmenu/comparison.md): its items in a bordered panel, drawn by its embedder with no frame
- [PopupPanel](../../packages/textscene-core/src/nodes/windows/popuppanel/comparison.md): a panel StyleBox under its Controls, drawn by its embedder with no frame
- [ProgressBar](../../packages/textscene-core/src/nodes/2d/ui/progressbar/comparison.md): a background and ratio-filled StyleBox pair, with a percentage label
- [Range](../../packages/textscene-core/src/nodes/2d/ui/range/comparison.md): nothing of its own
- [RayCast2D](../../packages/textscene-core/src/nodes/physics/2d/raycast2d/comparison.md): nothing (a transform-only group)
- [ReferenceRect](../../packages/textscene-core/src/nodes/2d/ui/referencerect/comparison.md): a coloured border outline
- [RemoteTransform2D](../../packages/textscene-core/src/nodes/2d/remotetransform2d/comparison.md): nothing itself, it copies its transform onto its remote_path target
- [RichTextLabel](../../packages/textscene-core/src/nodes/2d/ui/richtextlabel/comparison.md): a run of shaped text with per-span styling
- [RigidBody2D](../../packages/textscene-core/src/nodes/physics/2d/rigidbody2d/comparison.md): a transform-only group
- [ScrollContainer](../../packages/textscene-core/src/nodes/2d/ui/scrollcontainer/comparison.md): a clipped content rect with themed scrollbars
- [ShapeCast2D](../../packages/textscene-core/src/nodes/physics/2d/shapecast2d/comparison.md): nothing (a transform-only group)
- [Skeleton2D](../../packages/textscene-core/src/nodes/2d/skeleton2d/comparison.md): nothing itself, its modification stack poses its bones and its bones deform the Polygon2Ds bound to it
- [SpinBox](../../packages/textscene-core/src/nodes/2d/ui/spinbox/comparison.md): an internal LineEdit field plus two arrow stepper icons
- [SplitContainer](../../packages/textscene-core/src/nodes/2d/ui/splitcontainer/comparison.md): two children split at a computed offset, along the `vertical`-chosen axis
- [Sprite2D](../../packages/textscene-core/src/nodes/2d/sprite2d/comparison.md): an unlit textured quad
- [StaticBody2D](../../packages/textscene-core/src/nodes/physics/2d/staticbody2d/comparison.md): a transform-only group
- [SubViewportContainer](../../packages/textscene-core/src/nodes/2d/ui/subviewportcontainer/comparison.md): a clipped surface showing its SubViewport children's targets
- [TabBar](../../packages/textscene-core/src/nodes/2d/ui/tabbar/comparison.md): a row of per-tab StyleBox quads with icon/title/close-icon content
- [TabContainer](../../packages/textscene-core/src/nodes/2d/ui/tabcontainer/comparison.md): a panel StyleBox behind the current page, topped by an internal TabBar strip
- [TextEdit](../../packages/textscene-core/src/nodes/2d/ui/textedit/comparison.md): a multi-line text box
- [TextureButton](../../packages/textscene-core/src/nodes/2d/ui/texturebutton/comparison.md): a textured quad, per stretch_mode
- [TextureProgressBar](../../packages/textscene-core/src/nodes/2d/ui/textureprogressbar/comparison.md): three composited texture layers, the middle one ratio-windowed
- [TextureRect](../../packages/textscene-core/src/nodes/2d/ui/texturerect/comparison.md): a textured quad in the control's rect
- [TileMap](../../packages/textscene-core/src/nodes/2d/tiles/tilemap/comparison.md): batched textured tile quads
- [TileMapLayer](../../packages/textscene-core/src/nodes/2d/tiles/tilemaplayer/comparison.md): batched textured tile quads
- [TouchScreenButton](../../packages/textscene-core/src/nodes/2d/touchscreenbutton/comparison.md): a lit textured quad
- [Tree](../../packages/textscene-core/src/nodes/2d/ui/tree/comparison.md): an empty panel, with a blank header row when column_titles_visible
- [VBoxContainer](../../packages/textscene-core/src/nodes/2d/ui/vboxcontainer/comparison.md): children laid out down a column
- [VFlowContainer](../../packages/textscene-core/src/nodes/2d/ui/vflowcontainer/comparison.md): children flowed down a column, wrapping to a new column
- [VideoStreamPlayer](../../packages/textscene-core/src/nodes/2d/ui/videostreamplayer/comparison.md): a transparent rect at the Ogg Theora picture size, as in the Godot editor
- [VisibleOnScreenEnabler2D](../../packages/textscene-core/src/nodes/2d/visibleonscreenenabler2d/comparison.md): nothing (a transform-only group)
- [VisibleOnScreenNotifier2D](../../packages/textscene-core/src/nodes/2d/visibleonscreennotifier2d/comparison.md): nothing (a transform-only group)
- [VScrollBar](../../packages/textscene-core/src/nodes/2d/ui/vscrollbar/comparison.md): a vertical track with a rectangular grabber
- [VSeparator](../../packages/textscene-core/src/nodes/2d/ui/vseparator/comparison.md): a thin vertical quad
- [VSlider](../../packages/textscene-core/src/nodes/2d/ui/vslider/comparison.md): a vertical track with a round grabber
- [VSplitContainer](../../packages/textscene-core/src/nodes/2d/ui/vsplitcontainer/comparison.md): two children stacked, split at a computed offset
- [Window](../../packages/textscene-core/src/nodes/windows/window/comparison.md): its viewport's target in a themed frame, drawn by its embedder

## Other

- [AcceptDialog](../../packages/textscene-core/src/nodes/windows/acceptdialog/comparison.md): an embedded window with a panel, a message and buttons
- [AudioStreamPlayer](../../packages/textscene-core/src/nodes/audio/audiostreamplayer/comparison.md): nothing (a non-spatial audio node)
- [ConfirmationDialog](../../packages/textscene-core/src/nodes/windows/confirmationdialog/comparison.md): an embedded window with a panel, a message and buttons
- [FileDialog](../../packages/textscene-core/src/nodes/windows/filedialog/comparison.md): an embedded window with the file chooser's toolbar, lists, filter and options
- [HTTPRequest](../../packages/textscene-core/src/nodes/networking/httprequest/comparison.md): nothing (a transform-only group)
- [MultiplayerSpawner](../../packages/textscene-core/src/nodes/networking/multiplayerspawner/comparison.md): nothing (a transform-only group)
- [MultiplayerSynchronizer](../../packages/textscene-core/src/nodes/networking/multiplayersynchronizer/comparison.md): nothing (a transform-only group)
- [Node](../../packages/textscene-core/src/nodes/node/comparison.md): nothing, a non-spatial base node
- [ResourcePreloader](../../packages/textscene-core/src/nodes/resources/resourcepreloader/comparison.md): nothing (a transform-only group)
- [ScriptCreateDialog](../../packages/textscene-core/src/nodes/windows/scriptcreatedialog/comparison.md): nothing (a transform-only group)
- [ShaderGlobalsOverride](../../packages/textscene-core/src/nodes/rendering/shaderglobalsoverride/comparison.md): nothing of its own, every material that reads an overridden global reads the override
- [StatusIndicator](../../packages/textscene-core/src/nodes/os/statusindicator/comparison.md): nothing (a transform-only group)
- [Timer](../../packages/textscene-core/src/nodes/timers/timer/comparison.md): nothing (a countdown timer node)
