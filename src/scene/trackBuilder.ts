import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BOOST_PADS,
  getTrackRampOffsetAt,
  isInTrackGap,
  sampleTrackArray,
  sampleTrackAt,
  TRACK_DECK_THICKNESS,
  TRACK_GAP_JUMP,
  TRACK_WIDTH,
  TrackFrame,
  WORLD_SCALE,
  getTrackMetadata,
} from './trackMath';
import { ProceduralTextureSet } from './textures';
import { LightingMood } from './skyAndLighting';

export interface TrackBuildResult {
  group: THREE.Group;
  emissiveMaterials: THREE.MeshLambertMaterial[];
  animatedCrystals: THREE.Object3D[];
  applyMood: (mood: LightingMood) => void;
  update: (time: number) => void;
  dispose: () => void;
}

function frameToMatrix(frame: TrackFrame, out = new THREE.Matrix4()): THREE.Matrix4 {
  const right = new THREE.Vector3(frame.binormal.x, frame.binormal.y, frame.binormal.z);
  const up = new THREE.Vector3(frame.normal.x, frame.normal.y, frame.normal.z);
  // In right-handed coords, right x up = -tangent (since right = tangent x worldUp)
  const back = new THREE.Vector3(-frame.tangent.x, -frame.tangent.y, -frame.tangent.z);
  out.makeBasis(right, up, back);
  out.setPosition(frame.position.x, frame.position.y, frame.position.z);
  return out;
}

