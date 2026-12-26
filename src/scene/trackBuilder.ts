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
  TrackFrame,
  WORLD_SCALE,
  getTrackMetadata,
} from './trackMath';
import { ProceduralTextureSet } from './textures';
import { createSeededRandom } from './seededRandom';

export interface TrackBuildResult {
  group: THREE.Group;
  emissiveMaterials: THREE.MeshLambertMaterial[];
  animatedCrystals: THREE.Object3D[];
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
    // Crisp quantized forward-scrolling chevrons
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
    vec3 baseCol = vec3(0.12, 0.16, 0.22);
    vec3 goldCol = vec3(0.95, 0.78, 0.22);
    vec3 aquaCol = vec3(0.28, 0.62, 0.95);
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
 * Builds the 3.5 km floating low-poly race track: asphalt deck, concrete underside,
 * guardrails, start gantry, tunnel arches, support pylons, and corner chevrons.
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
    color: 0xffffff,
    map: textures.roadAlbedo,
    normalMap: textures.roadNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.roadRoughness,
    roughness: 1.0,
    metalness: 0.03,
  });
  materials.push(roadMat);

  const roadMesh = new THREE.Mesh(roadGeom, roadMat);
  roadMesh.name = 'TrackRoadSurface';
  group.add(roadMesh);

  // --- 2. Thick trapezoidal deck underside and retaining sides (variable width + gap cutout) ---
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
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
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
  const railColCyan = new THREE.Color(0xf4f1ea);
  const railColCoral = new THREE.Color(0xf2c138);
  const railColApex = new THREE.Color(0xe24b43);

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

  // --- 4. Instanced trackside lamp posts ---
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

  // Shared weathered timber & iron hardware materials + helpers (reused by StartFinishGate & TimberPergolaTunnel)
  const walnutMat = new THREE.MeshStandardMaterial({
    color: 0x5d3e28,
    roughness: 0.86,
    metalness: 0.03,
    flatShading: true,
  });
  const oakTimberMat = new THREE.MeshStandardMaterial({
    color: 0xa2774d,
    roughness: 0.84,
    metalness: 0.02,
    flatShading: true,
  });
  const ironBracketMat = new THREE.MeshStandardMaterial({
    color: 0x3b3532,
    roughness: 0.55,
    metalness: 0.42,
    flatShading: true,
  });
  const crimsonClothMat = new THREE.MeshStandardMaterial({
    color: 0xc93e36,
    roughness: 0.82,
    metalness: 0.02,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  const goldClothMat = new THREE.MeshStandardMaterial({
    color: 0xe8b538,
    roughness: 0.78,
    metalness: 0.04,
    flatShading: true,
    side: THREE.DoubleSide,
  });
  materials.push(walnutMat, oakTimberMat, ironBracketMat, crimsonClothMat, goldClothMat);

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const lanternGlassGeom = new THREE.BoxGeometry(0.9, 1.05, 0.9);
  const lanternCapGeom = new THREE.BoxGeometry(1.25, 0.28, 1.25);
  const lanternRodGeom = new THREE.BoxGeometry(0.14, 1.35, 0.14);
  geometries.push(unitBox, lanternGlassGeom, lanternCapGeom, lanternRodGeom);

  const addBeam = (
    parent: THREE.Object3D,
    mat: THREE.Material,
    sx: number,
    sy: number,
    sz: number,
    px: number,
    py: number,
    pz: number,
    rz = 0
  ) => {
    const mesh = new THREE.Mesh(unitBox, mat);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(px, py, pz);
    if (rz !== 0) mesh.rotation.z = rz;
    parent.add(mesh);
    return mesh;
  };

  const addStrutBetween = (
    parent: THREE.Object3D,
    mat: THREE.Material,
    a: THREE.Vector3,
    b: THREE.Vector3,
    thicknessX: number,
    thicknessZ: number,
    extraLen = 0.25
  ) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 0.05) return;
    const mesh = new THREE.Mesh(unitBox, mat);
    mesh.scale.set(thicknessX, len + extraLen, thicknessZ);
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    parent.add(mesh);
    return mesh;
  };

  /** Merges static child meshes inside a landmark group by material (skipping animated/textured exceptions). */
  const batchStaticGroupByMaterial = (root: THREE.Group, skip?: Set<THREE.Object3D>) => {
    root.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const relMat = new THREE.Matrix4();
    const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const toRemove: THREE.Mesh[] = [];

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || (skip && skip.has(obj))) return;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (!mat) return;
      const g = obj.geometry.index ? obj.geometry.toNonIndexed() : obj.geometry.clone();
      relMat.multiplyMatrices(invRoot, obj.matrixWorld);
      g.applyMatrix4(relMat);
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      if (g.getAttribute('uv')) g.deleteAttribute('uv');
      if (g.getAttribute('color')) g.deleteAttribute('color');
      let list = buckets.get(mat);
      if (!list) {
        list = [];
        buckets.set(mat, list);
      }
      list.push(g);
      toRemove.push(obj);
    });

    for (let i = 0; i < toRemove.length; i++) {
      toRemove[i].parent?.remove(toRemove[i]);
    }
    for (const [mat, parts] of buckets.entries()) {
      const merged = mergeGeometries(parts, false);
      for (let i = 0; i < parts.length; i++) parts[i].dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      geometries.push(merged);
      root.add(new THREE.Mesh(merged, mat));
    }
  };

  // --- 6. Grand Timber Festival Start / Finish Gate ---
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x2a3340,
    roughness: 0.7,
    metalness: 0.12,
    flatShading: true,
  });
  materials.push(darkMat);

  const pennantFlags: THREE.Mesh[] = [];
  {
    const archGroup = new THREE.Group();
    const gHw = startFrame.width * 0.5;
    const postX = gHw + 1.65;
    const postZ = 1.45;
    const gateEaveY = 16.0;
    const gateRidgeY = 20.1;
    const gateOverhang = 4.1;

    // Triangular low-poly pennant geometry anchored at flagpole origin (x = 0)
    const pennantShape = new THREE.Shape();
    pennantShape.moveTo(0, 0.78);
    pennantShape.lineTo(3.35, 0.12);
    pennantShape.lineTo(0, -0.78);
    pennantShape.closePath();
    const pennantGeom = new THREE.ShapeGeometry(pennantShape);
    geometries.push(pennantGeom);

    const addFlag = (px: number, py: number, pz: number, poleH: number, mat: THREE.Material, tiltZ = 0) => {
      const poleGroup = new THREE.Group();
      poleGroup.position.set(px, py, pz);
      if (tiltZ !== 0) poleGroup.rotation.z = tiltZ;
      addBeam(poleGroup, walnutMat, 0.24, poleH, 0.24, 0, poleH * 0.5, 0);
      addBeam(poleGroup, ironBracketMat, 0.44, 0.44, 0.44, 0, poleH + 0.12, 0);
      const flag = new THREE.Mesh(pennantGeom, mat);
      flag.position.set(0.12, poleH - 0.85, 0);
      poleGroup.add(flag);
      pennantFlags.push(flag);
      archGroup.add(poleGroup);
    };

    for (const side of [-1, 1]) {
      const sx = side * postX;
      // Twin-post dark-walnut gate tower (front & back posts)
      for (const zSign of [-1, 1]) {
        const sz = zSign * postZ;
        addBeam(archGroup, walnutMat, 1.55, 17.6, 1.55, sx, 7.6, sz);
        // Oak base footing plinth
        addBeam(archGroup, oakTimberMat, 2.05, 1.45, 2.05, sx, 0.3, sz);
        // Iron strap collars at base, mid-tower, and eave joint
        addBeam(archGroup, ironBracketMat, 1.74, 0.46, 1.74, sx, 1.15, sz);
        addBeam(archGroup, ironBracketMat, 1.74, 0.46, 1.74, sx, 8.6, sz);
        addBeam(archGroup, ironBracketMat, 1.78, 0.5, 1.78, sx, gateEaveY - 0.45, sz);
      }

      // Solid walnut outrigger corbel deck beam & angled under-deck hull braces supporting the tower
      addBeam(archGroup, walnutMat, 4.8, 1.3, 4.9, side * (postX - 1.35), -0.9, 0);
      for (const zSign of [-1, 1]) {
        addStrutBetween(
          archGroup,
          walnutMat,
          new THREE.Vector3(side * (gHw - 2.45), -3.9, zSign * postZ),
          new THREE.Vector3(side * (postX + 0.35), -0.35, zSign * postZ),
          1.0,
          1.15,
          0.35
        );
      }

      // Horizontal oak tie-bars & diagonal X-bracing binding front/back tower posts
      for (const ty of [4.2, 8.6, 12.6, gateEaveY - 0.25]) {
        addBeam(archGroup, oakTimberMat, 1.15, 0.68, postZ * 2 + 1.2, sx, ty, 0);
      }
      addStrutBetween(
        archGroup,
        oakTimberMat,
        new THREE.Vector3(sx, 4.2, -postZ),
        new THREE.Vector3(sx, 8.6, postZ),
        0.52,
        0.52,
        0.2
      );
      addStrutBetween(
        archGroup,
        oakTimberMat,
        new THREE.Vector3(sx, 4.2, postZ),
        new THREE.Vector3(sx, 8.6, -postZ),
        0.52,
        0.52,
        0.2
      );
      addStrutBetween(
        archGroup,
        oakTimberMat,
        new THREE.Vector3(sx, 8.6, -postZ),
        new THREE.Vector3(sx, 12.6, postZ),
        0.52,
        0.52,
        0.2
      );
      addStrutBetween(
        archGroup,
        oakTimberMat,
        new THREE.Vector3(sx, 8.6, postZ),
        new THREE.Vector3(sx, 12.6, -postZ),
        0.52,
        0.52,
        0.2
      );

      // Bold inner diagonal knee braces framing the start gantry opening
      for (const zSign of [-1, 1]) {
        addStrutBetween(
          archGroup,
          oakTimberMat,
          new THREE.Vector3(side * (postX - 0.25), 11.4, zSign * postZ),
          new THREE.Vector3(side * (postX - 4.35), gateEaveY - 0.35, zSign * postZ),
          1.0,
          1.08,
          0.3
        );
        addBeam(archGroup, ironBracketMat, 0.72, 0.72, 1.28, side * (postX - 4.05), gateEaveY - 0.3, zSign * postZ);
      }

      // Twin overhanging pitched oak rafters (front & back pairs)
      for (const zSign of [-1, 1]) {
        addStrutBetween(
          archGroup,
          oakTimberMat,
          new THREE.Vector3(side * (postX + gateOverhang), gateEaveY - 0.65, zSign * postZ),
          new THREE.Vector3(side * 0.2, gateRidgeY, zSign * postZ),
          1.15,
          1.25,
          0.55
        );
      }

      // Pitched walnut roof slab deck overhanging front/back & eaves for strong skyline silhouette
      const roofStart = new THREE.Vector3(side * (postX + gateOverhang + 0.55), gateEaveY - 0.15, 0);
      const roofEnd = new THREE.Vector3(0, gateRidgeY + 0.6, 0);
      const roofDir = new THREE.Vector3().subVectors(roofEnd, roofStart);
      const roofLen = roofDir.length();
      const roofSlab = new THREE.Mesh(unitBox, walnutMat);
      roofSlab.scale.set(roofLen + 0.45, 0.62, postZ * 2 + 2.65);
      roofSlab.position.copy(roofStart).addScaledVector(roofDir, 0.5);
      roofSlab.quaternion.setFromUnitVectors(
        new THREE.Vector3(side < 0 ? 1 : -1, 0, 0),
        roofDir.clone().normalize()
      );
      archGroup.add(roofSlab);

      // Subtle painted crimson fascia edge lip along the roof front & back
      for (const zSign of [-1, 1]) {
        const fascia = new THREE.Mesh(unitBox, crimsonClothMat);
        fascia.scale.set(roofLen + 0.5, 0.38, 0.26);
        fascia.position.copy(roofStart).addScaledVector(roofDir, 0.5);
        fascia.position.z = zSign * (postZ + 1.38);
        fascia.quaternion.copy(roofSlab.quaternion);
        archGroup.add(fascia);
      }

      // Hanging warm amber lantern tucked beneath each inner arch shoulder
      const lx = side * (postX - 2.65);
      const rod = new THREE.Mesh(lanternRodGeom, ironBracketMat);
      rod.scale.set(1.2, 1.35, 1.2);
      rod.position.set(lx, gateEaveY - 1.55, 0);
      const cap = new THREE.Mesh(lanternCapGeom, ironBracketMat);
      cap.scale.set(1.25, 1.1, 1.25);
      cap.position.set(lx, gateEaveY - 2.55, 0);
      const glass = new THREE.Mesh(lanternGlassGeom, amberRailMat);
      glass.scale.set(1.25, 1.25, 1.25);
      glass.position.set(lx, gateEaveY - 3.3, 0);
      const base = new THREE.Mesh(lanternCapGeom, ironBracketMat);
      base.scale.set(1.05, 0.85, 1.05);
      base.position.set(lx, gateEaveY - 4.05, 0);
      archGroup.add(rod, cap, glass, base);

      // Outer tower beacon lantern capping the roof corner + flanking gold pennant flag
      const eaveLantern = new THREE.Mesh(lanternGlassGeom, amberRailMat);
      eaveLantern.scale.set(0.95, 1.1, 0.95);
      eaveLantern.position.set(side * (postX + 2.35), gateEaveY - 1.2, 0);
      const eaveCap = new THREE.Mesh(lanternCapGeom, ironBracketMat);
      eaveCap.scale.set(1.0, 0.9, 1.0);
      eaveCap.position.set(side * (postX + 2.35), gateEaveY - 0.52, 0);
      archGroup.add(eaveLantern, eaveCap);

      addFlag(side * (postX + 0.15), gateEaveY + 1.05, 0, 5.8, goldClothMat, -side * 0.08);
    }

    // Twin heavy dark-walnut main cross-beams spanning front & back with protruding tails
    const tieLen = (postX + 3.2) * 2;
    for (const zSign of [-1, 1]) {
      addBeam(archGroup, walnutMat, tieLen, 1.5, 1.55, 0, gateEaveY, zSign * postZ);
    }
    // Cross-deck rafters tying front/back upper tie-beams together
    for (const rx of [-postX * 0.55, 0, postX * 0.55]) {
      addBeam(archGroup, oakTimberMat, 0.9, 0.9, postZ * 2 + 1.6, rx, gateEaveY + 0.25, 0);
    }

    // Central king-post gable truss & diagonal gable struts
    addBeam(archGroup, walnutMat, 1.3, gateRidgeY - gateEaveY + 0.4, 2.2, 0, (gateRidgeY + gateEaveY) * 0.5, 0);
    addBeam(archGroup, ironBracketMat, 1.55, 0.58, 2.45, 0, gateEaveY + 0.95, 0);
    for (const side of [-1, 1]) {
      addStrutBetween(
        archGroup,
        oakTimberMat,
        new THREE.Vector3(0, gateEaveY + 0.45, 0),
        new THREE.Vector3(side * 5.6, gateRidgeY - 1.3, 0),
        0.78,
        1.15,
        0.25
      );
    }

    // Heavy ridge crest beam & central crimson racing pennant flag on the peak
    addBeam(archGroup, walnutMat, 2.0, 1.05, postZ * 2 + 3.1, 0, gateRidgeY + 0.85, 0);
    addBeam(archGroup, crimsonClothMat, 1.15, 0.35, postZ * 2 + 3.25, 0, gateRidgeY + 1.4, 0);
    addFlag(0, gateRidgeY + 1.45, 0, 7.2, crimsonClothMat, 0);

    // Suspended checkered start/finish banner hanging cleanly beneath the main cross-beams
    const bannerW = startFrame.width + 2.4;
    const bannerH = 4.05;
    const bannerCenterY = 13.45;
    const bannerGeom = new THREE.PlaneGeometry(bannerW, bannerH);
    geometries.push(bannerGeom);
    const bannerMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      map: textures.finishBanner,
      side: THREE.DoubleSide,
    });
    materials.push(bannerMat);
    const bannerFront = new THREE.Mesh(bannerGeom, bannerMat);
    bannerFront.position.set(0, bannerCenterY, postZ + 0.42);
    const bannerBack = new THREE.Mesh(bannerGeom, bannerMat);
    bannerBack.position.set(0, bannerCenterY, -(postZ + 0.42));
    bannerBack.rotation.y = Math.PI;
    // Slim dark walnut bottom batten bar & vertical iron hanger straps
    addBeam(archGroup, walnutMat, bannerW + 0.8, 0.38, postZ * 2 + 1.05, 0, bannerCenterY - bannerH * 0.5 - 0.14, 0);
    for (const hx of [-bannerW * 0.36, -bannerW * 0.12, bannerW * 0.12, bannerW * 0.36]) {
      for (const zSign of [-1, 1]) {
        addBeam(archGroup, ironBracketMat, 0.22, 1.0, 0.18, hx, gateEaveY - 0.9, zSign * (postZ + 0.38));
      }
    }
    archGroup.add(bannerFront, bannerBack);

    archGroup.applyMatrix4(frameToMatrix(startFrame));
    archGroup.name = 'StartFinishGate';
    const skipGate = new Set<THREE.Object3D>([...pennantFlags, bannerFront, bannerBack]);
    batchStaticGroupByMaterial(archGroup, skipGate);
    group.add(archGroup);
  }

  // --- 6b. Timber viewing pavilions (grandstands) along the start straight — no cube spectators ---
  {
    const standLen = 22;
    const standHalfLen = standLen * 0.5;
    for (const side of [-1, 1]) {
      const sf = sampleTrackAt(side < 0 ? 0.024 : 0.056);
      const sHw = sf.width * 0.5;
      const sGroup = new THREE.Group();
      const sX = (localOut: number) => side * (sHw + 0.55 + localOut);

      // Heavy walnut deck platform & bolted outrigger corbels anchoring into the bridge hull
      addBeam(sGroup, walnutMat, 8.8, 1.15, standLen, sX(4.3), -0.35, 0);
      for (const cz of [-8.8, -3.0, 3.0, 8.8]) {
        addBeam(sGroup, walnutMat, 10.6, 0.95, 1.25, sX(3.0), -1.05, cz);
        addStrutBetween(
          sGroup,
          walnutMat,
          new THREE.Vector3(side * (sHw - 2.6), -4.1, cz),
          new THREE.Vector3(sX(7.5), -0.75, cz),
          0.85,
          1.05,
          0.3
        );
      }

      // 4 stepped weathered oak bleacher benches rising away from the track (with dark walnut risers)
      for (let step = 0; step < 4; step++) {
        const bx = 1.65 + step * 1.72;
        const riserH = 0.88 + step * 1.02;
        addBeam(sGroup, walnutMat, 1.78, riserH, standLen - 1.2, sX(bx), riserH * 0.5 + 0.12, 0);
        // Slightly overhanging lighter oak seat plank with subtle lip
        addBeam(sGroup, oakTimberMat, 1.48, 0.28, standLen - 0.8, sX(bx - 0.06), riserH + 0.26, 0);
      }

      // Side walnut framing walls stepping cleanly up the bleachers
      for (const endZ of [-standHalfLen + 0.45, standHalfLen - 0.45]) {
        addBeam(sGroup, walnutMat, 8.5, 0.55, 0.65, sX(4.2), 0.35, endZ);
        addStrutBetween(
          sGroup,
          oakTimberMat,
          new THREE.Vector3(sX(0.4), 1.65, endZ),
          new THREE.Vector3(sX(7.95), 5.35, endZ),
          0.55,
          0.55,
          0.2
        );
      }

      // Track-facing low walnut viewing guardrail & upright posts
      addBeam(sGroup, walnutMat, 0.42, 0.32, standLen - 0.6, sX(0.45), 1.65, 0);
      addBeam(sGroup, oakTimberMat, 0.26, 0.22, standLen - 0.8, sX(0.45), 1.0, 0);
      for (const rz of [-10.0, -5.0, 0, 5.0, 10.0]) {
        addBeam(sGroup, walnutMat, 0.46, 1.65, 0.46, sX(0.45), 0.9, rz);
      }

      // Rear slatted timber backrest / windbreak wall (spaced dark walnut & oak rails)
      for (const wy of [4.85, 5.65, 6.45]) {
        addBeam(sGroup, wy === 5.65 ? oakTimberMat : walnutMat, 0.36, 0.58, standLen - 0.8, sX(8.3), wy, 0);
      }

      // 4 sturdy rear roof posts + 2 front end eaves posts with iron collars & knee braces
      for (const pz of [-9.9, -3.3, 3.3, 9.9]) {
        addBeam(sGroup, walnutMat, 0.88, 7.6, 0.88, sX(8.0), 3.65, pz);
        addBeam(sGroup, ironBracketMat, 1.04, 0.36, 1.04, sX(8.0), 6.95, pz);
      }
      for (const pz of [-9.9, 9.9]) {
        addBeam(sGroup, walnutMat, 0.82, 8.3, 0.82, sX(1.15), 4.2, pz);
        addBeam(sGroup, ironBracketMat, 0.98, 0.36, 0.98, sX(1.15), 7.9, pz);
        addBeam(sGroup, ironBracketMat, 0.98, 0.36, 0.98, sX(1.15), 0.75, pz);
        // Inner diagonal knee braces supporting the overhanging canopy roof
        addStrutBetween(
          sGroup,
          oakTimberMat,
          new THREE.Vector3(sX(1.15), 6.3, pz),
          new THREE.Vector3(sX(3.25), 7.9, pz),
          0.52,
          0.52,
          0.2
        );
        // Rafter connecting front eave post to rear post
        addStrutBetween(
          sGroup,
          oakTimberMat,
          new THREE.Vector3(sX(0.35), 8.25, pz),
          new THREE.Vector3(sX(9.2), 7.1, pz),
          0.58,
          0.62,
          0.25
        );
        // Warm hanging amber lantern under each front corner eave
        const lx = sX(0.65);
        const lz = pz * 0.9;
        const rod = new THREE.Mesh(lanternRodGeom, ironBracketMat);
        rod.scale.set(0.85, 0.75, 0.85);
        rod.position.set(lx, 7.45, lz);
        const cap = new THREE.Mesh(lanternCapGeom, ironBracketMat);
        cap.scale.set(0.88, 0.85, 0.88);
        cap.position.set(lx, 6.85, lz);
        const glass = new THREE.Mesh(lanternGlassGeom, amberRailMat);
        glass.scale.set(0.85, 0.85, 0.85);
        glass.position.set(lx, 6.28, lz);
        sGroup.add(rod, cap, glass);
      }

      // Sloped overhanging walnut canopy roof tilted upward toward the track for open sightlines
      const roofFront = new THREE.Vector3(sX(-0.35), 8.55, 0);
      const roofBack = new THREE.Vector3(sX(9.45), 7.25, 0);
      const roofDir = new THREE.Vector3().subVectors(roofBack, roofFront);
      const roofLen = roofDir.length();
      const roofSlab = new THREE.Mesh(unitBox, walnutMat);
      roofSlab.scale.set(roofLen, 0.48, standLen + 1.4);
      roofSlab.position.copy(roofFront).addScaledVector(roofDir, 0.5);
      roofSlab.quaternion.setFromUnitVectors(
        new THREE.Vector3(side > 0 ? 1 : -1, 0, 0),
        roofDir.clone().normalize()
      );
      sGroup.add(roofSlab);

      // Subtle crimson fascia lip along the track-facing roof eave & side eaves
      const frontFascia = new THREE.Mesh(unitBox, crimsonClothMat);
      frontFascia.scale.set(0.32, 0.42, standLen + 1.55);
      frontFascia.position.copy(roofFront).add(new THREE.Vector3(0, -0.05, 0));
      frontFascia.quaternion.copy(roofSlab.quaternion);
      sGroup.add(frontFascia);
      for (const ez of [-standHalfLen - 0.72, standHalfLen + 0.72]) {
        const sideFascia = new THREE.Mesh(unitBox, crimsonClothMat);
        sideFascia.scale.set(roofLen + 0.08, 0.34, 0.24);
        sideFascia.position.copy(roofFront).addScaledVector(roofDir, 0.5);
        sideFascia.position.z = ez;
        sideFascia.quaternion.copy(roofSlab.quaternion);
        sGroup.add(sideFascia);
      }

      // Crimson & gold decorative bunting pennants strung along the front roof beam
      const bFlagW = 1.6;
      const bFlagH = 0.85;
      for (let b = 0; b < 9; b++) {
        const bz = -8.6 + b * 2.15;
        const flagMat = b % 2 === 0 ? crimsonClothMat : goldClothMat;
        const flag = new THREE.Mesh(unitBox, flagMat);
        flag.scale.set(0.14, bFlagH, bFlagW * 0.72);
        flag.position.set(sX(0.18), 7.85, bz);
        sGroup.add(flag);
      }

      sGroup.applyMatrix4(frameToMatrix(sf));
      sGroup.name = side < 0 ? 'TimberGrandstandLeft' : 'TimberGrandstandRight';
      batchStaticGroupByMaterial(sGroup);
      group.add(sGroup);
    }
  }

  // No racing kerbs: the wooden skybridge road uses longitudinal walnut edge runner beams baked flush into the road texture.

  // --- 6d. Randomly protruding rustic wood plank ends & lower walnut outrigger beams (2 draw calls) ---
  {
    const rng = createSeededRandom(9147);
    const plankBox = new THREE.BoxGeometry(1, 1, 1);
    const beamBox = new THREE.BoxGeometry(1, 1, 1);
    geometries.push(plankBox, beamBox);

    const woodOverhangMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.02,
      flatShading: true,
    });
    materials.push(woodOverhangMat);

    // Pre-allocate generous capacities; we set exact .count after populating
    const maxPlanks = SEGMENTS * 3;
    const maxBeams = Math.ceil(SEGMENTS / 2) * 2;
    const plankMesh = new THREE.InstancedMesh(plankBox, woodOverhangMat, maxPlanks);
    const beamMesh = new THREE.InstancedMesh(beamBox, woodOverhangMat, maxBeams);
    plankMesh.name = 'TrackWoodOverhangs';
    beamMesh.name = 'TrackWoodCrossBeams';

    const oakPalette = [
      new THREE.Color(0xa67a50),
      new THREE.Color(0x976d46),
      new THREE.Color(0x88613d),
      new THREE.Color(0xb28558),
      new THREE.Color(0x7c5636),
    ];
    const walnutPalette = [
      new THREE.Color(0x63432c),
      new THREE.Color(0x553925),
      new THREE.Color(0x6e4c32),
      new THREE.Color(0x4c3220),
    ];

    const instMat = new THREE.Matrix4();
    const instPos = new THREE.Vector3();
    const instQuat = new THREE.Quaternion();
    const localQuat = new THREE.Quaternion();
    const localEuler = new THREE.Euler();
    const instScale = new THREE.Vector3();
    const colorTmp = new THREE.Color();

    let pCount = 0;
    let bCount = 0;

    const placePlank = (f: TrackFrame, side: number, zJitterMeters: number, rampY: number) => {
      if (pCount >= maxPlanks) return;
      const hw = f.width * 0.5;
      // Mostly medium/short irregular overhangs, with occasional dramatic longer boards
      const roll = rng();
      const overhang =
        roll > 0.88 ? 1.45 + rng() * 0.85 : roll > 0.42 ? 0.65 + rng() * 0.85 : 0.28 + rng() * 0.42;
      const embed = 0.9; // tucked cleanly inside deck edge so nothing ever floats
      const totalLen = embed + overhang;
      const thick = 0.24 + rng() * 0.16;
      const widthZ = 0.78 + rng() * 0.78;
      // Center along local binormal so board starts inside the deck and juts outward
      const latCenter = side * (hw - embed + totalLen * 0.5);
      // Tucked right underneath the top surface & glowing edge rail so there is zero Z-fighting
      const yOffset = rampY - (0.26 + thick * 0.5 + rng() * 0.14);

      instPos.set(
        f.position.x + f.binormal.x * latCenter + f.normal.x * yOffset + f.tangent.x * zJitterMeters,
        f.position.y + f.binormal.y * latCenter + f.normal.y * yOffset + f.tangent.y * zJitterMeters,
        f.position.z + f.binormal.z * latCenter + f.normal.z * yOffset + f.tangent.z * zJitterMeters
      );

      // Base frame quaternion + tiny rustic yaw twist and outward droop
      rightV.set(f.binormal.x, f.binormal.y, f.binormal.z);
      upV.set(f.normal.x, f.normal.y, f.normal.z);
      fwdV.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
      basisM.makeBasis(rightV, upV, fwdV);
      instQuat.setFromRotationMatrix(basisM);

      const yaw = (rng() - 0.5) * 0.16;
      const droop = -side * (rng() * 0.065 + overhang * 0.014);
      localEuler.set(0, yaw, droop);
      localQuat.setFromEuler(localEuler);
      instQuat.multiply(localQuat);

      instScale.set(totalLen, thick, widthZ);
      instMat.compose(instPos, instQuat, instScale);
      plankMesh.setMatrixAt(pCount, instMat);

      colorTmp.copy(oakPalette[Math.floor(rng() * oakPalette.length)]);
      colorTmp.offsetHSL((rng() - 0.5) * 0.015, (rng() - 0.5) * 0.04, (rng() - 0.5) * 0.04);
      plankMesh.setColorAt(pCount, colorTmp);
      pCount++;
    };

    const placeCrossBeam = (f: TrackFrame, side: number, rampY: number) => {
      if (bCount >= maxBeams) return;
      const hw = f.width * 0.5;
      const overhang = 1.15 + rng() * 1.65;
      const embed = 1.9;
      const totalLen = embed + overhang;
      const thick = 0.48 + rng() * 0.22;
      const widthZ = 0.56 + rng() * 0.34;
      const latCenter = side * (hw - 0.35 - embed + totalLen * 0.5);
      const yOffset = rampY - (1.05 + rng() * 0.55);

      instPos.set(
        f.position.x + f.binormal.x * latCenter + f.normal.x * yOffset,
        f.position.y + f.binormal.y * latCenter + f.normal.y * yOffset,
        f.position.z + f.binormal.z * latCenter + f.normal.z * yOffset
      );

      rightV.set(f.binormal.x, f.binormal.y, f.binormal.z);
      upV.set(f.normal.x, f.normal.y, f.normal.z);
      fwdV.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
      basisM.makeBasis(rightV, upV, fwdV);
      instQuat.setFromRotationMatrix(basisM);

      localEuler.set(0, (rng() - 0.5) * 0.08, -side * (rng() * 0.04));
      localQuat.setFromEuler(localEuler);
      instQuat.multiply(localQuat);

      instScale.set(totalLen, thick, widthZ);
      instMat.compose(instPos, instQuat, instScale);
      beamMesh.setMatrixAt(bCount, instMat);

      colorTmp.copy(walnutPalette[Math.floor(rng() * walnutPalette.length)]);
      colorTmp.offsetHSL(0, (rng() - 0.5) * 0.03, (rng() - 0.5) * 0.03);
      beamMesh.setColorAt(bCount, colorTmp);
      bCount++;
    };

    for (let i = 0; i < SEGMENTS; i++) {
      const f = frames[i];
      // Leave clean cliff edges at the skybridge jump gap
      if (
        isInTrackGap(f.t) ||
        isInTrackGap((f.t + 0.003) % 1) ||
        isInTrackGap((f.t - 0.003 + 1) % 1)
      ) {
        continue;
      }
      const rampY = getTrackRampOffsetAt(f.t);

      for (const side of [-1, 1]) {
        const spawnRoll = rng();
        if (spawnRoll > 0.22) {
          placePlank(f, side, (rng() - 0.5) * 1.1, rampY);
        }
        // Occasional paired plank protruding beside it for an irregular, clustered rhythm
        if (spawnRoll > 0.68) {
          placePlank(f, side, (rng() > 0.5 ? 1 : -1) * (1.25 + rng() * 0.5), rampY);
        }
        // Occasional chunkier lower walnut outrigger beam sticking out underneath
        if (rng() > 0.78) {
          placeCrossBeam(f, side, rampY);
        }
      }
    }

    plankMesh.count = pCount;
    beamMesh.count = bCount;
    plankMesh.instanceMatrix.needsUpdate = true;
    beamMesh.instanceMatrix.needsUpdate = true;
    if (plankMesh.instanceColor) plankMesh.instanceColor.needsUpdate = true;
    if (beamMesh.instanceColor) beamMesh.instanceColor.needsUpdate = true;
    plankMesh.computeBoundingSphere();
    beamMesh.computeBoundingSphere();
    group.add(plankMesh, beamMesh);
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

  // --- 7. Timber trestle pergola tunnel along the high ridge ---
  {
    const tunnelStart = 0.562;
    const tunnelEnd = 0.678;
    const ribCountTunnel = 12;

    const tunnelGroup = new THREE.Group();
    tunnelGroup.name = 'TimberPergolaTunnel';

    // Anchor definitions in each rib's local frame (for connecting curved longitudinal purlins/stringers)
    const eaveY = 9.8;
    const ridgeY = 12.8;
    const roofOverhang = 2.8;
    const roofSlopeAt = (fracFromCenter: number) =>
      ridgeY - Math.abs(fracFromCenter) * (ridgeY - (eaveY - 0.35));

    // Store world-space anchor points of each rib to weave seamless pergola slats between ribs
    const purlinFracList = [0, -0.32, 0.32, -0.64, 0.64, -0.96, 0.96];
    const ribMatrices: THREE.Matrix4[] = [];
    const ribHalves: number[] = [];

    for (let i = 0; i < ribCountTunnel; i++) {
      const t = tunnelStart + (i / (ribCountTunnel - 1)) * (tunnelEnd - tunnelStart);
      const f = sampleTrackAt(t);
      const hw = f.width * 0.5;
      const half = hw + 1.45;
      const mat4 = frameToMatrix(f);
      ribMatrices.push(mat4);
      ribHalves.push(half);

      const rGroup = new THREE.Group();
      const postX = half + 0.45;

      for (const side of [-1, 1]) {
        const sx = side * postX;
        // Heavy dark-walnut main vertical post seated on its deck outrigger corbel
        addBeam(rGroup, walnutMat, 1.5, 11.1, 1.65, sx, 4.45, 0);
        // Slightly lighter oak base footing plinth
        addBeam(rGroup, oakTimberMat, 1.95, 1.35, 2.05, sx, 0.25, 0);
        // Outrigger corbel beam bolted deep into the bridge deck hull so the post is visibly supported
        addBeam(rGroup, walnutMat, 4.3, 1.15, 1.85, side * (postX - 1.35), -0.85, 0);
        // Iron strap brackets at base and upper eave joint
        addBeam(rGroup, ironBracketMat, 1.68, 0.42, 1.84, sx, 1.05, 0);
        addBeam(rGroup, ironBracketMat, 1.72, 0.48, 1.92, sx, eaveY - 0.35, 0);

        // Angled under-deck trestle brace anchored solidly into the sloped hull up to the post base
        addStrutBetween(
          rGroup,
          walnutMat,
          new THREE.Vector3(side * (hw - 2.35), -3.55, 0),
          new THREE.Vector3(side * (postX + 0.25), -0.35, 0),
          0.95,
          1.2,
          0.35
        );

        // Inner diagonal knee brace framing the wooden arch opening over the road
        addStrutBetween(
          rGroup,
          oakTimberMat,
          new THREE.Vector3(side * (postX - 0.25), 6.25, 0),
          new THREE.Vector3(side * (postX - 3.65), eaveY - 0.25, 0),
          0.92,
          1.12,
          0.25
        );
        // Iron gusset pin where knee brace meets the cross-beam
        addBeam(rGroup, ironBracketMat, 0.65, 0.65, 1.32, side * (postX - 3.35), eaveY - 0.2, 0);

        // Pitched upper oak rafter sloping gently outward past the post with rustic tail overhang
        const rafterOuter = new THREE.Vector3(side * (half + roofOverhang), eaveY - 0.35, 0);
        const rafterPeak = new THREE.Vector3(side * 0.25, ridgeY, 0);
        addStrutBetween(rGroup, oakTimberMat, rafterOuter, rafterPeak, 1.15, 1.45, 0.45);

        // Hanging warm amber lantern tucked beneath each inner knee brace (alternating pairs every rib)
        if (i % 2 === (side > 0 ? 0 : 1) || i === 0 || i === ribCountTunnel - 1) {
          const lx = side * (postX - 2.3);
          const rod = new THREE.Mesh(lanternRodGeom, ironBracketMat);
          rod.position.set(lx, eaveY - 1.15, 0);
          const cap = new THREE.Mesh(lanternCapGeom, ironBracketMat);
          cap.position.set(lx, eaveY - 1.85, 0);
          const glass = new THREE.Mesh(lanternGlassGeom, amberRailMat);
          glass.position.set(lx, eaveY - 2.45, 0);
          const base = new THREE.Mesh(lanternCapGeom, ironBracketMat);
          base.scale.set(0.85, 0.75, 0.85);
          base.position.set(lx, eaveY - 3.05, 0);
          rGroup.add(rod, cap, glass, base);
        }
      }

      // Heavy walnut main overhead tie-beam extending past both posts with rustic protruding ends
      const tieLen = (postX + 2.35) * 2;
      addBeam(rGroup, walnutMat, tieLen, 1.35, 1.65, 0, eaveY - 0.1, 0);

      // Subtle central king-post strut + iron collar tying tie-beam to gable peak
      addBeam(rGroup, walnutMat, 1.1, ridgeY - eaveY + 0.3, 1.25, 0, (ridgeY + eaveY) * 0.5 - 0.1, 0);
      addBeam(rGroup, ironBracketMat, 1.35, 0.52, 1.48, 0, eaveY + 0.65, 0);
      // Small diagonal gable braces flanking the king-post
      for (const side of [-1, 1]) {
        addStrutBetween(
          rGroup,
          oakTimberMat,
          new THREE.Vector3(0, eaveY + 0.35, 0),
          new THREE.Vector3(side * 3.8, ridgeY - 1.15, 0),
          0.62,
          0.8,
          0.18
        );
      }

      // Ridge crest cap block
      addBeam(rGroup, walnutMat, 1.6, 0.85, 1.9, 0, ridgeY + 0.25, 0);

      rGroup.applyMatrix4(mat4);
      tunnelGroup.add(rGroup);
    }

    // Weave longitudinal roof purlins & upper side stringer beams between neighboring ribs
    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    for (let i = 0; i < ribCountTunnel - 1; i++) {
      const mA = ribMatrices[i];
      const mB = ribMatrices[i + 1];
      const hA = ribHalves[i];
      const hB = ribHalves[i + 1];

      // Roof sun-slat purlins (alternating walnut ridge/eaves with lighter oak slats for crisp sunlit rhythm)
      for (const frac of purlinFracList) {
        const isMajor = frac === 0 || Math.abs(frac) > 0.9;
        const xA = frac * (hA + roofOverhang);
        const yA = roofSlopeAt(frac) + (isMajor ? 0.55 : 0.48);
        const xB = frac * (hB + roofOverhang);
        const yB = roofSlopeAt(frac) + (isMajor ? 0.55 : 0.48);
        pA.set(xA, yA, 0).applyMatrix4(mA);
        pB.set(xB, yB, 0).applyMatrix4(mB);
        addStrutBetween(
          tunnelGroup,
          isMajor ? walnutMat : oakTimberMat,
          pA,
          pB,
          isMajor ? 0.95 : 0.72,
          isMajor ? 0.85 : 0.52,
          1.2
        );
      }

      // Lower side tie-stringers connecting posts along both flanks of the trestle gallery
      for (const side of [-1, 1]) {
        pA.set(side * (hA + 0.45), 5.65, 0).applyMatrix4(mA);
        pB.set(side * (hB + 0.45), 5.65, 0).applyMatrix4(mB);
        addStrutBetween(tunnelGroup, oakTimberMat, pA, pB, 0.75, 0.75, 0.8);

        pA.set(side * (hA + 0.45), eaveY - 0.15, 0).applyMatrix4(mA);
        pB.set(side * (hB + 0.45), eaveY - 0.15, 0).applyMatrix4(mB);
        addStrutBetween(tunnelGroup, walnutMat, pA, pB, 1.05, 1.05, 1.0);
      }
    }

    batchStaticGroupByMaterial(tunnelGroup);
    group.add(tunnelGroup);
  }

  // --- 8. Low-poly under-deck support pylons ---
  const pylonGeom = new THREE.CylinderGeometry(1.1, 2.4, 16, 6);
  geometries.push(pylonGeom);
  const pylonTValues = [0.08, 0.16, 0.24, 0.32, 0.42, 0.5, 0.71, 0.78, 0.85, 0.92];
  for (const t of pylonTValues) {
    const f = sampleTrackAt(t);
    const pylon = new THREE.Mesh(pylonGeom, darkMat);
    pylon.position.set(
      f.position.x - f.normal.x * (TRACK_DECK_THICKNESS + 8.2),
      f.position.y - f.normal.y * (TRACK_DECK_THICKNESS + 8.2),
      f.position.z - f.normal.z * (TRACK_DECK_THICKNESS + 8.2)
    );
    group.add(pylon);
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
  const chevBaseColor = { value: new THREE.Color(0xe24b43) };
  const chevPulseColor = { value: new THREE.Color(0xfff4c2) };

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

  const update = (time: number) => {
    railTimeUniform.value = time;
    chevTimeUniform.value = time;
    boostPadMat.uniforms.uTime.value = time;
    rampChevMat.uniforms.uTime.value = time * 1.4;
    for (let i = 0; i < animatedCrystals.length; i++) {
      animatedCrystals[i].position.y = Math.sin(time * 1.4 + i * 0.9) * 0.45;
    }
    for (let i = 0; i < pennantFlags.length; i++) {
      pennantFlags[i].rotation.y = Math.sin(time * 2.8 + i * 1.3) * 0.24;
    }
  };

  return {
    group,
    emissiveMaterials,
    animatedCrystals,
    update,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
