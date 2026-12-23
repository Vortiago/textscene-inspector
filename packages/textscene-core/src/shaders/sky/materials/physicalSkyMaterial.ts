/**
 * Portions ported from Godot Engine, used under the MIT licence:
 *
 *   Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
 *   Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 *
 * See THIRD-PARTY-NOTICES.md.
 */

import { GODOT_VERSION } from '../../language/instructionTable.generated.js';
import {
  boolProperty,
  colorParameter,
  colorProperty,
  floatParameter,
  floatProperty,
  rgb,
  type SkyMaterialGenerator,
  type SkyMaterialProperties,
  textPerVariant,
} from './skyMaterial.js';

const textOf = textPerVariant(physicalSkyText);

/** `PhysicalSkyMaterial`: `_update_shader` (`sky_material.cpp:728`) and the setters' values. */
export const physicalSkyMaterial: SkyMaterialGenerator = (material) => {
  const useDebanding = boolProperty(material, 'use_debanding', true);
  const useNightSky = material.textures.has('night_sky');
  const code = textOf(useDebanding, useNightSky);
  return { code, parameters: physicalSkyParameters(material), textureUniforms: { night_sky: 'night_sky' } };
};

function physicalSkyParameters(material: SkyMaterialProperties) {
  const float = (name: string, fallback: number) => floatParameter(floatProperty(material, name, fallback));
  const color = (name: string, fallback: ReturnType<typeof rgb>) =>
    colorParameter(colorProperty(material, name, fallback));
  return {
    rayleigh: float('rayleigh_coefficient', 2),
    rayleigh_color: color('rayleigh_color', rgb(0.3, 0.405, 0.6)),
    mie: float('mie_coefficient', 0.005),
    mie_eccentricity: float('mie_eccentricity', 0.8),
    mie_color: color('mie_color', rgb(0.69, 0.729, 0.812)),
    turbidity: float('turbidity', 10),
    sun_disk_scale: float('sun_disk_scale', 1),
    ground_color: color('ground_color', rgb(0.1, 0.07, 0.034)),
    exposure: float('energy_multiplier', 1),
  };
}

function physicalSkyText(useDebanding: boolean, useNightSky: boolean): string {
  const renderMode = useDebanding ? 'render_mode use_debanding;' : '';
  const nightSkyAdd = useNightSky ? 'L0 += texture(night_sky, SKY_COORDS).xyz * extinction;' : '';
  const nightSkyColor = useNightSky ? 'COLOR = texture(night_sky, SKY_COORDS).xyz;' : '';
  return `
// NOTE: Shader automatically converted from Godot Engine ${GODOT_VERSION}.stable's PhysicalSkyMaterial.

shader_type sky;
${renderMode}

uniform float rayleigh : hint_range(0, 64) = 2.0;
uniform vec4 rayleigh_color : source_color = vec4(0.3, 0.405, 0.6, 1.0);
uniform float mie : hint_range(0, 1) = 0.005;
uniform float mie_eccentricity : hint_range(-1, 1) = 0.8;
uniform vec4 mie_color : source_color = vec4(0.69, 0.729, 0.812, 1.0);

uniform float turbidity : hint_range(0, 1000) = 10.0;
uniform float sun_disk_scale : hint_range(0, 360) = 1.0;
uniform vec4 ground_color : source_color = vec4(0.1, 0.07, 0.034, 1.0);
uniform float exposure : hint_range(0, 128) = 1.0;

uniform sampler2D night_sky : filter_linear, source_color, hint_default_black;

const vec3 UP = vec3( 0.0, 1.0, 0.0 );

// Optical length at zenith for molecules.
const float rayleigh_zenith_size = 8.4e3;
const float mie_zenith_size = 1.25e3;

float henyey_greenstein(float cos_theta, float g) {
	const float k = 0.0795774715459;
	return k * (1.0 - g * g) / (pow(1.0 + g * g - 2.0 * g * cos_theta, 1.5));
}

void sky() {
	if (LIGHT0_ENABLED) {
		float zenith_angle = clamp( dot(UP, normalize(LIGHT0_DIRECTION)), -1.0, 1.0 );
		float sun_energy = max(0.0, 0.757 * zenith_angle) * LIGHT0_ENERGY;
		float sun_fade = 1.0 - clamp(1.0 - exp(LIGHT0_DIRECTION.y), 0.0, 1.0);

		// Rayleigh coefficients.
		float rayleigh_coefficient = rayleigh - ( 1.0 * ( 1.0 - sun_fade ) );
		vec3 rayleigh_beta = rayleigh_coefficient * rayleigh_color.rgb * 0.0001;
		// mie coefficients from Preetham
		vec3 mie_beta = turbidity * mie * mie_color.rgb * 0.000434;

		// Optical length.
		float zenith = max(0.0, dot(UP, EYEDIR));
		float optical_mass = 1.0 / (zenith + 0.15 * pow(3.885 + 54.5 * zenith, -1.253));
		float rayleigh_scatter = rayleigh_zenith_size * optical_mass;
		float mie_scatter = mie_zenith_size * optical_mass;

		// Light extinction based on thickness of atmosphere.
		vec3 extinction = exp(-(rayleigh_beta * rayleigh_scatter + mie_beta * mie_scatter));

		// In scattering.
		float cos_theta = dot(EYEDIR, normalize(LIGHT0_DIRECTION));

		float rayleigh_phase = (3.0 / (16.0 * PI)) * (1.0 + pow(cos_theta * 0.5 + 0.5, 2.0));
		vec3 betaRTheta = rayleigh_beta * rayleigh_phase;

		float mie_phase = henyey_greenstein(cos_theta, mie_eccentricity);
		vec3 betaMTheta = mie_beta * mie_phase;

		vec3 Lin = pow(sun_energy * ((betaRTheta + betaMTheta) / (rayleigh_beta + mie_beta)) * (1.0 - extinction), vec3(1.5));
		// Hack from https://github.com/mrdoob/three.js/blob/master/examples/jsm/objects/Sky.js
		Lin *= mix(vec3(1.0), pow(sun_energy * ((betaRTheta + betaMTheta) / (rayleigh_beta + mie_beta)) * extinction, vec3(0.5)), clamp(pow(1.0 - zenith_angle, 5.0), 0.0, 1.0));

		// Hack in the ground color.
		Lin  *= mix(ground_color.rgb, vec3(1.0), smoothstep(-0.1, 0.1, dot(UP, EYEDIR)));

		// Solar disk and out-scattering.
		float sunAngularDiameterCos = cos(LIGHT0_SIZE * sun_disk_scale);
		float sunAngularDiameterCos2 = cos(LIGHT0_SIZE * sun_disk_scale * 0.5);
		float sundisk = smoothstep(sunAngularDiameterCos, sunAngularDiameterCos2, cos_theta);
		vec3 L0 = (sun_energy * extinction) * sundisk * LIGHT0_COLOR;
		${nightSkyAdd}

		vec3 color = Lin + L0;
		COLOR = pow(color, vec3(1.0 / (1.2 + (1.2 * sun_fade))));
		COLOR *= exposure;
	} else {
		// There is no sun, so display night_sky and nothing else.
		${nightSkyColor}
		COLOR *= exposure;
	}
}
`;
}
