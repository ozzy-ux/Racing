import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';

export interface ProceduralTextureSet {
  roadAlbedo: THREE.CanvasTexture;
  roadBump: THREE.CanvasTexture;
  deckSideAlbedo: THREE.CanvasTexture;
  rainforestRoadAlbedo: THREE.CanvasTexture;
  rainforestRoadBump: THREE.CanvasTexture;
  rainforestDeckSideAlbedo: THREE.CanvasTexture;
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
 * Generates crisp pixel-voxel procedural textures for the sunlit marble racing road deck,
 * under-structure masonry, start/finish checkered banner, and corner chevron signs.
 */
export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const rng = createSeededRandom(4023);

  // 1. Marble Sky-Temple Road Deck (256x256 albedo + bump packed into a single texture pair)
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
    const ly = y / 4; // logical 0..64 coordinate
    const offsetRow = (Math.floor(y / 32) % 2) * 16;
    for (let x = 0; x < rw; x++) {
      const lx = x / 4;
      const idx = (y * rw + x) * 4;
      const tx = Math.floor(lx / 2);
      const ty = Math.floor(ly / 2);
      const microNoise = (rng() - 0.5) * 9;
      const blockTint = ((tx * 13 + ty * 29) % 7) - 3;

      const isCenter = lx >= 31.1 && lx <= 32.9;
      const isDash = (ly % 16) < 9;
      const localY = ly % 32;
      const distLeft = Math.abs(lx - 16);
      const distRight = Math.abs(lx - 47.5);
      const chevY = localY >= 12 && localY <= 18;
      const isChev =
        chevY &&
        ((Math.abs(localY - 12 - distLeft) < 0.75 && distLeft <= 5.2) ||
          (Math.abs(localY - 12 - distRight) < 0.75 && distRight <= 5.2));
      const isInnerEdge = (lx >= 4 && lx < 5.0) || (lx >= 59.0 && lx < 60);
      const isCurb = lx < 4 || lx >= 60;
      const curbStripe = Math.floor(ly / 8) % 2 === 0;

      // Clean sunlit ivory & sandstone temple flagstones with subtle veining & gold inlays
      const mSeam = y % 32 === 0 || (x + offsetRow) % 32 === 0;
      const vein = Math.sin(lx * 0.28 + ly * 0.14 + Math.sin(ly * 0.22) * 2.2) * 0.5 + 0.5;

      let r = 222 - vein * 18 + blockTint * 2.2 + microNoise * 0.65;
      let g = 210 - vein * 19 + blockTint * 2.0 + microNoise * 0.65;
      let b = 186 - vein * 18 + blockTint * 1.8 + microNoise * 0.55;
      if (mSeam) {
        r -= 40;
        g -= 38;
        b -= 34;
      }
      let bump = mSeam ? 92 : 168 + blockTint * 5 + (vein > 0.85 ? -8 : 0);

      if (isCenter && isDash) {
        r = 224;
        g = 178;
        b = 68;
        bump = 192;
      }
      if (isChev) {
        r = 232;
        g = 184;
        b = 74;
        bump = 190;
      }
      if (isInnerEdge) {
        r = 212;
        g = 168;
        b = 64;
        bump = 196;
      }
      if (isCurb) {
        if (curbStripe) {
          r = 186;
          g = 88;
          b = 62;
        } else {
          r = 236;
          g = 224;
          b = 198;
        }
        bump = 218;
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

  // 2. Deck Side / Underside Warm Travertine Sandstone Block Texture (128x64)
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
      const n = (sideRng() - 0.5) * 14;
      const base = ly < 3 ? 196 : ly > 12 ? 128 : 164;
      const c = mortar ? base - 30 : base + n;
      const idx = (y * 128 + x) * 4;
      sData[idx] = clampByte(c * 1.06);
      sData[idx + 1] = clampByte(c * 0.96);
      sData[idx + 2] = clampByte(c * 0.8);
      sData[idx + 3] = 255;
    }
  }
  sCtx.putImageData(sImg, 0, 0);
  const deckSideAlbedo = configurePixelTexture(new THREE.CanvasTexture(sCanvas), true, maxAniso, 1, 1);

