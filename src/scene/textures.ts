import * as THREE from 'three';

export interface ProceduralTextureSet {
  roadAlbedo: THREE.CanvasTexture;
  roadNormal: THREE.CanvasTexture;
  roadRoughness: THREE.CanvasTexture;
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
 * Stylized low-poly wooden skybridge textures: weathered warm oak planks with
 * recessed seams, dark walnut edge runner beams (no racing kerbs), a worn
 * painted cream centerline, and matching dark timber deck sides.
 */
export function createProceduralTextures(renderer: THREE.WebGLRenderer): ProceduralTextureSet {
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const rw = 1024;
  const rh = 1024;
  const vSize = 512;
  const scale = rw / vSize;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = rw;
  albedoCanvas.height = rh;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(rw, rh);
  const aData = aImg.data;

  const heightField = new Float32Array(rw * rh);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = rw;
  roughCanvas.height = rh;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(rw, rh);
  const rData = rImg.data;

  const hash2 = (a: number, b: number) => {
    const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453123;
    return h - Math.floor(h);
  };

  const plankRows = 16; // 16 transverse planks per 26m tile (~1.62m each for clean speed cues)
  const plankH = vSize / plankRows;
  const edgeBeamW = Math.round(vSize * 0.068); // longitudinal walnut side runner beams

  // Precompute per-row stagger offset and subtle plank tilt/color shift
  const rowStagger: number[] = [];
  const rowBaseShift: number[] = [];
  for (let rIdx = 0; rIdx < plankRows; rIdx++) {
    rowStagger.push(Math.floor(hash2(rIdx, 3.1) * 140) + 90);
    rowBaseShift.push((hash2(rIdx, 9.7) - 0.5) * 14);
  }

  for (let y = 0; y < rh; y++) {
    const sy = y / scale;
    const rowIdx = Math.floor(sy / plankH);
    const py = sy - rowIdx * plankH; // local Y inside plank [0..plankH)
    const rowShift = rowBaseShift[rowIdx];
    const stagger = rowStagger[rowIdx];

    // Normalized position along the tile for dashed centerline
    const vNorm = sy / vSize; // 0..1 across 26m tile
    const isCenterDash = (vNorm * 2) % 1 < 0.54; // 2 clean dashes per tile

    for (let x = 0; x < rw; x++) {
      const sx = x / scale;
      const idx = (y * rw + x) * 4;
      const inLeftBeam = sx < edgeBeamW;
      const inRightBeam = sx >= vSize - edgeBeamW;
      const inEdgeBeam = inLeftBeam || inRightBeam;

      // Fine native-resolution micro grain variation for crisp 1024px wood pores
      const micro = (hash2(x * 0.35, y * 0.85) - 0.5) * 7;

      let r: number;
      let g: number;
      let b: number;
      let bump: number;
      let rough: number;

      if (inEdgeBeam) {
        // Continuous longitudinal dark walnut runner beam framing the deck edge
        const bx = inLeftBeam ? sx : vSize - 1 - sx;
        const grainWave = Math.sin(bx * 0.52 + Math.sin(sy * 0.045) * 1.6) * 0.5 + 0.5;
        const fineGrain = Math.sin(bx * 1.35 + sy * 0.015) * 0.5 + 0.5;
        const beamShade = bx < 3 || bx > edgeBeamW - 3 ? -18 : bx > edgeBeamW - 6 ? -8 : 0;
        const seamInside = bx >= edgeBeamW - 1;
        const beamSegY = sy + (inLeftBeam ? 0 : 128);
        const beamSeg = Math.floor(beamSegY / 128);
        const segJoint = beamSegY % 128 < 2;
        const segTint = (hash2(beamSeg, inLeftBeam ? 1 : 2) - 0.5) * 10;

        r = 96 + grainWave * 14 + fineGrain * 6 + beamShade + segTint + micro * 0.5;
        g = 66 + grainWave * 10 + fineGrain * 4 + beamShade * 0.8 + segTint * 0.7 + micro * 0.4;
        b = 43 + grainWave * 6 + fineGrain * 3 + beamShade * 0.6 + segTint * 0.45 + micro * 0.35;
        bump = 178 + grainWave * 16 + fineGrain * 5 + beamShade * 1.2;
        rough = 0.78 - grainWave * 0.05;

        // Slight raised inner chamfer highlight on the walnut beam
        if (bx >= edgeBeamW - 5.5 && bx < edgeBeamW - 3.5) {
          r += 10;
          g += 8;
          b += 5;
          bump = 204;
          rough = 0.72;
        }

        // Antique iron/bronze bolt heads spaced along each plank pair (smooth dome for crisp normal specular!)
        const boltY = ((sy + 16) % 64) - 32;
        const boltX = bx - Math.round(edgeBeamW * 0.46);
        const boltDist = Math.hypot(boltX, boltY);
        if (boltDist < 3.8) {
          const dome = Math.sqrt(Math.max(0, 1 - Math.pow(boltDist / 3.8, 2)));
          const highlight = boltX < 0 && boltY < 0 ? 18 : 0;
          r = 76 + highlight;
          g = 64 + highlight;
          b = 52 + highlight * 0.7;
          bump = 196 + dome * 58;
          rough = 0.42;
        } else if (boltDist < 5.0) {
          r -= 20;
          g -= 15;
          b -= 10;
          bump = 128;
          rough = 0.9;
        }

        if (seamInside || segJoint) {
          r = 46;
          g = 31;
          b = 20;
          bump = 64;
          rough = 0.96;
        }
      } else {
        // Transverse weathered oak planks with staggered butt joints
        const innerX = sx - edgeBeamW;
        const innerW = vSize - edgeBeamW * 2;
        const jointA = stagger;
        const jointB = stagger + Math.floor(innerW * 0.5);
        const boardIdx = innerX < jointA ? 0 : innerX < jointB ? 1 : 2;
        const distJoint = Math.min(Math.abs(innerX - jointA), Math.abs(innerX - jointB));

        const boardSeed = rowIdx * 17 + boardIdx * 43;
        const boardHue = (hash2(boardSeed, 1.3) - 0.5) * 20;
        const boardWarm = (hash2(boardSeed, 5.7) - 0.5) * 8;

        // Subtle longitudinal wood grain running across the plank width (along X)
        const warp = Math.sin(sx * 0.022 + boardSeed * 0.9) * 3.2 + Math.cos(sx * 0.05 + boardSeed) * 1.1;
        const gY = py + warp;
        const grainBand = Math.sin(gY * 0.72 + boardSeed * 0.4) * 0.5 + 0.5;
        const grainFine = Math.sin(gY * 1.85 + sx * 0.01) * 0.5 + 0.5;
        const grainDark = Math.pow(grainBand, 3.0) * 14;

        // Gentle occasional knot on some planks
        const knotX = (hash2(boardSeed, 11.4) * 0.7 + 0.15) * innerW;
        const knotY = (hash2(boardSeed, 14.2) * 0.5 + 0.25) * plankH;
        const knotDist = Math.hypot((innerX - knotX) * 0.55, py - knotY);
        const knotDark = knotDist < 7.5 ? (1 - knotDist / 7.5) * 26 : 0;
        const knotRing = knotDist >= 5.2 && knotDist < 9.2 ? Math.sin((knotDist - 5.2) * 1.7) * 5 : 0;

        // Subtle tire-wear darkening in the two racing lanes for depth & realism
        const uNorm = innerX / innerW;
        const trackLeft = Math.exp(-Math.pow((uNorm - 0.30) / 0.11, 2));
        const trackRight = Math.exp(-Math.pow((uNorm - 0.70) / 0.11, 2));
        const wear = (trackLeft + trackRight) * 11;

        // Warm weathered honey-oak base
        r = 152 + rowShift + boardHue + boardWarm + grainBand * 9 + grainFine * 4 - grainDark - knotDark - knotRing - wear + micro * 0.55;
        g = 111 + rowShift * 0.78 + boardHue * 0.74 + grainBand * 7 + grainFine * 3 - grainDark * 0.78 - knotDark * 0.8 - knotRing * 0.7 - wear * 0.75 + micro * 0.45;
        b = 72 + rowShift * 0.52 + boardHue * 0.46 - boardWarm * 0.25 + grainBand * 4 + grainFine * 2 - grainDark * 0.55 - knotDark * 0.6 - wear * 0.5 + micro * 0.35;

        bump = 162 + grainBand * 16 + grainFine * 6 - grainDark * 0.9 - knotDark * 0.65 + boardHue * 0.3;
        // Dry weathered oak modulated by grain; worn tire lanes slightly smoother to catch daylight sheen
        rough = 0.87 - grainBand * 0.04 - (trackLeft + trackRight) * 0.14;

        // Soft bevel shading at top/bottom edge of every transverse plank
        if (py < 2.4 || py > plankH - 2.4) {
          const bevelT = py < 2.4 ? py / 2.4 : (plankH - py) / 2.4;
          r -= 24;
          g -= 18;
          b -= 12;
          bump = 72 + Math.max(0, bevelT) * 76;
          rough = 0.92;
        } else if (py < 3.8) {
          // Top edge sun catch
          r += 10;
          g += 8;
          b += 5;
          bump = 196;
        }

        // Crisp recessed horizontal plank gap
        if (py < 1.35 || py > plankH - 1.05) {
          r = 52;
          g = 36;
          b = 24;
          bump = 44;
          rough = 0.97;
        }

        // Staggered vertical board butt joint seam
        if (distJoint < 1.2) {
          r = 58;
          g = 40;
          b = 26;
          bump = 56;
          rough = 0.96;
        } else if (distJoint < 2.8) {
          r -= 14;
          g -= 10;
          b -= 7;
          bump = 112 + ((distJoint - 1.2) / 1.6) * 44;
          rough = 0.92;
        }

        // Subtle recessed wood dowels/pegs near butt joints and outer plank ends
        const isPegEnd = innerX < 12 || innerX > innerW - 12 || (distJoint > 4.5 && distJoint < 11.5);
        if (isPegEnd && (Math.abs(py - plankH * 0.28) < 2.0 || Math.abs(py - plankH * 0.72) < 2.0)) {
          const pegSlot =
            innerX < 12
              ? innerX - 7
              : innerX > innerW - 12
                ? innerX - (innerW - 7)
                : innerX < jointA
                  ? innerX - (jointA - 7)
                  : innerX < jointB
                    ? innerX - (Math.abs(innerX - jointA) < Math.abs(innerX - jointB) ? jointA + 7 : jointB - 7)
                    : innerX - (jointB + 7);
          const pegDy = Math.min(Math.abs(py - plankH * 0.28), Math.abs(py - plankH * 0.72));
          if (Math.hypot(pegSlot, pegDy) < 2.1) {
            r = 82;
            g = 56;
            b = 38;
            bump = 104;
            rough = 0.9;
          }
        }

        // Worn cream-ivory dashed centerline painted over the wood (grain peeks softly through)
        const distCenter = Math.abs(sx - vSize * 0.5);
        if (distCenter < 6.2 && isCenterDash && py >= 1.35 && py <= plankH - 1.05) {
          const paintNoise = hash2(x * 0.7, y * 0.7);
          const paintAlpha = paintNoise > 0.1 ? 0.84 : 0.58;
          r = r * (1 - paintAlpha) + 242 * paintAlpha;
          g = g * (1 - paintAlpha) + 232 * paintAlpha;
          b = b * (1 - paintAlpha) + 208 * paintAlpha;
          bump = Math.max(bump, 184);
          rough = rough * (1 - paintAlpha) + 0.72 * paintAlpha;
        }
      }

      aData[idx] = clampByte(r);
      aData[idx + 1] = clampByte(g);
      aData[idx + 2] = clampByte(b);
      aData[idx + 3] = 255;

      heightField[y * rw + x] = Math.max(0, Math.min(1, bump / 255));

      const rv = clampByte(Math.max(0.35, Math.min(1, rough)) * 255);
      rData[idx] = rv;
      rData[idx + 1] = rv;
      rData[idx + 2] = rv;
      rData[idx + 3] = 255;
    }
  }

  // Convert float height field into a tileable tangent-space normal map (OpenGL +Y up convention)
  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = rw;
  normalCanvas.height = rh;
  const nCtx = normalCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(rw, rh);
  const nData = nImg.data;
  // Scale Sobel gain with texture density so smooth bevels, bolts, and wood grain keep the same slope
  const normalStrength = 2.6 * scale;

  const sampleH = (sx: number, sy: number) => {
    const wx = ((sx % rw) + rw) % rw;
    const wy = ((sy % rh) + rh) % rh;
    return heightField[wy * rw + wx];
  };

  for (let y = 0; y < rh; y++) {
    for (let x = 0; x < rw; x++) {
      const hTL = sampleH(x - 1, y - 1);
      const hT = sampleH(x, y - 1);
      const hTR = sampleH(x + 1, y - 1);
      const hL = sampleH(x - 1, y);
      const hR = sampleH(x + 1, y);
      const hBL = sampleH(x - 1, y + 1);
      const hB = sampleH(x, y + 1);
      const hBR = sampleH(x + 1, y + 1);

      const dX = hTR + 2 * hR + hBR - (hTL + 2 * hL + hBL);
      const dY = hBL + 2 * hB + hBR - (hTL + 2 * hT + hTR);

      // With CanvasTexture flipY = true, +U is +X and +V is -Y
      const nx = -dX * normalStrength;
      const ny = dY * normalStrength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * rw + x) * 4;
      nData[idx] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      nData[idx + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      nData[idx + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      nData[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  const roadAlbedo = configurePixelTexture(new THREE.CanvasTexture(albedoCanvas), true, maxAniso, 1, 1);
  const roadNormal = configurePixelTexture(new THREE.CanvasTexture(normalCanvas), false, maxAniso, 1, 1);
  const roadRoughness = configurePixelTexture(new THREE.CanvasTexture(roughCanvas), false, maxAniso, 1, 1);

  // Matching dark weathered timber deck sides & underside beams
  const sCanvas = document.createElement('canvas');
  sCanvas.width = 256;
  sCanvas.height = 128;
  const sCtx = sCanvas.getContext('2d')!;
  const sImg = sCtx.createImageData(256, 128);
  const sData = sImg.data;
  for (let y = 0; y < 128; y++) {
    const beamRow = Math.floor(y / 32);
    const by = y % 32;
    for (let x = 0; x < 256; x++) {
      const grain = Math.sin(by * 0.65 + Math.sin(x * 0.03 + beamRow * 2.1) * 1.8) * 0.5 + 0.5;
      const seamH = by < 2 || by > 30;
      const seamV = (x + beamRow * 64) % 128 < 2;
      const topHighlight = by >= 2 && by < 4;
      const shade = beamRow === 0 ? 1.06 : beamRow === 3 ? 0.78 : 0.92;
      const n = (hash2(x * 0.4, y * 0.7) - 0.5) * 9;
      let r = (104 + grain * 18 + n) * shade;
      let g = (74 + grain * 13 + n * 0.7) * shade;
      let b = (49 + grain * 8 + n * 0.5) * shade;
      if (topHighlight) {
        r += 12;
        g += 9;
        b += 6;
      }
      if (seamH || seamV) {
        r = 44;
        g = 30;
        b = 20;
      }
      const idx = (y * 256 + x) * 4;
      sData[idx] = clampByte(r);
      sData[idx + 1] = clampByte(g);
      sData[idx + 2] = clampByte(b);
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
    roadNormal,
    roadRoughness,
    deckSideAlbedo,
    finishBanner,
    chevronSign,
    startGridDecal,
    dispose: () => {
      roadAlbedo.dispose();
      roadNormal.dispose();
      roadRoughness.dispose();
      deckSideAlbedo.dispose();
      finishBanner.dispose();
      chevronSign.dispose();
      startGridDecal.dispose();
    },
  };
}
