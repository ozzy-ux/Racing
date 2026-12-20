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
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.min(8, maxAnisotropy);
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

  // 1. Road Deck Albedo (64x64 crisp voxel paving tiles across road width U, along length V)
  const rw = 64;
  const rh = 64;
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

  // Base basalt-slate voxel tarmac tiles
  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      // Subtle tile grid (2x2 pixel bricks) for crisp voxel character
      const tx = Math.floor(x / 2);
      const ty = Math.floor(y / 2);
      const seam = x % 4 === 0 || y % 4 === 0;
      const noise = (rng() - 0.5) * 14;
      const blockTint = ((tx * 13 + ty * 29) % 7) - 3;

      let r = 34 + noise * 0.55 + blockTint * 1.4;
      let g = 42 + noise * 0.6 + blockTint * 1.5;
      let b = 66 + noise * 0.7 + blockTint * 2.0;

      if (seam) {
        r -= 8;
        g -= 8;
        b -= 10;
      }

      let rough = seam ? 230 : 185 + Math.floor(noise * 2);
      let bump = seam ? 95 : 155 + Math.floor(blockTint * 8);

      // Centerline faint glowing aqua dashed voxel stripe
      const isCenter = x >= 31 && x <= 32;
      const isDash = y % 16 < 9;
      if (isCenter && isDash) {
        r = 120;
        g = 232;
        b = 250;
        rough = 85;
        bump = 180;
      }

      // Subtle Blur-inspired forward glowing chevron arrows embedded inside lanes
      const localY = y % 32;
      const distLeft = Math.abs(x - 16);
      const distRight = Math.abs(x - 47);
      const chevY = localY >= 12 && localY <= 18;
      if (chevY && (Math.abs((localY - 12) - distLeft) < 0.9 || Math.abs((localY - 12) - distRight) < 0.9)) {
        if (distLeft <= 5 || distRight <= 5) {
          r = 72;
          g = 205;
          b = 235;
          rough = 80;
          bump = 172;
        }
      }

      // Secondary lane guide ticks (subtle cool slate-white)
      if ((x === 16 || x === 47) && y % 16 >= 2 && y % 16 < 5 && !chevY) {
        r = 160;
        g = 184;
        b = 214;
        rough = 148;
      }

      // Crisp inner racing edge lines (white voxel stripe)
      if (x >= 4 && x <= 5) {
        r = 230;
        g = 240;
        b = 250;
        rough = 140;
        bump = 180;
      }
      if (x >= 58 && x <= 59) {
        r = 230;
        g = 240;
        b = 250;
        rough = 140;
        bump = 180;
      }

      // Alternating voxel shoulder rumble curbs (coral-amber & crisp alabaster)
      if (x < 4 || x >= 60) {
        const stripe = Math.floor(y / 8) % 2 === 0;
        if (stripe) {
          r = 242;
          g = 104;
          b = 88;
          rough = 160;
        } else {
          r = 235;
          g = 242;
          b = 250;
          rough = 150;
        }
        bump = 215;
      }

      // Edge cyan energy groove right along inside of rumble strip
      if (x === 6 || x === 57) {
        r = 56;
        g = 218;
        b = 245;
        rough = 70;
      }

      const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
      rctx.fillStyle = `rgb(${clamp(r)},${clamp(g)},${clamp(b)})`;
      rctx.fillRect(x, y, 1, 1);

      const rv = clamp(rough);
      rfCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rfCtx.fillRect(x, y, 1, 1);

      const bv = clamp(bump);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x, y, 1, 1);
    }
  }

  const roadAlbedo = configurePixelTexture(new THREE.CanvasTexture(roadCanvas), true, maxAniso, 1, 1);
  const roadRoughness = configurePixelTexture(new THREE.CanvasTexture(roughCanvas), false, maxAniso, 1, 1);
  const roadBump = configurePixelTexture(new THREE.CanvasTexture(bumpCanvas), false, maxAniso, 1, 1);

  // 2. Deck Side / Underside Stone Block Texture (32x16)
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 32;
  sCanvas.height = 16;
  const sCtx = sCanvas.getContext('2d')!;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 32; x++) {
      const mortar = y % 4 === 0 || (x + (Math.floor(y / 4) % 2) * 4) % 8 === 0;
      const n = (rng() - 0.5) * 14;
      const base = y < 3 ? 62 : y > 12 ? 32 : 46;
      const c = mortar ? base - 10 : base + n;
      const r = Math.max(12, Math.min(255, Math.round(c * 0.85)));
      const g = Math.max(16, Math.min(255, Math.round(c * 0.96)));
      const b = Math.max(28, Math.min(255, Math.round(c * 1.28)));
      sCtx.fillStyle = `rgb(${r},${g},${b})`;
      sCtx.fillRect(x, y, 1, 1);
    }
  }
  const deckSideAlbedo = configurePixelTexture(new THREE.CanvasTexture(sCanvas), true, maxAniso, 1, 1);

  // 3. Start/Finish Checkered Voxel Banner (64x16)
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 64;
  bCanvas.height = 16;
  const bnCtx = bCanvas.getContext('2d')!;
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 64; x++) {
      if (y < 2 || y >= 14) {
        bnCtx.fillStyle = '#22d3ee';
      } else {
        const cx = Math.floor(x / 4);
        const cy = Math.floor((y - 2) / 4);
        const isWhite = (cx + cy) % 2 === 0;
        bnCtx.fillStyle = isWhite ? '#f8fafc' : '#131a2e';
      }
      bnCtx.fillRect(x, y, 1, 1);
    }
  }
  const finishBanner = configurePixelTexture(new THREE.CanvasTexture(bCanvas), true, maxAniso, 1, 1);
  finishBanner.wrapS = THREE.ClampToEdgeWrapping;
  finishBanner.wrapT = THREE.ClampToEdgeWrapping;

  // 4. Corner Chevron Voxel Sign (32x16)
  const cCanvas = document.createElement('canvas');
  cCanvas.width = 32;
  cCanvas.height = 16;
  const cCtx = cCanvas.getContext('2d')!;
  cCtx.fillStyle = '#12192e';
  cCtx.fillRect(0, 0, 32, 16);
  // Crisp pixel border
  cCtx.fillStyle = '#f59e0b';
  cCtx.fillRect(0, 0, 32, 1);
  cCtx.fillRect(0, 15, 32, 1);
  // Bold glowing amber-white chevron pointing right
  for (let y = 2; y < 14; y++) {
    const dist = Math.abs(y - 7.5);
    const tipX = 22 - Math.floor(dist * 1.6);
    cCtx.fillStyle = '#fbbf24';
    cCtx.fillRect(tipX - 5, y, 5, 1);
    cCtx.fillStyle = '#fef3c7';
    cCtx.fillRect(tipX - 1, y, 2, 1);
  }
  const chevronSign = configurePixelTexture(new THREE.CanvasTexture(cCanvas), true, maxAniso, 1, 1);
  chevronSign.wrapS = THREE.ClampToEdgeWrapping;
  chevronSign.wrapT = THREE.ClampToEdgeWrapping;

  // 5. Start/Finish Line Grid Decal (64x64)
  const gCanvas = document.createElement('canvas');
  gCanvas.width = 64;
  gCanvas.height = 64;
  const gCtx = gCanvas.getContext('2d')!;
  gCtx.clearRect(0, 0, 64, 64);
  for (let y = 0; y < 16; y++) {
    for (let x = 6; x < 58; x++) {
      const check = (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0;
      gCtx.fillStyle = check ? 'rgba(248,250,252,0.95)' : 'rgba(15,23,42,0.9)';
      gCtx.fillRect(x, y, 1, 1);
    }
  }
  // Thin cyan start bar
  gCtx.fillStyle = '#22d3ee';
  gCtx.fillRect(6, 16, 52, 2);
  // Staggered starting grid boxes behind line
  gCtx.fillStyle = 'rgba(241,245,249,0.75)';
  const drawSlot = (sx: number, sy: number) => {
    gCtx.fillRect(sx, sy, 8, 1);
    gCtx.fillRect(sx, sy, 1, 5);
    gCtx.fillRect(sx + 7, sy, 1, 5);
  };
  for (let row = 0; row < 3; row++) {
    drawSlot(14, 24 + row * 12);
    drawSlot(42, 28 + row * 12);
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
