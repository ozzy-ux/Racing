import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BOOST_PADS,
  sampleTrackArray,
  sampleTrackAt,
  TRACK_DECK_THICKNESS,
  TRACK_WIDTH,
  TrackFrame,
  WORLD_SCALE,
  getTrackMetadata,
} from './trackMath';
import { VoxelGrid, meshVoxelGrid } from './voxelMesher';
import { ProceduralTextureSet } from './textures';

export interface TrackBuildResult {
  group: THREE.Group;
  emissiveMaterials: THREE.MeshLambertMaterial[];
  animatedCrystals: THREE.Object3D[];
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

    // Vibrant electric cyan -> solar gold -> hot white core palette
    vec3 baseCol = vec3(0.04, 0.22, 0.42);
    vec3 cyanCol = vec3(0.18, 0.94, 1.0);
    vec3 goldCol = vec3(1.0, 0.82, 0.26);
    float pulse = 0.88 + 0.12 * sin(uTime * 6.5 - vUv.y * 10.0);

    vec3 col = mix(baseCol, cyanCol, chev * 0.95);
    col = mix(col, goldCol, chevCore * 0.85);
    col = mix(col, vec3(0.96, 0.99, 1.0), border * 0.9 + chevCore * 0.35);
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
  const halfW = TRACK_WIDTH * 0.5;
  const uvTileLength = 26; // meters per texture tile
  const totalV = meta.totalLengthMeters / uvTileLength;

  // --- 1. Top Road Surface Ribbon (subdivided across width to eliminate diagonal turn creases & UV shear) ---
  const roadPos: number[] = [];
  const roadNorm: number[] = [];
  const roadUV: number[] = [];
  const roadIdx: number[] = [];
  const cols = CROSS_SEGS + 1;

