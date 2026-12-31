/**
 * Gizmos, both halves of each pair: the unselected render, and the selected one that adds the helper.
 * `gizmos: true` opens a scene with the Gizmos toggle on, which every other capture keeps off.
 * ADR-0056 says which gizmos draw for an unselected node, and which of them draw faint.
 */

export const GIZMO_SCENES = [
  // Select the node, capture the gizmo. These pin the real tree-click → selection → gizmo path for
  // every gizmo node type. Thin AA gizmo lines and the selection box are AA-sensitive.
  // The three 2D joint markers at the default and a long length and offset, on a rotated and a scaled node.
  // Godot draws the markers and the two overlays after them for every node, so nothing is selected.
  { name: 'joint-2d-markers', file: 'unit-joint-2d-markers.tscn', gizmos: true, mode: '2d' },
  // The variables: the rect, `show_rect`, tints, rotation and child order of a VisibleOnScreenNotifier2D and its Enabler.
  { name: 'visible-on-screen-overlay-2d', file: 'unit-visible-on-screen-overlay-2d.tscn', gizmos: true, mode: '2d' },
  // The variables: the radius, the cell size, the colour and the depth of a RootMotionView grid.
  { name: 'root-motion-view-grid', file: 'unit-root-motion-view-grid.tscn', gizmos: true },
  { name: 'marker2d-selected', file: 'unit-marker2d.tscn', gizmos: true, select: 'Marker2DRoot/DefaultMarker', mode: '2d' },
  // A Bone2D chain: Godot draws a kite from each bone to its Bone2D child in every state, and only the
  // outline turns red when the bone itself is selected (`skeleton_2d.cpp:189-310`).
  { name: 'bone2d-unselected', file: 'unit-bone2d-gizmo.tscn', gizmos: true, mode: '2d' },
  { name: 'bone2d-selected', file: 'unit-bone2d-gizmo.tscn', gizmos: true, select: 'Bone2DRoot/Skeleton/Upper', mode: '2d' },
  // Chapter: the selected half of a gizmo pair.
  { name: 'path2d-selected', file: 'unit-path2d.tscn', gizmos: true, select: 'Path2DRoot/ArcPath', mode: '2d' },
  // Chapter: the selected half of a gizmo pair.
  { name: 'pathfollow2d-selected', file: 'unit-pathfollow2d.tscn', gizmos: true, select: 'PathFollow2DRoot/TrackPath/Follower', mode: '2d' },
  { name: 'marker3d-selected', file: 'unit-marker-3d.tscn', gizmos: true, select: 'Root/MyMarker3D' },
  { name: 'path3d-selected', file: 'unit-pathfollow-3d.tscn', gizmos: true, select: 'PathFollow3DRoot/TrackPath' },
  { name: 'path3d-unselected', file: 'unit-pathfollow-3d.tscn', gizmos: true },
  // The variables: the sampling, the fish bones and the colour of the Path3D gizmo. The custom colour is selected.
  { name: 'path3d-gizmo', file: 'unit-path3d-gizmo.tscn', gizmos: true, select: 'Path3DGizmo/Custom' },
  // Chapter: the selected half of a gizmo pair.
  { name: 'pathfollow3d-selected', file: 'unit-pathfollow-3d.tscn', gizmos: true, select: 'PathFollow3DRoot/TrackPath/Follower' },
  // The VehicleWheel3D gizmo: radius circle, spring coil, travel line, axle
  // ticks and forward arrow.
  { name: 'vehiclewheel3d-selected', file: 'unit-physics-vehicle.tscn', gizmos: true, select: 'Root/Vehicle/Wheel1' },
  // The SpringArm3D length line: one segment from the origin along +Z, spring_length long.
  { name: 'spring-arm-3d-selected', file: 'unit-spring-arm-3d.tscn', gizmos: true, select: 'Root/MySpringArm3D' },
  // RayCast3D: the ray line plus the pyramid fill of the authored thickness 3, along target_position.
  { name: 'raycast3d-selected', file: 'unit-ray-cast-3d.tscn', gizmos: true, select: 'Root/MyRayCast3D' },
  { name: 'raycast3d-unselected', file: 'unit-ray-cast-3d.tscn', gizmos: true },
  // ShapeCast3D: the sweep line plus the BoxShape3D wireframe sitting at the sweep's end. Godot
  // draws them for every node, like the ray above, so an unselected golden pairs each selected one.
  { name: 'shapecast3d-selected', file: 'unit-shape-cast-3d.tscn', gizmos: true, select: 'Root/MyShapeCast3D' },
  { name: 'shapecast3d-unselected', file: 'unit-shape-cast-3d.tscn', gizmos: true },
  // The PinJoint3D cross and the ConeTwistJoint3D cones toward each body, selected one at a time and then
  // faint with nothing selected.
  { name: 'pin-joint-3d-selected', file: 'unit-joint-3d-gizmos-pin-cone.tscn', gizmos: true, select: 'Root/Pin' },
  { name: 'cone-twist-joint-3d-selected', file: 'unit-joint-3d-gizmos-pin-cone.tscn', gizmos: true, select: 'Root/Cone' },
  // The HingeJoint3D arcs around Z and the SliderJoint3D travel and arcs around X, selected one at a time.
  { name: 'hinge-joint-3d-selected', file: 'unit-joint-3d-gizmos-hinge-slider.tscn', gizmos: true, select: 'Root/Hinge' },
  { name: 'slider-joint-3d-selected', file: 'unit-joint-3d-gizmos-hinge-slider.tscn', gizmos: true, select: 'Root/Slider' },
  // The Generic6DOFJoint3D travel of its three axes and a circle around each toward its bodies.
  { name: 'generic-6dof-joint-3d-selected', file: 'unit-joint-3d-gizmos-6dof.tscn', gizmos: true, select: 'Root/Joint' },
  { name: 'joint-3d-gizmos-unselected', file: 'unit-joint-3d-gizmos-pin-cone.tscn', gizmos: true },
  // The one variable: the Skeleton3D bone gizmo, whose lines draw over the box while it is selected.
  { name: 'skeleton-3d-selected', file: 'unit-skeleton-3d-gizmo.tscn', camera: 'Root/Camera3D', gizmos: true, select: 'Root/Skeleton3D' },
  // The one variable: the Skeleton3D bone gizmo, whose lines the box hides while it is not selected.
  { name: 'skeleton-3d-unselected', file: 'unit-skeleton-3d-gizmo.tscn', camera: 'Root/Camera3D', gizmos: true },
  // The variables: the PhysicalBone3D joint gizmo and the bone of its Skeleton3D.
  { name: 'physical-bone-3d-selected', file: 'unit-physical-bone-3d-joint.tscn', gizmos: true, select: 'Root/Skeleton/Simulator/lower' },
  { name: 'physical-bone-3d-unselected', file: 'unit-physical-bone-3d-joint.tscn', gizmos: true },
  // The variables: the PhysicalBone3D joint under an imported Skeleton3D, and the bone of that skeleton.
  { name: 'physical-bone-3d-glb-selected', file: 'unit-physical-bone-3d-glb.tscn', camera: 'Root/Camera3D', gizmos: true, select: 'Root/Model/Skeleton3D/Simulator/Sword' },
  // The variables: the PhysicalBone3D joint under an imported Skeleton3D, and the bone of that skeleton.
  { name: 'physical-bone-3d-glb-unselected', file: 'unit-physical-bone-3d-glb.tscn', camera: 'Root/Camera3D', gizmos: true },
  // The variables: the pose, offset and RemoteTransform3D that seat a PhysicalBone3D, and the bone gizmo.
  {
    name: 'physical-bone-3d-rest-seat',
    file: 'unit-physical-bone-3d-rest-seat.tscn',
    gizmos: true,
    collisions: true,
  },
  // The variables: the SpringBoneCollision3D gizmos, the inside colour, and the bones that seat the capsule and the plane.
  { name: 'spring-bone-collision-3d-unselected', file: 'unit-spring-bone-collision-gizmos.tscn', camera: 'Root/Camera3D', gizmos: true },
  // The variables: the same scene, with the selected sphere drawn over the box.
  { name: 'spring-bone-collision-3d-selected', file: 'unit-spring-bone-collision-gizmos.tscn', camera: 'Root/Camera3D', gizmos: true, select: 'Root/Skeleton3D/Simulator/Sphere' },
  // The SoftBody3D wireframe: the triangle edges of its mesh in the collision debug colour.
  { name: 'softbody3d-selected', file: 'unit-softbody3d.tscn', gizmos: true, select: 'Root/SoftBody3D' },
  { name: 'softbody3d-unselected', file: 'unit-softbody3d.tscn', gizmos: true },
  // The particle emitters: the visibility_aabb box and the emission shape lines, with the axes from
  // the box centre on CPUParticles3D. The GPUParticles3D scene gives its box shape the offset and
  // scale only a ParticleProcessMaterial has.
  {
    name: 'gpuparticles3d-emission-selected',
    file: 'unit-gpuparticles3d-emission.tscn',
    gizmos: true,
    select: 'Root/Emitter',
  },
  // The same scene with the material in a `.tres`: it must match the inline one.
  {
    name: 'gpuparticles3d-emission-file-selected',
    file: 'unit-gpuparticles3d-emission-file.tscn',
    gizmos: true,
    select: 'Root/Emitter',
  },
  { name: 'cpuparticles3d-selected', file: 'unit-cpuparticles3d-gizmo.tscn', gizmos: true, select: 'Root/Emitter' },
  // The faint variant: the Gizmos toggle on and nothing selected. CPUParticles3D draws its box and
  // axes for every node (`cpu_particles_3d_gizmo_plugin.cpp:98`) but not the solid box or the
  // emission shape, and Path3D draws its curve (`path_3d_editor_plugin.cpp:320`).
  { name: 'cpuparticles3d-unselected', file: 'unit-cpuparticles3d-gizmo.tscn', gizmos: true },
  // The gizmo nodes inside two instances of one sub-scene. `Locked` is a plain instance, so Godot draws
  // its gizmos in the grey of a node the edited scene does not own (`node_3d_editor_gizmos.cpp:907-917`).
  // `Editable` is listed by `[editable]` and keeps the plugin colours. A Marker3D keeps its axis colours
  // in both (`marker_3d_gizmo_plugin.cpp:80-92`). One golden has nothing selected, and one selects the locked
  // emitter.
  { name: 'instanced-gizmo-grey-unselected', file: 'unit-instanced-gizmo-grey.tscn', gizmos: true },
  {
    name: 'instanced-gizmo-grey-selected',
    file: 'unit-instanced-gizmo-grey.tscn',
    gizmos: true,
    consoleSelect: '/root/Root/Locked/Emitter',
  },
  // The box gizmos of the types whose Godot editor gizmo is a box volume. VisibleOnScreenNotifier3D and
  // its Enabler draw the box, the axes and a faint fill. ReflectionProbe draws the blend box, the lines
  // to the outer box and the origin cross. VoxelGI draws the box and its cell grid. FogVolume draws the box.
  {
    name: 'visibleonscreennotifier3d-selected',
    file: 'unit-visibleonscreennotifier3d-gizmo.tscn',
    gizmos: true,
    select: 'Root/Notifier',
  },
  {
    name: 'visibleonscreenenabler3d-selected',
    file: 'unit-visibleonscreenenabler3d-gizmo.tscn',
    gizmos: true,
    select: 'Root/Enabler',
  },
  { name: 'reflectionprobe-selected', file: 'unit-reflectionprobe-gizmo.tscn', gizmos: true, select: 'Root/Probe' },
  { name: 'voxelgi-selected', file: 'unit-voxelgi-gizmo.tscn', gizmos: true, select: 'Root/Voxels' },
  // Chapter: the selected half of a gizmo pair.
  { name: 'lightmap-gi-selected', file: 'unit-lightmap-gi-baked.tscn', gizmos: true, select: 'Root/LightmapGI' },
  { name: 'fogvolume-selected', file: 'unit-fogvolume-gizmo.tscn', gizmos: true, select: 'Root/Fog' },
  // The GPU particles collision and attractor nodes: a box, three great circles, or a box with the SDF cell grid.
  // Godot draws all seven for every node, so one golden shows them faint and one selects the SDF node.
  { name: 'gpu-particles-collision-gizmos-unselected', file: 'unit-gpu-particles-collision-gizmos.tscn', gizmos: true },
  {
    name: 'gpu-particles-collision-gizmos-selected',
    file: 'unit-gpu-particles-collision-gizmos.tscn',
    gizmos: true,
    select: 'Root/CollisionSdf',
  },

  // Lights, Camera3D and AudioStreamPlayer3D gizmos. Unselected: the render
  // with ground and shading only, no helper.
  { name: 'directional-light-3d', file: 'unit-directional-light-3d.tscn' },
  { name: 'omni-light-3d', file: 'unit-omni-light-3d.tscn' },
  { name: 'spot-light-3d', file: 'unit-spot-light-3d.tscn' },
  { name: 'occluder-instance-3d-selected', file: 'unit-occluder-instance-3d.tscn', select: 'Root/MyOccluderInstance3D' },
  // Chapter: the unselected half of a gizmo pair.
  { name: 'camera-basic', file: 'unit-camera-basic.tscn' },
  { name: 'audio-stream-player-3d', file: 'unit-audio-stream-player.tscn' },
  // Selected: the real tree-click → selection → gizmo render for each gate.
  // Thin helper wireframes are AA-sensitive.
  {
    name: 'directional-light-3d-selected',
    file: 'unit-directional-light-3d.tscn',
    gizmos: true,
    select: 'Root/DirectionalLight3D',
  },
  {
    name: 'omni-light-3d-selected',
    file: 'unit-omni-light-3d.tscn',
    gizmos: true,
    select: 'Root/OmniLight3D',
  },
  {
    name: 'spot-light-3d-selected',
    file: 'unit-spot-light-3d.tscn',
    gizmos: true,
    select: 'Root/SpotLight3D',
  },
  // The Camera3D gizmo is Godot's pyramid or box, drawn for every camera (`camera_3d_gizmo_plugin.cpp:258`).
  // unit-multi-camera.tscn (not unit-camera-basic.tscn): a red box sits in-frustum for depth
  // reference. The selected golden draws MainCamera in full beside three faint cameras, and the
  // unselected one draws all four faint.
  {
    name: 'camera3d-selected',
    file: 'unit-multi-camera.tscn',
    gizmos: true,
    select: 'Root/MainCamera',
  },
  { name: 'camera3d-unselected', file: 'unit-multi-camera.tscn', gizmos: true },
  // The Decal gizmo is Godot's box with vertical stubs and a tick (`decal_gizmo_plugin.cpp:92-128`),
  // drawn for every decal. The selected golden draws one decal in full beside a faint one.
  { name: 'decal-selected', file: 'unit-decal.tscn', gizmos: true, select: 'Scene/Decal_Albedo' },
  { name: 'decal-unselected', file: 'unit-decal.tscn', gizmos: true },
  {
    name: 'audio-stream-player-3d-selected',
    file: 'unit-audio-stream-player.tscn',
    gizmos: true,
    select: 'Scene/Speaker_Default',
  },
  // The emission cone: `Speaker_Cone` is the only corpus node that sets
  // `emission_angle_enabled`.
  {
    name: 'audio-stream-player-3d-cone-selected',
    file: 'unit-audio-stream-player.tscn',
    gizmos: true,
    select: 'Scene/Speaker_Cone',
  },
  // The node icons: Godot's billboard icon at the origin of a light, a camera, both particle emitters
  // and an audio player. The tinted lights show the light colour, and the selected spot light shows an
  // icon at full colour beside the dimmed rest.
  { name: 'node-icons', file: 'unit-node-icons.tscn', gizmos: true },
  { name: 'node-icons-selected', file: 'unit-node-icons.tscn', gizmos: true, select: 'Root/Spot' },
];
