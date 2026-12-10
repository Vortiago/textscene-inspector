/**
 * The NoiseTexture2D inputs whose pixels are pinned by hash, shared by every path
 * that must produce the same bytes: the in-thread build, the worker job and the
 * shipped worker bundle. Each case moves one input of the pipeline.
 */
import { createHash } from 'node:crypto';
import type { MipLevel } from '../../processing/mipChain';
import { fastNoiseLiteOf } from '../../noise/fastnoiselite/fastNoiseLite.testkit';
import type { FastNoiseLiteData } from '../../noise/fastnoiselite/types';
import { gradientOf } from '../gradienttexture2d/gradient.testkit';
import type { Gradient } from '../gradienttexture2d/types';
import { decodeNoiseTexture2D } from './decode';
import type { NoiseTexture2DData } from './types';

export interface NoisePixelCase {
  name: string;
  tex: NoiseTexture2DData;
  noise: FastNoiseLiteData;
  colorRamp: Gradient | null;
}

const RAMP: Gradient = gradientOf({
  offsets: 'PackedFloat32Array(0, 0.6, 1)',
  colors: 'PackedColorArray(0.1, 0.2, 0.8, 1, 0.9, 0.5, 0.1, 0.5, 1, 1, 1, 1)',
});

const NOISE = fastNoiseLiteOf({ seed: '7', frequency: '0.08', fractal_type: '2' });

/** 33x17 unless `props` sizes it: odd and non-square, so a transposed or mis-flipped row shows. */
function noiseCase(name: string, props: Record<string, string>, colorRamp: Gradient | null = null) {
  return {
    name,
    tex: decodeNoiseTexture2D({ width: '33', height: '17', ...props }),
    noise: NOISE,
    colorRamp,
  };
}

export const NOISE_PIXEL_CASES: readonly NoisePixelCase[] = [
  noiseCase('plain', {}),
  noiseCase('plain inverted', { invert: 'true' }),
  noiseCase('raw range', { normalize: 'false' }),
  noiseCase('raw range inverted', { normalize: 'false', invert: 'true' }),
  noiseCase('seamless', { seamless: 'true' }),
  noiseCase('seamless inverted', { seamless: 'true', invert: 'true' }),
  noiseCase('seamless raw range', { seamless: 'true', normalize: 'false' }),
  noiseCase('seamless minimum skirt', { seamless: 'true', seamless_blend_skirt: '0.0' }),
  noiseCase('seamless skirt past half', { seamless: 'true', seamless_blend_skirt: '0.7' }),
  noiseCase('colour ramp', {}, RAMP),
  noiseCase('normal map', { as_normal_map: 'true', bump_strength: '5.0' }),
  noiseCase('normal map over a ramp', { as_normal_map: 'true' }, RAMP),
  noiseCase('five by three', { width: '5', height: '3' }),
  noiseCase('one texel wide', { width: '1', height: '6' }),
  noiseCase('one texel', { width: '1', height: '1' }),
  noiseCase('one texel tall', { width: '6', height: '1' }),
];

