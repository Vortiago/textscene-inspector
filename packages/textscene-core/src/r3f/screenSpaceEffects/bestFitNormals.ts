import * as THREE from 'three';
import { filledBestFitNormalsTable } from '../../shaders/pipeline/bestFitNormalsTable.js';
import { drawFullScreen, fullScreenPass } from '../fullScreenPass.js';
import { drawOffscreen } from '../../shaders/pipeline/drawOffscreen.js';
import { showInSlot } from '../sharedTexture.js';
import { bestFitNormalsSlot, SCREEN_SPACE_UNIFORM } from './screenSpaceState.js';

/** `encode24`, which reads the table through the slot `SCREEN_SPACE_UNIFORM.bestFitNormals` declares. */
export const GODOT_ENCODE_NORMAL = /* glsl */ `
vec3 godotEncodeNormal( vec3 v ) {
	vec3 vNormalUns = abs( v );
	float maxNAbs = max( vNormalUns.z, max( vNormalUns.x, vNormalUns.y ) );
	vec2 vTexCoord = vNormalUns.z < maxNAbs ? ( vNormalUns.y < maxNAbs ? vNormalUns.yz : vNormalUns.xz ) : vNormalUns.xy;
	vTexCoord /= maxNAbs;
	vTexCoord = vTexCoord.x < vTexCoord.y ? vTexCoord.yx : vTexCoord.xy;
	vTexCoord.y /= vTexCoord.x;
	float fFittingScale = textureLod( ${SCREEN_SPACE_UNIFORM.bestFitNormals}, vTexCoord, 0.0 ).r;
	return v / maxNAbs * fFittingScale;
}
`;

/** For each direction, the length whose 8-bit store errs least from it. */
const TABLE_FRAGMENT = /* glsl */ `
vec3 quantize( vec3 c ) {
	return round( clamp( c * 0.5 + 0.5, 0.0, 1.0 ) * 255.0 ) * ( 1.0 / 255.0 ) * 2.0 - 1.0;
}

float find_minimum_error( vec3 normal ) {
	float min_error = 100000.0;
	float t_best = 0.0;
	for ( float nstep = 1.5; nstep < 127.5; ++ nstep ) {
		float t = nstep / 127.5;
		vec3 vp = normal * t;
		vec3 quantizedp = quantize( vp );
		vec3 vdiff = ( quantizedp - vp ) / t;
		float error = max( abs( vdiff.x ), max( abs( vdiff.y ), abs( vdiff.z ) ) );
		if ( error < min_error ) {
			min_error = error;
			t_best = t;
		}
	}
	return t_best;
}

void main() {
	vec2 uv = floor( gl_FragCoord.xy ) * vec2( 1.0 / 1024.0 ) + vec2( 0.5 / 1024.0 );
	uv.y *= uv.x;
	vec3 dir = vec3( uv.x, uv.y, 1.0 );
	gl_FragColor = vec4( find_minimum_error( dir ), 1.0, 1.0, 1.0 );
}
`;

/**
 * Draws `best_fit_normal.glsl` as a fragment pass: a hand-path frame may have no nodes handler.
 * @notPerFrame it draws the table once for each renderer
 */
function drawTable(renderer: THREE.WebGLRenderer, table: THREE.WebGLRenderTarget): void {
  const pass = fullScreenPass('BestFitNormals', TABLE_FRAGMENT, {});
  drawOffscreen(renderer, () => drawFullScreen(renderer, pass, table));
  pass.dispose();
}

/**
 * Shows `renderer`'s table in the slot every encoder reads, drawing it on the first call.
 * @perFrame
 */
export function showBestFitNormals(renderer: THREE.WebGLRenderer): void {
  tableRenderer = renderer;
  const table = filledBestFitNormalsTable(renderer, drawTableOfRenderer);
  tableRenderer = null;
  showInSlot(renderer, bestFitNormalsSlot, table);
}

/** The renderer whose table `drawTableOfRenderer` draws. Written only by `showBestFitNormals`, which clears it. */
let tableRenderer: THREE.WebGLRenderer | null = null;

function drawTableOfRenderer(table: THREE.WebGLRenderTarget): void {
  drawTable(tableRenderer!, table);
}