  for (let i = 0; i <= SEGMENTS; i++) {
    const f = frames[i % SEGMENTS];
    const v = (i / SEGMENTS) * totalV;

    for (let c = 0; c <= CROSS_SEGS; c++) {
      const u = c / CROSS_SEGS;
      const offset = (u - 0.5) * TRACK_WIDTH;
      roadPos.push(
        f.position.x + f.binormal.x * offset,
        f.position.y + f.binormal.y * offset,
        f.position.z + f.binormal.z * offset
      );
      roadNorm.push(f.normal.x, f.normal.y, f.normal.z);
      roadUV.push(u, v);
    }

    if (i < SEGMENTS) {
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
  geometries.push(roadGeom);

  const roadMat = new THREE.MeshLambertMaterial({
    color: 0xffffff, // Never darken mapped albedo texture
    map: textures.roadAlbedo,
    bumpMap: textures.roadBump,
    bumpScale: 0.14,
    emissive: 0x6b7c9e,
    emissiveMap: textures.roadAlbedo,
    emissiveIntensity: 0.85,
  });
  materials.push(roadMat);

  const roadMesh = new THREE.Mesh(roadGeom, roadMat);
  roadMesh.name = 'TrackRoadSurface';
  group.add(roadMesh);

  // --- 2. Thick Trapezoidal Voxel Deck Underside & Retaining Sides ---
  const underWTop = halfW + 1.4;
  const underWBot = halfW - 3.6;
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
      if (i < SEGMENTS) {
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

  const makePt = (f: TrackFrame, right: number, up: number) =>
    new THREE.Vector3(
      f.position.x + f.binormal.x * right + f.normal.x * up,
      f.position.y + f.binormal.y * right + f.normal.y * up,
      f.position.z + f.binormal.z * right + f.normal.z * up
    );

  // Outer left shoulder wall (outward normal points -binormal)
  addQuadStrip((f) => [makePt(f, -underWTop, 0.5), makePt(f, -underWBot, -dropY)], 0.5, true);
  // Flat belly (outward normal points -normal)
  addQuadStrip((f) => [makePt(f, -underWBot, -dropY), makePt(f, underWBot, -dropY)], 2.0, true);
  // Outer right shoulder wall (outward normal points +binormal)
  addQuadStrip((f) => [makePt(f, underWBot, -dropY), makePt(f, underWTop, 0.5)], 0.5, true);
  // Left shoulder cap (outward normal points +normal)
  addQuadStrip((f) => [makePt(f, -underWTop, 0.5), makePt(f, -halfW, 0.02)], 0.25, false);
  // Right shoulder cap (outward normal points +normal)
  addQuadStrip((f) => [makePt(f, halfW, 0.02), makePt(f, underWTop, 0.5)], 0.25, false);

  const deckGeom = new THREE.BufferGeometry();
  deckGeom.setAttribute('position', new THREE.Float32BufferAttribute(sidePos, 3));
  deckGeom.setAttribute('uv', new THREE.Float32BufferAttribute(sideUV, 2));
  deckGeom.setIndex(sideIdx);
  deckGeom.computeVertexNormals();
  geometries.push(deckGeom);

  const deckMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: textures.deckSideAlbedo,
    emissive: 0x455678,
    emissiveMap: textures.deckSideAlbedo,
    emissiveIntensity: 0.55,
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
  const railColCyan = new THREE.Color(0x38e8ff);
  const railColCoral = new THREE.Color(0xff7b54);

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
      if (i < SEGMENTS && (!predicate || predicate(f))) {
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

  const railHalf = 0.28;
  const railYBot = 0.56;
  const railYTop = 1.12;
  const railColorFn = (f: TrackFrame) =>
    Math.abs(f.curvature) > 0.014 / WORLD_SCALE ? railColCoral : railColCyan;

  for (const side of [-1, 1]) {
    const cx = side * (underWTop - 0.15);
    const inX = cx - railHalf;
    const outX = cx + railHalf;
    // Top cap (+normal)
    addColoredQuadStrip(railPosArr, railColArr, railIdxArr, (f) => [makePt(f, inX, railYTop), makePt(f, outX, railYTop)], railColorFn, false, undefined, railUvArr);
    // Left face (-binormal)
    addColoredQuadStrip(railPosArr, railColArr, railIdxArr, (f) => [makePt(f, inX, railYTop), makePt(f, inX, railYBot)], railColorFn, true, undefined, railUvArr);
    // Right face (+binormal)
    addColoredQuadStrip(railPosArr, railColArr, railIdxArr, (f) => [makePt(f, outX, railYBot), makePt(f, outX, railYTop)], railColorFn, true, undefined, railUvArr);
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

  // --- 4. Instanced Stepped Voxel Barrier Posts & Trackside Crystal Lanterns ---
  const postGeom = new THREE.BoxGeometry(0.95, 1.85, 0.95);
  const ribGeom = new THREE.BoxGeometry(TRACK_WIDTH - 4.4, 1.4, 1.6);
  const lanternTopGeom = new THREE.BoxGeometry(1.35, 1.1, 1.35);
  geometries.push(postGeom, ribGeom, lanternTopGeom);

  const darkStoneMat = new THREE.MeshLambertMaterial({
    color: 0x36415c,
  });
  materials.push(darkStoneMat);

  const postStride = 6;
  const postCount = Math.ceil(SEGMENTS / postStride) * 2;
  const postsMesh = new THREE.InstancedMesh(postGeom, darkStoneMat, postCount);

  const ribStride = 12;
  const ribCount = Math.ceil(SEGMENTS / ribStride);
  const ribsMesh = new THREE.InstancedMesh(ribGeom, darkStoneMat, ribCount);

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

  let pi = 0;
  let ri = 0;
  let li = 0;
  for (let i = 0; i < SEGMENTS; i++) {
    const f = frames[i];
    rightV.set(f.binormal.x, f.binormal.y, f.binormal.z);
    upV.set(f.normal.x, f.normal.y, f.normal.z);
    fwdV.set(-f.tangent.x, -f.tangent.y, -f.tangent.z);
    basisM.makeBasis(rightV, upV, fwdV);
    railQuat.setFromRotationMatrix(basisM);

    if (i % postStride === 0 && pi + 1 < postCount) {
      for (const side of [-1, 1]) {
        railPos.set(
          f.position.x + f.binormal.x * side * (underWTop - 0.15) + f.normal.x * 0.55,
          f.position.y + f.binormal.y * side * (underWTop - 0.15) + f.normal.y * 0.55,
          f.position.z + f.binormal.z * side * (underWTop - 0.15) + f.normal.z * 0.55
        );
        railScale.set(1, 1, 1);
        railMat4.compose(railPos, railQuat, railScale);
        postsMesh.setMatrixAt(pi++, railMat4);
      }
    }

    if (i % ribStride === 0 && ri < ribCount) {
      railPos.set(
        f.position.x - f.normal.x * (TRACK_DECK_THICKNESS + 0.35),
        f.position.y - f.normal.y * (TRACK_DECK_THICKNESS + 0.35),
        f.position.z - f.normal.z * (TRACK_DECK_THICKNESS + 0.35)
      );
      railScale.set(1, 1, 1);
      railMat4.compose(railPos, railQuat, railScale);
      ribsMesh.setMatrixAt(ri++, railMat4);
    }

    if (i % lampStride === 0 && li + 1 < lampCount) {
      const tint = new THREE.Color(i % (lampStride * 2) === 0 ? 0x38e8ff : 0xfbbf24);
      for (const side of [-1, 1]) {
        const ox = side * (underWTop + 0.25);
        railPos.set(
          f.position.x + f.binormal.x * ox + f.normal.x * 2.9,
          f.position.y + f.binormal.y * ox + f.normal.y * 2.9,
          f.position.z + f.binormal.z * ox + f.normal.z * 2.9
        );
        railMat4.compose(railPos, railQuat, new THREE.Vector3(1, 1, 1));
        lampPostsMesh.setMatrixAt(li, railMat4);

        railPos.set(
          f.position.x + f.binormal.x * ox + f.normal.x * 5.8,
          f.position.y + f.binormal.y * ox + f.normal.y * 5.8,
          f.position.z + f.binormal.z * ox + f.normal.z * 5.8
        );
        railMat4.compose(railPos, railQuat, new THREE.Vector3(1, 1, 1));
        lampHeadsMesh.setMatrixAt(li, railMat4);
        lampHeadsMesh.setColorAt(li, tint);
        li++;
      }
    }
  }
  postsMesh.count = pi;
  ribsMesh.count = ri;
  lampPostsMesh.count = li;
  lampHeadsMesh.count = li;
  postsMesh.instanceMatrix.needsUpdate = true;
  ribsMesh.instanceMatrix.needsUpdate = true;
  lampPostsMesh.instanceMatrix.needsUpdate = true;
  lampHeadsMesh.instanceMatrix.needsUpdate = true;
  if (lampHeadsMesh.instanceColor) lampHeadsMesh.instanceColor.needsUpdate = true;
  postsMesh.computeBoundingSphere();
  ribsMesh.computeBoundingSphere();
  lampPostsMesh.computeBoundingSphere();
  lampHeadsMesh.computeBoundingSphere();
  group.add(postsMesh, ribsMesh, lampPostsMesh, lampHeadsMesh);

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
    const f = sampleTrackAt(0.04 + (v - 0.5) * decalSpanT);
    for (let c = 0; c <= dSegW; c++) {
      const u = c / dSegW;
      const ox = (u - 0.5) * TRACK_WIDTH;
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
              ? 0x7688a6
              : y < -1
              ? 0x26314a
              : y % 4 === 0
              ? 0x4b5c7d
              : 0x364463;
          gateGrid.set(px + dx, y, dz, col);
        }
      }
      // Accent glowing crystal veins on inner & front pillar faces
      if (y >= 2 && y <= 11 && y % 2 === 0) {
        const innerCol = side < 0 ? 0x38e8ff : 0xfb7185;
        gateGlowGrid.set(px - side * 2, y, 0, innerCol);
        gateGlowGrid.set(px, y, 2, y % 4 === 0 ? 0xfbbf24 : innerCol);
        gateGlowGrid.set(px, y, -2, y % 4 === 0 ? 0xfbbf24 : innerCol);
      }
    }
    // Outer flying buttress wing extending further outward
    for (let y = 0; y <= 11; y++) {
      const reach = Math.round(side * (12 + Math.max(0, (11 - y) * 0.25)));
      gateGrid.set(reach, y, 0, 0x415273);
      if (y < 7) {
        gateGrid.set(reach + side, y, 0, 0x2f3c59);
      }
    }
    // Glowing crown crystal finials & bottom anchor crystal
    for (let cy = 19; cy <= 22; cy++) {
      gateGlowGrid.set(px, cy, 0, cy >= 21 ? 0xa5f3fc : side < 0 ? 0x22d3ee : 0xf43f5e);
    }
    gateGlowGrid.set(px - 1, 19, 0, side < 0 ? 0x0891b2 : 0xbe123c);
    gateGlowGrid.set(px + 1, 19, 0, side < 0 ? 0x0891b2 : 0xbe123c);
    gateGlowGrid.set(px, -7, 0, 0x22d3ee);
    gateGlowGrid.set(px, -8, 0, 0x67e8f9);
    gateGlowGrid.set(px, -9, 0, 0xa5f3fc);
  }

  // Multi-tiered overhead citadel bridge span
  for (let x = -11; x <= 11; x++) {
    for (let dz = -2; dz <= 2; dz++) {
      gateGrid.set(x, 11, dz, Math.abs(dz) === 2 ? 0x5c6e91 : 0x2b3652);
      if (Math.abs(dz) <= 2) {
        gateGrid.set(x, 12, dz, Math.abs(dz) === 2 ? 0x475778 : 0x3b4a6c);
      }
      if (Math.abs(x) <= 8 && Math.abs(dz) <= 1) {
        gateGrid.set(x, 13, dz, 0x56678a);
      }
      if (Math.abs(x) <= 5 && dz === 0) {
        gateGrid.set(x, 14, 0, 0x6d7fa3);
      }
    }
    if (x % 2 === 0 && Math.abs(x) <= 8) {
      gateGlowGrid.set(x, 10, -2, x % 4 === 0 ? 0x38e8ff : 0xfbbf24);
      gateGlowGrid.set(x, 10, 2, x % 4 === 0 ? 0x38e8ff : 0xfbbf24);
    }
  }
  // Central citadel spire crown with glowing amber-gold crystal core
  for (let y = 14; y <= 19; y++) {
    gateGrid.set(0, y, 0, 0x46567a);
    if (y <= 16) {
      gateGrid.set(-1, y, 0, 0x364463);
      gateGrid.set(1, y, 0, 0x364463);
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
  const bannerGeom = new THREE.PlaneGeometry(TRACK_WIDTH + 3.5, 4.6);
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
      standStoneGrid.set(x, -1, z, x % 2 === 0 ? 0x3b4868 : 0x2f3b57);
      standStoneGrid.set(x, 0, z, 0x4f6082);
      // Tapered floating rock support underside
      if (x >= 1 && x <= 5 && Math.abs(z) <= 8) {
        const drop = 2 + Math.round((3 - Math.abs(x - 3)) * 0.9 + (8 - Math.abs(z)) * 0.25);
        for (let y = -2; y >= -drop; y--) {
          standStoneGrid.set(x, y, z, y % 2 === 0 ? 0x2a344f : 0x364361);
        }
      }
      // Tiered voxel bleachers stepping upward away from track
      if (x >= 2 && x <= 5 && Math.abs(z) <= 8) {
        const seatH = x - 1;
        for (let y = 1; y <= seatH; y++) {
          standStoneGrid.set(x, y, z, y === seatH ? 0x7385a8 : 0x435170);
        }
      }
    }
    // Overhanging roof awning supported on corner pillars
    if (Math.abs(z) <= 9) {
      for (let x = 2; x <= 6; x++) {
        standStoneGrid.set(x, 8, z, x === 2 ? 0x627499 : 0x344261);
      }
      if (z % 3 === 0) {
        standGlowGrid.set(2, 7, z, z % 6 === 0 ? 0x38e8ff : 0xfbbf24);
      }
    }
    // Front railing accent lights
    if (z % 4 === 0 && Math.abs(z) <= 8) {
      standGlowGrid.set(0, 1, z, 0x22d3ee);
    }
  }
  // Support roof pillars & bottom anchor crystal
  for (const pz of [-8, 0, 8]) {
    for (let y = 1; y <= 7; y++) {
      standStoneGrid.set(5, y, pz, 0x526487);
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
      side * (halfW + 1.8)
    );
    group.add(sGroup);
  }

  // --- 6c. Continuous Beveled Raised Curb Strips (zero floating/overlapping blocks!) ---
  const curbPosArr: number[] = [];
  const curbColArr: number[] = [];
  const curbIdxArr: number[] = [];
  const curbColWhite = new THREE.Color(0xf1f5f9);
  const curbColCoral = new THREE.Color(0xf9735e);
  const curbColorFn = (_f: TrackFrame, i: number) => (Math.floor(i / 2) % 2 === 0 ? curbColWhite : curbColCoral);
  const curbPred = (f: TrackFrame) => Math.abs(f.curvature) > 0.011 / WORLD_SCALE;

  for (const side of [-1, 1]) {
    const innerX = side * (halfW - 1.0);
    const outerX = side * (halfW + 0.04);
    const xMin = Math.min(innerX, outerX);
    const xMax = Math.max(innerX, outerX);
    // Flat raised curb top
    addColoredQuadStrip(curbPosArr, curbColArr, curbIdxArr, (f) => [makePt(f, xMin, 0.24), makePt(f, xMax, 0.24)], curbColorFn, false, curbPred);
    // Inner bevel facing track center
    addColoredQuadStrip(
      curbPosArr,
      curbColArr,
      curbIdxArr,
      (f) => [makePt(f, innerX, side < 0 ? 0.24 : 0.01), makePt(f, innerX, side < 0 ? 0.01 : 0.24)],
      curbColorFn,
      true,
      curbPred
    );
  }
  const curbRibbonGeom = new THREE.BufferGeometry();
  curbRibbonGeom.setAttribute('position', new THREE.Float32BufferAttribute(curbPosArr, 3));
  curbRibbonGeom.setAttribute('color', new THREE.Float32BufferAttribute(curbColArr, 3));
  curbRibbonGeom.setIndex(curbIdxArr);
  curbRibbonGeom.computeVertexNormals();
  geometries.push(curbRibbonGeom);
  const curbMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
  });
  materials.push(curbMat);
  if (curbIdxArr.length > 0) {
    const curbsMesh = new THREE.Mesh(curbRibbonGeom, curbMat);
    curbsMesh.name = 'TrackCornerCurbs';
    group.add(curbsMesh);
  }

