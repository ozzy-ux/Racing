import * as THREE from 'three';
import {
  BOOST_PADS,
  getTrackMetadata,
  sampleTrackArray,
  sampleTrackAt,
  TRACK_DECK_THICKNESS,
  TRACK_WIDTH,
  type TrackFrame,
  WORLD_SCALE,
} from '../scene/trackMath';
import type { ProceduralTextureSet } from '../scene/textures';
import type { TrackBuildResult } from '../scene/trackBuilder';

function frameToMatrix(frame: TrackFrame, out = new THREE.Matrix4()): THREE.Matrix4 {
  const right = new THREE.Vector3(frame.binormal.x, frame.binormal.y, frame.binormal.z);
  const up = new THREE.Vector3(frame.normal.x, frame.normal.y, frame.normal.z);
  const back = new THREE.Vector3(-frame.tangent.x, -frame.tangent.y, -frame.tangent.z);
  out.makeBasis(right, up, back);
  out.setPosition(frame.position.x, frame.position.y, frame.position.z);
  return out;
}

function makePt(f: TrackFrame, right: number, up: number) {
  return new THREE.Vector3(
    f.position.x + f.binormal.x * right + f.normal.x * up,
    f.position.y + f.binormal.y * right + f.normal.y * up,
    f.position.z + f.binormal.z * right + f.normal.z * up
  );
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
  varying vec2 vUv;
  void main() {
    float scroll = fract(vUv.y * 4.0 - uTime * 2.4);
    float chev = smoothstep(0.15, 0.35, scroll) * (1.0 - smoothstep(0.55, 0.75, scroll));
    vec3 col = mix(vec3(0.15, 0.55, 0.95), vec3(1.0, 0.86, 0.25), chev);
    float alpha = 0.55 + chev * 0.35;
    gl_FragColor = vec4(col, alpha);
  }
`;

/** Smooth cartoon track for the separate style preview. Same spline as the voxel original. */
export function buildSmoothRaceTrack(textures: ProceduralTextureSet): TrackBuildResult {
  const group = new THREE.Group();
  group.name = 'SmoothRaceTrack';
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const emissiveMaterials: THREE.MeshLambertMaterial[] = [];
  const animatedCrystals: THREE.Object3D[] = [];

  const meta = getTrackMetadata();
  const SEGMENTS = 1080;
  const CROSS_SEGS = 8;
  const frames = sampleTrackArray(SEGMENTS);
  const halfW = TRACK_WIDTH * 0.5;
  const totalV = meta.totalLengthMeters / 22;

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
        roadIdx.push(a, b, d0, b, d1, d0);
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
    color: 0xffffff,
    map: textures.roadAlbedo,
    bumpMap: textures.roadBump,
    bumpScale: 0.08,
  });
  materials.push(roadMat);
  const roadMesh = new THREE.Mesh(roadGeom, roadMat);
  roadMesh.receiveShadow = true;
  roadMesh.name = 'SmoothTrackRoad';
  group.add(roadMesh);

  const underWTop = halfW;
  const underWBot = halfW - 2.4;
  const dropY = TRACK_DECK_THICKNESS;
  const sidePos: number[] = [];
  const sideUV: number[] = [];
  const sideIdx: number[] = [];

  const addQuadStrip = (
    samplePair: (f: TrackFrame) => [THREE.Vector3, THREE.Vector3],
    flipWinding: boolean
  ) => {
    const startVert = sidePos.length / 3;
    for (let i = 0; i <= SEGMENTS; i++) {
      const f = frames[i % SEGMENTS];
      const [a, b] = samplePair(f);
      sidePos.push(a.x, a.y, a.z, b.x, b.y, b.z);
      const v = (i / SEGMENTS) * (meta.totalLengthMeters / 16);
      sideUV.push(0, v, 1, v);
      if (i < SEGMENTS) {
        const i0 = startVert + i * 2;
        if (flipWinding) sideIdx.push(i0, i0 + 2, i0 + 1, i0 + 1, i0 + 2, i0 + 3);
        else sideIdx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
      }
    }
  };

  addQuadStrip((f) => [makePt(f, -underWTop, 0), makePt(f, -underWBot, -dropY)], true);
  addQuadStrip((f) => [makePt(f, -underWBot, -dropY), makePt(f, underWBot, -dropY)], true);
  addQuadStrip((f) => [makePt(f, underWBot, -dropY), makePt(f, underWTop, 0)], true);

  const deckGeom = new THREE.BufferGeometry();
  deckGeom.setAttribute('position', new THREE.Float32BufferAttribute(sidePos, 3));
  deckGeom.setAttribute('uv', new THREE.Float32BufferAttribute(sideUV, 2));
  deckGeom.setIndex(sideIdx);
  deckGeom.computeVertexNormals();
  geometries.push(deckGeom);
  const deckMat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: textures.deckSideAlbedo });
  materials.push(deckMat);
  const deckMesh = new THREE.Mesh(deckGeom, deckMat);
  deckMesh.castShadow = true;
  deckMesh.receiveShadow = true;
  group.add(deckMesh);

  const railMat = new THREE.MeshLambertMaterial({ color: 0xf4f1ea });
  const railAccentMat = new THREE.MeshLambertMaterial({ color: 0xe23b45 });
  materials.push(railMat, railAccentMat);
  emissiveMaterials.push(railAccentMat);

  const railGeo = new THREE.CylinderGeometry(0.18, 0.18, 1, 8);
  geometries.push(railGeo);
  // Continuous rounded rails via tube-like strips
  const railPos: number[] = [];
  const railIdx: number[] = [];
  for (const side of [-1, 1]) {
    const start = railPos.length / 3;
    for (let i = 0; i <= SEGMENTS; i++) {
      const f = frames[i % SEGMENTS];
      const inner = makePt(f, side * (halfW + 0.15), 0.55);
      const outer = makePt(f, side * (halfW + 0.55), 0.55);
      railPos.push(inner.x, inner.y, inner.z, outer.x, outer.y, outer.z);
      if (i < SEGMENTS) {
        const i0 = start + i * 2;
        railIdx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
      }
    }
  }
  const railGeom = new THREE.BufferGeometry();
  railGeom.setAttribute('position', new THREE.Float32BufferAttribute(railPos, 3));
  railGeom.setIndex(railIdx);
  railGeom.computeVertexNormals();
  geometries.push(railGeom);
  const rails = new THREE.Mesh(railGeom, railAccentMat);
  rails.castShadow = true;
  group.add(rails);

  const postGeo = new THREE.CylinderGeometry(0.16, 0.18, 1.3, 8);
  geometries.push(postGeo);
  const postCount = Math.ceil(SEGMENTS / 10) * 2;
  const posts = new THREE.InstancedMesh(postGeo, railMat, postCount);
  const dummy = new THREE.Object3D();
  let pi = 0;
  for (let i = 0; i < SEGMENTS; i += 10) {
    const f = frames[i];
    dummy.up.set(f.normal.x, f.normal.y, f.normal.z);
    for (const side of [-1, 1]) {
      const p = makePt(f, side * (halfW + 0.35), 0.15);
      dummy.position.copy(p);
      dummy.lookAt(p.clone().add(new THREE.Vector3(f.tangent.x, f.tangent.y, f.tangent.z)));
      dummy.updateMatrix();
      posts.setMatrixAt(pi++, dummy.matrix);
    }
  }
  posts.count = pi;
  posts.instanceMatrix.needsUpdate = true;
  posts.castShadow = true;
  group.add(posts);

  // Start / finish decal
  const startMat = new THREE.MeshBasicMaterial({
    map: textures.startGridDecal,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  materials.push(startMat);
  const decalPos: number[] = [];
  const decalUV: number[] = [];
  const decalIdx: number[] = [];
  const decalSpanT = 26 / meta.totalLengthMeters;
  for (let i = 0; i <= 12; i++) {
    const v = i / 12;
    const f = sampleTrackAt(0.04 + (v - 0.875) * decalSpanT);
    for (let c = 0; c <= CROSS_SEGS; c++) {
      const u = c / CROSS_SEGS;
      const ox = (u - 0.5) * TRACK_WIDTH;
      decalPos.push(
        f.position.x + f.binormal.x * ox + f.normal.x * 0.08,
        f.position.y + f.binormal.y * ox + f.normal.y * 0.08,
        f.position.z + f.binormal.z * ox + f.normal.z * 0.08
      );
      decalUV.push(u, v);
    }
    if (i < 12) {
      const rowA = i * (CROSS_SEGS + 1);
      const rowB = (i + 1) * (CROSS_SEGS + 1);
      for (let c = 0; c < CROSS_SEGS; c++) {
        decalIdx.push(rowA + c, rowA + c + 1, rowB + c, rowA + c + 1, rowB + c + 1, rowB + c);
      }
    }
  }
  const decalGeom = new THREE.BufferGeometry();
  decalGeom.setAttribute('position', new THREE.Float32BufferAttribute(decalPos, 3));
  decalGeom.setAttribute('uv', new THREE.Float32BufferAttribute(decalUV, 2));
  decalGeom.setIndex(decalIdx);
  geometries.push(decalGeom);
  const decal = new THREE.Mesh(decalGeom, startMat);
  decal.renderOrder = 2;
  group.add(decal);

  // Rounded start gate
  const startFrame = sampleTrackAt(0.04);
  const gate = new THREE.Group();
  const pillarGeo = new THREE.CylinderGeometry(1.5, 1.8, 16, 14);
  const capGeo = new THREE.SphereGeometry(1.7, 12, 10);
  const beamGeo = new THREE.CylinderGeometry(0.7, 0.7, TRACK_WIDTH + 6, 12);
  geometries.push(pillarGeo, capGeo, beamGeo);
  const pillarMat = new THREE.MeshLambertMaterial({ color: 0xf4f1ea });
  const trimMat = new THREE.MeshLambertMaterial({ color: 0xe23b45 });
  materials.push(pillarMat, trimMat);
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.set(side * (halfW + 2.4), 7.2, 0);
    pillar.castShadow = true;
    const cap = new THREE.Mesh(capGeo, trimMat);
    cap.position.set(side * (halfW + 2.4), 15.4, 0);
    gate.add(pillar, cap);
  }
  const beam = new THREE.Mesh(beamGeo, trimMat);
  beam.rotation.z = Math.PI / 2;
  beam.position.set(0, 14.2, 0);
  beam.castShadow = true;
  gate.add(beam);
  const bannerGeom = new THREE.PlaneGeometry(TRACK_WIDTH + 2, 3.4);
  geometries.push(bannerGeom);
  const bannerMat = new THREE.MeshLambertMaterial({ map: textures.finishBanner, side: THREE.DoubleSide });
  materials.push(bannerMat);
  const banner = new THREE.Mesh(bannerGeom, bannerMat);
  banner.position.set(0, 11.6, 0.2);
  gate.add(banner);
  gate.applyMatrix4(frameToMatrix(startFrame));
  gate.name = 'SmoothStartGate';
  group.add(gate);

  // Simple rounded grandstands
  const standBaseGeo = new THREE.BoxGeometry(9.5, 1.4, 20);
  const standSeatGeo = new THREE.BoxGeometry(7.2, 2.2, 18.5);
  const roofGeo = new THREE.BoxGeometry(8.4, 0.7, 19.2);
  geometries.push(standBaseGeo, standSeatGeo, roofGeo);
  const standMat = new THREE.MeshLambertMaterial({ color: 0xf7f1e4 });
  const roofMat = new THREE.MeshLambertMaterial({ color: 0xe23b45 });
  materials.push(standMat, roofMat);
  for (const side of [-1, 1]) {
    const sf = sampleTrackAt(side < 0 ? 0.024 : 0.056);
    const stand = new THREE.Group();
    const base = new THREE.Mesh(standBaseGeo, standMat);
    base.position.y = 0.7;
    const seats = new THREE.Mesh(standSeatGeo, standMat);
    seats.position.set(side * 0.6, 2.3, 0);
    const roof = new THREE.Mesh(roofGeo, roofMat);
    roof.position.set(side * 0.4, 3.7, 0);
    stand.add(base, seats, roof);
    stand.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    stand.applyMatrix4(frameToMatrix(sf));
    stand.position.addScaledVector(new THREE.Vector3(sf.binormal.x, sf.binormal.y, sf.binormal.z), side * (halfW + 7.2));
    group.add(stand);
  }

  // Smooth crystal tunnel arches
  const archTube = new THREE.TorusGeometry(halfW + 2.6, 1.15, 10, 28, Math.PI);
  geometries.push(archTube);
  const archMat = new THREE.MeshLambertMaterial({ color: 0xf3ead8 });
  materials.push(archMat);
  const gemColors = [0x22d3ee, 0xc084fc, 0xf43f5e, 0x34d399, 0xfbbf24];
  for (let i = 0; i < 12; i++) {
    const t = 0.562 + (i / 11) * (0.678 - 0.562);
    const f = sampleTrackAt(t);
    const rib = new THREE.Group();
    const arch = new THREE.Mesh(archTube, archMat);
    arch.position.y = 0.4;
    arch.castShadow = true;
    rib.add(arch);
    const gemGeo = new THREE.SphereGeometry(0.55, 10, 8);
    geometries.push(gemGeo);
    const gemMat = new THREE.MeshLambertMaterial({
      color: gemColors[i % gemColors.length],
      emissive: gemColors[i % gemColors.length],
      emissiveIntensity: 0.7,
    });
    materials.push(gemMat);
    emissiveMaterials.push(gemMat);
    const gem = new THREE.Mesh(gemGeo, gemMat);
    gem.position.set(0, halfW + 3.4, 0);
    rib.add(gem);
    animatedCrystals.push(gem);
    rib.applyMatrix4(frameToMatrix(f));
    group.add(rib);
  }

  // Rounded support pylons
  const pylonGeo = new THREE.CylinderGeometry(1.3, 2.4, 16, 10);
  const tipGeo = new THREE.SphereGeometry(1.1, 10, 8);
  geometries.push(pylonGeo, tipGeo);
  const pylonMat = new THREE.MeshLambertMaterial({ color: 0xcbb89a });
  const tipMat = new THREE.MeshLambertMaterial({ color: 0x67e8f9, emissive: 0x22d3ee, emissiveIntensity: 0.6 });
  materials.push(pylonMat, tipMat);
  for (const t of [0.08, 0.16, 0.24, 0.32, 0.42, 0.5, 0.71, 0.78, 0.85, 0.92]) {
    const f = sampleTrackAt(t);
    const pylon = new THREE.Mesh(pylonGeo, pylonMat);
    pylon.castShadow = true;
    pylon.position.set(
      f.position.x - f.normal.x * (TRACK_DECK_THICKNESS + 8),
      f.position.y - f.normal.y * (TRACK_DECK_THICKNESS + 8),
      f.position.z - f.normal.z * (TRACK_DECK_THICKNESS + 8)
    );
    const tip = new THREE.Mesh(tipGeo, tipMat);
    tip.position.copy(pylon.position).addScaledVector(new THREE.Vector3(f.normal.x, f.normal.y, f.normal.z), -9);
    group.add(pylon, tip);
    animatedCrystals.push(tip);
  }

  // Chevron signs on tight corners
  const chevGeo = new THREE.BoxGeometry(4.8, 2.4, 0.28);
  const chevPostGeo = new THREE.CylinderGeometry(0.16, 0.16, 3.2, 8);
  geometries.push(chevGeo, chevPostGeo);
  const chevMat = new THREE.MeshLambertMaterial({ map: textures.chevronSign });
  const chevPostMat = new THREE.MeshLambertMaterial({ color: 0xf4f1ea });
  materials.push(chevMat, chevPostMat);
  for (let i = 0; i < SEGMENTS; i += 8) {
    const f = frames[i];
    if (Math.abs(f.curvature) < 0.0105 / WORLD_SCALE) continue;
    const outside = f.curvature > 0 ? -1 : 1;
    const sign = new THREE.Mesh(chevGeo, chevMat);
    const post = new THREE.Mesh(chevPostGeo, chevPostMat);
    const lat = outside * (halfW + 2.4);
    sign.position.copy(makePt(f, lat, 3.4));
    post.position.copy(makePt(f, lat, 1.4));
    sign.up.set(f.normal.x, f.normal.y, f.normal.z);
    sign.lookAt(sign.position.clone().sub(new THREE.Vector3(f.tangent.x, f.tangent.y, f.tangent.z).multiplyScalar(8)));
    post.up.copy(sign.up);
    group.add(sign, post);
  }

  const boostPadMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: BOOST_PAD_VERT,
    fragmentShader: BOOST_PAD_FRAG,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  materials.push(boostPadMat);
  const padPos: number[] = [];
  const padUV: number[] = [];
  const padIdx: number[] = [];
  for (const pad of BOOST_PADS) {
    const spanT = pad.lengthMeters / meta.totalLengthMeters;
    const baseVert = padPos.length / 3;
    for (let i = 0; i <= 10; i++) {
      const v = i / 10;
      const f = sampleTrackAt(pad.t + (v - 0.5) * spanT);
      for (let c = 0; c <= 2; c++) {
        const u = c / 2;
        const ox = pad.lateralCenter + (u - 0.5) * pad.widthMeters;
        padPos.push(
          f.position.x + f.binormal.x * ox + f.normal.x * 0.11,
          f.position.y + f.binormal.y * ox + f.normal.y * 0.11,
          f.position.z + f.binormal.z * ox + f.normal.z * 0.11
        );
        padUV.push(u, v);
      }
      if (i < 10) {
        const rowA = baseVert + i * 3;
        const rowB = baseVert + (i + 1) * 3;
        for (let c = 0; c < 2; c++) {
          padIdx.push(rowA + c, rowA + c + 1, rowB + c, rowA + c + 1, rowB + c + 1, rowB + c);
        }
      }
    }
  }
  const boostGeom = new THREE.BufferGeometry();
  boostGeom.setAttribute('position', new THREE.Float32BufferAttribute(padPos, 3));
  boostGeom.setAttribute('uv', new THREE.Float32BufferAttribute(padUV, 2));
  boostGeom.setIndex(padIdx);
  geometries.push(boostGeom);
  const boostMesh = new THREE.Mesh(boostGeom, boostPadMat);
  boostMesh.renderOrder = 3;
  group.add(boostMesh);

  return {
    group,
    emissiveMaterials,
    animatedCrystals,
    update: (time: number) => {
      boostPadMat.uniforms.uTime.value = time;
      for (let i = 0; i < animatedCrystals.length; i++) {
        const crystal = animatedCrystals[i];
        const baseY = (crystal.userData.baseY ??= crystal.position.y);
        crystal.position.y = baseY + Math.sin(time * 1.4 + i * 0.9) * 0.35;
      }
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
