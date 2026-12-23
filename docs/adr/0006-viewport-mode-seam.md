# 2D/3D selection is a single viewport-mode seam, 3D-default with a 2D-UI hint

One `ViewportModeContext` holds `{ mode: '2D' | '3D', showCollisions }`. `mode` chooses whether the centre viewport mounts the R3F `<Canvas>` (3D) or the Control overlay (2D). `showCollisions` drives the collision gizmo. The overlay subsystem and the collision toggle both depend on this one seam. The viewport **defaults to 3D**, like Godot's own 3D editor viewport, which does not show CanvasLayers. The 3D/2D toggle in `<ViewportToolbar>` overrides it.

To keep the 2D overlay discoverable without an automatic switch, the shell floats a **"switch to 2D" hint over the 3D viewport when the scene carries a Control/CanvasLayer node** (`has2DUIContent` plus `ViewportArea` in `TscnPreviewShell`). A click on it flips to 2D. Rejected: opening Control-rooted scenes in 2D automatically. A uniform 3D default plus hint was simpler. The workspace-parity amendment below replaces this choice with auto-selection from the root type. The two modes never composite into one view.

The mode persists across sessions in `localStorage`. A typed scene root still wins over the persisted preference (see the workspace-parity amendment).

## Amendment: 2D-canvas content and a composited 2D mode

Godot's 2D world (CanvasItems drawn by `Node2D` and its subclasses) and its 2D **UI** (`Control`/`CanvasLayer`) share one canvas, and the UI draws *above* the world. A 2D-game scene needs both visible together, which the "two modes never composite" rule forbade.

**Decision:**

- CanvasItem **world** content (`Node2D`, `Sprite2D`, `Camera2D`, `TileMap`, …) renders through the `NodeDispatcher` on the `z=0` plane in Godot 2D conventions. One world unit is one pixel, `+X` is right and `+Y` is **down**: each local transform is conjugated by `diag(1,-1,1)`, so it composes through nesting and renders right side up. `z_index` plus tree order drive draw order (a small `+z` step). Control/CanvasLayer UI stays in the DOM overlay (ADR-0003) and is not rendered again in the canvas.
- The default-camera fit detects a **flat** scene (z-extent near 0) and frames it **front-on** (looking down `-Z`, `+Y` up) instead of at the 3D isometric angle, so a flat scene reads upright. A far perspective camera that views a plane looks orthographic.
- This first stage rendered 2D-canvas content in the shared 3D canvas and kept 2D mode as the overlay only. The workspace-parity amendment below replaces that with a composited orthographic 2D workspace and a hint predicate widened to all 2D content. `AnimatedSprite2D` came with ADR-0015. `TileMap` is best-effort.

**Why:** it matches Godot's CanvasItem model, reuses the Control overlay instead of a second UI renderer, and opens the whole 2D-game scene category, which was the largest breadth gap in the renderer. Front-on framing gives most of the visual benefit at a fraction of the shell risk.

## Amendment: Godot-editor workspace parity

The workspaces follow the Godot editor (the `handles()` rules of CanvasItemEditorPlugin and Node3DEditorPlugin, and the editor docs):

- **The 3D workspace renders Node3D content only.** The workspace-aware `NodeDispatcher` (`CanvasWorkspaceContext`, default `'3d'`) draws no CanvasItem. Below a CanvasItem it still draws each Node3D, clear of the CanvasItem's transform and visibility, as Godot's world does (`node_3d.cpp:150`). The 2D workspace does the same for a CanvasItem below a Node3D (`canvas_item.cpp:246-267`). `UndrawnNodeChildren` walks the undrawn node. `drawsInWorkspace` classifies from the `canvasItem`/`container` flags of the slice registrations plus `is2DUIType`. The front-on framing stays for flat 3D scenes.
- **The 2D workspace composites the whole CanvasItem world.** `Canvas2DStage` layers, in the order of Godot's 2D editor, the project-viewport frame and a transparent **orthographic** `World2DCanvas` (sprites, tilemaps and Node2D trees). The world camera follows the stage pan/zoom through `world2DCameraPose`. "Never composite" is retired.
- **The workspace selects itself from the type of the scene root** (`WorkspaceAutoSelect` plus `workspaceForRootType`). A CanvasItem root selects 2D, a Node3D root selects 3D, and a plain `Node` root keeps the current workspace (in Godot no plugin claims it). A manual toggle holds until the next scene switch. This replaces the "no automatic switch" choice: a uniform 3D default surprised users on every 2D scene.
- The hint predicate asks the scene's nodes for `is_class('CanvasItem')` and stops at a viewport (`holdsClassOutsideViewport`): UI **or** 2D world nodes, instanced sub-scenes included. It shows the `Has 2D content — switch to 2D` hint only in the 3D workspace and only for mixed scenes. Godot has no such affordance. It is a previewer convenience.

