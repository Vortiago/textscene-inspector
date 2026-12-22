/** RigidBody2D strict validators for linting. */

import '../../shared/linterParser.js';
import { validatorRegistry } from '../../../../linter/ValidatorRegistry.js';
import { v } from '../../../../linter/validators/index.js';
import {
  CCD_MODE_NAMES,
  CENTER_OF_MASS_MODE_NAMES,
  DAMP_MODE_NAMES,
  FREEZE_MODE_NAMES,
} from '../../../../godot/scene/physicsBody.js';

validatorRegistry.registerAll('RigidBody2D', {
  // Two tiers on the floor. rigid_body_2d.cpp:318
  // `ERR_FAIL_COND(p_mass <= 0)` refuses the endpoint too. The hint (:742,
  // "0.001,1000,0.001,or_greater,exp,suffix:kg") states 0.001, so the band
  // between them loads and only warns. `or_greater` leaves the ceiling open.
  mass: v.positiveFloat(
    'mass',
    "Property 'mass' must be greater than 0. Physics bodies require positive mass.",
    { min: 0.001, enforced: { min: 'rigid_body_2d.cpp:318' }, hinted: { min: 'rigid_body_2d.cpp:742' } }
  ),
  physics_material_override: v.resourceReference('physics_material_override'),
  gravity_scale: v.float('gravity_scale'),
  // rigid_body_2d.cpp:746 "Auto,Custom". set_center_of_mass_mode (:337-358) is a
  // bare assignment, so out-of-range warns.
  center_of_mass_mode: v.enumInt('center_of_mass_mode', CENTER_OF_MASS_MODE_NAMES, {
    hinted: 'rigid_body_2d.cpp:746',
  }),
  center_of_mass: v.vector2('center_of_mass'),
  inertia: v.nonNegativeFloat('inertia', { enforced: 'rigid_body_2d.cpp:328' }),
  sleeping: v.boolean('sleeping'),
  can_sleep: v.boolean('can_sleep'),
  lock_rotation: v.boolean('lock_rotation'),
  freeze: v.boolean('freeze'),
  // rigid_body_2d.cpp:754 "Static,Kinematic". set_freeze_mode (:304-310) is a
  // bare assignment (only an early-return-if-unchanged guard), so out-of-range
  // warns. RigidBody3D carries the same enum.
  freeze_mode: v.enumInt('freeze_mode', FREEZE_MODE_NAMES, {
    hinted: 'rigid_body_2d.cpp:754',
  }),
  custom_integrator: v.boolean('custom_integrator'),
  // rigid_body_2d.cpp:757 "Disabled,Cast Ray,Cast Shape". Unlike RigidBody3D's
  // plain bool, 2D's continuous_cd is an INT enum (CCDMode).
  // set_continuous_collision_detection_mode (:566-569) is a bare assignment,
  // so out-of-range warns.
  continuous_cd: v.enumInt('continuous_cd', CCD_MODE_NAMES, {
    hinted: 'rigid_body_2d.cpp:757',
  }),
  contact_monitor: v.boolean('contact_monitor'),
  // rigid_body_2d.cpp:759 hints "0,64,1,or_greater", so 64 is only a slider extent.
  // rigid_body_2d.cpp:501, ERR_FAIL_INDEX_MSG(p_amount, MAX_CONTACTS_REPORTED_2D_MAX), closes
  // both ends: the constant is 4096 (servers/physics_2d/physics_server_2d.h:37) and the
  // ceiling is exclusive. It sits in `enforcedMax`, since the hint states no ceiling to narrow.
  max_contacts_reported: v.int('max_contacts_reported', {
    min: 0,
    enforcedMax: { at: 4096, exclusive: true },
    enforced: 'rigid_body_2d.cpp:501',
  }),
  linear_velocity: v.vector2('linear_velocity'),
  // rigid_body_2d.cpp:762 "Combine,Replace". set_linear_damp_mode (:406-409) is
  // a bare assignment, so out-of-range warns.
  linear_damp_mode: v.enumInt('linear_damp_mode', DAMP_MODE_NAMES, {
    hinted: 'rigid_body_2d.cpp:762',
  }),
  // rigid_body_2d.cpp:425, ERR_FAIL_COND(p_linear_damp < -1). -1 is legal in 2D
  // and means "use the default". The hint at :763 starts there too.
  linear_damp: v.float('linear_damp', {
    min: -1,
    message: "Property 'linear_damp' must be >= -1. Use -1 for the project default.",
    enforced: 'rigid_body_2d.cpp:425',
  }),
  // rigid_body_2d.cpp:765: Variant::FLOAT. 2D angular velocity is a scalar
  // (rotation around Z), unlike 3D's Vector3. PROPERTY_HINT_NONE.
  // set_angular_velocity (:460-463) is a bare assignment, so no bound.
  angular_velocity: v.float('angular_velocity'),
  // rigid_body_2d.cpp:766 "Combine,Replace". set_angular_damp_mode (:415-418) is
  // a bare assignment, so out-of-range warns.
  angular_damp_mode: v.enumInt('angular_damp_mode', DAMP_MODE_NAMES, {
    hinted: 'rigid_body_2d.cpp:766',
  }),
  // rigid_body_2d.cpp:435, ERR_FAIL_COND(p_angular_damp < -1). Hint :767 starts at -1.
  angular_damp: v.float('angular_damp', {
    min: -1,
    message: "Property 'angular_damp' must be >= -1. Use -1 for the project default.",
    enforced: 'rigid_body_2d.cpp:435',
  }),
  constant_force: v.vector2('constant_force'),
  // rigid_body_2d.cpp:770: Variant::FLOAT. 2D constant_torque is a scalar,
  // unlike 3D's Vector3. set_constant_torque (:558-560) passes straight to
  // the physics server with no guard, so no bound.
  constant_torque: v.float('constant_torque'),
});
