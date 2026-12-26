import * as THREE from 'three';
import { createSeededRandom } from './seededRandom';

export interface ProceduralTextureSet {
  roadAlbedo: THREE.CanvasTexture;
  roadBump: THREE.CanvasTexture;
  roadRoughness: THREE.CanvasTexture;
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

  // 1. Stylized Dark Slate Flagstone Road Deck (512x512 albedo + bump + roughness)
  // Large beveled charcoal-slate slabs give high contrast for colorful drift vehicles
  // and match the clean low-poly PBR aesthetic without high-speed visual noise.
  const rw = 512;
  const rh = 512;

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

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = rw;
  roughCanvas.height = rh;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(rw, rh);
  const rData = rImg.data;

  const curbFrac = 0.068;
  const innerLineFrac = 0.084;
  const slabCols = 6; // Across the drivable lane area between curbs
  const slabRows = 6; // Along the 26 m tile (~3.2 m x 4.3 m large flagstones)
  const drivableSpan = 1 - curbFrac * 2;

  // Deterministic slab hash so every tile wraps seamlessly
  const hash2 = (cx: number, cy: number) => {
    const h = Math.sin(cx * 127.1 + cy * 311.7) * 43758.5453123;
    return h - Math.floor(h);
  };

  for (let y = 0; y < rh; y++) {
    const v = y / rh; // 0..1 along length
    const rawRow = v * slabRows;
    const rowIdx = Math.floor(rawRow) % slabRows;
    const localRow = rawRow - Math.floor(rawRow); // 0..1 inside slab row
    const stagger = (rowIdx % 2) * 0.5;

    const curbBlockIdx = Math.floor(v * 8); // 8 alternating curb blocks per 26m tile
    const isRedCurb = curbBlockIdx % 2 === 0;
    const curbLocalV = (v * 8) - Math.floor(v * 8);
    const curbSeam = curbLocalV < 0.035 || curbLocalV > 0.965;

    const dashPhase = (v * 4) % 1;
    const isDash = dashPhase < 0.46;

    for (let x = 0; x < rw; x++) {
      const u = x / rw; // 0..1 across width
      const idx = (y * rw + x) * 4;
      const microNoise = (rng() - 0.5) * 4.5;

      const isCurb = u < curbFrac || u > 1 - curbFrac;
      const isShoulderLine =
        !isCurb && (u < innerLineFrac || u > 1 - innerLineFrac);
      const isCenterDash = isDash && u >= 0.491 && u <= 0.509;

      let r = 52;
      let g = 56;
      let b = 64;
      let bump = 178;
      let rough = 186; // ~0.73 satin-matte stone

      if (isCurb) {
        if (isRedCurb) {
          r = 216 + microNoise * 0.5;
          g = 62 + microNoise * 0.35;
          b = 68 + microNoise * 0.35;
        } else {
          r = 232 + microNoise * 0.4;
          g = 235 + microNoise * 0.4;
          b = 240 + microNoise * 0.4;
        }
        // Subtle bevel shading & seam groove between curb blocks
        const edgeDist = u < curbFrac ? Math.min(u, curbFrac - u) : Math.min(1 - u, u - (1 - curbFrac));
        const curbBevel = Math.min(1, edgeDist / 0.01);
        r *= 0.88 + 0.12 * curbBevel;
        g *= 0.88 + 0.12 * curbBevel;
        b *= 0.88 + 0.12 * curbBevel;
        bump = curbSeam ? 115 : Math.round(212 + 20 * curbBevel);
        rough = curbSeam ? 225 : 138; // Slightly smoother painted curb
        if (curbSeam) {
          r *= 0.58;
          g *= 0.58;
          b *= 0.58;
        }
      } else {
        // Compute beveled rounded-rectangle flagstone cell in running bond
        const uDrive = (u - curbFrac) / drivableSpan;
        const rawCol = uDrive * slabCols + stagger;
        const colIdx = ((Math.floor(rawCol) % slabCols) + slabCols) % slabCols;
        const localCol = rawCol - Math.floor(rawCol); // 0..1

        const rndSlab = hash2(colIdx + 1, rowIdx + 1);
        const rndWarm = hash2(colIdx + 19, rowIdx + 7) - 0.5;

        // Distance from center of slab (0..0.5)
        const dx = Math.abs(localCol - 0.5);
        const dy = Math.abs(localRow - 0.5);
        // Rounded box SDF for soft stylized stone bevels
        const cornerR = 0.085;
        const innerX = Math.max(0, dx - (0.458 - cornerR));
        const innerY = Math.max(0, dy - (0.455 - cornerR));
        const sdf = Math.hypot(innerX, innerY) - cornerR; // < 0 inside slab, > 0 in mortar

        // Seamless subtle directional stone grain
        const grainWave =
          Math.sin((u * 6 + v * 4) * Math.PI * 2 + rndSlab * 6.28) * 0.5 + 0.5;
        const fineGrain =
          Math.sin((u * 18 - v * 12) * Math.PI * 2 + rndSlab * 12.0) * 0.5 + 0.5;

        // Base neutral dark charcoal-slate palette (high contrast for ALL car colors)
        const slabShade = (rndSlab - 0.5) * 14;
        const surfaceLift = grainWave * 3.5 + fineGrain * 1.8;

        r = 50 + slabShade + rndWarm * 4 + surfaceLift + microNoise * 0.45;
        g = 55 + slabShade + rndWarm * 2 + surfaceLift + microNoise * 0.45;
        b = 64 + slabShade - rndWarm * 3 + surfaceLift + microNoise * 0.5;

        if (sdf > 0.008) {
          // Deep recessed mortar joint (low-contrast dark slate grout so no eye-strain)
          r = 28 + microNoise * 0.35;
          g = 31 + microNoise * 0.35;
          b = 37 + microNoise * 0.35;
          bump = 64;
          rough = 238; // Matte grout
        } else if (sdf > -0.048) {
          // Smooth chamfered stone bevel catches rim & sun highlights
          const bevelT = (sdf - -0.048) / 0.056; // 0 = flat top, 1 = groove edge
          const lightEdge = 1 - bevelT * 0.34;
          const topHighlight = dy > 0.35 && localRow < 0.5 ? 6 : 0;
          r = (r + topHighlight) * lightEdge;
          g = (g + topHighlight) * lightEdge;
          b = (b + topHighlight) * lightEdge;
          bump = Math.round(188 - bevelT * 96);
          rough = Math.round(156 + bevelT * 58);
        } else {
          // Clean flat slab top with subtle satin variation between slabs
          bump = Math.round(186 + (rndSlab - 0.5) * 14 + grainWave * 6);
          rough = Math.round(168 + (rndSlab - 0.5) * 28 + (1 - grainWave) * 12);
        }

        // Subtle tire-wear darkening along both racing lines for realism & drift feel
        const lineWear =
          Math.exp(-Math.pow((u - 0.285) / 0.095, 2)) +
          Math.exp(-Math.pow((u - 0.715) / 0.095, 2));
        if (lineWear > 0.05) {
          const wear = Math.min(1, lineWear) * 0.14;
          r *= 1 - wear;
          g *= 1 - wear;
          b *= 1 - wear;
          rough = Math.round(rough * (1 - wear * 0.8)); // Slightly smoother rubbered line
        }

        // Crisp painted road markings over the stone slabs (showing subtle stone texture underneath)
        if (isShoulderLine) {
          r = r * 0.14 + 242 * 0.86;
          g = g * 0.14 + 196 * 0.86;
          b = b * 0.14 + 78 * 0.86;
          rough = Math.min(rough, 128);
          bump = Math.max(bump, 194);
        } else if (isCenterDash) {
          r = r * 0.18 + 228 * 0.82;
          g = g * 0.18 + 234 * 0.82;
          b = b * 0.18 + 242 * 0.82;
          rough = Math.min(rough, 134);
          bump = Math.max(bump, 192);
        }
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

      const rgh = clampByte(rough);
      rData[idx] = rgh;
      rData[idx + 1] = rgh;
      rData[idx + 2] = rgh;
      rData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const roadAlbedo = configurePixelTexture(new THREE.CanvasTexture(albedoCanvas), true, maxAniso, 1, 1);
  const roadBump = configurePixelTexture(new THREE.CanvasTexture(bumpCanvas), false, maxAniso, 1, 1);
  const roadRoughness = configurePixelTexture(new THREE.CanvasTexture(roughCanvas), false, maxAniso, 1, 1);

  // 2. Deck Side / Underside Sleek Architectural Slate Stone Block Texture (256x128)
  const sideRng = createSeededRandom(4021);
  const sW = 256;
  const sH = 128;
  const sCanvas = document.createElement('canvas');
  sCanvas.width = sW;
  sCanvas.height = sH;
  const sCtx = sCanvas.getContext('2d')!;
  const sImg = sCtx.createImageData(sW, sH);
  const sData = sImg.data;
  for (let y = 0; y < sH; y++) {
    const v = y / sH;
    const row = Math.floor(v * 4);
    const localV = (v * 4) - row;
    const offset = (row % 2) * 0.5;
    for (let x = 0; x < sW; x++) {
      const u = x / sW;
      const colRaw = u * 4 + offset;
      const localU = colRaw - Math.floor(colRaw);
      const colIdx = Math.floor(colRaw) % 4;
      const rnd = hash2(colIdx + 3, row + 11);
      const mortar = localU < 0.035 || localU > 0.965 || localV < 0.06 || localV > 0.94;
      const n = (sideRng() - 0.5) * 6;
      const bandShade = v < 0.14 ? 86 : v > 0.78 ? 42 : 62;
      const isTrim = v >= 0.12 && v <= 0.17;
      const idx = (y * sW + x) * 4;
      if (isTrim) {
        // Subtle brushed slate-steel fascia strip right under the racing curbs
        sData[idx] = clampByte(116 + n * 0.5);
        sData[idx + 1] = clampByte(124 + n * 0.5);
        sData[idx + 2] = clampByte(138 + n * 0.5);
      } else if (mortar) {
        sData[idx] = 28;
        sData[idx + 1] = 31;
        sData[idx + 2] = 38;
      } else {
        const c = bandShade + (rnd - 0.5) * 14 + n;
        sData[idx] = clampByte(c * 0.92);
        sData[idx + 1] = clampByte(c * 0.98);
        sData[idx + 2] = clampByte(c * 1.1);
      }
      sData[idx + 3] = 255;
    }
  }
  sCtx.putImageData(sImg, 0, 0);
  const deckSideAlbedo = configurePixelTexture(new THREE.CanvasTexture(sCanvas), true, maxAniso, 1, 1);

  // 3. Start/Finish Checkered Motorsport Banner (512x128 — obsidian frame, rally crimson trim, crisp checkers)
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 512;
  bCanvas.height = 128;
  const bnCtx = bCanvas.getContext('2d')!;
  bnCtx.fillStyle = '#151a24';
  bnCtx.fillRect(0, 0, 512, 128);
  bnCtx.fillStyle = '#df3a43';
  bnCtx.fillRect(0, 0, 512, 14);
  bnCtx.fillRect(0, 114, 512, 14);
  bnCtx.fillStyle = '#f1f5f9';
  bnCtx.fillRect(0, 14, 512, 3);
  bnCtx.fillRect(0, 111, 512, 3);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 16; col++) {
      const x = col * 32;
      const y = 26 + row * 38;
      bnCtx.fillStyle = (row + col) % 2 === 0 ? '#f1f5f9' : '#1e2532';
      bnCtx.fillRect(x, y, 32, 38);
    }
  }
  // Clean centered motorsport title plate
  bnCtx.fillStyle = '#141923';
  bnCtx.fillRect(156, 36, 200, 56);
  bnCtx.strokeStyle = '#df3a43';
  bnCtx.lineWidth = 4;
  bnCtx.strokeRect(156, 36, 200, 56);
  bnCtx.fillStyle = '#f8fafc';
  bnCtx.font = '700 22px "Oxanium", system-ui, sans-serif';
  bnCtx.textAlign = 'center';
  bnCtx.textBaseline = 'middle';
  bnCtx.fillText('START · FINISH', 256, 65);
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

  // 5. Start/Finish Line Grid Decal (512x512 — crisp obsidian/white checkers, rally-red line & 6 grid boxes)
  const gCanvas = document.createElement('canvas');
  gCanvas.width = 512;
  gCanvas.height = 512;
  const gCtx = gCanvas.getContext('2d')!;
  gCtx.clearRect(0, 0, 512, 512);
  // Crisp checker strip flush between red/white road curbs
  const checkStartX = 42;
  const checkW = 428;
  const cols = 14;
  const cellW = checkW / cols;
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < cols; col++) {
      const check = (row + col) % 2 === 0;
      gCtx.fillStyle = check ? 'rgba(241,245,249,0.96)' : 'rgba(20,25,34,0.94)';
      gCtx.fillRect(checkStartX + col * cellW, row * 28, cellW + 0.5, 28);
    }
  }
  // Rally-crimson timing bar
  gCtx.fillStyle = 'rgba(223,58,67,0.96)';
  gCtx.fillRect(checkStartX, 84, checkW, 12);
  gCtx.fillStyle = 'rgba(241,245,249,0.92)';
  gCtx.fillRect(checkStartX, 96, checkW, 4);

  // Clean staggered 6-car starting grid brackets
  const drawSlot = (sx: number, sy: number) => {
    gCtx.fillStyle = 'rgba(241,245,249,0.92)';
    gCtx.fillRect(sx, sy, 68, 7);
    gCtx.fillRect(sx, sy, 7, 46);
    gCtx.fillRect(sx + 61, sy, 7, 46);
    gCtx.fillStyle = 'rgba(223,58,67,0.92)';
    gCtx.fillRect(sx, sy, 18, 7);
    gCtx.fillRect(sx + 50, sy, 18, 7);
  };
  for (let row = 0; row < 3; row++) {
    drawSlot(114, 148 + row * 108);
    drawSlot(330, 184 + row * 108);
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
    roadRoughness,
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
      roadRoughness.dispose();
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