  // 3. Start/Finish Checkered Banner (256x64 — dark espresso, ivory checkers, antique gold borders)
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 256;
  bCanvas.height = 64;
  const bnCtx = bCanvas.getContext('2d')!;
  bnCtx.fillStyle = '#2a2018';
  bnCtx.fillRect(0, 0, 256, 64);
  bnCtx.fillStyle = '#d4a644';
  bnCtx.fillRect(0, 0, 256, 8);
  bnCtx.fillRect(0, 56, 256, 8);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 16; col++) {
      if ((row + col) % 2 === 0) {
        bnCtx.fillStyle = '#f3ead8';
        bnCtx.fillRect(col * 16, 8 + row * 16, 16, 16);
      }
    }
  }
  const finishBanner = configurePixelTexture(new THREE.CanvasTexture(bCanvas), true, maxAniso, 1, 1);
  finishBanner.wrapS = THREE.ClampToEdgeWrapping;
  finishBanner.wrapT = THREE.ClampToEdgeWrapping;

  // 4. Corner Chevron Sign (128x64 — dark bronze frame, terracotta trim, glowing gold chevron)
  const cCanvas = document.createElement('canvas');
  cCanvas.width = 128;
  cCanvas.height = 64;
  const cCtx = cCanvas.getContext('2d')!;
  cCtx.fillStyle = '#2b2017';
  cCtx.fillRect(0, 0, 128, 64);
  cCtx.fillStyle = '#ba583e';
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
  cCtx.fillStyle = '#f59e0b';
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

  // 5. Start/Finish Line Grid Decal (256x256 — warm ivory/charcoal checkers & antique gold bar)
  const gCanvas = document.createElement('canvas');
  gCanvas.width = 256;
  gCanvas.height = 256;
  const gCtx = gCanvas.getContext('2d')!;
  gCtx.clearRect(0, 0, 256, 256);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 13; col++) {
      const check = (row + col) % 2 === 0;
      gCtx.fillStyle = check ? 'rgba(244,235,216,0.96)' : 'rgba(52,39,28,0.9)';
      gCtx.fillRect(24 + col * 16, row * 16, 16, 16);
    }
  }
  gCtx.fillStyle = '#d4a644';
  gCtx.fillRect(24, 64, 208, 8);
  gCtx.fillStyle = 'rgba(244,235,216,0.86)';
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

  // 6. Rainforest Wet Mossy Basalt Road Deck (256x256 albedo + bump)
  const rfRng = createSeededRandom(8841);
  const rfAlbedoCanvas = document.createElement('canvas');
  rfAlbedoCanvas.width = rw;
  rfAlbedoCanvas.height = rh;
  const rfaCtx = rfAlbedoCanvas.getContext('2d')!;
  const rfaImg = rfaCtx.createImageData(rw, rh);
  const rfaData = rfaImg.data;

  const rfBumpCanvas = document.createElement('canvas');
  rfBumpCanvas.width = rw;
  rfBumpCanvas.height = rh;
  const rfbCtx = rfBumpCanvas.getContext('2d')!;
  const rfbImg = rfbCtx.createImageData(rw, rh);
  const rfbData = rfbImg.data;

  for (let y = 0; y < rh; y++) {
    const ly = y / 4; // logical 0..64
    const offsetRow = (Math.floor(y / 32) % 2) * 16;
    for (let x = 0; x < rw; x++) {
      const lx = x / 4;
      const idx = (y * rw + x) * 4;
      const tx = Math.floor(lx / 2);
      const ty = Math.floor(ly / 2);
      const microNoise = (rfRng() - 0.5) * 10;
      const blockTint = ((tx * 17 + ty * 31) % 7) - 3;

      const isCenter = lx >= 31.1 && lx <= 32.9;
      const isDash = (ly % 16) < 9;
      const localY = ly % 32;
      const distLeft = Math.abs(lx - 16);
      const distRight = Math.abs(lx - 47.5);
      const chevY = localY >= 12 && localY <= 18;
      const isChev =
        chevY &&
        ((Math.abs(localY - 12 - distLeft) < 0.78 && distLeft <= 5.2) ||
          (Math.abs(localY - 12 - distRight) < 0.78 && distRight <= 5.2));
      const isInnerEdge = (lx >= 4 && lx < 5.1) || (lx >= 58.9 && lx < 60);
      const isCurb = lx < 4 || lx >= 60;
      const curbStripe = Math.floor(ly / 8) % 2 === 0;

      // Dark wet basalt flagstones for intense kart/power-up contrast
      const mSeam = y % 32 === 0 || (x + offsetRow) % 32 === 0;
      const vein = Math.sin(lx * 0.24 + ly * 0.18 + Math.sin(ly * 0.19) * 1.8) * 0.5 + 0.5;
      // Seamless wet puddle patches & creeping moss near curbs / joints
      const puddleField =
        Math.sin((lx / 64) * Math.PI * 4 + 0.6) * Math.cos((ly / 64) * Math.PI * 2 + 1.1) +
        0.5 * Math.sin((lx / 64) * Math.PI * 2 - (ly / 64) * Math.PI * 4);
      const isPuddle = !isCurb && lx > 7 && lx < 57 && puddleField > 0.62;
      const edgeDist = Math.min(lx - 4, 60 - lx);
      const mossNoise =
        Math.sin((lx / 64) * Math.PI * 6 + (ly / 64) * Math.PI * 4) * 0.5 +
        Math.cos((ly / 64) * Math.PI * 8) * 0.5;
      const isEdgeMoss = !isCurb && edgeDist >= 0 && edgeDist < 4.4 + mossNoise * 2.1;
      const isSeamMoss = !isCurb && mSeam && mossNoise > 0.15;

      let r = 46 - vein * 8 + blockTint * 2.4 + microNoise * 0.5;
      let g = 60 - vein * 9 + blockTint * 2.6 + microNoise * 0.55;
      let b = 62 - vein * 7 + blockTint * 2.2 + microNoise * 0.55;
      let bump = mSeam ? 76 : 164 + blockTint * 6;

      if (mSeam) {
        r -= 16;
        g -= 18;
        b -= 18;
      }

      if (isPuddle) {
        // Cool damp sky-reflecting teal sheen inside rain puddles
        const depth = Math.min(1, (puddleField - 0.62) / 0.55);
        r = r * (1 - depth * 0.45) + 52 * (depth * 0.45);
        g = g * (1 - depth * 0.55) + 132 * (depth * 0.55);
        b = b * (1 - depth * 0.58) + 138 * (depth * 0.58);
        bump = 244;
      }

      if (isEdgeMoss || isSeamMoss) {
        const shade = 0.85 + 0.15 * (mossNoise + 0.5);
        r = (48 + microNoise * 0.5) * shade;
        g = (118 + blockTint * 4 + microNoise * 0.7) * shade;
        b = (56 + microNoise * 0.45) * shade;
        bump = 198;
      }

      // High-contrast sunlit gold/aqua lane markings pop sharply against wet dark basalt!
      if (isCenter && isDash) {
        r = 250;
        g = 204;
        b = 76;
        bump = 202;
      }
      if (isChev) {
        r = 88;
        g = 245;
        b = 206;
        bump = 206;
      }
      if (isInnerEdge) {
        r = 72;
        g = 224;
        b = 178;
        bump = 204;
      }
      if (isCurb) {
        if (curbStripe) {
          r = 58;
          g = 152;
          b = 98;
        } else {
          r = 214;
          g = 228;
          b = 210;
        }
        bump = 222;
      }

      rfaData[idx] = clampByte(r);
      rfaData[idx + 1] = clampByte(g);
      rfaData[idx + 2] = clampByte(b);
      rfaData[idx + 3] = 255;

      const bv = clampByte(bump);
      rfbData[idx] = bv;
      rfbData[idx + 1] = bv;
      rfbData[idx + 2] = bv;
      rfbData[idx + 3] = 255;
    }
  }
  rfaCtx.putImageData(rfaImg, 0, 0);
  rfbCtx.putImageData(rfbImg, 0, 0);
  const rainforestRoadAlbedo = configurePixelTexture(new THREE.CanvasTexture(rfAlbedoCanvas), true, maxAniso, 1, 1);
  const rainforestRoadBump = configurePixelTexture(new THREE.CanvasTexture(rfBumpCanvas), false, maxAniso, 1, 1);

  // 7. Rainforest Deck Side (dark mossy ancient stone blocks, 128x64)
  const rfsRng = createSeededRandom(5519);
  const rfsCanvas = document.createElement('canvas');
  rfsCanvas.width = 128;
  rfsCanvas.height = 64;
  const rfsCtx = rfsCanvas.getContext('2d')!;
  const rfsImg = rfsCtx.createImageData(128, 64);
  const rfsData = rfsImg.data;
  for (let y = 0; y < 64; y++) {
    const ly = y / 4;
    for (let x = 0; x < 128; x++) {
      const lx = x / 4;
      const mortar = y % 16 === 0 || (Math.floor(lx) + (Math.floor(ly / 4) % 2) * 4) % 8 === 0;
      const n = (rfsRng() - 0.5) * 14;
      const base = ly < 4 ? 76 : ly > 12 ? 42 : 58;
      const mossyTop = ly < 5.2 + Math.sin(lx * 0.7) * 1.4;
      const idx = (y * 128 + x) * 4;
      if (mossyTop) {
        rfsData[idx] = clampByte(46 + n * 0.5);
        rfsData[idx + 1] = clampByte(112 + n * 0.9);
        rfsData[idx + 2] = clampByte(58 + n * 0.4);
      } else {
        const c = mortar ? base - 16 : base + n;
        rfsData[idx] = clampByte(c * 0.86);
        rfsData[idx + 1] = clampByte(c * 1.04);
        rfsData[idx + 2] = clampByte(c * 0.98);
      }
      rfsData[idx + 3] = 255;
    }
  }
  rfsCtx.putImageData(rfsImg, 0, 0);
  const rainforestDeckSideAlbedo = configurePixelTexture(new THREE.CanvasTexture(rfsCanvas), true, maxAniso, 1, 1);

  return {
    roadAlbedo,
    roadBump,
    deckSideAlbedo,
    rainforestRoadAlbedo,
    rainforestRoadBump,
    rainforestDeckSideAlbedo,
    finishBanner,
    chevronSign,
    startGridDecal,
    dispose: () => {
      roadAlbedo.dispose();
      roadBump.dispose();
      deckSideAlbedo.dispose();
      rainforestRoadAlbedo.dispose();
      rainforestRoadBump.dispose();
      rainforestDeckSideAlbedo.dispose();
      finishBanner.dispose();
      chevronSign.dispose();
      startGridDecal.dispose();
    },
  };
}
