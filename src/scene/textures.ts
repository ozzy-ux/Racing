import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';

export interface ProceduralTextureSet {
  roadAlbedo: THREE.CanvasTexture;
  roadRoughness: THREE.CanvasTexture;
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

/**
 * Generates crisp pixel-voxel procedural textures for the racing road deck,
 * under-structure masonry, start/finish checkered banner, and corner chevron signs.
 */
export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const rng = createSeededRandom(4021);

  // 1. Road Deck Albedo (256x256 crisp high-DPI voxel paving tiles across road width U, along length V)
  const rw = 256;
  const rh = 256;
  const roadCanvas = document.createElement('canvas');
  roadCanvas.width = rw;
  roadCanvas.height = rh;
  const rctx = roadCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = rw;
  roughCanvas.height = rh;
  const rfCtx = roughCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = rw;
  bumpCanvas.height = rh;
  const bCtx = bumpCanvas.getContext('2d')!;

  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

  // Base basalt-slate tarmac tiles with subtle micro-grain (preserves voxel grid feel without pixelation)
  for (let y = 0; y < rh; y++) {
    const ly = y / 4; // logical 0..64 coordinate
    for (let x = 0; x < rw; x++) {
      const lx = x / 4;
      const tx = Math.floor(lx / 2);
      const ty = Math.floor(ly / 2);
      const seam = x % 16 === 0 || y % 16 === 0;
      const microNoise = (rng() - 0.5) * 9;
      const blockTint = ((tx * 13 + ty * 29) % 7) - 3;

      let r = 34 + microNoise * 0.55 + blockTint * 1.4;
      let g = 42 + microNoise * 0.6 + blockTint * 1.5;
      let b = 66 + microNoise * 0.7 + blockTint * 2.0;

      if (seam) {
        r -= 7;
        g -= 7;
        b -= 9;
      }

      let rough = seam ? 228 : 185 + Math.floor(microNoise * 1.8);
      let bump = seam ? 105 : 155 + Math.floor(blockTint * 7);

      // Centerline crisp glowing aqua dashed stripe
      const isCenter = lx >= 31.1 && lx <= 32.9;
      const isDash = (ly % 16) < 9;
      if (isCenter && isDash) {
        r = 120;
        g = 232;
        b = 250;
        rough = 82;
        bump = 180;
      }

      // Smooth Blur-inspired forward glowing chevron arrows embedded inside lanes
      const localY = ly % 32;
      const distLeft = Math.abs(lx - 16);
      const distRight = Math.abs(lx - 47.5);
      const chevY = localY >= 12 && localY <= 18;
      if (
        chevY &&
        ((Math.abs((localY - 12) - distLeft) < 0.75 && distLeft <= 5.2) ||
          (Math.abs((localY - 12) - distRight) < 0.75 && distRight <= 5.2))
      ) {
        r = 72;
        g = 205;
        b = 235;
        rough = 78;
        bump = 172;
      }

      // Secondary lane guide ticks
      if (
        (Math.abs(lx - 16) < 0.5 || Math.abs(lx - 47.5) < 0.5) &&
        ly % 16 >= 2 &&
        ly % 16 < 5 &&
        !chevY
      ) {
        r = 160;
        g = 184;
        b = 214;
        rough = 148;
      }

      // Crisp inner racing edge lines
      if ((lx >= 4 && lx < 5.75) || (lx >= 58.25 && lx < 60)) {
        r = 232;
        g = 242;
        b = 252;
        rough = 138;
        bump = 182;
      }

      // Alternating coral-amber & crisp alabaster rumble curbs
      if (lx < 4 || lx >= 60) {
        const stripe = Math.floor(ly / 8) % 2 === 0;
        if (stripe) {
          r = 242;
          g = 104;
          b = 88;
          rough = 158;
        } else {
          r = 238;
          g = 244;
          b = 252;
          rough = 148;
        }
        bump = 215;
      }

      // Edge cyan energy groove right along inside of rumble strip
      if ((lx >= 5.75 && lx < 6.9) || (lx >= 57.1 && lx < 58.25)) {
        r = 56;
        g = 218;
        b = 245;
        rough = 68;
      }

      rctx.fillStyle = `rgb(${clampByte(r)},${clampByte(g)},${clampByte(b)})`;
      rctx.fillRect(x, y, 1, 1);

      const rv = clampByte(rough);
      rfCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rfCtx.fillRect(x, y, 1, 1);

      const bv = clampByte(bump);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x, y, 1, 1);
    }
  }

  const roadAlbedo = configurePixelTexture(new THREE.CanvasTexture(roadCanvas), true, maxAniso, 1, 1);
  const roadRoughness = configurePixelTexture(new THREE.CanvasTexture(roughCanvas), false, maxAniso, 1, 1);
  const roadBump = configurePixelTexture(new THREE.CanvasTexture(bumpCanvas), false, maxAniso, 1, 1);

  // 2. Deck Side / Underside Stone Block Texture (128x64)
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 128;
  sCanvas.height = 64;
  const sCtx = sCanvas.getContext('2d')!;
  for (let y = 0; y < 64; y++) {
    const ly = y / 4;
    for (let x = 0; x < 128; x++) {
      const lx = x / 4;
      const mortar = y % 16 === 0 || (Math.floor(lx) + (Math.floor(ly / 4) % 2) * 4) % 8 === 0;
      const n = (rng() - 0.5) * 11;
      const base = ly < 3 ? 62 : ly > 12 ? 32 : 46;
      const c = mortar ? base - 10 : base + n;
      const r = clampByte(c * 0.85);
      const g = clampByte(c * 0.96);
      const b = clampByte(c * 1.28);
      sCtx.fillStyle = `rgb(${r},${g},${b})`;
      sCtx.fillRect(x, y, 1, 1);
    }
  }
  const deckSideAlbedo = configurePixelTexture(new THREE.CanvasTexture(sCanvas), true, maxAniso, 1, 1);

  // 3. Start/Finish Checkered Banner (256x64)
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 256;
  bCanvas.height = 64;
  const bnCtx = bCanvas.getContext('2d')!;
  bnCtx.fillStyle = '#131a2e';
  bnCtx.fillRect(0, 0, 256, 64);
  bnCtx.fillStyle = '#22d3ee';
  bnCtx.fillRect(0, 0, 256, 8);
  bnCtx.fillRect(0, 56, 256, 8);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 16; col++) {
      if ((row + col) % 2 === 0) {
        bnCtx.fillStyle = '#f8fafc';
        bnCtx.fillRect(col * 16, 8 + row * 16, 16, 16);
      }
    }
  }
  const finishBanner = configurePixelTexture(new THREE.CanvasTexture(bCanvas), true, maxAniso, 1, 1);
  finishBanner.wrapS = THREE.ClampToEdgeWrapping;
  finishBanner.wrapT = THREE.ClampToEdgeWrapping;

  // 4. Corner Chevron Sign (128x64)
  const cCanvas = document.createElement('canvas');
  cCanvas.width = 128;
  cCanvas.height = 64;
  const cCtx = cCanvas.getContext('2d')!;
  cCtx.fillStyle = '#12192e';
  cCtx.fillRect(0, 0, 128, 64);
  cCtx.fillStyle = '#f59e0b';
  cCtx.fillRect(0, 0, 128, 4);
  cCtx.fillRect(0, 60, 128, 4);
  // Crisp anti-aliased glowing amber-white chevron pointing right
  cCtx.beginPath();
  cCtx.moveTo(46, 8);
  cCtx.lineTo(74, 8);
  cCtx.lineTo(98, 32);
  cCtx.lineTo(74, 56);
  cCtx.lineTo(46, 56);
  cCtx.lineTo(70, 32);
  cCtx.closePath();
  cCtx.fillStyle = '#fbbf24';
  cCtx.fill();
  cCtx.beginPath();
  cCtx.moveTo(64, 8);
  cCtx.lineTo(74, 8);
  cCtx.lineTo(98, 32);
  cCtx.lineTo(74, 56);
  cCtx.lineTo(64, 56);
  cCtx.lineTo(88, 32);
  cCtx.closePath();
  cCtx.fillStyle = '#fef3c7';
  cCtx.fill();
  const chevronSign = configurePixelTexture(new THREE.CanvasTexture(cCanvas), true, maxAniso, 1, 1);
  chevronSign.wrapS = THREE.ClampToEdgeWrapping;
  chevronSign.wrapT = THREE.ClampToEdgeWrapping;

  // 5. Start/Finish Line Grid Decal (256x256)
  const gCanvas = document.createElement('canvas');
  gCanvas.width = 256;
  gCanvas.height = 256;
  const gCtx = gCanvas.getContext('2d')!;
  gCtx.clearRect(0, 0, 256, 256);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 13; col++) {
      const check = (row + col) % 2 === 0;
      gCtx.fillStyle = check ? 'rgba(248,250,252,0.96)' : 'rgba(15,23,42,0.92)';
      gCtx.fillRect(24 + col * 16, row * 16, 16, 16);
    }
  }
  gCtx.fillStyle = '#22d3ee';
  gCtx.fillRect(24, 64, 208, 8);
  gCtx.fillStyle = 'rgba(241,245,249,0.78)';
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
    roadRoughness,
    roadBump,
    deckSideAlbedo,
    finishBanner,
    chevronSign,
    startGridDecal,
    dispose: () => {
      roadAlbedo.dispose();
      roadRoughness.dispose();
      roadBump.dispose();
      deckSideAlbedo.dispose();
      finishBanner.dispose();
      chevronSign.dispose();
      startGridDecal.dispose();
    },
  };
}