The 2D stage owns pointer input, with `pointer-events: none` on the world layer. A press that moves no further than 8 px is a click: the stage asks the world (on the page or in the render worker) for the item under it, and draws the selection frame the world reports.

`Camera2D`-driven framing has **one** consumer. The 2D pass of a **sub-viewport** frames through the current Camera2D in its own subtree (`camera2DAtPath` over the Camera2D the scene holds current, then `orthoFrameForCamera2D`, reusing `camera2DView`). The **stage** frames fit-to-content. There the pan/zoom pose belongs to the user, and a Camera2D must yield to a manual pan, which is a UX decision this ADR has not taken. So `userData.camera2d` is a live contract for the offscreen pass and a deferral for `Canvas2DStage`.

Which camera is current is the inverse of the 3D rule: `camera_2d.cpp`'s `NOTIFICATION_ENTER_TREE` claims the viewport only `if (!is_part_of_edited_scene() && enabled && !viewport->get_camera_2d())` (`camera_2d.cpp:354`), so the first enabled Camera2D in tree order wins. `Viewport::_camera_3d_set` overwrites, so the last current Camera3D wins.

## Consequence of ADR-0037: the UI layer of the 2D workspace is inside the canvas

Control/CanvasLayer subtrees draw as native canvas items *inside* `World2DCanvas`, in the same tree-order draw as the 2D world, not as a DOM sibling stacked above it. `Canvas2DStage` layers the project-viewport frame around that one canvas. The 2D workspace composites like Godot: one CanvasItem tree, one draw order. The DOM/WebGL split could only approximate this: an opaque Control drawn *behind* world content covered the whole canvas whatever the tree order.

## Amendment: the In-game mode is a mode of the one view

`ViewportMode` holds `'2D' | '3D' | 'in-game'`. The In-game mode is a property of the view, not a
second view: `<TscnCanvas mode="in-game">` draws the root viewport as the game starts it, and the
previewer mounts the same view when the toolbar selects In-game. The package exports no other view
component.

- The view clears the **editor hint** for its subtree (`RunningGameScope`). Every editor-only drawer
  reads that one intent: the view's `show` reads as the game draws, whatever the
  toolbar holds, and the dispatcher binds no pointer handler, so a click selects nothing.