const BOOST_PAD_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BOOST_PAD_FRAG = `
  uniform float uTime;
  uniform float uGlow;
  varying vec2 vUv;

  void main() {
    // Crisp quantized voxel forward-scrolling chevrons
    vec2 q = vec2(floor(vUv.x * 24.0) / 24.0, floor(vUv.y * 44.0) / 44.0);
    float distCenter = abs(q.x - 0.5) * 2.0; // 0 center .. 1 edges

    // 4 scrolling chevron bands pointing forward (^) and racing along +v
    float scroll = fract(q.y * 3.5 - uTime * 2.8 + distCenter * 0.65);
    float chev = smoothstep(0.08, 0.22, scroll) * (1.0 - smoothstep(0.55, 0.68, scroll));
    float chevCore = smoothstep(0.24, 0.34, scroll) * (1.0 - smoothstep(0.45, 0.54, scroll));

    // Glowing side border rails
    float border = smoothstep(0.82, 0.90, distCenter) * (1.0 - smoothstep(0.96, 1.0, distCenter));
    float innerMask = 1.0 - smoothstep(0.92, 1.0, distCenter);

    // Smooth entry/exit fade
    float endFade = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.88, vUv.y);

    // Warm solar-gold & sunlit turquoise temple boost pad palette
    vec3 baseCol = vec3(0.28, 0.16, 0.06);
    vec3 goldCol = vec3(1.0, 0.78, 0.24);
    vec3 aquaCol = vec3(0.28, 0.9, 0.86);
    float pulse = 0.88 + 0.12 * sin(uTime * 6.5 - vUv.y * 10.0);

    vec3 col = mix(baseCol, goldCol, chev * 0.95);
    col = mix(col, aquaCol, chevCore * 0.65);
    col = mix(col, vec3(1.0, 0.97, 0.88), border * 0.9 + chevCore * 0.35);
    col *= pulse * uGlow;

    float alpha = (0.42 * innerMask + chev * 0.58 * innerMask + border * 0.85) * endFade;
    if (alpha < 0.03) discard;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.98));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/**
 * Builds the 3.5 km floating voxel race track: road surface, structural girder underside,
 * raised stepped curbs & glowing guardrails, anchor pylons, start/finish citadel arch,
 * crystal tunnel section, trackside lanterns, and corner chevron billboards.
 */
export function buildRaceTrack(textures: ProceduralTextureSet): TrackBuildResult {
  const group = new THREE.Group();
  group.name = 'RaceTrack';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const emissiveMaterials: THREE.MeshLambertMaterial[] = [];
  const animatedCrystals: THREE.Object3D[] = [];

  const meta = getTrackMetadata();
  const SEGMENTS = 1080;
  const CROSS_SEGS = 8;
  const frames = sampleTrackArray(SEGMENTS);
  const uvTileLength = 26; // meters per texture tile
  const totalV = meta.totalLengthMeters / uvTileLength;

  // Helper: whether the quad span between frame i and i+1 is cut open for the skybridge jump gap
  const isGapSeg = (i: number): boolean => {
    const t0 = i / SEGMENTS;
    const t1 = (i + 1) / SEGMENTS;
    const tMid = (t0 + t1) * 0.5;
    return isInTrackGap(tMid);
  };

  // --- 1. Top Road Surface Ribbon (variable width + skybridge jump ramp + gap cutout) ---
  const roadPos: number[] = [];
  const roadNorm: number[] = [];
  const roadUV: number[] = [];
  const roadIdx: number[] = [];
  const cols = CROSS_SEGS + 1;

  for (let i = 0; i <= SEGMENTS; i++) {
    const f = frames[i % SEGMENTS];
    const v = (i / SEGMENTS) * totalV;
    const rampY = getTrackRampOffsetAt(f.t);

    for (let c = 0; c <= CROSS_SEGS; c++) {
      const u = c / CROSS_SEGS;
      const offset = (u - 0.5) * f.width;
      roadPos.push(
        f.position.x + f.binormal.x * offset + f.normal.x * rampY,
        f.position.y + f.binormal.y * offset + f.normal.y * rampY,
        f.position.z + f.binormal.z * offset + f.normal.z * rampY
      );
      roadNorm.push(f.normal.x, f.normal.y, f.normal.z);
      roadUV.push(u, v);
    }

    if (i < SEGMENTS && !isGapSeg(i)) {
      const rowA = i * cols;
      const rowB = (i + 1) * cols;
      for (let c = 0; c < CROSS_SEGS; c++) {
        const a = rowA + c;
        const b = rowA + c + 1;
        const d0 = rowB + c;
        const d1 = rowB + c + 1;
        // Right-handed outward (+normal): (b - a) x (d0 - a) = binormal x tangent = +normal!
        roadIdx.push(a, b, d0);
        roadIdx.push(b, d1, d0);
      }
    }
  }

  const roadGeom = new THREE.BufferGeometry();
  roadGeom.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeom.setAttribute('normal', new THREE.Float32BufferAttribute(roadNorm, 3));
  roadGeom.setAttribute('uv', new THREE.Float32BufferAttribute(roadUV, 2));
  roadGeom.setIndex(roadIdx);
  roadGeom.computeVertexNormals();
  geometries.push(roadGeom);

  const roadMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, // Never darken mapped albedo texture
    map: textures.roadAlbedo,
    bumpMap: textures.roadBump,
    bumpScale: 0.16,
    roughnessMap: textures.roadRoughness,
    roughness: 1.0,
    metalness: 0.08,
    emissive: 0x1e2430,
    emissiveMap: textures.roadAlbedo,
    emissiveIntensity: 0.16,
  });
  materials.push(roadMat);

  const roadMesh = new THREE.Mesh(roadGeom, roadMat);
  roadMesh.name = 'TrackRoadSurface';
  group.add(roadMesh);

  // --- 2. Thick Trapezoidal Voxel Deck Underside & Retaining Sides (variable width + gap cutout) ---
  const dropY = TRACK_DECK_THICKNESS;
  const sidePos: number[] = [];
  const sideUV: number[] = [];
  const sideIdx: number[] = [];

  // Build outward-facing strips (unshared verts for crisp voxel edges)
  const addQuadStrip = (
    samplePair: (f: TrackFrame) => [THREE.Vector3, THREE.Vector3],
    uScale: number,
    flipWinding: boolean
  ) => {
    const startVert = sidePos.length / 3;
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    for (let i = 0; i <= SEGMENTS; i++) {
      const f = frames[i % SEGMENTS];
      const [a, b] = samplePair(f);
      pA.copy(a);
      pB.copy(b);
      sidePos.push(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z);
      const v = (i / SEGMENTS) * (meta.totalLengthMeters / 16);
      sideUV.push(0, v, uScale, v);
      if (i < SEGMENTS && !isGapSeg(i)) {
        const i0 = startVert + i * 2;
        const i1 = i0 + 1;
        const i2 = i0 + 2;
        const i3 = i0 + 3;
        if (flipWinding) {
          sideIdx.push(i0, i2, i1, i1, i2, i3);
        } else {
          sideIdx.push(i0, i1, i2, i1, i3, i2);
        }
      }
    }
  };

  const makePt = (f: TrackFrame, right: number, up: number) => {
    const rampY = getTrackRampOffsetAt(f.t);
    const totalUp = up + rampY;
    return new THREE.Vector3(
      f.position.x + f.binormal.x * right + f.normal.x * totalUp,
      f.position.y + f.binormal.y * right + f.normal.y * totalUp,
      f.position.z + f.binormal.z * right + f.normal.z * totalUp
    );
  };

  const botHalf = (f: TrackFrame) => Math.max(3.2, f.width * 0.5 - 3.2);

  // Outer left cliff wall (flush with road kerb edge at y = 0, outward normal points -binormal)
  addQuadStrip((f) => [makePt(f, -f.width * 0.5, 0.0), makePt(f, -botHalf(f), -dropY)], 0.5, true);
  // Flat belly (outward normal points -normal)
  addQuadStrip((f) => [makePt(f, -botHalf(f), -dropY), makePt(f, botHalf(f), -dropY)], 2.0, true);
  // Outer right cliff wall (flush with road kerb edge at y = 0, outward normal points +binormal)
  addQuadStrip((f) => [makePt(f, botHalf(f), -dropY), makePt(f, f.width * 0.5, 0.0)], 0.5, true);

  // Seal takeoff & landing cliff faces cleanly so the broken skybridge deck looks solid & monumental
  const addEndCap = (f: TrackFrame, faceForward: boolean, extraDrop = 0) => {
    const hwTop = f.width * 0.5;
    const hwBot = botHalf(f);
    const rampLift = faceForward ? TRACK_GAP_JUMP.rampHeightMeters : 0;
    const tl = new THREE.Vector3(
      f.position.x + f.binormal.x * -hwTop + f.normal.x * rampLift,
      f.position.y + f.binormal.y * -hwTop + f.normal.y * rampLift,
      f.position.z + f.binormal.z * -hwTop + f.normal.z * rampLift
    );
    const tr = new THREE.Vector3(
      f.position.x + f.binormal.x * hwTop + f.normal.x * rampLift,
      f.position.y + f.binormal.y * hwTop + f.normal.y * rampLift,
      f.position.z + f.binormal.z * hwTop + f.normal.z * rampLift
    );
    const bl = new THREE.Vector3(
      f.position.x + f.binormal.x * -hwBot + f.normal.x * (-dropY - extraDrop),
      f.position.y + f.binormal.y * -hwBot + f.normal.y * (-dropY - extraDrop),
      f.position.z + f.binormal.z * -hwBot + f.normal.z * (-dropY - extraDrop)
    );
    const br = new THREE.Vector3(
      f.position.x + f.binormal.x * hwBot + f.normal.x * (-dropY - extraDrop),
      f.position.y + f.binormal.y * hwBot + f.normal.y * (-dropY - extraDrop),
      f.position.z + f.binormal.z * hwBot + f.normal.z * (-dropY - extraDrop)
    );
    const base = sidePos.length / 3;
    sidePos.push(tl.x, tl.y, tl.z, tr.x, tr.y, tr.z, bl.x, bl.y, bl.z, br.x, br.y, br.z);
    sideUV.push(0, 0, 1.5, 0, 0, 0.8, 1.5, 0.8);
    if (faceForward) {
      sideIdx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    } else {
      sideIdx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  };
  addEndCap(sampleTrackAt(TRACK_GAP_JUMP.gapStartT), true, 0.6);
  addEndCap(sampleTrackAt(TRACK_GAP_JUMP.gapEndT), false, 0.2);

  const deckGeom = new THREE.BufferGeometry();
  deckGeom.setAttribute('position', new THREE.Float32BufferAttribute(sidePos, 3));
  deckGeom.setAttribute('uv', new THREE.Float32BufferAttribute(sideUV, 2));
  deckGeom.setIndex(sideIdx);
  deckGeom.computeVertexNormals();
  geometries.push(deckGeom);

  const deckMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.deckSideAlbedo,
    roughness: 0.78,
    metalness: 0.14,
    emissive: 0x18202c,
    emissiveMap: textures.deckSideAlbedo,
    emissiveIntensity: 0.18,
  });
  materials.push(deckMat);

  const deckMesh = new THREE.Mesh(deckGeom, deckMat);
  deckMesh.name = 'TrackDeckBody';
  group.add(deckMesh);

  // --- Shared Low-Poly PBR Motorsport Hardware Materials ---
  const gantrySteelMat = new THREE.MeshStandardMaterial({
    color: 0x262d3b,
    roughness: 0.34,
    metalness: 0.72,
  });
  const brushedRailMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4b5,
    roughness: 0.32,
    metalness: 0.78,
  });
  const gantryWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xedeff4,
    roughness: 0.36,
    metalness: 0.08,
  });
  const gantryRedMat = new THREE.MeshStandardMaterial({
    color: 0xdf3a43,
    roughness: 0.32,
    metalness: 0.14,
  });
  const gantrySlateMat = new THREE.MeshStandardMaterial({
    color: 0x3a4252,
    roughness: 0.78,
    metalness: 0.12,
  });
  const gantryGlassMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    roughness: 0.14,
    metalness: 0.35,
    transparent: true,
    opacity: 0.52,
  });
  const gantryLedRedMat = new THREE.MeshBasicMaterial({ color: 0xff3b47 });
  const gantryLedWarmMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const gantryLightBarMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const poleLampMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });
  materials.push(
    gantrySteelMat,
    brushedRailMat,
    gantryWhiteMat,
    gantryRedMat,
    gantrySlateMat,
    gantryGlassMat,
    gantryLedRedMat,
    gantryLedWarmMat,
    gantryLightBarMat,
    poleLampMat
  );

  // --- 3. Sleek Low-Profile Brushed-Steel Edge Barrier + Bolted Stanchions + Look-Ahead LED Strip ---
  const railTimeUniform = { value: 0 };
  const cyanRailMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
  });
  cyanRailMat.userData.glowIntensity = { value: 0.85 };
  cyanRailMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlowIntensity = cyanRailMat.userData.glowIntensity;
    shader.uniforms.uTime = railTimeUniform;
    shader.vertexShader =
      'varying float vRailDist;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vRailDist = uv.y;`
      );
    shader.fragmentShader =
      'uniform float uGlowIntensity;\nuniform float uTime;\nvarying float vRailDist;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float railWave = pow(0.5 + 0.5 * sin(vRailDist * 0.42 - uTime * 6.0), 4.0);
        float railPulse = 0.65 + 0.65 * railWave;
        totalEmissiveRadiance += diffuseColor.rgb * uGlowIntensity * railPulse;`
      );
  };
  materials.push(cyanRailMat);
  emissiveMaterials.push(cyanRailMat);

  const railPosArr: number[] = [];
  const railColArr: number[] = [];
  const railUvArr: number[] = [];
  const railIdxArr: number[] = [];
  const steelPosArr: number[] = [];
  const steelIdxArr: number[] = [];
  const fasciaPosArr: number[] = [];
  const fasciaIdxArr: number[] = [];

  const railColCruise = new THREE.Color(0xdbe4f0);
  const railColWarn = new THREE.Color(0xf59e0b);
  const railColApex = new THREE.Color(0xef4444);

  const addSimpleQuadStrip = (
    posOut: number[],
    idxOut: number[],
    samplePair: (f: TrackFrame) => [THREE.Vector3, THREE.Vector3],
    flipWinding: boolean
  ) => {
    const startVert = posOut.length / 3;
    for (let i = 0; i <= SEGMENTS; i++) {
      const f = frames[i % SEGMENTS];
      const [a, b] = samplePair(f);
      posOut.push(a.x, a.y, a.z, b.x, b.y, b.z);
      if (i < SEGMENTS && !isGapSeg(i)) {
        const i0 = startVert + i * 2;
        const i1 = i0 + 1;
        const i2 = i0 + 2;
        const i3 = i0 + 3;
        if (flipWinding) {
          idxOut.push(i0, i2, i1, i1, i2, i3);
        } else {
          idxOut.push(i0, i1, i2, i1, i3, i2);
        }
      }
    }
  };

  const addColoredQuadStrip = (
    posOut: number[],
    colOut: number[],
    idxOut: number[],
    samplePair: (f: TrackFrame) => [THREE.Vector3, THREE.Vector3],
    colorAt: (f: TrackFrame, i: number) => THREE.Color,
    flipWinding: boolean,
    predicate?: (f: TrackFrame) => boolean,
    uvOut?: number[]
  ) => {
    const startVert = posOut.length / 3;
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    for (let i = 0; i <= SEGMENTS; i++) {
      const f = frames[i % SEGMENTS];
      const [a, b] = samplePair(f);
      pA.copy(a);
      pB.copy(b);
      posOut.push(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z);
      const col = colorAt(f, i);
      colOut.push(col.r, col.g, col.b, col.r, col.g, col.b);
      if (uvOut) {
        const dist = (i / SEGMENTS) * meta.totalLengthMeters;
        uvOut.push(0, dist, 1, dist);
      }
      if (i < SEGMENTS && !isGapSeg(i) && (!predicate || predicate(f))) {
        const i0 = startVert + i * 2;
        const i1 = i0 + 1;
        const i2 = i0 + 2;
        const i3 = i0 + 3;
        if (flipWinding) {
          idxOut.push(i0, i2, i1, i1, i2, i3);
        } else {
          idxOut.push(i0, i1, i2, i1, i3, i2);
        }
      }
    }
  };

  // 3-tier look-ahead edge sightlines recessed on top of the low-profile steel curb barrier:
  // cool silver-white = cruise, amber = upcoming curve / blind crest, crimson = tight hairpin apex / ramp
  const railColorFn = (f: TrackFrame, i: number) => {
    const absCurv = Math.abs(f.curvature);
    if (absCurv > 0.0165 / WORLD_SCALE) return railColApex;
    if (f.t >= TRACK_GAP_JUMP.rampStartT && f.t <= TRACK_GAP_JUMP.gapStartT) return railColApex;
    if (absCurv > 0.012 / WORLD_SCALE) return railColWarn;
    for (let look = 10; look <= 30; look += 5) {
      const fAhead = frames[(i + look) % SEGMENTS];
      const crestDrop = f.tangent.y - fAhead.tangent.y;
      if (Math.abs(fAhead.curvature) > 0.0145 / WORLD_SCALE || crestDrop > 0.075) {
        return railColWarn;
      }
    }
    return railColCruise;
  };

  // Low-profile beveled brushed-steel edge rail (~0.34m high so honest cliff fall-off still reads cleanly)
  for (const side of [-1, 1]) {
    const innerOf = (f: TrackFrame) => side * (f.width * 0.5 + 0.04);
    const outerOf = (f: TrackFrame) => side * (f.width * 0.5 + 0.48);
    const fasciaBotOf = (f: TrackFrame) => side * (f.width * 0.5 - 0.16);
    const sgn = side > 0;

    // Dark slate base backing / deck-edge collar wrapping flush from y = -0.68 to +0.16
    addSimpleQuadStrip(fasciaPosArr, fasciaIdxArr, (f) => {
      const o = outerOf(f) + side * 0.06;
      return [makePt(f, o, -0.68), makePt(f, o, 0.18)];
    }, sgn ? true : false);
    addSimpleQuadStrip(fasciaPosArr, fasciaIdxArr, (f) => {
      const o = outerOf(f) + side * 0.06;
      return [makePt(f, fasciaBotOf(f), -0.68), makePt(f, o, -0.68)];
    }, sgn ? true : false);

    // Sculpted brushed-steel top cap (y = 0.18..0.34, slightly recessed inward for crisp metallic bevel)
    addSimpleQuadStrip(steelPosArr, steelIdxArr, (f) => {
      const xIn = innerOf(f) + side * 0.08;
      const xOut = outerOf(f) + side * 0.06;
      return [makePt(f, xIn, 0.34), makePt(f, xOut, 0.28)];
    }, sgn ? false : true);
    // Inner face of steel rail (facing road surface)
    addSimpleQuadStrip(steelPosArr, steelIdxArr, (f) => {
      const xIn = innerOf(f);
      return [makePt(f, xIn, 0.0), makePt(f, xIn + side * 0.08, 0.34)];
    }, sgn ? false : true);
    // Outer face of steel rail
    addSimpleQuadStrip(steelPosArr, steelIdxArr, (f) => {
      const xOut = outerOf(f) + side * 0.06;
      return [makePt(f, xOut, 0.18), makePt(f, xOut, 0.28)];
    }, sgn ? true : false);

    // Slim recessed look-ahead LED sightline strip seated along inner-top bevel (0 extra draw calls)
    addColoredQuadStrip(
      railPosArr,
      railColArr,
      railIdxArr,
      (f) => {
        const cx = innerOf(f) + side * 0.11;
        return [makePt(f, cx - 0.06, 0.365), makePt(f, cx + 0.06, 0.365)];
      },
      railColorFn,
      false,
      undefined,
      railUvArr
    );
    addColoredQuadStrip(
      railPosArr,
      railColArr,
      railIdxArr,
      (f) => {
        const cx = innerOf(f) + side * 0.05;
        return [makePt(f, cx, 0.22), makePt(f, cx + side * 0.01, 0.365)];
      },
      railColorFn,
      sgn ? false : true,
      undefined,
      railUvArr
    );
  }

  const fasciaGeom = new THREE.BufferGeometry();
  fasciaGeom.setAttribute('position', new THREE.Float32BufferAttribute(fasciaPosArr, 3));
  fasciaGeom.setIndex(fasciaIdxArr);
  fasciaGeom.computeVertexNormals();
  geometries.push(fasciaGeom);
  const fasciaMesh = new THREE.Mesh(fasciaGeom, gantrySteelMat);
  fasciaMesh.name = 'TrackEdgeFascia';
  group.add(fasciaMesh);

  const steelRailGeom = new THREE.BufferGeometry();
  steelRailGeom.setAttribute('position', new THREE.Float32BufferAttribute(steelPosArr, 3));
  steelRailGeom.setIndex(steelIdxArr);
  steelRailGeom.computeVertexNormals();
  geometries.push(steelRailGeom);
  const steelRailMesh = new THREE.Mesh(steelRailGeom, brushedRailMat);
  steelRailMesh.name = 'TrackSteelGuardrail';
  group.add(steelRailMesh);

  const railRibbonGeom = new THREE.BufferGeometry();
  railRibbonGeom.setAttribute('position', new THREE.Float32BufferAttribute(railPosArr, 3));
  railRibbonGeom.setAttribute('color', new THREE.Float32BufferAttribute(railColArr, 3));
  railRibbonGeom.setAttribute('uv', new THREE.Float32BufferAttribute(railUvArr, 2));
  railRibbonGeom.setIndex(railIdxArr);
  railRibbonGeom.computeVertexNormals();
  geometries.push(railRibbonGeom);
  const railsMesh = new THREE.Mesh(railRibbonGeom, cyanRailMat);
  railsMesh.name = 'TrackGuardrailEnergy';
  group.add(railsMesh);

  // Instanced bolted steel stanchion brackets along the outer edge fascia every ~13m
  const stanchionStride = 4;
  const stanchionMax = Math.ceil(SEGMENTS / stanchionStride) * 2;
  const stanchionGeom = new THREE.BoxGeometry(0.28, 1.05, 0.34);
  const stanchionCapGeom = new THREE.BoxGeometry(0.32, 0.14, 0.42);
  geometries.push(stanchionGeom, stanchionCapGeom);
  const stanchionsMesh = new THREE.InstancedMesh(stanchionGeom, gantrySlateMat, stanchionMax);
  const stanchionCapsMesh = new THREE.InstancedMesh(stanchionCapGeom, brushedRailMat, stanchionMax);
  stanchionsMesh.name = 'TrackRailStanchions';
  stanchionCapsMesh.name = 'TrackRailStanchionCaps';
  // --- 4. Instanced Modern Low-Poly Motorsport Floodlight Poles ---
  const poleBaseGeom = new THREE.BoxGeometry(0.95, 0.72, 0.95);
  const poleCollarGeom = new THREE.BoxGeometry(0.72, 0.24, 0.72);
  const poleMastGeom = new THREE.CylinderGeometry(0.15, 0.26, 7.6, 6);
  const poleArmGeom = new THREE.BoxGeometry(2.2, 0.24, 0.34);
  const poleHoodGeom = new THREE.BoxGeometry(1.75, 0.28, 0.72);
  const poleLedGeom = new THREE.BoxGeometry(1.5, 0.08, 0.44);
  geometries.push(
    poleBaseGeom,
    poleCollarGeom,
    poleMastGeom,
    poleArmGeom,
    poleHoodGeom,
    poleLedGeom
  );

  const lampStride = 22;
  const lampCount = Math.ceil(SEGMENTS / lampStride) * 2;
  const poleBasesMesh = new THREE.InstancedMesh(poleBaseGeom, gantrySlateMat, lampCount);
  const poleCollarsMesh = new THREE.InstancedMesh(poleCollarGeom, gantryRedMat, lampCount);
  const poleMastsMesh = new THREE.InstancedMesh(poleMastGeom, gantrySteelMat, lampCount);
  const poleArmsMesh = new THREE.InstancedMesh(poleArmGeom, brushedRailMat, lampCount);
  const poleHoodsMesh = new THREE.InstancedMesh(poleHoodGeom, gantrySteelMat, lampCount);
  const poleLedsMesh = new THREE.InstancedMesh(poleLedGeom, poleLampMat, lampCount);
  poleBasesMesh.name = 'TrackPoleBases';
  poleCollarsMesh.name = 'TrackPoleCollars';
  poleMastsMesh.name = 'TrackPoleMasts';
  poleArmsMesh.name = 'TrackPoleArms';
  poleHoodsMesh.name = 'TrackPoleHoods';
  poleLedsMesh.name = 'TrackPoleLeds';

  const railMat4 = new THREE.Matrix4();
  const railScale = new THREE.Vector3(1, 1, 1);
  const railQuat = new THREE.Quaternion();
  const localQuat = new THREE.Quaternion();
  const composedQuat = new THREE.Quaternion();
  const railPos = new THREE.Vector3();
  const rightV = new THREE.Vector3();
  const upV = new THREE.Vector3();
  const fwdV = new THREE.Vector3();
  const basisM = new THREE.Matrix4();
  const zAxis = new THREE.Vector3(0, 0, 1);

  const placeOnFrame = (
    mesh: THREE.InstancedMesh,
    idx: number,
    f: TrackFrame,
    ox: number,
    oy: number,
    oz: number,
    tiltZ = 0
  ) => {
    railPos.set(
      f.position.x + f.binormal.x * ox + f.normal.x * oy + f.tangent.x * oz,
      f.position.y + f.binormal.y * ox + f.normal.y * oy + f.tangent.y * oz,
      f.position.z + f.binormal.z * ox + f.normal.z * oy + f.tangent.z * oz
    );
    if (tiltZ !== 0) {
      localQuat.setFromAxisAngle(zAxis, tiltZ);
      composedQuat.copy(railQuat).multiply(localQuat);
    } else {
      composedQuat.copy(railQuat);
    }
    railMat4.compose(railPos, composedQuat, railScale);
    mesh.setMatrixAt(idx, railMat4);
  };

  let stIdx = 0;
  let li = 0;
  for (let i = 0; i < SEGMENTS; i++) {
    const f = frames[i];
    if (isInTrackGap(f.t)) continue;
    const rampY = getTrackRampOffsetAt(f.t);
    const localHalfW = f.width * 0.5;
    rightV.set(f.binormal.x, f.binormal.y, f.binormal.z);
    upV.set(f.normal.x, f.normal.y, f.normal.z);
    fwdV.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
    basisM.makeBasis(rightV, upV, fwdV);
    railQuat.setFromRotationMatrix(basisM);

    // Bolted steel stanchion brackets along the outer fascia rail
    if (i % stanchionStride === 0 && stIdx + 1 < stanchionMax) {
      for (const side of [-1, 1]) {
        const sx = side * (localHalfW + 0.56);
        placeOnFrame(stanchionsMesh, stIdx, f, sx, -0.26 + rampY, 0);
        placeOnFrame(stanchionCapsMesh, stIdx, f, sx, 0.28 + rampY, 0);
        stIdx++;
      }
    }

    // Modern cantilevered motorsport floodlight poles (skip gantry & flanking grandstands to avoid clipping)
    if (i % lampStride === 0 && li + 1 < lampCount) {
      if (Math.abs(f.t - 0.04) < 0.005) continue;
      for (const side of [-1, 1]) {
        if (side < 0 && f.t > 0.017 && f.t < 0.032) continue;
        if (side > 0 && f.t > 0.049 && f.t < 0.064) continue;
        const baseX = side * (localHalfW + 0.86);
        const inward = -side;

        // Concrete base plinth & crimson collar seated flush beside the brushed-steel curb
        placeOnFrame(poleBasesMesh, li, f, baseX, 0.06 + rampY, 0);
        placeOnFrame(poleCollarsMesh, li, f, baseX, 0.54 + rampY, 0);
        // Slightly inward-angled tapered steel mast
        placeOnFrame(poleMastsMesh, li, f, baseX + inward * 0.36, 4.18 + rampY, 0, side * 0.09);
        // Cantilevered brushed-steel arm reaching inward over road shoulder
        placeOnFrame(poleArmsMesh, li, f, baseX + inward * 1.48, 7.98 + rampY, 0, side * -0.14);
        // Sleek dark aluminum luminaire hood + downward-facing LED strip
        placeOnFrame(poleHoodsMesh, li, f, baseX + inward * 2.26, 8.05 + rampY, 0, side * -0.1);
        placeOnFrame(poleLedsMesh, li, f, baseX + inward * 2.26, 7.89 + rampY, 0, side * -0.1);
        li++;
      }
    }
  }

  stanchionsMesh.count = stIdx;
  stanchionCapsMesh.count = stIdx;
  stanchionsMesh.instanceMatrix.needsUpdate = true;
  stanchionCapsMesh.instanceMatrix.needsUpdate = true;
  stanchionsMesh.computeBoundingSphere();
  stanchionCapsMesh.computeBoundingSphere();
  group.add(stanchionsMesh, stanchionCapsMesh);

  for (const m of [
    poleBasesMesh,
    poleCollarsMesh,
    poleMastsMesh,
    poleArmsMesh,
    poleHoodsMesh,
    poleLedsMesh,
  ]) {
    m.count = li;
    m.instanceMatrix.needsUpdate = true;
    m.computeBoundingSphere();
    group.add(m);
  }

  // --- 5. Start / Finish Line Road Decal (curved flush onto the spline to eliminate clipping/Z-fighting) ---
  const startFrame = sampleTrackAt(0.04);
  const startMat = new THREE.MeshBasicMaterial({
    map: textures.startGridDecal,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  materials.push(startMat);
  const dSegL = 12;
  const dSegW = CROSS_SEGS;
  const decalPos: number[] = [];
  const decalUV: number[] = [];
  const decalIdx: number[] = [];
  const decalSpanT = 26 / meta.totalLengthMeters;
  for (let i = 0; i <= dSegL; i++) {
    const v = i / dSegL;
    const f = sampleTrackAt(0.04 + (v - 0.875) * decalSpanT);
    for (let c = 0; c <= dSegW; c++) {
      const u = c / dSegW;
      const ox = (u - 0.5) * f.width;
      decalPos.push(
        f.position.x + f.binormal.x * ox + f.normal.x * 0.08,
        f.position.y + f.binormal.y * ox + f.normal.y * 0.08,
        f.position.z + f.binormal.z * ox + f.normal.z * 0.08
      );
      decalUV.push(u, v);
    }
    if (i < dSegL) {
      const rowA = i * (dSegW + 1);
      const rowB = (i + 1) * (dSegW + 1);
      for (let c = 0; c < dSegW; c++) {
        decalIdx.push(rowA + c, rowA + c + 1, rowB + c, rowA + c + 1, rowB + c + 1, rowB + c);
      }
    }
  }
  const decalGeom = new THREE.BufferGeometry();
  decalGeom.setAttribute('position', new THREE.Float32BufferAttribute(decalPos, 3));
  decalGeom.setAttribute('uv', new THREE.Float32BufferAttribute(decalUV, 2));
  decalGeom.setIndex(decalIdx);
  geometries.push(decalGeom);
  const decalMesh = new THREE.Mesh(decalGeom, startMat);
  decalMesh.renderOrder = 2;
  group.add(decalMesh);

  // --- 6. Sleek Low-Poly PBR Motorsport Start / Finish Gantry ---
  const archGroup = new THREE.Group();

  const trackHalfW = startFrame.width * 0.5;
  const towerX = trackHalfW + 3.2;

  const addGantryBox = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    rx = 0,
    ry = 0,
    rz = 0
  ) => {
    const geom = new THREE.BoxGeometry(w, h, d);
    geometries.push(geom);
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(x, y, z);
    if (rx || ry || rz) mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
    return mesh;
  };

  // Flanking angled steel A-frame towers with racing-white fairings & concrete plinths
  for (const side of [-1, 1]) {
    const sx = side * towerX;
    // Grounded slate concrete base plinth extending cleanly beneath road edge
    addGantryBox(archGroup, 4.6, 5.2, 6.8, sx, -2.5, 0, gantrySlateMat);
    // Thin crimson base collar
    addGantryBox(archGroup, 4.9, 0.45, 7.1, sx, 0.22, 0, gantryRedMat);

    // Twin inclined dark steel main legs
    addGantryBox(archGroup, 1.35, 16.5, 1.35, sx - side * 0.35, 8.2, 2.0, gantrySteelMat, 0, 0, side * 0.08);
    addGantryBox(archGroup, 1.35, 16.5, 1.35, sx - side * 0.35, 8.2, -2.0, gantrySteelMat, 0, 0, side * 0.08);

    // Sleek racing-white outer aerodynamic pillar fairing
    addGantryBox(archGroup, 1.6, 15.8, 4.9, sx + side * 0.45, 8.4, 0, gantryWhiteMat, 0, 0, side * 0.06);
    // Vertical rally-crimson accent racing stripe on outer face
    addGantryBox(archGroup, 0.28, 15.4, 1.8, sx + side * 1.28, 8.4, 0, gantryRedMat, 0, 0, side * 0.06);
    // Inner diagonal knee brace up to overhead bridge
    addGantryBox(archGroup, 0.85, 5.4, 0.85, sx - side * 1.9, 13.0, 0, gantrySteelMat, 0, 0, side * 0.68);
    // Small roof pylon fin & beacon light
    addGantryBox(archGroup, 1.1, 2.6, 3.2, sx + side * 0.1, 17.5, 0, gantryWhiteMat);
    addGantryBox(archGroup, 1.2, 0.36, 3.4, sx + side * 0.1, 18.85, 0, gantryRedMat);
    addGantryBox(archGroup, 0.55, 0.45, 2.2, sx + side * 0.1, 19.22, 0, gantryLedWarmMat);
  }

  // Overhead sleek box-bridge canopy & exposed truss underside
  const bridgeSpan = towerX * 2 + 2.8;
  addGantryBox(archGroup, bridgeSpan, 3.6, 4.8, 0, 15.2, 0, gantrySteelMat);
  // Crisp racing-white upper fascia cap
  addGantryBox(archGroup, bridgeSpan + 1.2, 0.85, 5.4, 0, 17.25, 0, gantryWhiteMat);
  // Continuous rally-crimson roof trim line
  addGantryBox(archGroup, bridgeSpan + 1.5, 0.38, 5.6, 0, 17.85, 0, gantryRedMat);
  // Under-bridge slim white LED light strip illuminating the finish line
  addGantryBox(archGroup, startFrame.width - 1.5, 0.18, 0.65, 0, 13.34, 0, gantryLightBarMat);

  // Diagonal steel truss members visible underneath the front/rear bridge beam
  for (let tx = -10; tx <= 10; tx += 4) {
    addGantryBox(archGroup, 0.32, 2.4, 0.32, tx, 13.8, 1.95, gantrySlateMat, 0, 0, tx % 8 === 0 ? 0.55 : -0.55);
    addGantryBox(archGroup, 0.32, 2.4, 0.32, tx, 13.8, -1.95, gantrySlateMat, 0, 0, tx % 8 === 0 ? -0.55 : 0.55);
  }

  // 5 F1-style suspended start-light pods (front & rear readable)
  for (let p = -2; p <= 2; p++) {
    const lx = p * 2.15;
    addGantryBox(archGroup, 0.92, 1.85, 0.72, lx, 12.15, 2.25, gantrySteelMat);
    addGantryBox(archGroup, 0.92, 1.85, 0.72, lx, 12.15, -2.25, gantrySteelMat);
    const lensGeom = new THREE.CylinderGeometry(0.24, 0.24, 0.12, 10);
    lensGeom.rotateX(Math.PI / 2);
    geometries.push(lensGeom);
    for (const ly of [12.55, 11.75]) {
      const lFront = new THREE.Mesh(lensGeom, gantryLedRedMat);
      lFront.position.set(lx, ly, 2.63);
      const lBack = new THREE.Mesh(lensGeom, gantryLedRedMat);
      lBack.position.set(lx, ly, -2.63);
      archGroup.add(lFront, lBack);
    }
  }

  // Checkered motorsport banner panels spanning front & back faces of the gantry
  const bannerGeom = new THREE.PlaneGeometry(startFrame.width + 1.8, 4.4);
  geometries.push(bannerGeom);
  const bannerMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.finishBanner,
    roughness: 0.42,
    metalness: 0.08,
    emissive: 0xffffff,
    emissiveMap: textures.finishBanner,
    emissiveIntensity: 0.28,
    side: THREE.DoubleSide,
  });
  materials.push(bannerMat);
  const bannerFront = new THREE.Mesh(bannerGeom, bannerMat);
  bannerFront.position.set(0, 15.2, 2.52);
  const bannerBack = new THREE.Mesh(bannerGeom, bannerMat);
  bannerBack.position.set(0, 15.2, -2.52);
  bannerBack.rotation.y = Math.PI;
  archGroup.add(bannerFront, bannerBack);

  archGroup.applyMatrix4(frameToMatrix(startFrame));
  archGroup.name = 'StartFinishGate';
  group.add(archGroup);

  // --- 6b. Flanking Modern Low-Poly Pit Grandstand Pavilions along Start Straight ---
  const buildGrandstandUnit = (): THREE.Group => {
    const unit = new THREE.Group();
    const len = 34;

    // Grounded cantilevered dark slate base slab
    addGantryBox(unit, 11.5, 2.2, len, 5.8, -1.1, 0, gantrySlateMat);
    // Steel fascia beam & rally-crimson trackside barrier wall along front edge
    addGantryBox(unit, 0.85, 1.35, len, 0.42, 0.68, 0, gantryWhiteMat);
    addGantryBox(unit, 0.92, 0.34, len + 0.1, 0.42, 1.25, 0, gantryRedMat);

    // 4 clean tiered bleacher rows stepping away from the track
    for (let r = 0; r < 4; r++) {
      const rx = 2.6 + r * 1.9;
      const ry = 0.6 + r * 1.05;
      addGantryBox(unit, 1.85, ry, len - 1.2, rx, ry * 0.5, 0, gantrySlateMat);
      // Alternating crisp white / rally-crimson spectator bench seats
      const seatMat = r % 2 === 0 ? gantryRedMat : gantryWhiteMat;
      addGantryBox(unit, 1.05, 0.28, len - 2.0, rx + 0.1, ry + 0.14, 0, seatMat);
    }

    // Sleek tinted glass VIP commentary booth perched along the upper back row
    addGantryBox(unit, 2.8, 3.2, len - 14, 9.6, 5.8, 0, gantrySteelMat);
    addGantryBox(unit, 0.22, 2.1, len - 15.6, 8.15, 6.0, 0, gantryGlassMat);
    addGantryBox(unit, 3.1, 0.38, len - 13.6, 9.6, 7.5, 0, gantryRedMat);

    // Slender angled structural steel canopy columns
    for (const pz of [-14, -4.6, 4.6, 14]) {
      addGantryBox(unit, 0.72, 10.6, 0.72, 9.8, 5.2, pz, gantrySteelMat, 0, 0, 0.08);
      addGantryBox(unit, 0.5, 6.2, 0.5, 8.2, 9.2, pz, gantrySteelMat, 0, 0, 0.92);
    }

    // Cantilevered aerodynamic white stadium roof canopy with crimson front trim
    const roof = addGantryBox(unit, 12.6, 0.62, len + 1.4, 5.4, 10.6, 0, gantryWhiteMat, 0, 0, -0.09);
    roof.name = 'GrandstandCanopy';
    addGantryBox(unit, 0.55, 0.72, len + 1.6, -0.75, 10.05, 0, gantryRedMat, 0, 0, -0.09);
    // Dark soffit underside + recessed linear light strip
    addGantryBox(unit, 11.4, 0.18, len, 5.4, 10.22, 0, gantrySteelMat, 0, 0, -0.09);
    addGantryBox(unit, 0.42, 0.14, len - 2.4, 1.2, 9.75, 0, gantryLightBarMat, 0, 0, -0.09);

    return unit;
  };

  for (const side of [-1, 1]) {
    const sf = sampleTrackAt(side < 0 ? 0.024 : 0.056);
    const sGroup = buildGrandstandUnit();
    if (side < 0) {
      sGroup.scale.x = -1; // mirror toward left side of deck
    }
    sGroup.applyMatrix4(frameToMatrix(sf));
    sGroup.position.addScaledVector(
      new THREE.Vector3(sf.binormal.x, sf.binormal.y, sf.binormal.z),
      side * (sf.width * 0.5 + 1.4)
    );
    group.add(sGroup);
  }

  // Flat kerbs are baked level into the road surface texture across the entire loop (no raised curb lip).

  // --- 6d. Glowing Energy Suspension Tethers Linking Skybridge Overpass to Central Sanctum ---
  const tetherMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    transparent: true,
    opacity: 0.68,
  });
  materials.push(tetherMat);
  const tetherAnchors: Array<{ t: number; side: number; target: THREE.Vector3 }> = [
    { t: 0.725, side: -1, target: new THREE.Vector3(-48 * WORLD_SCALE, 86 * WORLD_SCALE, -54 * WORLD_SCALE) },
    { t: 0.742, side: -1, target: new THREE.Vector3(-44 * WORLD_SCALE, 78 * WORLD_SCALE, -48 * WORLD_SCALE) },
    { t: 0.764, side: -1, target: new THREE.Vector3(-42 * WORLD_SCALE, 70 * WORLD_SCALE, -45 * WORLD_SCALE) },
  ];
  for (const ta of tetherAnchors) {
    const f = sampleTrackAt(ta.t);
    const tetherLat = ta.side * (f.width * 0.5 + 1.0);
    const rampY = getTrackRampOffsetAt(f.t);
    const startPt = new THREE.Vector3(
      f.position.x + f.binormal.x * tetherLat + f.normal.x * (rampY + 1.2),
      f.position.y + f.binormal.y * tetherLat + f.normal.y * (rampY + 1.2),
      f.position.z + f.binormal.z * tetherLat + f.normal.z * (rampY + 1.2)
    );
    const midPt = startPt.clone().lerp(ta.target, 0.5);
    midPt.y -= 7; // gentle catenary sag
    const curve = new THREE.QuadraticBezierCurve3(startPt, midPt, ta.target);
    const tubeGeom = new THREE.TubeGeometry(curve, 16, 0.42, 6, false);
    geometries.push(tubeGeom);
    const cable = new THREE.Mesh(tubeGeom, tetherMat);
    group.add(cable);
  }

  // --- 6e. Skybridge Gap Jump Launch & Landing Sleek Steel Beacons ---
  const jumpTakeoffF = sampleTrackAt(TRACK_GAP_JUMP.gapStartT);
  const jumpLandF = sampleTrackAt(TRACK_GAP_JUMP.gapEndT);
  const launchStripGeom = new THREE.BoxGeometry(jumpTakeoffF.width - 1.2, 0.45, 2.2);
  const beaconPillarGeom = new THREE.CylinderGeometry(0.42, 0.62, 7.6, 6);
  const beaconCollarGeom = new THREE.CylinderGeometry(0.68, 0.72, 0.45, 6);
  const beaconCapGeom = new THREE.OctahedronGeometry(0.95, 0);
  geometries.push(launchStripGeom, beaconPillarGeom, beaconCollarGeom, beaconCapGeom);

  const launchMat = new THREE.MeshBasicMaterial({ color: 0x38e8ff });
  const landMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  materials.push(launchMat, landMat);

  // Glowing takeoff lip bar across the ramp edge
  const takeoffBar = new THREE.Mesh(launchStripGeom, launchMat);
  takeoffBar.position.set(
    jumpTakeoffF.position.x + jumpTakeoffF.normal.x * (TRACK_GAP_JUMP.rampHeightMeters + 0.08),
    jumpTakeoffF.position.y + jumpTakeoffF.normal.y * (TRACK_GAP_JUMP.rampHeightMeters + 0.08),
    jumpTakeoffF.position.z + jumpTakeoffF.normal.z * (TRACK_GAP_JUMP.rampHeightMeters + 0.08)
  );
  takeoffBar.quaternion.setFromRotationMatrix(frameToMatrix(jumpTakeoffF));
  group.add(takeoffBar);

  // Twin sleek steel takeoff & landing beacon pylons flanking the chasm
  const jumpPylonPairs: Array<{ f: TrackFrame; mat: THREE.Material; yLift: number }> = [
    { f: jumpTakeoffF, mat: launchMat, yLift: TRACK_GAP_JUMP.rampHeightMeters },
    { f: jumpLandF, mat: landMat, yLift: 0 },
  ];
  for (const jp of jumpPylonPairs) {
    const q = new THREE.Quaternion().setFromRotationMatrix(frameToMatrix(jp.f));
    for (const side of [-1, 1]) {
      const lat = side * (jp.f.width * 0.5 + 0.85);
      const pillar = new THREE.Mesh(beaconPillarGeom, gantrySteelMat);
      pillar.position.set(
        jp.f.position.x + jp.f.binormal.x * lat + jp.f.normal.x * (jp.yLift + 3.4),
        jp.f.position.y + jp.f.binormal.y * lat + jp.f.normal.y * (jp.yLift + 3.4),
        jp.f.position.z + jp.f.binormal.z * lat + jp.f.normal.z * (jp.yLift + 3.4)
      );
      pillar.quaternion.copy(q);
      group.add(pillar);

      const collar = new THREE.Mesh(beaconCollarGeom, gantryRedMat);
      collar.position.set(
        jp.f.position.x + jp.f.binormal.x * lat + jp.f.normal.x * (jp.yLift + 0.6),
        jp.f.position.y + jp.f.binormal.y * lat + jp.f.normal.y * (jp.yLift + 0.6),
        jp.f.position.z + jp.f.binormal.z * lat + jp.f.normal.z * (jp.yLift + 0.6)
      );
      collar.quaternion.copy(q);
      group.add(collar);

      const capAnchor = new THREE.Group();
      capAnchor.position.set(
        jp.f.position.x + jp.f.binormal.x * lat + jp.f.normal.x * (jp.yLift + 8.1),
        jp.f.position.y + jp.f.binormal.y * lat + jp.f.normal.y * (jp.yLift + 8.1),
        jp.f.position.z + jp.f.binormal.z * lat + jp.f.normal.z * (jp.yLift + 8.1)
      );
      capAnchor.quaternion.copy(q);
      const cap = new THREE.Mesh(beaconCapGeom, jp.mat);
      capAnchor.add(cap);
      animatedCrystals.push(cap);
      group.add(capAnchor);
    }
  }

  // Rising glowing launch ramp chevrons painted onto [rampStartT .. gapStartT]
  const rampChevMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGlow: { value: 1.5 },
    },
    vertexShader: BOOST_PAD_VERT,
    fragmentShader: BOOST_PAD_FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  materials.push(rampChevMat);
  const rcPos: number[] = [];
  const rcUV: number[] = [];
  const rcIdx: number[] = [];
  const rcLen = 10;
  for (let i = 0; i <= rcLen; i++) {
    const v = i / rcLen;
    const f = sampleTrackAt(TRACK_GAP_JUMP.rampStartT + v * (TRACK_GAP_JUMP.gapStartT - TRACK_GAP_JUMP.rampStartT));
    const rampY = getTrackRampOffsetAt(f.t);
    const hwRamp = f.width * 0.36;
    for (let c = 0; c <= 2; c++) {
      const u = c / 2;
      const ox = (u - 0.5) * hwRamp * 2;
      rcPos.push(
        f.position.x + f.binormal.x * ox + f.normal.x * (rampY + 0.14),
        f.position.y + f.binormal.y * ox + f.normal.y * (rampY + 0.14),
        f.position.z + f.binormal.z * ox + f.normal.z * (rampY + 0.14)
      );
      rcUV.push(u, v);
    }
    if (i < rcLen) {
      const rowA = i * 3;
      const rowB = (i + 1) * 3;
      for (let c = 0; c < 2; c++) {
        rcIdx.push(rowA + c, rowA + c + 1, rowB + c, rowA + c + 1, rowB + c + 1, rowB + c);
      }
    }
  }
  const rampChevGeom = new THREE.BufferGeometry();
  rampChevGeom.setAttribute('position', new THREE.Float32BufferAttribute(rcPos, 3));
  rampChevGeom.setAttribute('uv', new THREE.Float32BufferAttribute(rcUV, 2));
  rampChevGeom.setIndex(rcIdx);
  rampChevGeom.computeBoundingSphere();
  geometries.push(rampChevGeom);
  const rampChevMesh = new THREE.Mesh(rampChevGeom, rampChevMat);
  rampChevMesh.name = 'SkyGapLaunchRamp';
  rampChevMesh.renderOrder = 3;
  group.add(rampChevMesh);

  // --- 7. Sleek Low-Poly PBR Motorsport Crystal Tunnel Arches (t = 0.562 .. 0.678) ---
  const archCrystalColors = [0x22d3ee, 0xa855f7, 0xf43f5e, 0x34d399, 0xfbbf24];
  const archGlowMats = archCrystalColors.map((hex) => {
    const m = new THREE.MeshBasicMaterial({ color: hex });
    materials.push(m);
    return m;
  });

  const archSpanX = 12.6;
  const archHeightY = 14.5;
  const archPts: THREE.Vector3[] = [];
  const archSamples = 18;
  for (let s = 0; s <= archSamples; s++) {
    const a = (s / archSamples) * Math.PI;
    archPts.push(new THREE.Vector3(Math.cos(a) * archSpanX, Math.sin(a) * archHeightY + 1.2, 0));
  }
  const archCurve = new THREE.CatmullRomCurve3(archPts);
  const ribSteelGeom = new THREE.TubeGeometry(archCurve, 18, 0.92, 6, false);
  const ribTrimCurve = new THREE.CatmullRomCurve3(
    archPts.map((p) => new THREE.Vector3(p.x * 1.055, p.y + 0.55, 0))
  );
  const ribWhiteGeom = new THREE.TubeGeometry(ribTrimCurve, 18, 0.42, 6, false);
  const ribFootGeom = new THREE.BoxGeometry(2.6, 4.4, 3.2);
  const ribCollarGeom = new THREE.BoxGeometry(2.9, 0.52, 3.5);
  const ribCrystalGeom = new THREE.OctahedronGeometry(0.95, 0);
  ribCrystalGeom.scale(0.85, 1.45, 0.85);
  geometries.push(ribSteelGeom, ribWhiteGeom, ribFootGeom, ribCollarGeom, ribCrystalGeom);

  const tunnelStart = 0.562;
  const tunnelEnd = 0.678;
  const ribCountTunnel = 14;
  for (let i = 0; i < ribCountTunnel; i++) {
    const t = tunnelStart + (i / (ribCountTunnel - 1)) * (tunnelEnd - tunnelStart);
    const f = sampleTrackAt(t);
    const rGroup = new THREE.Group();
    const sm = new THREE.Mesh(ribSteelGeom, gantrySteelMat);
    const wm = new THREE.Mesh(ribWhiteGeom, i % 2 === 0 ? gantryWhiteMat : gantryRedMat);
    rGroup.add(sm, wm);

    for (const s of [-1, 1]) {
      const foot = new THREE.Mesh(ribFootGeom, gantrySlateMat);
      foot.position.set(s * archSpanX, 0.6, 0);
      const collar = new THREE.Mesh(ribCollarGeom, gantryRedMat);
      collar.position.set(s * archSpanX, 2.55, 0);
      rGroup.add(foot, collar);
    }

    // Faceted glowing crystal nodes mounted cleanly along the inner arch rib
    for (let k = 1; k <= 5; k++) {
      const a = (k / 6) * Math.PI;
      const cx = Math.cos(a) * (archSpanX - 1.25);
      const cy = Math.sin(a) * (archHeightY - 1.15) + 1.2;
      const cMat = archGlowMats[(i + k) % archGlowMats.length];
      const gem = new THREE.Mesh(ribCrystalGeom, cMat);
      gem.position.set(cx, cy, 0);
      gem.rotation.z = a - Math.PI * 0.5;
      rGroup.add(gem);
    }

    rGroup.applyMatrix4(frameToMatrix(f));
    const archFitScale = (f.width * 0.5 + 1.55) / archSpanX;
    rGroup.scale.set(archFitScale, 1, 1);
    group.add(rGroup);
  }

  // --- 8. Sleek Tapered Low-Poly Under-Deck Thruster Anchor Pylons ---
  const pylonBodyGeom = new THREE.CylinderGeometry(4.4, 1.35, 22, 6);
  const pylonCollarGeom = new THREE.CylinderGeometry(4.9, 4.9, 1.4, 6);
  const pylonTrimGeom = new THREE.CylinderGeometry(3.3, 3.6, 0.9, 6);
  const pylonCoreGeom = new THREE.OctahedronGeometry(2.35, 0);
  pylonCoreGeom.scale(0.85, 2.2, 0.85);
  const pylonCoreMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  geometries.push(pylonBodyGeom, pylonCollarGeom, pylonTrimGeom, pylonCoreGeom);
  materials.push(pylonCoreMat);

  const pylonTValues = [0.08, 0.16, 0.24, 0.32, 0.42, 0.5, 0.71, 0.78, 0.85, 0.92];
  for (const t of pylonTValues) {
    const f = sampleTrackAt(t);
    const pGroup = new THREE.Group();
    const pm = new THREE.Mesh(pylonBodyGeom, gantrySteelMat);
    pm.position.y = -11;
    const pc = new THREE.Mesh(pylonCollarGeom, gantrySlateMat);
    pc.position.y = -0.8;
    const pt = new THREE.Mesh(pylonTrimGeom, gantryRedMat);
    pt.position.y = -8.2;
    const gmAnchor = new THREE.Group();
    gmAnchor.position.y = -25.4;
    const gm = new THREE.Mesh(pylonCoreGeom, pylonCoreMat);
    gmAnchor.add(gm);
    pGroup.add(pm, pc, pt, gmAnchor);
    pGroup.position.set(
      f.position.x - f.normal.x * (TRACK_DECK_THICKNESS + 0.2),
      f.position.y - f.normal.y * (TRACK_DECK_THICKNESS + 0.2),
      f.position.z - f.normal.z * (TRACK_DECK_THICKNESS + 0.2)
    );
    animatedCrystals.push(gm);
    group.add(pGroup);
  }

  // --- 9. Modern Low-Poly Motorsport Corner Chevron Sign Boards ---
  const createChevronBlade = (scaleXY: number, depth: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(0.84 * scaleXY, 0);
    shape.lineTo(-0.22 * scaleXY, 1.06 * scaleXY);
    shape.lineTo(-0.78 * scaleXY, 1.06 * scaleXY);
    shape.lineTo(0.14 * scaleXY, 0);
    shape.lineTo(-0.78 * scaleXY, -1.06 * scaleXY);
    shape.lineTo(-0.22 * scaleXY, -1.06 * scaleXY);
    shape.closePath();
    const geom = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 1,
      curveSegments: 1,
    });
    geom.translate(0, 0, -depth * 0.5);
    return geom;
  };
  const chevLeadBase = createChevronBlade(0.88, 0.14);
  const chevTrailBase = createChevronBlade(0.76, 0.12);
  geometries.push(chevLeadBase, chevTrailBase);

  const chevTimeUniform = { value: 0 };
  const chevGlowUniform = { value: 1.0 };
  const chevBaseColor = { value: new THREE.Color(0xef4444) };
  const chevPulseColor = { value: new THREE.Color(0xffffff) };

  const chevMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: chevTimeUniform,
      uGlow: chevGlowUniform,
      uBaseColor: chevBaseColor,
      uPulseColor: chevPulseColor,
    },
    vertexShader: `
      attribute float aPhase;
      attribute float aTip;
      varying float vPhase;
      varying float vTip;
      varying vec3 vObjNormal;
      void main() {
        vPhase = aPhase;
        vTip = aTip;
        vObjNormal = normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uGlow;
      uniform vec3 uBaseColor;
      uniform vec3 uPulseColor;
      varying float vPhase;
      varying float vTip;
      varying vec3 vObjNormal;
      void main() {
        float wave = pow(0.5 + 0.5 * sin(uTime * 5.8 - vPhase * 1.15), 2.4);
        float tipGrad = smoothstep(0.0, 1.0, vTip);
        vec3 col = mix(uBaseColor, uPulseColor, clamp(tipGrad * 0.25 + wave * 0.85, 0.0, 1.0));
        float rim = 0.85 + 0.25 * abs(dot(normalize(vObjNormal), vec3(0.0, 0.45, 0.89)));
        float energy = (0.88 + 0.62 * wave + 0.16 * tipGrad) * rim * max(0.75, uGlow * 0.88);
        gl_FragColor = vec4(col * energy, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
  chevMat.userData = { glowIntensity: chevGlowUniform };
  materials.push(chevMat);

  const chevGeoms: THREE.BufferGeometry[] = [];
  const chevPostGeoms: THREE.BufferGeometry[] = [];
  const chevBoardGeoms: THREE.BufferGeometry[] = [];
  const chevTrimGeoms: THREE.BufferGeometry[] = [];
  const chevPos = new THREE.Vector3();
  const chevDummy = new THREE.Object3D();
  const postMat4 = new THREE.Matrix4();
  const postPos = new THREE.Vector3();
  const postQuat = new THREE.Quaternion();
  const postScale = new THREE.Vector3();
  const chevDirVec = new THREE.Vector3();
  const postBaseGeom = new THREE.BoxGeometry(0.24, 1.0, 0.24);
  const footBaseGeom = new THREE.BoxGeometry(0.95, 0.48, 0.95);
  const boardBackGeom = new THREE.BoxGeometry(3.25, 2.35, 0.22);
  const boardTrimGeom = new THREE.BoxGeometry(3.32, 0.18, 0.28);
  geometries.push(postBaseGeom, footBaseGeom, boardBackGeom, boardTrimGeom);

  const stampChevronBlade = (
    src: THREE.BufferGeometry,
    matrix: THREE.Matrix4,
    phase: number,
    mirrorX: boolean
  ) => {
    const g = src.clone();
    g.applyMatrix4(matrix);
    if (mirrorX) {
      const posAttr = g.getAttribute('position') as THREE.BufferAttribute;
      const nrmAttr = g.getAttribute('normal') as THREE.BufferAttribute;
      const uvAttr = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let k = 0; k + 2 < posAttr.count; k += 3) {
        for (const attr of [posAttr, nrmAttr]) {
          const x1 = attr.getX(k + 1), y1 = attr.getY(k + 1), z1 = attr.getZ(k + 1);
          attr.setXYZ(k + 1, attr.getX(k + 2), attr.getY(k + 2), attr.getZ(k + 2));
          attr.setXYZ(k + 2, x1, y1, z1);
        }
        const u1 = uvAttr.getX(k + 1), v1 = uvAttr.getY(k + 1);
        uvAttr.setXY(k + 1, uvAttr.getX(k + 2), uvAttr.getY(k + 2));
        uvAttr.setXY(k + 2, u1, v1);
      }
      posAttr.needsUpdate = true;
      nrmAttr.needsUpdate = true;
      uvAttr.needsUpdate = true;
    }
    const vCount = src.getAttribute('position').count;
    const phases = new Float32Array(vCount);
    phases.fill(phase);
    g.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    const tips = new Float32Array(vCount);
    const localPos = src.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < vCount; k++) {
      tips[k] = Math.max(0, Math.min(1, (localPos.getX(k) + 0.78) / 1.62));
    }
    g.setAttribute('aTip', new THREE.BufferAttribute(tips, 1));
    chevGeoms.push(g);
  };

  let chevSeq = 0;
  for (let i = 0; i < SEGMENTS; i += 6) {
    const f = frames[i];
    if (Math.abs(f.curvature) < 0.0105 / WORLD_SCALE) continue;
    const outsideSign = f.curvature > 0 ? -1 : 1;

    // Raise markers higher on approaching blind crests / climbs so you read the curve before topping out
    const fAhead = frames[(i + 12) % SEGMENTS];
    const crestDrop = Math.max(0, f.tangent.y - fAhead.tangent.y);
    const climbLead = Math.max(0, f.tangent.y);
    const signHeight = 2.85 + Math.min(1.5, crestDrop * 8.5 + climbLead * 5.0);
    if (isInTrackGap(f.t)) continue;
    const latOffset = outsideSign * (f.width * 0.5 + 2.05);

    chevPos.set(
      f.position.x + f.binormal.x * latOffset + f.normal.x * signHeight,
      f.position.y + f.binormal.y * latOffset + f.normal.y * signHeight,
      f.position.z + f.binormal.z * latOffset + f.normal.z * signHeight
    );
    chevDummy.position.copy(chevPos);
    const mirrorX = outsideSign !== -1;
    chevDummy.scale.set(mirrorX ? -1 : 1, 1, 1);
    chevDummy.up.set(f.normal.x, f.normal.y, f.normal.z);
    chevDirVec.set(f.tangent.x, f.tangent.y, f.tangent.z);
    const lookTarget = chevPos.clone().addScaledVector(chevDirVec, -10);
    chevDummy.lookAt(lookTarget);
    chevDummy.updateMatrix();

    // Crisp double-chevron illuminated blades mounted flush on the front of the dark aluminum board
    const trailMat = new THREE.Matrix4().multiplyMatrices(
      chevDummy.matrix,
      new THREE.Matrix4().makeTranslation(-0.68, 0, 0.14)
    );
    const leadMat = new THREE.Matrix4().multiplyMatrices(
      chevDummy.matrix,
      new THREE.Matrix4().makeTranslation(0.62, 0, 0.16)
    );
    stampChevronBlade(chevTrailBase, trailMat, chevSeq, mirrorX);
    stampChevronBlade(chevLeadBase, leadMat, chevSeq + 0.36, mirrorX);
    chevSeq++;

    // Twin brushed-steel vertical struts + grounded slate anchor plinths
    postQuat.copy(chevDummy.quaternion);
    const postH = Math.max(1.1, signHeight - 0.55);
    for (const sx of [-0.92, 0.92]) {
      const strutOff = new THREE.Vector3(sx, 0, -0.08).applyQuaternion(postQuat);
      postPos.set(
        f.position.x + f.binormal.x * latOffset + f.normal.x * (postH * 0.5 - 0.65) + strutOff.x,
        f.position.y + f.binormal.y * latOffset + f.normal.y * (postH * 0.5 - 0.65) + strutOff.y,
        f.position.z + f.binormal.z * latOffset + f.normal.z * (postH * 0.5 - 0.65) + strutOff.z
      );
      postScale.set(1, postH, 1);
      postMat4.compose(postPos, postQuat, postScale);
      const pg = postBaseGeom.clone();
      pg.applyMatrix4(postMat4);
      chevPostGeoms.push(pg);
    }

    // Grounded concrete slate plinth centered under the twin struts
    postPos.set(
      f.position.x + f.binormal.x * latOffset + f.normal.x * -0.45,
      f.position.y + f.binormal.y * latOffset + f.normal.y * -0.45,
      f.position.z + f.binormal.z * latOffset + f.normal.z * -0.45
    );
    postScale.set(2.5, 1, 1);
    postMat4.compose(postPos, postQuat, postScale);
    const fg = footBaseGeom.clone();
    fg.applyMatrix4(postMat4);
    chevPostGeoms.push(fg);

    // Dark charcoal aluminum sign backplate
    postPos.copy(chevPos).add(new THREE.Vector3(0, 0, -0.06).applyQuaternion(postQuat));
    postScale.set(1, 1, 1);
    postMat4.compose(postPos, postQuat, postScale);
    const bk = boardBackGeom.clone();
    bk.applyMatrix4(postMat4);
    chevBoardGeoms.push(bk);

    // Crisp rally-crimson top & bottom border trims tying directly to the gantry and curbs
    for (const ty of [1.14, -1.14]) {
      postPos.copy(chevPos).add(new THREE.Vector3(0, ty, -0.04).applyQuaternion(postQuat));
      postScale.set(1, 1, 1);
      postMat4.compose(postPos, postQuat, postScale);
      const tr = boardTrimGeom.clone();
      tr.applyMatrix4(postMat4);
      chevTrimGeoms.push(tr);
    }
  }
  if (chevGeoms.length > 0) {
    const mergedChev = mergeGeometries(chevGeoms, false);
    chevGeoms.forEach((g) => g.dispose());
    if (mergedChev) {
      mergedChev.computeBoundingSphere();
      geometries.push(mergedChev);
      const chevBatch = new THREE.Mesh(mergedChev, chevMat);
      chevBatch.name = 'TrackChevronsBatch';
      group.add(chevBatch);
    }
  }
  if (chevBoardGeoms.length > 0) {
    const mergedBoards = mergeGeometries(chevBoardGeoms, false);
    chevBoardGeoms.forEach((g) => g.dispose());
    if (mergedBoards) {
      mergedBoards.computeBoundingSphere();
      geometries.push(mergedBoards);
      const boardBatch = new THREE.Mesh(mergedBoards, gantrySteelMat);
      boardBatch.name = 'TrackChevronBoardsBatch';
      group.add(boardBatch);
    }
  }
  if (chevTrimGeoms.length > 0) {
    const mergedTrims = mergeGeometries(chevTrimGeoms, false);
    chevTrimGeoms.forEach((g) => g.dispose());
    if (mergedTrims) {
      mergedTrims.computeBoundingSphere();
      geometries.push(mergedTrims);
      const trimBatch = new THREE.Mesh(mergedTrims, gantryRedMat);
      trimBatch.name = 'TrackChevronTrimsBatch';
      group.add(trimBatch);
    }
  }
  if (chevPostGeoms.length > 0) {
    const mergedPosts = mergeGeometries(chevPostGeoms, false);
    chevPostGeoms.forEach((g) => g.dispose());
    if (mergedPosts) {
      mergedPosts.computeBoundingSphere();
      geometries.push(mergedPosts);
      const postBatch = new THREE.Mesh(mergedPosts, brushedRailMat);
      postBatch.name = 'TrackChevronPostsBatch';
      group.add(postBatch);
    }
  }

  // --- 10. Animated Scrolling Boost Pad Chevron Ribbons (shared with drivePhysics BOOST_PADS) ---
  const boostPadMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uGlow: { value: 1.35 },
    },
    vertexShader: BOOST_PAD_VERT,
    fragmentShader: BOOST_PAD_FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  materials.push(boostPadMat);

  const padPos: number[] = [];
  const padUV: number[] = [];
  const padIdx: number[] = [];
  const pSegL = 10;
  const pSegW = 2;
  for (const pad of BOOST_PADS) {
    const spanT = pad.lengthMeters / meta.totalLengthMeters;
    const baseVert = padPos.length / 3;
    for (let i = 0; i <= pSegL; i++) {
      const v = i / pSegL;
      const f = sampleTrackAt(pad.t + (v - 0.5) * spanT);
      for (let c = 0; c <= pSegW; c++) {
        const u = c / pSegW;
        const ox = pad.lateralCenter + (u - 0.5) * pad.widthMeters;
        padPos.push(
          f.position.x + f.binormal.x * ox + f.normal.x * 0.11,
          f.position.y + f.binormal.y * ox + f.normal.y * 0.11,
          f.position.z + f.binormal.z * ox + f.normal.z * 0.11
        );
        padUV.push(u, v);
      }
      if (i < pSegL) {
        const rowA = baseVert + i * (pSegW + 1);
        const rowB = baseVert + (i + 1) * (pSegW + 1);
        for (let c = 0; c < pSegW; c++) {
          padIdx.push(rowA + c, rowA + c + 1, rowB + c, rowA + c + 1, rowB + c + 1, rowB + c);
        }
      }
    }
  }
  const boostPadsGeom = new THREE.BufferGeometry();
  boostPadsGeom.setAttribute('position', new THREE.Float32BufferAttribute(padPos, 3));
  boostPadsGeom.setAttribute('uv', new THREE.Float32BufferAttribute(padUV, 2));
  boostPadsGeom.setIndex(padIdx);
  boostPadsGeom.computeBoundingSphere();
  geometries.push(boostPadsGeom);
  const boostPadsMesh = new THREE.Mesh(boostPadsGeom, boostPadMat);
  boostPadsMesh.name = 'TrackBoostPads';
  boostPadsMesh.renderOrder = 3;
  group.add(boostPadsMesh);

  // Merge static track props, gantry, tunnel arches, pylons & tethers to slash ~340 draw calls down to ~35!
  const trackSkip = new Set<THREE.Object3D>([
    ...animatedCrystals,
    fasciaMesh,
    steelRailMesh,
    railsMesh,
  ]);
  group.updateMatrixWorld(true);
  const mergeTrackBatch = (name: string, mat: THREE.Material, castShadow: boolean, receiveShadow: boolean) => {
    const geoms: THREE.BufferGeometry[] = [];
    const toRemove: THREE.Mesh[] = [];
    group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || obj instanceof THREE.InstancedMesh) return;
      if (trackSkip.has(obj) || obj.material !== mat) return;
      // Avoid flipping winding on mirrored left grandstand (scale.x = -1)
      if (obj.matrixWorld.determinant() < 0) return;
      const raw = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
      raw.applyMatrix4(obj.matrixWorld);
      if (raw.getAttribute('uv')) raw.deleteAttribute('uv');
      if (raw.getAttribute('tangent')) raw.deleteAttribute('tangent');
      if (!raw.getAttribute('normal')) raw.computeVertexNormals();
      geoms.push(raw);
      toRemove.push(obj);
    });
    if (geoms.length < 2) {
      geoms.forEach((g) => g.dispose());
      return;
    }
    const merged = mergeGeometries(geoms, false);
    geoms.forEach((g) => g.dispose());
    if (!merged) return;
    merged.computeBoundingSphere();
    geometries.push(merged);
    for (const m of toRemove) m.parent?.remove(m);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    group.add(mesh);
  };
  mergeTrackBatch('TrackSteelBatch', gantrySteelMat, false, false);
  mergeTrackBatch('TrackWhiteBatch', gantryWhiteMat, false, false);
  mergeTrackBatch('TrackRedBatch', gantryRedMat, false, false);
  mergeTrackBatch('TrackSlateBatch', gantrySlateMat, false, false);
  mergeTrackBatch('TrackLedRedBatch', gantryLedRedMat, false, false);
  mergeTrackBatch('TrackLightBarBatch', gantryLightBarMat, false, false);
  mergeTrackBatch('TrackTethersBatch', tetherMat, false, false);
  archGlowMats.forEach((gm, idx) => mergeTrackBatch(`TrackTunnelGemBatch_${idx}`, gm, false, false));

  // --- 11. Rainforest Decor Overlay (cleared so blocky green ferns never clash with the dark slate road) ---
  const rainforestGroup = new THREE.Group();
  rainforestGroup.name = 'RainforestTrackDecor';
  rainforestGroup.visible = false;
  group.add(rainforestGroup);

  const applyMood = (mood: LightingMood) => {
    const isRain = mood === 'rainforest';
    rainforestGroup.visible = isRain;
    // Keep the sleek dark slate flagstone road on every mood for crisp drift-vehicle contrast
    roadMat.map = textures.roadAlbedo;
    roadMat.bumpMap = textures.roadBump;
    roadMat.roughnessMap = textures.roadRoughness;
    roadMat.bumpScale = isRain ? 0.2 : 0.16;
    roadMat.emissive.setHex(
      mood === 'starlight' ? 0x1f2e47 : mood === 'twilight' ? 0x2b2438 : mood === 'daybreak' ? 0x2d2924 : 0x1c252f
    );
    roadMat.emissiveMap = textures.roadAlbedo;
    roadMat.emissiveIntensity = mood === 'starlight' ? 0.24 : 0.16;

    deckMat.map = textures.deckSideAlbedo;
    deckMat.emissive.setHex(mood === 'starlight' ? 0x192336 : 0x18202c);
    deckMat.emissiveMap = textures.deckSideAlbedo;
    deckMat.emissiveIntensity = 0.18;
    if (mood === 'rainforest') {
      chevBaseColor.value.setHex(0xef4444);
      chevPulseColor.value.setHex(0xffffff);
      chevGlowUniform.value = 1.0;
      poleLampMat.color.setHex(0xf1f5f9);
    } else if (mood === 'daybreak') {
      chevBaseColor.value.setHex(0xf97316);
      chevPulseColor.value.setHex(0xfff7ed);
      chevGlowUniform.value = 0.88;
      poleLampMat.color.setHex(0xfff7ed);
    } else if (mood === 'starlight') {
      chevBaseColor.value.setHex(0x38bdf8);
      chevPulseColor.value.setHex(0xf0f9ff);
      chevGlowUniform.value = 1.2;
      poleLampMat.color.setHex(0xe0f2fe);
    } else {
      chevBaseColor.value.setHex(0xf43f5e);
      chevPulseColor.value.setHex(0xfef3c7);
      chevGlowUniform.value = 1.0;
      poleLampMat.color.setHex(0xfef3c7);
    }
    roadMat.needsUpdate = true;
    deckMat.needsUpdate = true;
  };

  const update = (time: number) => {
    railTimeUniform.value = time;
    chevTimeUniform.value = time;
    boostPadMat.uniforms.uTime.value = time;
    rampChevMat.uniforms.uTime.value = time * 1.4;
    for (let i = 0; i < animatedCrystals.length; i++) {
      animatedCrystals[i].position.y = Math.sin(time * 1.4 + i * 0.9) * 0.45;
    }
  };

  return {
    group,
    emissiveMaterials,
    animatedCrystals,
    applyMood,
    update,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
