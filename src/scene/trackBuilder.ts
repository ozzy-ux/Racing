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
import { VoxelGrid, meshVoxelGrid } from './voxelMesher';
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

function buildVoxelGeometry(grid: VoxelGrid, voxelSize: number, unshaded = false): THREE.BufferGeometry {
  const data = meshVoxelGrid(grid, {
    voxelSize,
    enableAO: !unshaded,
    colorJitter: unshaded ? 0 : 0.045,
    unshaded,
  });
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
  geom.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
  geom.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geom.computeBoundingSphere();
  return geom;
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
 * Creates a vibrant emissive PBR material whose glow multiplies by per-vertex color
 * instead of washing everything out to flat white.
 */
function createGlowingVoxelMaterial(initialIntensity: number): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
  });
  mat.userData.glowIntensity = { value: initialIntensity };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGlowIntensity = mat.userData.glowIntensity;
    shader.fragmentShader =
      'uniform float uGlowIntensity;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * uGlowIntensity;`
      );
  };
  return mat;
}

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

  const roadMat = new THREE.MeshLambertMaterial({
    color: 0xffffff, // Never darken mapped albedo texture
    map: textures.roadAlbedo,
    bumpMap: textures.roadBump,
    bumpScale: 0.18,
    emissive: 0xd9c3a3,
    emissiveMap: textures.roadAlbedo,
    emissiveIntensity: 0.24,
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

  const deckMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: textures.deckSideAlbedo,
    emissive: 0x9b8060,
    emissiveMap: textures.deckSideAlbedo,
    emissiveIntensity: 0.25,
  });
  materials.push(deckMat);

  const deckMesh = new THREE.Mesh(deckGeom, deckMat);
  deckMesh.name = 'TrackDeckBody';
  group.add(deckMesh);

  // --- 3. Continuous Extruded Glowing Side Energy Guardrails (animated scrolling pulses!) ---
  const railTimeUniform = { value: 0 };
  const cyanRailMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
  });
  cyanRailMat.userData.glowIntensity = { value: 0.9 };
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
        float railWave = pow(0.5 + 0.5 * sin(vRailDist * 0.42 - uTime * 6.5), 4.0);
        float railPulse = 0.62 + 0.95 * railWave;
        totalEmissiveRadiance += diffuseColor.rgb * uGlowIntensity * railPulse;`
      );
  };
  materials.push(cyanRailMat);
  emissiveMaterials.push(cyanRailMat);

  const amberRailMat = new THREE.MeshLambertMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.25,
  });
  materials.push(amberRailMat);
  emissiveMaterials.push(amberRailMat);

  const railPosArr: number[] = [];
  const railColArr: number[] = [];
  const railUvArr: number[] = [];
  const railIdxArr: number[] = [];
  const railColCyan = new THREE.Color(0xfbbf24);
  const railColCoral = new THREE.Color(0xf97316);
  const railColApex = new THREE.Color(0xff3b5c);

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

  const railHalf = 0.14;
  const railYBot = -0.22;
  const railYTop = 0.02;
  // 3-tier look-ahead edge sightlines (0 extra draw calls):
  // gold = cruise, orange = upcoming curve / blind crest (~45-100m ahead), crimson = tight hairpin apex
  const railColorFn = (f: TrackFrame, i: number) => {
    const absCurv = Math.abs(f.curvature);
    if (absCurv > 0.0165 / WORLD_SCALE) return railColApex;
    if (f.t >= TRACK_GAP_JUMP.rampStartT && f.t <= TRACK_GAP_JUMP.gapStartT) return railColApex;
    if (absCurv > 0.012 / WORLD_SCALE) return railColCoral;
    for (let look = 10; look <= 30; look += 5) {
      const fAhead = frames[(i + look) % SEGMENTS];
      const crestDrop = f.tangent.y - fAhead.tangent.y;
      if (Math.abs(fAhead.curvature) > 0.0145 / WORLD_SCALE || crestDrop > 0.075) {
        return railColCoral;
      }
    }
    return railColCyan;
  };

  for (const side of [-1, 1]) {
    // Top cap flush with flat road surface (+normal)
    addColoredQuadStrip(railPosArr, railColArr, railIdxArr, (f) => {
      const cx = side * (f.width * 0.5 + 0.08);
      return [makePt(f, cx - railHalf, railYTop), makePt(f, cx + railHalf, railYTop)];
    }, railColorFn, false, undefined, railUvArr);
    // Left face (-binormal)
    addColoredQuadStrip(railPosArr, railColArr, railIdxArr, (f) => {
      const cx = side * (f.width * 0.5 + 0.08);
      return [makePt(f, cx - railHalf, railYTop), makePt(f, cx - railHalf, railYBot)];
    }, railColorFn, true, undefined, railUvArr);
    // Right face (+binormal)
    addColoredQuadStrip(railPosArr, railColArr, railIdxArr, (f) => {
      const cx = side * (f.width * 0.5 + 0.08);
      return [makePt(f, cx + railHalf, railYBot), makePt(f, cx + railHalf, railYTop)];
    }, railColorFn, true, undefined, railUvArr);
  }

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

  // --- 4. Instanced Trackside Crystal Lanterns (clean floating deck underside, open cliff edges!) ---
  const lanternTopGeom = new THREE.BoxGeometry(1.35, 1.1, 1.35);
  geometries.push(lanternTopGeom);

  const darkStoneMat = new THREE.MeshLambertMaterial({
    color: 0x6b533b, // antique bronze lantern posts & jump beacon pylons
  });
  materials.push(darkStoneMat);

  const lampStride = 26;
  const lampCount = Math.ceil(SEGMENTS / lampStride) * 2;
  const lampPostsMesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.9, 5.2, 0.9),
    darkStoneMat,
    lampCount
  );
  geometries.push(lampPostsMesh.geometry);
  const lampHeadsMesh = new THREE.InstancedMesh(lanternTopGeom, amberRailMat, lampCount);

  const railMat4 = new THREE.Matrix4();
  const railScale = new THREE.Vector3();
  const railQuat = new THREE.Quaternion();
  const railPos = new THREE.Vector3();
  const rightV = new THREE.Vector3();
  const upV = new THREE.Vector3();
  const fwdV = new THREE.Vector3();
  const basisM = new THREE.Matrix4();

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

    if (i % lampStride === 0 && li + 1 < lampCount) {
      const tint = new THREE.Color(i % (lampStride * 2) === 0 ? 0xfbbf24 : 0xfde68a);
      for (const side of [-1, 1]) {
        const ox = side * (localHalfW + 0.42);
        railPos.set(
          f.position.x + f.binormal.x * ox + f.normal.x * (2.4 + rampY),
          f.position.y + f.binormal.y * ox + f.normal.y * (2.4 + rampY),
          f.position.z + f.binormal.z * ox + f.normal.z * (2.4 + rampY)
        );
        railMat4.compose(railPos, railQuat, new THREE.Vector3(1, 1, 1));
        lampPostsMesh.setMatrixAt(li, railMat4);

        railPos.set(
          f.position.x + f.binormal.x * ox + f.normal.x * (5.3 + rampY),
          f.position.y + f.binormal.y * ox + f.normal.y * (5.3 + rampY),
          f.position.z + f.binormal.z * ox + f.normal.z * (5.3 + rampY)
        );
        railMat4.compose(railPos, railQuat, new THREE.Vector3(1, 1, 1));
        lampHeadsMesh.setMatrixAt(li, railMat4);
        lampHeadsMesh.setColorAt(li, tint);
        li++;
      }
    }
  }
  lampPostsMesh.count = li;
  lampHeadsMesh.count = li;
  lampPostsMesh.instanceMatrix.needsUpdate = true;
  lampHeadsMesh.instanceMatrix.needsUpdate = true;
  if (lampHeadsMesh.instanceColor) lampHeadsMesh.instanceColor.needsUpdate = true;
  lampPostsMesh.computeBoundingSphere();
  lampHeadsMesh.computeBoundingSphere();
  group.add(lampPostsMesh, lampHeadsMesh);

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

  // --- 6. Grand Multi-Tier Voxel Start / Finish Citadel Arch ---
  const archGroup = new THREE.Group();
  const gateVoxelSize = 1.6;
  const gateGrid = new VoxelGrid();
  const gateGlowGrid = new VoxelGrid();

  // Build towering twin stepped citadel pillars flanking the 22m wide road with buttresses
  for (const side of [-1, 1]) {
    const px = side * 10; // ±16m from center
    for (let y = -6; y <= 18; y++) {
      const taper =
        y < -1
          ? Math.max(1, 3 + Math.floor(y * 0.35))
          : y > 15
          ? 1
          : y > 11
          ? 2
          : y <= 2
          ? 3
          : 2;
      for (let dx = -taper; dx <= taper; dx++) {
        for (let dz = -taper; dz <= taper; dz++) {
          if (Math.abs(dx) === taper && Math.abs(dz) === taper && y % 2 === 0) continue;
          const col =
            y === 1 || y === 11 || y === 15
              ? 0xba583e // terracotta frieze trim
              : y < -1
              ? 0x9e8565 // shaded travertine footing
              : y % 4 === 0
              ? 0xc9b492 // warm sandstone band
              : 0xe6d8bd; // sunlit ivory marble
          gateGrid.set(px + dx, y, dz, col);
        }
      }
      // Accent glowing gold & warm amber crystal veins on inner & front pillar faces
      if (y >= 2 && y <= 11 && y % 2 === 0) {
        const innerCol = y % 4 === 0 ? 0xfef08a : 0xfbbf24;
        gateGlowGrid.set(px - side * 2, y, 0, innerCol);
        gateGlowGrid.set(px, y, 2, y % 4 === 0 ? 0xf59e0b : 0xfbbf24);
        gateGlowGrid.set(px, y, -2, y % 4 === 0 ? 0xf59e0b : 0xfbbf24);
      }
    }
    // Outer flying buttress wing extending further outward
    for (let y = 0; y <= 11; y++) {
      const reach = Math.round(side * (12 + Math.max(0, (11 - y) * 0.25)));
      gateGrid.set(reach, y, 0, y === 11 ? 0xba583e : 0xd6c3a3);
      if (y < 7) {
        gateGrid.set(reach + side, y, 0, 0xa88f6c);
      }
    }
    // Glowing solar-gold crown finials & soft aqua sky-magic bottom anchor crystal
    for (let cy = 19; cy <= 22; cy++) {
      gateGlowGrid.set(px, cy, 0, cy >= 21 ? 0xfef08a : 0xf59e0b);
    }
    gateGlowGrid.set(px - 1, 19, 0, 0xd97706);
    gateGlowGrid.set(px + 1, 19, 0, 0xd97706);
    gateGlowGrid.set(px, -7, 0, 0x22d3ee);
    gateGlowGrid.set(px, -8, 0, 0x67e8f9);
    gateGlowGrid.set(px, -9, 0, 0xa5f3fc);
  }

  // Multi-tiered overhead marble & terracotta temple bridge span
  for (let x = -11; x <= 11; x++) {
    for (let dz = -2; dz <= 2; dz++) {
      gateGrid.set(x, 11, dz, Math.abs(dz) === 2 ? 0xba583e : 0xa88f6c);
      if (Math.abs(dz) <= 2) {
        gateGrid.set(x, 12, dz, Math.abs(dz) === 2 ? 0xe6d8bd : 0xcab796);
      }
      if (Math.abs(x) <= 8 && Math.abs(dz) <= 1) {
        gateGrid.set(x, 13, dz, 0xefe4ce);
      }
      if (Math.abs(x) <= 5 && dz === 0) {
        gateGrid.set(x, 14, 0, 0xba583e);
      }
    }
    if (x % 2 === 0 && Math.abs(x) <= 8) {
      gateGlowGrid.set(x, 10, -2, x % 4 === 0 ? 0xfef08a : 0xfbbf24);
      gateGlowGrid.set(x, 10, 2, x % 4 === 0 ? 0xfef08a : 0xfbbf24);
    }
  }
  // Central temple spire crown with glowing solar-gold crystal core
  for (let y = 14; y <= 19; y++) {
    gateGrid.set(0, y, 0, y % 2 === 0 ? 0xe6d8bd : 0xcab796);
    if (y <= 16) {
      gateGrid.set(-1, y, 0, 0xba583e);
      gateGrid.set(1, y, 0, 0xba583e);
    }
  }
  gateGlowGrid.set(0, 20, 0, 0xf59e0b);
  gateGlowGrid.set(0, 21, 0, 0xfbbf24);
  gateGlowGrid.set(0, 22, 0, 0xfef08a);

  const gateStoneGeom = buildVoxelGeometry(gateGrid, gateVoxelSize, false);
  const gateGlowGeom = buildVoxelGeometry(gateGlowGrid, gateVoxelSize, true);
  geometries.push(gateStoneGeom, gateGlowGeom);

  const voxVertexMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
  });
  const voxGlowMat = createGlowingVoxelMaterial(0.85);
  materials.push(voxVertexMat, voxGlowMat);
  emissiveMaterials.push(voxGlowMat);

  const gateMesh = new THREE.Mesh(gateStoneGeom, voxVertexMat);
  const gateGlowMesh = new THREE.Mesh(gateGlowGeom, voxGlowMat);
  archGroup.add(gateMesh, gateGlowMesh);

  // Checkered voxel banner plane spanning front & back faces of the gate
  const bannerGeom = new THREE.PlaneGeometry(startFrame.width + 2.5, 4.6);
  geometries.push(bannerGeom);
  const bannerMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: textures.finishBanner,
    emissive: 0xffffff,
    emissiveMap: textures.finishBanner,
    emissiveIntensity: 0.25,
    side: THREE.DoubleSide,
  });
  materials.push(bannerMat);
  const bannerFront = new THREE.Mesh(bannerGeom, bannerMat);
  bannerFront.position.set(0, 14.5, 3.6);
  const bannerBack = new THREE.Mesh(bannerGeom, bannerMat);
  bannerBack.position.set(0, 14.5, -2.0);
  archGroup.add(bannerFront, bannerBack);

  archGroup.applyMatrix4(frameToMatrix(startFrame));
  archGroup.name = 'StartFinishGate';
  group.add(archGroup);

  // --- 6b. Flanking Voxel Spectator / Pit Grandstand Pavilions along Start Straight ---
  const standStoneGrid = new VoxelGrid();
  const standGlowGrid = new VoxelGrid();
  // Stepped cantilevered pit deck with tiered seating, awnings, and crystal braziers
  for (let z = -10; z <= 10; z++) {
    for (let x = 0; x <= 6; x++) {
      // Base platform extending slightly under road shoulder
      standStoneGrid.set(x, -1, z, x % 2 === 0 ? 0xb69e7a : 0x9e8565);
      standStoneGrid.set(x, 0, z, 0xe6d8bd);
      // Tapered floating travertine rock support underside
      if (x >= 1 && x <= 5 && Math.abs(z) <= 8) {
        const drop = 2 + Math.round((3 - Math.abs(x - 3)) * 0.9 + (8 - Math.abs(z)) * 0.25);
        for (let y = -2; y >= -drop; y--) {
          standStoneGrid.set(x, y, z, y % 2 === 0 ? 0x8c7355 : 0xa88f6c);
        }
      }
      // Tiered marble voxel bleachers stepping upward away from track
      if (x >= 2 && x <= 5 && Math.abs(z) <= 8) {
        const seatH = x - 1;
        for (let y = 1; y <= seatH; y++) {
          standStoneGrid.set(x, y, z, y === seatH ? 0xefe4ce : 0xcab796);
        }
      }
    }
    // Terracotta overhanging temple roof awning supported on sandstone pillars
    if (Math.abs(z) <= 9) {
      for (let x = 2; x <= 6; x++) {
        standStoneGrid.set(x, 8, z, x === 2 ? 0xba583e : 0x9c4530);
      }
      if (z % 3 === 0) {
        standGlowGrid.set(2, 7, z, z % 6 === 0 ? 0xfef08a : 0xfbbf24);
      }
    }
    // Front railing golden brazier lights
    if (z % 4 === 0 && Math.abs(z) <= 8) {
      standGlowGrid.set(0, 1, z, 0xfbbf24);
    }
  }
  // Support roof pillars & bottom aqua sky-magic anchor crystal
  for (const pz of [-8, 0, 8]) {
    for (let y = 1; y <= 7; y++) {
      standStoneGrid.set(5, y, pz, 0xd6c3a3);
    }
  }
  standGlowGrid.set(3, -8, 0, 0x22d3ee);
  standGlowGrid.set(3, -9, 0, 0xa5f3fc);

  const standStoneGeom = buildVoxelGeometry(standStoneGrid, 1.5, false);
  const standGlowGeom = buildVoxelGeometry(standGlowGrid, 1.5, true);
  geometries.push(standStoneGeom, standGlowGeom);

  for (const side of [-1, 1]) {
    const sf = sampleTrackAt(side < 0 ? 0.024 : 0.056);
    const sGroup = new THREE.Group();
    const sm = new THREE.Mesh(standStoneGeom, voxVertexMat);
    sm.castShadow = true;
    sm.receiveShadow = true;
    const gm = new THREE.Mesh(standGlowGeom, voxGlowMat);
    sGroup.add(sm, gm);
    if (side < 0) {
      sGroup.scale.x = -1; // mirror toward left side of deck
    }
    sGroup.applyMatrix4(frameToMatrix(sf));
    sGroup.position.addScaledVector(
      new THREE.Vector3(sf.binormal.x, sf.binormal.y, sf.binormal.z),
      side * (sf.width * 0.5 + 1.8)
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

  // --- 6e. Skybridge Gap Jump Launch & Landing Glowing Energy Beacons ---
  const jumpTakeoffF = sampleTrackAt(TRACK_GAP_JUMP.gapStartT);
  const jumpLandF = sampleTrackAt(TRACK_GAP_JUMP.gapEndT);
  const launchStripGeom = new THREE.BoxGeometry(jumpTakeoffF.width - 1.2, 0.45, 2.2);
  const beaconPillarGeom = new THREE.BoxGeometry(1.15, 7.6, 1.15);
  const beaconCapGeom = new THREE.BoxGeometry(1.7, 1.7, 1.7);
  geometries.push(launchStripGeom, beaconPillarGeom, beaconCapGeom);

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

  // Twin takeoff & landing beacon pylons flanking the chasm so the jump reads unmistakably
  const jumpPylonPairs: Array<{ f: TrackFrame; mat: THREE.Material; yLift: number }> = [
    { f: jumpTakeoffF, mat: launchMat, yLift: TRACK_GAP_JUMP.rampHeightMeters },
    { f: jumpLandF, mat: landMat, yLift: 0 },
  ];
  for (const jp of jumpPylonPairs) {
    const q = new THREE.Quaternion().setFromRotationMatrix(frameToMatrix(jp.f));
    for (const side of [-1, 1]) {
      const lat = side * (jp.f.width * 0.5 + 0.85);
      const pillar = new THREE.Mesh(beaconPillarGeom, darkStoneMat);
      pillar.position.set(
        jp.f.position.x + jp.f.binormal.x * lat + jp.f.normal.x * (jp.yLift + 3.4),
        jp.f.position.y + jp.f.binormal.y * lat + jp.f.normal.y * (jp.yLift + 3.4),
        jp.f.position.z + jp.f.binormal.z * lat + jp.f.normal.z * (jp.yLift + 3.4)
      );
      pillar.quaternion.copy(q);
      group.add(pillar);

      const capAnchor = new THREE.Group();
      capAnchor.position.set(
        jp.f.position.x + jp.f.binormal.x * lat + jp.f.normal.x * (jp.yLift + 7.9),
        jp.f.position.y + jp.f.binormal.y * lat + jp.f.normal.y * (jp.yLift + 7.9),
        jp.f.position.z + jp.f.binormal.z * lat + jp.f.normal.z * (jp.yLift + 7.9)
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

  // --- 7. Cathedral-Scale Crystal Tunnel Arches along High Scenic Ridge (t = 0.56 .. 0.675) ---
  const archStoneGrid = new VoxelGrid();
  const archCrystalGrid = new VoxelGrid();
  const archVS = 1.45;
  const crystalColors = [0x22d3ee, 0xc084fc, 0xf43f5e, 0x34d399, 0xfbbf24];

  // Build reusable solid, continuous stepped voxel vaulted rib seated snug on road shoulders
  const archSpanX = 9.0; // ±13.05m from centerline (just outside 11m road half-width)
  const archHeightY = 11.4;
  for (let angleIdx = 0; angleIdx <= 60; angleIdx++) {
    const a = (angleIdx / 60) * Math.PI;
    const rx = Math.round(Math.cos(a) * archSpanX);
    const ry = Math.round(Math.sin(a) * archHeightY) + 2;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        // Taper top thickness slightly for a refined gothic arch profile
        if (Math.abs(dz) === 1 && ry > archHeightY && Math.abs(dx) === 1) continue;
        archStoneGrid.set(rx + dx, ry, dz, (rx + ry) % 2 === 0 ? 0xcab796 : 0xe6d8bd);
      }
    }
    if (angleIdx >= 9 && angleIdx <= 51 && angleIdx % 6 === 0) {
      const cHex = crystalColors[(angleIdx / 6) % crystalColors.length];
      const inX = Math.round(Math.cos(a) * (archSpanX - 1.6));
      const inY = Math.round(Math.sin(a) * (archHeightY - 1.6)) + 2;
      archCrystalGrid.set(inX, inY, 0, cHex);
      archCrystalGrid.set(inX, inY - 1, 0, cHex);
      if (angleIdx % 12 === 0) {
        archCrystalGrid.set(inX, inY - 2, 0, cHex);
        archCrystalGrid.set(inX + (rx > 0 ? -1 : 1), inY - 1, 0, cHex);
      }
    }
  }
  // Compact anchor base pedestals flush with deck shoulders
  for (const s of [-1, 1]) {
    for (let y = -2; y <= 3; y++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          archStoneGrid.set(Math.round(s * archSpanX) + dx, y, dz, y <= 0 ? 0x9e8565 : y === 3 ? 0xba583e : 0xd6c3a3);
        }
      }
    }
  }
  const ribStoneGeom = buildVoxelGeometry(archStoneGrid, archVS, false);
  const ribCrysGeom = buildVoxelGeometry(archCrystalGrid, archVS, true);
  geometries.push(ribStoneGeom, ribCrysGeom);

  const tunnelStart = 0.562;
  const tunnelEnd = 0.678;
  const ribCountTunnel = 14;
  for (let i = 0; i < ribCountTunnel; i++) {
    const t = tunnelStart + (i / (ribCountTunnel - 1)) * (tunnelEnd - tunnelStart);
    const f = sampleTrackAt(t);
    const rGroup = new THREE.Group();
    const sm = new THREE.Mesh(ribStoneGeom, voxVertexMat);
    sm.castShadow = true;
    sm.receiveShadow = true;
    const cm = new THREE.Mesh(ribCrysGeom, voxGlowMat);
    rGroup.add(sm, cm);
    rGroup.applyMatrix4(frameToMatrix(f));
    const archFitScale = (f.width * 0.5 + 1.45) / (archSpanX * archVS);
    rGroup.scale.set(archFitScale, 1, 1);
    group.add(rGroup);
  }

  // --- 8. Floating Under-Deck Anchor Pylons with Inverted Crystal Cores ---
  const pylonStoneGrid = new VoxelGrid();
  const pylonGlowGrid = new VoxelGrid();
  for (let y = 0; y >= -12; y--) {
    const r = y > -3 ? 2 : y > -8 ? 1 : 0;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.abs(dx) === r && Math.abs(dz) === r && r >= 2) continue;
        pylonStoneGrid.set(dx, y, dz, y % 3 === 0 ? 0xcab796 : 0x8c7355);
      }
    }
  }
  // Glowing inverted crystal thruster spike beneath each pylon
  pylonGlowGrid.set(0, -13, 0, 0x22d3ee);
  pylonGlowGrid.set(0, -14, 0, 0x67e8f9);
  pylonGlowGrid.set(0, -15, 0, 0xa5f3fc);
  pylonGlowGrid.set(1, -12, 0, 0x06b6d4);
  pylonGlowGrid.set(-1, -12, 0, 0x06b6d4);
  pylonGlowGrid.set(0, -12, 1, 0x06b6d4);
  pylonGlowGrid.set(0, -12, -1, 0x06b6d4);

  const pylonStoneGeom = buildVoxelGeometry(pylonStoneGrid, 2.0, false);
  const pylonGlowGeom = buildVoxelGeometry(pylonGlowGrid, 2.0, true);
  geometries.push(pylonStoneGeom, pylonGlowGeom);

  const pylonTValues = [0.08, 0.16, 0.24, 0.32, 0.42, 0.5, 0.71, 0.78, 0.85, 0.92];
  for (const t of pylonTValues) {
    const f = sampleTrackAt(t);
    const pGroup = new THREE.Group();
    const pm = new THREE.Mesh(pylonStoneGeom, voxVertexMat);
    const gm = new THREE.Mesh(pylonGlowGeom, voxGlowMat);
    pGroup.add(pm, gm);
    pGroup.position.set(
      f.position.x - f.normal.x * (TRACK_DECK_THICKNESS + 0.5),
      f.position.y - f.normal.y * (TRACK_DECK_THICKNESS + 0.5),
      f.position.z - f.normal.z * (TRACK_DECK_THICKNESS + 0.5)
    );
    animatedCrystals.push(gm);
    group.add(pGroup);
  }

  // --- 9. Sculpted Floating 3D Double-Chevron Corner Guides (no chunky flat boards!) ---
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
      bevelThickness: 0.055,
      bevelSize: 0.05,
      bevelSegments: 1,
      curveSegments: 1,
    });
    geom.translate(0, 0, -depth * 0.5);
    return geom;
  };
  const chevLeadBase = createChevronBlade(1.0, 0.24);
  const chevTrailBase = createChevronBlade(0.82, 0.2);
  geometries.push(chevLeadBase, chevTrailBase);

  const chevTimeUniform = { value: 0 };
  const chevGlowUniform = { value: 1.0 };
  const chevBaseColor = { value: new THREE.Color(0x00d9b8) };
  const chevPulseColor = { value: new THREE.Color(0xd9ff6b) };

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
      varying float vHeight;
      void main() {
        vPhase = aPhase;
        vTip = aTip;
        vObjNormal = normal;
        vHeight = uv.y;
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
      varying float vHeight;
      void main() {
        float wave = pow(0.5 + 0.5 * sin(uTime * 6.4 - vPhase * 1.15), 2.8);
        float tipGrad = smoothstep(0.0, 1.0, vTip);
        vec3 col = mix(uBaseColor, uPulseColor, clamp(tipGrad * 0.45 + wave * 0.72, 0.0, 1.0));
        float rim = 0.78 + 0.34 * abs(dot(normalize(vObjNormal), vec3(0.0, 0.55, 0.83)));
        float energy = (0.85 + 0.95 * wave + 0.25 * tipGrad) * rim * max(0.7, uGlow * 0.95);
        gl_FragColor = vec4(col * energy, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });
  chevMat.userData = { glowIntensity: chevGlowUniform };
  materials.push(chevMat);

  const chevGeoms: THREE.BufferGeometry[] = [];
  const chevPostGeoms: THREE.BufferGeometry[] = [];
  const chevPos = new THREE.Vector3();
  const chevDummy = new THREE.Object3D();
  const postMat4 = new THREE.Matrix4();
  const postPos = new THREE.Vector3();
  const postQuat = new THREE.Quaternion();
  const postScale = new THREE.Vector3();
  const chevDirVec = new THREE.Vector3();
  const postBaseGeom = new THREE.BoxGeometry(0.32, 1.0, 0.38);
  const footBaseGeom = new THREE.BoxGeometry(0.86, 0.38, 0.86);
  const crossBarGeom = new THREE.BoxGeometry(1.72, 0.2, 0.22);
  geometries.push(postBaseGeom, footBaseGeom, crossBarGeom);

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
    const signHeight = 2.95 + Math.min(1.65, crestDrop * 9.0 + climbLead * 5.5);
    if (isInTrackGap(f.t)) continue;
    const latOffset = outsideSign * (f.width * 0.5 + 1.95);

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

    // Trailing smaller blade & leading bold blade offset along local +X (into the curve!)
    const trailMat = new THREE.Matrix4().multiplyMatrices(
      chevDummy.matrix,
      new THREE.Matrix4().makeTranslation(-0.76, 0, 0)
    );
    const leadMat = new THREE.Matrix4().multiplyMatrices(
      chevDummy.matrix,
      new THREE.Matrix4().makeTranslation(0.62, 0, 0.08)
    );
    stampChevronBlade(chevTrailBase, trailMat, chevSeq, mirrorX);
    stampChevronBlade(chevLeadBase, leadMat, chevSeq + 0.36, mirrorX);
    chevSeq++;

    // Sleek dark obsidian pylon + flared deck foot + rear horizontal bridge bar
    const postH = Math.max(0.9, signHeight - 0.55);
    postPos.set(
      f.position.x + f.binormal.x * latOffset + f.normal.x * (postH * 0.5 - 0.72),
      f.position.y + f.binormal.y * latOffset + f.normal.y * (postH * 0.5 - 0.72),
      f.position.z + f.binormal.z * latOffset + f.normal.z * (postH * 0.5 - 0.72)
    );
    postQuat.copy(chevDummy.quaternion);
    postScale.set(1, postH, 1);
    postMat4.compose(postPos, postQuat, postScale);
    const pg = postBaseGeom.clone();
    pg.applyMatrix4(postMat4);
    chevPostGeoms.push(pg);

    // Flared anchor foot seated flush on the curb outer edge
    postPos.set(
      f.position.x + f.binormal.x * latOffset + f.normal.x * -0.45,
      f.position.y + f.binormal.y * latOffset + f.normal.y * -0.45,
      f.position.z + f.binormal.z * latOffset + f.normal.z * -0.45
    );
    postScale.set(1, 1, 1);
    postMat4.compose(postPos, postQuat, postScale);
    const fg = footBaseGeom.clone();
    fg.applyMatrix4(postMat4);
    chevPostGeoms.push(fg);

    // Rear spine bar tying the two hovering chevron blades together cleanly (positive scale avoids flipped normals)
    const barLocalOffset = new THREE.Vector3(mirrorX ? 0.12 : -0.12, 0, -0.22).applyQuaternion(postQuat);
    postPos.copy(chevPos).add(barLocalOffset);
    postScale.set(1, 1, 1);
    postMat4.compose(postPos, postQuat, postScale);
    const bg = crossBarGeom.clone();
    bg.applyMatrix4(postMat4);
    chevPostGeoms.push(bg);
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
  if (chevPostGeoms.length > 0) {
    const mergedPosts = mergeGeometries(chevPostGeoms, false);
    chevPostGeoms.forEach((g) => g.dispose());
    if (mergedPosts) {
      mergedPosts.computeBoundingSphere();
      geometries.push(mergedPosts);
      const postMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
      materials.push(postMat);
      const postBatch = new THREE.Mesh(mergedPosts, postMat);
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

  // Merge static voxel track props & tethers to collapse ~40 draw calls to 3!
  const trackSkip = new Set<THREE.Object3D>(animatedCrystals);
  group.updateMatrixWorld(true);
  const mergeTrackBatch = (name: string, mat: THREE.Material, castShadow: boolean, receiveShadow: boolean) => {
    const geoms: THREE.BufferGeometry[] = [];
    const toRemove: THREE.Mesh[] = [];
    group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || obj instanceof THREE.InstancedMesh) return;
      if (trackSkip.has(obj) || obj.material !== mat) return;
      // Avoid flipping winding on mirrored left grandstand (scale.x = -1)
      if (obj.matrixWorld.determinant() < 0) return;
      const g = obj.geometry.clone();
      g.applyMatrix4(obj.matrixWorld);
      geoms.push(g);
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
  mergeTrackBatch('TrackPropsStoneBatch', voxVertexMat, true, true);
  mergeTrackBatch('TrackPropsGlowBatch', voxGlowMat, false, false);
  mergeTrackBatch('TrackTethersBatch', tetherMat, false, false);

  // --- 11. Rainforest Decor Overlay (low roadside mossy ferns; clean underside with no hanging bars) ---
  const rainforestGroup = new THREE.Group();
  rainforestGroup.name = 'RainforestTrackDecor';
  const fernGeom = new THREE.BoxGeometry(1.85, 0.9, 1.85);
  geometries.push(fernGeom);

  const fernMat = new THREE.MeshLambertMaterial({ color: 0x3b8f50 });
  materials.push(fernMat);

  const rfStride = 10;
  const maxFernCount = Math.ceil(SEGMENTS / rfStride) * 2;
  const fernsMesh = new THREE.InstancedMesh(fernGeom, fernMat, maxFernCount);
  const rfMat4 = new THREE.Matrix4();
  const rfPos = new THREE.Vector3();
  const rfScale = new THREE.Vector3();
  const rfQuat = new THREE.Quaternion();
  const rfUp = new THREE.Vector3(0, 1, 0);
  const rfLeafTint = new THREE.Color();
  const rfPalette = [0x2c7840, 0x3b8f50, 0x226334, 0x4ca35d];
  let fi = 0;

  for (let i = 0; i < SEGMENTS; i += rfStride) {
    const f = frames[i];
    if (isInTrackGap(f.t)) continue;
    const rampY = getTrackRampOffsetAt(f.t);
    const localHalfW = f.width * 0.5;
    for (const side of [-1, 1]) {
      const hHash = Math.abs(Math.sin(i * 12.9898 + side * 78.233) * 43758.5453) % 1;
      // Low mossy fern tufts tucked tightly outside deck edge (never block road sightlines)
      const fx = localHalfW + 1.05;
      rfPos.set(
        f.position.x + f.binormal.x * (side * fx) + f.normal.x * (rampY - 0.15),
        f.position.y + f.binormal.y * (side * fx) + f.normal.y * (rampY - 0.15),
        f.position.z + f.binormal.z * (side * fx) + f.normal.z * (rampY - 0.15)
      );
      rfQuat.setFromAxisAngle(rfUp, hHash * Math.PI);
      rfScale.set(0.8 + hHash * 0.9, 0.65 + hHash * 0.8, 0.8 + hHash * 0.9);
      rfMat4.compose(rfPos, rfQuat, rfScale);
      fernsMesh.setMatrixAt(fi, rfMat4);
      rfLeafTint.setHex(rfPalette[(i * 3 + (side > 0 ? 2 : 0)) % rfPalette.length]);
      fernsMesh.setColorAt(fi, rfLeafTint);
      fi++;
    }
  }
  fernsMesh.count = fi;
  fernsMesh.instanceMatrix.needsUpdate = true;
  if (fernsMesh.instanceColor) fernsMesh.instanceColor.needsUpdate = true;
  fernsMesh.computeBoundingSphere();
  rainforestGroup.add(fernsMesh);
  rainforestGroup.visible = false;
  group.add(rainforestGroup);

  const applyMood = (mood: LightingMood) => {
    const isRain = mood === 'rainforest';
    rainforestGroup.visible = isRain;
    if (isRain) {
      roadMat.map = textures.rainforestRoadAlbedo;
      roadMat.bumpMap = textures.rainforestRoadBump;
      roadMat.bumpScale = 0.28;
      roadMat.emissive.setHex(0x3a6e64);
      roadMat.emissiveMap = textures.rainforestRoadAlbedo;
      roadMat.emissiveIntensity = 0.34;

      deckMat.map = textures.rainforestDeckSideAlbedo;
      deckMat.emissive.setHex(0x1f4034);
      deckMat.emissiveMap = textures.rainforestDeckSideAlbedo;
      deckMat.emissiveIntensity = 0.26;
    } else {
      roadMat.map = textures.roadAlbedo;
      roadMat.bumpMap = textures.roadBump;
      roadMat.bumpScale = 0.18;
      roadMat.emissive.setHex(0xd9c3a3);
      roadMat.emissiveMap = textures.roadAlbedo;
      roadMat.emissiveIntensity = 0.24;

      deckMat.map = textures.deckSideAlbedo;
      deckMat.emissive.setHex(0x9b8060);
      deckMat.emissiveMap = textures.deckSideAlbedo;
      deckMat.emissiveIntensity = 0.25;
    }
    if (mood === 'rainforest') {
      chevBaseColor.value.setHex(0x00d9b8);
      chevPulseColor.value.setHex(0xd9ff6b);
      chevGlowUniform.value = 1.08;
    } else if (mood === 'daybreak') {
      chevBaseColor.value.setHex(0xff6b35);
      chevPulseColor.value.setHex(0xfff4c2);
      chevGlowUniform.value = 0.85;
    } else if (mood === 'starlight') {
      chevBaseColor.value.setHex(0x38bdf8);
      chevPulseColor.value.setHex(0xe0f2fe);
      chevGlowUniform.value = 1.25;
    } else {
      chevBaseColor.value.setHex(0xf59e0b);
      chevPulseColor.value.setHex(0xfff1a8);
      chevGlowUniform.value = 1.0;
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