  // --- 6d. Glowing Energy Suspension Tethers Linking Skybridge Overpass to Central Sanctum ---
  const tetherMat = new THREE.MeshBasicMaterial({
    color: 0x38e8ff,
    transparent: true,
    opacity: 0.72,
  });
  materials.push(tetherMat);
  const tetherAnchors: Array<{ t: number; side: number; target: THREE.Vector3 }> = [
    { t: 0.725, side: -1, target: new THREE.Vector3(-48 * WORLD_SCALE, 86 * WORLD_SCALE, -54 * WORLD_SCALE) },
    { t: 0.745, side: -1, target: new THREE.Vector3(-44 * WORLD_SCALE, 78 * WORLD_SCALE, -48 * WORLD_SCALE) },
    { t: 0.768, side: -1, target: new THREE.Vector3(-42 * WORLD_SCALE, 70 * WORLD_SCALE, -45 * WORLD_SCALE) },
  ];
  for (const ta of tetherAnchors) {
    const f = sampleTrackAt(ta.t);
    const startPt = new THREE.Vector3(
      f.position.x + f.binormal.x * ta.side * (halfW + 1.0),
      f.position.y + f.binormal.y * ta.side * (halfW + 1.0) + 1.2,
      f.position.z + f.binormal.z * ta.side * (halfW + 1.0)
    );
    const midPt = startPt.clone().lerp(ta.target, 0.5);
    midPt.y -= 7; // gentle catenary sag
    const curve = new THREE.QuadraticBezierCurve3(startPt, midPt, ta.target);
    const tubeGeom = new THREE.TubeGeometry(curve, 16, 0.42, 6, false);
    geometries.push(tubeGeom);
    const cable = new THREE.Mesh(tubeGeom, tetherMat);
    group.add(cable);
  }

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
        archStoneGrid.set(rx + dx, ry, dz, (rx + ry) % 2 === 0 ? 0x354461 : 0x4b5d82);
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
          archStoneGrid.set(Math.round(s * archSpanX) + dx, y, dz, y <= 0 ? 0x2a344c : 0x405173);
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
        pylonStoneGrid.set(dx, y, dz, y % 3 === 0 ? 0x4b5b7a : 0x28334d);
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