- The view reads the project's settings under its override files (`GameSettingsProvider`), as a game
  does. The 3D and 2D modes read `project.godot` alone, as the editor does (`main.cpp:2056`). What the
  scene answers (`files()` and the root window's `content_scale_size`) follows the game while such a
  view shows it (`followSceneSettings`), also where a render worker draws that view.
- Auto-select never picks In-game and never leaves it. In-game hides the gizmos and the navigation
  that a user needs to edit a new scene, so a user picks it by hand. The choice persists as the
  other modes do.

## Amendment: the shell mounts the one view in every mode

The 2D mode is a mode of the view too: `<TscnCanvas mode="2D">` mounts `Canvas2DStage` on the scene
the view reads. So the package draws all three modes, and `ViewportArea` mounts one `<TscnCanvas>`
in the shell's mode. It passes no `scene`: the view reads the shell's providers, so the scene tree,
the selection and the passes stay one set. The switch between stages lives in the view.
`ViewportArea` keeps only the shell's own chrome: the controls help, the freelook readout, the
"Has 2D content" hint and the In-game notes.

- In In-game the shell lists what the view cannot show of the game's first frame. "Scripts do not
  run" counts the nodes of the live tree that hold a script, since Godot readies each one before
  the first frame (`node.cpp:273`). "No Camera3D is current" shows when the root window holds 3D
  content and no current Camera3D, since Godot then draws no 3D (`renderer_viewport.cpp:362`).
  Both read `gameStartFacts`, one function over the live tree and the scene's current camera.
- The toolbar disables each Display toggle that the running game overrides
  (`RUNNING_GAME_SHOW`, the list the editor hint reads) in In-game, and keeps its value for the
  other modes. Performance stays live.
- A selection made in the scene tree stays selected in In-game. The view draws no box for it.

## Amendment: a view says when it is settled, and captures what it draws

A view in any mode reports into a status slot that `TscnSceneProvider` and the shell provide
(`viewStatus/viewStatus.ts`). It is settled once a frame drew the scene's current `revision()` with
no resource, texture or font pending. One frame is enough: nested viewports draw before their parent in
the frame (`nestedViewportPaths.ts`), and the loader counts a pending file from the commit that asks
for it. One status serves one view, and it refuses a second one. A host reads the
slot through the `settled` of `mountScene` or of a `TscnCanvas` ref. The settled value holds facts of
the game's start, so it is the same in every mode. An In-game capture holds the root target
at the full window size, draws the window with its bars into a target of the window's size, and reads
that target back, so the PNG has the window's size whatever the pane's. A 3D or 2D capture draws one
frame of its canvas and reads the canvas in the same task, at the canvas's size, since those modes have
no window. The status belongs to a view, not to the scene.

A capture of a settled view waits while the view converges, that is, while the volumetric fog adds its
jitters or the reflection probes capture again. The fog takes 17 frames after a change. The probes take
10 frames after a load, then one for each probe. A view that changes on every frame, such as a playing
one, never converges, so the capture reads it after 17 frames that bring the end no nearer.

## Amendment: the helpers a view draws are one `show` option

The view reads its editor helpers from one option, `show` (`@textscene/utils/viewShow`): `grid`,
`gizmos`, `collisions`, `labels`, `navigation`, `previewSun`, `previewEnvironment`, `fog`,
`performance` and `playShaders`. `mountScene`, `view.update` and `<TscnCanvas>` take it, and the view provides it to
every drawer through `ViewShowContext`. No drawer reads `ViewportModeContext`.

- `ViewportModeContext` is the toolbar's state in the shell: the mode, the `show` the toolbar
  writes, and Frame on open. `ViewportArea` hands `mode` and `show` to the view, as a host does.
- The names follow Godot's toggle where Godot has one: View Grid, View Gizmos and View Frame Time
  (`node_3d_editor_plugin.cpp:6255-6259`), Visible Collision Shapes and Visible Navigation
  (`debugger_editor_plugin.cpp:71,77`), and the preview sunlight and environment buttons
  (`node_3d_editor_plugin.cpp:9905,9916`). Godot has no toggle for labels, fog or shader time (ADR-0083).
- `performance` draws its panel inside the view, over the canvas, so a host gets the panel with
  the key. The frame profile and the panel share one store per view.
- Frame on open is not a key of `show`: it changes where the editor camera starts, not what the
  view draws, and Godot has no such option. It stays the shell's: `useFrameOnOpen` calls `focus` on
  the view's `editorCamera` (ADR-0091).

## Amendment: preview quality belongs to each view

A scene can be open in two views at different resolutions. Each view takes a `quality` option
alongside `show`. A switch allows the scene's effect or suppresses it. Only the shared preview
shell knows the presets and persists an explicit choice. The renderer keeps the scene and its
resources live and applies the switches where each pass requests its inputs.

The editor scales the drawing buffer while keeping the CSS dimensions for layout and picking.
In-game scales the fitted root target, so the project window keeps its logical coordinates.
An In-game capture still uses the full project size. Quality applies in every mode. A legacy
`show.fog` preference affects the editor alone until the user chooses a quality setting.
