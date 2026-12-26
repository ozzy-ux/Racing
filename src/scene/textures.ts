import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';

export interface ProceduralTextureSet {
  roadAlbedo: THREE.CanvasTexture;
  roadBump: THREE.CanvasTexture;
  deckSideAlbedo: THREE.CanvasTexture;
  finishBanner: THREE.CanvasTexture;
  chevronSign: THREE.CanvasTexture;
  startGridDecal: THREE.CanvasTexture;
  dispose: () => void;
}

function configurePixelTexture(
  tex: THREE.CanvasTexture,
  isColor: boolean,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(16, maxAnisotropy);
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

const clampByte = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));

/**
 * Stylized low-poly race-road textures: dark asphalt, clear lane marks,
 * red/white curbs, and simple concrete deck sides.
 */
export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const rng = createSeededRandom(4023);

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
    const ly = y / 4;
    for (let x = 0; x < rw; x++) {
      const lx = x / 4;
      const idx = (y * rw + x) * 4;
      const microNoise = (rng() - 0.5) * 10;
      const blockTint = ((Math.floor(lx / 2) * 13 + Math.floor(ly / 2) * 29) % 7) - 3;

      const isCenter = lx >= 31.1 && lx <= 32.9;
      const isDash = ly % 16 < 9;
      const isInnerEdge = (lx >= 5.2 && lx < 6.4) || (lx >= 57.6 && lx < 58.8);
      const isCurb = lx < 4.4 || lx >= 59.6;
      const curbStripe = Math.floor(ly / 8) % 2 === 0;

      let r = 58 + blockTint * 1.6 + microNoise * 0.45;
      let g = 62 + blockTint * 1.6 + microNoise * 0.45;
      let b = 68 + blockTint * 1.5 + microNoise * 0.4;
      let bump = 148 + blockTint * 4;

      if (isCenter && isDash) {
        r = 244;
        g = 244;
        b = 236;
        bump = 188;
      }
      if (isInnerEdge) {
        r = 236;
        g = 196;
        b = 64;
        bump = 196;
      }
      if (isCurb) {
        if (curbStripe) {
          r = 214;
          g = 52;
          b = 48;
        } else {
          r = 242;
          g = 242;
          b = 236;
        }
        bump = 214;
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
  const roadAlbedo = configurePixelTexture(new THREE.CanvasTexture(albedoCanvas), true, maxAniso, 1, 1);
  const roadBump = configurePixelTexture(new THREE.CanvasTexture(bumpCanvas), false, maxAniso, 1, 1);

  const sideRng = createSeededRandom(4021);
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 128;
  sCanvas.height = 64;
  const sCtx = sCanvas.getContext('2d')!;
  const sImg = sCtx.createImageData(128, 64);
  const sData = sImg.data;
  for (let y = 0; y < 64; y++) {
    const ly = y / 4;
    for (let x = 0; x < 128; x++) {
      const lx = x / 4;
      const mortar = y % 16 === 0 || (Math.floor(lx) + (Math.floor(ly / 4) % 2) * 4) % 8 === 0;
      const n = (sideRng() - 0.5) * 12;
      const base = ly < 3 ? 168 : ly > 12 ? 118 : 142;
      const c = mortar ? base - 22 : base + n;
      const idx = (y * 128 + x) * 4;
      sData[idx] = clampByte(c * 0.96);
      sData[idx + 1] = clampByte(c * 0.98);
      sData[idx + 2] = clampByte(c * 1.02);
      sData[idx + 3] = 255;
    }
  }
  sCtx.putImageData(sImg, 0, 0);
  const deckSideAlbedo = configurePixelTexture(new THREE.CanvasTexture(sCanvas), true, maxAniso, 1, 1);

  const bCanvas = document.createElement('canvas');
  bCanvas.width = 256;
  bCanvas.height = 64;
  const bnCtx = bCanvas.getContext('2d')!;
  bnCtx.fillStyle = '#1c2430';
  bnCtx.fillRect(0, 0, 256, 64);
  bnCtx.fillStyle = '#e24b43';
  bnCtx.fillRect(0, 0, 256, 8);
  bnCtx.fillRect(0, 56, 256, 8);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 16; col++) {
      bnCtx.fillStyle = (row + col) % 2 === 0 ? '#f4f1ea' : '#1c2430';
      bnCtx.fillRect(col * 16, 8 + row * 16, 16, 16);
    }
  }
  const finishBanner = configurePixelTexture(new THREE.CanvasTexture(bCanvas), true, maxAniso, 1, 1);
  finishBanner.wrapS = THREE.ClampToEdgeWrapping;
  finishBanner.wrapT = THREE.ClampToEdgeWrapping;

  const cCanvas = document.createElement('canvas');
  cCanvas.width = 128;
  cCanvas.height = 64;
  const cCtx = cCanvas.getContext('2d')!;
  cCtx.fillStyle = '#1c2430';
  cCtx.fillRect(0, 0, 128, 64);
  cCtx.fillStyle = '#e24b43';
  cCtx.fillRect(0, 0, 128, 5);
  cCtx.fillRect(0, 59, 128, 5);
  cCtx.beginPath();
  cCtx.moveTo(46, 8);
  cCtx.lineTo(74, 8);
  cCtx.lineTo(98, 32);
  cCtx.lineTo(74, 56);
  cCtx.lineTo(46, 56);
  cCtx.lineTo(70, 32);
  cCtx.closePath();
  cCtx.fillStyle = '#f2c138';
  cCtx.fill();
  cCtx.beginPath();
  cCtx.moveTo(64, 8);
  cCtx.lineTo(74, 8);
  cCtx.lineTo(98, 32);
  cCtx.lineTo(74, 56);
  cCtx.lineTo(64, 56);
  cCtx.lineTo(88, 32);
  cCtx.closePath();
  cCtx.fillStyle = '#fff6d2';
  cCtx.fill();
  const chevronSign = configurePixelTexture(new THREE.CanvasTexture(cCanvas), true, maxAniso, 1, 1);
  chevronSign.wrapS = THREE.ClampToEdgeWrapping;
  chevronSign.wrapT = THREE.ClampToEdgeWrapping;

  const gCanvas = document.createElement('canvas');
  gCanvas.width = 256;
  gCanvas.height = 256;
  const gCtx = gCanvas.getContext('2d')!;
  gCtx.clearRect(0, 0, 256, 256);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 13; col++) {
      const check = (row + col) % 2 === 0;
      gCtx.fillStyle = check ? 'rgba(244,241,234,0.96)' : 'rgba(28,36,48,0.92)';
      gCtx.fillRect(24 + col * 16, row * 16, 16, 16);
    }
  }
  gCtx.fillStyle = '#e24b43';
  gCtx.fillRect(24, 64, 208, 8);
  gCtx.fillStyle = 'rgba(244,241,234,0.86)';
  const drawSlot = (sx: number, sy: number) => {
    gCtx.fillRect(sx, sy, 32, 4);
    gCtx.fillRect(sx, sy, 4, 20);
    gCtx.fillRect(sx + 28, sy, 4, 20);
  };
  for (let row = 0; row < 3; row++) {
    drawSlot(56, 96 + row * 48);
    drawSlot(168, 112 + row * 48);
  }
  const startGridDecal = configurePixelTexture(new THREE.CanvasTexture(gCanvas), true, maxAniso, 1, 1);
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
