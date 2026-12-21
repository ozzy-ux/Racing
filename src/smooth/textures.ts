import * as THREE from 'three';
import { createSeededRandom } from '../scene/seededRandom';
import type { ProceduralTextureSet } from '../scene/textures';

function configureSmoothTexture(
  tex: THREE.CanvasTexture,
  isColor: boolean,
  maxAnisotropy: number
): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(8, maxAnisotropy);
  if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/**
 * Smooth cartoon road textures: asphalt, painted curbs, checkered banners.
 * Used only by the separate smooth-style preview.
 */
export function createSmoothTextures(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const rng = createSeededRandom(8080);

  const rw = 256;
  const rh = 256;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = rw;
  albedoCanvas.height = rh;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(rw, rh);
  const aData = aImg.data;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = rw;
  bumpCanvas.height = rh;
  const bCtx = bumpCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(rw, rh);
  const bData = bImg.data;

  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const idx = (y * rw + x) * 4;
      const u = x / rw;
      const noise = (rng() - 0.5) * 10;
      const curb = u < 0.07 || u > 0.93;
      const curbStripe = Math.floor(y / 18) % 2 === 0;
      const edgeLine = (u >= 0.07 && u < 0.085) || (u > 0.915 && u <= 0.93);
      const centerDash = u > 0.485 && u < 0.515 && y % 42 < 24;

      let r = 92 + noise;
      let g = 96 + noise;
      let b = 104 + noise;
      let bump = 140 + noise;

      if (centerDash) {
        r = 245;
        g = 245;
        b = 240;
        bump = 170;
      }
      if (edgeLine) {
        r = 236;
        g = 236;
        b = 230;
        bump = 168;
      }
      if (curb) {
        if (curbStripe) {
          r = 214;
          g = 48;
          b = 52;
        } else {
          r = 246;
          g = 246;
          b = 242;
        }
        bump = 188;
      }

      aData[idx] = clampByte(r);
      aData[idx + 1] = clampByte(g);
      aData[idx + 2] = clampByte(b);
      aData[idx + 3] = 255;
      const bv = clampByte(bump);
      bData[idx] = bv;
      bData[idx + 1] = bv;
      bData[idx + 2] = bv;
      bData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  const roadAlbedo = configureSmoothTexture(new THREE.CanvasTexture(albedoCanvas), true, maxAniso);
  const roadBump = configureSmoothTexture(new THREE.CanvasTexture(bumpCanvas), false, maxAniso);

  const sCanvas = document.createElement('canvas');
  sCanvas.width = 128;
  sCanvas.height = 64;
  const sCtx = sCanvas.getContext('2d')!;
  sCtx.fillStyle = '#c5b49a';
  sCtx.fillRect(0, 0, 128, 64);
  sCtx.fillStyle = '#b39f84';
  sCtx.fillRect(0, 48, 128, 16);
  const deckSideAlbedo = configureSmoothTexture(new THREE.CanvasTexture(sCanvas), true, maxAniso);

  const bCanvas = document.createElement('canvas');
  bCanvas.width = 256;
  bCanvas.height = 64;
  const bnCtx = bCanvas.getContext('2d')!;
  bnCtx.fillStyle = '#1d2433';
  bnCtx.fillRect(0, 0, 256, 64);
  bnCtx.fillStyle = '#f4f1ea';
  bnCtx.fillRect(0, 0, 256, 6);
  bnCtx.fillRect(0, 58, 256, 6);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 16; col++) {
      bnCtx.fillStyle = (row + col) % 2 === 0 ? '#f7f4ee' : '#1a1f2b';
      bnCtx.fillRect(col * 16, 8 + row * 16, 16, 16);
    }
  }
  const finishBanner = configureSmoothTexture(new THREE.CanvasTexture(bCanvas), true, maxAniso);
  finishBanner.wrapS = THREE.ClampToEdgeWrapping;
  finishBanner.wrapT = THREE.ClampToEdgeWrapping;

  const cCanvas = document.createElement('canvas');
  cCanvas.width = 128;
  cCanvas.height = 64;
  const cCtx = cCanvas.getContext('2d')!;
  cCtx.fillStyle = '#f2c230';
  cCtx.fillRect(0, 0, 128, 64);
  cCtx.fillStyle = '#1d2433';
  cCtx.fillRect(0, 0, 128, 5);
  cCtx.fillRect(0, 59, 128, 5);
  cCtx.beginPath();
  cCtx.moveTo(28, 12);
  cCtx.lineTo(62, 12);
  cCtx.lineTo(96, 32);
  cCtx.lineTo(62, 52);
  cCtx.lineTo(28, 52);
  cCtx.lineTo(62, 32);
  cCtx.closePath();
  cCtx.fillStyle = '#1d2433';
  cCtx.fill();
  const chevronSign = configureSmoothTexture(new THREE.CanvasTexture(cCanvas), true, maxAniso);
  chevronSign.wrapS = THREE.ClampToEdgeWrapping;
  chevronSign.wrapT = THREE.ClampToEdgeWrapping;

  const gCanvas = document.createElement('canvas');
  gCanvas.width = 256;
  gCanvas.height = 256;
  const gCtx = gCanvas.getContext('2d')!;
  gCtx.clearRect(0, 0, 256, 256);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 12; col++) {
      gCtx.fillStyle = (row + col) % 2 === 0 ? 'rgba(247,244,238,0.96)' : 'rgba(28,32,42,0.92)';
      gCtx.fillRect(32 + col * 16, row * 16, 16, 16);
    }
  }
  const startGridDecal = configureSmoothTexture(new THREE.CanvasTexture(gCanvas), true, maxAniso);
  startGridDecal.wrapS = THREE.ClampToEdgeWrapping;
  startGridDecal.wrapT = THREE.ClampToEdgeWrapping;

  return {
    roadAlbedo,
    roadBump,
    deckSideAlbedo,
    finishBanner,
    chevronSign,
    startGridDecal,
    dispose: () => {
      roadAlbedo.dispose();
      roadBump.dispose();
      deckSideAlbedo.dispose();
      finishBanner.dispose();
      chevronSign.dispose();
      startGridDecal.dispose();
    },
  };
}