/** SHA-256 of each level's top-down RGBA8 bytes of Godot 4.6.3's `get_image()`, base first. */
export const PINNED_LEVEL_HASHES: Readonly<Record<string, readonly string[]>> = {
  plain: [
    '6b08f18ba6e445efd022c2c1e8d863ec66753bc9f27967f9e3264801dc0980a8', // 33x17
    '983d33a8ae3bbc8e6528a8b6fa1aa0976ddbd87be882bc779805eaed27a6e82a', // 16x8
    '5929ec6d4b98dc1b594b7d5a19dfe289574f9da1a7d915f5e9f6bd30973dc32b', // 8x4
    '5994367b139b4d3778f80fe85ac92544994453893c9d12d915c3ed306af20c00', // 4x2
    'dcbec8623f55785887440989754cce36b9c50383428dfd90784687206c7fea21', // 2x1
    '1ad56bdbe699910f47e0c2094f008c9b993c2c1f2bbc60283039dadbc7a05053', // 1x1
  ],
  'plain inverted': [
    '992f9cb7c67e25821ef3f9121ebd47f660f855fb26aef68a77d36b57b59c51c2', // 33x17
    'dfdacadb5ae47dc75d7640ab6cf916710b8e530617ac3543e2ea3d1724f90ffe', // 16x8
    'ab5602429f75355df8681d39aab4df06702d08bd24f448e50f9d760e662a2668', // 8x4
    '649a266117cfb2d12313d0e62488bf781fa8d523268c1117d8d1e87210b94b96', // 4x2
    'ce3d8b1dbea3f70b6ece91f387e25a6ee8718b0064232a69658183f6135d6698', // 2x1
    'bcd85208d8b4bf9f4a44a979719b18f5f4d0253ff62a9a8d682855f4a28f283f', // 1x1
  ],
  'raw range': [
    'dd21eb4f560c31037a879c8c0e24b0980a2ca170de4439ddc885bc3a206224bd', // 33x17
    '7798d51f16c15adaa7c03f588c9dc7f1ab3329579dfc22c7d21add477c074ca1', // 16x8
    '95a63cbeffdbbed4e3200fe530010c5e7c284d6f477e353d1b2521c102c46cbc', // 8x4
    '97b0cb7faaf1d4bdffc893808ff3c71cb932e1987b6080edb77bc8b473d08b38', // 4x2
    'f7f6d76228a449e40c8deeb47ae602aca046abdcdddfec2b964784b94d1c171f', // 2x1
    'c44f9aac7e7c70813794d710f59571f3f0a968530dcc92cc6bd576c6c22ae017', // 1x1
  ],
  'raw range inverted': [
    '3ea4cb226f03850f18d6d4a671a7a51ccbe9f0b05c14d6753ca1788be63ffd7f', // 33x17
    '380c3eb4b4ec8d8e0f354de9fb95fa7b5d83d0b37a7a9620b3c2c70ad3be448b', // 16x8
    'ce44d5e3d70358e4bbe21280bfa266e7b034d048f3032d755c6e556642668a45', // 8x4
    '948213b135a851bd84dafc555addea3a31656148eff24de768a7269d2802061e', // 4x2
    '50499a32438102a52ed742eeeec8b5dfb570d9888e3ecadea61ba405662d2f0f', // 2x1
    '38868b46cb68cd30d88c9fe090601b29b9950cbc075009d7425a4a1bfc95f871', // 1x1
  ],
  seamless: [
    '21040a00aa0dff52645dbaabca75522629a7d4f7a4accfbd1c34bc2792ea8b17', // 33x17
    '288a24135de570b18ae687f8a04f5a2339523330379e1daecabde986e8c7d943', // 16x8
    '7a4c568131b3f061788aa49fee617e7eff65da511a6e5a4375d79dfa27e11402', // 8x4
    'e0178b5679c29e406e95f00bc8cb052cfe3da7a3532199d47dc245eb098299f1', // 4x2
    '052d152b344a881af3c60dd7a0061f12f4adb52570799b9d5d57202e810bae94', // 2x1
    '1b329170a887a6f72094dcfad111b2756f714ee42a538d8b5c14188547ecb507', // 1x1
  ],
  'seamless inverted': [
    '99fde66a5ab2ddceeebd4aa7a10362cda9007e9b372d5c6cc61d6063b4b8d2ef', // 33x17
    '78e3bd083e6898e87a6e2f52076dc7c8ea606387217a3805fa14e8a2de46b540', // 16x8
    'f80c08ba3b8d2a365f0bae70d52f3efaf6a49b4c8063405b6551fbd81f8c528f', // 8x4
    'ab6a7bf10d42138c368b089e59fbd4bfa4028cf7190e67bffa8d529244b49fb6', // 4x2
    '7b07338158c25824406b4a11571e3e78e80c69524d0cea863943979302b4a951', // 2x1
    '3ec89e14a0821bb5838a03f9bb56e817b1a12c57a2b1eb60935ded0655c99d78', // 1x1
  ],
  'seamless raw range': [
    'd45dfa31ac7a08f4b4f5e03aee81e58ecc3272b29731f41088db818a72dbe624', // 33x17
    '80c0a295d1f57793e6b2419d062ec4469f177282ecf3475e8b3e4e9bb3c738f3', // 16x8
    'bc8a067b954da581411f6faf0ff12c879d22efa9434c85ddd0659119b4145d30', // 8x4
    'c74311d4050da6534b5fab7aeeb16fa6a7cd977a19a97bca5ac4ecdb51dd8b9f', // 4x2
    '2b2c4362751ef07b4943e2e480b8545265eee8130ca0aae1c3c9fff5d1b26ea3', // 2x1
    '9b83ea03b21c3342b1827284f2b1a1409fede9fc0e38a2e54a9e801ea458ecc2', // 1x1
  ],
  'seamless minimum skirt': [
    '9fb4a272c409a44f26d7d6838577a11e2e6bb0acd6f16aa1140918bd582b128a', // 33x17
    '6381bd5d026b624da7c443cb1dfdec04b7db482c1ba08b305da6c63f1879e865', // 16x8
    '40b2a8fe939ed786609e9ace434d27cf38381706ecac6dc348799254a1d24e7a', // 8x4
    'e08d8c49ce1ded1a79f8376e25eb28367ee2a609073845aa2d72a2ae90208216', // 4x2
    '052d152b344a881af3c60dd7a0061f12f4adb52570799b9d5d57202e810bae94', // 2x1
    '1b329170a887a6f72094dcfad111b2756f714ee42a538d8b5c14188547ecb507', // 1x1
  ],
  'seamless skirt past half': [
    '8aa1a73df2f58fdbe64f073c34301e9cd862e359155acbbe4967be8ca2eed3f7', // 33x17
    'c9014ee2c8d01f22ac73e258cab29f86794fe6bf8ddd41a823e519ba235bfdd9', // 16x8
    '43ab8bfb3b8d4ae42b93b861d66465f637c5dd822025e4a1fe24cac75de76901', // 8x4
    'e70340f29823464d2576258b08990af54ef6550e3f08dd65a9d586ebe34caf3a', // 4x2
    'b5e37492d6d4a27d958f256337fefe4e2b19c89ca4f3473add5cea4161347632', // 2x1
    '35ef016ff1634598e9541c238f6ebed9d7e19b7c65bf756864144473ce225c78', // 1x1
  ],
  'colour ramp': [
    '6f8231b06e70f8931174e604d41bf92019bc9e345c6ea462bbdaae838730145a', // 33x17
    'f5b4d77dfa2a1c751063085628d43028fdd1ee8961e1f75f01b6bdf80239635a', // 16x8
    '5f320b9a4a1c3bc01a04d327283adc53d6a848457c148663e9571cb12474f282', // 8x4
    '8e64483c23a72c3e9b5d60227984e96316d93ef8e73353817c119072d780b0bc', // 4x2
    '06e2140101bef0f8c9f21cc7d71e4e0ad8fc0d66204ee98fc5a17d7ae92f771e', // 2x1
    'c22cae781e409de1cd153fe8e4db4956bfc205639bca90803b0321907d36aa01', // 1x1
  ],
  'normal map': [
    'a61b70dd875ce5e3742ecc47dfd2940ddadbd614bd44f1d80062480b93a57c80', // 33x17
    '05d68a826a35e9dc8934e253c0083f6d2e37fad9734d87fd45ca7f36330e6ed9', // 16x8
    '667ccd0b569305acbb079d4d49bf3aac2c8e803b99ed50430e84d04413d3f173', // 8x4
    '1cd6e41c7d91820baa16856f54a7d793519c5a4027b3f6f70cd05aa97e73272f', // 4x2
    '93d2d8724301764c051a70954077b574c7fb46798fa1456b5f701159b05b93e4', // 2x1
    'ab63ebd5e623f575b1d79250d55f77f1d475c2f135ed897998057d0de0c17c62', // 1x1
  ],
  'normal map over a ramp': [
    '8b40fdf0a4cf8105d23d67327864e20288ffc0af36f4e54cc0570c3f5b669c18', // 33x17
    'dd05f1907ca6daabb63efbafbb9987c6e3eed0f38141183215b751a6b0abcdc7', // 16x8
    '58d8b84bcc2f9779718d88842e35c336e8c3ee9e25f38b065234855c81dc0ed9', // 8x4
    '0e59cc0c4b5b9c00cb4678249db40f86db6ba965baa110c22d016aa28e70e814', // 4x2
    'e82c879de2d34ddf8457fdd50458c4fbe4762d028fc5e9fa7db422bd3e9f8bed', // 2x1
    'b628c0c7afb88767268b8b7f9904eed2ee2580837e0f2454503922029b62b3d0', // 1x1
  ],
  'five by three': [
    'dec1458a62c5e1594cb6a47abf08698ae4e7800aad4bf7b26853ae9ae6c2c5c7', // 5x3
    '3e72ff78022a5489b11563c563cfc596ef9ebcf50853cf4a87470113d214c659', // 2x1
    '14d0ce0dd97c7ff5cb99441321d83a755edefd342f94b0018e17c7eb44346e42', // 1x1
  ],
  'one texel wide': [
    'a649d81e817ca99d1685c6ce1a1d3d76edd74fdfb1f8fcd2e30f0236b97c7e25', // 1x6
    '961fd30e1a0bb06e6a24d6fc18adc58856dfd5b027676b99ae65d7316237ba64', // 1x3
    '87e844e32ba174d7c4ffbaf76292a763e787424e50a5548729fe9289b7202f6c', // 1x1
  ],
  'one texel': [
    'e3820096cb82366b860b8a4e668453a7aaaf423af03bdf289fa308ea03a79332', // 1x1
  ],
  'one texel tall': [
    '13cfd58fc3d5f4a4519ab71ba757bf6a123b129e51a7cb08d72e7ffc4a766b4e', // 6x1
    '9d32efb2aff7c5209c409f6afb439261b3e480eb6b31f421d98b53e0e23ae96c', // 3x1
    '5d99bebb39884386b0bfa9219bff14ef27c391c53f638fcc689f899c8a99b835', // 1x1
  ],
};

/** SHA-256 of each case's base level, the bytes `generate_mipmaps` off leaves. */
export const PINNED_PIXEL_HASHES: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(PINNED_LEVEL_HASHES).map(([name, [base]]) => [name, base!])
);

/** The SHA-256 of each level's bytes, base first: the shape `PINNED_LEVEL_HASHES` pins. */
export function levelHashes(levels: readonly Pick<MipLevel, 'data'>[]): string[] {
  return levels.map(({ data }) => createHash('sha256').update(data).digest('hex'));
}