  // --- 9. Curved Hairpin Chevron Billboards (with sequential chasing pulse shader!) ---
  const chevGeom = new THREE.BoxGeometry(5.6, 2.9, 0.65);
  geometries.push(chevGeom);
  const chevTimeUniform = { value: 0 };
  const chevMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    map: textures.chevronSign,
    emissive: 0xffffff,
    emissiveMap: textures.chevronSign,
    emissiveIntensity: 0.45,
  });
  chevMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = chevTimeUniform;
    shader.vertexShader =
      'attribute float aPhase;\nvarying float vChevPhase;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vChevPhase = aPhase;`
      );
    shader.fragmentShader =
      'uniform float uTime;\nvarying float vChevPhase;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        float chase = pow(0.5 + 0.5 * sin(uTime * 7.2 - vChevPhase * 0.9), 3.0);
        totalEmissiveRadiance *= (0.45 + 1.55 * chase);`
      );
  };
  materials.push(chevMat);
  emissiveMaterials.push(chevMat);

  const chevGeoms: THREE.BufferGeometry[] = [];
  const chevPos = new THREE.Vector3();
  const chevDummy = new THREE.Object3D();
  let chevSeq = 0;
  for (let i = 0; i < SEGMENTS; i += 8) {
    const f = frames[i];
    if (Math.abs(f.curvature) < 0.015 / WORLD_SCALE) continue;
    const outsideSign = f.curvature > 0 ? -1 : 1;
    chevPos.set(
      f.position.x + f.binormal.x * outsideSign * (underWTop + 2.2) + f.normal.x * 3.1,
      f.position.y + f.binormal.y * outsideSign * (underWTop + 2.2) + f.normal.y * 3.1,
      f.position.z + f.binormal.z * outsideSign * (underWTop + 2.2) + f.normal.z * 3.1
    );
    chevDummy.position.copy(chevPos);
    chevDummy.scale.set(outsideSign === -1 ? 1 : -1, 1, 1);
    chevDummy.up.set(f.normal.x, f.normal.y, f.normal.z);
    const lookTarget = chevPos.clone().sub(new THREE.Vector3(f.tangent.x, f.tangent.y, f.tangent.z).multiplyScalar(10));
    chevDummy.lookAt(lookTarget);
    chevDummy.updateMatrix();

    const g = chevGeom.clone();
    g.applyMatrix4(chevDummy.matrix);
    // Keep winding outward if mirrored on left/right corners
    if (outsideSign !== -1 && g.index) {
      const idx = g.index.array as Uint16Array | Uint32Array;
      for (let k = 0; k < idx.length; k += 3) {
        const tmp = idx[k + 1];
        idx[k + 1] = idx[k + 2];
        idx[k + 2] = tmp;
      }
      g.computeVertexNormals();
    }
    const vCount = g.getAttribute('position').count;
    const phases = new Float32Array(vCount);
    phases.fill(chevSeq++);
    g.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    chevGeoms.push(g);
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

  const update = (time: number) => {
    railTimeUniform.value = time;
    chevTimeUniform.value = time;
    boostPadMat.uniforms.uTime.value = time;
    for (let i = 0; i < animatedCrystals.length; i++) {
      animatedCrystals[i].position.y = Math.sin(time * 1.4 + i * 0.9) * 0.45;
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
