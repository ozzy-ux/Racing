import * as THREE from "three";

// src/three/geometryHelpers.ts

function extrudeSideProfileX(pointsZY, width, options) {
  const shape = new THREE.Shape();
  shape.moveTo(pointsZY[0][0], pointsZY[0][1]);
  for (let i = 1; i < pointsZY.length; i += 1) {
    shape.lineTo(pointsZY[i][0], pointsZY[i][1]);
  }
  shape.closePath();
  const bevelThickness = options?.bevelThickness ?? 0;
  const bevelSize = options?.bevelSize ?? 0;
  const bevelEnabled = bevelThickness > 0 || bevelSize > 0;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled,
    bevelThickness,
    bevelSize,
    bevelSegments: options?.bevelSegments ?? 1,
    curveSegments: 1,
    steps: 1
  });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}
function createWidebodyFenderGeometry(params) {
  const { innerRadius, outerRadius, width, bottomY, segments = 5 } = params;
  const shape = new THREE.Shape();
  const outerPts = [];
  const innerPts = [];
  for (let i = 0; i <= segments; i += 1) {
    const t = i / segments;
    const angle = Math.PI - t * Math.PI;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    let oy = sinA * outerRadius;
    const ox = cosA * outerRadius * 1.06;
    if (params.topFlat !== void 0 && oy > params.topFlat) {
      oy = params.topFlat;
    }
    outerPts.push([ox, Math.max(bottomY, oy)]);
    const ix = cosA * innerRadius * 1.02;
    const iy = Math.max(bottomY, sinA * innerRadius);
    innerPts.push([ix, iy]);
  }
  shape.moveTo(outerPts[0][0], bottomY);
  for (let i = 0; i < outerPts.length; i += 1) {
    shape.lineTo(outerPts[i][0], outerPts[i][1]);
  }
  shape.lineTo(outerPts[outerPts.length - 1][0], bottomY);
  shape.lineTo(innerPts[innerPts.length - 1][0], bottomY);
  for (let i = innerPts.length - 1; i >= 0; i -= 1) {
    shape.lineTo(innerPts[i][0], innerPts[i][1]);
  }
  shape.lineTo(innerPts[0][0], bottomY);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: false,
    curveSegments: 1,
    steps: 1
  });
  geo.rotateY(-Math.PI / 2);
  geo.translate(width, 0, 0);
  geo.computeVertexNormals();
  return geo;
}
function createQuadGeometry(p0, p1, p2, p3) {
  const positions = new Float32Array([
    p0[0],
    p0[1],
    p0[2],
    p1[0],
    p1[1],
    p1[2],
    p2[0],
    p2[1],
    p2[2],
    p3[0],
    p3[1],
    p3[2]
  ]);
  const uvs = new Float32Array([
    0,
    0,
    1,
    0,
    1,
    1,
    0,
    1
  ]);
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  return geo;
}
function createDriftWheel(params) {
  const {
    radius,
    width,
    dishDepth,
    side,
    tireMaterial,
    rimLipMaterial,
    rimHubMaterial,
    radialSegments = 10
  } = params;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.67;
  const rimInnerR = radius * 0.56;
  const tireShoulderR = radius * 0.94;
  const tireLipX = halfW * 0.88;
  const tirePts = [
    new THREE.Vector2(rimOuterR, -tireLipX),
    new THREE.Vector2(tireShoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.68),
    new THREE.Vector2(radius, halfW * 0.68),
    new THREE.Vector2(tireShoulderR, halfW),
    new THREE.Vector2(rimOuterR, tireLipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, radialSegments);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMaterial);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.56 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, tireLipX * 1.04),
    new THREE.Vector2(rimInnerR, tireLipX * 1.06),
    new THREE.Vector2(rimInnerR * 0.96, hubX + 0.015)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, radialSegments);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, rimLipMaterial);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const hubGeo = new THREE.CircleGeometry(rimInnerR * 0.97, radialSegments);
  hubGeo.rotateY(Math.PI / 2);
  const hubMesh = new THREE.Mesh(hubGeo, rimHubMaterial);
  hubMesh.position.x = hubX + 0.016;
  hubMesh.receiveShadow = true;
  spinGroup.add(hubMesh);
  const capGeo = new THREE.CylinderGeometry(
    rimInnerR * 0.28,
    rimInnerR * 0.35,
    0.06,
    6,
    1,
    false
  );
  capGeo.rotateZ(-Math.PI / 2);
  const capMesh = new THREE.Mesh(capGeo, rimLipMaterial);
  capMesh.position.x = hubX + 0.04;
  spinGroup.add(capMesh);
  const backGeo = new THREE.CircleGeometry(rimOuterR * 0.99, radialSegments);
  backGeo.rotateY(-Math.PI / 2);
  const backMesh = new THREE.Mesh(backGeo, tireMaterial);
  backMesh.position.x = -tireLipX;
  spinGroup.add(backMesh);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function computeObjectStats(root) {
  let triangles = 0;
  let vertices = 0;
  let meshes = 0;
  const uniqueMaterials = /* @__PURE__ */ new Set();
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      meshes += 1;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m) {
          uniqueMaterials.add(m);
        }
      }
      const geo = obj.geometry;
      const pos = geo.getAttribute("position");
      if (pos) {
        vertices += pos.count;
      }
      if (geo.index) {
        triangles += geo.index.count / 3;
      } else if (pos) {
        triangles += pos.count / 3;
      }
    }
  });
  return {
    triangles: Math.round(triangles),
    vertices: Math.round(vertices),
    meshes,
    drawParts: meshes,
    materials: uniqueMaterials.size
  };
}
function disposeGeometries(root) {
  const seen = /* @__PURE__ */ new Set();
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !seen.has(obj.geometry)) {
      seen.add(obj.geometry);
      obj.geometry.dispose();
    }
  });
}

// src/three/models/beachBuggy.ts
function createTaperedPrism(params) {
  const { y0, zFront0, zRear0, halfW0, y1, zFront1, zRear1, halfW1 } = params;
  const v = [
    [halfW0, y0, zFront0],
    [-halfW0, y0, zFront0],
    [-halfW0, y0, zRear0],
    [halfW0, y0, zRear0],
    [halfW1, y1, zFront1],
    [-halfW1, y1, zFront1],
    [-halfW1, y1, zRear1],
    [halfW1, y1, zRear1]
  ];
  const quads = [
    [1, 0, 4, 5],
    [3, 2, 6, 7],
    [0, 3, 7, 4],
    [2, 1, 5, 6],
    [5, 4, 7, 6],
    [2, 3, 0, 1]
  ];
  const positions = [];
  const uvs = [];
  for (const [a, b, c, d] of quads) {
    const pA = v[a];
    const pB = v[b];
    const pC = v[c];
    const pD = v[d];
    positions.push(
      pA[0],
      pA[1],
      pA[2],
      pB[0],
      pB[1],
      pB[2],
      pC[0],
      pC[1],
      pC[2],
      pA[0],
      pA[1],
      pA[2],
      pC[0],
      pC[1],
      pC[2],
      pD[0],
      pD[1],
      pD[2]
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
function createBeamBetween(p1, p2, thickness, mat, pad = 0.015) {
  const v1 = new THREE.Vector3(...p1);
  const v2 = new THREE.Vector3(...p2);
  const dir = v2.clone().sub(v1);
  const len = dir.length();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(thickness, thickness, len + pad),
    mat
  );
  mesh.position.copy(v1).add(v2).multiplyScalar(0.5);
  const up = new THREE.Vector3(0, 1, 0);
  const normDir = dir.clone().normalize();
  if (Math.abs(normDir.dot(up)) > 0.99) {
    up.set(1, 0, 0);
  }
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normDir);
  return mesh;
}
function cabinSidePoint(side, halfW0, halfW1, y0, y1, zFront0, zFront1, zRear0, zRear1, tHeight, uFrontToRear, outwardOffset) {
  const y = THREE.MathUtils.lerp(y0, y1, tHeight);
  const halfW = THREE.MathUtils.lerp(halfW0, halfW1, tHeight) + outwardOffset;
  const zFront = THREE.MathUtils.lerp(zFront0, zFront1, tHeight);
  const zRear = THREE.MathUtils.lerp(zRear0, zRear1, tHeight);
  const z = THREE.MathUtils.lerp(zFront, zRear, uFrontToRear);
  return [side * halfW, y, z];
}
function enableShadows(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function createBuggyTreadTexture(maxAnisotropy) {
  const w = 512;
  const h = 128;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cctx = colorCanvas.getContext("2d");
  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext("2d");
  if (cctx && bctx) {
    cctx.fillStyle = "#24262b";
    cctx.fillRect(0, 0, w, h);
    bctx.fillStyle = "#181818";
    bctx.fillRect(0, 0, w, h);
    cctx.fillStyle = "#36383e";
    cctx.fillRect(0, 0, w, h * 0.14);
    cctx.fillRect(0, h * 0.86, w, h * 0.14);
    const cols = 10;
    const step = w / cols;
    const midY = h * 0.5;
    const halfGap = h * 0.04;
    const lugW = step * 0.64;
    const slant = step * 0.34;
    const drawLug = (ctx, fill, xBase, yEdge, yInner, slantOffset) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(xBase + slantOffset, yEdge);
      ctx.lineTo(xBase + slantOffset + lugW, yEdge);
      ctx.lineTo(xBase + lugW, yInner);
      ctx.lineTo(xBase, yInner);
      ctx.closePath();
      ctx.fill();
    };
    for (let i = -1; i <= cols; i += 1) {
      const x = i * step;
      drawLug(cctx, "#494c54", x, h * 0.14, midY - halfGap, -slant);
      drawLug(bctx, "#efefef", x, h * 0.14, midY - halfGap, -slant);
      const xs = x + step * 0.5;
      drawLug(cctx, "#494c54", xs, h * 0.86, midY + halfGap, -slant);
      drawLug(bctx, "#efefef", xs, h * 0.86, midY + halfGap, -slant);
      drawLug(cctx, "#3e4148", x, h * 0.07, h * 0.17, -slant * 0.65);
      drawLug(bctx, "#bbbbbb", x, h * 0.07, h * 0.17, -slant * 0.65);
      drawLug(cctx, "#3e4148", xs, h * 0.93, h * 0.83, -slant * 0.65);
      drawLug(bctx, "#bbbbbb", xs, h * 0.93, h * 0.83, -slant * 0.65);
    }
  }
  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.needsUpdate = true;
  return { map, bumpMap };
}
function createBuggyGrilleTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#474338";
    ctx.fillRect(0, 0, 256, 96);
    ctx.fillStyle = "#6c6652";
    for (let y = 14; y <= 76; y += 16) {
      ctx.fillRect(10, y, 236, 8);
    }
    ctx.strokeStyle = "#d8b745";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 250, 90);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createBuggyPlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f2d04e";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#1f5e5b";
    ctx.lineWidth = 9;
    ctx.strokeRect(6, 6, 244, 116);
    ctx.fillStyle = "#194947";
    ctx.font = "bold 24px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("DUNES 03", 128, 36);
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("BUG-03", 128, 84);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createBuggyWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, hubMat } = params;
  const segs = 10;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.56;
  const rimInnerR = radius * 0.45;
  const shoulderR = radius * 0.94;
  const lipX = halfW * 0.86;
  const tirePts = [
    new THREE.Vector2(rimOuterR, -lipX),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.68),
    new THREE.Vector2(radius, halfW * 0.68),
    new THREE.Vector2(shoulderR, halfW),
    new THREE.Vector2(rimOuterR, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.56 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.03),
    new THREE.Vector2(rimInnerR, lipX * 1.05),
    new THREE.Vector2(rimInnerR * 0.94, hubX)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const backDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rimInnerR * 0.96, 6).rotateY(Math.PI / 2),
    rimMat
  );
  backDisc.position.x = hubX - 5e-3;
  spinGroup.add(backDisc);
  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.088, 0.06, 6).rotateZ(-Math.PI / 2),
    hubMat
  );
  hubCap.position.x = hubX + 0.025;
  spinGroup.add(hubCap);
  const innerCap = new THREE.Mesh(
    new THREE.CircleGeometry(rimOuterR * 0.99, 6).rotateY(-Math.PI / 2),
    tireMat
  );
  innerCap.position.x = -lipX;
  spinGroup.add(innerCap);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildBeachBuggy(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options?.paintHex ?? "#35c4b8"),
    roughness: 0.42,
    metalness: 0.14,
    flatShading: true
  });
  const accentYellow = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f0cb48"),
    roughness: 0.44,
    metalness: 0.08,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6a7bd0"),
    roughness: 0.25,
    metalness: 0.15,
    flatShading: true
  });
  const chassisDark = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2d3138"),
    roughness: 0.8,
    metalness: 0.22,
    flatShading: true
  });
  const metalEngine = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#a4b0be"),
    roughness: 0.3,
    metalness: 0.72,
    flatShading: true
  });
  const metalDark = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#535963"),
    roughness: 0.45,
    metalness: 0.58,
    flatShading: true
  });
  const tread = createBuggyTreadTexture(maxAniso);
  const tireMat = new THREE.MeshStandardMaterial({
    map: tread.map,
    bumpMap: tread.bumpMap,
    bumpScale: 0.045,
    roughness: 0.92,
    metalness: 0.03,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#3e4148"),
    roughness: 0.42,
    metalness: 0.48,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2c2f35"),
    roughness: 0.4,
    metalness: 0.55,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff4d0"),
    emissive: new THREE.Color("#ffc94d"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0
  });
  const fogLight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#ffe875"),
    emissive: new THREE.Color("#ffbf24"),
    emissiveIntensity: 1.65,
    roughness: 0.2,
    metalness: 0
  });
  const taillight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e0303e"),
    emissive: new THREE.Color("#d11b2a"),
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.05
  });
  const amberMarker = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f58c28"),
    emissive: new THREE.Color("#ff7b12"),
    emissiveIntensity: 1.15,
    roughness: 0.3,
    metalness: 0.02
  });
  const grilleTex = createBuggyGrilleTexture(maxAniso);
  const grilleMat = new THREE.MeshStandardMaterial({
    map: grilleTex,
    roughness: 0.65,
    metalness: 0.15,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const plateTex = createBuggyPlateTexture(maxAniso);
  const plateMat = new THREE.MeshStandardMaterial({
    map: plateTex,
    roughness: 0.52,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const allMaterials = [
    bodyPaint,
    accentYellow,
    glass,
    chassisDark,
    metalEngine,
    metalDark,
    tireMat,
    rimMat,
    hubMat,
    headlight,
    fogLight,
    taillight,
    amberMarker,
    grilleMat,
    plateMat
  ];
  const root = new THREE.Group();
  root.name = "beach_buggy_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const frontWheelR = 0.32;
  const rearWheelR = 0.375;
  const frontGroundY = frontWheelR * Math.cos(Math.PI / 10);
  const rearGroundY = rearWheelR * Math.cos(Math.PI / 10);
  const frontAxleZ = 0.88;
  const rearAxleZ = -0.82;
  const bodyHalfW = 0.56;
  const bodyWidth = bodyHalfW * 2;
  const beltlineY = 0.72;
  const chassisGroup = new THREE.Group();
  chassisGroup.name = "chassis_tub";
  const tubProfile = [
    [-1.16, 0.29],
    [-1.24, 0.36],
    [-1.24, 0.68],
    [-1.12, 0.72],
    [0.54, 0.72],
    [1.16, 0.58],
    [1.24, 0.48],
    [1.22, 0.32],
    [1.08, 0.26],
    [-1.08, 0.26]
  ];
  const tubMesh = new THREE.Mesh(extrudeSideProfileX(tubProfile, bodyWidth), bodyPaint);
  tubMesh.name = "tub_shell";
  chassisGroup.add(tubMesh);
  const skidPlate = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.06, 1.98), chassisDark);
  skidPlate.position.set(0, 0.26, -0.02);
  chassisGroup.add(skidPlate);
  const hoodStripeProfile = [
    [0.52, 0.726],
    [1.165, 0.586],
    [1.25, 0.48],
    [1.23, 0.322],
    [1.16, 0.322],
    [1.16, 0.46],
    [0.52, 0.68]
  ];
  const hoodStripe = new THREE.Mesh(
    extrudeSideProfileX(hoodStripeProfile, 0.56),
    accentYellow
  );
  hoodStripe.name = "yellow_hood_stripe";
  chassisGroup.add(hoodStripe);
  const grilleMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.145), grilleMat);
  grilleMesh.position.set(0, 0.405, 1.242);
  grilleMesh.rotation.x = 0.12;
  grilleMesh.name = "front_grille";
  chassisGroup.add(grilleMesh);
  const doorProfile = [
    [-0.44, 0.32],
    [0.44, 0.32],
    [0.56, 0.7],
    [-0.24, 0.7]
  ];
  const doorGeo = extrudeSideProfileX(doorProfile, 0.024);
  const handleGeo = new THREE.BoxGeometry(0.036, 0.032, 0.16);
  for (const side of [1, -1]) {
    const doorPanel = new THREE.Mesh(doorGeo, accentYellow);
    doorPanel.position.set(side * (bodyHalfW + 8e-3), 0, 0);
    doorPanel.name = side === 1 ? "door_panel_left" : "door_panel_right";
    chassisGroup.add(doorPanel);
    const handle = new THREE.Mesh(handleGeo, metalEngine);
    handle.position.set(side * (bodyHalfW + 0.025), 0.62, -0.14);
    handle.name = side === 1 ? "door_handle_left" : "door_handle_right";
    chassisGroup.add(handle);
  }
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.19, 0.026), chassisDark);
  plateFrame.position.set(0, 0.49, -1.242);
  chassisGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.16), plateMat);
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.49, -1.258);
  plateMesh.name = "rear_plate";
  chassisGroup.add(plateMesh);
  enableShadows(chassisGroup);
  tagExplode(chassisGroup, [0, 0, 0]);
  bodyTiltGroup.add(chassisGroup);
  explodeParts.push(chassisGroup);
  const suspGroup = new THREE.Group();
  suspGroup.name = "suspension_axles";
  for (const side of [1, -1]) {
    suspGroup.add(
      createBeamBetween([side * 0.48, 0.36, frontAxleZ + 0.07], [side * 0.74, frontGroundY + 0.03, frontAxleZ], 0.052, chassisDark),
      createBeamBetween([side * 0.48, 0.28, frontAxleZ - 0.07], [side * 0.74, frontGroundY - 0.02, frontAxleZ], 0.052, chassisDark)
    );
    suspGroup.add(
      createBeamBetween([side * 0.46, 0.35, rearAxleZ], [side * 0.76, rearGroundY, rearAxleZ], 0.07, chassisDark),
      createBeamBetween([side * 0.46, 0.31, rearAxleZ + 0.24], [side * 0.74, rearGroundY - 0.02, rearAxleZ], 0.05, metalDark)
    );
  }
  enableShadows(suspGroup);
  tagExplode(suspGroup, [0, -0.18, 0]);
  bodyTiltGroup.add(suspGroup);
  explodeParts.push(suspGroup);
  const cabinGroup = new THREE.Group();
  cabinGroup.name = "cabin_greenhouse";
  const cabY0 = beltlineY - 0.01;
  const cabY1 = 1.42;
  const cabHalfW0 = 0.55;
  const cabHalfW1 = 0.47;
  const cabFrontZ0 = 0.54;
  const cabFrontZ1 = 0.25;
  const cabRearZ0 = -0.34;
  const cabRearZ1 = -0.26;
  const cabinMesh = new THREE.Mesh(
    createTaperedPrism({
      y0: cabY0,
      y1: cabY1,
      halfW0: cabHalfW0,
      halfW1: cabHalfW1,
      zFront0: cabFrontZ0,
      zFront1: cabFrontZ1,
      zRear0: cabRearZ0,
      zRear1: cabRearZ1
    }),
    bodyPaint
  );
  cabinMesh.name = "cabin_shell";
  cabinGroup.add(cabinMesh);
  enableShadows(cabinGroup);
  tagExplode(cabinGroup, [0, 0.48, 0]);
  bodyTiltGroup.add(cabinGroup);
  explodeParts.push(cabinGroup);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows";
  const faceOffset = 0.01;
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabFrontZ0 - cabFrontZ1);
    const nY = (cabFrontZ0 - cabFrontZ1) / nLen;
    const nZ = (cabY1 - cabY0) / nLen;
    const tBot = 0.08;
    const tTop = 0.9;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.06;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.055;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tTop) + nZ * faceOffset;
    const ws = new THREE.Mesh(
      createQuadGeometry(
        [-xBot, yBot, zBot],
        [xBot, yBot, zBot],
        [xTop, yTop, zTop],
        [-xTop, yTop, zTop]
      ),
      glass
    );
    ws.name = "windshield";
    windowsGroup.add(ws);
  }
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabRearZ1 - cabRearZ0);
    const nY = (cabRearZ1 - cabRearZ0) / nLen;
    const nZ = -(cabY1 - cabY0) / nLen;
    const tBot = 0.2;
    const tTop = 0.88;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.07;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.065;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tTop) + nZ * faceOffset;
    const rw = new THREE.Mesh(
      createQuadGeometry(
        [xBot, yBot, zBot],
        [-xBot, yBot, zBot],
        [-xTop, yTop, zTop],
        [xTop, yTop, zTop]
      ),
      glass
    );
    rw.name = "rear_window";
    windowsGroup.add(rw);
  }
  for (const side of [1, -1]) {
    const tBot = 0.08;
    const tTop = 0.9;
    const eps = 0.011;
    const dFL = cabinSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.1, eps);
    const dRL = cabinSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.88, eps);
    const dRT = cabinSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.88, eps);
    const dFT = cabinSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.1, eps);
    windowsGroup.add(
      new THREE.Mesh(
        side === 1 ? createQuadGeometry(dFL, dRL, dRT, dFT) : createQuadGeometry(dRL, dFL, dFT, dRT),
        glass
      )
    );
  }
  enableShadows(windowsGroup, false, true);
  tagExplode(windowsGroup, [0, 0.72, 0]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  const cageGroup = new THREE.Group();
  cageGroup.name = "roll_cage";
  const tubeW = 0.056;
  const rTopX = 0.43;
  const rDeckX = 0.49;
  const fZ = 0.24;
  const mZ = -0.24;
  const bZ = -0.82;
  const fTopY = 1.5;
  const rTopY = 1.5;
  const deckY = 0.7;
  for (const side of [1, -1]) {
    const pFrontRoof = [side * rTopX, fTopY, fZ];
    const pFrontBase = [side * rTopX, cabY1 - 0.03, fZ];
    const pRearCorner = [side * rTopX, rTopY, mZ];
    const pRearDeck = [side * rDeckX, deckY, bZ];
    const pMidBase = [side * rTopX, cabY1 - 0.03, mZ];
    cageGroup.add(
      createBeamBetween(pFrontBase, pFrontRoof, tubeW, accentYellow, 0),
      createBeamBetween(pFrontRoof, pRearCorner, tubeW, accentYellow, tubeW),
      createBeamBetween(pRearCorner, pRearDeck, tubeW, accentYellow, 0.01),
      createBeamBetween(pRearCorner, pMidBase, tubeW, accentYellow, 0)
    );
  }
  cageGroup.add(
    createBeamBetween([rTopX, fTopY, fZ], [-rTopX, fTopY, fZ], tubeW, accentYellow, tubeW),
    createBeamBetween([rTopX, fTopY, 0], [-rTopX, fTopY, 0], tubeW * 0.88, accentYellow, 0),
    createBeamBetween([rTopX, rTopY, mZ], [-rTopX, rTopY, mZ], tubeW, accentYellow, tubeW),
    createBeamBetween([rDeckX - 0.025, 1.04, -0.57], [-(rDeckX - 0.025), 1.04, -0.57], tubeW * 0.84, accentYellow, 0)
  );
  const fogHousingGeo = new THREE.CylinderGeometry(0.082, 0.074, 0.078, 8).rotateX(Math.PI / 2);
  const fogLensGeo = new THREE.CircleGeometry(0.064, 8);
  for (const side of [1, -1]) {
    const housing = new THREE.Mesh(fogHousingGeo, metalDark);
    housing.position.set(side * 0.23, 1.485, fZ + 0.055);
    housing.name = side === 1 ? "roof_fog_left" : "roof_fog_right";
    cageGroup.add(housing);
    const lens = new THREE.Mesh(fogLensGeo, fogLight);
    lens.position.set(side * 0.23, 1.485, fZ + 0.096);
    cageGroup.add(lens);
  }
  enableShadows(cageGroup);
  tagExplode(cageGroup, [0, 0.9, 0]);
  bodyTiltGroup.add(cageGroup);
  explodeParts.push(cageGroup);
  const engineGroup = new THREE.Group();
  engineGroup.name = "rear_engine";
  const block = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.28, 0.46), metalDark);
  block.position.set(0, 0.84, -0.58);
  engineGroup.add(block);
  const plenum = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.4), metalEngine);
  plenum.position.set(0, 1.04, -0.56);
  plenum.name = "engine_block";
  engineGroup.add(plenum);
  const ribGeo = new THREE.BoxGeometry(0.11, 0.12, 0.075);
  for (const side of [1, -1]) {
    for (const rz of [-0.46, -0.58, -0.7]) {
      const rib = new THREE.Mesh(ribGeo, metalEngine);
      rib.position.set(side * 0.26, 0.91, rz);
      rib.rotation.z = side * 0.35;
      engineGroup.add(rib);
    }
  }
  const exhGeo = new THREE.CylinderGeometry(0.044, 0.048, 0.34, 6, 1, true).rotateX(Math.PI / 2);
  const exhHoleGeo = new THREE.CircleGeometry(0.044, 6).rotateY(Math.PI);
  for (const side of [1, -1]) {
    const pipeGroup = new THREE.Group();
    pipeGroup.position.set(side * 0.26, 0.8, -0.94);
    pipeGroup.rotation.x = 0.22;
    const pipe = new THREE.Mesh(exhGeo, metalDark);
    pipeGroup.add(pipe);
    const hole = new THREE.Mesh(exhHoleGeo, chassisDark);
    hole.position.z = -0.171;
    pipeGroup.add(hole);
    engineGroup.add(pipeGroup);
  }
  enableShadows(engineGroup);
  tagExplode(engineGroup, [0, 0.36, -0.35]);
  bodyTiltGroup.add(engineGroup);
  explodeParts.push(engineGroup);
  const wingGroup = new THREE.Group();
  wingGroup.name = "rear_wing";
  for (const side of [1, -1]) {
    wingGroup.add(
      createBeamBetween([side * 0.28, 0.7, -0.95], [side * 0.34, 1.13, -1.16], 0.06, metalDark)
    );
  }
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.062, 0.3), bodyPaint);
  wingBlade.position.set(0, 1.15, -1.18);
  wingBlade.rotation.x = 0.22;
  wingBlade.name = "wing_blade";
  wingGroup.add(wingBlade);
  const endplateGeo = new THREE.BoxGeometry(0.042, 0.2, 0.36);
  for (const side of [1, -1]) {
    const ep = new THREE.Mesh(endplateGeo, bodyPaint);
    ep.position.set(side * 0.59, 1.15, -1.18);
    ep.rotation.x = 0.14;
    wingGroup.add(ep);
  }
  enableShadows(wingGroup);
  tagExplode(wingGroup, [0, 0.42, -0.68]);
  bodyTiltGroup.add(wingGroup);
  explodeParts.push(wingGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const podGeo = new THREE.CylinderGeometry(0.108, 0.098, 0.13, 8).rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.088, 8);
  const podMountGeo = new THREE.BoxGeometry(0.068, 0.065, 0.08);
  const turnGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.03, 6).rotateX(Math.PI / 2);
  for (const side of [1, -1]) {
    const mount = new THREE.Mesh(podMountGeo, metalDark);
    mount.position.set(side * 0.41, 0.605, 1.1);
    lightsGroup.add(mount);
    const pod = new THREE.Mesh(podGeo, accentYellow);
    pod.position.set(side * 0.41, 0.7, 1.11);
    pod.name = side === 1 ? "headlight_pod_left" : "headlight_pod_right";
    lightsGroup.add(pod);
    const lens = new THREE.Mesh(hlLensGeo, headlight);
    lens.position.set(side * 0.41, 0.7, 1.178);
    lightsGroup.add(lens);
    const turn = new THREE.Mesh(turnGeo, amberMarker);
    turn.position.set(side * 0.41, 0.41, 1.24);
    lightsGroup.add(turn);
  }
  const tlBezelGeo = new THREE.BoxGeometry(0.24, 0.115, 0.034);
  const tlRedGeo = new THREE.BoxGeometry(0.145, 0.082, 0.03);
  const tlAmberGeo = new THREE.BoxGeometry(0.06, 0.082, 0.03);
  for (const side of [1, -1]) {
    const cx = side * 0.37;
    const bezel = new THREE.Mesh(tlBezelGeo, chassisDark);
    bezel.position.set(cx, 0.5, -1.242);
    lightsGroup.add(bezel);
    const redLens = new THREE.Mesh(tlRedGeo, taillight);
    redLens.position.set(cx - side * 0.032, 0.5, -1.254);
    lightsGroup.add(redLens);
    const amberLens = new THREE.Mesh(tlAmberGeo, amberMarker);
    amberLens.position.set(cx + side * 0.076, 0.5, -1.254);
    lightsGroup.add(amberLens);
  }
  tagExplode(lightsGroup, [0, 0.05, 0.58]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.8, y: frontGroundY, z: frontAxleZ, radius: frontWheelR, width: 0.28, dish: 0.095, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.8, y: frontGroundY, z: frontAxleZ, radius: frontWheelR, width: 0.28, dish: 0.095, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.86, y: rearGroundY, z: rearAxleZ, radius: rearWheelR, width: 0.37, dish: 0.13, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.86, y: rearGroundY, z: rearAxleZ, radius: rearWheelR, width: 0.37, dish: 0.13, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createBuggyWheel({
      radius: wp.radius,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMat,
      rimMat,
      hubMat
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wp.y, wp.z);
    tagExplode(wheelGroup, [wp.side === "left" ? 0.62 : -0.62, 0, wp.isFront ? 0.18 : -0.18]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlight, fogLight],
    taillightMaterials: [taillight],
    markerMaterials: [amberMarker],
    stats,
    setLightsEnabled: (enabled) => {
      headlight.emissiveIntensity = enabled ? 1.55 : 0.08;
      fogLight.emissiveIntensity = enabled ? 1.65 : 0.08;
      taillight.emissiveIntensity = enabled ? 1.4 : 0.1;
      amberMarker.emissiveIntensity = enabled ? 1.15 : 0.05;
    },
    setPaintColor: (hex) => {
      bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      tread.map.dispose();
      tread.bumpMap.dispose();
      grilleTex.dispose();
      plateTex.dispose();
      for (const m of allMaterials) {
        m.dispose();
      }
    }
  };
}

// src/three/models/compactHatch.ts

// src/three/materials.ts

function createHatchMaterials(paintHex = "#3ba4e6") {
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(paintHex),
    roughness: 0.42,
    metalness: 0.14,
    flatShading: true
  });
  const roofWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e6ebf2"),
    roughness: 0.5,
    metalness: 0.04,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6474c4"),
    roughness: 0.26,
    metalness: 0.14,
    flatShading: true
  });
  const bumperGray = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#9f9d94"),
    roughness: 0.62,
    metalness: 0.2,
    flatShading: true
  });
  const darkTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#272e38"),
    roughness: 0.86,
    metalness: 0.08,
    flatShading: true
  });
  const wheelWell = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#141820"),
    roughness: 0.95,
    metalness: 0,
    flatShading: true
  });
  const tireRubber = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#30353d"),
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true
  });
  const rimLip = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#cfd6de"),
    roughness: 0.26,
    metalness: 0.72,
    flatShading: true
  });
  const rimHub = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#5a6370"),
    roughness: 0.42,
    metalness: 0.58,
    flatShading: true
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#d8dee6"),
    roughness: 0.18,
    metalness: 0.9,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff1c7"),
    emissive: new THREE.Color("#ffc44d"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0
  });
  const taillight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e33240"),
    emissive: new THREE.Color("#d91e2e"),
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.05
  });
  const amberMarker = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f58c28"),
    emissive: new THREE.Color("#ff7b12"),
    emissiveIntensity: 1.1,
    roughness: 0.3,
    metalness: 0.02
  });
  const plateWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e6e9ef"),
    roughness: 0.55,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const all = [
    bodyPaint,
    roofWhite,
    glass,
    bumperGray,
    darkTrim,
    wheelWell,
    tireRubber,
    rimLip,
    rimHub,
    chrome,
    headlight,
    taillight,
    amberMarker,
    plateWhite
  ];
  return {
    bodyPaint,
    roofWhite,
    glass,
    bumperGray,
    darkTrim,
    wheelWell,
    tireRubber,
    rimLip,
    rimHub,
    chrome,
    headlight,
    taillight,
    amberMarker,
    plateWhite,
    all
  };
}
function createContactShadowTexture() {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.08,
      size / 2,
      size / 2,
      size * 0.48
    );
    grad.addColorStop(0, "rgba(6, 10, 18, 0.72)");
    grad.addColorStop(0.45, "rgba(8, 12, 22, 0.48)");
    grad.addColorStop(0.75, "rgba(10, 14, 24, 0.14)");
    grad.addColorStop(1, "rgba(10, 14, 24, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
function createStudioFloorTexture() {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.06,
      size * 0.5,
      size * 0.5,
      size * 0.5
    );
    grad.addColorStop(0, "#515f74");
    grad.addColorStop(0.45, "#394456");
    grad.addColorStop(1, "#232b38");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
function createPlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#eaedf2";
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 6;
    ctx.strokeRect(5, 5, 246, 86);
    ctx.fillStyle = "#2563eb";
    ctx.fillRect(8, 8, 30, 80);
    ctx.fillStyle = "#1e293b";
    ctx.font = "bold 42px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("DRF-01", 142, 50);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.needsUpdate = true;
  return texture;
}

// src/three/models/compactHatch.ts
function createTaperedPrism2(params) {
  const { y0, zFront0, zRear0, halfW0, y1, zFront1, zRear1, halfW1 } = params;
  const v = [
    [halfW0, y0, zFront0],
    [-halfW0, y0, zFront0],
    [-halfW0, y0, zRear0],
    [halfW0, y0, zRear0],
    [halfW1, y1, zFront1],
    [-halfW1, y1, zFront1],
    [-halfW1, y1, zRear1],
    [halfW1, y1, zRear1]
  ];
  const quads = [
    [1, 0, 4, 5],
    // Front (+Z)
    [3, 2, 6, 7],
    // Rear (-Z)
    [0, 3, 7, 4],
    // Left (+X)
    [2, 1, 5, 6],
    // Right (-X)
    [5, 4, 7, 6],
    // Top (+Y)
    [2, 3, 0, 1]
    // Bottom (-Y)
  ];
  const positions = [];
  const uvs = [];
  for (const [a, b, c, d] of quads) {
    const pA = v[a];
    const pB = v[b];
    const pC = v[c];
    const pD = v[d];
    positions.push(
      pA[0],
      pA[1],
      pA[2],
      pB[0],
      pB[1],
      pB[2],
      pC[0],
      pC[1],
      pC[2],
      pA[0],
      pA[1],
      pA[2],
      pC[0],
      pC[1],
      pC[2],
      pD[0],
      pD[1],
      pD[2]
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
function cabinSidePoint2(side, halfW0, halfW1, y0, y1, zFront0, zFront1, zRear0, zRear1, tHeight, uFrontToRear, outwardOffset) {
  const y = THREE.MathUtils.lerp(y0, y1, tHeight);
  const halfW = THREE.MathUtils.lerp(halfW0, halfW1, tHeight) + outwardOffset;
  const zFront = THREE.MathUtils.lerp(zFront0, zFront1, tHeight);
  const zRear = THREE.MathUtils.lerp(zRear0, zRear1, tHeight);
  const z = THREE.MathUtils.lerp(zFront, zRear, uFrontToRear);
  return [side * halfW, y, z];
}
function enableShadows2(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode2(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function buildCompactHatch(options) {
  const mats = createHatchMaterials(options?.paintHex ?? "#3ba4e6");
  const plateTex = createPlateTexture(options?.maxAnisotropy ?? 4);
  mats.plateWhite.map = plateTex;
  mats.plateWhite.needsUpdate = true;
  const root = new THREE.Group();
  root.name = "compact_hatch_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelR = 0.31;
  const frontAxleZ = 0.9;
  const rearAxleZ = -0.88;
  const bodyHalfW = 0.78;
  const bodyWidth = bodyHalfW * 2;
  const beltlineY = 0.79;
  const lowerBodyGroup = new THREE.Group();
  lowerBodyGroup.name = "lower_body";
  const hullProfile = [
    // Start rear bottom -> go CCW around rear -> hood -> front -> bottom cutouts
    [-1.36, 0.21],
    [-1.44, 0.26],
    [-1.45, 0.7],
    [-1.34, 0.79],
    [0.57, 0.79],
    [1.34, 0.69],
    [1.43, 0.62],
    [1.43, 0.26],
    [1.36, 0.21],
    // Front wheel arch cutout (center z=0.90, y=0.31)
    [1.26, 0.21],
    [1.24, 0.44],
    [1.11, 0.63],
    [0.9, 0.67],
    [0.69, 0.63],
    [0.56, 0.44],
    [0.54, 0.21],
    // Rocker sill span between wheels
    [-0.52, 0.21],
    // Rear wheel arch cutout (center z=-0.88, y=0.31)
    [-0.54, 0.44],
    [-0.67, 0.63],
    [-0.88, 0.67],
    [-1.09, 0.63],
    [-1.22, 0.44],
    [-1.24, 0.21]
  ];
  const hullGeo = extrudeSideProfileX(hullProfile, bodyWidth);
  const hullMesh = new THREE.Mesh(hullGeo, mats.bodyPaint);
  hullMesh.name = "hull_shell";
  lowerBodyGroup.add(hullMesh);
  const hoodRidgeGeo = new THREE.BoxGeometry(0.96, 0.022, 0.64);
  const hoodRidge = new THREE.Mesh(hoodRidgeGeo, mats.bodyPaint);
  hoodRidge.position.set(0, 0.742, 0.96);
  hoodRidge.rotation.x = 0.13;
  lowerBodyGroup.add(hoodRidge);
  const valenceGeo = new THREE.BoxGeometry(1.18, 0.12, 0.08);
  const valenceMesh = new THREE.Mesh(valenceGeo, mats.darkTrim);
  valenceMesh.position.set(0, 0.26, 1.405);
  lowerBodyGroup.add(valenceMesh);
  const undertrayGeo = new THREE.BoxGeometry(1.18, 0.46, 2.66);
  const undertrayMesh = new THREE.Mesh(undertrayGeo, mats.wheelWell);
  undertrayMesh.position.set(0, 0.44, 0.01);
  lowerBodyGroup.add(undertrayMesh);
  const skidGeo = new THREE.BoxGeometry(1.42, 0.06, 1.02);
  const skidMesh = new THREE.Mesh(skidGeo, mats.darkTrim);
  skidMesh.position.set(0, 0.22, 0.01);
  lowerBodyGroup.add(skidMesh);
  enableShadows2(lowerBodyGroup);
  tagExplode2(lowerBodyGroup, [0, 0, 0]);
  bodyTiltGroup.add(lowerBodyGroup);
  explodeParts.push(lowerBodyGroup);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  const frontFenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.355,
    outerRadius: 0.495,
    topFlat: 0.43,
    bottomY: -0.1,
    width: 0.16,
    segments: 4
  });
  const rearFenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.355,
    outerRadius: 0.505,
    topFlat: 0.45,
    bottomY: -0.1,
    width: 0.2,
    segments: 4
  });
  const fL = new THREE.Mesh(frontFenderGeo, mats.bodyPaint);
  fL.position.set(bodyHalfW - 0.01, wheelR, frontAxleZ);
  fendersGroup.add(fL);
  const fR = new THREE.Mesh(frontFenderGeo, mats.bodyPaint);
  fR.rotation.y = Math.PI;
  fR.position.set(-(bodyHalfW - 0.01), wheelR, frontAxleZ);
  fendersGroup.add(fR);
  const rL = new THREE.Mesh(rearFenderGeo, mats.bodyPaint);
  rL.position.set(bodyHalfW - 0.01, wheelR, rearAxleZ);
  fendersGroup.add(rL);
  const rR = new THREE.Mesh(rearFenderGeo, mats.bodyPaint);
  rR.rotation.y = Math.PI;
  rR.position.set(-(bodyHalfW - 0.01), wheelR, rearAxleZ);
  fendersGroup.add(rR);
  const skirtGeo = new THREE.BoxGeometry(0.11, 0.11, 1.06);
  for (const side of [1, -1]) {
    const skirt = new THREE.Mesh(skirtGeo, mats.bodyPaint);
    skirt.position.set(side * (bodyHalfW + 0.045), 0.265, 0.01);
    fendersGroup.add(skirt);
  }
  enableShadows2(fendersGroup);
  tagExplode2(fendersGroup, [0, 0.15, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const cabinGroup = new THREE.Group();
  cabinGroup.name = "cabin_greenhouse";
  const cabY0 = beltlineY - 0.01;
  const cabY1 = 1.44;
  const cabHalfW0 = 0.74;
  const cabHalfW1 = 0.625;
  const cabFrontZ0 = 0.56;
  const cabFrontZ1 = 0.24;
  const seamZ0 = -0.86;
  const seamZ1 = -0.78;
  const cabRearZ0 = -1.32;
  const cabRearZ1 = -0.96;
  const whiteCabinGeo = createTaperedPrism2({
    y0: cabY0,
    y1: cabY1,
    halfW0: cabHalfW0,
    halfW1: cabHalfW1,
    zFront0: cabFrontZ0,
    zFront1: cabFrontZ1,
    zRear0: seamZ0,
    zRear1: seamZ1
  });
  const whiteCabinMesh = new THREE.Mesh(whiteCabinGeo, mats.roofWhite);
  whiteCabinMesh.name = "white_roof_frame";
  cabinGroup.add(whiteCabinMesh);
  const blueRearGeo = createTaperedPrism2({
    y0: cabY0,
    y1: cabY1 - 2e-3,
    halfW0: cabHalfW0,
    halfW1: cabHalfW1,
    zFront0: seamZ0,
    zFront1: seamZ1,
    zRear0: cabRearZ0,
    zRear1: cabRearZ1
  });
  const blueRearMesh = new THREE.Mesh(blueRearGeo, mats.bodyPaint);
  blueRearMesh.name = "blue_c_pillar";
  cabinGroup.add(blueRearMesh);
  enableShadows2(cabinGroup);
  tagExplode2(cabinGroup, [0, 0.55, 0]);
  bodyTiltGroup.add(cabinGroup);
  explodeParts.push(cabinGroup);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows";
  const faceOffset = 9e-3;
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabFrontZ0 - cabFrontZ1);
    const nY = (cabFrontZ0 - cabFrontZ1) / nLen;
    const nZ = (cabY1 - cabY0) / nLen;
    const tBot = 0.08;
    const tTop = 0.9;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.08;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.075;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tTop) + nZ * faceOffset;
    const wsGeo = createQuadGeometry(
      [-xBot, yBot, zBot],
      [xBot, yBot, zBot],
      [xTop, yTop, zTop],
      [-xTop, yTop, zTop]
    );
    const wsMesh = new THREE.Mesh(wsGeo, mats.glass);
    wsMesh.name = "windshield";
    windowsGroup.add(wsMesh);
  }
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabRearZ1 - cabRearZ0);
    const nY = (cabRearZ1 - cabRearZ0) / nLen;
    const nZ = -(cabY1 - cabY0) / nLen;
    const tBot = 0.14;
    const tTop = 0.87;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.1;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.095;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tTop) + nZ * faceOffset;
    const rwGeo = createQuadGeometry(
      [xBot, yBot, zBot],
      [-xBot, yBot, zBot],
      [-xTop, yTop, zTop],
      [xTop, yTop, zTop]
    );
    const rwMesh = new THREE.Mesh(rwGeo, mats.glass);
    rwMesh.name = "rear_window";
    windowsGroup.add(rwMesh);
    const wiperPivot = new THREE.Group();
    wiperPivot.position.set(0, yBot + 0.015, zBot - 0.016);
    const pivotCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.028, 0.032, 0.028, 6).rotateX(Math.PI / 2),
      mats.darkTrim
    );
    wiperPivot.add(pivotCap);
    const wiperBlade = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.026, 0.02),
      mats.darkTrim
    );
    wiperBlade.position.set(-0.18, 0.055, -8e-3);
    wiperBlade.rotation.z = -0.26;
    wiperPivot.rotation.x = Math.atan2(cabRearZ1 - cabRearZ0, cabY1 - cabY0);
    wiperPivot.add(wiperBlade);
    windowsGroup.add(wiperPivot);
  }
  for (const side of [1, -1]) {
    const tBot = 0.085;
    const tTop = 0.89;
    const eps = 0.011;
    const dFL = cabinSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, seamZ0, seamZ1, tBot, 0.08, eps);
    const dRL = cabinSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, seamZ0, seamZ1, tBot, 0.56, eps);
    const dRT = cabinSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, seamZ0, seamZ1, tTop, 0.56, eps);
    const dFT = cabinSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, seamZ0, seamZ1, tTop, 0.08, eps);
    const doorWinGeo = side === 1 ? createQuadGeometry(dFL, dRL, dRT, dFT) : createQuadGeometry(dRL, dFL, dFT, dRT);
    windowsGroup.add(new THREE.Mesh(doorWinGeo, mats.glass));
    const qFL = cabinSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, seamZ0, seamZ1, tBot, 0.62, eps);
    const qRL = cabinSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, seamZ0, seamZ1, tBot, 0.96, eps);
    const qRT = cabinSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, seamZ0, seamZ1, tTop, 0.96, eps);
    const qFT = cabinSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, seamZ0, seamZ1, tTop, 0.62, eps);
    const qtrWinGeo = side === 1 ? createQuadGeometry(qFL, qRL, qRT, qFT) : createQuadGeometry(qRL, qFL, qFT, qRT);
    windowsGroup.add(new THREE.Mesh(qtrWinGeo, mats.glass));
  }
  enableShadows2(windowsGroup, false, true);
  tagExplode2(windowsGroup, [0, 0.85, 0]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  const spoilerGroup = new THREE.Group();
  spoilerGroup.name = "roof_spoiler";
  const wingBladeGeo = new THREE.BoxGeometry(1.26, 0.065, 0.3);
  const wingBlade = new THREE.Mesh(wingBladeGeo, mats.bodyPaint);
  wingBlade.position.set(0, 1.485, -1.03);
  wingBlade.rotation.x = -0.26;
  spoilerGroup.add(wingBlade);
  const endplateProfile = [
    [-0.78, 1.36],
    [-1.03, 1.24],
    [-1.22, 1.49],
    [-1.18, 1.56],
    [-0.86, 1.47],
    [-0.78, 1.44]
  ];
  const endplateGeo = extrudeSideProfileX(endplateProfile, 0.05);
  for (const side of [1, -1]) {
    const ep = new THREE.Mesh(endplateGeo, mats.bodyPaint);
    ep.position.x = side * 0.608;
    spoilerGroup.add(ep);
  }
  enableShadows2(spoilerGroup);
  tagExplode2(spoilerGroup, [0, 0.95, -0.45]);
  bodyTiltGroup.add(spoilerGroup);
  explodeParts.push(spoilerGroup);
  const bumpersGroup = new THREE.Group();
  bumpersGroup.name = "bumpers";
  const frontBumper = new THREE.Mesh(
    new THREE.BoxGeometry(1.64, 0.095, 0.13),
    mats.bumperGray
  );
  frontBumper.position.set(0, 0.295, 1.468);
  bumpersGroup.add(frontBumper);
  const guardGeo = new THREE.BoxGeometry(0.105, 0.13, 0.158);
  for (const side of [1, -1]) {
    const fg = new THREE.Mesh(guardGeo, mats.bumperGray);
    fg.position.set(side * 0.49, 0.298, 1.472);
    bumpersGroup.add(fg);
  }
  const rearBumper = new THREE.Mesh(
    new THREE.BoxGeometry(1.64, 0.095, 0.13),
    mats.bumperGray
  );
  rearBumper.position.set(0, 0.305, -1.478);
  bumpersGroup.add(rearBumper);
  for (const side of [1, -1]) {
    const rg = new THREE.Mesh(guardGeo, mats.bumperGray);
    rg.position.set(side * 0.49, 0.308, -1.482);
    bumpersGroup.add(rg);
  }
  const plateFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.18, 0.03),
    mats.darkTrim
  );
  plateFrame.position.set(0, 0.56, -1.445);
  bumpersGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.15),
    mats.plateWhite
  );
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.56, -1.462);
  bumpersGroup.add(plateMesh);
  const exhaustGeo = new THREE.CylinderGeometry(0.052, 0.058, 0.28, 8, 1, true);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaustOuter = new THREE.Mesh(exhaustGeo, mats.chrome);
  exhaustOuter.position.set(-0.46, 0.23, -1.46);
  exhaustOuter.rotation.y = 0.08;
  bumpersGroup.add(exhaustOuter);
  const exhaustHole = new THREE.Mesh(
    new THREE.CircleGeometry(0.052, 8).rotateY(Math.PI),
    mats.wheelWell
  );
  exhaustHole.position.set(-0.47, 0.23, -1.595);
  exhaustHole.rotation.y = 0.08;
  bumpersGroup.add(exhaustHole);
  enableShadows2(bumpersGroup);
  tagExplode2(bumpersGroup, [0, -0.05, 0.45]);
  bodyTiltGroup.add(bumpersGroup);
  explodeParts.push(bumpersGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const hlHousingGeo = new THREE.CylinderGeometry(0.132, 0.142, 0.05, 10, 1, false);
  hlHousingGeo.rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.106, 10);
  for (const side of [1, -1]) {
    const housing = new THREE.Mesh(hlHousingGeo, mats.bumperGray);
    housing.position.set(side * 0.51, 0.54, 1.43);
    lightsGroup.add(housing);
    const lens = new THREE.Mesh(hlLensGeo, mats.headlight);
    lens.position.set(side * 0.51, 0.54, 1.458);
    lightsGroup.add(lens);
  }
  const markerGeo = new THREE.CircleGeometry(0.036, 6);
  for (const side of [1, -1]) {
    const marker = new THREE.Mesh(markerGeo, mats.amberMarker);
    marker.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    marker.position.set(side * 0.788, 0.485, 1.385);
    lightsGroup.add(marker);
  }
  const tlBezelGeo = new THREE.BoxGeometry(0.32, 0.125, 0.04);
  const tlRedGeo = new THREE.BoxGeometry(0.2, 0.092, 0.035);
  const tlAmberGeo = new THREE.BoxGeometry(0.075, 0.092, 0.035);
  for (const side of [1, -1]) {
    const cx = side * 0.53;
    const bezel = new THREE.Mesh(tlBezelGeo, mats.darkTrim);
    bezel.position.set(cx, 0.58, -1.445);
    lightsGroup.add(bezel);
    const redLens = new THREE.Mesh(tlRedGeo, mats.taillight);
    redLens.position.set(cx - side * 0.042, 0.58, -1.458);
    lightsGroup.add(redLens);
    const amberLens = new THREE.Mesh(tlAmberGeo, mats.amberMarker);
    amberLens.position.set(cx + side * 0.105, 0.58, -1.458);
    lightsGroup.add(amberLens);
  }
  tagExplode2(lightsGroup, [0, 0.05, 0.65]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const trimGroup = new THREE.Group();
  trimGroup.name = "mirrors_and_handles";
  const mirrorStalkGeo = new THREE.BoxGeometry(0.11, 0.035, 0.045);
  const mirrorCapGeo = new THREE.BoxGeometry(0.12, 0.1, 0.075);
  const mirrorGlassGeo = new THREE.PlaneGeometry(0.095, 0.072);
  const handleGeo = new THREE.BoxGeometry(0.045, 0.038, 0.21);
  for (const side of [1, -1]) {
    const mirrorUnit = new THREE.Group();
    mirrorUnit.name = side === 1 ? "mirror_left" : "mirror_right";
    mirrorUnit.position.set(side * 0.74, 0.855, 0.42);
    const stalk = new THREE.Mesh(mirrorStalkGeo, mats.bodyPaint);
    stalk.position.set(side * 0.05, -0.02, 0);
    stalk.rotation.z = side * 0.36;
    mirrorUnit.add(stalk);
    const cap = new THREE.Mesh(mirrorCapGeo, mats.bodyPaint);
    cap.position.set(side * 0.12, 0.025, 0);
    mirrorUnit.add(cap);
    const mGlass = new THREE.Mesh(mirrorGlassGeo, mats.chrome);
    mGlass.rotation.y = Math.PI;
    mGlass.position.set(side * 0.12, 0.025, -0.04);
    mirrorUnit.add(mGlass);
    trimGroup.add(mirrorUnit);
    const handle = new THREE.Mesh(handleGeo, mats.bumperGray);
    handle.position.set(side * (bodyHalfW + 0.015), 0.7, -0.1);
    trimGroup.add(handle);
  }
  enableShadows2(trimGroup);
  tagExplode2(trimGroup, [0, 0.25, 0.15]);
  bodyTiltGroup.add(trimGroup);
  explodeParts.push(trimGroup);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.79, z: frontAxleZ, width: 0.25, dish: 0.09, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.79, z: frontAxleZ, width: 0.25, dish: 0.09, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.81, z: rearAxleZ, width: 0.29, dish: 0.115, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.81, z: rearAxleZ, width: 0.29, dish: 0.115, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createDriftWheel({
      radius: wheelR,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMaterial: mats.tireRubber,
      rimLipMaterial: mats.rimLip,
      rimHubMaterial: mats.rimHub,
      radialSegments: 10
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wheelR, wp.z);
    tagExplode2(wheelGroup, [wp.side === "left" ? 0.55 : -0.55, 0, wp.isFront ? 0.15 : -0.15]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [mats.headlight],
    taillightMaterials: [mats.taillight],
    markerMaterials: [mats.amberMarker],
    stats,
    setLightsEnabled: (enabled) => {
      mats.headlight.emissiveIntensity = enabled ? 2 : 0.08;
      mats.taillight.emissiveIntensity = enabled ? 1.4 : 0.1;
      mats.amberMarker.emissiveIntensity = enabled ? 1.1 : 0.05;
    },
    setPaintColor: (hex) => {
      mats.bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      plateTex.dispose();
      for (const m of mats.all) {
        m.dispose();
      }
    }
  };
}

// src/three/models/iceCreamTruck.ts

function enableShadows3(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode3(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function createWaffleConeTexture(maxAnisotropy) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#e7bf76";
    ctx.fillRect(0, 0, size, size);
    const step = 32;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#b9833d";
    ctx.beginPath();
    for (let i = -size; i <= size * 2; i += step) {
      ctx.moveTo(i, 0);
      ctx.lineTo(i + size, size);
      ctx.moveTo(i, 0);
      ctx.lineTo(i - size, size);
    }
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#f5da9d";
    ctx.beginPath();
    for (let i = -size; i <= size * 2; i += step) {
      ctx.moveTo(i + 4, 0);
      ctx.lineTo(i + size + 4, size);
      ctx.moveTo(i - 4, 0);
      ctx.lineTo(i - size - 4, size);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1.5);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createPastelAwningTexture(maxAnisotropy) {
  const colors = ["#eba0bc", "#efe9c8", "#8fe0c6", "#eba0bc", "#efe9c8", "#8fe0c6"];
  const canvas = document.createElement("canvas");
  canvas.width = 240;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const w = canvas.width / colors.length;
    for (let i = 0; i < colors.length; i += 1) {
      ctx.fillStyle = colors[i];
      ctx.fillRect(i * w, 0, Math.ceil(w), 64);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createGrilleTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 176;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#534f4c";
    ctx.fillRect(0, 0, 256, 176);
    ctx.strokeStyle = "#cfc9be";
    ctx.lineWidth = 16;
    ctx.strokeRect(8, 8, 240, 160);
    const slats = 7;
    const step = 224 / (slats + 1);
    ctx.fillStyle = "#dbd5ca";
    for (let i = 1; i <= slats; i += 1) {
      ctx.fillRect(Math.round(16 + i * step - 7), 14, 14, 148);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createIcePlateTexture(maxAnisotropy, showHeader) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f3f1ea";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#7fc6b1";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    if (showHeader) {
      ctx.fillStyle = "#e795b4";
      ctx.fillRect(10, 10, 236, 30);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 20px Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("ICE CREAM", 128, 32);
      ctx.fillStyle = "#2d3b37";
      ctx.font = "bold 54px Arial, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText("ICE-14", 128, 86);
    } else {
      ctx.fillStyle = "#3b4a46";
      ctx.font = "bold 58px Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("ICE-14", 128, 66);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createIceWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, hubMat } = params;
  const hw = width / 2;
  const segs = 8;
  const wheelGroup = new THREE.Group();
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const rimOuterR = radius * 0.635;
  const rimInnerR = radius * 0.55;
  const lipX = hw * 0.92;
  const tirePts = [
    new THREE.Vector2(rimOuterR * 0.985, -lipX),
    new THREE.Vector2(radius, -hw * 0.72),
    new THREE.Vector2(radius, hw * 0.72),
    new THREE.Vector2(rimOuterR * 0.985, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  spinGroup.add(new THREE.Mesh(tireGeo, tireMat));
  const hubX = lipX * 0.85 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.02),
    new THREE.Vector2(rimInnerR, lipX * 1.04),
    new THREE.Vector2(rimInnerR * 0.95, hubX - 4e-3)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  spinGroup.add(new THREE.Mesh(rimGeo, rimMat));
  const discGeo = new THREE.CircleGeometry(rimInnerR * 0.99, segs);
  discGeo.rotateY(Math.PI / 2);
  const discMesh = new THREE.Mesh(discGeo, rimMat);
  discMesh.position.x = hubX;
  spinGroup.add(discMesh);
  const hubGeo = new THREE.CylinderGeometry(rimInnerR * 0.36, rimInnerR * 0.44, 0.055, 6);
  hubGeo.rotateZ(Math.PI / 2);
  const hubMesh = new THREE.Mesh(hubGeo, hubMat);
  hubMesh.position.x = hubX + 0.022;
  spinGroup.add(hubMesh);
  const backGeo = new THREE.CircleGeometry(rimOuterR * 1.02, segs);
  backGeo.rotateY(-Math.PI / 2);
  const backMesh = new THREE.Mesh(backGeo, tireMat);
  backMesh.position.x = -lipX;
  spinGroup.add(backMesh);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildIceCreamTruck(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const baseMintHex = options?.paintHex ?? "#8fe0c6";
  const waffleTex = createWaffleConeTexture(maxAniso);
  const awningTex = createPastelAwningTexture(maxAniso);
  const grilleTex = createGrilleTexture(maxAniso);
  const frontPlateTex = createIcePlateTexture(maxAniso, false);
  const rearPlateTex = createIcePlateTexture(maxAniso, true);
  const textures = [waffleTex, awningTex, grilleTex, frontPlateTex, rearPlateTex];
  const mintPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(baseMintHex),
    roughness: 0.46,
    metalness: 0.04,
    flatShading: true
  });
  const creamPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#efe9c8"),
    roughness: 0.48,
    metalness: 0.03,
    flatShading: true
  });
  const pinkStripe = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eba0bc"),
    roughness: 0.46,
    metalness: 0.03,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const awningMat = new THREE.MeshStandardMaterial({
    map: awningTex,
    roughness: 0.5,
    metalness: 0.02,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#7f94d8"),
    roughness: 0.22,
    metalness: 0.14,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const silverTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#bbb9b5"),
    roughness: 0.44,
    metalness: 0.28,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const bumperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#a6a4a0"),
    roughness: 0.48,
    metalness: 0.34,
    flatShading: true
  });
  const darkSeam = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#5f5c58"),
    roughness: 0.72,
    metalness: 0.1,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const waffleMat = new THREE.MeshStandardMaterial({
    map: waffleTex,
    roughness: 0.68,
    metalness: 0.02,
    flatShading: true
  });
  const strawberryScoopMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eb93b7"),
    roughness: 0.5,
    metalness: 0.02,
    flatShading: true
  });
  const vanillaScoopMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eef1f4"),
    roughness: 0.52,
    metalness: 0.02,
    flatShading: true
  });
  const grilleMat = new THREE.MeshStandardMaterial({
    map: grilleTex,
    roughness: 0.5,
    metalness: 0.22,
    flatShading: true
  });
  const frontPlateMat = new THREE.MeshStandardMaterial({
    map: frontPlateTex,
    roughness: 0.48,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const rearPlateMat = new THREE.MeshStandardMaterial({
    map: rearPlateTex,
    roughness: 0.48,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff5d6"),
    emissive: new THREE.Color("#ffd97a"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0.05,
    flatShading: true
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#de3434"),
    emissive: new THREE.Color("#c91818"),
    emissiveIntensity: 0.9,
    roughness: 0.24,
    metalness: 0.08,
    flatShading: true
  });
  const amberMarkerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f5a638"),
    emissive: new THREE.Color("#db8114"),
    emissiveIntensity: 0.48,
    roughness: 0.28,
    metalness: 0.05,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#474543"),
    roughness: 0.86,
    metalness: 0.06,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#b6b5b2"),
    roughness: 0.36,
    metalness: 0.42,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#d2d1ce"),
    roughness: 0.32,
    metalness: 0.48,
    flatShading: true
  });
  const exhaustMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6f737a"),
    roughness: 0.48,
    metalness: 0.56,
    flatShading: true
  });
  const underbodyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#303338"),
    roughness: 0.9,
    metalness: 0.08,
    flatShading: true
  });
  const allMaterials = [
    mintPaint,
    creamPaint,
    pinkStripe,
    awningMat,
    glass,
    silverTrim,
    bumperMat,
    darkSeam,
    waffleMat,
    strawberryScoopMat,
    vanillaScoopMat,
    grilleMat,
    frontPlateMat,
    rearPlateMat,
    headlightMat,
    taillightMat,
    amberMarkerMat,
    tireMat,
    rimMat,
    hubMat,
    exhaustMat,
    underbodyMat
  ];
  const bodyWidth = 1.48;
  const bodyHalfW = bodyWidth / 2;
  const rearZ = -1.56;
  const frontZ = 1.5;
  const cabFrontBaseZ = 0.86;
  const cabFrontTopZ = 0.56;
  const roofBottomY = 1.44;
  const roofTopY = 1.56;
  const beltMintTopY = 0.51;
  const stripeTopY = 0.6;
  const hoodRearY = 0.85;
  const hoodFrontY = 0.76;
  const underY = 0.17;
  const frontAxleZ = 0.96;
  const rearAxleZ = -1.04;
  const wheelR = 0.255;
  const wheelWidth = 0.21;
  const wheelTrackX = 0.765;
  const wheelGroundY = wheelR;
  const root = new THREE.Group();
  root.name = "ice_cream_truck_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const lowerGroup = new THREE.Group();
  lowerGroup.name = "lower_body";
  tagExplode3(lowerGroup, [0, -0.06, 0]);
  bodyTiltGroup.add(lowerGroup);
  explodeParts.push(lowerGroup);
  const floorPan = new THREE.Mesh(
    new THREE.PlaneGeometry(bodyWidth - 0.12, frontZ - rearZ - 0.1),
    underbodyMat
  );
  floorPan.rotation.x = Math.PI / 2;
  floorPan.position.set(0, underY - 2e-3, (frontZ + rearZ) / 2);
  lowerGroup.add(floorPan);
  const mintSkirt = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth, beltMintTopY - underY, frontZ - rearZ),
    mintPaint
  );
  mintSkirt.position.set(0, (underY + beltMintTopY) / 2, (frontZ + rearZ) / 2);
  lowerGroup.add(mintSkirt);
  const hoodSlopeGeo = new THREE.BufferGeometry();
  {
    const xL = -bodyHalfW;
    const xR = bodyHalfW;
    const zB = cabFrontBaseZ;
    const zF = frontZ;
    const y0 = beltMintTopY;
    const yB = hoodRearY;
    const yF = hoodFrontY;
    const v = [
      [xR, y0, zF],
      [xL, y0, zF],
      [xL, y0, zB],
      [xR, y0, zB],
      [xR, yF, zF],
      [xL, yF, zF],
      [xL, yB, zB],
      [xR, yB, zB]
    ];
    const quads = [
      [1, 0, 4, 5],
      [0, 3, 7, 4],
      [2, 1, 5, 6],
      [5, 4, 7, 6]
    ];
    const pos = [];
    for (const [a, b, c, d] of quads) {
      pos.push(...v[a], ...v[b], ...v[c], ...v[a], ...v[c], ...v[d]);
    }
    hoodSlopeGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    hoodSlopeGeo.computeVertexNormals();
  }
  const hoodBlock = new THREE.Mesh(hoodSlopeGeo, creamPaint);
  hoodBlock.name = "front_hood";
  lowerGroup.add(hoodBlock);
  const upperGroup = new THREE.Group();
  upperGroup.name = "upper_body";
  tagExplode3(upperGroup, [0, 0.24, 0]);
  bodyTiltGroup.add(upperGroup);
  explodeParts.push(upperGroup);
  const upperShape = new THREE.BufferGeometry();
  {
    const xL = -bodyHalfW;
    const xR = bodyHalfW;
    const zR = rearZ;
    const zFB = cabFrontBaseZ;
    const zFT = cabFrontTopZ;
    const y0 = beltMintTopY;
    const y1 = roofBottomY;
    const v = [
      [xR, y0, zFB],
      [xL, y0, zFB],
      [xL, y0, zR],
      [xR, y0, zR],
      [xR, y1, zFT],
      [xL, y1, zFT],
      [xL, y1, zR],
      [xR, y1, zR]
    ];
    const quads = [
      [1, 0, 4, 5],
      [3, 2, 6, 7],
      [0, 3, 7, 4],
      [2, 1, 5, 6],
      [5, 4, 7, 6]
    ];
    const pos = [];
    for (const [a, b, c, d] of quads) {
      pos.push(...v[a], ...v[b], ...v[c], ...v[a], ...v[c], ...v[d]);
    }
    upperShape.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    upperShape.computeVertexNormals();
  }
  const upperBodyMesh = new THREE.Mesh(upperShape, creamPaint);
  upperBodyMesh.name = "cargo_and_cab_shell";
  upperGroup.add(upperBodyMesh);
  const stripeH = stripeTopY - beltMintTopY;
  const stripeY = (beltMintTopY + stripeTopY) / 2;
  const rearStripe = new THREE.Mesh(
    new THREE.PlaneGeometry(bodyWidth, stripeH),
    pinkStripe
  );
  rearStripe.rotation.y = Math.PI;
  rearStripe.position.set(0, stripeY, rearZ - 4e-3);
  upperGroup.add(rearStripe);
  for (const side of [1, -1]) {
    const cargoStripe = new THREE.Mesh(new THREE.PlaneGeometry(1.54, stripeH), pinkStripe);
    cargoStripe.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    cargoStripe.position.set(side * (bodyHalfW + 4e-3), stripeY, -0.79);
    upperGroup.add(cargoStripe);
    const noseStripe = new THREE.Mesh(new THREE.PlaneGeometry(1, stripeH), pinkStripe);
    noseStripe.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    noseStripe.position.set(side * (bodyHalfW + 4e-3), stripeY, 1);
    upperGroup.add(noseStripe);
  }
  const roofCap = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth + 0.03, roofTopY - roofBottomY, cabFrontTopZ - rearZ + 0.04),
    mintPaint
  );
  roofCap.position.set(0, (roofBottomY + roofTopY) / 2, (cabFrontTopZ + rearZ) / 2 + 0.01);
  roofCap.name = "mint_roof_cap";
  upperGroup.add(roofCap);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  tagExplode3(fendersGroup, [0, 0.08, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const fenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.28,
    outerRadius: 0.4,
    width: 0.19,
    topFlat: 0.34,
    bottomY: underY - wheelGroundY,
    segments: 3
  });
  for (const [z, side, name] of [
    [frontAxleZ, 1, "fender_fl"],
    [frontAxleZ, -1, "fender_fr"],
    [rearAxleZ, 1, "fender_rl"],
    [rearAxleZ, -1, "fender_rr"]
  ]) {
    const fMesh = new THREE.Mesh(fenderGeo, mintPaint);
    fMesh.name = name;
    if (side === 1) {
      fMesh.position.set(bodyHalfW - 0.02, wheelGroundY, z);
    } else {
      fMesh.rotation.y = Math.PI;
      fMesh.position.set(-(bodyHalfW - 0.02), wheelGroundY, z);
    }
    fendersGroup.add(fMesh);
  }
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows_and_doors";
  tagExplode3(windowsGroup, [0, 0.14, 0.1]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  {
    const eps = 8e-3;
    const dz = cabFrontTopZ - cabFrontBaseZ;
    const dy = roofBottomY - hoodRearY;
    const len = Math.hypot(dz, dy);
    const ny = -dz / len;
    const nz = dy / len;
    const wHalf = bodyHalfW - 0.085;
    const pAt = (t, x) => [
      x,
      THREE.MathUtils.lerp(hoodRearY + 0.04, roofBottomY - 0.05, t) + ny * eps,
      THREE.MathUtils.lerp(cabFrontBaseZ - 0.015, cabFrontTopZ + 0.015, t) + nz * eps
    ];
    const wsMesh = new THREE.Mesh(
      createQuadGeometry(pAt(0, -wHalf), pAt(0, wHalf), pAt(1, wHalf), pAt(1, -wHalf)),
      glass
    );
    wsMesh.name = "front_windshield";
    windowsGroup.add(wsMesh);
  }
  const handleGeo = new THREE.BoxGeometry(0.032, 0.026, 0.1);
  const doorFrameGeo = new THREE.PlaneGeometry(0.52, 1.13);
  const doorGlassGeo = new THREE.PlaneGeometry(0.36, 0.48);
  const winFrameGeo = new THREE.PlaneGeometry(1.02, 0.48);
  const winPaneGeo = new THREE.PlaneGeometry(0.95, 0.41);
  const mullionGeo = new THREE.PlaneGeometry(0.036, 0.42);
  const sillGeo = new THREE.BoxGeometry(0.052, 0.036, 1.04);
  for (const side of [1, -1]) {
    const rotY = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    const doorFrame = new THREE.Mesh(doorFrameGeo, mintPaint);
    doorFrame.rotation.y = rotY;
    doorFrame.position.set(side * (bodyHalfW + 6e-3), 0.84, 0.24);
    windowsGroup.add(doorFrame);
    const doorGlass = new THREE.Mesh(doorGlassGeo, glass);
    doorGlass.rotation.y = rotY;
    doorGlass.position.set(side * (bodyHalfW + 0.011), 1.1, 0.24);
    windowsGroup.add(doorGlass);
    const handle = new THREE.Mesh(handleGeo, silverTrim);
    handle.position.set(side * (bodyHalfW + 0.02), 0.72, 0.06);
    windowsGroup.add(handle);
    const qX = side * (bodyHalfW + 9e-3);
    const qFL = [qX, 0.86, 0.79];
    const qRL = [qX, 0.86, 0.54];
    const qRT = [qX, 1.34, 0.54];
    const qFT = [qX, 1.34, 0.59];
    windowsGroup.add(
      new THREE.Mesh(
        side === 1 ? createQuadGeometry(qFL, qRL, qRT, qFT) : createQuadGeometry(qRL, qFL, qFT, qRT),
        glass
      )
    );
    const winZ = -0.78;
    const winY = 0.99;
    const frameBack = new THREE.Mesh(winFrameGeo, silverTrim);
    frameBack.rotation.y = rotY;
    frameBack.position.set(side * (bodyHalfW + 6e-3), winY, winZ);
    windowsGroup.add(frameBack);
    const winPane = new THREE.Mesh(winPaneGeo, glass);
    winPane.rotation.y = rotY;
    winPane.position.set(side * (bodyHalfW + 0.011), winY, winZ);
    windowsGroup.add(winPane);
    const mullion = new THREE.Mesh(mullionGeo, silverTrim);
    mullion.rotation.y = rotY;
    mullion.position.set(side * (bodyHalfW + 0.015), winY, winZ);
    windowsGroup.add(mullion);
    const sill = new THREE.Mesh(sillGeo, silverTrim);
    sill.position.set(side * (bodyHalfW + 0.022), winY - 0.228, winZ);
    windowsGroup.add(sill);
  }
  const rearSeam = new THREE.Mesh(new THREE.PlaneGeometry(0.022, 0.78), darkSeam);
  rearSeam.rotation.y = Math.PI;
  rearSeam.position.set(0, 0.995, rearZ - 6e-3);
  windowsGroup.add(rearSeam);
  const rFrameGeo = new THREE.PlaneGeometry(0.38, 0.36);
  const rGlassGeo = new THREE.PlaneGeometry(0.31, 0.29);
  for (const side of [1, -1]) {
    const rWinFrame = new THREE.Mesh(rFrameGeo, silverTrim);
    rWinFrame.rotation.y = Math.PI;
    rWinFrame.position.set(side * 0.3, 1.07, rearZ - 6e-3);
    windowsGroup.add(rWinFrame);
    const rWinGlass = new THREE.Mesh(rGlassGeo, glass);
    rWinGlass.rotation.y = Math.PI;
    rWinGlass.position.set(side * 0.3, 1.07, rearZ - 0.011);
    windowsGroup.add(rWinGlass);
    const rHandle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.085, 0.024), silverTrim);
    rHandle.position.set(side * 0.085, 0.74, rearZ - 0.014);
    windowsGroup.add(rHandle);
  }
  const awningGroup = new THREE.Group();
  awningGroup.name = "serving_awnings";
  tagExplode3(awningGroup, [0, 0.22, 0]);
  bodyTiltGroup.add(awningGroup);
  explodeParts.push(awningGroup);
  const stripeMats = [pinkStripe, creamPaint, mintPaint, pinkStripe, creamPaint, mintPaint];
  const awningTotalW = 1.06;
  const stripeW = awningTotalW / stripeMats.length;
  const awningDepth = 0.21;
  const awningZStart = -0.78 - awningTotalW / 2;
  const canopyGeo = new THREE.BoxGeometry(awningTotalW, 0.032, awningDepth).rotateY(Math.PI / 2);
  const tabGeo = new THREE.CircleGeometry(stripeW * 0.5, 4, Math.PI, Math.PI);
  const sideMatAwning = new THREE.MeshStandardMaterial({
    map: awningTex,
    roughness: 0.5,
    metalness: 0.02,
    flatShading: true,
    side: THREE.DoubleSide
  });
  const tabMats = stripeMats.map(
    (m) => new THREE.MeshStandardMaterial({
      color: m.color.clone(),
      roughness: 0.5,
      metalness: 0.02,
      side: THREE.DoubleSide
    })
  );
  allMaterials.push(sideMatAwning, ...tabMats);
  for (const side of [1, -1]) {
    const sideAwning = new THREE.Group();
    sideAwning.position.set(side * (bodyHalfW + 8e-3), 1.32, 0);
    const tilt = side === 1 ? -0.45 : 0.45;
    const canopy = new THREE.Mesh(canopyGeo, sideMatAwning);
    canopy.position.set(side * (awningDepth * 0.45), -0.04, -0.78);
    canopy.rotation.z = tilt;
    sideAwning.add(canopy);
    const outerX = side * (awningDepth * 0.9);
    for (let i = 0; i < stripeMats.length; i += 1) {
      const zCenter = awningZStart + (i + 0.5) * stripeW;
      const tab = new THREE.Mesh(tabGeo, tabMats[i]);
      tab.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
      tab.position.set(outerX, -0.088, zCenter);
      sideAwning.add(tab);
    }
    awningGroup.add(sideAwning);
  }
  const coneGroup = new THREE.Group();
  coneGroup.name = "roof_ice_cream_cone";
  tagExplode3(coneGroup, [0, 0.62, 0]);
  bodyTiltGroup.add(coneGroup);
  explodeParts.push(coneGroup);
  const icePivot = new THREE.Group();
  const coneTiltX = -0.31;
  icePivot.position.set(0, roofTopY + 0.275, -0.18);
  icePivot.rotation.x = coneTiltX;
  coneGroup.add(icePivot);
  const waffleConeGeo = new THREE.ConeGeometry(0.24, 0.92, 8, 1);
  waffleConeGeo.rotateX(-Math.PI / 2);
  const waffleCone = new THREE.Mesh(waffleConeGeo, waffleMat);
  waffleCone.position.set(0, 0, -0.44);
  waffleCone.name = "waffle_cone";
  icePivot.add(waffleCone);
  const pinkPts = [
    new THREE.Vector2(0.01, -0.22),
    new THREE.Vector2(0.25, -0.2),
    new THREE.Vector2(0.34, -0.06),
    new THREE.Vector2(0.345, 0.08),
    new THREE.Vector2(0.25, 0.21),
    new THREE.Vector2(0.01, 0.23)
  ];
  const pinkScoopGeo = new THREE.LatheGeometry(pinkPts, 8);
  pinkScoopGeo.rotateX(Math.PI / 2);
  const pinkScoop = new THREE.Mesh(pinkScoopGeo, strawberryScoopMat);
  pinkScoop.position.set(0, 0.015, 0.14);
  pinkScoop.name = "strawberry_scoop";
  icePivot.add(pinkScoop);
  const whiteScoopGeo = new THREE.SphereGeometry(0.235, 8, 4);
  whiteScoopGeo.scale(0.98, 0.96, 1.04);
  const whiteScoop = new THREE.Mesh(whiteScoopGeo, vanillaScoopMat);
  whiteScoop.position.set(0, 0.03, 0.42);
  whiteScoop.name = "vanilla_scoop";
  icePivot.add(whiteScoop);
  const bumpersGroup = new THREE.Group();
  bumpersGroup.name = "bumpers_and_grille";
  tagExplode3(bumpersGroup, [0, -0.06, 0.16]);
  bodyTiltGroup.add(bumpersGroup);
  explodeParts.push(bumpersGroup);
  const grilleMesh = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.31, 0.036), grilleMat);
  grilleMesh.position.set(0, 0.45, frontZ + 0.012);
  bumpersGroup.add(grilleMesh);
  const frontBumper = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth + 0.1, 0.12, 0.14),
    bumperMat
  );
  frontBumper.position.set(0, 0.23, frontZ + 0.065);
  bumpersGroup.add(frontBumper);
  for (const side of [1, -1]) {
    const fBumperette = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.165, 0.085), bumperMat);
    fBumperette.position.set(side * 0.42, 0.255, frontZ + 0.095);
    bumpersGroup.add(fBumperette);
    const rBumperette = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.155, 0.08), bumperMat);
    rBumperette.position.set(side * 0.42, 0.255, rearZ - 0.082);
    bumpersGroup.add(rBumperette);
  }
  const fPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.145), frontPlateMat);
  fPlate.position.set(0, 0.23, frontZ + 0.14);
  bumpersGroup.add(fPlate);
  const rearBumper = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth + 0.1, 0.12, 0.13),
    bumperMat
  );
  rearBumper.position.set(0, 0.23, rearZ - 0.055);
  bumpersGroup.add(rearBumper);
  const rPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.195), rearPlateMat);
  rPlate.rotation.y = Math.PI;
  rPlate.position.set(0, 0.46, rearZ - 0.015);
  bumpersGroup.add(rPlate);
  const exhaustGeo = new THREE.CylinderGeometry(0.036, 0.04, 0.16, 6, 1, true);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaust = new THREE.Mesh(exhaustGeo, exhaustMat);
  exhaust.position.set(0.46, 0.155, rearZ - 0.065);
  bumpersGroup.add(exhaust);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  tagExplode3(lightsGroup, [0, 0.04, 0.2]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const hlBezelGeo = new THREE.CylinderGeometry(0.128, 0.128, 0.036, 8, 1, true);
  hlBezelGeo.rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.112, 8);
  const markerGeo = new THREE.PlaneGeometry(0.09, 0.058);
  for (const side of [1, -1]) {
    const bezel = new THREE.Mesh(hlBezelGeo, silverTrim);
    bezel.position.set(side * 0.48, 0.46, frontZ + 0.016);
    lightsGroup.add(bezel);
    const lens = new THREE.Mesh(hlLensGeo, headlightMat);
    lens.position.set(side * 0.48, 0.46, frontZ + 0.034);
    lightsGroup.add(lens);
    const tlFrame = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.11), darkSeam);
    tlFrame.rotation.y = Math.PI;
    tlFrame.position.set(side * 0.49, 0.48, rearZ - 8e-3);
    lightsGroup.add(tlFrame);
    const tlLens = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.078), taillightMat);
    tlLens.rotation.y = Math.PI;
    tlLens.position.set(side * 0.49, 0.48, rearZ - 0.014);
    lightsGroup.add(tlLens);
    const fMarker = new THREE.Mesh(markerGeo, amberMarkerMat);
    fMarker.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    fMarker.position.set(side * (bodyHalfW + 8e-3), 0.65, frontZ - 0.07);
    lightsGroup.add(fMarker);
  }
  const mirrorsGroup = new THREE.Group();
  mirrorsGroup.name = "side_mirrors";
  tagExplode3(mirrorsGroup, [0, 0.12, 0.04]);
  bodyTiltGroup.add(mirrorsGroup);
  explodeParts.push(mirrorsGroup);
  for (const side of [1, -1]) {
    const mirrorUnit = new THREE.Group();
    mirrorUnit.name = side === 1 ? "mirror_left" : "mirror_right";
    mirrorUnit.position.set(side * bodyHalfW, 0.9, 0.56);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.026, 0.026), silverTrim);
    arm.position.set(side * 0.05, 0, 0);
    mirrorUnit.add(arm);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.14, 0.1), creamPaint);
    housing.position.set(side * 0.105, 0.045, 0);
    mirrorUnit.add(housing);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.115), glass);
    face.rotation.y = Math.PI;
    face.position.set(side * 0.105, 0.045, -0.054);
    mirrorUnit.add(face);
    mirrorsGroup.add(mirrorUnit);
  }
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelDefs = [
    { name: "wheel_fl", x: wheelTrackX, z: frontAxleZ, side: "left", isFront: true, offset: [0.36, -0.05, 0.14] },
    { name: "wheel_fr", x: -wheelTrackX, z: frontAxleZ, side: "right", isFront: true, offset: [-0.36, -0.05, 0.14] },
    { name: "wheel_rl", x: wheelTrackX, z: rearAxleZ, side: "left", isFront: false, offset: [0.36, -0.05, -0.14] },
    { name: "wheel_rr", x: -wheelTrackX, z: rearAxleZ, side: "right", isFront: false, offset: [-0.36, -0.05, -0.14] }
  ];
  for (const def of wheelDefs) {
    const { wheelGroup, spinGroup } = createIceWheel({
      radius: wheelR,
      width: wheelWidth,
      dishDepth: 0.065,
      side: def.side,
      tireMat,
      rimMat,
      hubMat
    });
    wheelGroup.name = def.name;
    wheelGroup.position.set(def.x, wheelGroundY, def.z);
    tagExplode3(wheelGroup, def.offset);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (def.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  enableShadows3(root, true, true);
  const stats = computeObjectStats(root);
  const setLightsEnabled = (enabled) => {
    headlightMat.emissiveIntensity = enabled ? 1.55 : 0.06;
    taillightMat.emissiveIntensity = enabled ? 0.9 : 0.06;
    amberMarkerMat.emissiveIntensity = enabled ? 0.48 : 0.05;
  };
  const setPaintColor = (hex) => {
    mintPaint.color.set(hex);
  };
  const dispose = () => {
    disposeGeometries(root);
    for (const mat of allMaterials) {
      mat.dispose();
    }
    for (const tex of textures) {
      tex.dispose();
    }
  };
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlightMat],
    taillightMaterials: [taillightMat],
    markerMaterials: [amberMarkerMat],
    stats,
    setLightsEnabled,
    setPaintColor,
    dispose
  };
}

// src/three/models/microKei.ts

function createTaperedPrism3(params) {
  const { y0, zFront0, zRear0, halfW0, y1, zFront1, zRear1, halfW1 } = params;
  const v = [
    [halfW0, y0, zFront0],
    [-halfW0, y0, zFront0],
    [-halfW0, y0, zRear0],
    [halfW0, y0, zRear0],
    [halfW1, y1, zFront1],
    [-halfW1, y1, zFront1],
    [-halfW1, y1, zRear1],
    [halfW1, y1, zRear1]
  ];
  const quads = [
    [1, 0, 4, 5],
    [3, 2, 6, 7],
    [0, 3, 7, 4],
    [2, 1, 5, 6],
    [5, 4, 7, 6],
    [2, 3, 0, 1]
  ];
  const positions = [];
  const uvs = [];
  for (const [a, b, c, d] of quads) {
    const pA = v[a];
    const pB = v[b];
    const pC = v[c];
    const pD = v[d];
    positions.push(
      pA[0],
      pA[1],
      pA[2],
      pB[0],
      pB[1],
      pB[2],
      pC[0],
      pC[1],
      pC[2],
      pA[0],
      pA[1],
      pA[2],
      pC[0],
      pC[1],
      pC[2],
      pD[0],
      pD[1],
      pD[2]
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
function cabinSidePoint3(side, halfW0, halfW1, y0, y1, zFront0, zFront1, zRear0, zRear1, tHeight, uFrontToRear, outwardOffset) {
  const y = THREE.MathUtils.lerp(y0, y1, tHeight);
  const halfW = THREE.MathUtils.lerp(halfW0, halfW1, tHeight) + outwardOffset;
  const zFront = THREE.MathUtils.lerp(zFront0, zFront1, tHeight);
  const zRear = THREE.MathUtils.lerp(zRear0, zRear1, tHeight);
  const z = THREE.MathUtils.lerp(zFront, zRear, uFrontToRear);
  return [side * halfW, y, z];
}
function enableShadows4(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode4(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function createKnobbyTreadTexture(maxAnisotropy) {
  const w = 512;
  const h = 128;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = w;
  colorCanvas.height = h;
  const cctx = colorCanvas.getContext("2d");
  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = w;
  bumpCanvas.height = h;
  const bctx = bumpCanvas.getContext("2d");
  if (cctx && bctx) {
    cctx.fillStyle = "#25272b";
    cctx.fillRect(0, 0, w, h);
    bctx.fillStyle = "#181818";
    bctx.fillRect(0, 0, w, h);
    cctx.fillStyle = "#383a3f";
    cctx.fillRect(0, 0, w, h * 0.14);
    cctx.fillRect(0, h * 0.86, w, h * 0.14);
    const cols = 10;
    const step = w / cols;
    const midY = h * 0.5;
    const halfGap = h * 0.045;
    const lugW = step * 0.62;
    const slant = step * 0.36;
    const drawLug = (ctx, fill, xBase, yEdge, yInner, slantOffset) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(xBase + slantOffset, yEdge);
      ctx.lineTo(xBase + slantOffset + lugW, yEdge);
      ctx.lineTo(xBase + lugW, yInner);
      ctx.lineTo(xBase, yInner);
      ctx.closePath();
      ctx.fill();
    };
    for (let i = -1; i <= cols; i += 1) {
      const x = i * step;
      drawLug(cctx, "#474a50", x, h * 0.14, midY - halfGap, -slant);
      drawLug(bctx, "#efefef", x, h * 0.14, midY - halfGap, -slant);
      const xs = x + step * 0.5;
      drawLug(cctx, "#474a50", xs, h * 0.86, midY + halfGap, -slant);
      drawLug(bctx, "#efefef", xs, h * 0.86, midY + halfGap, -slant);
      drawLug(cctx, "#3f4247", x, h * 0.08, h * 0.17, -slant * 0.7);
      drawLug(bctx, "#b8b8b8", x, h * 0.08, h * 0.17, -slant * 0.7);
      drawLug(cctx, "#3f4247", xs, h * 0.92, h * 0.83, -slant * 0.7);
      drawLug(bctx, "#b8b8b8", xs, h * 0.92, h * 0.83, -slant * 0.7);
    }
  }
  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = maxAnisotropy;
  map.needsUpdate = true;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.ClampToEdgeWrapping;
  bumpMap.needsUpdate = true;
  return { map, bumpMap };
}
function createGrilleTexture2(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#3c3b38";
    ctx.fillRect(0, 0, 256, 96);
    ctx.strokeStyle = "#68655e";
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 248, 88);
    ctx.fillStyle = "#5c5a54";
    for (let y = 18; y <= 76; y += 16) {
      ctx.fillRect(10, y, 236, 7);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createKeiPlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#ecc94b";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#2d3748";
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 244, 116);
    ctx.fillStyle = "#1a202c";
    ctx.font = "bold 24px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("TOKYO 50", 128, 38);
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("KEI-02", 128, 84);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createKeiDriftWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, spokeMat } = params;
  const segs = 10;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.6;
  const rimInnerR = radius * 0.5;
  const shoulderR = radius * 0.94;
  const lipX = halfW * 0.88;
  const tirePts = [
    new THREE.Vector2(rimOuterR, -lipX),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.66),
    new THREE.Vector2(radius, halfW * 0.66),
    new THREE.Vector2(shoulderR, halfW),
    new THREE.Vector2(rimOuterR, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.55 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.04),
    new THREE.Vector2(rimInnerR, lipX * 1.06),
    new THREE.Vector2(rimInnerR * 0.96, hubX)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const backDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rimInnerR * 0.98, segs).rotateY(Math.PI / 2),
    tireMat
  );
  backDisc.position.x = hubX - 0.01;
  spinGroup.add(backDisc);
  const spokeGeo = new THREE.BoxGeometry(0.032, rimInnerR * 0.92, 0.045);
  for (let i = 0; i < 3; i += 1) {
    const spoke = new THREE.Mesh(spokeGeo, spokeMat);
    spoke.scale.y = 2;
    spoke.position.x = hubX + 0.018;
    spoke.rotation.x = i * Math.PI / 3;
    spinGroup.add(spoke);
  }
  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.068, 0.05, 6).rotateZ(-Math.PI / 2),
    rimMat
  );
  hubCap.position.x = hubX + 0.028;
  spinGroup.add(hubCap);
  const innerCap = new THREE.Mesh(
    new THREE.CircleGeometry(rimOuterR * 0.99, 6).rotateY(-Math.PI / 2),
    tireMat
  );
  innerCap.position.x = -lipX;
  spinGroup.add(innerCap);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildMicroKei(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options?.paintHex ?? "#8cc248"),
    roughness: 0.44,
    metalness: 0.12,
    flatShading: true
  });
  const roofCream = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eae4c8"),
    roughness: 0.52,
    metalness: 0.03,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6474c4"),
    roughness: 0.26,
    metalness: 0.14,
    flatShading: true
  });
  const trimCharcoal = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#625f58"),
    roughness: 0.68,
    metalness: 0.16,
    flatShading: true
  });
  const darkTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2c2d30"),
    roughness: 0.85,
    metalness: 0.08,
    flatShading: true
  });
  const wheelWell = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#14171c"),
    roughness: 0.95,
    metalness: 0,
    flatShading: true
  });
  const tread = createKnobbyTreadTexture(maxAniso);
  const tireMat = new THREE.MeshStandardMaterial({
    map: tread.map,
    bumpMap: tread.bumpMap,
    bumpScale: 0.04,
    roughness: 0.92,
    metalness: 0.03,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#4d4942"),
    roughness: 0.36,
    metalness: 0.6,
    flatShading: true
  });
  const spokeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#5f584d"),
    roughness: 0.38,
    metalness: 0.58,
    flatShading: true
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#d2d8e0"),
    roughness: 0.2,
    metalness: 0.88,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff2cb"),
    emissive: new THREE.Color("#ffc44f"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0
  });
  const taillight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e0303e"),
    emissive: new THREE.Color("#d11b2a"),
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.05
  });
  const amberMarker = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f58c28"),
    emissive: new THREE.Color("#ff7b12"),
    emissiveIntensity: 1.1,
    roughness: 0.3,
    metalness: 0.02
  });
  const grilleTex = createGrilleTexture2(maxAniso);
  const grilleMat = new THREE.MeshStandardMaterial({
    map: grilleTex,
    roughness: 0.65,
    metalness: 0.25,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const plateTex = createKeiPlateTexture(maxAniso);
  const plateMat = new THREE.MeshStandardMaterial({
    map: plateTex,
    roughness: 0.55,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const allMaterials = [
    bodyPaint,
    roofCream,
    glass,
    trimCharcoal,
    darkTrim,
    wheelWell,
    tireMat,
    rimMat,
    spokeMat,
    chrome,
    headlight,
    taillight,
    amberMarker,
    grilleMat,
    plateMat
  ];
  const root = new THREE.Group();
  root.name = "micro_kei_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelR = 0.33;
  const frontAxleZ = 0.78;
  const rearAxleZ = -0.76;
  const bodyHalfW = 0.73;
  const bodyWidth = bodyHalfW * 2;
  const beltlineY = 0.8;
  const lowerBodyGroup = new THREE.Group();
  lowerBodyGroup.name = "lower_body";
  const hullProfile = [
    [-1.22, 0.24],
    [-1.27, 0.29],
    [-1.28, 0.72],
    [-1.18, 0.8],
    // cute stubby trunk deck!
    [0.48, 0.8],
    [1.18, 0.7],
    [1.26, 0.62],
    [1.26, 0.29],
    [1.2, 0.24],
    // Front wheel well cutout (center z=0.78, y=0.33)
    [1.13, 0.24],
    [1.11, 0.46],
    [0.98, 0.65],
    [0.78, 0.69],
    [0.58, 0.65],
    [0.45, 0.46],
    [0.43, 0.24],
    // Sill between wheels
    [-0.41, 0.24],
    // Rear wheel well cutout (center z=-0.76, y=0.33)
    [-0.43, 0.46],
    [-0.56, 0.65],
    [-0.76, 0.69],
    [-0.96, 0.65],
    [-1.09, 0.46],
    [-1.11, 0.24]
  ];
  const hullMesh = new THREE.Mesh(
    extrudeSideProfileX(hullProfile, bodyWidth),
    bodyPaint
  );
  hullMesh.name = "hull_shell";
  lowerBodyGroup.add(hullMesh);
  const hoodCrease = new THREE.Mesh(
    new THREE.BoxGeometry(0.86, 0.022, 0.56),
    bodyPaint
  );
  hoodCrease.position.set(0, 0.748, 0.82);
  hoodCrease.rotation.x = 0.14;
  lowerBodyGroup.add(hoodCrease);
  const innerCore = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 0.46, 2.34),
    wheelWell
  );
  innerCore.position.set(0, 0.47, 0.01);
  lowerBodyGroup.add(innerCore);
  const sillGeo = new THREE.BoxGeometry(0.08, 0.065, 0.88);
  for (const side of [1, -1]) {
    const sill = new THREE.Mesh(sillGeo, trimCharcoal);
    sill.position.set(side * (bodyHalfW + 0.02), 0.265, 0.01);
    lowerBodyGroup.add(sill);
  }
  const undertray = new THREE.Mesh(
    new THREE.BoxGeometry(1.36, 0.055, 0.88),
    darkTrim
  );
  undertray.position.set(0, 0.245, 0.01);
  lowerBodyGroup.add(undertray);
  enableShadows4(lowerBodyGroup);
  tagExplode4(lowerBodyGroup, [0, 0, 0]);
  bodyTiltGroup.add(lowerBodyGroup);
  explodeParts.push(lowerBodyGroup);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  const frontFenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.365,
    outerRadius: 0.47,
    topFlat: 0.4,
    bottomY: -0.075,
    width: 0.14,
    segments: 4
  });
  const rearFenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.365,
    outerRadius: 0.485,
    topFlat: 0.42,
    bottomY: -0.075,
    width: 0.165,
    segments: 4
  });
  const fL = new THREE.Mesh(frontFenderGeo, bodyPaint);
  fL.position.set(bodyHalfW - 0.01, wheelR, frontAxleZ);
  fendersGroup.add(fL);
  const fR = new THREE.Mesh(frontFenderGeo, bodyPaint);
  fR.rotation.y = Math.PI;
  fR.position.set(-(bodyHalfW - 0.01), wheelR, frontAxleZ);
  fendersGroup.add(fR);
  const rL = new THREE.Mesh(rearFenderGeo, bodyPaint);
  rL.position.set(bodyHalfW - 0.01, wheelR, rearAxleZ);
  fendersGroup.add(rL);
  const rR = new THREE.Mesh(rearFenderGeo, bodyPaint);
  rR.rotation.y = Math.PI;
  rR.position.set(-(bodyHalfW - 0.01), wheelR, rearAxleZ);
  fendersGroup.add(rR);
  enableShadows4(fendersGroup);
  tagExplode4(fendersGroup, [0, 0.14, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const cabinGroup = new THREE.Group();
  cabinGroup.name = "cabin_greenhouse";
  const cabY0 = beltlineY - 0.01;
  const cabY1 = 1.43;
  const cabHalfW0 = 0.695;
  const cabHalfW1 = 0.575;
  const cabFrontZ0 = 0.49;
  const cabFrontZ1 = 0.21;
  const cabRearZ0 = -0.96;
  const cabRearZ1 = -0.71;
  const cabinMesh = new THREE.Mesh(
    createTaperedPrism3({
      y0: cabY0,
      y1: cabY1,
      halfW0: cabHalfW0,
      halfW1: cabHalfW1,
      zFront0: cabFrontZ0,
      zFront1: cabFrontZ1,
      zRear0: cabRearZ0,
      zRear1: cabRearZ1
    }),
    bodyPaint
  );
  cabinMesh.name = "cabin_pillars";
  cabinGroup.add(cabinMesh);
  const roofCapMesh = new THREE.Mesh(
    createTaperedPrism3({
      y0: cabY1 - 4e-3,
      y1: cabY1 + 0.075,
      halfW0: cabHalfW1 + 5e-3,
      halfW1: cabHalfW1 - 0.06,
      zFront0: cabFrontZ1 + 5e-3,
      zFront1: cabFrontZ1 - 0.09,
      zRear0: cabRearZ1 - 5e-3,
      zRear1: cabRearZ1 + 0.08
    }),
    roofCream
  );
  roofCapMesh.name = "cream_roof_cap";
  cabinGroup.add(roofCapMesh);
  enableShadows4(cabinGroup);
  tagExplode4(cabinGroup, [0, 0.52, 0]);
  bodyTiltGroup.add(cabinGroup);
  explodeParts.push(cabinGroup);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows";
  const faceOffset = 0.01;
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabFrontZ0 - cabFrontZ1);
    const nY = (cabFrontZ0 - cabFrontZ1) / nLen;
    const nZ = (cabY1 - cabY0) / nLen;
    const tBot = 0.09;
    const tTop = 0.89;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.075;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.07;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tTop) + nZ * faceOffset;
    const ws = new THREE.Mesh(
      createQuadGeometry(
        [-xBot, yBot, zBot],
        [xBot, yBot, zBot],
        [xTop, yTop, zTop],
        [-xTop, yTop, zTop]
      ),
      glass
    );
    ws.name = "windshield";
    windowsGroup.add(ws);
  }
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabRearZ1 - cabRearZ0);
    const nY = (cabRearZ1 - cabRearZ0) / nLen;
    const nZ = -(cabY1 - cabY0) / nLen;
    const tBot = 0.11;
    const tTop = 0.88;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.085;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.08;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tTop) + nZ * faceOffset;
    const rw = new THREE.Mesh(
      createQuadGeometry(
        [xBot, yBot, zBot],
        [-xBot, yBot, zBot],
        [-xTop, yTop, zTop],
        [xTop, yTop, zTop]
      ),
      glass
    );
    rw.name = "rear_window";
    windowsGroup.add(rw);
  }
  for (const side of [1, -1]) {
    const tBot = 0.09;
    const tTop = 0.89;
    const eps = 0.011;
    const dFL = cabinSidePoint3(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.09, eps);
    const dRL = cabinSidePoint3(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.55, eps);
    const dRT = cabinSidePoint3(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.55, eps);
    const dFT = cabinSidePoint3(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.09, eps);
    windowsGroup.add(
      new THREE.Mesh(
        side === 1 ? createQuadGeometry(dFL, dRL, dRT, dFT) : createQuadGeometry(dRL, dFL, dFT, dRT),
        glass
      )
    );
    const qFL = cabinSidePoint3(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.62, eps);
    const qRL = cabinSidePoint3(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.9, eps);
    const qRT = cabinSidePoint3(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.9, eps);
    const qFT = cabinSidePoint3(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.62, eps);
    windowsGroup.add(
      new THREE.Mesh(
        side === 1 ? createQuadGeometry(qFL, qRL, qRT, qFT) : createQuadGeometry(qRL, qFL, qFT, qRT),
        glass
      )
    );
  }
  enableShadows4(windowsGroup, false, true);
  tagExplode4(windowsGroup, [0, 0.8, 0]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  const spoilerGroup = new THREE.Group();
  spoilerGroup.name = "ducktail_spoiler";
  const duckProfile = [
    [-1.12, 0.77],
    [-1.24, 0.74],
    [-1.33, 0.84],
    [-1.27, 0.89],
    [-1.12, 0.81]
  ];
  const duckMesh = new THREE.Mesh(extrudeSideProfileX(duckProfile, 1.3), bodyPaint);
  spoilerGroup.add(duckMesh);
  enableShadows4(spoilerGroup);
  tagExplode4(spoilerGroup, [0, 0.35, -0.55]);
  bodyTiltGroup.add(spoilerGroup);
  explodeParts.push(spoilerGroup);
  const bumpersGroup = new THREE.Group();
  bumpersGroup.name = "bumpers_and_grille";
  const frontBumper = new THREE.Mesh(
    new THREE.BoxGeometry(1.56, 0.085, 0.12),
    trimCharcoal
  );
  frontBumper.position.set(0, 0.325, 1.298);
  bumpersGroup.add(frontBumper);
  const grilleMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.68, 0.19),
    grilleMat
  );
  grilleMesh.position.set(0, 0.5, 1.268);
  bumpersGroup.add(grilleMesh);
  const badgeMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.105, 0.095, 0.025),
    bodyPaint
  );
  badgeMesh.position.set(0, 0.5, 1.278);
  bumpersGroup.add(badgeMesh);
  const rearBumper = new THREE.Mesh(
    new THREE.BoxGeometry(1.56, 0.085, 0.12),
    trimCharcoal
  );
  rearBumper.position.set(0, 0.325, -1.308);
  bumpersGroup.add(rearBumper);
  const plateFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.4, 0.21, 0.028),
    darkTrim
  );
  plateFrame.position.set(0, 0.54, -1.28);
  bumpersGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.18),
    plateMat
  );
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.54, -1.296);
  bumpersGroup.add(plateMesh);
  const exhaustOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(0.046, 0.052, 0.22, 8, 1, true).rotateX(Math.PI / 2),
    chrome
  );
  exhaustOuter.position.set(-0.42, 0.245, -1.29);
  exhaustOuter.rotation.y = 0.06;
  bumpersGroup.add(exhaustOuter);
  const exhaustHole = new THREE.Mesh(
    new THREE.CircleGeometry(0.046, 8).rotateY(Math.PI),
    wheelWell
  );
  exhaustHole.position.set(-0.426, 0.245, -1.398);
  exhaustHole.rotation.y = 0.06;
  bumpersGroup.add(exhaustHole);
  enableShadows4(bumpersGroup);
  tagExplode4(bumpersGroup, [0, -0.04, 0.42]);
  bodyTiltGroup.add(bumpersGroup);
  explodeParts.push(bumpersGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const hlBezelGeo = new THREE.CylinderGeometry(0.138, 0.148, 0.05, 10, 1, false).rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.112, 10);
  for (const side of [1, -1]) {
    const bezel = new THREE.Mesh(hlBezelGeo, trimCharcoal);
    bezel.position.set(side * 0.51, 0.51, 1.26);
    lightsGroup.add(bezel);
    const lens = new THREE.Mesh(hlLensGeo, headlight);
    lens.position.set(side * 0.51, 0.51, 1.288);
    lightsGroup.add(lens);
  }
  const tlBezelGeo = new THREE.BoxGeometry(0.28, 0.13, 0.036);
  const tlRedGeo = new THREE.BoxGeometry(0.17, 0.095, 0.032);
  const tlAmberGeo = new THREE.BoxGeometry(0.07, 0.095, 0.032);
  for (const side of [1, -1]) {
    const cx = side * 0.51;
    const bezel = new THREE.Mesh(tlBezelGeo, darkTrim);
    bezel.position.set(cx, 0.56, -1.278);
    lightsGroup.add(bezel);
    const redLens = new THREE.Mesh(tlRedGeo, taillight);
    redLens.position.set(cx - side * 0.038, 0.56, -1.29);
    lightsGroup.add(redLens);
    const amberLens = new THREE.Mesh(tlAmberGeo, amberMarker);
    amberLens.position.set(cx + side * 0.09, 0.56, -1.29);
    lightsGroup.add(amberLens);
  }
  tagExplode4(lightsGroup, [0, 0.04, 0.62]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const trimGroup = new THREE.Group();
  trimGroup.name = "mirrors_and_handles";
  const stalkGeo = new THREE.BoxGeometry(0.115, 0.028, 0.036);
  const capGeo = new THREE.BoxGeometry(0.13, 0.095, 0.068);
  const mGlassGeo = new THREE.PlaneGeometry(0.1, 0.07);
  const handleGeo = new THREE.BoxGeometry(0.042, 0.034, 0.18);
  for (const side of [1, -1]) {
    const mirrorUnit = new THREE.Group();
    mirrorUnit.name = side === 1 ? "mirror_left" : "mirror_right";
    mirrorUnit.position.set(side * 0.7, 0.84, 0.36);
    const stalk = new THREE.Mesh(stalkGeo, trimCharcoal);
    stalk.position.set(side * 0.055, -0.015, 0);
    stalk.rotation.z = side * 0.42;
    mirrorUnit.add(stalk);
    const cap = new THREE.Mesh(capGeo, trimCharcoal);
    cap.position.set(side * 0.135, 0.03, 0);
    mirrorUnit.add(cap);
    const mGlass = new THREE.Mesh(mGlassGeo, chrome);
    mGlass.rotation.y = Math.PI;
    mGlass.position.set(side * 0.135, 0.03, -0.036);
    mirrorUnit.add(mGlass);
    trimGroup.add(mirrorUnit);
    const handle = new THREE.Mesh(handleGeo, trimCharcoal);
    handle.position.set(side * (bodyHalfW + 0.015), 0.71, -0.1);
    trimGroup.add(handle);
  }
  enableShadows4(trimGroup);
  tagExplode4(trimGroup, [0, 0.22, 0.14]);
  bodyTiltGroup.add(trimGroup);
  explodeParts.push(trimGroup);
  const wheelGroundY = wheelR * Math.cos(Math.PI / 10);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.765, z: frontAxleZ, width: 0.26, dish: 0.085, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.765, z: frontAxleZ, width: 0.26, dish: 0.085, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.79, z: rearAxleZ, width: 0.3, dish: 0.11, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.79, z: rearAxleZ, width: 0.3, dish: 0.11, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createKeiDriftWheel({
      radius: wheelR,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMat,
      rimMat,
      spokeMat
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wheelGroundY, wp.z);
    tagExplode4(wheelGroup, [wp.side === "left" ? 0.55 : -0.55, 0, wp.isFront ? 0.14 : -0.14]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlight],
    taillightMaterials: [taillight],
    markerMaterials: [amberMarker],
    stats,
    setLightsEnabled: (enabled) => {
      headlight.emissiveIntensity = enabled ? 1.55 : 0.08;
      taillight.emissiveIntensity = enabled ? 1.4 : 0.1;
      amberMarker.emissiveIntensity = enabled ? 1.1 : 0.05;
    },
    setPaintColor: (hex) => {
      bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      tread.map.dispose();
      tread.bumpMap.dispose();
      grilleTex.dispose();
      plateTex.dispose();
      for (const m of allMaterials) {
        m.dispose();
      }
    }
  };
}

// src/three/models/miniAmbulance.ts

function enableShadows5(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode5(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function createGrilleTexture3(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 176;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#534f4c";
    ctx.fillRect(0, 0, 256, 176);
    ctx.strokeStyle = "#d5d2cc";
    ctx.lineWidth = 16;
    ctx.strokeRect(8, 8, 240, 160);
    const slats = 7;
    const step = 224 / (slats + 1);
    ctx.fillStyle = "#e4e2dc";
    for (let i = 1; i <= slats; i += 1) {
      ctx.fillRect(Math.round(16 + i * step - 7), 14, 14, 148);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createAmbulanceStripeTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#ce2f38";
    ctx.fillRect(0, 0, 512, 64);
    ctx.fillStyle = "#f5f7fa";
    ctx.font = "bold 42px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("AMBULANCE", 256, 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createRedCrossTexture(maxAnisotropy) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = "#ce2f38";
    ctx.fillRect(88, 22, 80, 212);
    ctx.fillRect(22, 88, 212, 80);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createAmbulancePlateTexture(maxAnisotropy, showHeader) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f3f5f8";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#ce2f38";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    if (showHeader) {
      ctx.fillStyle = "#ce2f38";
      ctx.fillRect(10, 10, 236, 30);
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 20px Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("RESCUE EMS", 128, 32);
      ctx.fillStyle = "#20262e";
      ctx.font = "bold 54px Arial, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText("AMB-15", 128, 86);
    } else {
      ctx.fillStyle = "#20262e";
      ctx.font = "bold 58px Arial, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("AMB-15", 128, 66);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createAmbulanceWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, hubMat } = params;
  const hw = width / 2;
  const segs = 8;
  const wheelGroup = new THREE.Group();
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const rimOuterR = radius * 0.635;
  const rimInnerR = radius * 0.55;
  const lipX = hw * 0.92;
  const tirePts = [
    new THREE.Vector2(rimOuterR * 0.985, -lipX),
    new THREE.Vector2(radius, -hw * 0.72),
    new THREE.Vector2(radius, hw * 0.72),
    new THREE.Vector2(rimOuterR * 0.985, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  spinGroup.add(new THREE.Mesh(tireGeo, tireMat));
  const hubX = lipX * 0.85 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.02),
    new THREE.Vector2(rimInnerR, lipX * 1.04),
    new THREE.Vector2(rimInnerR * 0.95, hubX - 4e-3)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  spinGroup.add(new THREE.Mesh(rimGeo, rimMat));
  const discGeo = new THREE.CircleGeometry(rimInnerR * 0.99, segs);
  discGeo.rotateY(Math.PI / 2);
  const discMesh = new THREE.Mesh(discGeo, rimMat);
  discMesh.position.x = hubX;
  spinGroup.add(discMesh);
  const hubGeo = new THREE.CylinderGeometry(rimInnerR * 0.36, rimInnerR * 0.44, 0.055, 6);
  hubGeo.rotateZ(Math.PI / 2);
  const hubMesh = new THREE.Mesh(hubGeo, hubMat);
  hubMesh.position.x = hubX + 0.022;
  spinGroup.add(hubMesh);
  const backGeo = new THREE.CircleGeometry(rimOuterR * 1.02, segs);
  backGeo.rotateY(-Math.PI / 2);
  const backMesh = new THREE.Mesh(backGeo, tireMat);
  backMesh.position.x = -lipX;
  spinGroup.add(backMesh);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildMiniAmbulance(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const baseWhiteHex = options?.paintHex ?? "#edf0f4";
  const grilleTex = createGrilleTexture3(maxAniso);
  const stripeTex = createAmbulanceStripeTexture(maxAniso);
  const crossTex = createRedCrossTexture(maxAniso);
  const frontPlateTex = createAmbulancePlateTexture(maxAniso, false);
  const rearPlateTex = createAmbulancePlateTexture(maxAniso, true);
  const textures = [
    grilleTex,
    stripeTex,
    crossTex,
    frontPlateTex,
    rearPlateTex
  ];
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(baseWhiteHex),
    roughness: 0.44,
    metalness: 0.04,
    flatShading: true
  });
  const redStripe = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#ce2f38"),
    roughness: 0.44,
    metalness: 0.04,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const ambulanceBannerMat = new THREE.MeshStandardMaterial({
    map: stripeTex,
    roughness: 0.44,
    metalness: 0.04,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const redCrossMat = new THREE.MeshStandardMaterial({
    map: crossTex,
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.42,
    metalness: 0.03,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#8096dc"),
    roughness: 0.22,
    metalness: 0.14,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const silverTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#b8bcc2"),
    roughness: 0.4,
    metalness: 0.34,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const bumperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#a4a6aa"),
    roughness: 0.46,
    metalness: 0.36,
    flatShading: true
  });
  const darkSeam = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#4a4f57"),
    roughness: 0.72,
    metalness: 0.12,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const grilleMat = new THREE.MeshStandardMaterial({
    map: grilleTex,
    roughness: 0.5,
    metalness: 0.22,
    flatShading: true
  });
  const frontPlateMat = new THREE.MeshStandardMaterial({
    map: frontPlateTex,
    roughness: 0.48,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const rearPlateMat = new THREE.MeshStandardMaterial({
    map: rearPlateTex,
    roughness: 0.48,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff5d6"),
    emissive: new THREE.Color("#ffd97a"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0.05,
    flatShading: true
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#de3434"),
    emissive: new THREE.Color("#c91818"),
    emissiveIntensity: 0.9,
    roughness: 0.24,
    metalness: 0.08,
    flatShading: true
  });
  const amberMarkerMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f5a638"),
    emissive: new THREE.Color("#db8114"),
    emissiveIntensity: 0.55,
    roughness: 0.28,
    metalness: 0.05,
    flatShading: true
  });
  const beaconRedMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#ff545c"),
    emissive: new THREE.Color("#f22938"),
    emissiveIntensity: 1.5,
    roughness: 0.2,
    metalness: 0.05,
    flatShading: true
  });
  const beaconBlueMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#5cb8ff"),
    emissive: new THREE.Color("#2185ff"),
    emissiveIntensity: 1.5,
    roughness: 0.2,
    metalness: 0.05,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#444649"),
    roughness: 0.86,
    metalness: 0.06,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#b6b9be"),
    roughness: 0.36,
    metalness: 0.44,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#7c8087"),
    roughness: 0.36,
    metalness: 0.48,
    flatShading: true
  });
  const exhaustMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6f737a"),
    roughness: 0.48,
    metalness: 0.56,
    flatShading: true
  });
  const underbodyMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2d3036"),
    roughness: 0.9,
    metalness: 0.08,
    flatShading: true
  });
  const allMaterials = [
    bodyPaint,
    redStripe,
    ambulanceBannerMat,
    redCrossMat,
    glass,
    silverTrim,
    bumperMat,
    darkSeam,
    grilleMat,
    frontPlateMat,
    rearPlateMat,
    headlightMat,
    taillightMat,
    amberMarkerMat,
    beaconRedMat,
    beaconBlueMat,
    tireMat,
    rimMat,
    hubMat,
    exhaustMat,
    underbodyMat
  ];
  const bodyWidth = 1.46;
  const bodyHalfW = bodyWidth / 2;
  const rearZ = -1.56;
  const frontZ = 1.5;
  const boxFrontZ = -0.14;
  const cabFrontBaseZ = 0.82;
  const cabFrontTopZ = 0.54;
  const underY = 0.16;
  const beltY = 0.68;
  const hoodRearY = 0.76;
  const hoodFrontY = 0.68;
  const cabRoofY = 1.43;
  const boxTopY = 1.56;
  const frontAxleZ = 0.98;
  const rearAxleZ = -1.04;
  const wheelR = 0.255;
  const wheelWidth = 0.215;
  const wheelTrackX = 0.76;
  const wheelGroundY = wheelR;
  const root = new THREE.Group();
  root.name = "mini_ambulance_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const lowerGroup = new THREE.Group();
  lowerGroup.name = "lower_body";
  tagExplode5(lowerGroup, [0, -0.06, 0]);
  bodyTiltGroup.add(lowerGroup);
  explodeParts.push(lowerGroup);
  const floorPan = new THREE.Mesh(
    new THREE.PlaneGeometry(bodyWidth - 0.12, frontZ - rearZ - 0.1),
    underbodyMat
  );
  floorPan.rotation.x = Math.PI / 2;
  floorPan.position.set(0, underY - 2e-3, (frontZ + rearZ) / 2);
  lowerGroup.add(floorPan);
  const lowerSlab = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth, beltY - underY, frontZ - rearZ),
    bodyPaint
  );
  lowerSlab.position.set(0, (underY + beltY) / 2, (frontZ + rearZ) / 2);
  lowerGroup.add(lowerSlab);
  const hoodSlopeGeo = new THREE.BufferGeometry();
  {
    const xL = -bodyHalfW;
    const xR = bodyHalfW;
    const zB = cabFrontBaseZ;
    const zF = frontZ;
    const y0 = beltY;
    const yB = hoodRearY;
    const yF = hoodFrontY;
    const v = [
      [xR, y0, zF],
      [xL, y0, zF],
      [xL, y0, zB],
      [xR, y0, zB],
      [xR, yF, zF],
      [xL, yF, zF],
      [xL, yB, zB],
      [xR, yB, zB]
    ];
    const quads = [
      [1, 0, 4, 5],
      [0, 3, 7, 4],
      [2, 1, 5, 6],
      [5, 4, 7, 6]
    ];
    const pos = [];
    for (const [a, b, c, d] of quads) {
      pos.push(...v[a], ...v[b], ...v[c], ...v[a], ...v[c], ...v[d]);
    }
    hoodSlopeGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    hoodSlopeGeo.computeVertexNormals();
  }
  const hoodMesh = new THREE.Mesh(hoodSlopeGeo, bodyPaint);
  hoodMesh.name = "front_hood";
  lowerGroup.add(hoodMesh);
  const upperGroup = new THREE.Group();
  upperGroup.name = "cab_and_patient_box";
  tagExplode5(upperGroup, [0, 0.24, 0]);
  bodyTiltGroup.add(upperGroup);
  explodeParts.push(upperGroup);
  const cabGeo = new THREE.BufferGeometry();
  {
    const w0 = bodyHalfW;
    const w1 = bodyHalfW - 0.05;
    const y0 = beltY;
    const y1 = cabRoofY;
    const zFB = cabFrontBaseZ;
    const zFT = cabFrontTopZ;
    const zR = boxFrontZ;
    const v = [
      [w0, y0, zFB],
      // 0 FRB
      [-w0, y0, zFB],
      // 1 FLB
      [-w0, y0, zR],
      // 2 RLB
      [w0, y0, zR],
      // 3 RRB
      [w1, y1, zFT],
      // 4 FRT
      [-w1, y1, zFT],
      // 5 FLT
      [-w1, y1, zR],
      // 6 RLT
      [w1, y1, zR]
      // 7 RRT
    ];
    const quads = [
      [1, 0, 4, 5],
      // sloped windshield front
      [0, 3, 7, 4],
      // right side (+X)
      [2, 1, 5, 6],
      // left side (-X)
      [5, 4, 7, 6]
      // cab roof
    ];
    const pos = [];
    for (const [a, b, c, d] of quads) {
      pos.push(...v[a], ...v[b], ...v[c], ...v[a], ...v[c], ...v[d]);
    }
    cabGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    cabGeo.computeVertexNormals();
  }
  const cabMesh = new THREE.Mesh(cabGeo, bodyPaint);
  cabMesh.name = "cab_shell";
  upperGroup.add(cabMesh);
  const patientBoxLen = boxFrontZ - rearZ;
  const patientBoxH = boxTopY - beltY;
  const patientBox = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth, patientBoxH, patientBoxLen),
    bodyPaint
  );
  patientBox.position.set(0, (beltY + boxTopY) / 2, (boxFrontZ + rearZ) / 2);
  patientBox.name = "patient_box";
  upperGroup.add(patientBox);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  tagExplode5(fendersGroup, [0, 0.08, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const fenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.285,
    outerRadius: 0.41,
    width: 0.19,
    topFlat: 0.34,
    bottomY: underY - wheelGroundY,
    segments: 3
  });
  for (const [z, side, name] of [
    [frontAxleZ, 1, "fender_fl"],
    [frontAxleZ, -1, "fender_fr"],
    [rearAxleZ, 1, "fender_rl"],
    [rearAxleZ, -1, "fender_rr"]
  ]) {
    const fMesh = new THREE.Mesh(fenderGeo, bodyPaint);
    fMesh.name = name;
    if (side === 1) {
      fMesh.position.set(bodyHalfW - 0.02, wheelGroundY, z);
    } else {
      fMesh.rotation.y = Math.PI;
      fMesh.position.set(-(bodyHalfW - 0.02), wheelGroundY, z);
    }
    fendersGroup.add(fMesh);
  }
  const liveryGroup = new THREE.Group();
  liveryGroup.name = "ambulance_livery";
  tagExplode5(liveryGroup, [0, 0.16, 0]);
  bodyTiltGroup.add(liveryGroup);
  explodeParts.push(liveryGroup);
  const boxHalfW = bodyHalfW;
  const crossGeo = new THREE.PlaneGeometry(0.56, 0.56);
  const bannerGeo = new THREE.PlaneGeometry(1.38, 0.145);
  const upperStripeCabGeo = new THREE.PlaneGeometry(1.6, 0.135);
  const lowerStripeCabGeo = new THREE.PlaneGeometry(0.92, 0.145);
  for (const side of [1, -1]) {
    const rotY = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    const sideCross = new THREE.Mesh(crossGeo, redCrossMat);
    sideCross.rotation.y = rotY;
    sideCross.position.set(side * (boxHalfW + 5e-3), 1.15, -0.85);
    liveryGroup.add(sideCross);
    const boxBanner = new THREE.Mesh(bannerGeo, ambulanceBannerMat);
    boxBanner.rotation.y = rotY;
    boxBanner.position.set(side * (boxHalfW + 5e-3), 0.615, -0.85);
    liveryGroup.add(boxBanner);
    const cabUpperStripe = new THREE.Mesh(upperStripeCabGeo, redStripe);
    cabUpperStripe.rotation.y = rotY;
    cabUpperStripe.position.set(side * (bodyHalfW + 5e-3), 0.6, 0.66);
    liveryGroup.add(cabUpperStripe);
    const cabLowerStripe = new THREE.Mesh(lowerStripeCabGeo, redStripe);
    cabLowerStripe.rotation.y = rotY;
    cabLowerStripe.position.set(side * (bodyHalfW + 5e-3), 0.34, -0.03);
    liveryGroup.add(cabLowerStripe);
  }
  const rearStripeBand = new THREE.Mesh(
    new THREE.PlaneGeometry(bodyWidth, 0.145),
    redStripe
  );
  rearStripeBand.rotation.y = Math.PI;
  rearStripeBand.position.set(0, 0.615, rearZ - 5e-3);
  liveryGroup.add(rearStripeBand);
  const rearCross = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.28), redCrossMat);
  rearCross.rotation.y = Math.PI;
  rearCross.position.set(0, 1.38, rearZ - 8e-3);
  liveryGroup.add(rearCross);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows_and_doors";
  tagExplode5(windowsGroup, [0, 0.14, 0.08]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  {
    const eps = 9e-3;
    const dz = cabFrontTopZ - cabFrontBaseZ;
    const dy = cabRoofY - hoodRearY;
    const len = Math.hypot(dz, dy);
    const ny = -dz / len;
    const nz = dy / len;
    const pAt = (t, xFrac) => {
      const halfW = THREE.MathUtils.lerp(bodyHalfW, bodyHalfW - 0.05, t) - 0.08;
      return [
        xFrac * halfW,
        THREE.MathUtils.lerp(hoodRearY + 0.03, cabRoofY - 0.06, t) + ny * eps,
        THREE.MathUtils.lerp(cabFrontBaseZ - 0.015, cabFrontTopZ + 0.015, t) + nz * eps
      ];
    };
    const wsMesh = new THREE.Mesh(
      createQuadGeometry(pAt(0, -1), pAt(0, 1), pAt(1, 1), pAt(1, -1)),
      glass
    );
    wsMesh.name = "front_windshield";
    windowsGroup.add(wsMesh);
  }
  const sideHandleGeo = new THREE.BoxGeometry(0.034, 0.026, 0.12);
  for (const side of [1, -1]) {
    const xAt = (t) => side * (THREE.MathUtils.lerp(bodyHalfW, bodyHalfW - 0.05, t) + 8e-3);
    const fBL = [xAt(0.08), 0.74, 0.73];
    const fRL = [xAt(0.08), 0.74, 0.25];
    const fRT = [xAt(0.92), 1.36, 0.25];
    const fFT = [xAt(0.92), 1.36, 0.5];
    windowsGroup.add(
      new THREE.Mesh(
        side === 1 ? createQuadGeometry(fBL, fRL, fRT, fFT) : createQuadGeometry(fRL, fBL, fFT, fRT),
        glass
      )
    );
    const rBL = [xAt(0.08), 0.74, 0.17];
    const rRL = [xAt(0.08), 0.74, -0.09];
    const rRT = [xAt(0.92), 1.36, -0.09];
    const rFT = [xAt(0.92), 1.36, 0.17];
    windowsGroup.add(
      new THREE.Mesh(
        side === 1 ? createQuadGeometry(rBL, rRL, rRT, rFT) : createQuadGeometry(rRL, rBL, rFT, rRT),
        glass
      )
    );
    const handle = new THREE.Mesh(sideHandleGeo, silverTrim);
    handle.position.set(side * (bodyHalfW + 0.018), 0.475, 0.18);
    windowsGroup.add(handle);
  }
  const rearSeam = new THREE.Mesh(new THREE.PlaneGeometry(0.024, 0.56), darkSeam);
  rearSeam.rotation.y = Math.PI;
  rearSeam.position.set(0, 0.965, rearZ - 6e-3);
  windowsGroup.add(rearSeam);
  const rWinFrameGeo = new THREE.PlaneGeometry(0.42, 0.42);
  const rWinGlassGeo = new THREE.PlaneGeometry(0.35, 0.35);
  for (const side of [1, -1]) {
    const rFrame = new THREE.Mesh(rWinFrameGeo, silverTrim);
    rFrame.rotation.y = Math.PI;
    rFrame.position.set(side * 0.35, 1.07, rearZ - 6e-3);
    windowsGroup.add(rFrame);
    const rGlass = new THREE.Mesh(rWinGlassGeo, glass);
    rGlass.rotation.y = Math.PI;
    rGlass.position.set(side * 0.35, 1.07, rearZ - 0.011);
    windowsGroup.add(rGlass);
    const rHandle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.026), silverTrim);
    rHandle.position.set(side * 0.1, 0.78, rearZ - 0.014);
    windowsGroup.add(rHandle);
  }
  const lightbarGroup = new THREE.Group();
  lightbarGroup.name = "roof_lightbar";
  tagExplode5(lightbarGroup, [0, 0.44, 0]);
  bodyTiltGroup.add(lightbarGroup);
  explodeParts.push(lightbarGroup);
  const lbBase = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.04, 0.22), darkSeam);
  lbBase.position.set(0, cabRoofY + 0.02, 0.3);
  lightbarGroup.add(lbBase);
  const lbRed = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.095, 0.19), beaconRedMat);
  lbRed.position.set(0.255, cabRoofY + 0.088, 0.3);
  lightbarGroup.add(lbRed);
  const lbCenter = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.09, 0.185), silverTrim);
  lbCenter.position.set(0, cabRoofY + 0.085, 0.3);
  lightbarGroup.add(lbCenter);
  const lbBlue = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.095, 0.19), beaconBlueMat);
  lbBlue.position.set(-0.255, cabRoofY + 0.088, 0.3);
  lightbarGroup.add(lbBlue);
  const bumpersGroup = new THREE.Group();
  bumpersGroup.name = "bumpers_and_grille";
  tagExplode5(bumpersGroup, [0, -0.06, 0.16]);
  bodyTiltGroup.add(bumpersGroup);
  explodeParts.push(bumpersGroup);
  const grilleMesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.036), grilleMat);
  grilleMesh.position.set(0, 0.44, frontZ + 0.012);
  bumpersGroup.add(grilleMesh);
  const frontBumper = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth + 0.1, 0.12, 0.14),
    bumperMat
  );
  frontBumper.position.set(0, 0.22, frontZ + 0.065);
  bumpersGroup.add(frontBumper);
  const rearBumper = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth + 0.12, 0.12, 0.14),
    bumperMat
  );
  rearBumper.position.set(0, 0.22, rearZ - 0.06);
  bumpersGroup.add(rearBumper);
  for (const side of [1, -1]) {
    const fBumperette = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.165, 0.085), bumperMat);
    fBumperette.position.set(side * 0.42, 0.245, frontZ + 0.095);
    bumpersGroup.add(fBumperette);
    const rBumperette = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.16, 0.085), bumperMat);
    rBumperette.position.set(side * 0.42, 0.245, rearZ - 0.085);
    bumpersGroup.add(rBumperette);
  }
  const fPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.145), frontPlateMat);
  fPlate.position.set(0, 0.22, frontZ + 0.14);
  bumpersGroup.add(fPlate);
  const rPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.195), rearPlateMat);
  rPlate.rotation.y = Math.PI;
  rPlate.position.set(0, 0.42, rearZ - 0.015);
  bumpersGroup.add(rPlate);
  const exhaustGeo = new THREE.CylinderGeometry(0.036, 0.04, 0.16, 6, 1, true);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaust = new THREE.Mesh(exhaustGeo, exhaustMat);
  exhaust.position.set(0.46, 0.145, rearZ - 0.065);
  bumpersGroup.add(exhaust);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  tagExplode5(lightsGroup, [0, 0.04, 0.2]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const hlBezelGeo = new THREE.CylinderGeometry(0.128, 0.128, 0.036, 8, 1, true);
  hlBezelGeo.rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.112, 8);
  const markerGeo = new THREE.CircleGeometry(0.038, 6);
  for (const side of [1, -1]) {
    const bezel = new THREE.Mesh(hlBezelGeo, silverTrim);
    bezel.position.set(side * 0.49, 0.44, frontZ + 0.016);
    lightsGroup.add(bezel);
    const lens = new THREE.Mesh(hlLensGeo, headlightMat);
    lens.position.set(side * 0.49, 0.44, frontZ + 0.034);
    lightsGroup.add(lens);
    const fMarker = new THREE.Mesh(markerGeo, amberMarkerMat);
    fMarker.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    fMarker.position.set(side * (bodyHalfW + 8e-3), 0.42, 1.455);
    lightsGroup.add(fMarker);
    const tlFrame = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.115), darkSeam);
    tlFrame.rotation.y = Math.PI;
    tlFrame.position.set(side * 0.5, 0.43, rearZ - 8e-3);
    lightsGroup.add(tlFrame);
    const tlLens = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.082), taillightMat);
    tlLens.rotation.y = Math.PI;
    tlLens.position.set(side * 0.5, 0.43, rearZ - 0.014);
    lightsGroup.add(tlLens);
  }
  const mirrorsGroup = new THREE.Group();
  mirrorsGroup.name = "side_mirrors";
  tagExplode5(mirrorsGroup, [0, 0.12, 0.04]);
  bodyTiltGroup.add(mirrorsGroup);
  explodeParts.push(mirrorsGroup);
  for (const side of [1, -1]) {
    const mirrorUnit = new THREE.Group();
    mirrorUnit.name = side === 1 ? "mirror_left" : "mirror_right";
    mirrorUnit.position.set(side * bodyHalfW, 0.78, 0.62);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.026, 0.026), silverTrim);
    arm.position.set(side * 0.05, 0, 0);
    mirrorUnit.add(arm);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.135, 0.095), bodyPaint);
    housing.position.set(side * 0.105, 0.045, 0);
    mirrorUnit.add(housing);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.11), glass);
    face.rotation.y = Math.PI;
    face.position.set(side * 0.105, 0.045, -0.052);
    mirrorUnit.add(face);
    mirrorsGroup.add(mirrorUnit);
  }
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelDefs = [
    { name: "wheel_fl", x: wheelTrackX, z: frontAxleZ, side: "left", isFront: true, offset: [0.36, -0.05, 0.14] },
    { name: "wheel_fr", x: -wheelTrackX, z: frontAxleZ, side: "right", isFront: true, offset: [-0.36, -0.05, 0.14] },
    { name: "wheel_rl", x: wheelTrackX, z: rearAxleZ, side: "left", isFront: false, offset: [0.36, -0.05, -0.14] },
    { name: "wheel_rr", x: -wheelTrackX, z: rearAxleZ, side: "right", isFront: false, offset: [-0.36, -0.05, -0.14] }
  ];
  for (const def of wheelDefs) {
    const { wheelGroup, spinGroup } = createAmbulanceWheel({
      radius: wheelR,
      width: wheelWidth,
      dishDepth: 0.07,
      side: def.side,
      tireMat,
      rimMat,
      hubMat
    });
    wheelGroup.name = def.name;
    wheelGroup.position.set(def.x, wheelGroundY, def.z);
    tagExplode5(wheelGroup, def.offset);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (def.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  enableShadows5(root, true, true);
  const stats = computeObjectStats(root);
  const setLightsEnabled = (enabled) => {
    headlightMat.emissiveIntensity = enabled ? 1.55 : 0.06;
    taillightMat.emissiveIntensity = enabled ? 0.9 : 0.06;
    amberMarkerMat.emissiveIntensity = enabled ? 0.55 : 0.05;
    beaconRedMat.emissiveIntensity = enabled ? 1.5 : 0.1;
    beaconBlueMat.emissiveIntensity = enabled ? 1.5 : 0.1;
  };
  const setPaintColor = (hex) => {
    bodyPaint.color.set(hex);
  };
  const dispose = () => {
    disposeGeometries(root);
    for (const mat of allMaterials) {
      mat.dispose();
    }
    for (const tex of textures) {
      tex.dispose();
    }
  };
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlightMat],
    taillightMaterials: [taillightMat],
    markerMaterials: [amberMarkerMat, beaconRedMat, beaconBlueMat],
    stats,
    setLightsEnabled,
    setPaintColor,
    dispose
  };
}

// src/three/models/miniFiretruck.ts

function enableShadows6(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode6(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function cabSidePoint(side, halfW0, halfW1, y0, y1, zFront0, zFront1, zRear0, zRear1, tHeight, uFrontToRear, outwardOffset) {
  const y = THREE.MathUtils.lerp(y0, y1, tHeight);
  const halfW = THREE.MathUtils.lerp(halfW0, halfW1, tHeight) + outwardOffset;
  const zFront = THREE.MathUtils.lerp(zFront0, zFront1, tHeight);
  const zRear = THREE.MathUtils.lerp(zRear0, zRear1, tHeight);
  const z = THREE.MathUtils.lerp(zFront, zRear, uFrontToRear);
  return [side * halfW, y, z];
}
function createTaperedPrism4(params) {
  const { y0, zFront0, zRear0, halfW0, y1, zFront1, zRear1, halfW1 } = params;
  const v = [
    [halfW0, y0, zFront0],
    [-halfW0, y0, zFront0],
    [-halfW0, y0, zRear0],
    [halfW0, y0, zRear0],
    [halfW1, y1, zFront1],
    [-halfW1, y1, zFront1],
    [-halfW1, y1, zRear1],
    [halfW1, y1, zRear1]
  ];
  const quads = [
    [1, 0, 4, 5],
    [3, 2, 6, 7],
    [0, 3, 7, 4],
    [2, 1, 5, 6],
    [5, 4, 7, 6],
    [2, 3, 0, 1]
  ];
  const positions = [];
  const uvs = [];
  for (const [a, b, c, d] of quads) {
    const pA = v[a];
    const pB = v[b];
    const pC = v[c];
    const pD = v[d];
    positions.push(
      pA[0],
      pA[1],
      pA[2],
      pB[0],
      pB[1],
      pB[2],
      pC[0],
      pC[1],
      pC[2],
      pA[0],
      pA[1],
      pA[2],
      pC[0],
      pC[1],
      pC[2],
      pD[0],
      pD[1],
      pD[2]
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
function createFireGrilleTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#33363c";
    ctx.fillRect(0, 0, 256, 160);
    ctx.strokeStyle = "#ddd9cc";
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 146);
    const slats = 7;
    const step = 228 / (slats + 1);
    ctx.fillStyle = "#e5e0d4";
    for (let i = 1; i <= slats; i += 1) {
      ctx.fillRect(Math.round(14 + i * step - 7), 12, 14, 136);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createShutterTexture(maxAnisotropy, rows) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#d3d7de";
    ctx.fillRect(0, 0, 256, 256);
    const rowH = 256 / rows;
    for (let i = 0; i < rows; i += 1) {
      const y = i * rowH;
      ctx.fillStyle = i % 2 === 0 ? "#dcdfe5" : "#cdd2da";
      ctx.fillRect(0, y, 256, rowH);
      ctx.fillStyle = "#8b929d";
      ctx.fillRect(0, y + rowH - 3, 256, 3);
      ctx.fillStyle = "#eef1f5";
      ctx.fillRect(0, y + 1, 256, 2);
    }
    ctx.strokeStyle = "#737982";
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 242);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createFirePlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f2f4f7";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#c92334";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = "#c92334";
    ctx.fillRect(10, 10, 236, 30);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 20px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("FIRE RESCUE", 128, 32);
    ctx.fillStyle = "#1f232a";
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("FIR-13", 128, 86);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createFireWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, hubMat } = params;
  const segs = 8;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.63;
  const rimInnerR = radius * 0.52;
  const shoulderR = radius * 0.95;
  const lipX = halfW * 0.88;
  const tirePts = [
    new THREE.Vector2(rimOuterR * 0.99, -lipX),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.68),
    new THREE.Vector2(radius, halfW * 0.68),
    new THREE.Vector2(rimOuterR, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.55 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.04),
    new THREE.Vector2(rimInnerR, lipX * 1.06),
    new THREE.Vector2(rimInnerR * 0.94, hubX)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const backDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rimInnerR * 0.99, segs).rotateY(Math.PI / 2),
    rimMat
  );
  backDisc.position.x = hubX - 4e-3;
  spinGroup.add(backDisc);
  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.064, 0.08, 0.054, 6, 1, true).rotateZ(-Math.PI / 2),
    hubMat
  );
  hubCap.position.x = hubX + 0.025;
  spinGroup.add(hubCap);
  const hubFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.064, 6).rotateY(Math.PI / 2),
    hubMat
  );
  hubFace.position.x = hubX + 0.052;
  spinGroup.add(hubFace);
  const innerCap = new THREE.Mesh(
    new THREE.CircleGeometry(rimOuterR * 0.99, 5).rotateY(-Math.PI / 2),
    tireMat
  );
  innerCap.position.x = -lipX;
  spinGroup.add(innerCap);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildMiniFiretruck(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options?.paintHex ?? "#cf2438"),
    roughness: 0.38,
    metalness: 0.08,
    flatShading: true
  });
  const whiteDoor = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eaeef3"),
    roughness: 0.48,
    metalness: 0.04,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6a7dd2"),
    roughness: 0.24,
    metalness: 0.14,
    flatShading: true
  });
  const silverMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#b8bec7"),
    roughness: 0.34,
    metalness: 0.56,
    flatShading: true
  });
  const bumperGray = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#b4b0a7"),
    roughness: 0.5,
    metalness: 0.26,
    flatShading: true
  });
  const darkTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2d3138"),
    roughness: 0.84,
    metalness: 0.1,
    flatShading: true
  });
  const wheelWell = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#14171c"),
    roughness: 0.95,
    metalness: 0,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#34383f"),
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#4a5059"),
    roughness: 0.42,
    metalness: 0.46,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#a4abb4"),
    roughness: 0.36,
    metalness: 0.58,
    flatShading: true
  });
  const plateWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eaecf0"),
    roughness: 0.48,
    metalness: 0.05,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff4d0"),
    emissive: new THREE.Color("#ffc94d"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0
  });
  const taillight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e0303e"),
    emissive: new THREE.Color("#d11b2a"),
    emissiveIntensity: 1.4,
    roughness: 0.24,
    metalness: 0.05
  });
  const amberMarker = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f58c22"),
    emissive: new THREE.Color("#ff7b12"),
    emissiveIntensity: 1.15,
    roughness: 0.28,
    metalness: 0.02
  });
  const sirenRed = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f0323e"),
    emissive: new THREE.Color("#ff1c2c"),
    emissiveIntensity: 1.5,
    roughness: 0.2,
    metalness: 0.04
  });
  const sirenWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f5f8fc"),
    emissive: new THREE.Color("#dce9ff"),
    emissiveIntensity: 0.95,
    roughness: 0.2,
    metalness: 0.02
  });
  const sirenBlue = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2c5fff"),
    emissive: new THREE.Color("#1d4eff"),
    emissiveIntensity: 1.55,
    roughness: 0.2,
    metalness: 0.04
  });
  const grilleTex = createFireGrilleTexture(maxAniso);
  const grilleMat = new THREE.MeshStandardMaterial({
    map: grilleTex,
    roughness: 0.42,
    metalness: 0.28,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const sideShutterTex = createShutterTexture(maxAniso, 14);
  const sideShutterMat = new THREE.MeshStandardMaterial({
    map: sideShutterTex,
    roughness: 0.4,
    metalness: 0.42,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const rearShutterTex = createShutterTexture(maxAniso, 12);
  const rearShutterMat = new THREE.MeshStandardMaterial({
    map: rearShutterTex,
    roughness: 0.4,
    metalness: 0.42,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const rearPlateTex = createFirePlateTexture(maxAniso);
  const rearPlateMat = new THREE.MeshStandardMaterial({
    map: rearPlateTex,
    roughness: 0.52,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const allMaterials = [
    bodyPaint,
    whiteDoor,
    glass,
    silverMetal,
    bumperGray,
    darkTrim,
    wheelWell,
    tireMat,
    rimMat,
    hubMat,
    plateWhite,
    headlight,
    taillight,
    amberMarker,
    sirenRed,
    sirenWhite,
    sirenBlue,
    grilleMat,
    sideShutterMat,
    rearShutterMat,
    rearPlateMat
  ];
  const root = new THREE.Group();
  root.name = "mini_firetruck_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelR = 0.295;
  const wheelGroundY = wheelR;
  const frontAxleZ = 1;
  const rearAxleZ = -1.04;
  const bodyHalfW = 0.74;
  const bodyWidth = bodyHalfW * 2;
  const beltlineY = 0.68;
  const lowerBodyGroup = new THREE.Group();
  lowerBodyGroup.name = "lower_body";
  const hullProfile = [
    [-1.56, 0.18],
    [-1.62, 0.24],
    [-1.62, beltlineY],
    [0.58, beltlineY],
    [1.48, 0.6],
    [1.56, 0.54],
    [1.56, 0.23],
    [1.5, 0.18],
    // Front wheel well cutout
    [1.36, 0.18],
    [1.32, 0.44],
    [1.18, 0.59],
    [1, 0.62],
    [0.82, 0.59],
    [0.68, 0.44],
    [0.64, 0.18],
    // Rocker sill
    [-0.68, 0.18],
    // Rear wheel well cutout
    [-0.72, 0.44],
    [-0.86, 0.59],
    [-1.04, 0.62],
    [-1.22, 0.59],
    [-1.36, 0.44],
    [-1.4, 0.18]
  ];
  const hullMesh = new THREE.Mesh(extrudeSideProfileX(hullProfile, bodyWidth), bodyPaint);
  hullMesh.name = "hull_shell";
  lowerBodyGroup.add(hullMesh);
  const innerCore = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.34, 2.86), wheelWell);
  innerCore.position.set(0, 0.36, -0.02);
  lowerBodyGroup.add(innerCore);
  const whiteDoorGeo = new THREE.PlaneGeometry(0.92, 0.42);
  for (const side of [1, -1]) {
    const panel = new THREE.Mesh(whiteDoorGeo, whiteDoor);
    panel.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    panel.position.set(side * (bodyHalfW + 5e-3), 0.47, 0.08);
    lowerBodyGroup.add(panel);
  }
  enableShadows6(lowerBodyGroup);
  tagExplode6(lowerBodyGroup, [0, 0, 0]);
  bodyTiltGroup.add(lowerBodyGroup);
  explodeParts.push(lowerBodyGroup);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  const fenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.33,
    outerRadius: 0.45,
    topFlat: 0.405,
    bottomY: -0.11,
    width: 0.155,
    segments: 3
  });
  const fL = new THREE.Mesh(fenderGeo, bodyPaint);
  fL.position.set(bodyHalfW - 0.01, wheelR, frontAxleZ);
  fendersGroup.add(fL);
  const fR = new THREE.Mesh(fenderGeo, bodyPaint);
  fR.rotation.y = Math.PI;
  fR.position.set(-(bodyHalfW - 0.01), wheelR, frontAxleZ);
  fendersGroup.add(fR);
  const rL = new THREE.Mesh(fenderGeo, bodyPaint);
  rL.position.set(bodyHalfW - 0.01, wheelR, rearAxleZ);
  fendersGroup.add(rL);
  const rR = new THREE.Mesh(fenderGeo, bodyPaint);
  rR.rotation.y = Math.PI;
  rR.position.set(-(bodyHalfW - 0.01), wheelR, rearAxleZ);
  fendersGroup.add(rR);
  enableShadows6(fendersGroup);
  tagExplode6(fendersGroup, [0, 0.14, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const upperGroup = new THREE.Group();
  upperGroup.name = "cab_and_equipment_box";
  const cabY0 = beltlineY - 5e-3;
  const cabY1 = 1.38;
  const cabHalfW0 = 0.72;
  const cabHalfW1 = 0.62;
  const cabFrontZ0 = 0.56;
  const cabFrontZ1 = 0.28;
  const cabRearZ0 = -0.38;
  const cabRearZ1 = -0.32;
  const cabMesh = new THREE.Mesh(
    createTaperedPrism4({
      y0: cabY0,
      y1: cabY1,
      halfW0: cabHalfW0,
      halfW1: cabHalfW1,
      zFront0: cabFrontZ0,
      zFront1: cabFrontZ1,
      zRear0: cabRearZ0,
      zRear1: cabRearZ1
    }),
    bodyPaint
  );
  cabMesh.name = "cab_shell";
  upperGroup.add(cabMesh);
  for (const side of [1, -1]) {
    const eps = 6e-3;
    const pFL = cabSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, 0, 0, eps);
    const pRL = cabSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, 0, 1, eps);
    const pRT = cabSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, 1, 1, eps);
    const pFT = cabSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, 1, 0, eps);
    upperGroup.add(
      new THREE.Mesh(
        side === 1 ? createQuadGeometry(pFL, pRL, pRT, pFT) : createQuadGeometry(pRL, pFL, pFT, pRT),
        whiteDoor
      )
    );
  }
  const rearBox = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth, 0.72, 1.18),
    bodyPaint
  );
  rearBox.position.set(0, beltlineY + 0.355, -1.03);
  rearBox.name = "equipment_box";
  upperGroup.add(rearBox);
  const gapBlock = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.62, 0.14), darkTrim);
  gapBlock.position.set(0, beltlineY + 0.28, -0.42);
  upperGroup.add(gapBlock);
  enableShadows6(upperGroup);
  tagExplode6(upperGroup, [0, 0.44, 0]);
  bodyTiltGroup.add(upperGroup);
  explodeParts.push(upperGroup);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows";
  const faceOffset = 0.012;
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabFrontZ0 - cabFrontZ1);
    const nY = (cabFrontZ0 - cabFrontZ1) / nLen;
    const nZ = (cabY1 - cabY0) / nLen;
    const tBot = 0.09;
    const tTop = 0.9;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.075;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.068;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tTop) + nZ * faceOffset;
    windowsGroup.add(
      new THREE.Mesh(
        createQuadGeometry([-xBot, yBot, zBot], [xBot, yBot, zBot], [xTop, yTop, zTop], [-xTop, yTop, zTop]),
        glass
      )
    );
  }
  for (const side of [1, -1]) {
    const tBot = 0.1;
    const tTop = 0.88;
    const eps = 0.014;
    const dFL = cabSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.07, eps);
    const dRL = cabSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.5, eps);
    const dRT = cabSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.54, eps);
    const dFT = cabSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.09, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(dFL, dRL, dRT, dFT) : createQuadGeometry(dRL, dFL, dFT, dRT), glass)
    );
    const cFL = cabSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.58, eps);
    const cRL = cabSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.9, eps);
    const cRT = cabSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.9, eps);
    const cFT = cabSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.62, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(cFL, cRL, cRT, cFT) : createQuadGeometry(cRL, cFL, cFT, cRT), glass)
    );
  }
  enableShadows6(windowsGroup, false, true);
  tagExplode6(windowsGroup, [0, 0.68, 0]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  const shutterGroup = new THREE.Group();
  shutterGroup.name = "equipment_shutters";
  const sideShutterGeo = new THREE.PlaneGeometry(0.96, 0.58);
  const pullGeo = new THREE.BoxGeometry(0.025, 0.024, 0.16);
  for (const side of [1, -1]) {
    const rotY = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    const xOut = side * (bodyHalfW + 5e-3);
    const door = new THREE.Mesh(sideShutterGeo, sideShutterMat);
    door.rotation.y = rotY;
    door.position.set(xOut, 1.03, -1.03);
    shutterGroup.add(door);
    const pull = new THREE.Mesh(pullGeo, darkTrim);
    pull.position.set(xOut + side * 0.01, 0.77, -1.03);
    shutterGroup.add(pull);
  }
  const rearShutter = new THREE.Mesh(new THREE.PlaneGeometry(0.88, 0.56), rearShutterMat);
  rearShutter.rotation.y = Math.PI;
  rearShutter.position.set(0, 1.02, -1.625);
  shutterGroup.add(rearShutter);
  const rearPull = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.024, 0.025), darkTrim);
  rearPull.position.set(0, 0.77, -1.635);
  shutterGroup.add(rearPull);
  enableShadows6(shutterGroup);
  tagExplode6(shutterGroup, [0, 0.34, -0.32]);
  bodyTiltGroup.add(shutterGroup);
  explodeParts.push(shutterGroup);
  const lightbarGroup = new THREE.Group();
  lightbarGroup.name = "roof_lightbar";
  lightbarGroup.position.set(0, 1.38, 0.04);
  const barBase = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.032, 0.22), bumperGray);
  barBase.position.y = 0.045;
  lightbarGroup.add(barBase);
  const footGeo = new THREE.BoxGeometry(0.036, 0.055, 0.036);
  for (const fx of [-0.34, 0.34]) {
    for (const fz of [-0.07, 0.07]) {
      const foot = new THREE.Mesh(footGeo, silverMetal);
      foot.position.set(fx, 0.02, fz);
      lightbarGroup.add(foot);
    }
  }
  const lensGeo = createTaperedPrism4({
    y0: 0.06,
    y1: 0.175,
    halfW0: 0.135,
    halfW1: 0.118,
    zFront0: 0.1,
    zFront1: 0.075,
    zRear0: -0.1,
    zRear1: -0.075
  });
  const leftRed = new THREE.Mesh(lensGeo, sirenRed);
  leftRed.position.x = 0.27;
  lightbarGroup.add(leftRed);
  const midWhite = new THREE.Mesh(lensGeo, sirenWhite);
  midWhite.position.x = 0;
  lightbarGroup.add(midWhite);
  const rightBlue = new THREE.Mesh(lensGeo, sirenBlue);
  rightBlue.position.x = -0.27;
  lightbarGroup.add(rightBlue);
  enableShadows6(lightbarGroup);
  tagExplode6(lightbarGroup, [0, 0.78, 0.08]);
  bodyTiltGroup.add(lightbarGroup);
  explodeParts.push(lightbarGroup);
  const ladderGroup = new THREE.Group();
  ladderGroup.name = "roof_ladder_and_rails";
  const boxTopY = beltlineY + 0.715;
  const sideRailGeo = new THREE.BoxGeometry(0.048, 0.048, 1.16);
  const postGeo = new THREE.BoxGeometry(0.048, 0.11, 0.048);
  for (const side of [1, -1]) {
    const rx = side * 0.65;
    const rail = new THREE.Mesh(sideRailGeo, silverMetal);
    rail.position.set(rx, boxTopY + 0.11, -1.03);
    ladderGroup.add(rail);
    for (const pz of [-0.48, -1.56]) {
      const post = new THREE.Mesh(postGeo, silverMetal);
      post.position.set(rx, boxTopY + 0.055, pz);
      ladderGroup.add(post);
    }
  }
  const bracketGeo = new THREE.BoxGeometry(0.54, 0.11, 0.06);
  for (const bz of [-0.56, -1.42]) {
    const br = new THREE.Mesh(bracketGeo, silverMetal);
    br.position.set(0, boxTopY + 0.05, bz);
    ladderGroup.add(br);
  }
  const ladderY = boxTopY + 0.125;
  const ladderBeamGeo = new THREE.BoxGeometry(0.052, 0.068, 1.48);
  for (const side of [1, -1]) {
    const beam = new THREE.Mesh(ladderBeamGeo, silverMetal);
    beam.position.set(side * 0.24, ladderY, -0.94);
    ladderGroup.add(beam);
  }
  const rungGeo = new THREE.BoxGeometry(0.46, 0.036, 0.046);
  for (let i = 0; i < 6; i += 1) {
    const rz = -0.34 - i * 0.24;
    const rung = new THREE.Mesh(rungGeo, silverMetal);
    rung.position.set(0, ladderY, rz);
    ladderGroup.add(rung);
  }
  enableShadows6(ladderGroup);
  tagExplode6(ladderGroup, [0, 0.88, -0.18]);
  bodyTiltGroup.add(ladderGroup);
  explodeParts.push(ladderGroup);
  const bumpersGroup = new THREE.Group();
  bumpersGroup.name = "bumpers_and_grille";
  const grilleMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.29), grilleMat);
  grilleMesh.position.set(0, 0.435, 1.566);
  bumpersGroup.add(grilleMesh);
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.09, 0.12), bumperGray);
  frontBumper.position.set(0, 0.26, 1.585);
  bumpersGroup.add(frontBumper);
  const fetteGeo = new THREE.BoxGeometry(0.088, 0.135, 0.145);
  for (const side of [1, -1]) {
    const fette = new THREE.Mesh(fetteGeo, bumperGray);
    fette.position.set(side * 0.5, 0.268, 1.6);
    bumpersGroup.add(fette);
  }
  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.024), plateWhite);
  frontPlate.position.set(0, 0.26, 1.65);
  bumpersGroup.add(frontPlate);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.1, 0.15), bumperGray);
  rearBumper.position.set(0, 0.26, -1.66);
  bumpersGroup.add(rearBumper);
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.19, 0.024), darkTrim);
  plateFrame.position.set(0, 0.48, -1.628);
  bumpersGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.16), rearPlateMat);
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.48, -1.642);
  plateMesh.name = "rear_plate";
  bumpersGroup.add(plateMesh);
  enableShadows6(bumpersGroup);
  tagExplode6(bumpersGroup, [0, -0.05, 0.44]);
  bodyTiltGroup.add(bumpersGroup);
  explodeParts.push(bumpersGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const hlBezelGeo = new THREE.CylinderGeometry(0.136, 0.146, 0.048, 8, 1, true).rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.112, 8);
  for (const side of [1, -1]) {
    const bezel = new THREE.Mesh(hlBezelGeo, darkTrim);
    bezel.position.set(side * 0.52, 0.44, 1.566);
    lightsGroup.add(bezel);
    const lens = new THREE.Mesh(hlLensGeo, headlight);
    lens.position.set(side * 0.52, 0.44, 1.594);
    lens.name = side === 1 ? "headlight_left" : "headlight_right";
    lightsGroup.add(lens);
  }
  const markerGeo = new THREE.CircleGeometry(0.036, 8);
  for (const side of [1, -1]) {
    const marker = new THREE.Mesh(markerGeo, amberMarker);
    marker.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    marker.position.set(side * (bodyHalfW + 8e-3), 0.37, 1.495);
    lightsGroup.add(marker);
  }
  const tlBezelGeo = new THREE.BoxGeometry(0.13, 0.24, 0.026);
  const tlRedGeo = new THREE.PlaneGeometry(0.09, 0.12);
  const tlAmberGeo = new THREE.PlaneGeometry(0.09, 0.068);
  for (const side of [1, -1]) {
    const cx = side * 0.6;
    const bezel = new THREE.Mesh(tlBezelGeo, darkTrim);
    bezel.position.set(cx, 0.48, -1.628);
    lightsGroup.add(bezel);
    const redLens = new THREE.Mesh(tlRedGeo, taillight);
    redLens.rotation.y = Math.PI;
    redLens.position.set(cx, 0.515, -1.644);
    lightsGroup.add(redLens);
    const amberLens = new THREE.Mesh(tlAmberGeo, amberMarker);
    amberLens.rotation.y = Math.PI;
    amberLens.position.set(cx, 0.41, -1.644);
    lightsGroup.add(amberLens);
  }
  tagExplode6(lightsGroup, [0, 0.04, 0.58]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const trimGroup = new THREE.Group();
  trimGroup.name = "mirrors_and_handles";
  const stalkGeo = new THREE.BoxGeometry(0.12, 0.026, 0.03);
  const capGeo = new THREE.BoxGeometry(0.105, 0.072, 0.056);
  const mGlassGeo = new THREE.PlaneGeometry(0.082, 0.052);
  const handleGeo = new THREE.BoxGeometry(0.032, 0.026, 0.13);
  for (const side of [1, -1]) {
    const mirrorUnit = new THREE.Group();
    mirrorUnit.name = side === 1 ? "mirror_left" : "mirror_right";
    mirrorUnit.position.set(side * 0.72, 0.74, 0.42);
    const stalk = new THREE.Mesh(stalkGeo, bodyPaint);
    stalk.position.set(side * 0.05, -0.015, 0);
    stalk.rotation.z = side * 0.34;
    mirrorUnit.add(stalk);
    const cap = new THREE.Mesh(capGeo, bodyPaint);
    cap.position.set(side * 0.11, 0.022, 0);
    mirrorUnit.add(cap);
    const mGlass = new THREE.Mesh(mGlassGeo, glass);
    mGlass.rotation.y = Math.PI;
    mGlass.position.set(side * 0.11, 0.022, -0.03);
    mirrorUnit.add(mGlass);
    trimGroup.add(mirrorUnit);
    for (const hz of [0.24, -0.18]) {
      const handle = new THREE.Mesh(handleGeo, rimMat);
      handle.position.set(side * (bodyHalfW + 0.014), 0.59, hz);
      trimGroup.add(handle);
    }
  }
  enableShadows6(trimGroup);
  tagExplode6(trimGroup, [0, 0.22, 0.12]);
  bodyTiltGroup.add(trimGroup);
  explodeParts.push(trimGroup);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.77, z: frontAxleZ, width: 0.26, dish: 0.09, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.77, z: frontAxleZ, width: 0.26, dish: 0.09, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.78, z: rearAxleZ, width: 0.285, dish: 0.105, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.78, z: rearAxleZ, width: 0.285, dish: 0.105, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createFireWheel({
      radius: wheelR,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMat,
      rimMat,
      hubMat
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wheelGroundY, wp.z);
    tagExplode6(wheelGroup, [wp.side === "left" ? 0.58 : -0.58, 0, wp.isFront ? 0.14 : -0.14]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlight],
    taillightMaterials: [taillight],
    markerMaterials: [amberMarker, sirenRed, sirenWhite, sirenBlue],
    stats,
    setLightsEnabled: (enabled) => {
      headlight.emissiveIntensity = enabled ? 1.55 : 0.08;
      taillight.emissiveIntensity = enabled ? 1.4 : 0.1;
      amberMarker.emissiveIntensity = enabled ? 1.15 : 0.05;
      sirenRed.emissiveIntensity = enabled ? 1.5 : 0.1;
      sirenWhite.emissiveIntensity = enabled ? 0.95 : 0.08;
      sirenBlue.emissiveIntensity = enabled ? 1.55 : 0.1;
    },
    setPaintColor: (hex) => {
      bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      grilleTex.dispose();
      sideShutterTex.dispose();
      rearShutterTex.dispose();
      rearPlateTex.dispose();
      for (const m of allMaterials) {
        m.dispose();
      }
    }
  };
}

// src/three/models/miniTractor.ts

function enableShadows7(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode7(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function createLoaderDecalTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = "#aeb3bc";
    ctx.font = "bold 42px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("LOADER", 128, 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createTractorPlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f0bd32";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#2f3237";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = "#2f3237";
    ctx.fillRect(10, 10, 236, 30);
    ctx.fillStyle = "#f0bd32";
    ctx.font = "bold 20px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("HEAVY DUTY", 128, 32);
    ctx.fillStyle = "#1f2226";
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("LDR-16", 128, 86);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createCoggedTireGeometry(outerR, grooveR, rimR, width) {
  const segs = 16;
  const hw = width / 2;
  const treadHW = hw * 0.86;
  const pos = [];
  const pushQuad = (a, b, c, d) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  for (let i = 0; i < segs; i += 1) {
    const a0 = i / segs * Math.PI * 2;
    const a1 = (i + 1) / segs * Math.PI * 2;
    const r0 = i % 2 === 0 ? outerR : grooveR;
    const r1 = (i + 1) % 2 === 0 ? outerR : grooveR;
    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    pushQuad(
      [treadHW, s0 * r0, c0 * r0],
      [treadHW, s1 * r1, c1 * r1],
      [-treadHW, s1 * r1, c1 * r1],
      [-treadHW, s0 * r0, c0 * r0]
    );
    pushQuad(
      [hw * 0.92, s0 * rimR, c0 * rimR],
      [hw * 0.92, s1 * rimR, c1 * rimR],
      [treadHW, s1 * r1, c1 * r1],
      [treadHW, s0 * r0, c0 * r0]
    );
    pushQuad(
      [-treadHW, s0 * r0, c0 * r0],
      [-treadHW, s1 * r1, c1 * r1],
      [-hw * 0.92, s1 * rimR, c1 * rimR],
      [-hw * 0.92, s0 * rimR, c0 * rimR]
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}
function createTractorWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, hubMat } = params;
  const hw = width / 2;
  const rimOuterR = radius * 0.565;
  const rimInnerR = radius * 0.495;
  const grooveR = radius * 0.905;
  const tireBeadX = hw * 0.92;
  const segs = 16;
  const wheelGroup = new THREE.Group();
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const tireGeo = createCoggedTireGeometry(radius, grooveR, rimOuterR * 0.985, width);
  spinGroup.add(new THREE.Mesh(tireGeo, tireMat));
  const hubX = tireBeadX * 0.85 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, tireBeadX * 1.02),
    new THREE.Vector2(rimInnerR, tireBeadX * 1.04),
    new THREE.Vector2(rimInnerR * 0.95, hubX - 4e-3)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  spinGroup.add(new THREE.Mesh(rimGeo, rimMat));
  const discGeo = new THREE.CircleGeometry(rimInnerR * 0.99, segs);
  discGeo.rotateY(Math.PI / 2);
  const discMesh = new THREE.Mesh(discGeo, rimMat);
  discMesh.position.x = hubX;
  spinGroup.add(discMesh);
  const hubGeo = new THREE.CylinderGeometry(rimInnerR * 0.36, rimInnerR * 0.46, 0.068, 6);
  hubGeo.rotateZ(Math.PI / 2);
  const hubMesh = new THREE.Mesh(hubGeo, hubMat);
  hubMesh.position.x = hubX + 0.024;
  spinGroup.add(hubMesh);
  const backGeo = new THREE.CircleGeometry(rimOuterR * 1.06, 8);
  backGeo.rotateY(-Math.PI / 2);
  const backMesh = new THREE.Mesh(backGeo, tireMat);
  backMesh.position.x = -tireBeadX;
  spinGroup.add(backMesh);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildMiniTractor(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const baseYellowHex = options?.paintHex ?? "#f0bd32";
  const loaderDecalTex = createLoaderDecalTexture(maxAniso);
  const plateTex = createTractorPlateTexture(maxAniso);
  const textures = [loaderDecalTex, plateTex];
  const yellowPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(baseYellowHex),
    roughness: 0.44,
    metalness: 0.05,
    flatShading: true
  });
  const charcoalMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#50545b"),
    roughness: 0.62,
    metalness: 0.22,
    flatShading: true
  });
  const darkIronMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#3b3e44"),
    roughness: 0.72,
    metalness: 0.28,
    flatShading: true
  });
  const bucketMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#b6b8be"),
    roughness: 0.42,
    metalness: 0.46,
    flatShading: true
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#c8ccd2"),
    roughness: 0.28,
    metalness: 0.64,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#7f95dc"),
    roughness: 0.2,
    metalness: 0.14,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const loaderDecalMat = new THREE.MeshStandardMaterial({
    map: loaderDecalTex,
    transparent: true,
    alphaTest: 0.2,
    roughness: 0.5,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const plateMat = new THREE.MeshStandardMaterial({
    map: plateTex,
    roughness: 0.48,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff5d6"),
    emissive: new THREE.Color("#ffd97a"),
    emissiveIntensity: 1.65,
    roughness: 0.18,
    metalness: 0.05,
    flatShading: true
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f0452e"),
    emissive: new THREE.Color("#db3214"),
    emissiveIntensity: 1.15,
    roughness: 0.24,
    metalness: 0.08,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#424447"),
    roughness: 0.88,
    metalness: 0.06,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#adb0b6"),
    roughness: 0.36,
    metalness: 0.44,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6f737a"),
    roughness: 0.4,
    metalness: 0.46,
    flatShading: true
  });
  const allMaterials = [
    yellowPaint,
    charcoalMat,
    darkIronMat,
    bucketMat,
    chromeMat,
    glass,
    loaderDecalMat,
    plateMat,
    headlightMat,
    taillightMat,
    tireMat,
    rimMat,
    hubMat
  ];
  const frontR = 0.285;
  const frontW = 0.23;
  const frontAxleZ = 0.72;
  const frontTrackX = 0.67;
  const rearR = 0.445;
  const rearW = 0.33;
  const rearAxleZ = -0.78;
  const rearTrackX = 0.73;
  const root = new THREE.Group();
  root.name = "mini_tractor_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const chassisGroup = new THREE.Group();
  chassisGroup.name = "chassis_and_steps";
  tagExplode7(chassisGroup, [0, -0.08, 0]);
  bodyTiltGroup.add(chassisGroup);
  explodeParts.push(chassisGroup);
  const mainTub = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.36, 1.88), charcoalMat);
  mainTub.position.set(0, 0.48, -0.04);
  chassisGroup.add(mainTub);
  const frontAxle = new THREE.Mesh(new THREE.BoxGeometry(frontTrackX * 2 - 0.1, 0.12, 0.14), darkIronMat);
  frontAxle.position.set(0, frontR, frontAxleZ);
  chassisGroup.add(frontAxle);
  const rearAxle = new THREE.Mesh(new THREE.BoxGeometry(rearTrackX * 2 - 0.1, 0.16, 0.18), darkIronMat);
  rearAxle.position.set(0, rearR, rearAxleZ);
  chassisGroup.add(rearAxle);
  for (const side of [1, -1]) {
    const stepGroup = new THREE.Group();
    stepGroup.name = side === 1 ? "boarding_steps_l" : "boarding_steps_r";
    const stepZ = -0.04;
    const stepLen = 0.44;
    const innerX = side * 0.41;
    const outerX = side * 0.65;
    const midX = (innerX + outerX) / 2;
    const spanX = Math.abs(outerX - innerX);
    const bottomTread = new THREE.Mesh(
      new THREE.BoxGeometry(spanX, 0.045, stepLen),
      charcoalMat
    );
    bottomTread.position.set(midX, 0.325, stepZ);
    stepGroup.add(bottomTread);
    const midTread = new THREE.Mesh(
      new THREE.BoxGeometry(spanX * 0.78, 0.042, stepLen - 0.06),
      charcoalMat
    );
    midTread.position.set(innerX + side * (spanX * 0.39), 0.485, stepZ);
    stepGroup.add(midTread);
    const rearWall = new THREE.Mesh(
      new THREE.BoxGeometry(spanX, 0.34, 0.048),
      charcoalMat
    );
    rearWall.position.set(midX, 0.47, stepZ - stepLen / 2 + 0.024);
    stepGroup.add(rearWall);
    const frontCheekGeo = extrudeSideProfileX(
      [
        [stepZ + stepLen / 2 - 0.06, 0.305],
        [stepZ + stepLen / 2 + 0.015, 0.305],
        [stepZ + stepLen / 2 - 0.025, 0.64],
        [stepZ + stepLen / 2 - 0.085, 0.64]
      ],
      spanX
    );
    const frontWall = new THREE.Mesh(frontCheekGeo, charcoalMat);
    frontWall.position.set(midX, 0, 0);
    stepGroup.add(frontWall);
    chassisGroup.add(stepGroup);
  }
  const hoodGroup = new THREE.Group();
  hoodGroup.name = "engine_hood";
  tagExplode7(hoodGroup, [0, 0.18, 0.1]);
  bodyTiltGroup.add(hoodGroup);
  explodeParts.push(hoodGroup);
  const hoodGeo = extrudeSideProfileX(
    [
      [0.14, 0.62],
      [1.04, 0.62],
      [1.04, 0.89],
      [0.86, 1],
      [0.14, 1.06]
    ],
    0.72
  );
  const hoodMesh = new THREE.Mesh(hoodGeo, yellowPaint);
  hoodMesh.name = "hood_body";
  hoodGroup.add(hoodMesh);
  const stripeGeo = extrudeSideProfileX(
    [
      [0.14, 0.99],
      [0.86, 0.94],
      [1.052, 0.84],
      [1.052, 0.64],
      [1.02, 0.64],
      [1.02, 0.9],
      [0.86, 1.008],
      [0.14, 1.068]
    ],
    0.28
  );
  const stripeMesh = new THREE.Mesh(stripeGeo, charcoalMat);
  hoodGroup.add(stripeMesh);
  const cabGroup = new THREE.Group();
  cabGroup.name = "tractor_cab";
  tagExplode7(cabGroup, [0, 0.34, -0.06]);
  bodyTiltGroup.add(cabGroup);
  explodeParts.push(cabGroup);
  const cabY0 = 0.66;
  const cabY1 = 1.72;
  const cabHalfW0 = 0.52;
  const cabHalfW1 = 0.44;
  const cabZF0 = 0.22;
  const cabZF1 = 0.12;
  const cabZR0 = -0.82;
  const cabZR1 = -0.74;
  const cabGeo = new THREE.BufferGeometry();
  {
    const v = [
      [cabHalfW0, cabY0, cabZF0],
      // 0 FRB
      [-cabHalfW0, cabY0, cabZF0],
      // 1 FLB
      [-cabHalfW0, cabY0, cabZR0],
      // 2 RLB
      [cabHalfW0, cabY0, cabZR0],
      // 3 RRB
      [cabHalfW1, cabY1, cabZF1],
      // 4 FRT
      [-cabHalfW1, cabY1, cabZF1],
      // 5 FLT
      [-cabHalfW1, cabY1, cabZR1],
      // 6 RLT
      [cabHalfW1, cabY1, cabZR1]
      // 7 RRT
    ];
    const quads = [
      [1, 0, 4, 5],
      [3, 2, 6, 7],
      [0, 3, 7, 4],
      [2, 1, 5, 6],
      [5, 4, 7, 6]
    ];
    const pos = [];
    for (const [a, b, c, d] of quads) {
      pos.push(...v[a], ...v[b], ...v[c], ...v[a], ...v[c], ...v[d]);
    }
    cabGeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    cabGeo.computeVertexNormals();
  }
  const cabCore = new THREE.Mesh(cabGeo, charcoalMat);
  cabCore.name = "cab_cage";
  cabGroup.add(cabCore);
  const roofCap = new THREE.Mesh(
    new THREE.BoxGeometry(0.96, 0.13, 0.96),
    yellowPaint
  );
  roofCap.position.set(0, cabY1 + 0.065, (cabZF1 + cabZR1) / 2 + 0.01);
  roofCap.name = "cab_roof";
  cabGroup.add(roofCap);
  {
    const eps = 9e-3;
    const pAt = (t, xFrac) => {
      const hw = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, t) - 0.065;
      return [
        xFrac * hw,
        THREE.MathUtils.lerp(1.06, cabY1 - 0.06, t) + eps * 0.12,
        THREE.MathUtils.lerp(cabZF0, cabZF1, t) + eps
      ];
    };
    const ws = new THREE.Mesh(
      createQuadGeometry(pAt(0, -1), pAt(0, 1), pAt(1, 1), pAt(1, -1)),
      glass
    );
    cabGroup.add(ws);
  }
  {
    const eps = 9e-3;
    const pAt = (t, xFrac) => {
      const hw = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, t) - 0.075;
      return [
        xFrac * hw,
        THREE.MathUtils.lerp(1.04, cabY1 - 0.07, t) + eps * 0.12,
        THREE.MathUtils.lerp(cabZR0, cabZR1, t) - eps
      ];
    };
    const rw = new THREE.Mesh(
      createQuadGeometry(pAt(0, 1), pAt(0, -1), pAt(1, -1), pAt(1, 1)),
      glass
    );
    cabGroup.add(rw);
  }
  const doorHandleGeo = new THREE.BoxGeometry(0.032, 0.028, 0.12);
  for (const side of [1, -1]) {
    const xAt = (t) => side * (THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, t) + 8e-3);
    const makeSidePane = (tB, tT, zFB, zRB, zFT, zRT) => {
      const pFL = [xAt(tB), THREE.MathUtils.lerp(cabY0, cabY1, tB), zFB];
      const pRL = [xAt(tB), THREE.MathUtils.lerp(cabY0, cabY1, tB), zRB];
      const pRT = [xAt(tT), THREE.MathUtils.lerp(cabY0, cabY1, tT), zRT];
      const pFT = [xAt(tT), THREE.MathUtils.lerp(cabY0, cabY1, tT), zFT];
      return new THREE.Mesh(
        side === 1 ? createQuadGeometry(pFL, pRL, pRT, pFT) : createQuadGeometry(pRL, pFL, pFT, pRT),
        glass
      );
    };
    cabGroup.add(makeSidePane(0.36, 0.93, 0.1, -0.34, 0.04, -0.34));
    cabGroup.add(makeSidePane(0.36, 0.93, -0.42, -0.71, -0.42, -0.66));
    const handle = new THREE.Mesh(doorHandleGeo, chromeMat);
    handle.position.set(side * (cabHalfW0 + 5e-3), 0.94, -0.14);
    cabGroup.add(handle);
  }
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "rear_fenders";
  tagExplode7(fendersGroup, [0, 0.14, -0.1]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const rearFenderGeo = extrudeSideProfileX(
    [
      [-0.28, 0.56],
      [-0.44, 0.96],
      [-1.08, 0.99],
      [-1.24, 0.84],
      [-1.17, 0.78],
      [-1.04, 0.91],
      [-0.5, 0.89],
      [-0.36, 0.54]
    ],
    0.34
  );
  for (const side of [1, -1]) {
    const rf = new THREE.Mesh(rearFenderGeo, yellowPaint);
    rf.position.set(side * 0.72, 0, 0);
    rf.name = side === 1 ? "rear_fender_l" : "rear_fender_r";
    fendersGroup.add(rf);
  }
  const exhaustGroup = new THREE.Group();
  exhaustGroup.name = "exhaust_stack";
  tagExplode7(exhaustGroup, [-0.24, 0.28, 0.04]);
  bodyTiltGroup.add(exhaustGroup);
  explodeParts.push(exhaustGroup);
  const exX = -0.43;
  const exZ = 0.3;
  const mountElbow = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.085, 0.085),
    darkIronMat
  );
  mountElbow.position.set(-0.375, 0.9, exZ);
  exhaustGroup.add(mountElbow);
  const stackPts = [
    new THREE.Vector2(0.036, 0.86),
    new THREE.Vector2(0.044, 0.96),
    new THREE.Vector2(0.078, 1),
    new THREE.Vector2(0.078, 1.5),
    new THREE.Vector2(0.044, 1.54),
    new THREE.Vector2(0.042, 1.72)
  ];
  const stackGeo = new THREE.LatheGeometry(stackPts, 7);
  const stackBody = new THREE.Mesh(stackGeo, chromeMat);
  stackBody.position.set(exX, 0, exZ);
  exhaustGroup.add(stackBody);
  const tipPivot = new THREE.Group();
  tipPivot.position.set(exX, 1.71, exZ);
  tipPivot.rotation.x = 0.5;
  exhaustGroup.add(tipPivot);
  const tipPipe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.041, 0.042, 0.17, 7, 1, true),
    chromeMat
  );
  tipPipe.position.set(0, 0.075, 0);
  tipPivot.add(tipPipe);
  const boreCap = new THREE.Mesh(
    new THREE.CircleGeometry(0.039, 7).rotateX(-Math.PI / 2),
    darkIronMat
  );
  boreCap.position.set(0, 0.158, 0);
  tipPivot.add(boreCap);
  const loaderGroup = new THREE.Group();
  loaderGroup.name = "front_loader_assembly";
  tagExplode7(loaderGroup, [0, 0.06, 0.36]);
  bodyTiltGroup.add(loaderGroup);
  explodeParts.push(loaderGroup);
  const boomGeo = extrudeSideProfileX(
    [
      [0.24, 0.8],
      [0.34, 0.8],
      [0.34, 0.58],
      [1.14, 0.28],
      [1.14, 0.4],
      [0.24, 0.82]
    ],
    0.095
  );
  const boomBarGeo = extrudeSideProfileX(
    [
      [0.2, 0.62],
      [0.36, 0.52],
      [1.15, 0.24],
      [1.15, 0.37],
      [0.34, 0.78],
      [0.2, 0.8]
    ],
    0.09
  );
  boomGeo.dispose();
  const decalGeo = new THREE.PlaneGeometry(0.46, 0.115);
  for (const side of [1, -1]) {
    const arm = new THREE.Mesh(boomBarGeo, charcoalMat);
    arm.position.set(side * 0.43, 0, 0);
    loaderGroup.add(arm);
    const decal = new THREE.Mesh(decalGeo, loaderDecalMat);
    decal.rotation.order = "YXZ";
    decal.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    decal.rotation.x = 0;
    decal.rotation.z = side === 1 ? 0.44 : -0.44;
    decal.position.set(side * 0.48, 0.56, 0.66);
    loaderGroup.add(decal);
    const piston = new THREE.Mesh(
      new THREE.CylinderGeometry(0.026, 0.026, 0.58, 6, 1, true),
      chromeMat
    );
    piston.position.set(side * 0.425, 0.4, 0.72);
    piston.rotation.x = 1.24;
    loaderGroup.add(piston);
  }
  const bucketWidth = 1.18;
  const bucketShellGeo = extrudeSideProfileX(
    [
      [1.1, 0.14],
      [1.5, 0.14],
      [1.48, 0.19],
      [1.17, 0.21],
      [1.18, 0.48],
      [1.1, 0.5]
    ],
    bucketWidth
  );
  const bucketShell = new THREE.Mesh(bucketShellGeo, bucketMat);
  bucketShell.name = "loader_bucket";
  loaderGroup.add(bucketShell);
  const cheekGeo = extrudeSideProfileX(
    [
      [1.1, 0.14],
      [1.5, 0.14],
      [1.18, 0.48],
      [1.1, 0.5]
    ],
    0.045
  );
  for (const side of [1, -1]) {
    const cheek = new THREE.Mesh(cheekGeo, bucketMat);
    cheek.position.set(side * (bucketWidth / 2 - 0.022), 0, 0);
    loaderGroup.add(cheek);
  }
  const bucketBar = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.1, 0.08), darkIronMat);
  bucketBar.position.set(0, 0.3, 1.12);
  loaderGroup.add(bucketBar);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  tagExplode7(lightsGroup, [0, 0.06, 0.16]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const hlBezelGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.036, 8, 1, true);
  hlBezelGeo.rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.098, 8);
  for (const side of [1, -1]) {
    const bezel = new THREE.Mesh(hlBezelGeo, chromeMat);
    bezel.position.set(side * 0.21, 0.78, 1.052);
    lightsGroup.add(bezel);
    const lens = new THREE.Mesh(hlLensGeo, headlightMat);
    lens.position.set(side * 0.21, 0.78, 1.069);
    lightsGroup.add(lens);
    const tlFrame = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.05), darkIronMat);
    tlFrame.position.set(side * 0.68, 0.89, -1.16);
    lightsGroup.add(tlFrame);
    const tlLens = new THREE.Mesh(new THREE.PlaneGeometry(0.125, 0.062), taillightMat);
    tlLens.rotation.y = Math.PI;
    tlLens.position.set(side * 0.68, 0.89, -1.188);
    lightsGroup.add(tlLens);
  }
  const rearGroup = new THREE.Group();
  rearGroup.name = "rear_counterweight";
  tagExplode7(rearGroup, [0, -0.02, -0.22]);
  bodyTiltGroup.add(rearGroup);
  explodeParts.push(rearGroup);
  const counterweight = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.24, 0.22), charcoalMat);
  counterweight.position.set(0, 0.56, -1.04);
  rearGroup.add(counterweight);
  const hitchBlock = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.14), darkIronMat);
  hitchBlock.position.set(0, 0.42, -1.18);
  rearGroup.add(hitchBlock);
  const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.17), plateMat);
  rearPlate.rotation.y = Math.PI;
  rearPlate.position.set(0, 0.56, -1.155);
  rearGroup.add(rearPlate);
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelDefs = [
    { name: "wheel_fl", x: frontTrackX, y: frontR, z: frontAxleZ, r: frontR, w: frontW, dish: 0.055, side: "left", isFront: true, offset: [0.34, -0.04, 0.14] },
    { name: "wheel_fr", x: -frontTrackX, y: frontR, z: frontAxleZ, r: frontR, w: frontW, dish: 0.055, side: "right", isFront: true, offset: [-0.34, -0.04, 0.14] },
    { name: "wheel_rl", x: rearTrackX, y: rearR, z: rearAxleZ, r: rearR, w: rearW, dish: 0.095, side: "left", isFront: false, offset: [0.42, -0.04, -0.16] },
    { name: "wheel_rr", x: -rearTrackX, y: rearR, z: rearAxleZ, r: rearR, w: rearW, dish: 0.095, side: "right", isFront: false, offset: [-0.42, -0.04, -0.16] }
  ];
  for (const def of wheelDefs) {
    const { wheelGroup, spinGroup } = createTractorWheel({
      radius: def.r,
      width: def.w,
      dishDepth: def.dish,
      side: def.side,
      tireMat,
      rimMat,
      hubMat
    });
    wheelGroup.name = def.name;
    wheelGroup.position.set(def.x, def.y, def.z);
    tagExplode7(wheelGroup, def.offset);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (def.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  enableShadows7(root, true, true);
  const stats = computeObjectStats(root);
  const setLightsEnabled = (enabled) => {
    headlightMat.emissiveIntensity = enabled ? 1.65 : 0.06;
    taillightMat.emissiveIntensity = enabled ? 1.15 : 0.06;
  };
  const setPaintColor = (hex) => {
    yellowPaint.color.set(hex);
  };
  const dispose = () => {
    disposeGeometries(root);
    for (const mat of allMaterials) {
      mat.dispose();
    }
    for (const tex of textures) {
      tex.dispose();
    }
  };
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlightMat],
    taillightMaterials: [taillightMat],
    markerMaterials: [],
    stats,
    setLightsEnabled,
    setPaintColor,
    dispose
  };
}

// src/three/models/pinkLowrider.ts

function cabinSidePoint4(side, halfW0, halfW1, y0, y1, zFront0, zFront1, zRear0, zRear1, tHeight, uFrontToRear, outwardOffset) {
  const y = THREE.MathUtils.lerp(y0, y1, tHeight);
  const halfW = THREE.MathUtils.lerp(halfW0, halfW1, tHeight) + outwardOffset;
  const zFront = THREE.MathUtils.lerp(zFront0, zFront1, tHeight);
  const zRear = THREE.MathUtils.lerp(zRear0, zRear1, tHeight);
  const z = THREE.MathUtils.lerp(zFront, zRear, uFrontToRear);
  return [side * halfW, y, z];
}
function createTaperedPrism5(params) {
  const { y0, zFront0, zRear0, halfW0, y1, zFront1, zRear1, halfW1 } = params;
  const v = [
    [halfW0, y0, zFront0],
    [-halfW0, y0, zFront0],
    [-halfW0, y0, zRear0],
    [halfW0, y0, zRear0],
    [halfW1, y1, zFront1],
    [-halfW1, y1, zFront1],
    [-halfW1, y1, zRear1],
    [halfW1, y1, zRear1]
  ];
  const quads = [
    [1, 0, 4, 5],
    [3, 2, 6, 7],
    [0, 3, 7, 4],
    [2, 1, 5, 6],
    [5, 4, 7, 6],
    [2, 3, 0, 1]
  ];
  const positions = [];
  const uvs = [];
  for (const [a, b, c, d] of quads) {
    const pA = v[a];
    const pB = v[b];
    const pC = v[c];
    const pD = v[d];
    positions.push(
      pA[0],
      pA[1],
      pA[2],
      pB[0],
      pB[1],
      pB[2],
      pC[0],
      pC[1],
      pC[2],
      pA[0],
      pA[1],
      pA[2],
      pC[0],
      pC[1],
      pC[2],
      pD[0],
      pD[1],
      pD[2]
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
function enableShadows8(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode8(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function createChromeGrilleTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#4f5158";
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = "#dce0e6";
    for (const y of [10, 38, 66, 94, 118]) {
      ctx.fillRect(0, y, 512, 9);
    }
    ctx.fillStyle = "#cbd0d8";
    for (let x = 28; x < 512; x += 36) {
      ctx.fillRect(x, 0, 5, 128);
    }
    ctx.strokeStyle = "#e6eaf0";
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 498, 114);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createFloralStripeTexture(maxAnisotropy) {
  const w = 512;
  const h = 96;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#c8c8d0";
    ctx.fillRect(0, 26, w, 6);
    ctx.fillStyle = "#e89b44";
    ctx.fillRect(0, 36, w, 12);
    ctx.fillStyle = "#e8c456";
    ctx.fillRect(0, 52, w, 6);
    ctx.fillStyle = "#c8c8d0";
    ctx.fillRect(0, 62, w, 5);
    const drawFlower = (cx, cy, r, petalColor, centerColor) => {
      ctx.fillStyle = petalColor;
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 2 / 5 - Math.PI / 2;
        ctx.beginPath();
        ctx.arc(cx + Math.cos(a) * r * 0.65, cy + Math.sin(a) * r * 0.65, r * 0.52, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = centerColor;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.36, 0, Math.PI * 2);
      ctx.fill();
    };
    const drawLeaf = (cx, cy, rx, ry, angle) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.fillStyle = "#6db36b";
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    drawLeaf(125, 34, 14, 6, -0.45);
    drawLeaf(178, 56, 13, 6, 0.35);
    drawLeaf(288, 38, 12, 5, -0.4);
    drawLeaf(365, 58, 14, 6, 0.4);
    drawLeaf(442, 34, 12, 5, -0.3);
    drawFlower(86, 48, 22, "#f0cb48", "#d97828");
    drawFlower(218, 46, 14, "#7dd0a8", "#f0cb48");
    drawFlower(322, 46, 17, "#f2db66", "#e07036");
    drawFlower(412, 48, 13, "#ffe3e8", "#f0cb48");
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createWireSpokeTexture(maxAnisotropy) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const c = size / 2;
    ctx.fillStyle = "#20242b";
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = "#dde2ea";
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(c, c, 114, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "#cfd5df";
    ctx.lineWidth = 3.5;
    for (let i = 0; i < 32; i++) {
      const a = i * Math.PI * 2 / 32;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * 28, c + Math.sin(a) * 28);
      ctx.lineTo(c + Math.cos(a + 0.08) * 112, c + Math.sin(a + 0.08) * 112);
      ctx.stroke();
    }
    ctx.fillStyle = "#b9c0cc";
    ctx.beginPath();
    ctx.arc(c, c, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#eef2f7";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3 - Math.PI / 6;
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.lineTo(c + Math.cos(a) * 32, c + Math.sin(a) * 32);
      ctx.stroke();
    }
    ctx.fillStyle = "#737a87";
    ctx.beginPath();
    ctx.arc(c, c, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createLowriderPlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f2ead4";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#e05895";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = "#e05895";
    ctx.fillRect(10, 10, 236, 30);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 20px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("CRUISER", 128, 32);
    ctx.fillStyle = "#202634";
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("LOW-08", 128, 86);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createLowriderWheel(params) {
  const { radius, width, dishDepth, side, tireMat, chromeMat, spokeMat } = params;
  const segs = 10;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.72;
  const rimInnerR = radius * 0.62;
  const shoulderR = radius * 0.96;
  const lipX = halfW * 0.88;
  const tirePts = [
    new THREE.Vector2(rimOuterR * 0.99, -lipX),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.68),
    new THREE.Vector2(radius, halfW * 0.68),
    new THREE.Vector2(rimOuterR, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.56 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.05),
    new THREE.Vector2(rimInnerR, lipX * 1.08),
    new THREE.Vector2(rimInnerR * 0.96, hubX)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, chromeMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const spokeDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rimInnerR * 0.98, 10).rotateY(Math.PI / 2),
    spokeMat
  );
  spokeDisc.position.x = hubX - 2e-3;
  spinGroup.add(spokeDisc);
  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.036, 0.048, 0.042, 6, 1, true).rotateZ(-Math.PI / 2),
    chromeMat
  );
  hubCap.position.x = hubX + 0.02;
  spinGroup.add(hubCap);
  const innerCap = new THREE.Mesh(
    new THREE.CircleGeometry(rimOuterR * 0.99, 6).rotateY(-Math.PI / 2),
    tireMat
  );
  innerCap.position.x = -lipX;
  spinGroup.add(innerCap);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildPinkLowrider(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options?.paintHex ?? "#e85f9d"),
    roughness: 0.34,
    metalness: 0.14,
    flatShading: true
  });
  const creamRoof = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eae3cc"),
    roughness: 0.62,
    metalness: 0.02,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6a7dd2"),
    roughness: 0.24,
    metalness: 0.15,
    flatShading: true
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#d8dde6"),
    roughness: 0.2,
    metalness: 0.86,
    flatShading: true
  });
  const darkTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2d3138"),
    roughness: 0.82,
    metalness: 0.14,
    flatShading: true
  });
  const wheelWell = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#14171c"),
    roughness: 0.95,
    metalness: 0,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#393c43"),
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true
  });
  const plateWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eceae2"),
    roughness: 0.48,
    metalness: 0.05,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff4d0"),
    emissive: new THREE.Color("#ffc94d"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0
  });
  const taillight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e0303e"),
    emissive: new THREE.Color("#d11b2a"),
    emissiveIntensity: 1.45,
    roughness: 0.24,
    metalness: 0.05
  });
  const reverseLight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f4f6fa"),
    emissive: new THREE.Color("#e8edf5"),
    emissiveIntensity: 0.65,
    roughness: 0.24,
    metalness: 0.05
  });
  const grilleTex = createChromeGrilleTexture(maxAniso);
  const grilleMat = new THREE.MeshStandardMaterial({
    map: grilleTex,
    roughness: 0.26,
    metalness: 0.65,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const floralTex = createFloralStripeTexture(maxAniso);
  const floralMat = new THREE.MeshStandardMaterial({
    map: floralTex,
    transparent: true,
    alphaTest: 0.35,
    roughness: 0.46,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const wireTex = createWireSpokeTexture(maxAniso);
  const wireMat = new THREE.MeshStandardMaterial({
    map: wireTex,
    roughness: 0.24,
    metalness: 0.78
  });
  const rearPlateTex = createLowriderPlateTexture(maxAniso);
  const rearPlateMat = new THREE.MeshStandardMaterial({
    map: rearPlateTex,
    roughness: 0.52,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const allMaterials = [
    bodyPaint,
    creamRoof,
    glass,
    chrome,
    darkTrim,
    wheelWell,
    tireMat,
    plateWhite,
    headlight,
    taillight,
    reverseLight,
    grilleMat,
    floralMat,
    wireMat,
    rearPlateMat
  ];
  const root = new THREE.Group();
  root.name = "pink_lowrider_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelR = 0.27;
  const wheelGroundY = wheelR * Math.cos(Math.PI / 10);
  const frontAxleZ = 1.06;
  const rearAxleZ = -1.04;
  const bodyHalfW = 0.74;
  const bodyWidth = bodyHalfW * 2;
  const beltlineY = 0.61;
  const lowerBodyGroup = new THREE.Group();
  lowerBodyGroup.name = "lower_body";
  const hullProfile = [
    // Low long rear deck
    [-1.6, 0.14],
    [-1.66, 0.2],
    [-1.66, 0.56],
    [-1.58, 0.61],
    // Long low beltline
    [0.54, 0.62],
    // Long flat sleek hood sloping gently down to classic brow
    [1.58, 0.56],
    [1.66, 0.5],
    [1.66, 0.2],
    [1.6, 0.14],
    // Front wheel well cutout
    [1.38, 0.14],
    [1.34, 0.39],
    [1.22, 0.53],
    [1.06, 0.56],
    [0.9, 0.53],
    [0.78, 0.39],
    [0.74, 0.14],
    // Very long slammed rocker sill
    [-0.72, 0.14],
    // Rear wheel well cutout
    [-0.76, 0.39],
    [-0.88, 0.53],
    [-1.04, 0.56],
    [-1.2, 0.53],
    [-1.32, 0.39],
    [-1.36, 0.14]
  ];
  const hullMesh = new THREE.Mesh(extrudeSideProfileX(hullProfile, bodyWidth), bodyPaint);
  hullMesh.name = "hull_shell";
  lowerBodyGroup.add(hullMesh);
  const hoodRib = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.022, 0.96), bodyPaint);
  hoodRib.position.set(0, 0.598, 1.08);
  hoodRib.rotation.x = 0.058;
  lowerBodyGroup.add(hoodRib);
  const trunkRib = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.018, 0.62), bodyPaint);
  trunkRib.position.set(0, 0.598, -1.26);
  trunkRib.rotation.x = -0.025;
  lowerBodyGroup.add(trunkRib);
  const innerCore = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.3, 2.94), wheelWell);
  innerCore.position.set(0, 0.31, 0.01);
  lowerBodyGroup.add(innerCore);
  const floralGeo = new THREE.PlaneGeometry(1.42, 0.21);
  const qTrimGeo = new THREE.PlaneGeometry(0.28, 0.045);
  for (const side of [1, -1]) {
    const rotY = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    const xOut = side * (bodyHalfW + 5e-3);
    const floral = new THREE.Mesh(floralGeo, floralMat);
    floral.rotation.y = rotY;
    floral.position.set(xOut, 0.39, 0.02);
    floral.name = side === 1 ? "floral_left" : "floral_right";
    lowerBodyGroup.add(floral);
    const qTrim = new THREE.Mesh(qTrimGeo, chrome);
    qTrim.rotation.y = rotY;
    qTrim.position.set(xOut, 0.41, -1.5);
    lowerBodyGroup.add(qTrim);
  }
  enableShadows8(lowerBodyGroup);
  tagExplode8(lowerBodyGroup, [0, 0, 0]);
  bodyTiltGroup.add(lowerBodyGroup);
  explodeParts.push(lowerBodyGroup);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  const fenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.305,
    outerRadius: 0.415,
    topFlat: 0.37,
    bottomY: -0.105,
    width: 0.145,
    segments: 4
  });
  const fL = new THREE.Mesh(fenderGeo, bodyPaint);
  fL.position.set(bodyHalfW - 0.01, wheelR, frontAxleZ);
  fendersGroup.add(fL);
  const fR = new THREE.Mesh(fenderGeo, bodyPaint);
  fR.rotation.y = Math.PI;
  fR.position.set(-(bodyHalfW - 0.01), wheelR, frontAxleZ);
  fendersGroup.add(fR);
  const rL = new THREE.Mesh(fenderGeo, bodyPaint);
  rL.position.set(bodyHalfW - 0.01, wheelR, rearAxleZ);
  fendersGroup.add(rL);
  const rR = new THREE.Mesh(fenderGeo, bodyPaint);
  rR.rotation.y = Math.PI;
  rR.position.set(-(bodyHalfW - 0.01), wheelR, rearAxleZ);
  fendersGroup.add(rR);
  enableShadows8(fendersGroup);
  tagExplode8(fendersGroup, [0, 0.13, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const cabinGroup = new THREE.Group();
  cabinGroup.name = "cabin_vinyl_roof";
  const cabY0 = beltlineY - 0.01;
  const cabY1 = 1.07;
  const cabHalfW0 = 0.7;
  const cabHalfW1 = 0.59;
  const cabFrontZ0 = 0.56;
  const cabFrontZ1 = 0.24;
  const cabRearZ0 = -0.94;
  const cabRearZ1 = -0.6;
  const cabinMesh = new THREE.Mesh(
    createTaperedPrism5({
      y0: cabY0,
      y1: cabY1,
      halfW0: cabHalfW0,
      halfW1: cabHalfW1,
      zFront0: cabFrontZ0,
      zFront1: cabFrontZ1,
      zRear0: cabRearZ0,
      zRear1: cabRearZ1
    }),
    creamRoof
  );
  cabinMesh.name = "cabin_shell";
  cabinGroup.add(cabinMesh);
  const roofCrown = new THREE.Mesh(
    createTaperedPrism5({
      y0: cabY1 - 2e-3,
      y1: cabY1 + 0.055,
      halfW0: cabHalfW1,
      halfW1: cabHalfW1 - 0.08,
      zFront0: cabFrontZ1,
      zFront1: cabFrontZ1 - 0.08,
      zRear0: cabRearZ1,
      zRear1: cabRearZ1 + 0.08
    }),
    creamRoof
  );
  cabinGroup.add(roofCrown);
  enableShadows8(cabinGroup);
  tagExplode8(cabinGroup, [0, 0.48, 0]);
  bodyTiltGroup.add(cabinGroup);
  explodeParts.push(cabinGroup);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows";
  const faceOffset = 0.01;
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabFrontZ0 - cabFrontZ1);
    const nY = (cabFrontZ0 - cabFrontZ1) / nLen;
    const nZ = (cabY1 - cabY0) / nLen;
    const tBot = 0.08;
    const tTop = 0.88;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.075;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.07;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tTop) + nZ * faceOffset;
    const ws = new THREE.Mesh(
      createQuadGeometry([-xBot, yBot, zBot], [xBot, yBot, zBot], [xTop, yTop, zTop], [-xTop, yTop, zTop]),
      glass
    );
    ws.name = "windshield";
    windowsGroup.add(ws);
  }
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabRearZ1 - cabRearZ0);
    const nY = (cabRearZ1 - cabRearZ0) / nLen;
    const nZ = -(cabY1 - cabY0) / nLen;
    const tBot = 0.12;
    const tTop = 0.86;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.085;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.08;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tTop) + nZ * faceOffset;
    const rw = new THREE.Mesh(
      createQuadGeometry([xBot, yBot, zBot], [-xBot, yBot, zBot], [-xTop, yTop, zTop], [xTop, yTop, zTop]),
      glass
    );
    rw.name = "rear_window";
    windowsGroup.add(rw);
  }
  for (const side of [1, -1]) {
    const tBot = 0.09;
    const tTop = 0.86;
    const eps = 0.011;
    const dFL = cabinSidePoint4(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.08, eps);
    const dRL = cabinSidePoint4(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.56, eps);
    const dRT = cabinSidePoint4(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.62, eps);
    const dFT = cabinSidePoint4(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.11, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(dFL, dRL, dRT, dFT) : createQuadGeometry(dRL, dFL, dFT, dRT), glass)
    );
    const rFL = cabinSidePoint4(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.6, eps);
    const rRL = cabinSidePoint4(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.9, eps);
    const rRT = cabinSidePoint4(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.89, eps);
    const rFT = cabinSidePoint4(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.66, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(rFL, rRL, rRT, rFT) : createQuadGeometry(rRL, rFL, rFT, rRT), glass)
    );
  }
  enableShadows8(windowsGroup, false, true);
  tagExplode8(windowsGroup, [0, 0.74, 0]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  const chromeGroup = new THREE.Group();
  chromeGroup.name = "chrome_bumpers_and_grille";
  const grilleMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.165), grilleMat);
  grilleMesh.position.set(0, 0.39, 1.666);
  grilleMesh.name = "front_grille";
  chromeGroup.add(grilleMesh);
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.095, 0.14), chrome);
  frontBumper.position.set(0, 0.245, 1.68);
  chromeGroup.add(frontBumper);
  const guardGeo = new THREE.BoxGeometry(0.088, 0.135, 0.155);
  for (const side of [1, -1]) {
    const fGuard = new THREE.Mesh(guardGeo, chrome);
    fGuard.position.set(side * 0.42, 0.255, 1.695);
    chromeGroup.add(fGuard);
    const rGuard = new THREE.Mesh(guardGeo, chrome);
    rGuard.position.set(side * 0.46, 0.255, -1.695);
    chromeGroup.add(rGuard);
  }
  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.095, 0.024), plateWhite);
  frontPlate.position.set(0, 0.24, 1.752);
  chromeGroup.add(frontPlate);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.095, 0.14), chrome);
  rearBumper.position.set(0, 0.245, -1.68);
  chromeGroup.add(rearBumper);
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.024), darkTrim);
  plateFrame.position.set(0, 0.44, -1.664);
  chromeGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.15), rearPlateMat);
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.44, -1.678);
  plateMesh.name = "rear_plate";
  chromeGroup.add(plateMesh);
  const exhGeo = new THREE.CylinderGeometry(0.044, 0.048, 0.24, 7, 1, true).rotateX(Math.PI / 2);
  const exhHoleGeo = new THREE.CircleGeometry(0.044, 7).rotateY(Math.PI);
  for (const side of [1, -1]) {
    const exhGroup = new THREE.Group();
    exhGroup.position.set(side * 0.48, 0.16, -1.67);
    const pipe = new THREE.Mesh(exhGeo, chrome);
    exhGroup.add(pipe);
    const hole = new THREE.Mesh(exhHoleGeo, wheelWell);
    hole.position.z = -0.121;
    exhGroup.add(hole);
    chromeGroup.add(exhGroup);
  }
  enableShadows8(chromeGroup);
  tagExplode8(chromeGroup, [0, -0.05, 0.46]);
  bodyTiltGroup.add(chromeGroup);
  explodeParts.push(chromeGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const quadBezelGeo = new THREE.BoxGeometry(0.34, 0.165, 0.036);
  const hlLensGeo = new THREE.CircleGeometry(0.068, 8);
  for (const side of [1, -1]) {
    const cx = side * 0.56;
    const housing = new THREE.Mesh(quadBezelGeo, chrome);
    housing.position.set(cx, 0.39, 1.662);
    lightsGroup.add(housing);
    const innerX = cx - side * 0.082;
    const outerX = cx + side * 0.082;
    const innerLens = new THREE.Mesh(hlLensGeo, headlight);
    innerLens.position.set(innerX, 0.39, 1.682);
    innerLens.name = side === 1 ? "headlight_inner_left" : "headlight_inner_right";
    lightsGroup.add(innerLens);
    const outerLens = new THREE.Mesh(hlLensGeo, headlight);
    outerLens.position.set(outerX, 0.39, 1.682);
    outerLens.name = side === 1 ? "headlight_outer_left" : "headlight_outer_right";
    lightsGroup.add(outerLens);
  }
  const tlBarGeo = new THREE.BoxGeometry(0.46, 0.145, 0.028);
  const tlRingGeo = new THREE.CircleGeometry(0.058, 8);
  const tlDotGeo = new THREE.CircleGeometry(0.048, 8);
  for (const side of [1, -1]) {
    const cx = side * 0.48;
    const bar = new THREE.Mesh(tlBarGeo, chrome);
    bar.position.set(cx, 0.44, -1.662);
    lightsGroup.add(bar);
    for (let i = 0; i < 3; i++) {
      const lx = cx + side * (i - 1) * 0.14;
      const ring = new THREE.Mesh(tlRingGeo, darkTrim);
      ring.rotation.y = Math.PI;
      ring.position.set(lx, 0.44, -1.678);
      lightsGroup.add(ring);
      const dot = new THREE.Mesh(tlDotGeo, i === 0 ? reverseLight : taillight);
      dot.rotation.y = Math.PI;
      dot.position.set(lx, 0.44, -1.682);
      if (i === 1) {
        dot.name = side === 1 ? "taillight_left" : "taillight_right";
      }
      lightsGroup.add(dot);
    }
  }
  tagExplode8(lightsGroup, [0, 0.04, 0.62]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const trimGroup = new THREE.Group();
  trimGroup.name = "mirrors_and_handles";
  const stalkGeo = new THREE.BoxGeometry(0.11, 0.024, 0.03);
  const capGeo = new THREE.BoxGeometry(0.1, 0.064, 0.052);
  const mGlassGeo = new THREE.PlaneGeometry(0.078, 0.046);
  const handleGeo = new THREE.BoxGeometry(0.032, 0.026, 0.16);
  for (const side of [1, -1]) {
    const mirrorUnit = new THREE.Group();
    mirrorUnit.name = side === 1 ? "mirror_left" : "mirror_right";
    mirrorUnit.position.set(side * 0.7, 0.665, 0.39);
    const stalk = new THREE.Mesh(stalkGeo, chrome);
    stalk.position.set(side * 0.05, -0.014, 0);
    stalk.rotation.z = side * 0.32;
    mirrorUnit.add(stalk);
    const cap = new THREE.Mesh(capGeo, chrome);
    cap.position.set(side * 0.105, 0.018, 0);
    mirrorUnit.add(cap);
    const mGlass = new THREE.Mesh(mGlassGeo, glass);
    mGlass.rotation.y = Math.PI;
    mGlass.position.set(side * 0.105, 0.018, -0.028);
    mirrorUnit.add(mGlass);
    trimGroup.add(mirrorUnit);
    const handle = new THREE.Mesh(handleGeo, chrome);
    handle.position.set(side * (bodyHalfW + 0.012), 0.545, -0.18);
    trimGroup.add(handle);
  }
  enableShadows8(trimGroup);
  tagExplode8(trimGroup, [0, 0.22, 0.12]);
  bodyTiltGroup.add(trimGroup);
  explodeParts.push(trimGroup);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.77, z: frontAxleZ, width: 0.25, dish: 0.095, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.77, z: frontAxleZ, width: 0.25, dish: 0.095, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.78, z: rearAxleZ, width: 0.265, dish: 0.108, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.78, z: rearAxleZ, width: 0.265, dish: 0.108, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createLowriderWheel({
      radius: wheelR,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMat,
      chromeMat: chrome,
      spokeMat: wireMat
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wheelGroundY, wp.z);
    tagExplode8(wheelGroup, [wp.side === "left" ? 0.56 : -0.56, 0, wp.isFront ? 0.14 : -0.14]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlight],
    taillightMaterials: [taillight, reverseLight],
    markerMaterials: [],
    stats,
    setLightsEnabled: (enabled) => {
      headlight.emissiveIntensity = enabled ? 1.55 : 0.08;
      taillight.emissiveIntensity = enabled ? 1.45 : 0.1;
      reverseLight.emissiveIntensity = enabled ? 0.65 : 0.05;
    },
    setPaintColor: (hex) => {
      bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      grilleTex.dispose();
      floralTex.dispose();
      wireTex.dispose();
      rearPlateTex.dispose();
      for (const m of allMaterials) {
        m.dispose();
      }
    }
  };
}

// src/three/models/pizzaPickup.ts

function cabinSidePoint5(side, halfW0, halfW1, y0, y1, zFront0, zFront1, zRear0, zRear1, tHeight, uFrontToRear, outwardOffset) {
  const y = THREE.MathUtils.lerp(y0, y1, tHeight);
  const halfW = THREE.MathUtils.lerp(halfW0, halfW1, tHeight) + outwardOffset;
  const zFront = THREE.MathUtils.lerp(zFront0, zFront1, tHeight);
  const zRear = THREE.MathUtils.lerp(zRear0, zRear1, tHeight);
  const z = THREE.MathUtils.lerp(zFront, zRear, uFrontToRear);
  return [side * halfW, y, z];
}
function createTaperedPrism6(params) {
  const { y0, zFront0, zRear0, halfW0, y1, zFront1, zRear1, halfW1 } = params;
  const v = [
    [halfW0, y0, zFront0],
    [-halfW0, y0, zFront0],
    [-halfW0, y0, zRear0],
    [halfW0, y0, zRear0],
    [halfW1, y1, zFront1],
    [-halfW1, y1, zFront1],
    [-halfW1, y1, zRear1],
    [halfW1, y1, zRear1]
  ];
  const quads = [
    [1, 0, 4, 5],
    [3, 2, 6, 7],
    [0, 3, 7, 4],
    [2, 1, 5, 6],
    [5, 4, 7, 6],
    [2, 3, 0, 1]
  ];
  const positions = [];
  const uvs = [];
  for (const [a, b, c, d] of quads) {
    const pA = v[a];
    const pB = v[b];
    const pC = v[c];
    const pD = v[d];
    positions.push(
      pA[0],
      pA[1],
      pA[2],
      pB[0],
      pB[1],
      pB[2],
      pC[0],
      pC[1],
      pC[2],
      pA[0],
      pA[1],
      pA[2],
      pC[0],
      pC[1],
      pC[2],
      pD[0],
      pD[1],
      pD[2]
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
function enableShadows9(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode9(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function createPickupGrilleTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#393d44";
    ctx.fillRect(0, 0, 256, 160);
    ctx.strokeStyle = "#d9d4c6";
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 146);
    const slats = 7;
    const innerW = 228;
    const step = innerW / (slats + 1);
    ctx.fillStyle = "#e0dbcd";
    for (let i = 1; i <= slats; i += 1) {
      const x = Math.round(14 + i * step - 7);
      ctx.fillRect(x, 12, 14, 136);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createPizzaSignTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#fff5d8";
    ctx.fillRect(0, 0, 320, 128);
    ctx.strokeStyle = "#e7cf9a";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 310, 118);
    ctx.fillStyle = "#9c7340";
    ctx.font = "bold 76px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("PIZZA", 160, 67);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createPizzaBoxTopTexture(maxAnisotropy) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#c8af86";
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = "#ab9067";
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, size - 20, size - 20);
    ctx.strokeStyle = "#b4533c";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 54, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#b4533c";
    ctx.font = "bold 30px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("HOT!", size / 2, size / 2 + 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createPizzaPlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f2ead9";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#cf432d";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = "#cf432d";
    ctx.fillRect(10, 10, 236, 30);
    ctx.fillStyle = "#fff5e0";
    ctx.font = "bold 20px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("HOT DELIVERY", 128, 32);
    ctx.fillStyle = "#24201c";
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("PZA-09", 128, 86);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createPickupWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, hubMat } = params;
  const segs = 10;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.66;
  const rimInnerR = radius * 0.55;
  const shoulderR = radius * 0.95;
  const lipX = halfW * 0.88;
  const tirePts = [
    new THREE.Vector2(rimOuterR * 0.99, -lipX),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.68),
    new THREE.Vector2(radius, halfW * 0.68),
    new THREE.Vector2(rimOuterR, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.55 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.04),
    new THREE.Vector2(rimInnerR, lipX * 1.06),
    new THREE.Vector2(rimInnerR * 0.94, hubX)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const backDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rimInnerR * 0.96, 8).rotateY(Math.PI / 2),
    rimMat
  );
  backDisc.position.x = hubX - 5e-3;
  spinGroup.add(backDisc);
  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.054, 0.07, 0.054, 6, 1, true).rotateZ(-Math.PI / 2),
    hubMat
  );
  hubCap.position.x = hubX + 0.025;
  spinGroup.add(hubCap);
  const hubFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.054, 6).rotateY(Math.PI / 2),
    hubMat
  );
  hubFace.position.x = hubX + 0.052;
  spinGroup.add(hubFace);
  const innerCap = new THREE.Mesh(
    new THREE.CircleGeometry(rimOuterR * 0.99, 6).rotateY(-Math.PI / 2),
    tireMat
  );
  innerCap.position.x = -lipX;
  spinGroup.add(innerCap);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildPizzaPickup(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options?.paintHex ?? "#df4d36"),
    roughness: 0.42,
    metalness: 0.06,
    flatShading: true
  });
  const creamCab = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e8e0c9"),
    roughness: 0.54,
    metalness: 0.03,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6a7dd2"),
    roughness: 0.25,
    metalness: 0.14,
    flatShading: true
  });
  const bumperGray = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#a49e93"),
    roughness: 0.54,
    metalness: 0.24,
    flatShading: true
  });
  const darkTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2c3037"),
    roughness: 0.84,
    metalness: 0.1,
    flatShading: true
  });
  const bedLiner = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#26282e"),
    roughness: 0.92,
    metalness: 0.06,
    flatShading: true
  });
  const wheelWell = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#14171c"),
    roughness: 0.95,
    metalness: 0,
    flatShading: true
  });
  const pipeMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#777d87"),
    roughness: 0.36,
    metalness: 0.68,
    flatShading: true
  });
  const cardboardMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#c7ad82"),
    roughness: 0.88,
    metalness: 0,
    flatShading: true
  });
  const cardboardSeamMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#9e8259"),
    roughness: 0.92,
    metalness: 0,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#393c43"),
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#a7adb7"),
    roughness: 0.36,
    metalness: 0.48,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#646b75"),
    roughness: 0.44,
    metalness: 0.52,
    flatShading: true
  });
  const plateWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eaecf0"),
    roughness: 0.48,
    metalness: 0.05,
    flatShading: true
  });
  const handleSilver = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#b6b9be"),
    roughness: 0.34,
    metalness: 0.62,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff4d0"),
    emissive: new THREE.Color("#ffc94d"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0
  });
  const taillight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e0303e"),
    emissive: new THREE.Color("#d11b2a"),
    emissiveIntensity: 1.4,
    roughness: 0.24,
    metalness: 0.05
  });
  const amberMarker = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f58c22"),
    emissive: new THREE.Color("#ff7b12"),
    emissiveIntensity: 1.15,
    roughness: 0.28,
    metalness: 0.02
  });
  const signGlowMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f5ebd2"),
    emissive: new THREE.Color("#ffd37c"),
    emissiveIntensity: 0.85,
    roughness: 0.32,
    metalness: 0
  });
  const grilleTex = createPickupGrilleTexture(maxAniso);
  const grilleMat = new THREE.MeshStandardMaterial({
    map: grilleTex,
    roughness: 0.42,
    metalness: 0.28,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const pizzaSignTex = createPizzaSignTexture(maxAniso);
  const pizzaSignFaceMat = new THREE.MeshStandardMaterial({
    map: pizzaSignTex,
    emissiveMap: pizzaSignTex,
    emissive: new THREE.Color("#ffd685"),
    emissiveIntensity: 1.15,
    roughness: 0.25,
    metalness: 0
  });
  const boxTopTex = createPizzaBoxTopTexture(maxAniso);
  const boxTopMat = new THREE.MeshStandardMaterial({
    map: boxTopTex,
    roughness: 0.86,
    metalness: 0
  });
  const rearPlateTex = createPizzaPlateTexture(maxAniso);
  const rearPlateMat = new THREE.MeshStandardMaterial({
    map: rearPlateTex,
    roughness: 0.52,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const allMaterials = [
    bodyPaint,
    creamCab,
    glass,
    bumperGray,
    darkTrim,
    bedLiner,
    wheelWell,
    pipeMetal,
    cardboardMat,
    cardboardSeamMat,
    tireMat,
    rimMat,
    hubMat,
    plateWhite,
    handleSilver,
    headlight,
    taillight,
    amberMarker,
    signGlowMat,
    grilleMat,
    pizzaSignFaceMat,
    boxTopMat,
    rearPlateMat
  ];
  const root = new THREE.Group();
  root.name = "pizza_pickup_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelR = 0.285;
  const wheelGroundY = wheelR * Math.cos(Math.PI / 10);
  const frontAxleZ = 0.96;
  const rearAxleZ = -0.94;
  const bodyHalfW = 0.72;
  const bodyWidth = bodyHalfW * 2;
  const beltlineY = 0.66;
  const bedFrontZ = -0.34;
  const bedRearZ = -1.5;
  const bedWallThickness = 0.14;
  const bedFloorY = 0.36;
  const lowerBodyGroup = new THREE.Group();
  lowerBodyGroup.name = "lower_body";
  const frontHullProfile = [
    [bedFrontZ, 0.16],
    [bedFrontZ, beltlineY],
    [0.54, beltlineY],
    [1.43, 0.59],
    [1.5, 0.53],
    [1.5, 0.21],
    [1.44, 0.16],
    // Front wheel well cutout
    [1.3, 0.16],
    [1.26, 0.42],
    [1.13, 0.57],
    [0.96, 0.6],
    [0.79, 0.57],
    [0.66, 0.42],
    [0.62, 0.16]
  ];
  const frontHullMesh = new THREE.Mesh(
    extrudeSideProfileX(frontHullProfile, bodyWidth),
    bodyPaint
  );
  frontHullMesh.name = "front_hull";
  lowerBodyGroup.add(frontHullMesh);
  const bedWallProfile = [
    [bedRearZ + 0.06, 0.16],
    [bedRearZ, 0.22],
    [bedRearZ, beltlineY],
    [bedFrontZ, beltlineY],
    [bedFrontZ, 0.16],
    // Rear wheel well cutout
    [-0.6, 0.16],
    [-0.64, 0.42],
    [-0.77, 0.57],
    [-0.94, 0.6],
    [-1.11, 0.57],
    [-1.24, 0.42],
    [-1.28, 0.16]
  ];
  const bedWallGeo = extrudeSideProfileX(bedWallProfile, bedWallThickness);
  for (const side of [1, -1]) {
    const wall = new THREE.Mesh(bedWallGeo, bodyPaint);
    wall.position.x = side * (bodyHalfW - bedWallThickness / 2);
    wall.name = side === 1 ? "bed_wall_left" : "bed_wall_right";
    lowerBodyGroup.add(wall);
  }
  const tailgate = new THREE.Mesh(
    new THREE.BoxGeometry(bodyWidth - bedWallThickness * 2 + 0.02, beltlineY - 0.16, 0.14),
    bodyPaint
  );
  tailgate.position.set(0, (beltlineY + 0.16) / 2, bedRearZ + 0.07);
  tailgate.name = "tailgate";
  lowerBodyGroup.add(tailgate);
  const bedInnerW = bodyWidth - bedWallThickness * 2 + 0.02;
  const bedLen = bedFrontZ - bedRearZ - 0.12;
  const bedFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(bedInnerW, bedLen).rotateX(-Math.PI / 2),
    bedLiner
  );
  bedFloor.position.set(0, bedFloorY, (bedFrontZ + bedRearZ + 0.12) / 2);
  bedFloor.name = "bed_floor";
  lowerBodyGroup.add(bedFloor);
  const underChassis = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.22, 2.58), wheelWell);
  underChassis.position.set(0, 0.27, 0.02);
  lowerBodyGroup.add(underChassis);
  const tubGeo = new THREE.BoxGeometry(0.14, 0.2, 0.56);
  for (const side of [1, -1]) {
    const tub = new THREE.Mesh(tubGeo, bedLiner);
    tub.position.set(side * (bodyHalfW - bedWallThickness - 0.05), bedFloorY + 0.09, rearAxleZ);
    lowerBodyGroup.add(tub);
  }
  enableShadows9(lowerBodyGroup);
  tagExplode9(lowerBodyGroup, [0, 0, 0]);
  bodyTiltGroup.add(lowerBodyGroup);
  explodeParts.push(lowerBodyGroup);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  const fenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.32,
    outerRadius: 0.435,
    topFlat: 0.39,
    bottomY: -0.105,
    width: 0.15,
    segments: 3
  });
  const fL = new THREE.Mesh(fenderGeo, bodyPaint);
  fL.position.set(bodyHalfW - 0.01, wheelR, frontAxleZ);
  fendersGroup.add(fL);
  const fR = new THREE.Mesh(fenderGeo, bodyPaint);
  fR.rotation.y = Math.PI;
  fR.position.set(-(bodyHalfW - 0.01), wheelR, frontAxleZ);
  fendersGroup.add(fR);
  const rL = new THREE.Mesh(fenderGeo, bodyPaint);
  rL.position.set(bodyHalfW - 0.01, wheelR, rearAxleZ);
  fendersGroup.add(rL);
  const rR = new THREE.Mesh(fenderGeo, bodyPaint);
  rR.rotation.y = Math.PI;
  rR.position.set(-(bodyHalfW - 0.01), wheelR, rearAxleZ);
  fendersGroup.add(rR);
  enableShadows9(fendersGroup);
  tagExplode9(fendersGroup, [0, 0.14, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const cabinGroup = new THREE.Group();
  cabinGroup.name = "cabin_greenhouse";
  const cabY0 = beltlineY - 0.01;
  const cabY1 = 1.28;
  const cabHalfW0 = 0.68;
  const cabHalfW1 = 0.54;
  const cabFrontZ0 = 0.52;
  const cabFrontZ1 = 0.22;
  const cabRearZ0 = -0.35;
  const cabRearZ1 = -0.25;
  const cabinMesh = new THREE.Mesh(
    createTaperedPrism6({
      y0: cabY0,
      y1: cabY1,
      halfW0: cabHalfW0,
      halfW1: cabHalfW1,
      zFront0: cabFrontZ0,
      zFront1: cabFrontZ1,
      zRear0: cabRearZ0,
      zRear1: cabRearZ1
    }),
    creamCab
  );
  cabinMesh.name = "cabin_shell";
  cabinGroup.add(cabinMesh);
  const signBase = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.032, 0.18), darkTrim);
  signBase.position.set(0, 1.292, -0.02);
  cabinGroup.add(signBase);
  const signBox = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.23, 0.13), signGlowMat);
  signBox.position.set(0, 1.415, -0.02);
  signBox.name = "pizza_sign";
  cabinGroup.add(signBox);
  const signFront = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.195), pizzaSignFaceMat);
  signFront.position.set(0, 1.415, 0.047);
  signFront.name = "pizza_sign_front";
  cabinGroup.add(signFront);
  const signBack = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.195), pizzaSignFaceMat);
  signBack.rotation.y = Math.PI;
  signBack.position.set(0, 1.415, -0.087);
  signBack.name = "pizza_sign_back";
  cabinGroup.add(signBack);
  enableShadows9(cabinGroup);
  tagExplode9(cabinGroup, [0, 0.5, 0]);
  bodyTiltGroup.add(cabinGroup);
  explodeParts.push(cabinGroup);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows";
  const faceOffset = 0.01;
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabFrontZ0 - cabFrontZ1);
    const nY = (cabFrontZ0 - cabFrontZ1) / nLen;
    const nZ = (cabY1 - cabY0) / nLen;
    const tBot = 0.08;
    const tTop = 0.9;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.075;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.068;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tTop) + nZ * faceOffset;
    const ws = new THREE.Mesh(
      createQuadGeometry([-xBot, yBot, zBot], [xBot, yBot, zBot], [xTop, yTop, zTop], [-xTop, yTop, zTop]),
      glass
    );
    ws.name = "windshield";
    windowsGroup.add(ws);
  }
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabRearZ1 - cabRearZ0);
    const nY = (cabRearZ1 - cabRearZ0) / nLen;
    const nZ = -(cabY1 - cabY0) / nLen;
    const tBot = 0.16;
    const tTop = 0.88;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.085;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.08;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tTop) + nZ * faceOffset;
    const rw = new THREE.Mesh(
      createQuadGeometry([xBot, yBot, zBot], [-xBot, yBot, zBot], [-xTop, yTop, zTop], [xTop, yTop, zTop]),
      glass
    );
    rw.name = "rear_window";
    windowsGroup.add(rw);
  }
  for (const side of [1, -1]) {
    const tBot = 0.09;
    const tTop = 0.89;
    const eps = 0.011;
    const dFL = cabinSidePoint5(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.08, eps);
    const dRL = cabinSidePoint5(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.62, eps);
    const dRT = cabinSidePoint5(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.62, eps);
    const dFT = cabinSidePoint5(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.11, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(dFL, dRL, dRT, dFT) : createQuadGeometry(dRL, dFL, dFT, dRT), glass)
    );
    const qFL = cabinSidePoint5(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.7, eps);
    const qRL = cabinSidePoint5(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.92, eps);
    const qRT = cabinSidePoint5(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.91, eps);
    const qFT = cabinSidePoint5(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.71, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(qFL, qRL, qRT, qFT) : createQuadGeometry(qRL, qFL, qFT, qRT), glass)
    );
  }
  enableShadows9(windowsGroup, false, true);
  tagExplode9(windowsGroup, [0, 0.78, 0]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  const cargoGroup = new THREE.Group();
  cargoGroup.name = "pizza_cargo_and_pipes";
  const boxCount = 5;
  const boxSize = 0.66;
  const boxH = 0.09;
  const seamH = 0.015;
  const stackCenterZ = -0.73;
  const yawOffsets = [0.02, -0.04, 0.03, -0.02, 0.045];
  const boxSideGeo = new THREE.BoxGeometry(boxSize, boxH, boxSize);
  const totalStackH = boxCount * boxH + (boxCount - 1) * seamH - 0.02;
  const seamCore = new THREE.Mesh(
    new THREE.BoxGeometry(boxSize * 0.94, totalStackH, boxSize * 0.94),
    cardboardSeamMat
  );
  seamCore.position.set(0, bedFloorY + totalStackH / 2 + 0.01, stackCenterZ);
  cargoGroup.add(seamCore);
  for (let i = 0; i < boxCount; i += 1) {
    const baseY = bedFloorY + i * (boxH + seamH);
    const boxMaterials = i === boxCount - 1 ? [cardboardMat, cardboardMat, boxTopMat, cardboardMat, cardboardMat, cardboardMat] : cardboardMat;
    const box = new THREE.Mesh(boxSideGeo, boxMaterials);
    box.position.set((i % 2 === 0 ? 1 : -1) * 8e-3, baseY + boxH / 2, stackCenterZ);
    box.rotation.y = yawOffsets[i];
    box.name = `pizza_box_${i + 1}`;
    cargoGroup.add(box);
  }
  const manifold = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.22), darkTrim);
  manifold.position.set(0, bedFloorY + 0.08, -1.24);
  cargoGroup.add(manifold);
  const pipeGeo = new THREE.CylinderGeometry(0.064, 0.07, 0.68, 7, 1, true);
  const pipeHoleGeo = new THREE.CircleGeometry(0.062, 7).rotateX(-Math.PI / 2);
  for (const side of [1, -1]) {
    const pipeUnit = new THREE.Group();
    pipeUnit.name = side === 1 ? "exhaust_stack_left" : "exhaust_stack_right";
    pipeUnit.position.set(side * 0.088, bedFloorY + 0.34, -1.25);
    pipeUnit.rotation.x = -0.32;
    const tube = new THREE.Mesh(pipeGeo, pipeMetal);
    pipeUnit.add(tube);
    const hole = new THREE.Mesh(pipeHoleGeo, wheelWell);
    hole.position.y = 0.338;
    pipeUnit.add(hole);
    cargoGroup.add(pipeUnit);
  }
  enableShadows9(cargoGroup);
  tagExplode9(cargoGroup, [0, 0.56, -0.34]);
  bodyTiltGroup.add(cargoGroup);
  explodeParts.push(cargoGroup);
  const bumpersGroup = new THREE.Group();
  bumpersGroup.name = "bumpers_and_grille";
  const grilleMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.28), grilleMat);
  grilleMesh.position.set(0, 0.425, 1.506);
  grilleMesh.name = "front_grille";
  bumpersGroup.add(grilleMesh);
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.084, 0.12), bumperGray);
  frontBumper.position.set(0, 0.255, 1.525);
  bumpersGroup.add(frontBumper);
  const fetteGeo = new THREE.BoxGeometry(0.086, 0.13, 0.145);
  for (const side of [1, -1]) {
    const fette = new THREE.Mesh(fetteGeo, bumperGray);
    fette.position.set(side * 0.49, 0.262, 1.54);
    bumpersGroup.add(fette);
  }
  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.025), plateWhite);
  frontPlate.position.set(0, 0.255, 1.59);
  bumpersGroup.add(frontPlate);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.088, 0.12), bumperGray);
  rearBumper.position.set(0, 0.25, -1.535);
  bumpersGroup.add(rearBumper);
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.19, 0.024), darkTrim);
  plateFrame.position.set(0, 0.46, -1.506);
  bumpersGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.16), rearPlateMat);
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.46, -1.52);
  plateMesh.name = "rear_plate";
  bumpersGroup.add(plateMesh);
  enableShadows9(bumpersGroup);
  tagExplode9(bumpersGroup, [0, -0.05, 0.44]);
  bodyTiltGroup.add(bumpersGroup);
  explodeParts.push(bumpersGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const hlBezelGeo = new THREE.CylinderGeometry(0.132, 0.142, 0.048, 8, 1, true).rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.11, 8);
  for (const side of [1, -1]) {
    const bezel = new THREE.Mesh(hlBezelGeo, darkTrim);
    bezel.position.set(side * 0.5, 0.43, 1.506);
    lightsGroup.add(bezel);
    const lens = new THREE.Mesh(hlLensGeo, headlight);
    lens.position.set(side * 0.5, 0.43, 1.534);
    lens.name = side === 1 ? "headlight_left" : "headlight_right";
    lightsGroup.add(lens);
  }
  const markerGeo = new THREE.CircleGeometry(0.036, 8);
  for (const side of [1, -1]) {
    const marker = new THREE.Mesh(markerGeo, amberMarker);
    marker.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    marker.position.set(side * (bodyHalfW + 8e-3), 0.365, 1.445);
    lightsGroup.add(marker);
  }
  const tlBezelGeo = new THREE.BoxGeometry(0.24, 0.17, 0.026);
  const tlRedGeo = new THREE.PlaneGeometry(0.19, 0.095);
  const tlAmberGeo = new THREE.PlaneGeometry(0.19, 0.045);
  for (const side of [1, -1]) {
    const cx = side * 0.54;
    const bezel = new THREE.Mesh(tlBezelGeo, darkTrim);
    bezel.position.set(cx, 0.48, -1.506);
    lightsGroup.add(bezel);
    const redLens = new THREE.Mesh(tlRedGeo, taillight);
    redLens.rotation.y = Math.PI;
    redLens.position.set(cx, 0.505, -1.522);
    lightsGroup.add(redLens);
    const amberLens = new THREE.Mesh(tlAmberGeo, amberMarker);
    amberLens.rotation.y = Math.PI;
    amberLens.position.set(cx, 0.425, -1.522);
    lightsGroup.add(amberLens);
  }
  tagExplode9(lightsGroup, [0, 0.04, 0.6]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const trimGroup = new THREE.Group();
  trimGroup.name = "mirrors_and_handles";
  const stalkGeo = new THREE.BoxGeometry(0.12, 0.026, 0.03);
  const capGeo = new THREE.BoxGeometry(0.105, 0.072, 0.056);
  const mGlassGeo = new THREE.PlaneGeometry(0.082, 0.052);
  const handleGeo = new THREE.BoxGeometry(0.032, 0.028, 0.17);
  for (const side of [1, -1]) {
    const mirrorUnit = new THREE.Group();
    mirrorUnit.name = side === 1 ? "mirror_left" : "mirror_right";
    mirrorUnit.position.set(side * 0.685, 0.72, 0.39);
    const stalk = new THREE.Mesh(stalkGeo, bumperGray);
    stalk.position.set(side * 0.05, -0.015, 0);
    stalk.rotation.z = side * 0.34;
    mirrorUnit.add(stalk);
    const cap = new THREE.Mesh(capGeo, creamCab);
    cap.position.set(side * 0.11, 0.022, 0);
    mirrorUnit.add(cap);
    const mGlass = new THREE.Mesh(mGlassGeo, glass);
    mGlass.rotation.y = Math.PI;
    mGlass.position.set(side * 0.11, 0.022, -0.03);
    mirrorUnit.add(mGlass);
    trimGroup.add(mirrorUnit);
    const handle = new THREE.Mesh(handleGeo, handleSilver);
    handle.position.set(side * (bodyHalfW + 0.012), 0.565, -0.14);
    trimGroup.add(handle);
  }
  enableShadows9(trimGroup);
  tagExplode9(trimGroup, [0, 0.22, 0.12]);
  bodyTiltGroup.add(trimGroup);
  explodeParts.push(trimGroup);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.75, z: frontAxleZ, width: 0.25, dish: 0.088, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.75, z: frontAxleZ, width: 0.25, dish: 0.088, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.76, z: rearAxleZ, width: 0.275, dish: 0.102, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.76, z: rearAxleZ, width: 0.275, dish: 0.102, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createPickupWheel({
      radius: wheelR,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMat,
      rimMat,
      hubMat
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wheelGroundY, wp.z);
    tagExplode9(wheelGroup, [wp.side === "left" ? 0.56 : -0.56, 0, wp.isFront ? 0.14 : -0.14]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlight],
    taillightMaterials: [taillight],
    markerMaterials: [amberMarker, signGlowMat],
    stats,
    setLightsEnabled: (enabled) => {
      headlight.emissiveIntensity = enabled ? 1.55 : 0.08;
      taillight.emissiveIntensity = enabled ? 1.4 : 0.1;
      amberMarker.emissiveIntensity = enabled ? 1.15 : 0.05;
      signGlowMat.emissiveIntensity = enabled ? 0.85 : 0.08;
      pizzaSignFaceMat.emissiveIntensity = enabled ? 1.15 : 0.08;
    },
    setPaintColor: (hex) => {
      bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      grilleTex.dispose();
      pizzaSignTex.dispose();
      boxTopTex.dispose();
      rearPlateTex.dispose();
      for (const m of allMaterials) {
        m.dispose();
      }
    }
  };
}

// src/three/models/policeSedan.ts

function cabinSidePoint6(side, halfW0, halfW1, y0, y1, zFront0, zFront1, zRear0, zRear1, tHeight, uFrontToRear, outwardOffset) {
  const y = THREE.MathUtils.lerp(y0, y1, tHeight);
  const halfW = THREE.MathUtils.lerp(halfW0, halfW1, tHeight) + outwardOffset;
  const zFront = THREE.MathUtils.lerp(zFront0, zFront1, tHeight);
  const zRear = THREE.MathUtils.lerp(zRear0, zRear1, tHeight);
  const z = THREE.MathUtils.lerp(zFront, zRear, uFrontToRear);
  return [side * halfW, y, z];
}
function createTaperedPrism7(params) {
  const { y0, zFront0, zRear0, halfW0, y1, zFront1, zRear1, halfW1 } = params;
  const v = [
    [halfW0, y0, zFront0],
    [-halfW0, y0, zFront0],
    [-halfW0, y0, zRear0],
    [halfW0, y0, zRear0],
    [halfW1, y1, zFront1],
    [-halfW1, y1, zFront1],
    [-halfW1, y1, zRear1],
    [halfW1, y1, zRear1]
  ];
  const quads = [
    [1, 0, 4, 5],
    [3, 2, 6, 7],
    [0, 3, 7, 4],
    [2, 1, 5, 6],
    [5, 4, 7, 6],
    [2, 3, 0, 1]
  ];
  const positions = [];
  const uvs = [];
  for (const [a, b, c, d] of quads) {
    const pA = v[a];
    const pB = v[b];
    const pC = v[c];
    const pD = v[d];
    positions.push(
      pA[0],
      pA[1],
      pA[2],
      pB[0],
      pB[1],
      pB[2],
      pC[0],
      pC[1],
      pC[2],
      pA[0],
      pA[1],
      pA[2],
      pC[0],
      pC[1],
      pC[2],
      pD[0],
      pD[1],
      pD[2]
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
function enableShadows10(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode10(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function createPoliceStarTexture(maxAnisotropy) {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    const cx = size / 2;
    const cy = size / 2;
    const outerR = 54;
    const innerR = 23;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = i * Math.PI / 5 - Math.PI / 2;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = "#e8c456";
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "#c59d2f";
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createVerticalGrilleTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#25282e";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#c5c7c2";
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 114);
    const slats = 7;
    const innerW = 228;
    const step = innerW / (slats + 1);
    ctx.fillStyle = "#d0d0ca";
    for (let i = 1; i <= slats; i++) {
      const x = Math.round(14 + i * step - 6);
      ctx.fillRect(x, 12, 12, 104);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createPolicePlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f2f4f8";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#1e3a6e";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = "#1e3a6e";
    ctx.fillRect(10, 10, 236, 30);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 20px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("POLICE", 128, 32);
    ctx.fillStyle = "#161b24";
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("PD-07", 128, 86);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createSpokeWheelTexture(maxAnisotropy) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const c = size / 2;
    ctx.fillStyle = "#25282e";
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = "#71767d";
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(c, c, 108, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = "#797e85";
    ctx.lineWidth = 24;
    ctx.lineCap = "butt";
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * 24, c + Math.sin(a) * 24);
      ctx.lineTo(c + Math.cos(a) * 112, c + Math.sin(a) * 112);
      ctx.stroke();
    }
    ctx.fillStyle = "#5c6169";
    ctx.beginPath();
    ctx.arc(c, c, 36, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#3b3f47";
    ctx.beginPath();
    ctx.arc(c, c, 18, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createPoliceWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, spokeMat, hubMat } = params;
  const segs = 10;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.66;
  const rimInnerR = radius * 0.56;
  const shoulderR = radius * 0.95;
  const lipX = halfW * 0.88;
  const tirePts = [
    new THREE.Vector2(rimOuterR * 0.99, -lipX),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.68),
    new THREE.Vector2(radius, halfW * 0.68),
    new THREE.Vector2(rimOuterR, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.56 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.04),
    new THREE.Vector2(rimInnerR, lipX * 1.06),
    new THREE.Vector2(rimInnerR * 0.95, hubX)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const spokeDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rimInnerR * 0.98, 10).rotateY(Math.PI / 2),
    spokeMat
  );
  spokeDisc.position.x = hubX - 2e-3;
  spinGroup.add(spokeDisc);
  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.048, 0.062, 0.044, 6, 1, true).rotateZ(-Math.PI / 2),
    hubMat
  );
  hubCap.position.x = hubX + 0.02;
  spinGroup.add(hubCap);
  const hubFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.048, 6).rotateY(Math.PI / 2),
    hubMat
  );
  hubFace.position.x = hubX + 0.042;
  spinGroup.add(hubFace);
  const innerCap = new THREE.Mesh(
    new THREE.CircleGeometry(rimOuterR * 0.99, 6).rotateY(-Math.PI / 2),
    tireMat
  );
  innerCap.position.x = -lipX;
  spinGroup.add(innerCap);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildPoliceSedan(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options?.paintHex ?? "#383d46"),
    roughness: 0.56,
    metalness: 0.14,
    flatShading: true
  });
  const pandaWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eaedf2"),
    roughness: 0.42,
    metalness: 0.06,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6a7dd2"),
    roughness: 0.25,
    metalness: 0.14,
    flatShading: true
  });
  const trimGray = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6d737d"),
    roughness: 0.5,
    metalness: 0.3,
    flatShading: true
  });
  const darkTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#272b32"),
    roughness: 0.78,
    metalness: 0.18,
    flatShading: true
  });
  const wheelWell = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#13161a"),
    roughness: 0.95,
    metalness: 0,
    flatShading: true
  });
  const pipeMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#8f97a3"),
    roughness: 0.32,
    metalness: 0.72,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#3b3e45"),
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#686d75"),
    roughness: 0.4,
    metalness: 0.48,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#4a4f57"),
    roughness: 0.46,
    metalness: 0.52,
    flatShading: true
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#d2d8e0"),
    roughness: 0.2,
    metalness: 0.85,
    flatShading: true
  });
  const plateWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e8eaee"),
    roughness: 0.48,
    metalness: 0.05,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff4d0"),
    emissive: new THREE.Color("#ffc94d"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0
  });
  const taillight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e0303e"),
    emissive: new THREE.Color("#d11b2a"),
    emissiveIntensity: 1.4,
    roughness: 0.24,
    metalness: 0.05
  });
  const amberMarker = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f58622"),
    emissive: new THREE.Color("#ff7b12"),
    emissiveIntensity: 1.15,
    roughness: 0.28,
    metalness: 0.02
  });
  const sirenRed = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#ff7b82"),
    emissive: new THREE.Color("#ff313f"),
    emissiveIntensity: 1.55,
    roughness: 0.2,
    metalness: 0
  });
  const sirenBlue = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#80bfff"),
    emissive: new THREE.Color("#2d95ff"),
    emissiveIntensity: 1.55,
    roughness: 0.2,
    metalness: 0
  });
  const sirenCenter = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#dce1e8"),
    emissive: new THREE.Color("#9db4d4"),
    emissiveIntensity: 0.25,
    roughness: 0.32,
    metalness: 0.2
  });
  const starTex = createPoliceStarTexture(maxAniso);
  const starMat = new THREE.MeshStandardMaterial({
    map: starTex,
    transparent: true,
    alphaTest: 0.4,
    roughness: 0.42,
    metalness: 0.25,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const grilleTex = createVerticalGrilleTexture(maxAniso);
  const grilleMat = new THREE.MeshStandardMaterial({
    map: grilleTex,
    roughness: 0.36,
    metalness: 0.48,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const spokeTex = createSpokeWheelTexture(maxAniso);
  const spokeMat = new THREE.MeshStandardMaterial({
    map: spokeTex,
    roughness: 0.42,
    metalness: 0.46
  });
  const rearPlateTex = createPolicePlateTexture(maxAniso);
  const rearPlateMat = new THREE.MeshStandardMaterial({
    map: rearPlateTex,
    roughness: 0.52,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const allMaterials = [
    bodyPaint,
    pandaWhite,
    glass,
    trimGray,
    darkTrim,
    wheelWell,
    pipeMetal,
    tireMat,
    rimMat,
    hubMat,
    chrome,
    plateWhite,
    headlight,
    taillight,
    amberMarker,
    sirenRed,
    sirenBlue,
    sirenCenter,
    starMat,
    grilleMat,
    spokeMat,
    rearPlateMat
  ];
  const root = new THREE.Group();
  root.name = "police_sedan_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelR = 0.285;
  const wheelGroundY = wheelR * Math.cos(Math.PI / 10);
  const frontAxleZ = 0.96;
  const rearAxleZ = -0.96;
  const bodyHalfW = 0.72;
  const bodyWidth = bodyHalfW * 2;
  const beltlineY = 0.69;
  const lowerBodyGroup = new THREE.Group();
  lowerBodyGroup.name = "lower_body";
  const hullProfile = [
    [-1.44, 0.16],
    [-1.5, 0.23],
    [-1.5, 0.66],
    [-1.44, 0.7],
    [0.54, 0.7],
    [1.42, 0.6],
    [1.5, 0.54],
    [1.5, 0.21],
    [1.44, 0.16],
    // Front wheel well cutout
    [1.3, 0.16],
    [1.26, 0.42],
    [1.13, 0.57],
    [0.96, 0.6],
    [0.79, 0.57],
    [0.66, 0.42],
    [0.62, 0.16],
    // Side sill between axles
    [-0.62, 0.16],
    // Rear wheel well cutout
    [-0.66, 0.42],
    [-0.79, 0.57],
    [-0.96, 0.6],
    [-1.13, 0.57],
    [-1.26, 0.42],
    [-1.3, 0.16]
  ];
  const hullMesh = new THREE.Mesh(extrudeSideProfileX(hullProfile, bodyWidth), bodyPaint);
  hullMesh.name = "hull_shell";
  lowerBodyGroup.add(hullMesh);
  const skirtGeo = new THREE.BoxGeometry(0.11, 0.095, 1.22);
  for (const side of [1, -1]) {
    const skirt = new THREE.Mesh(skirtGeo, bodyPaint);
    skirt.position.set(side * (bodyHalfW + 0.015), 0.195, 0);
    lowerBodyGroup.add(skirt);
  }
  const innerCore = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.34, 2.66), wheelWell);
  innerCore.position.set(0, 0.35, 0);
  lowerBodyGroup.add(innerCore);
  const doorPanelGeo = new THREE.PlaneGeometry(1.16, 0.44);
  const starGeo = new THREE.PlaneGeometry(0.24, 0.24);
  for (const side of [1, -1]) {
    const rotY = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    const doorPanel = new THREE.Mesh(doorPanelGeo, pandaWhite);
    doorPanel.rotation.y = rotY;
    doorPanel.position.set(side * (bodyHalfW + 4e-3), 0.47, 0);
    doorPanel.name = side === 1 ? "white_door_left" : "white_door_right";
    lowerBodyGroup.add(doorPanel);
    const star = new THREE.Mesh(starGeo, starMat);
    star.rotation.y = rotY;
    star.position.set(side * (bodyHalfW + 0.01), 0.445, -0.02);
    star.name = side === 1 ? "star_left" : "star_right";
    lowerBodyGroup.add(star);
  }
  enableShadows10(lowerBodyGroup);
  tagExplode10(lowerBodyGroup, [0, 0, 0]);
  bodyTiltGroup.add(lowerBodyGroup);
  explodeParts.push(lowerBodyGroup);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  const fenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.32,
    outerRadius: 0.435,
    topFlat: 0.39,
    bottomY: -0.105,
    width: 0.15,
    segments: 4
  });
  const fL = new THREE.Mesh(fenderGeo, bodyPaint);
  fL.position.set(bodyHalfW - 0.01, wheelR, frontAxleZ);
  fendersGroup.add(fL);
  const fR = new THREE.Mesh(fenderGeo, bodyPaint);
  fR.rotation.y = Math.PI;
  fR.position.set(-(bodyHalfW - 0.01), wheelR, frontAxleZ);
  fendersGroup.add(fR);
  const rL = new THREE.Mesh(fenderGeo, bodyPaint);
  rL.position.set(bodyHalfW - 0.01, wheelR, rearAxleZ);
  fendersGroup.add(rL);
  const rR = new THREE.Mesh(fenderGeo, bodyPaint);
  rR.rotation.y = Math.PI;
  rR.position.set(-(bodyHalfW - 0.01), wheelR, rearAxleZ);
  fendersGroup.add(rR);
  enableShadows10(fendersGroup);
  tagExplode10(fendersGroup, [0, 0.14, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const cabinGroup = new THREE.Group();
  cabinGroup.name = "cabin_greenhouse";
  const cabY0 = beltlineY - 0.01;
  const cabY1 = 1.32;
  const cabHalfW0 = 0.68;
  const cabHalfW1 = 0.56;
  const cabFrontZ0 = 0.54;
  const cabFrontZ1 = 0.24;
  const cabRearZ0 = -0.96;
  const cabRearZ1 = -0.58;
  const cabinMesh = new THREE.Mesh(
    createTaperedPrism7({
      y0: cabY0,
      y1: cabY1,
      halfW0: cabHalfW0,
      halfW1: cabHalfW1,
      zFront0: cabFrontZ0,
      zFront1: cabFrontZ1,
      zRear0: cabRearZ0,
      zRear1: cabRearZ1
    }),
    pandaWhite
  );
  cabinMesh.name = "cabin_shell";
  cabinGroup.add(cabinMesh);
  const barGroup = new THREE.Group();
  barGroup.name = "siren_lightbar";
  barGroup.position.set(0, 1.38, -0.02);
  const footGeo = new THREE.BoxGeometry(0.12, 0.032, 0.14);
  for (const fx of [-0.36, 0.36]) {
    const foot = new THREE.Mesh(footGeo, darkTrim);
    foot.position.set(fx, -0.052, 0);
    barGroup.add(foot);
  }
  const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.095, 0.175), sirenBlue);
  bluePod.position.set(0.3, 5e-3, 0);
  bluePod.name = "siren_blue";
  barGroup.add(bluePod);
  const midPod = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.105, 0.185), sirenCenter);
  midPod.position.set(0, 0.01, 0);
  midPod.name = "siren_center";
  barGroup.add(midPod);
  const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.095, 0.175), sirenRed);
  redPod.position.set(-0.3, 5e-3, 0);
  redPod.name = "siren_red";
  barGroup.add(redPod);
  cabinGroup.add(barGroup);
  enableShadows10(cabinGroup);
  tagExplode10(cabinGroup, [0, 0.5, 0]);
  bodyTiltGroup.add(cabinGroup);
  explodeParts.push(cabinGroup);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows";
  const faceOffset = 0.01;
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabFrontZ0 - cabFrontZ1);
    const nY = (cabFrontZ0 - cabFrontZ1) / nLen;
    const nZ = (cabY1 - cabY0) / nLen;
    const tBot = 0.09;
    const tTop = 0.89;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.075;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.07;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tTop) + nZ * faceOffset;
    const ws = new THREE.Mesh(
      createQuadGeometry([-xBot, yBot, zBot], [xBot, yBot, zBot], [xTop, yTop, zTop], [-xTop, yTop, zTop]),
      glass
    );
    ws.name = "windshield";
    windowsGroup.add(ws);
  }
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabRearZ1 - cabRearZ0);
    const nY = (cabRearZ1 - cabRearZ0) / nLen;
    const nZ = -(cabY1 - cabY0) / nLen;
    const tBot = 0.11;
    const tTop = 0.88;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.085;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.08;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tTop) + nZ * faceOffset;
    const rw = new THREE.Mesh(
      createQuadGeometry([xBot, yBot, zBot], [-xBot, yBot, zBot], [-xTop, yTop, zTop], [xTop, yTop, zTop]),
      glass
    );
    rw.name = "rear_window";
    windowsGroup.add(rw);
  }
  for (const side of [1, -1]) {
    const tBot = 0.1;
    const tTop = 0.88;
    const eps = 0.011;
    const dFL = cabinSidePoint6(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.08, eps);
    const dRL = cabinSidePoint6(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.49, eps);
    const dRT = cabinSidePoint6(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.56, eps);
    const dFT = cabinSidePoint6(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.12, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(dFL, dRL, dRT, dFT) : createQuadGeometry(dRL, dFL, dFT, dRT), glass)
    );
    const rFL = cabinSidePoint6(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.55, eps);
    const rRL = cabinSidePoint6(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.9, eps);
    const rRT = cabinSidePoint6(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.9, eps);
    const rFT = cabinSidePoint6(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.65, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(rFL, rRL, rRT, rFT) : createQuadGeometry(rRL, rFL, rFT, rRT), glass)
    );
  }
  enableShadows10(windowsGroup, false, true);
  tagExplode10(windowsGroup, [0, 0.78, 0]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  const aeroGroup = new THREE.Group();
  aeroGroup.name = "spoiler_and_exhaust";
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.068, 0.16), darkTrim);
  spoiler.position.set(0, 0.735, -1.42);
  spoiler.rotation.x = -0.18;
  spoiler.name = "trunk_spoiler";
  aeroGroup.add(spoiler);
  const exhGeo = new THREE.CylinderGeometry(0.048, 0.052, 0.24, 7, 1, true).rotateX(Math.PI / 2);
  const exhHoleGeo = new THREE.CircleGeometry(0.048, 7).rotateY(Math.PI);
  for (const side of [1, -1]) {
    const exhGroup = new THREE.Group();
    exhGroup.position.set(side * 0.42, 0.185, -1.52);
    const pipe = new THREE.Mesh(exhGeo, pipeMetal);
    exhGroup.add(pipe);
    const hole = new THREE.Mesh(exhHoleGeo, wheelWell);
    hole.position.z = -0.121;
    exhGroup.add(hole);
    aeroGroup.add(exhGroup);
  }
  enableShadows10(aeroGroup);
  tagExplode10(aeroGroup, [0, 0.3, -0.52]);
  bodyTiltGroup.add(aeroGroup);
  explodeParts.push(aeroGroup);
  const bumpersGroup = new THREE.Group();
  bumpersGroup.name = "bumpers_and_pushbar";
  const grilleMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.25), grilleMat);
  grilleMesh.position.set(0, 0.43, 1.506);
  grilleMesh.name = "front_grille";
  bumpersGroup.add(grilleMesh);
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.088, 0.12), bodyPaint);
  frontBumper.position.set(0, 0.265, 1.52);
  bumpersGroup.add(frontBumper);
  const pushbarGroup = new THREE.Group();
  pushbarGroup.name = "push_bar";
  const uprightGeo = new THREE.BoxGeometry(0.075, 0.39, 0.14);
  for (const side of [1, -1]) {
    const upright = new THREE.Mesh(uprightGeo, darkTrim);
    upright.position.set(side * 0.31, 0.37, 1.605);
    upright.rotation.x = -0.09;
    pushbarGroup.add(upright);
  }
  const midBar = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.068, 0.075), darkTrim);
  midBar.position.set(0, 0.38, 1.64);
  pushbarGroup.add(midBar);
  bumpersGroup.add(pushbarGroup);
  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.098, 0.025), plateWhite);
  frontPlate.position.set(0, 0.265, 1.585);
  bumpersGroup.add(frontPlate);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.09, 0.12), bodyPaint);
  rearBumper.position.set(0, 0.26, -1.535);
  bumpersGroup.add(rearBumper);
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.19, 0.024), darkTrim);
  plateFrame.position.set(0, 0.515, -1.506);
  bumpersGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.16), rearPlateMat);
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.515, -1.52);
  plateMesh.name = "rear_plate";
  bumpersGroup.add(plateMesh);
  enableShadows10(bumpersGroup);
  tagExplode10(bumpersGroup, [0, -0.05, 0.48]);
  bodyTiltGroup.add(bumpersGroup);
  explodeParts.push(bumpersGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const hlBezelGeo = new THREE.CylinderGeometry(0.128, 0.138, 0.048, 8).rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.106, 8);
  for (const side of [1, -1]) {
    const bezel = new THREE.Mesh(hlBezelGeo, darkTrim);
    bezel.position.set(side * 0.51, 0.435, 1.508);
    lightsGroup.add(bezel);
    const lens = new THREE.Mesh(hlLensGeo, headlight);
    lens.position.set(side * 0.51, 0.435, 1.535);
    lens.name = side === 1 ? "headlight_left" : "headlight_right";
    lightsGroup.add(lens);
  }
  const markerGeo = new THREE.BoxGeometry(0.024, 0.048, 0.062);
  for (const side of [1, -1]) {
    const m = new THREE.Mesh(markerGeo, amberMarker);
    m.position.set(side * (bodyHalfW + 6e-3), 0.43, 1.41);
    lightsGroup.add(m);
  }
  const tlBezelGeo = new THREE.BoxGeometry(0.3, 0.12, 0.026);
  const tlRedGeo = new THREE.PlaneGeometry(0.19, 0.086);
  const tlAmberGeo = new THREE.PlaneGeometry(0.072, 0.086);
  for (const side of [1, -1]) {
    const cx = side * 0.48;
    const bezel = new THREE.Mesh(tlBezelGeo, darkTrim);
    bezel.position.set(cx, 0.52, -1.506);
    lightsGroup.add(bezel);
    const redLens = new THREE.Mesh(tlRedGeo, taillight);
    redLens.rotation.y = Math.PI;
    redLens.position.set(cx - side * 0.042, 0.52, -1.522);
    lightsGroup.add(redLens);
    const amberLens = new THREE.Mesh(tlAmberGeo, amberMarker);
    amberLens.rotation.y = Math.PI;
    amberLens.position.set(cx + side * 0.095, 0.52, -1.522);
    lightsGroup.add(amberLens);
  }
  tagExplode10(lightsGroup, [0, 0.04, 0.62]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const trimGroup = new THREE.Group();
  trimGroup.name = "mirrors_and_handles";
  const stalkGeo = new THREE.BoxGeometry(0.11, 0.026, 0.032);
  const capGeo = new THREE.BoxGeometry(0.105, 0.07, 0.06);
  const mGlassGeo = new THREE.PlaneGeometry(0.082, 0.05);
  const handleGeo = new THREE.BoxGeometry(0.032, 0.028, 0.16);
  for (const side of [1, -1]) {
    const mirrorUnit = new THREE.Group();
    mirrorUnit.name = side === 1 ? "mirror_left" : "mirror_right";
    mirrorUnit.position.set(side * 0.685, 0.745, 0.39);
    const stalk = new THREE.Mesh(stalkGeo, darkTrim);
    stalk.position.set(side * 0.05, -0.015, 0);
    stalk.rotation.z = side * 0.34;
    mirrorUnit.add(stalk);
    const cap = new THREE.Mesh(capGeo, darkTrim);
    cap.position.set(side * 0.11, 0.02, 0);
    mirrorUnit.add(cap);
    const mGlass = new THREE.Mesh(mGlassGeo, chrome);
    mGlass.rotation.y = Math.PI;
    mGlass.position.set(side * 0.11, 0.02, -0.032);
    mirrorUnit.add(mGlass);
    trimGroup.add(mirrorUnit);
    const handle = new THREE.Mesh(handleGeo, trimGray);
    handle.position.set(side * (bodyHalfW + 0.012), 0.605, -0.1);
    trimGroup.add(handle);
  }
  enableShadows10(trimGroup);
  tagExplode10(trimGroup, [0, 0.22, 0.12]);
  bodyTiltGroup.add(trimGroup);
  explodeParts.push(trimGroup);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.75, z: frontAxleZ, width: 0.25, dish: 0.088, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.75, z: frontAxleZ, width: 0.25, dish: 0.088, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.77, z: rearAxleZ, width: 0.275, dish: 0.102, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.77, z: rearAxleZ, width: 0.275, dish: 0.102, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createPoliceWheel({
      radius: wheelR,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMat,
      rimMat,
      spokeMat,
      hubMat
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wheelGroundY, wp.z);
    tagExplode10(wheelGroup, [wp.side === "left" ? 0.56 : -0.56, 0, wp.isFront ? 0.14 : -0.14]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlight],
    taillightMaterials: [taillight],
    markerMaterials: [amberMarker, sirenRed, sirenBlue, sirenCenter],
    stats,
    setLightsEnabled: (enabled) => {
      headlight.emissiveIntensity = enabled ? 1.55 : 0.08;
      taillight.emissiveIntensity = enabled ? 1.4 : 0.1;
      amberMarker.emissiveIntensity = enabled ? 1.15 : 0.05;
      sirenRed.emissiveIntensity = enabled ? 1.55 : 0.08;
      sirenBlue.emissiveIntensity = enabled ? 1.55 : 0.08;
      sirenCenter.emissiveIntensity = enabled ? 0.25 : 0.02;
    },
    setPaintColor: (hex) => {
      bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      starTex.dispose();
      grilleTex.dispose();
      spokeTex.dispose();
      rearPlateTex.dispose();
      for (const m of allMaterials) {
        m.dispose();
      }
    }
  };
}

// src/three/models/rallyCoupe.ts

function cabinSidePoint7(side, halfW0, halfW1, y0, y1, zFront0, zFront1, zRear0, zRear1, tHeight, uFrontToRear, outwardOffset) {
  const y = THREE.MathUtils.lerp(y0, y1, tHeight);
  const halfW = THREE.MathUtils.lerp(halfW0, halfW1, tHeight) + outwardOffset;
  const zFront = THREE.MathUtils.lerp(zFront0, zFront1, tHeight);
  const zRear = THREE.MathUtils.lerp(zRear0, zRear1, tHeight);
  const z = THREE.MathUtils.lerp(zFront, zRear, uFrontToRear);
  return [side * halfW, y, z];
}
function createTaperedPrism8(params) {
  const { y0, zFront0, zRear0, halfW0, y1, zFront1, zRear1, halfW1 } = params;
  const v = [
    [halfW0, y0, zFront0],
    [-halfW0, y0, zFront0],
    [-halfW0, y0, zRear0],
    [halfW0, y0, zRear0],
    [halfW1, y1, zFront1],
    [-halfW1, y1, zFront1],
    [-halfW1, y1, zRear1],
    [halfW1, y1, zRear1]
  ];
  const quads = [
    [1, 0, 4, 5],
    [3, 2, 6, 7],
    [0, 3, 7, 4],
    [2, 1, 5, 6],
    [5, 4, 7, 6],
    [2, 3, 0, 1]
  ];
  const positions = [];
  const uvs = [];
  for (const [a, b, c, d] of quads) {
    const pA = v[a];
    const pB = v[b];
    const pC = v[c];
    const pD = v[d];
    positions.push(
      pA[0],
      pA[1],
      pA[2],
      pB[0],
      pB[1],
      pB[2],
      pC[0],
      pC[1],
      pC[2],
      pA[0],
      pA[1],
      pA[2],
      pC[0],
      pC[1],
      pC[2],
      pD[0],
      pD[1],
      pD[2]
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
function enableShadows11(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode11(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function createRallyPlateTexture(maxAnisotropy, mainText, topText) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f2f4f7";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#d63345";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = "#d63345";
    ctx.fillRect(10, 10, 236, 30);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 20px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(topText, 128, 32);
    ctx.fillStyle = "#1b202b";
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText(mainText, 128, 86);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createRallyWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, hubMat } = params;
  const segs = 10;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.65;
  const rimInnerR = radius * 0.54;
  const shoulderR = radius * 0.95;
  const lipX = halfW * 0.88;
  const tirePts = [
    new THREE.Vector2(rimOuterR * 0.99, -lipX),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.68),
    new THREE.Vector2(radius, halfW * 0.68),
    new THREE.Vector2(rimOuterR, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.55 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.04),
    new THREE.Vector2(rimInnerR, lipX * 1.06),
    new THREE.Vector2(rimInnerR * 0.95, hubX)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const backDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rimInnerR * 0.97, 8).rotateY(Math.PI / 2),
    rimMat
  );
  backDisc.position.x = hubX - 5e-3;
  spinGroup.add(backDisc);
  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.072, 0.052, 6, 1, true).rotateZ(-Math.PI / 2),
    hubMat
  );
  hubCap.position.x = hubX + 0.024;
  spinGroup.add(hubCap);
  const hubFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.056, 6).rotateY(Math.PI / 2),
    hubMat
  );
  hubFace.position.x = hubX + 0.05;
  spinGroup.add(hubFace);
  const innerCap = new THREE.Mesh(
    new THREE.CircleGeometry(rimOuterR * 0.99, 6).rotateY(-Math.PI / 2),
    tireMat
  );
  innerCap.position.x = -lipX;
  spinGroup.add(innerCap);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildRallyCoupe(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options?.paintHex ?? "#eaecef"),
    roughness: 0.42,
    metalness: 0.08,
    flatShading: true
  });
  const accentRed = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#d63345"),
    roughness: 0.4,
    metalness: 0.14,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6a7dd2"),
    roughness: 0.25,
    metalness: 0.15,
    flatShading: true
  });
  const bumperGray = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#8f8d88"),
    roughness: 0.56,
    metalness: 0.22,
    flatShading: true
  });
  const darkTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2c3037"),
    roughness: 0.84,
    metalness: 0.14,
    flatShading: true
  });
  const wheelWell = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#14171c"),
    roughness: 0.95,
    metalness: 0,
    flatShading: true
  });
  const pipeMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#777d87"),
    roughness: 0.36,
    metalness: 0.65,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#3b3d43"),
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#edeff4"),
    roughness: 0.36,
    metalness: 0.12,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#5a5f69"),
    roughness: 0.44,
    metalness: 0.52,
    flatShading: true
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#d2d8e0"),
    roughness: 0.2,
    metalness: 0.85,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff4d0"),
    emissive: new THREE.Color("#ffc94d"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0
  });
  const taillight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e0303e"),
    emissive: new THREE.Color("#d11b2a"),
    emissiveIntensity: 1.4,
    roughness: 0.24,
    metalness: 0.05
  });
  const amberMarker = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f58c28"),
    emissive: new THREE.Color("#ff7b12"),
    emissiveIntensity: 1.15,
    roughness: 0.28,
    metalness: 0.02
  });
  const rearPlateTex = createRallyPlateTexture(maxAniso, "RLY-05", "STAGE 05");
  const rearPlateMat = new THREE.MeshStandardMaterial({
    map: rearPlateTex,
    roughness: 0.52,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const allMaterials = [
    bodyPaint,
    accentRed,
    glass,
    bumperGray,
    darkTrim,
    wheelWell,
    pipeMetal,
    tireMat,
    rimMat,
    hubMat,
    chrome,
    headlight,
    taillight,
    amberMarker,
    rearPlateMat
  ];
  const root = new THREE.Group();
  root.name = "rally_coupe_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelR = 0.295;
  const wheelGroundY = wheelR * Math.cos(Math.PI / 10);
  const frontAxleZ = 0.86;
  const rearAxleZ = -0.86;
  const bodyHalfW = 0.72;
  const bodyWidth = bodyHalfW * 2;
  const beltlineY = 0.74;
  const lowerBodyGroup = new THREE.Group();
  lowerBodyGroup.name = "lower_body";
  const hullProfile = [
    [-1.3, 0.2],
    [-1.36, 0.26],
    [-1.36, 0.7],
    [-1.24, 0.75],
    [0.52, 0.75],
    [1.24, 0.63],
    [1.34, 0.55],
    [1.34, 0.26],
    [1.28, 0.2],
    // Front wheel well cutout
    [1.2, 0.2],
    [1.17, 0.44],
    [1.04, 0.6],
    [0.86, 0.64],
    [0.68, 0.6],
    [0.55, 0.44],
    [0.52, 0.2],
    // Side sill between wheels
    [-0.52, 0.2],
    // Rear wheel well cutout
    [-0.55, 0.44],
    [-0.68, 0.6],
    [-0.86, 0.64],
    [-1.04, 0.6],
    [-1.17, 0.44],
    [-1.2, 0.2]
  ];
  const hullMesh = new THREE.Mesh(extrudeSideProfileX(hullProfile, bodyWidth), bodyPaint);
  hullMesh.name = "hull_shell";
  lowerBodyGroup.add(hullMesh);
  const hoodDome = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.026, 0.62), bodyPaint);
  hoodDome.position.set(0, 0.703, 0.88);
  hoodDome.rotation.x = 0.165;
  lowerBodyGroup.add(hoodDome);
  const innerCore = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.34, 2.38), wheelWell);
  innerCore.position.set(0, 0.37, 0);
  lowerBodyGroup.add(innerCore);
  const skirtGeo = new THREE.BoxGeometry(0.1, 0.1, 1.04);
  const thickStripeGeo = new THREE.PlaneGeometry(1.04, 0.055);
  const thinStripeGeo = new THREE.PlaneGeometry(1.04, 0.022);
  const rearThickStripeGeo = new THREE.PlaneGeometry(0.24, 0.055);
  const rearThinStripeGeo = new THREE.PlaneGeometry(0.24, 0.022);
  for (const side of [1, -1]) {
    const rotY = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    const xOut = side * (bodyHalfW + 4e-3);
    const skirt = new THREE.Mesh(skirtGeo, accentRed);
    skirt.position.set(side * (bodyHalfW + 0.02), 0.23, 0);
    lowerBodyGroup.add(skirt);
    const st1 = new THREE.Mesh(thickStripeGeo, accentRed);
    st1.rotation.y = rotY;
    st1.position.set(xOut, 0.34, 0);
    lowerBodyGroup.add(st1);
    const st2 = new THREE.Mesh(thinStripeGeo, accentRed);
    st2.rotation.y = rotY;
    st2.position.set(xOut, 0.405, 0);
    lowerBodyGroup.add(st2);
    const rSt1 = new THREE.Mesh(rearThickStripeGeo, accentRed);
    rSt1.rotation.y = rotY;
    rSt1.position.set(xOut, 0.34, -1.24);
    lowerBodyGroup.add(rSt1);
    const rSt2 = new THREE.Mesh(rearThinStripeGeo, accentRed);
    rSt2.rotation.y = rotY;
    rSt2.position.set(xOut, 0.405, -1.24);
    lowerBodyGroup.add(rSt2);
  }
  const rearStripe1 = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 0.055), accentRed);
  rearStripe1.rotation.y = Math.PI;
  rearStripe1.position.set(0, 0.34, -1.364);
  lowerBodyGroup.add(rearStripe1);
  const rearStripe2 = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 0.022), accentRed);
  rearStripe2.rotation.y = Math.PI;
  rearStripe2.position.set(0, 0.405, -1.364);
  lowerBodyGroup.add(rearStripe2);
  enableShadows11(lowerBodyGroup);
  tagExplode11(lowerBodyGroup, [0, 0, 0]);
  bodyTiltGroup.add(lowerBodyGroup);
  explodeParts.push(lowerBodyGroup);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  const frontFenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.335,
    outerRadius: 0.445,
    topFlat: 0.38,
    bottomY: -0.095,
    width: 0.14,
    segments: 4
  });
  const rearFenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.335,
    outerRadius: 0.46,
    topFlat: 0.4,
    bottomY: -0.095,
    width: 0.165,
    segments: 4
  });
  const fL = new THREE.Mesh(frontFenderGeo, bodyPaint);
  fL.position.set(bodyHalfW - 0.01, wheelR, frontAxleZ);
  fendersGroup.add(fL);
  const fR = new THREE.Mesh(frontFenderGeo, bodyPaint);
  fR.rotation.y = Math.PI;
  fR.position.set(-(bodyHalfW - 0.01), wheelR, frontAxleZ);
  fendersGroup.add(fR);
  const rL = new THREE.Mesh(rearFenderGeo, bodyPaint);
  rL.position.set(bodyHalfW - 0.01, wheelR, rearAxleZ);
  fendersGroup.add(rL);
  const rR = new THREE.Mesh(rearFenderGeo, bodyPaint);
  rR.rotation.y = Math.PI;
  rR.position.set(-(bodyHalfW - 0.01), wheelR, rearAxleZ);
  fendersGroup.add(rR);
  enableShadows11(fendersGroup);
  tagExplode11(fendersGroup, [0, 0.14, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const cabinGroup = new THREE.Group();
  cabinGroup.name = "cabin_greenhouse";
  const cabY0 = beltlineY - 0.01;
  const cabY1 = 1.38;
  const cabHalfW0 = 0.685;
  const cabHalfW1 = 0.565;
  const cabFrontZ0 = 0.53;
  const cabFrontZ1 = 0.22;
  const cabRearZ0 = -1.24;
  const cabRearZ1 = -0.34;
  const cabinMesh = new THREE.Mesh(
    createTaperedPrism8({
      y0: cabY0,
      y1: cabY1,
      halfW0: cabHalfW0,
      halfW1: cabHalfW1,
      zFront0: cabFrontZ0,
      zFront1: cabFrontZ1,
      zRear0: cabRearZ0,
      zRear1: cabRearZ1
    }),
    bodyPaint
  );
  cabinMesh.name = "cabin_shell";
  cabinGroup.add(cabinMesh);
  const scoopProfile = [
    [-0.24, 1.375],
    [0.14, 1.375],
    [0.14, 1.445],
    [-0.08, 1.455],
    [-0.24, 1.39]
  ];
  const scoopMesh = new THREE.Mesh(extrudeSideProfileX(scoopProfile, 0.34), accentRed);
  scoopMesh.name = "roof_scoop";
  cabinGroup.add(scoopMesh);
  const scoopVent = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.044), darkTrim);
  scoopVent.position.set(0, 1.41, 0.143);
  cabinGroup.add(scoopVent);
  enableShadows11(cabinGroup);
  tagExplode11(cabinGroup, [0, 0.5, 0]);
  bodyTiltGroup.add(cabinGroup);
  explodeParts.push(cabinGroup);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows";
  const faceOffset = 0.01;
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabFrontZ0 - cabFrontZ1);
    const nY = (cabFrontZ0 - cabFrontZ1) / nLen;
    const nZ = (cabY1 - cabY0) / nLen;
    const tBot = 0.09;
    const tTop = 0.89;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.075;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.07;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tTop) + nZ * faceOffset;
    const ws = new THREE.Mesh(
      createQuadGeometry([-xBot, yBot, zBot], [xBot, yBot, zBot], [xTop, yTop, zTop], [-xTop, yTop, zTop]),
      glass
    );
    ws.name = "windshield";
    windowsGroup.add(ws);
  }
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabRearZ1 - cabRearZ0);
    const nY = (cabRearZ1 - cabRearZ0) / nLen;
    const nZ = -(cabY1 - cabY0) / nLen;
    const tBot = 0.16;
    const tTop = 0.88;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.095;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.09;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tTop) + nZ * faceOffset;
    const rw = new THREE.Mesh(
      createQuadGeometry([xBot, yBot, zBot], [-xBot, yBot, zBot], [-xTop, yTop, zTop], [xTop, yTop, zTop]),
      glass
    );
    rw.name = "rear_window";
    windowsGroup.add(rw);
  }
  for (const side of [1, -1]) {
    const tBot = 0.1;
    const tTop = 0.88;
    const eps = 0.011;
    const dFL = cabinSidePoint7(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.08, eps);
    const dRL = cabinSidePoint7(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.38, eps);
    const dRT = cabinSidePoint7(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.44, eps);
    const dFT = cabinSidePoint7(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.12, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(dFL, dRL, dRT, dFT) : createQuadGeometry(dRL, dFL, dFT, dRT), glass)
    );
    const mFL = cabinSidePoint7(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.43, eps);
    const mRL = cabinSidePoint7(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.56, eps);
    const mRT = cabinSidePoint7(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.68, eps);
    const mFT = cabinSidePoint7(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.51, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(mFL, mRL, mRT, mFT) : createQuadGeometry(mRL, mFL, mFT, mRT), glass)
    );
    const qFL = cabinSidePoint7(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.61, eps);
    const qRL = cabinSidePoint7(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot + 0.14, 0.86, eps);
    const qRT = cabinSidePoint7(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.9, eps);
    const qFT = cabinSidePoint7(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.75, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(qFL, qRL, qRT, qFT) : createQuadGeometry(qRL, qFL, qFT, qRT), glass)
    );
  }
  enableShadows11(windowsGroup, false, true);
  tagExplode11(windowsGroup, [0, 0.78, 0]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  const aeroGroup = new THREE.Group();
  aeroGroup.name = "rear_wing_and_exhaust";
  const sideplateProfile = [
    [-0.98, 0.72],
    [-1.22, 0.72],
    [-1.4, 1.24],
    [-1.16, 1.24],
    [-1.1, 1.12],
    [-0.98, 0.82]
  ];
  const spGeo = extrudeSideProfileX(sideplateProfile, 0.068);
  for (const side of [1, -1]) {
    const sp = new THREE.Mesh(spGeo, accentRed);
    sp.position.x = side * 0.56;
    aeroGroup.add(sp);
  }
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.072, 0.28), accentRed);
  wingBlade.position.set(0, 1.2, -1.26);
  wingBlade.rotation.x = 0.14;
  wingBlade.name = "wing_blade";
  aeroGroup.add(wingBlade);
  const exhBoot = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.032, 0.17), darkTrim);
  exhBoot.position.set(0, 0.995, -0.89);
  exhBoot.rotation.x = -0.625;
  aeroGroup.add(exhBoot);
  const exhGeo = new THREE.CylinderGeometry(0.054, 0.058, 0.32, 7, 1, true).rotateX(Math.PI / 2);
  const exhHoleGeo = new THREE.CircleGeometry(0.054, 7).rotateY(Math.PI);
  for (const side of [1, -1]) {
    const pipeGroup = new THREE.Group();
    pipeGroup.position.set(side * 0.09, 1.055, -0.92);
    pipeGroup.rotation.x = 0.56;
    const pipe = new THREE.Mesh(exhGeo, pipeMetal);
    pipeGroup.add(pipe);
    const hole = new THREE.Mesh(exhHoleGeo, wheelWell);
    hole.position.z = -0.161;
    pipeGroup.add(hole);
    aeroGroup.add(pipeGroup);
  }
  enableShadows11(aeroGroup);
  tagExplode11(aeroGroup, [0, 0.38, -0.58]);
  bodyTiltGroup.add(aeroGroup);
  explodeParts.push(aeroGroup);
  const bumpersGroup = new THREE.Group();
  bumpersGroup.name = "bumpers_and_trim";
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.085, 0.11), bumperGray);
  frontBumper.position.set(0, 0.295, 1.37);
  bumpersGroup.add(frontBumper);
  const fetteGeo = new THREE.BoxGeometry(0.085, 0.125, 0.13);
  for (const side of [1, -1]) {
    const fette = new THREE.Mesh(fetteGeo, bumperGray);
    fette.position.set(side * 0.52, 0.3, 1.38);
    bumpersGroup.add(fette);
  }
  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.025), rimMat);
  frontPlate.position.set(0, 0.295, 1.43);
  bumpersGroup.add(frontPlate);
  const grilleBar = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.145, 0.025), darkTrim);
  grilleBar.position.set(0, 0.455, 1.344);
  bumpersGroup.add(grilleBar);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.085, 0.11), bumperGray);
  rearBumper.position.set(0, 0.295, -1.39);
  bumpersGroup.add(rearBumper);
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.19, 0.026), darkTrim);
  plateFrame.position.set(0, 0.5, -1.362);
  bumpersGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.16), rearPlateMat);
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.5, -1.377);
  plateMesh.name = "rear_plate";
  bumpersGroup.add(plateMesh);
  enableShadows11(bumpersGroup);
  tagExplode11(bumpersGroup, [0, -0.05, 0.44]);
  bodyTiltGroup.add(bumpersGroup);
  explodeParts.push(bumpersGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const mainBezelGeo = new THREE.CylinderGeometry(0.115, 0.122, 0.055, 8).rotateX(Math.PI / 2);
  const mainLensGeo = new THREE.CircleGeometry(0.096, 8);
  for (const side of [1, -1]) {
    const bezel = new THREE.Mesh(mainBezelGeo, darkTrim);
    bezel.position.set(side * 0.53, 0.46, 1.352);
    lightsGroup.add(bezel);
    const lens = new THREE.Mesh(mainLensGeo, headlight);
    lens.position.set(side * 0.53, 0.46, 1.382);
    lens.name = side === 1 ? "headlight_outer_left" : "headlight_outer_right";
    lightsGroup.add(lens);
  }
  const fogPodGeo = new THREE.CylinderGeometry(0.094, 0.088, 0.095, 8).rotateX(Math.PI / 2);
  const fogLensGeo = new THREE.CircleGeometry(0.077, 8);
  for (const fx of [-0.24, 0, 0.24]) {
    const pod = new THREE.Mesh(fogPodGeo, bumperGray);
    pod.position.set(fx, 0.455, 1.38);
    lightsGroup.add(pod);
    const lens = new THREE.Mesh(fogLensGeo, headlight);
    lens.position.set(fx, 0.455, 1.43);
    lens.name = fx === 0 ? "rally_fog_center" : fx > 0 ? "rally_fog_left" : "rally_fog_right";
    lightsGroup.add(lens);
  }
  const markerGeo = new THREE.BoxGeometry(0.024, 0.048, 0.062);
  for (const side of [1, -1]) {
    const m = new THREE.Mesh(markerGeo, amberMarker);
    m.position.set(side * (bodyHalfW + 6e-3), 0.45, 1.255);
    lightsGroup.add(m);
  }
  const tlBezelGeo = new THREE.BoxGeometry(0.28, 0.12, 0.028);
  const tlRedGeo = new THREE.PlaneGeometry(0.17, 0.086);
  const tlAmberGeo = new THREE.PlaneGeometry(0.07, 0.086);
  for (const side of [1, -1]) {
    const cx = side * 0.48;
    const bezel = new THREE.Mesh(tlBezelGeo, darkTrim);
    bezel.position.set(cx, 0.51, -1.362);
    lightsGroup.add(bezel);
    const redLens = new THREE.Mesh(tlRedGeo, taillight);
    redLens.rotation.y = Math.PI;
    redLens.position.set(cx - side * 0.038, 0.51, -1.378);
    lightsGroup.add(redLens);
    const amberLens = new THREE.Mesh(tlAmberGeo, amberMarker);
    amberLens.rotation.y = Math.PI;
    amberLens.position.set(cx + side * 0.09, 0.51, -1.378);
    lightsGroup.add(amberLens);
  }
  tagExplode11(lightsGroup, [0, 0.04, 0.62]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const trimGroup = new THREE.Group();
  trimGroup.name = "mirrors_and_handles";
  const stalkGeo = new THREE.BoxGeometry(0.11, 0.026, 0.032);
  const capGeo = new THREE.BoxGeometry(0.11, 0.072, 0.06);
  const mGlassGeo = new THREE.PlaneGeometry(0.085, 0.052);
  const handleGeo = new THREE.BoxGeometry(0.04, 0.03, 0.17);
  for (const side of [1, -1]) {
    const mirrorUnit = new THREE.Group();
    mirrorUnit.name = side === 1 ? "mirror_left" : "mirror_right";
    mirrorUnit.position.set(side * 0.69, 0.78, 0.39);
    const stalk = new THREE.Mesh(stalkGeo, bumperGray);
    stalk.position.set(side * 0.05, -0.015, 0);
    stalk.rotation.z = side * 0.35;
    mirrorUnit.add(stalk);
    const cap = new THREE.Mesh(capGeo, bodyPaint);
    cap.position.set(side * 0.115, 0.02, 0);
    mirrorUnit.add(cap);
    const mGlass = new THREE.Mesh(mGlassGeo, chrome);
    mGlass.rotation.y = Math.PI;
    mGlass.position.set(side * 0.115, 0.02, -0.032);
    mirrorUnit.add(mGlass);
    trimGroup.add(mirrorUnit);
    const handle = new THREE.Mesh(handleGeo, bumperGray);
    handle.position.set(side * (bodyHalfW + 0.014), 0.64, -0.14);
    trimGroup.add(handle);
  }
  enableShadows11(trimGroup);
  tagExplode11(trimGroup, [0, 0.22, 0.14]);
  bodyTiltGroup.add(trimGroup);
  explodeParts.push(trimGroup);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.75, z: frontAxleZ, width: 0.25, dish: 0.088, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.75, z: frontAxleZ, width: 0.25, dish: 0.088, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.77, z: rearAxleZ, width: 0.28, dish: 0.105, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.77, z: rearAxleZ, width: 0.28, dish: 0.105, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createRallyWheel({
      radius: wheelR,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMat,
      rimMat,
      hubMat
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wheelGroundY, wp.z);
    tagExplode11(wheelGroup, [wp.side === "left" ? 0.56 : -0.56, 0, wp.isFront ? 0.14 : -0.14]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlight],
    taillightMaterials: [taillight],
    markerMaterials: [amberMarker],
    stats,
    setLightsEnabled: (enabled) => {
      headlight.emissiveIntensity = enabled ? 1.55 : 0.08;
      taillight.emissiveIntensity = enabled ? 1.4 : 0.1;
      amberMarker.emissiveIntensity = enabled ? 1.15 : 0.05;
    },
    setPaintColor: (hex) => {
      bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      rearPlateTex.dispose();
      for (const m of allMaterials) {
        m.dispose();
      }
    }
  };
}

// src/three/models/shortSchoolBus.ts

function enableShadows12(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode12(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function createTaperedPrism9(params) {
  const { y0, zFront0, zRear0, halfW0, y1, zFront1, zRear1, halfW1 } = params;
  const v = [
    [halfW0, y0, zFront0],
    [-halfW0, y0, zFront0],
    [-halfW0, y0, zRear0],
    [halfW0, y0, zRear0],
    [halfW1, y1, zFront1],
    [-halfW1, y1, zFront1],
    [-halfW1, y1, zRear1],
    [halfW1, y1, zRear1]
  ];
  const quads = [
    [1, 0, 4, 5],
    [3, 2, 6, 7],
    [0, 3, 7, 4],
    [2, 1, 5, 6],
    [5, 4, 7, 6],
    [2, 3, 0, 1]
  ];
  const positions = [];
  const uvs = [];
  for (const [a, b, c, d] of quads) {
    const pA = v[a];
    const pB = v[b];
    const pC = v[c];
    const pD = v[d];
    positions.push(
      pA[0],
      pA[1],
      pA[2],
      pB[0],
      pB[1],
      pB[2],
      pC[0],
      pC[1],
      pC[2],
      pA[0],
      pA[1],
      pA[2],
      pC[0],
      pC[1],
      pC[2],
      pD[0],
      pD[1],
      pD[2]
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
function createBusGrilleTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 144;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#33363c";
    ctx.fillRect(0, 0, 256, 144);
    ctx.strokeStyle = "#eec038";
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 130);
    const slats = 8;
    const step = 228 / (slats + 1);
    ctx.fillStyle = "#f2c43c";
    for (let i = 1; i <= slats; i += 1) {
      ctx.fillRect(Math.round(14 + i * step - 6), 10, 12, 124);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createRubRailTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 256, 96);
    ctx.fillStyle = "#1b1f26";
    ctx.fillRect(0, 8, 256, 26);
    ctx.fillRect(0, 62, 256, 26);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createStopSignTexture(maxAnisotropy) {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#d32e2e";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#f5f6f8";
    ctx.font = "bold 74px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("STOP", size / 2, size / 2 + 4);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createBusPlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f4cb42";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#1d2128";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = "#1d2128";
    ctx.fillRect(10, 10, 236, 30);
    ctx.fillStyle = "#f4cb42";
    ctx.font = "bold 20px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("SCHOOL BUS", 128, 32);
    ctx.fillStyle = "#1d2128";
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("BUS-12", 128, 86);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createBusWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, hubMat } = params;
  const segs = 8;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.64;
  const rimInnerR = radius * 0.53;
  const shoulderR = radius * 0.95;
  const lipX = halfW * 0.88;
  const tirePts = [
    new THREE.Vector2(rimOuterR * 0.99, -lipX),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.68),
    new THREE.Vector2(radius, halfW * 0.68),
    new THREE.Vector2(rimOuterR, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.55 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.04),
    new THREE.Vector2(rimInnerR, lipX * 1.06),
    new THREE.Vector2(rimInnerR * 0.94, hubX)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const backDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rimInnerR * 0.96, 6).rotateY(Math.PI / 2),
    rimMat
  );
  backDisc.position.x = hubX - 5e-3;
  spinGroup.add(backDisc);
  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.064, 0.082, 0.056, 6, 1, true).rotateZ(-Math.PI / 2),
    hubMat
  );
  hubCap.position.x = hubX + 0.025;
  spinGroup.add(hubCap);
  const hubFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.064, 6).rotateY(Math.PI / 2),
    hubMat
  );
  hubFace.position.x = hubX + 0.054;
  spinGroup.add(hubFace);
  const innerCap = new THREE.Mesh(
    new THREE.CircleGeometry(rimOuterR * 0.99, 5).rotateY(-Math.PI / 2),
    tireMat
  );
  innerCap.position.x = -lipX;
  spinGroup.add(innerCap);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildShortSchoolBus(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options?.paintHex ?? "#f2c138"),
    roughness: 0.44,
    metalness: 0.05,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6a7dd2"),
    roughness: 0.24,
    metalness: 0.14,
    flatShading: true
  });
  const bumperSteel = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6f6a60"),
    roughness: 0.62,
    metalness: 0.28,
    flatShading: true
  });
  const darkTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#272b32"),
    roughness: 0.86,
    metalness: 0.08,
    flatShading: true
  });
  const wheelWell = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#14171c"),
    roughness: 0.95,
    metalness: 0,
    flatShading: true
  });
  const pipeMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#808792"),
    roughness: 0.36,
    metalness: 0.68,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#393c43"),
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#626872"),
    roughness: 0.42,
    metalness: 0.46,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#9ea4ad"),
    roughness: 0.38,
    metalness: 0.56,
    flatShading: true
  });
  const stopBorderWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f2f4f7"),
    roughness: 0.52,
    metalness: 0.02,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff4d0"),
    emissive: new THREE.Color("#ffc94d"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0
  });
  const redLight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e0303e"),
    emissive: new THREE.Color("#d11b2a"),
    emissiveIntensity: 1.45,
    roughness: 0.24,
    metalness: 0.05
  });
  const amberMarker = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f59a28"),
    emissive: new THREE.Color("#ff8814"),
    emissiveIntensity: 1.35,
    roughness: 0.26,
    metalness: 0.02
  });
  const grilleTex = createBusGrilleTexture(maxAniso);
  const grilleMat = new THREE.MeshStandardMaterial({
    map: grilleTex,
    roughness: 0.42,
    metalness: 0.2,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const rubRailTex = createRubRailTexture(maxAniso);
  const rubRailMat = new THREE.MeshStandardMaterial({
    map: rubRailTex,
    transparent: true,
    alphaTest: 0.35,
    roughness: 0.78,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const stopTex = createStopSignTexture(maxAniso);
  const stopFaceMat = new THREE.MeshStandardMaterial({
    map: stopTex,
    roughness: 0.46,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const rearPlateTex = createBusPlateTexture(maxAniso);
  const rearPlateMat = new THREE.MeshStandardMaterial({
    map: rearPlateTex,
    roughness: 0.52,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const allMaterials = [
    bodyPaint,
    glass,
    bumperSteel,
    darkTrim,
    wheelWell,
    pipeMetal,
    tireMat,
    rimMat,
    hubMat,
    stopBorderWhite,
    headlight,
    redLight,
    amberMarker,
    grilleMat,
    rubRailMat,
    stopFaceMat,
    rearPlateMat
  ];
  const root = new THREE.Group();
  root.name = "school_bus_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelR = 0.305;
  const wheelGroundY = wheelR;
  const frontAxleZ = 1.04;
  const rearAxleZ = -0.98;
  const bodyHalfW = 0.78;
  const bodyWidth = bodyHalfW * 2;
  const beltlineY = 0.76;
  const lowerBodyGroup = new THREE.Group();
  lowerBodyGroup.name = "lower_body";
  const hullProfile = [
    [-1.56, 0.18],
    [-1.62, 0.24],
    [-1.62, beltlineY],
    [0.64, beltlineY],
    [1.52, 0.66],
    [1.58, 0.6],
    [1.58, 0.23],
    [1.52, 0.18],
    // Front wheel well cutout
    [1.38, 0.18],
    [1.34, 0.44],
    [1.21, 0.6],
    [1.04, 0.63],
    [0.87, 0.6],
    [0.74, 0.44],
    [0.7, 0.18],
    // Rocker sill
    [-0.62, 0.18],
    // Rear wheel well cutout
    [-0.66, 0.44],
    [-0.79, 0.6],
    [-0.98, 0.63],
    [-1.17, 0.6],
    [-1.3, 0.44],
    [-1.34, 0.18]
  ];
  const hullMesh = new THREE.Mesh(extrudeSideProfileX(hullProfile, bodyWidth), bodyPaint);
  hullMesh.name = "hull_shell";
  lowerBodyGroup.add(hullMesh);
  const raisedHood = new THREE.Mesh(
    extrudeSideProfileX(
      [
        [0.6, 0.6],
        [0.6, 0.89],
        [1.5, 0.78],
        [1.58, 0.72],
        [1.58, 0.3]
      ],
      0.92
    ),
    bodyPaint
  );
  raisedHood.name = "raised_hood";
  lowerBodyGroup.add(raisedHood);
  const innerCore = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.36, 2.86), wheelWell);
  innerCore.position.set(0, 0.37, -0.02);
  lowerBodyGroup.add(innerCore);
  const sideRailGeo = new THREE.PlaneGeometry(2.26, 0.25);
  for (const side of [1, -1]) {
    const rail = new THREE.Mesh(sideRailGeo, rubRailMat);
    rail.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    rail.position.set(side * (bodyHalfW + 5e-3), 0.73, -0.49);
    lowerBodyGroup.add(rail);
  }
  const rearRail = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.25), rubRailMat);
  rearRail.rotation.y = Math.PI;
  rearRail.position.set(0, 0.73, -1.625);
  lowerBodyGroup.add(rearRail);
  enableShadows12(lowerBodyGroup);
  tagExplode12(lowerBodyGroup, [0, 0, 0]);
  bodyTiltGroup.add(lowerBodyGroup);
  explodeParts.push(lowerBodyGroup);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  const fenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.34,
    outerRadius: 0.46,
    topFlat: 0.42,
    bottomY: -0.115,
    width: 0.16,
    segments: 3
  });
  const fL = new THREE.Mesh(fenderGeo, bodyPaint);
  fL.position.set(bodyHalfW - 0.01, wheelR, frontAxleZ);
  fendersGroup.add(fL);
  const fR = new THREE.Mesh(fenderGeo, bodyPaint);
  fR.rotation.y = Math.PI;
  fR.position.set(-(bodyHalfW - 0.01), wheelR, frontAxleZ);
  fendersGroup.add(fR);
  const rL = new THREE.Mesh(fenderGeo, bodyPaint);
  rL.position.set(bodyHalfW - 0.01, wheelR, rearAxleZ);
  fendersGroup.add(rL);
  const rR = new THREE.Mesh(fenderGeo, bodyPaint);
  rR.rotation.y = Math.PI;
  rR.position.set(-(bodyHalfW - 0.01), wheelR, rearAxleZ);
  fendersGroup.add(rR);
  enableShadows12(fendersGroup);
  tagExplode12(fendersGroup, [0, 0.14, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const cabinGroup = new THREE.Group();
  cabinGroup.name = "bus_cabin";
  const cabY0 = beltlineY - 5e-3;
  const cabY1 = 1.54;
  const cabHalfW0 = 0.78;
  const cabHalfW1 = 0.72;
  const cabFrontZ0 = 0.66;
  const cabFrontZ1 = 0.5;
  const cabRearZ0 = -1.62;
  const cabRearZ1 = -1.56;
  const cabinMesh = new THREE.Mesh(
    createTaperedPrism9({
      y0: cabY0,
      y1: cabY1,
      halfW0: cabHalfW0,
      halfW1: cabHalfW1,
      zFront0: cabFrontZ0,
      zFront1: cabFrontZ1,
      zRear0: cabRearZ0,
      zRear1: cabRearZ1
    }),
    bodyPaint
  );
  cabinMesh.name = "cabin_shell";
  cabinGroup.add(cabinMesh);
  const roofTopY = 1.72;
  const roofCap = new THREE.Mesh(
    createTaperedPrism9({
      y0: cabY1 - 2e-3,
      y1: roofTopY,
      halfW0: cabHalfW1,
      halfW1: cabHalfW1 - 0.14,
      zFront0: cabFrontZ1,
      zFront1: cabFrontZ1 - 0.16,
      zRear0: cabRearZ1,
      zRear1: cabRearZ1 + 0.14
    }),
    bodyPaint
  );
  roofCap.name = "roof_cap";
  cabinGroup.add(roofCap);
  enableShadows12(cabinGroup);
  tagExplode12(cabinGroup, [0, 0.44, 0]);
  bodyTiltGroup.add(cabinGroup);
  explodeParts.push(cabinGroup);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows";
  const faceOffset = 0.011;
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabFrontZ0 - cabFrontZ1);
    const nY = (cabFrontZ0 - cabFrontZ1) / nLen;
    const nZ = (cabY1 - cabY0) / nLen;
    const tBot = 0.16;
    const tTop = 0.78;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.08;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.075;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tTop) + nZ * faceOffset;
    windowsGroup.add(
      new THREE.Mesh(
        createQuadGeometry([-xBot, yBot, zBot], [xBot, yBot, zBot], [xTop, yTop, zTop], [-xTop, yTop, zTop]),
        glass
      )
    );
  }
  for (const side of [1, -1]) {
    const tBot = 0.2;
    const tTop = 0.79;
    const eps = 0.011;
    const ranges = [
      [0.04, 0.23],
      [0.27, 0.46],
      [0.5, 0.69],
      [0.73, 0.92]
    ];
    for (const [u0, u1] of ranges) {
      const y0 = THREE.MathUtils.lerp(cabY0, cabY1, tBot);
      const y1 = THREE.MathUtils.lerp(cabY0, cabY1, tTop);
      const x0 = side * (THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) + eps);
      const x1 = side * (THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) + eps);
      const zF0 = THREE.MathUtils.lerp(cabFrontZ0, cabRearZ0, u0);
      const zR0 = THREE.MathUtils.lerp(cabFrontZ0, cabRearZ0, u1);
      const zF1 = THREE.MathUtils.lerp(cabFrontZ1, cabRearZ1, u0);
      const zR1 = THREE.MathUtils.lerp(cabFrontZ1, cabRearZ1, u1);
      windowsGroup.add(
        new THREE.Mesh(
          side === 1 ? createQuadGeometry([x0, y0, zF0], [x0, y0, zR0], [x1, y1, zR1], [x1, y1, zF1]) : createQuadGeometry([x0, y0, zR0], [x0, y0, zF0], [x1, y1, zF1], [x1, y1, zR1]),
          glass
        )
      );
    }
  }
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabRearZ1 - cabRearZ0);
    const nY = (cabRearZ1 - cabRearZ0) / nLen;
    const nZ = -(cabY1 - cabY0) / nLen;
    const tBot = 0.24;
    const tTop = 0.78;
    const outerXBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.14;
    const outerXTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.13;
    const innerX = 0.08;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tTop) + nZ * faceOffset;
    windowsGroup.add(
      new THREE.Mesh(
        createQuadGeometry([outerXBot, yBot, zBot], [innerX, yBot, zBot], [innerX, yTop, zTop], [outerXTop, yTop, zTop]),
        glass
      )
    );
    windowsGroup.add(
      new THREE.Mesh(
        createQuadGeometry([-innerX, yBot, zBot], [-outerXBot, yBot, zBot], [-outerXTop, yTop, zTop], [-innerX, yTop, zTop]),
        glass
      )
    );
  }
  enableShadows12(windowsGroup, false, true);
  tagExplode12(windowsGroup, [0, 0.68, 0]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  const stopGroup = new THREE.Group();
  stopGroup.name = "stop_sign";
  const hinge = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.09, 0.12), darkTrim);
  hinge.position.set(bodyHalfW + 0.015, 0.72, 0.36);
  stopGroup.add(hinge);
  const stopRim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.185, 0.185, 0.026, 8).rotateZ(Math.PI / 2).rotateX(Math.PI / 8),
    stopBorderWhite
  );
  stopRim.position.set(bodyHalfW + 0.042, 0.72, 0.18);
  stopGroup.add(stopRim);
  const stopDiscGeo = new THREE.CircleGeometry(0.162, 8, Math.PI / 8);
  const stopFaceOut = new THREE.Mesh(stopDiscGeo, stopFaceMat);
  stopFaceOut.rotation.y = Math.PI / 2;
  stopFaceOut.position.set(bodyHalfW + 0.058, 0.72, 0.18);
  stopGroup.add(stopFaceOut);
  enableShadows12(stopGroup);
  tagExplode12(stopGroup, [0.46, 0.16, 0.08]);
  bodyTiltGroup.add(stopGroup);
  explodeParts.push(stopGroup);
  const bumpersGroup = new THREE.Group();
  bumpersGroup.name = "bumpers_and_grille";
  const grilleMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.36), grilleMat);
  grilleMesh.position.set(0, 0.51, 1.586);
  bumpersGroup.add(grilleMesh);
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.15, 0.18), bumperSteel);
  frontBumper.position.set(0, 0.25, 1.62);
  bumpersGroup.add(frontBumper);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.15, 0.18), bumperSteel);
  rearBumper.position.set(0, 0.25, -1.66);
  bumpersGroup.add(rearBumper);
  const doorSeam = new THREE.Mesh(new THREE.PlaneGeometry(0.024, 1.06), darkTrim);
  doorSeam.rotation.y = Math.PI;
  doorSeam.position.set(0, 0.86, -1.626);
  bumpersGroup.add(doorSeam);
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.19, 0.024), darkTrim);
  plateFrame.position.set(0, 0.46, -1.628);
  bumpersGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.16), rearPlateMat);
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.46, -1.642);
  plateMesh.name = "rear_plate";
  bumpersGroup.add(plateMesh);
  const exhGroup = new THREE.Group();
  exhGroup.position.set(-0.48, 0.19, -1.64);
  const exhPipe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.056, 0.24, 6, 1, true).rotateX(Math.PI / 2),
    pipeMetal
  );
  exhGroup.add(exhPipe);
  const exhHole = new THREE.Mesh(
    new THREE.CircleGeometry(0.052, 6).rotateY(Math.PI),
    wheelWell
  );
  exhHole.position.z = -0.121;
  exhGroup.add(exhHole);
  bumpersGroup.add(exhGroup);
  enableShadows12(bumpersGroup);
  tagExplode12(bumpersGroup, [0, -0.05, 0.44]);
  bodyTiltGroup.add(bumpersGroup);
  explodeParts.push(bumpersGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const hlBezelGeo = new THREE.CylinderGeometry(0.142, 0.152, 0.048, 8, 1, true).rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.118, 8);
  for (const side of [1, -1]) {
    const bezel = new THREE.Mesh(hlBezelGeo, darkTrim);
    bezel.position.set(side * 0.59, 0.485, 1.586);
    lightsGroup.add(bezel);
    const lens = new THREE.Mesh(hlLensGeo, headlight);
    lens.position.set(side * 0.59, 0.485, 1.614);
    lens.name = side === 1 ? "headlight_left" : "headlight_right";
    lightsGroup.add(lens);
  }
  const podGeo = new THREE.BoxGeometry(0.32, 0.14, 0.036);
  const warnGeo = new THREE.CircleGeometry(0.054, 7);
  for (const side of [1, -1]) {
    const fPod = new THREE.Mesh(podGeo, darkTrim);
    fPod.position.set(side * 0.48, 1.44, 0.515);
    fPod.rotation.x = -0.19;
    lightsGroup.add(fPod);
    const fOuter = new THREE.Mesh(warnGeo, redLight);
    fOuter.position.set(side * 0.555, 1.44, 0.538);
    fOuter.rotation.x = -0.19;
    lightsGroup.add(fOuter);
    const fInner = new THREE.Mesh(warnGeo, amberMarker);
    fInner.position.set(side * 0.405, 1.44, 0.538);
    fInner.rotation.x = -0.19;
    lightsGroup.add(fInner);
    const rPod = new THREE.Mesh(podGeo, darkTrim);
    rPod.position.set(side * 0.48, 1.44, -1.568);
    lightsGroup.add(rPod);
    const rOuter = new THREE.Mesh(warnGeo, redLight);
    rOuter.rotation.y = Math.PI;
    rOuter.position.set(side * 0.555, 1.44, -1.592);
    lightsGroup.add(rOuter);
    const rInner = new THREE.Mesh(warnGeo, amberMarker);
    rInner.rotation.y = Math.PI;
    rInner.position.set(side * 0.405, 1.44, -1.592);
    lightsGroup.add(rInner);
  }
  const dotGeo = new THREE.CircleGeometry(0.036, 6);
  for (const dx of [-0.15, 0, 0.15]) {
    const fDot = new THREE.Mesh(dotGeo, amberMarker);
    fDot.position.set(dx, 1.665, 0.395);
    fDot.rotation.x = -0.78;
    lightsGroup.add(fDot);
    const rDot = new THREE.Mesh(dotGeo, redLight);
    rDot.position.set(dx, 1.665, -1.475);
    rDot.rotation.order = "YXZ";
    rDot.rotation.set(-0.72, Math.PI, 0);
    lightsGroup.add(rDot);
  }
  const tlBezelGeo = new THREE.BoxGeometry(0.24, 0.16, 0.026);
  const tlRedGeo = new THREE.PlaneGeometry(0.18, 0.088);
  const tlAmberGeo = new THREE.PlaneGeometry(0.18, 0.042);
  for (const side of [1, -1]) {
    const cx = side * 0.56;
    const bezel = new THREE.Mesh(tlBezelGeo, darkTrim);
    bezel.position.set(cx, 0.46, -1.628);
    lightsGroup.add(bezel);
    const rLens = new THREE.Mesh(tlRedGeo, redLight);
    rLens.rotation.y = Math.PI;
    rLens.position.set(cx, 0.486, -1.644);
    lightsGroup.add(rLens);
    const aLens = new THREE.Mesh(tlAmberGeo, amberMarker);
    aLens.rotation.y = Math.PI;
    aLens.position.set(cx, 0.41, -1.644);
    lightsGroup.add(aLens);
  }
  tagExplode12(lightsGroup, [0, 0.08, 0.56]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.8, z: frontAxleZ, width: 0.28, dish: 0.095, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.8, z: frontAxleZ, width: 0.28, dish: 0.095, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.82, z: rearAxleZ, width: 0.3, dish: 0.11, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.82, z: rearAxleZ, width: 0.3, dish: 0.11, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createBusWheel({
      radius: wheelR,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMat,
      rimMat,
      hubMat
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wheelGroundY, wp.z);
    tagExplode12(wheelGroup, [wp.side === "left" ? 0.58 : -0.58, 0, wp.isFront ? 0.14 : -0.14]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlight],
    taillightMaterials: [redLight],
    markerMaterials: [amberMarker],
    stats,
    setLightsEnabled: (enabled) => {
      headlight.emissiveIntensity = enabled ? 1.55 : 0.08;
      redLight.emissiveIntensity = enabled ? 1.45 : 0.1;
      amberMarker.emissiveIntensity = enabled ? 1.35 : 0.05;
    },
    setPaintColor: (hex) => {
      bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      grilleTex.dispose();
      rubRailTex.dispose();
      stopTex.dispose();
      rearPlateTex.dispose();
      for (const m of allMaterials) {
        m.dispose();
      }
    }
  };
}

// src/three/models/streetKart.ts

function createBeamBetween2(p1, p2, thickness, mat, pad = 0) {
  const v1 = new THREE.Vector3(...p1);
  const v2 = new THREE.Vector3(...p2);
  const dir = v2.clone().sub(v1);
  const len = dir.length();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(thickness, thickness, len + pad),
    mat
  );
  mesh.position.copy(v1).add(v2).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
  return mesh;
}
function enableShadows13(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode13(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function createKartPlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f2f4f8";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#e87828";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = "#e87828";
    ctx.fillRect(10, 10, 236, 30);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 20px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("STREET 04", 128, 32);
    ctx.fillStyle = "#1e2430";
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("KRT-04", 128, 86);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createKartSlickWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, hubMat } = params;
  const segs = 10;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.64;
  const rimInnerR = radius * 0.52;
  const shoulderR = radius * 0.96;
  const lipX = halfW * 0.88;
  const tirePts = [
    new THREE.Vector2(rimOuterR, -lipX),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.72),
    new THREE.Vector2(radius, halfW * 0.72),
    new THREE.Vector2(shoulderR, halfW),
    new THREE.Vector2(rimOuterR, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.55 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.04),
    new THREE.Vector2(rimInnerR, lipX * 1.06),
    new THREE.Vector2(rimInnerR * 0.94, hubX)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const backDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rimInnerR * 0.96, 6).rotateY(Math.PI / 2),
    hubMat
  );
  backDisc.position.x = hubX - 5e-3;
  spinGroup.add(backDisc);
  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.072, 0.055, 6).rotateZ(-Math.PI / 2),
    rimMat
  );
  hubCap.position.x = hubX + 0.025;
  spinGroup.add(hubCap);
  const innerCap = new THREE.Mesh(
    new THREE.CircleGeometry(rimOuterR * 0.99, 6).rotateY(-Math.PI / 2),
    tireMat
  );
  innerCap.position.x = -lipX;
  spinGroup.add(innerCap);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildStreetKart(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options?.paintHex ?? "#f28c38"),
    roughness: 0.4,
    metalness: 0.14,
    flatShading: true
  });
  const accentWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eceef3"),
    roughness: 0.42,
    metalness: 0.06,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6a7dd2"),
    roughness: 0.24,
    metalness: 0.16,
    side: THREE.DoubleSide,
    // thin open-cockpit wraparound speedster windscreen
    flatShading: true
  });
  const darkTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2d3138"),
    roughness: 0.8,
    metalness: 0.16,
    flatShading: true
  });
  const cockpitDark = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#1d2128"),
    roughness: 0.88,
    metalness: 0.08,
    flatShading: true
  });
  const metalEngine = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#a6b2c0"),
    roughness: 0.28,
    metalness: 0.74,
    flatShading: true
  });
  const metalDark = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#565c66"),
    roughness: 0.46,
    metalness: 0.56,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#3b3d43"),
    roughness: 0.88,
    metalness: 0.05,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#9ea4ae"),
    roughness: 0.34,
    metalness: 0.62,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#474b54"),
    roughness: 0.42,
    metalness: 0.5,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff5d6"),
    emissive: new THREE.Color("#ffc94d"),
    emissiveIntensity: 1.6,
    roughness: 0.16,
    metalness: 0
  });
  const taillight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e0303e"),
    emissive: new THREE.Color("#d11b2a"),
    emissiveIntensity: 1.45,
    roughness: 0.22,
    metalness: 0.05
  });
  const amberMarker = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f59a28"),
    emissive: new THREE.Color("#ff8414"),
    emissiveIntensity: 1.2,
    roughness: 0.28,
    metalness: 0.02
  });
  const plateTex = createKartPlateTexture(maxAniso);
  const plateMat = new THREE.MeshStandardMaterial({
    map: plateTex,
    roughness: 0.5,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const allMaterials = [
    bodyPaint,
    accentWhite,
    glass,
    darkTrim,
    cockpitDark,
    metalEngine,
    metalDark,
    tireMat,
    rimMat,
    hubMat,
    headlight,
    taillight,
    amberMarker,
    plateMat
  ];
  const root = new THREE.Group();
  root.name = "street_kart_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const frontWheelR = 0.255;
  const rearWheelR = 0.315;
  const frontGroundY = frontWheelR * Math.cos(Math.PI / 10);
  const rearGroundY = rearWheelR * Math.cos(Math.PI / 10);
  const frontAxleZ = 0.88;
  const rearAxleZ = -0.82;
  const bodyHalfW = 0.58;
  const bodyWidth = bodyHalfW * 2;
  const chassisGroup = new THREE.Group();
  chassisGroup.name = "chassis_tub";
  const hullProfile = [
    [-1.16, 0.14],
    [-1.26, 0.2],
    [-1.26, 0.58],
    [-1.1, 0.68],
    [-0.5, 0.72],
    // rear deck fairing behind cockpit!
    [-0.36, 0.66],
    [-0.32, 0.28],
    // open cockpit footwell floor!
    [0.34, 0.28],
    [0.36, 0.62],
    // dashboard cowl
    [1.08, 0.44],
    // low racing nose slope
    [1.22, 0.32],
    [1.22, 0.16],
    [1.12, 0.14]
  ];
  const hullMesh = new THREE.Mesh(extrudeSideProfileX(hullProfile, bodyWidth), bodyPaint);
  hullMesh.name = "hull_shell";
  chassisGroup.add(hullMesh);
  const floorTray = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.05, 2.26), cockpitDark);
  floorTray.position.set(0, 0.145, -0.02);
  chassisGroup.add(floorTray);
  const doorProfile = [
    [-0.24, 0.2],
    [0.44, 0.2],
    [0.4, 0.6],
    [-0.32, 0.6]
  ];
  const doorGeo = extrudeSideProfileX(doorProfile, 0.032);
  const handleGeo = new THREE.BoxGeometry(0.036, 0.028, 0.14);
  const podProfile = [
    [-1.18, 0.18],
    [-1.24, 0.52],
    [-1.08, 0.67],
    [-0.56, 0.72],
    [-0.28, 0.62],
    [-0.36, 0.18]
  ];
  const podGeo = extrudeSideProfileX(podProfile, 0.12);
  const ventGeo = new THREE.BoxGeometry(0.04, 0.22, 0.12);
  for (const side of [1, -1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.72), bodyPaint);
    wall.position.set(side * (bodyHalfW - 0.04), 0.44, 0.02);
    chassisGroup.add(wall);
    const door = new THREE.Mesh(doorGeo, accentWhite);
    door.position.set(side * (bodyHalfW + 8e-3), 0, 0);
    door.name = side === 1 ? "door_panel_left" : "door_panel_right";
    chassisGroup.add(door);
    const handle = new THREE.Mesh(handleGeo, metalDark);
    handle.position.set(side * (bodyHalfW + 0.026), 0.54, -0.14);
    chassisGroup.add(handle);
    const pod = new THREE.Mesh(podGeo, bodyPaint);
    pod.position.set(side * (bodyHalfW + 0.04), 0, 0);
    chassisGroup.add(pod);
    const vent = new THREE.Mesh(ventGeo, cockpitDark);
    vent.position.set(side * (bodyHalfW + 0.095), 0.38, -0.35);
    vent.rotation.x = -0.32;
    chassisGroup.add(vent);
  }
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.055, 0.22), accentWhite);
  splitter.position.set(0, 0.145, 1.24);
  splitter.name = "front_splitter";
  chassisGroup.add(splitter);
  const bumperetteGeo = new THREE.BoxGeometry(0.075, 0.22, 0.11);
  for (const side of [1, -1]) {
    const bt = new THREE.Mesh(bumperetteGeo, accentWhite);
    bt.position.set(side * 0.28, 0.24, 1.25);
    bt.rotation.x = -0.16;
    chassisGroup.add(bt);
  }
  const noseVent = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.12, 0.03), cockpitDark);
  noseVent.position.set(0, 0.24, 1.22);
  chassisGroup.add(noseVent);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.12, 0.09), darkTrim);
  diffuser.position.set(0, 0.19, -1.24);
  chassisGroup.add(diffuser);
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.025), darkTrim);
  plateFrame.position.set(0, 0.43, -1.258);
  chassisGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.155), plateMat);
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.43, -1.273);
  plateMesh.name = "rear_plate";
  chassisGroup.add(plateMesh);
  enableShadows13(chassisGroup);
  tagExplode13(chassisGroup, [0, 0, 0]);
  bodyTiltGroup.add(chassisGroup);
  explodeParts.push(chassisGroup);
  const suspGroup = new THREE.Group();
  suspGroup.name = "suspension_axles";
  for (const side of [1, -1]) {
    suspGroup.add(
      createBeamBetween2([side * 0.48, 0.24, frontAxleZ + 0.06], [side * 0.72, frontGroundY, frontAxleZ], 0.048, darkTrim),
      createBeamBetween2([side * 0.48, 0.2, frontAxleZ - 0.06], [side * 0.72, frontGroundY, frontAxleZ], 0.048, darkTrim),
      createBeamBetween2([side * 0.52, 0.28, rearAxleZ], [side * 0.76, rearGroundY, rearAxleZ], 0.065, darkTrim)
    );
  }
  enableShadows13(suspGroup);
  tagExplode13(suspGroup, [0, -0.16, 0]);
  bodyTiltGroup.add(suspGroup);
  explodeParts.push(suspGroup);
  const cockpitGroup = new THREE.Group();
  cockpitGroup.name = "cockpit_interior";
  const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.36, 0.1), darkTrim);
  seatBack.position.set(0, 0.52, -0.25);
  seatBack.rotation.x = -0.22;
  seatBack.name = "cockpit_seat";
  cockpitGroup.add(seatBack);
  const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.09, 0.36), darkTrim);
  seatBase.position.set(0, 0.33, -0.04);
  cockpitGroup.add(seatBase);
  const dash = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.12, 0.16), darkTrim);
  dash.position.set(0, 0.58, 0.28);
  cockpitGroup.add(dash);
  const steerWheel = new THREE.Mesh(
    new THREE.TorusGeometry(0.088, 0.018, 5, 8),
    metalDark
  );
  steerWheel.position.set(0, 0.62, 0.14);
  steerWheel.rotation.x = -0.35;
  cockpitGroup.add(steerWheel);
  enableShadows13(cockpitGroup);
  tagExplode13(cockpitGroup, [0, 0.28, 0]);
  bodyTiltGroup.add(cockpitGroup);
  explodeParts.push(cockpitGroup);
  const screenGroup = new THREE.Group();
  screenGroup.name = "windscreen";
  const wBotY = 0.62;
  const wTopY = 0.9;
  const fBotZ = 0.36;
  const fTopZ = 0.14;
  const sBotZ = -0.28;
  const sTopZ = -0.22;
  const hwBot = 0.56;
  const hwTop = 0.48;
  const frontGlass = new THREE.Mesh(
    createQuadGeometry(
      [-hwBot, wBotY, fBotZ],
      [hwBot, wBotY, fBotZ],
      [hwTop, wTopY, fTopZ],
      [-hwTop, wTopY, fTopZ]
    ),
    glass
  );
  frontGlass.name = "windshield";
  screenGroup.add(frontGlass);
  for (const side of [1, -1]) {
    const pFL = [side * hwBot, wBotY, fBotZ];
    const pRL = [side * hwBot, wBotY, sBotZ];
    const pRT = [side * hwTop, wTopY - 0.06, sTopZ];
    const pFT = [side * hwTop, wTopY, fTopZ];
    screenGroup.add(
      new THREE.Mesh(
        side === 1 ? createQuadGeometry(pFL, pRL, pRT, pFT) : createQuadGeometry(pRL, pFL, pFT, pRT),
        glass
      )
    );
  }
  enableShadows13(screenGroup, false, true);
  tagExplode13(screenGroup, [0, 0.62, 0]);
  bodyTiltGroup.add(screenGroup);
  explodeParts.push(screenGroup);
  const engineGroup = new THREE.Group();
  engineGroup.name = "rear_engine";
  const engBlock = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.36), metalDark);
  engBlock.position.set(0, 0.72, -0.68);
  engineGroup.add(engBlock);
  const supercharger = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.28), metalEngine);
  supercharger.position.set(0, 0.85, -0.68);
  supercharger.name = "engine_block";
  engineGroup.add(supercharger);
  const ribGeo = new THREE.BoxGeometry(0.08, 0.09, 0.065);
  for (const side of [1, -1]) {
    for (const rz of [-0.59, -0.68, -0.77]) {
      const rib = new THREE.Mesh(ribGeo, metalEngine);
      rib.position.set(side * 0.21, 0.76, rz);
      rib.rotation.z = side * 0.38;
      engineGroup.add(rib);
    }
  }
  const exhGeo = new THREE.CylinderGeometry(0.042, 0.046, 0.18, 6, 1, true).rotateX(Math.PI / 2);
  const exhHoleGeo = new THREE.CircleGeometry(0.042, 6).rotateY(Math.PI);
  for (const side of [1, -1]) {
    const pipeGroup = new THREE.Group();
    pipeGroup.position.set(side * 0.2, 0.205, -1.29);
    const pipe = new THREE.Mesh(exhGeo, metalEngine);
    pipeGroup.add(pipe);
    const hole = new THREE.Mesh(exhHoleGeo, cockpitDark);
    hole.position.z = -0.091;
    pipeGroup.add(hole);
    engineGroup.add(pipeGroup);
  }
  enableShadows13(engineGroup);
  tagExplode13(engineGroup, [0, 0.38, -0.25]);
  bodyTiltGroup.add(engineGroup);
  explodeParts.push(engineGroup);
  const wingGroup = new THREE.Group();
  wingGroup.name = "rear_wing";
  for (const side of [1, -1]) {
    wingGroup.add(
      createBeamBetween2([side * 0.3, 0.66, -0.88], [side * 0.34, 1.07, -1.04], 0.068, accentWhite)
    );
  }
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.068, 0.32), accentWhite);
  wingBlade.position.set(0, 1.1, -1.05);
  wingBlade.rotation.x = 0.2;
  wingBlade.name = "wing_blade";
  wingGroup.add(wingBlade);
  const endplateGeo = new THREE.BoxGeometry(0.046, 0.24, 0.38);
  for (const side of [1, -1]) {
    const ep = new THREE.Mesh(endplateGeo, accentWhite);
    ep.position.set(side * 0.69, 1.1, -1.05);
    ep.rotation.x = 0.14;
    wingGroup.add(ep);
  }
  enableShadows13(wingGroup);
  tagExplode13(wingGroup, [0, 0.44, -0.58]);
  bodyTiltGroup.add(wingGroup);
  explodeParts.push(wingGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const sqLightGeo = new THREE.PlaneGeometry(0.24, 0.17);
  const fogBezelGeo = new THREE.CylinderGeometry(0.088, 0.095, 0.045, 8).rotateX(Math.PI / 2);
  const fogLensGeo = new THREE.CircleGeometry(0.072, 8);
  for (const side of [1, -1]) {
    const sq = new THREE.Mesh(sqLightGeo, headlight);
    sq.position.set(side * 0.39, 0.48, 0.96);
    sq.rotation.x = -Math.PI / 2 + 0.245;
    sq.name = side === 1 ? "hood_light_left" : "hood_light_right";
    lightsGroup.add(sq);
    const bezel = new THREE.Mesh(fogBezelGeo, darkTrim);
    bezel.position.set(side * 0.42, 0.26, 1.21);
    lightsGroup.add(bezel);
    const fog = new THREE.Mesh(fogLensGeo, headlight);
    fog.position.set(side * 0.42, 0.26, 1.236);
    lightsGroup.add(fog);
  }
  const tlBezelGeo = new THREE.BoxGeometry(0.26, 0.11, 0.032);
  const tlRedGeo = new THREE.BoxGeometry(0.16, 0.076, 0.028);
  const tlAmberGeo = new THREE.BoxGeometry(0.06, 0.076, 0.028);
  for (const side of [1, -1]) {
    const cx = side * 0.4;
    const bezel = new THREE.Mesh(tlBezelGeo, darkTrim);
    bezel.position.set(cx, 0.43, -1.258);
    lightsGroup.add(bezel);
    const redLens = new THREE.Mesh(tlRedGeo, taillight);
    redLens.position.set(cx - side * 0.036, 0.43, -1.27);
    lightsGroup.add(redLens);
    const amberLens = new THREE.Mesh(tlAmberGeo, amberMarker);
    amberLens.position.set(cx + side * 0.082, 0.43, -1.27);
    lightsGroup.add(amberLens);
  }
  tagExplode13(lightsGroup, [0, 0.04, 0.56]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.74, y: frontGroundY, z: frontAxleZ, radius: frontWheelR, width: 0.24, dish: 0.085, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.74, y: frontGroundY, z: frontAxleZ, radius: frontWheelR, width: 0.24, dish: 0.085, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.8, y: rearGroundY, z: rearAxleZ, radius: rearWheelR, width: 0.34, dish: 0.125, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.8, y: rearGroundY, z: rearAxleZ, radius: rearWheelR, width: 0.34, dish: 0.125, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createKartSlickWheel({
      radius: wp.radius,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMat,
      rimMat,
      hubMat
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wp.y, wp.z);
    tagExplode13(wheelGroup, [wp.side === "left" ? 0.58 : -0.58, 0, wp.isFront ? 0.16 : -0.16]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlight],
    taillightMaterials: [taillight],
    markerMaterials: [amberMarker],
    stats,
    setLightsEnabled: (enabled) => {
      headlight.emissiveIntensity = enabled ? 1.6 : 0.08;
      taillight.emissiveIntensity = enabled ? 1.45 : 0.1;
      amberMarker.emissiveIntensity = enabled ? 1.2 : 0.05;
    },
    setPaintColor: (hex) => {
      bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      plateTex.dispose();
      for (const m of allMaterials) {
        m.dispose();
      }
    }
  };
}

// src/three/models/surferVan.ts

function enableShadows14(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode14(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function vanSidePoint(side, halfW0, halfW1, y0, y1, zFront0, zFront1, zRear0, zRear1, tHeight, uFrontToRear, outwardOffset) {
  const y = THREE.MathUtils.lerp(y0, y1, tHeight);
  const halfW = THREE.MathUtils.lerp(halfW0, halfW1, tHeight) + outwardOffset;
  const zFront = THREE.MathUtils.lerp(zFront0, zFront1, tHeight);
  const zRear = THREE.MathUtils.lerp(zRear0, zRear1, tHeight);
  const z = THREE.MathUtils.lerp(zFront, zRear, uFrontToRear);
  return [side * halfW, y, z];
}
function createTaperedPrism10(params) {
  const { y0, zFront0, zRear0, halfW0, y1, zFront1, zRear1, halfW1 } = params;
  const v = [
    [halfW0, y0, zFront0],
    [-halfW0, y0, zFront0],
    [-halfW0, y0, zRear0],
    [halfW0, y0, zRear0],
    [halfW1, y1, zFront1],
    [-halfW1, y1, zFront1],
    [-halfW1, y1, zRear1],
    [halfW1, y1, zRear1]
  ];
  const quads = [
    [1, 0, 4, 5],
    [3, 2, 6, 7],
    [0, 3, 7, 4],
    [2, 1, 5, 6],
    [5, 4, 7, 6],
    [2, 3, 0, 1]
  ];
  const positions = [];
  const uvs = [];
  for (const [a, b, c, d] of quads) {
    const pA = v[a];
    const pB = v[b];
    const pC = v[c];
    const pD = v[d];
    positions.push(
      pA[0],
      pA[1],
      pA[2],
      pB[0],
      pB[1],
      pB[2],
      pC[0],
      pC[1],
      pC[2],
      pA[0],
      pA[1],
      pA[2],
      pC[0],
      pC[1],
      pC[2],
      pD[0],
      pD[1],
      pD[2]
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
function createSurferPlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f4ebd2";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#387e96";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = "#387e96";
    ctx.fillRect(10, 10, 236, 30);
    ctx.fillStyle = "#f4ebd2";
    ctx.font = "bold 20px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("SUNSET COAST", 128, 32);
    ctx.fillStyle = "#202b36";
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("SRF-10", 128, 86);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createEngineVentTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 256, 96);
    ctx.fillStyle = "#26586a";
    for (let y = 10; y <= 76; y += 16) {
      ctx.fillRect(8, y, 106, 9);
      ctx.fillRect(142, y, 106, 9);
    }
    ctx.fillStyle = "#1e4250";
    ctx.fillRect(120, 42, 16, 10);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createSurferWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, hubMat } = params;
  const segs = 8;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.68;
  const rimInnerR = radius * 0.56;
  const shoulderR = radius * 0.95;
  const lipX = halfW * 0.88;
  const tirePts = [
    new THREE.Vector2(rimOuterR * 0.99, -lipX),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.68),
    new THREE.Vector2(radius, halfW * 0.68),
    new THREE.Vector2(rimOuterR, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.55 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.04),
    new THREE.Vector2(rimInnerR, lipX * 1.06),
    new THREE.Vector2(rimInnerR * 0.94, hubX)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const backDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rimInnerR * 0.96, 6).rotateY(Math.PI / 2),
    rimMat
  );
  backDisc.position.x = hubX - 5e-3;
  spinGroup.add(backDisc);
  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.072, 0.052, 6, 1, true).rotateZ(-Math.PI / 2),
    hubMat
  );
  hubCap.position.x = hubX + 0.025;
  spinGroup.add(hubCap);
  const hubFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.056, 6).rotateY(Math.PI / 2),
    hubMat
  );
  hubFace.position.x = hubX + 0.052;
  spinGroup.add(hubFace);
  const innerCap = new THREE.Mesh(
    new THREE.CircleGeometry(rimOuterR * 0.99, 5).rotateY(-Math.PI / 2),
    tireMat
  );
  innerCap.position.x = -lipX;
  spinGroup.add(innerCap);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildSurferVan(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options?.paintHex ?? "#3b849b"),
    roughness: 0.44,
    metalness: 0.08,
    flatShading: true
  });
  const creamUpper = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eae3cb"),
    roughness: 0.56,
    metalness: 0.02,
    flatShading: true
  });
  const surfboardYellow = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#ecc966"),
    roughness: 0.36,
    metalness: 0.04,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6a7dd2"),
    roughness: 0.24,
    metalness: 0.14,
    flatShading: true
  });
  const bumperGray = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#a4a09a"),
    roughness: 0.54,
    metalness: 0.24,
    flatShading: true
  });
  const rackMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#777c84"),
    roughness: 0.46,
    metalness: 0.52,
    flatShading: true
  });
  const darkTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2c313a"),
    roughness: 0.84,
    metalness: 0.1,
    flatShading: true
  });
  const wheelWell = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#14171c"),
    roughness: 0.95,
    metalness: 0,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#393c43"),
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true
  });
  const rimCream = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e6dfc4"),
    roughness: 0.42,
    metalness: 0.18,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#80868f"),
    roughness: 0.38,
    metalness: 0.55,
    flatShading: true
  });
  const plateWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e8eaee"),
    roughness: 0.48,
    metalness: 0.05,
    flatShading: true
  });
  const pipeMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#8d949e"),
    roughness: 0.34,
    metalness: 0.72,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff4d0"),
    emissive: new THREE.Color("#ffc94d"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0
  });
  const taillight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e0303e"),
    emissive: new THREE.Color("#d11b2a"),
    emissiveIntensity: 1.4,
    roughness: 0.24,
    metalness: 0.05
  });
  const amberMarker = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f58c22"),
    emissive: new THREE.Color("#ff7b12"),
    emissiveIntensity: 1.15,
    roughness: 0.28,
    metalness: 0.02
  });
  const vChevronMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eae3cb"),
    roughness: 0.56,
    metalness: 0.02,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const rearPlateTex = createSurferPlateTexture(maxAniso);
  const rearPlateMat = new THREE.MeshStandardMaterial({
    map: rearPlateTex,
    roughness: 0.52,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const ventTex = createEngineVentTexture(maxAniso);
  const ventMat = new THREE.MeshStandardMaterial({
    map: ventTex,
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.72,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const allMaterials = [
    bodyPaint,
    creamUpper,
    surfboardYellow,
    glass,
    bumperGray,
    rackMetal,
    darkTrim,
    wheelWell,
    tireMat,
    rimCream,
    hubMat,
    plateWhite,
    pipeMetal,
    headlight,
    taillight,
    amberMarker,
    vChevronMat,
    rearPlateMat,
    ventMat
  ];
  const root = new THREE.Group();
  root.name = "surfer_van_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelR = 0.275;
  const wheelGroundY = wheelR;
  const frontAxleZ = 0.9;
  const rearAxleZ = -0.92;
  const bodyHalfW = 0.72;
  const bodyWidth = bodyHalfW * 2;
  const beltlineY = 0.68;
  const lowerBodyGroup = new THREE.Group();
  lowerBodyGroup.name = "lower_body";
  const hullProfile = [
    [-1.4, 0.16],
    [-1.46, 0.22],
    [-1.46, beltlineY],
    [1.46, beltlineY],
    [1.46, 0.21],
    [1.4, 0.16],
    // Front wheel well cutout
    [1.24, 0.16],
    [1.2, 0.42],
    [1.06, 0.56],
    [0.9, 0.59],
    [0.74, 0.56],
    [0.6, 0.42],
    [0.56, 0.16],
    // Rocker sill
    [-0.58, 0.16],
    // Rear wheel well cutout
    [-0.62, 0.42],
    [-0.76, 0.56],
    [-0.92, 0.59],
    [-1.08, 0.56],
    [-1.22, 0.42],
    [-1.26, 0.16]
  ];
  const hullMesh = new THREE.Mesh(extrudeSideProfileX(hullProfile, bodyWidth), bodyPaint);
  hullMesh.name = "hull_shell";
  lowerBodyGroup.add(hullMesh);
  const innerCore = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.34, 2.66), wheelWell);
  innerCore.position.set(0, 0.35, -0.01);
  lowerBodyGroup.add(innerCore);
  const vShape = new THREE.Shape();
  vShape.moveTo(-0.72, beltlineY);
  vShape.lineTo(0.72, beltlineY);
  vShape.lineTo(0.72, beltlineY - 0.04);
  vShape.lineTo(0.08, 0.31);
  vShape.lineTo(-0.08, 0.31);
  vShape.lineTo(-0.72, beltlineY - 0.04);
  vShape.closePath();
  const vChevron = new THREE.Mesh(new THREE.ShapeGeometry(vShape), vChevronMat);
  vChevron.position.set(0, 0, 1.465);
  vChevron.name = "front_v_chevron";
  lowerBodyGroup.add(vChevron);
  const ventPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.24), ventMat);
  ventPlane.rotation.y = Math.PI;
  ventPlane.position.set(0, 0.42, -1.466);
  lowerBodyGroup.add(ventPlane);
  enableShadows14(lowerBodyGroup);
  tagExplode14(lowerBodyGroup, [0, 0, 0]);
  bodyTiltGroup.add(lowerBodyGroup);
  explodeParts.push(lowerBodyGroup);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  const fenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.31,
    outerRadius: 0.42,
    topFlat: 0.38,
    bottomY: -0.105,
    width: 0.145,
    segments: 3
  });
  const fL = new THREE.Mesh(fenderGeo, bodyPaint);
  fL.position.set(bodyHalfW - 0.01, wheelR, frontAxleZ);
  fendersGroup.add(fL);
  const fR = new THREE.Mesh(fenderGeo, bodyPaint);
  fR.rotation.y = Math.PI;
  fR.position.set(-(bodyHalfW - 0.01), wheelR, frontAxleZ);
  fendersGroup.add(fR);
  const rL = new THREE.Mesh(fenderGeo, bodyPaint);
  rL.position.set(bodyHalfW - 0.01, wheelR, rearAxleZ);
  fendersGroup.add(rL);
  const rR = new THREE.Mesh(fenderGeo, bodyPaint);
  rR.rotation.y = Math.PI;
  rR.position.set(-(bodyHalfW - 0.01), wheelR, rearAxleZ);
  fendersGroup.add(rR);
  enableShadows14(fendersGroup);
  tagExplode14(fendersGroup, [0, 0.14, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const upperGroup = new THREE.Group();
  upperGroup.name = "cream_upper_roof";
  const cabY0 = beltlineY - 5e-3;
  const cabY1 = 1.24;
  const cabHalfW0 = 0.72;
  const cabHalfW1 = 0.65;
  const cabFrontZ0 = 1.46;
  const cabFrontZ1 = 1.2;
  const cabRearZ0 = -1.46;
  const cabRearZ1 = -1.32;
  const upperMesh = new THREE.Mesh(
    createTaperedPrism10({
      y0: cabY0,
      y1: cabY1,
      halfW0: cabHalfW0,
      halfW1: cabHalfW1,
      zFront0: cabFrontZ0,
      zFront1: cabFrontZ1,
      zRear0: cabRearZ0,
      zRear1: cabRearZ1
    }),
    creamUpper
  );
  upperMesh.name = "upper_shell";
  upperGroup.add(upperMesh);
  const roofY1 = 1.38;
  const roofCap = new THREE.Mesh(
    createTaperedPrism10({
      y0: cabY1 - 2e-3,
      y1: roofY1,
      halfW0: cabHalfW1,
      halfW1: cabHalfW1 - 0.14,
      zFront0: cabFrontZ1,
      zFront1: cabFrontZ1 - 0.18,
      zRear0: cabRearZ1,
      zRear1: cabRearZ1 + 0.14
    }),
    creamUpper
  );
  roofCap.name = "roof_cap";
  upperGroup.add(roofCap);
  enableShadows14(upperGroup);
  tagExplode14(upperGroup, [0, 0.44, 0]);
  bodyTiltGroup.add(upperGroup);
  explodeParts.push(upperGroup);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows";
  const faceOffset = 0.011;
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabFrontZ0 - cabFrontZ1);
    const nY = (cabFrontZ0 - cabFrontZ1) / nLen;
    const nZ = (cabY1 - cabY0) / nLen;
    const tBot = 0.14;
    const tTop = 0.9;
    const outerXBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.075;
    const outerXTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.07;
    const innerX = 0.036;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tTop) + nZ * faceOffset;
    windowsGroup.add(
      new THREE.Mesh(
        createQuadGeometry([innerX, yBot, zBot], [outerXBot, yBot, zBot], [outerXTop, yTop, zTop], [innerX, yTop, zTop]),
        glass
      )
    );
    windowsGroup.add(
      new THREE.Mesh(
        createQuadGeometry([-outerXBot, yBot, zBot], [-innerX, yBot, zBot], [-innerX, yTop, zTop], [-outerXTop, yTop, zTop]),
        glass
      )
    );
  }
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabRearZ1 - cabRearZ0);
    const nY = (cabRearZ1 - cabRearZ0) / nLen;
    const nZ = -(cabY1 - cabY0) / nLen;
    const tBot = 0.18;
    const tTop = 0.88;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.12;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.11;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tTop) + nZ * faceOffset;
    const rw = new THREE.Mesh(
      createQuadGeometry([xBot, yBot, zBot], [-xBot, yBot, zBot], [-xTop, yTop, zTop], [xTop, yTop, zTop]),
      glass
    );
    rw.name = "rear_window";
    windowsGroup.add(rw);
  }
  for (const side of [1, -1]) {
    const tBot = 0.14;
    const tTop = 0.89;
    const eps = 0.011;
    const dFL = vanSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.05, eps);
    const dRL = vanSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.34, eps);
    const dRT = vanSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.34, eps);
    const dFT = vanSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.06, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(dFL, dRL, dRT, dFT) : createQuadGeometry(dRL, dFL, dFT, dRT), glass)
    );
    const rFL = vanSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.38, eps);
    const rRL = vanSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.84, eps);
    const rRT = vanSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.85, eps);
    const rFT = vanSidePoint(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.38, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(rFL, rRL, rRT, rFT) : createQuadGeometry(rRL, rFL, rFT, rRT), glass)
    );
  }
  enableShadows14(windowsGroup, false, true);
  tagExplode14(windowsGroup, [0, 0.68, 0]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  const rackGroup = new THREE.Group();
  rackGroup.name = "roof_rack_and_surfboard";
  const rackRailY = 1.49;
  const rackHalfW = 0.44;
  const rackLen = 1.38;
  const rackCenterZ = -0.06;
  const sideRailGeo = new THREE.BoxGeometry(0.044, 0.042, rackLen);
  for (const side of [1, -1]) {
    const rail = new THREE.Mesh(sideRailGeo, rackMetal);
    rail.position.set(side * rackHalfW, rackRailY, rackCenterZ);
    rackGroup.add(rail);
  }
  const crossGeo = new THREE.BoxGeometry(rackHalfW * 2 + 0.04, 0.036, 0.044);
  for (const cz of [0.36, -0.48]) {
    const bar = new THREE.Mesh(crossGeo, rackMetal);
    bar.position.set(0, rackRailY - 0.015, cz);
    rackGroup.add(bar);
  }
  const legGeo = new THREE.BoxGeometry(0.04, 0.145, 0.044);
  for (const side of [1, -1]) {
    for (const lz of [0.56, -0.68]) {
      const leg = new THREE.Mesh(legGeo, rackMetal);
      leg.position.set(side * (rackHalfW + 0.015), roofY1 + 0.055, lz);
      leg.rotation.z = side * 0.24;
      rackGroup.add(leg);
    }
  }
  const boardShape = new THREE.Shape();
  boardShape.moveTo(0, 1.12);
  boardShape.lineTo(0.22, 0.52);
  boardShape.lineTo(0.25, -0.32);
  boardShape.lineTo(0.14, -1);
  boardShape.lineTo(-0.14, -1);
  boardShape.lineTo(-0.25, -0.32);
  boardShape.lineTo(-0.22, 0.52);
  boardShape.closePath();
  const boardGeo = new THREE.ExtrudeGeometry(boardShape, {
    depth: 0.048,
    bevelEnabled: false,
    curveSegments: 1,
    steps: 1
  });
  boardGeo.rotateX(Math.PI / 2);
  boardGeo.computeVertexNormals();
  const boardGroup = new THREE.Group();
  boardGroup.name = "surfboard";
  boardGroup.position.set(0, rackRailY + 0.052, -0.02);
  const boardMesh = new THREE.Mesh(boardGeo, surfboardYellow);
  boardGroup.add(boardMesh);
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.24, 0);
  finShape.lineTo(0.21, 0.16);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, {
    depth: 0.018,
    bevelEnabled: false,
    curveSegments: 1
  });
  finGeo.translate(0, 0, -9e-3);
  finGeo.rotateY(Math.PI / 2);
  finGeo.computeVertexNormals();
  const centerFin = new THREE.Mesh(finGeo, surfboardYellow);
  centerFin.position.set(0, 0, -0.78);
  boardGroup.add(centerFin);
  for (const side of [1, -1]) {
    const sideFin = new THREE.Mesh(finGeo, surfboardYellow);
    sideFin.position.set(side * 0.135, 0, -0.62);
    sideFin.scale.setScalar(0.82);
    sideFin.rotation.z = side * -0.14;
    boardGroup.add(sideFin);
  }
  const strapGeo = new THREE.BoxGeometry(0.51, 0.058, 0.036);
  for (const sz of [0.38, -0.46]) {
    const strap = new THREE.Mesh(strapGeo, darkTrim);
    strap.position.set(0, -0.022, sz);
    boardGroup.add(strap);
  }
  rackGroup.add(boardGroup);
  enableShadows14(rackGroup);
  tagExplode14(rackGroup, [0, 0.88, 0]);
  bodyTiltGroup.add(rackGroup);
  explodeParts.push(rackGroup);
  const bumpersGroup = new THREE.Group();
  bumpersGroup.name = "bumpers_and_plates";
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.095, 0.13), bumperGray);
  frontBumper.position.set(0, 0.25, 1.48);
  bumpersGroup.add(frontBumper);
  const fetteGeo = new THREE.BoxGeometry(0.088, 0.138, 0.145);
  for (const side of [1, -1]) {
    const fette = new THREE.Mesh(fetteGeo, bumperGray);
    fette.position.set(side * 0.49, 0.258, 1.495);
    bumpersGroup.add(fette);
  }
  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.024), plateWhite);
  frontPlate.position.set(0, 0.25, 1.548);
  bumpersGroup.add(frontPlate);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.095, 0.13), bumperGray);
  rearBumper.position.set(0, 0.25, -1.495);
  bumpersGroup.add(rearBumper);
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.19, 0.024), darkTrim);
  plateFrame.position.set(0, 0.56, -1.466);
  bumpersGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.16), rearPlateMat);
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.56, -1.48);
  plateMesh.name = "rear_plate";
  bumpersGroup.add(plateMesh);
  const exhGroup = new THREE.Group();
  exhGroup.position.set(0.42, 0.175, -1.48);
  const exhPipe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.048, 0.22, 6, 1, true).rotateX(Math.PI / 2),
    pipeMetal
  );
  exhGroup.add(exhPipe);
  const exhHole = new THREE.Mesh(
    new THREE.CircleGeometry(0.045, 6).rotateY(Math.PI),
    wheelWell
  );
  exhHole.position.z = -0.111;
  exhGroup.add(exhHole);
  bumpersGroup.add(exhGroup);
  enableShadows14(bumpersGroup);
  tagExplode14(bumpersGroup, [0, -0.05, 0.44]);
  bodyTiltGroup.add(bumpersGroup);
  explodeParts.push(bumpersGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const hlBezelGeo = new THREE.CylinderGeometry(0.132, 0.142, 0.048, 8, 1, true).rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.11, 8);
  for (const side of [1, -1]) {
    const bezel = new THREE.Mesh(hlBezelGeo, bumperGray);
    bezel.position.set(side * 0.5, 0.44, 1.466);
    lightsGroup.add(bezel);
    const lens = new THREE.Mesh(hlLensGeo, headlight);
    lens.position.set(side * 0.5, 0.44, 1.494);
    lens.name = side === 1 ? "headlight_left" : "headlight_right";
    lightsGroup.add(lens);
  }
  const turnGeo = new THREE.CircleGeometry(0.042, 8);
  for (const side of [1, -1]) {
    const turn = new THREE.Mesh(turnGeo, amberMarker);
    turn.position.set(side * 0.55, 0.605, 1.468);
    lightsGroup.add(turn);
  }
  const tlBezelGeo = new THREE.BoxGeometry(0.13, 0.24, 0.026);
  const tlRedGeo = new THREE.PlaneGeometry(0.09, 0.12);
  const tlAmberGeo = new THREE.PlaneGeometry(0.09, 0.068);
  for (const side of [1, -1]) {
    const cx = side * 0.58;
    const bezel = new THREE.Mesh(tlBezelGeo, darkTrim);
    bezel.position.set(cx, 0.46, -1.466);
    lightsGroup.add(bezel);
    const redLens = new THREE.Mesh(tlRedGeo, taillight);
    redLens.rotation.y = Math.PI;
    redLens.position.set(cx, 0.495, -1.482);
    lightsGroup.add(redLens);
    const amberLens = new THREE.Mesh(tlAmberGeo, amberMarker);
    amberLens.rotation.y = Math.PI;
    amberLens.position.set(cx, 0.39, -1.482);
    lightsGroup.add(amberLens);
  }
  tagExplode14(lightsGroup, [0, 0.04, 0.56]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const trimGroup = new THREE.Group();
  trimGroup.name = "mirrors_and_handles";
  const stalkGeo = new THREE.BoxGeometry(0.11, 0.024, 0.028);
  const capGeo = new THREE.BoxGeometry(0.1, 0.072, 0.054);
  const mGlassGeo = new THREE.PlaneGeometry(0.078, 0.05);
  const handleGeo = new THREE.BoxGeometry(0.032, 0.026, 0.16);
  for (const side of [1, -1]) {
    const mirrorUnit = new THREE.Group();
    mirrorUnit.name = side === 1 ? "mirror_left" : "mirror_right";
    mirrorUnit.position.set(side * 0.715, 0.74, 1.16);
    const stalk = new THREE.Mesh(stalkGeo, bumperGray);
    stalk.position.set(side * 0.048, -0.014, 0);
    stalk.rotation.z = side * 0.32;
    mirrorUnit.add(stalk);
    const cap = new THREE.Mesh(capGeo, creamUpper);
    cap.position.set(side * 0.105, 0.022, 0);
    mirrorUnit.add(cap);
    const mGlass = new THREE.Mesh(mGlassGeo, glass);
    mGlass.rotation.y = Math.PI;
    mGlass.position.set(side * 0.105, 0.022, -0.029);
    mirrorUnit.add(mGlass);
    trimGroup.add(mirrorUnit);
    const handle = new THREE.Mesh(handleGeo, bumperGray);
    handle.position.set(side * (bodyHalfW + 0.012), 0.59, 0.12);
    trimGroup.add(handle);
  }
  enableShadows14(trimGroup);
  tagExplode14(trimGroup, [0, 0.22, 0.12]);
  bodyTiltGroup.add(trimGroup);
  explodeParts.push(trimGroup);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.74, z: frontAxleZ, width: 0.24, dish: 0.088, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.74, z: frontAxleZ, width: 0.24, dish: 0.088, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.76, z: rearAxleZ, width: 0.265, dish: 0.102, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.76, z: rearAxleZ, width: 0.265, dish: 0.102, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createSurferWheel({
      radius: wheelR,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMat,
      rimMat: rimCream,
      hubMat
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wheelGroundY, wp.z);
    tagExplode14(wheelGroup, [wp.side === "left" ? 0.56 : -0.56, 0, wp.isFront ? 0.14 : -0.14]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlight],
    taillightMaterials: [taillight],
    markerMaterials: [amberMarker],
    stats,
    setLightsEnabled: (enabled) => {
      headlight.emissiveIntensity = enabled ? 1.55 : 0.08;
      taillight.emissiveIntensity = enabled ? 1.4 : 0.1;
      amberMarker.emissiveIntensity = enabled ? 1.15 : 0.05;
    },
    setPaintColor: (hex) => {
      bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      rearPlateTex.dispose();
      ventTex.dispose();
      for (const m of allMaterials) {
        m.dispose();
      }
    }
  };
}

// src/three/models/tacoVan.ts

function enableShadows15(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode15(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function cabSidePoint2(side, halfW0, halfW1, y0, y1, zFront0, zFront1, zRear0, zRear1, tHeight, uFrontToRear, outwardOffset) {
  const y = THREE.MathUtils.lerp(y0, y1, tHeight);
  const halfW = THREE.MathUtils.lerp(halfW0, halfW1, tHeight) + outwardOffset;
  const zFront = THREE.MathUtils.lerp(zFront0, zFront1, tHeight);
  const zRear = THREE.MathUtils.lerp(zRear0, zRear1, tHeight);
  const z = THREE.MathUtils.lerp(zFront, zRear, uFrontToRear);
  return [side * halfW, y, z];
}
function createTaperedPrism11(params) {
  const { y0, zFront0, zRear0, halfW0, y1, zFront1, zRear1, halfW1 } = params;
  const v = [
    [halfW0, y0, zFront0],
    [-halfW0, y0, zFront0],
    [-halfW0, y0, zRear0],
    [halfW0, y0, zRear0],
    [halfW1, y1, zFront1],
    [-halfW1, y1, zFront1],
    [-halfW1, y1, zRear1],
    [halfW1, y1, zRear1]
  ];
  const quads = [
    [1, 0, 4, 5],
    [3, 2, 6, 7],
    [0, 3, 7, 4],
    [2, 1, 5, 6],
    [5, 4, 7, 6],
    [2, 3, 0, 1]
  ];
  const positions = [];
  const uvs = [];
  for (const [a, b, c, d] of quads) {
    const pA = v[a];
    const pB = v[b];
    const pC = v[c];
    const pD = v[d];
    positions.push(
      pA[0],
      pA[1],
      pA[2],
      pB[0],
      pB[1],
      pB[2],
      pC[0],
      pC[1],
      pC[2],
      pA[0],
      pA[1],
      pA[2],
      pC[0],
      pC[1],
      pC[2],
      pD[0],
      pD[1],
      pD[2]
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
function createGrilleTexture4(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#3a3d44";
    ctx.fillRect(0, 0, 256, 160);
    ctx.strokeStyle = "#dbd5c7";
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 146);
    const slats = 7;
    const step = 228 / (slats + 1);
    ctx.fillStyle = "#e2dccd";
    for (let i = 1; i <= slats; i += 1) {
      ctx.fillRect(Math.round(14 + i * step - 7), 12, 14, 136);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createDoubleStripeTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 256, 96);
    ctx.fillStyle = "#cf3f2e";
    ctx.fillRect(0, 8, 256, 30);
    ctx.fillRect(0, 56, 256, 30);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createAwningStripeTexture(maxAnisotropy) {
  const stripes = 7;
  const canvas = document.createElement("canvas");
  canvas.width = 280;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const w = canvas.width / stripes;
    for (let i = 0; i < stripes; i += 1) {
      ctx.fillStyle = i % 2 === 0 ? "#cf3f2e" : "#eee5ca";
      ctx.fillRect(i * w, 0, Math.ceil(w), 64);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createTacoPlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f5ebd1";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#cf3f2e";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = "#cf3f2e";
    ctx.fillRect(10, 10, 236, 30);
    ctx.fillStyle = "#fff5d8";
    ctx.font = "bold 20px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("STREET TACO", 128, 32);
    ctx.fillStyle = "#251e18";
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("TCO-11", 128, 86);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createTacoShellTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#e8c448";
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = "#c89b30";
    for (const [x, y, r] of [
      [24, 38, 4],
      [62, 22, 3.5],
      [98, 52, 4.5],
      [40, 82, 3],
      [82, 92, 4],
      [18, 106, 3],
      [108, 28, 3]
    ]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createTacoWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, hubMat } = params;
  const segs = 8;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.66;
  const rimInnerR = radius * 0.55;
  const shoulderR = radius * 0.95;
  const lipX = halfW * 0.88;
  const tirePts = [
    new THREE.Vector2(rimOuterR * 0.99, -lipX),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.68),
    new THREE.Vector2(radius, halfW * 0.68),
    new THREE.Vector2(rimOuterR, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.55 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.04),
    new THREE.Vector2(rimInnerR, lipX * 1.06),
    new THREE.Vector2(rimInnerR * 0.94, hubX)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const backDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rimInnerR * 0.96, 6).rotateY(Math.PI / 2),
    rimMat
  );
  backDisc.position.x = hubX - 5e-3;
  spinGroup.add(backDisc);
  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.054, 0.07, 0.052, 6, 1, true).rotateZ(-Math.PI / 2),
    hubMat
  );
  hubCap.position.x = hubX + 0.025;
  spinGroup.add(hubCap);
  const hubFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.054, 6).rotateY(Math.PI / 2),
    hubMat
  );
  hubFace.position.x = hubX + 0.052;
  spinGroup.add(hubFace);
  const innerCap = new THREE.Mesh(
    new THREE.CircleGeometry(rimOuterR * 0.99, 5).rotateY(-Math.PI / 2),
    tireMat
  );
  innerCap.position.x = -lipX;
  spinGroup.add(innerCap);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildTacoVan(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options?.paintHex ?? "#eba144"),
    roughness: 0.44,
    metalness: 0.05,
    flatShading: true
  });
  const creamUpper = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eae1c6"),
    roughness: 0.56,
    metalness: 0.02,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6a7dd2"),
    roughness: 0.24,
    metalness: 0.14,
    flatShading: true
  });
  const bumperGray = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#a49e94"),
    roughness: 0.54,
    metalness: 0.24,
    flatShading: true
  });
  const darkTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2c3037"),
    roughness: 0.84,
    metalness: 0.1,
    flatShading: true
  });
  const wheelWell = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#14171c"),
    roughness: 0.95,
    metalness: 0,
    flatShading: true
  });
  const pipeMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#868d96"),
    roughness: 0.34,
    metalness: 0.72,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#393c43"),
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#a8aeb8"),
    roughness: 0.36,
    metalness: 0.48,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#646b75"),
    roughness: 0.44,
    metalness: 0.52,
    flatShading: true
  });
  const plateWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#eaecf0"),
    roughness: 0.48,
    metalness: 0.05,
    flatShading: true
  });
  const cradleTan = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#b69e7d"),
    roughness: 0.72,
    metalness: 0.06,
    flatShading: true
  });
  const beefMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#70482e"),
    roughness: 0.92,
    metalness: 0,
    flatShading: true
  });
  const lettuceMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#8dc446"),
    roughness: 0.8,
    metalness: 0,
    flatShading: true
  });
  const tomatoMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#dd4335"),
    roughness: 0.55,
    metalness: 0.02,
    flatShading: true
  });
  const cheeseMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f2e6b0"),
    roughness: 0.65,
    metalness: 0,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff4d0"),
    emissive: new THREE.Color("#ffc94d"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0
  });
  const taillight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e0303e"),
    emissive: new THREE.Color("#d11b2a"),
    emissiveIntensity: 1.4,
    roughness: 0.24,
    metalness: 0.05
  });
  const amberMarker = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f58c22"),
    emissive: new THREE.Color("#ff7b12"),
    emissiveIntensity: 1.15,
    roughness: 0.28,
    metalness: 0.02
  });
  const grilleTex = createGrilleTexture4(maxAniso);
  const grilleMat = new THREE.MeshStandardMaterial({
    map: grilleTex,
    roughness: 0.42,
    metalness: 0.28,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const stripeTex = createDoubleStripeTexture(maxAniso);
  const stripeMat = new THREE.MeshStandardMaterial({
    map: stripeTex,
    transparent: true,
    alphaTest: 0.35,
    roughness: 0.5,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const awningTex = createAwningStripeTexture(maxAniso);
  const awningMat = new THREE.MeshStandardMaterial({
    map: awningTex,
    roughness: 0.62,
    metalness: 0.02,
    flatShading: true
  });
  const tacoShellTex = createTacoShellTexture(maxAniso);
  const tacoShellMat = new THREE.MeshStandardMaterial({
    map: tacoShellTex,
    roughness: 0.72,
    metalness: 0.02,
    flatShading: true
  });
  const rearPlateTex = createTacoPlateTexture(maxAniso);
  const rearPlateMat = new THREE.MeshStandardMaterial({
    map: rearPlateTex,
    roughness: 0.52,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const allMaterials = [
    bodyPaint,
    creamUpper,
    glass,
    bumperGray,
    darkTrim,
    wheelWell,
    pipeMetal,
    tireMat,
    rimMat,
    hubMat,
    plateWhite,
    cradleTan,
    beefMat,
    lettuceMat,
    tomatoMat,
    cheeseMat,
    headlight,
    taillight,
    amberMarker,
    grilleMat,
    stripeMat,
    awningMat,
    tacoShellMat,
    rearPlateMat
  ];
  const root = new THREE.Group();
  root.name = "taco_van_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelR = 0.285;
  const wheelGroundY = wheelR;
  const frontAxleZ = 0.96;
  const rearAxleZ = -0.94;
  const bodyHalfW = 0.72;
  const bodyWidth = bodyHalfW * 2;
  const beltlineY = 0.66;
  const lowerBodyGroup = new THREE.Group();
  lowerBodyGroup.name = "lower_body";
  const hullProfile = [
    [-1.42, 0.16],
    [-1.48, 0.22],
    [-1.48, beltlineY],
    [0.54, beltlineY],
    [1.43, 0.59],
    [1.5, 0.53],
    [1.5, 0.21],
    [1.44, 0.16],
    // Front wheel well cutout
    [1.3, 0.16],
    [1.26, 0.42],
    [1.13, 0.57],
    [0.96, 0.6],
    [0.79, 0.57],
    [0.66, 0.42],
    [0.62, 0.16],
    // Rocker sill
    [-0.6, 0.16],
    // Rear wheel well cutout
    [-0.64, 0.42],
    [-0.77, 0.57],
    [-0.94, 0.6],
    [-1.11, 0.57],
    [-1.24, 0.42],
    [-1.28, 0.16]
  ];
  const hullMesh = new THREE.Mesh(extrudeSideProfileX(hullProfile, bodyWidth), bodyPaint);
  hullMesh.name = "hull_shell";
  lowerBodyGroup.add(hullMesh);
  const innerCore = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.34, 2.66), wheelWell);
  innerCore.position.set(0, 0.35, 0.01);
  lowerBodyGroup.add(innerCore);
  const doorStripeGeo = new THREE.PlaneGeometry(1.22, 0.24);
  const qStripeGeo = new THREE.PlaneGeometry(0.24, 0.24);
  for (const side of [1, -1]) {
    const rotY = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    const xOut = side * (bodyHalfW + 5e-3);
    const doorStripe = new THREE.Mesh(doorStripeGeo, stripeMat);
    doorStripe.rotation.y = rotY;
    doorStripe.position.set(xOut, 0.41, 0);
    lowerBodyGroup.add(doorStripe);
    const qStripe = new THREE.Mesh(qStripeGeo, stripeMat);
    qStripe.rotation.y = rotY;
    qStripe.position.set(xOut, 0.41, -1.36);
    lowerBodyGroup.add(qStripe);
  }
  const rearStripe = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 0.24), stripeMat);
  rearStripe.rotation.y = Math.PI;
  rearStripe.position.set(0, 0.41, -1.485);
  lowerBodyGroup.add(rearStripe);
  enableShadows15(lowerBodyGroup);
  tagExplode15(lowerBodyGroup, [0, 0, 0]);
  bodyTiltGroup.add(lowerBodyGroup);
  explodeParts.push(lowerBodyGroup);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  const fenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.32,
    outerRadius: 0.43,
    topFlat: 0.39,
    bottomY: -0.105,
    width: 0.148,
    segments: 3
  });
  const fL = new THREE.Mesh(fenderGeo, bodyPaint);
  fL.position.set(bodyHalfW - 0.01, wheelR, frontAxleZ);
  fendersGroup.add(fL);
  const fR = new THREE.Mesh(fenderGeo, bodyPaint);
  fR.rotation.y = Math.PI;
  fR.position.set(-(bodyHalfW - 0.01), wheelR, frontAxleZ);
  fendersGroup.add(fR);
  const rL = new THREE.Mesh(fenderGeo, bodyPaint);
  rL.position.set(bodyHalfW - 0.01, wheelR, rearAxleZ);
  fendersGroup.add(rL);
  const rR = new THREE.Mesh(fenderGeo, bodyPaint);
  rR.rotation.y = Math.PI;
  rR.position.set(-(bodyHalfW - 0.01), wheelR, rearAxleZ);
  fendersGroup.add(rR);
  enableShadows15(fendersGroup);
  tagExplode15(fendersGroup, [0, 0.14, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const cabinGroup = new THREE.Group();
  cabinGroup.name = "cabin_greenhouse";
  const cabY0 = beltlineY - 5e-3;
  const cabY1 = 1.24;
  const cabHalfW0 = 0.7;
  const cabHalfW1 = 0.62;
  const cabFrontZ0 = 0.54;
  const cabFrontZ1 = 0.24;
  const cabRearZ0 = -1.48;
  const cabRearZ1 = -1.42;
  const cabinMesh = new THREE.Mesh(
    createTaperedPrism11({
      y0: cabY0,
      y1: cabY1,
      halfW0: cabHalfW0,
      halfW1: cabHalfW1,
      zFront0: cabFrontZ0,
      zFront1: cabFrontZ1,
      zRear0: cabRearZ0,
      zRear1: cabRearZ1
    }),
    creamUpper
  );
  cabinMesh.name = "cabin_shell";
  cabinGroup.add(cabinMesh);
  const roofTopY = 1.34;
  const roofCap = new THREE.Mesh(
    createTaperedPrism11({
      y0: cabY1 - 2e-3,
      y1: roofTopY,
      halfW0: cabHalfW1,
      halfW1: cabHalfW1 - 0.02,
      zFront0: cabFrontZ1,
      zFront1: cabFrontZ1 - 0.03,
      zRear0: cabRearZ1,
      zRear1: cabRearZ1 + 0.02
    }),
    bodyPaint
  );
  roofCap.name = "roof_cap";
  cabinGroup.add(roofCap);
  enableShadows15(cabinGroup);
  tagExplode15(cabinGroup, [0, 0.44, 0]);
  bodyTiltGroup.add(cabinGroup);
  explodeParts.push(cabinGroup);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows";
  const faceOffset = 0.011;
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabFrontZ0 - cabFrontZ1);
    const nY = (cabFrontZ0 - cabFrontZ1) / nLen;
    const nZ = (cabY1 - cabY0) / nLen;
    const tBot = 0.08;
    const tTop = 0.9;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.075;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.068;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tTop) + nZ * faceOffset;
    windowsGroup.add(
      new THREE.Mesh(
        createQuadGeometry([-xBot, yBot, zBot], [xBot, yBot, zBot], [xTop, yTop, zTop], [-xTop, yTop, zTop]),
        glass
      )
    );
  }
  for (const side of [1, -1]) {
    const tBot = 0.11;
    const tTop = 0.89;
    const eps = 0.011;
    const dFL = cabSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.04, eps);
    const dRL = cabSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.28, eps);
    const dRT = cabSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.25, eps);
    const dFT = cabSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.04, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(dFL, dRL, dRT, dFT) : createQuadGeometry(dRL, dFL, dFT, dRT), glass)
    );
    const sFL = cabSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot + 0.08, 0.34, eps);
    const sRL = cabSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot + 0.08, 0.88, eps);
    const sRT = cabSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop - 0.04, 0.89, eps);
    const sFT = cabSidePoint2(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop - 0.04, 0.32, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(sFL, sRL, sRT, sFT) : createQuadGeometry(sRL, sFL, sFT, sRT), glass)
    );
  }
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabRearZ1 - cabRearZ0);
    const nY = (cabRearZ1 - cabRearZ0) / nLen;
    const nZ = -(cabY1 - cabY0) / nLen;
    const tBot = 0.22;
    const tTop = 0.84;
    const outerXBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.14;
    const outerXTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.13;
    const innerX = 0.05;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tTop) + nZ * faceOffset;
    windowsGroup.add(
      new THREE.Mesh(
        createQuadGeometry([outerXBot, yBot, zBot], [innerX, yBot, zBot], [innerX, yTop, zTop], [outerXTop, yTop, zTop]),
        glass
      )
    );
    windowsGroup.add(
      new THREE.Mesh(
        createQuadGeometry([-innerX, yBot, zBot], [-outerXBot, yBot, zBot], [-outerXTop, yTop, zTop], [-innerX, yTop, zTop]),
        glass
      )
    );
  }
  enableShadows15(windowsGroup, false, true);
  tagExplode15(windowsGroup, [0, 0.68, 0]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  const awningGroup = new THREE.Group();
  awningGroup.name = "serving_awning";
  const awningLen = 1.06;
  const awningDepth = 0.36;
  const canopyGeo = new THREE.BoxGeometry(awningLen, 0.048, awningDepth).rotateY(Math.PI / 2);
  const canopy = new THREE.Mesh(canopyGeo, awningMat);
  canopy.position.set(0.76, 1.18, -0.78);
  canopy.rotation.z = -0.34;
  awningGroup.add(canopy);
  const valance = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.095, awningLen), awningMat);
  valance.position.set(0.925, 1.085, -0.78);
  awningGroup.add(valance);
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.048, 1.02), creamUpper);
  shelf.position.set(0.74, 0.72, -0.78);
  awningGroup.add(shelf);
  const doorSeam = new THREE.Mesh(new THREE.PlaneGeometry(0.022, 0.9), darkTrim);
  doorSeam.rotation.y = Math.PI;
  doorSeam.position.set(0, 0.78, -1.486);
  awningGroup.add(doorSeam);
  enableShadows15(awningGroup);
  tagExplode15(awningGroup, [0.42, 0.44, 0]);
  bodyTiltGroup.add(awningGroup);
  explodeParts.push(awningGroup);
  const tacoGroup = new THREE.Group();
  tacoGroup.name = "roof_taco";
  tacoGroup.position.set(0, roofTopY, -0.1);
  const standShape = new THREE.Shape();
  standShape.moveTo(-0.2, 0);
  standShape.lineTo(0.2, 0);
  standShape.lineTo(0.14, 0.14);
  standShape.lineTo(-0.14, 0.14);
  standShape.closePath();
  const standGeo = new THREE.ExtrudeGeometry(standShape, {
    depth: 0.05,
    bevelEnabled: false,
    curveSegments: 1
  });
  standGeo.translate(0, 0, -0.025);
  for (const sz of [0.3, -0.3]) {
    const stand = new THREE.Mesh(standGeo, cradleTan);
    stand.position.set(0, -5e-3, sz);
    tacoGroup.add(stand);
  }
  const tacoShellShape = new THREE.Shape();
  tacoShellShape.moveTo(-0.56, 0);
  tacoShellShape.lineTo(-0.52, 0.24);
  tacoShellShape.lineTo(-0.28, 0.46);
  tacoShellShape.lineTo(0, 0.54);
  tacoShellShape.lineTo(0.28, 0.46);
  tacoShellShape.lineTo(0.52, 0.24);
  tacoShellShape.lineTo(0.56, 0);
  tacoShellShape.closePath();
  const shellWallGeo = new THREE.ExtrudeGeometry(tacoShellShape, {
    depth: 0.044,
    bevelEnabled: false,
    curveSegments: 1
  });
  shellWallGeo.translate(0, 0, -0.022);
  shellWallGeo.rotateY(Math.PI / 2);
  shellWallGeo.computeVertexNormals();
  const shellPivotY = 0.09;
  for (const side of [1, -1]) {
    const wall = new THREE.Mesh(shellWallGeo, tacoShellMat);
    wall.position.set(side * 0.068, shellPivotY, 0);
    wall.rotation.z = side * -0.24;
    wall.name = side === 1 ? "taco_shell_left" : "taco_shell_right";
    tacoGroup.add(wall);
  }
  const foldKeel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.08, 1.12, 6).rotateX(Math.PI / 2),
    tacoShellMat
  );
  foldKeel.position.set(0, shellPivotY + 0.02, 0);
  tacoGroup.add(foldKeel);
  const beefCore = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.26, 0.98),
    beefMat
  );
  beefCore.position.set(0, shellPivotY + 0.16, 0);
  tacoGroup.add(beefCore);
  const lettuceRidge = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.14, 0.86),
    lettuceMat
  );
  lettuceRidge.position.set(0, shellPivotY + 0.36, 0);
  tacoGroup.add(lettuceRidge);
  const lettuceTop = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.1, 0.56),
    lettuceMat
  );
  lettuceTop.position.set(0, shellPivotY + 0.45, 0);
  tacoGroup.add(lettuceTop);
  const cubeGeo = new THREE.BoxGeometry(0.11, 0.09, 0.11);
  const toppings = [
    [0.04, 0.49, 0.24, tomatoMat, 0.35],
    [-0.05, 0.46, 0.06, cheeseMat, -0.25],
    [0.03, 0.52, -0.1, tomatoMat, 0.42],
    [-0.04, 0.44, -0.28, cheeseMat, 0.18],
    [0.01, 0.4, 0.4, cheeseMat, -0.4],
    [0.02, 0.39, -0.4, tomatoMat, 0.22]
  ];
  for (const [tx, ty, tz, mat, rot] of toppings) {
    const piece = new THREE.Mesh(cubeGeo, mat);
    piece.position.set(tx, shellPivotY + ty, tz);
    piece.rotation.set(rot, rot * 1.4, -rot * 0.7);
    tacoGroup.add(piece);
  }
  enableShadows15(tacoGroup);
  tagExplode15(tacoGroup, [0, 0.88, 0]);
  bodyTiltGroup.add(tacoGroup);
  explodeParts.push(tacoGroup);
  const bumpersGroup = new THREE.Group();
  bumpersGroup.name = "bumpers_and_grille";
  const grilleMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.28), grilleMat);
  grilleMesh.position.set(0, 0.425, 1.506);
  bumpersGroup.add(grilleMesh);
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.084, 0.12), bumperGray);
  frontBumper.position.set(0, 0.255, 1.525);
  bumpersGroup.add(frontBumper);
  const fetteGeo = new THREE.BoxGeometry(0.086, 0.13, 0.145);
  for (const side of [1, -1]) {
    const fette = new THREE.Mesh(fetteGeo, bumperGray);
    fette.position.set(side * 0.49, 0.262, 1.54);
    bumpersGroup.add(fette);
  }
  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.1, 0.025), plateWhite);
  frontPlate.position.set(0, 0.255, 1.59);
  bumpersGroup.add(frontPlate);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.088, 0.12), bumperGray);
  rearBumper.position.set(0, 0.25, -1.515);
  bumpersGroup.add(rearBumper);
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.19, 0.024), darkTrim);
  plateFrame.position.set(0, 0.45, -1.486);
  bumpersGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.16), rearPlateMat);
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.45, -1.5);
  plateMesh.name = "rear_plate";
  bumpersGroup.add(plateMesh);
  const exhGroup = new THREE.Group();
  exhGroup.position.set(-0.42, 0.175, -1.5);
  const exhPipe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.045, 0.048, 0.22, 6, 1, true).rotateX(Math.PI / 2),
    pipeMetal
  );
  exhGroup.add(exhPipe);
  const exhHole = new THREE.Mesh(
    new THREE.CircleGeometry(0.045, 6).rotateY(Math.PI),
    wheelWell
  );
  exhHole.position.z = -0.111;
  exhGroup.add(exhHole);
  bumpersGroup.add(exhGroup);
  enableShadows15(bumpersGroup);
  tagExplode15(bumpersGroup, [0, -0.05, 0.44]);
  bodyTiltGroup.add(bumpersGroup);
  explodeParts.push(bumpersGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const hlBezelGeo = new THREE.CylinderGeometry(0.132, 0.142, 0.048, 8, 1, true).rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.11, 8);
  for (const side of [1, -1]) {
    const bezel = new THREE.Mesh(hlBezelGeo, darkTrim);
    bezel.position.set(side * 0.5, 0.43, 1.506);
    lightsGroup.add(bezel);
    const lens = new THREE.Mesh(hlLensGeo, headlight);
    lens.position.set(side * 0.5, 0.43, 1.534);
    lens.name = side === 1 ? "headlight_left" : "headlight_right";
    lightsGroup.add(lens);
  }
  const markerGeo = new THREE.CircleGeometry(0.036, 8);
  for (const side of [1, -1]) {
    const marker = new THREE.Mesh(markerGeo, amberMarker);
    marker.rotation.y = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    marker.position.set(side * (bodyHalfW + 8e-3), 0.365, 1.445);
    lightsGroup.add(marker);
  }
  const tlBezelGeo = new THREE.BoxGeometry(0.14, 0.24, 0.026);
  const tlRedGeo = new THREE.PlaneGeometry(0.095, 0.12);
  const tlAmberGeo = new THREE.PlaneGeometry(0.095, 0.068);
  for (const side of [1, -1]) {
    const cx = side * 0.58;
    const bezel = new THREE.Mesh(tlBezelGeo, darkTrim);
    bezel.position.set(cx, 0.45, -1.486);
    lightsGroup.add(bezel);
    const redLens = new THREE.Mesh(tlRedGeo, taillight);
    redLens.rotation.y = Math.PI;
    redLens.position.set(cx, 0.485, -1.502);
    lightsGroup.add(redLens);
    const amberLens = new THREE.Mesh(tlAmberGeo, amberMarker);
    amberLens.rotation.y = Math.PI;
    amberLens.position.set(cx, 0.38, -1.502);
    lightsGroup.add(amberLens);
  }
  tagExplode15(lightsGroup, [0, 0.04, 0.58]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const trimGroup = new THREE.Group();
  trimGroup.name = "mirrors_and_handles";
  const stalkGeo = new THREE.BoxGeometry(0.12, 0.026, 0.03);
  const capGeo = new THREE.BoxGeometry(0.105, 0.072, 0.056);
  const mGlassGeo = new THREE.PlaneGeometry(0.082, 0.052);
  const handleGeo = new THREE.BoxGeometry(0.032, 0.028, 0.16);
  for (const side of [1, -1]) {
    const mirrorUnit = new THREE.Group();
    mirrorUnit.name = side === 1 ? "mirror_left" : "mirror_right";
    mirrorUnit.position.set(side * 0.695, 0.72, 0.4);
    const stalk = new THREE.Mesh(stalkGeo, bumperGray);
    stalk.position.set(side * 0.05, -0.015, 0);
    stalk.rotation.z = side * 0.34;
    mirrorUnit.add(stalk);
    const cap = new THREE.Mesh(capGeo, creamUpper);
    cap.position.set(side * 0.11, 0.022, 0);
    mirrorUnit.add(cap);
    const mGlass = new THREE.Mesh(mGlassGeo, glass);
    mGlass.rotation.y = Math.PI;
    mGlass.position.set(side * 0.11, 0.022, -0.03);
    mirrorUnit.add(mGlass);
    trimGroup.add(mirrorUnit);
    const handle = new THREE.Mesh(handleGeo, bumperGray);
    handle.position.set(side * (bodyHalfW + 0.012), 0.575, 0.02);
    trimGroup.add(handle);
  }
  enableShadows15(trimGroup);
  tagExplode15(trimGroup, [0, 0.22, 0.12]);
  bodyTiltGroup.add(trimGroup);
  explodeParts.push(trimGroup);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.75, z: frontAxleZ, width: 0.25, dish: 0.088, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.75, z: frontAxleZ, width: 0.25, dish: 0.088, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.76, z: rearAxleZ, width: 0.275, dish: 0.102, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.76, z: rearAxleZ, width: 0.275, dish: 0.102, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createTacoWheel({
      radius: wheelR,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMat,
      rimMat,
      hubMat
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wheelGroundY, wp.z);
    tagExplode15(wheelGroup, [wp.side === "left" ? 0.56 : -0.56, 0, wp.isFront ? 0.14 : -0.14]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlight],
    taillightMaterials: [taillight],
    markerMaterials: [amberMarker],
    stats,
    setLightsEnabled: (enabled) => {
      headlight.emissiveIntensity = enabled ? 1.55 : 0.08;
      taillight.emissiveIntensity = enabled ? 1.4 : 0.1;
      amberMarker.emissiveIntensity = enabled ? 1.15 : 0.05;
    },
    setPaintColor: (hex) => {
      bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      grilleTex.dispose();
      stripeTex.dispose();
      awningTex.dispose();
      tacoShellTex.dispose();
      rearPlateTex.dispose();
      for (const m of allMaterials) {
        m.dispose();
      }
    }
  };
}

// src/three/models/taxiSedan.ts

function cabinSidePoint8(side, halfW0, halfW1, y0, y1, zFront0, zFront1, zRear0, zRear1, tHeight, uFrontToRear, outwardOffset) {
  const y = THREE.MathUtils.lerp(y0, y1, tHeight);
  const halfW = THREE.MathUtils.lerp(halfW0, halfW1, tHeight) + outwardOffset;
  const zFront = THREE.MathUtils.lerp(zFront0, zFront1, tHeight);
  const zRear = THREE.MathUtils.lerp(zRear0, zRear1, tHeight);
  const z = THREE.MathUtils.lerp(zFront, zRear, uFrontToRear);
  return [side * halfW, y, z];
}
function createTaperedPrism12(params) {
  const { y0, zFront0, zRear0, halfW0, y1, zFront1, zRear1, halfW1 } = params;
  const v = [
    [halfW0, y0, zFront0],
    [-halfW0, y0, zFront0],
    [-halfW0, y0, zRear0],
    [halfW0, y0, zRear0],
    [halfW1, y1, zFront1],
    [-halfW1, y1, zFront1],
    [-halfW1, y1, zRear1],
    [halfW1, y1, zRear1]
  ];
  const quads = [
    [1, 0, 4, 5],
    [3, 2, 6, 7],
    [0, 3, 7, 4],
    [2, 1, 5, 6],
    [5, 4, 7, 6],
    [2, 3, 0, 1]
  ];
  const positions = [];
  const uvs = [];
  for (const [a, b, c, d] of quads) {
    const pA = v[a];
    const pB = v[b];
    const pC = v[c];
    const pD = v[d];
    positions.push(
      pA[0],
      pA[1],
      pA[2],
      pB[0],
      pB[1],
      pB[2],
      pC[0],
      pC[1],
      pC[2],
      pA[0],
      pA[1],
      pA[2],
      pC[0],
      pC[1],
      pC[2],
      pD[0],
      pD[1],
      pD[2]
    );
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}
function enableShadows16(obj, cast = true, receive = true) {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}
function tagExplode16(obj, offset) {
  obj.userData.basePosition = obj.position.clone();
  obj.userData.explodeOffset = new THREE.Vector3(offset[0], offset[1], offset[2]);
}
function createCheckerTexture(maxAnisotropy, cols) {
  const cell = 32;
  const rows = 2;
  const canvas = document.createElement("canvas");
  canvas.width = cols * cell;
  canvas.height = rows * cell;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? "#181b21" : "#f2f4f7";
        ctx.fillRect(c * cell, r * cell, cell, cell);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createVerticalGrilleTexture2(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#33363d";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#c8c8c4";
    ctx.lineWidth = 14;
    ctx.strokeRect(7, 7, 242, 114);
    const slats = 7;
    const innerW = 228;
    const step = innerW / (slats + 1);
    ctx.fillStyle = "#cfcfca";
    for (let i = 1; i <= slats; i++) {
      const x = Math.round(14 + i * step - 6);
      ctx.fillRect(x, 12, 12, 104);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createTaxiSignTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#fff3cf";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#e5bc68";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = "#8b6830";
    ctx.font = "bold 78px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("TAXI", 128, 67);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createTaxiPlateTexture(maxAnisotropy) {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#f2c14e";
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = "#1b1f27";
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 246, 118);
    ctx.fillStyle = "#1b1f27";
    ctx.fillRect(10, 10, 236, 30);
    ctx.fillStyle = "#f2c14e";
    ctx.font = "bold 20px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("NYC CAB", 128, 32);
    ctx.fillStyle = "#1b1f27";
    ctx.font = "bold 54px Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.fillText("TXI-06", 128, 86);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}
function createTaxiWheel(params) {
  const { radius, width, dishDepth, side, tireMat, rimMat, hubMat } = params;
  const segs = 10;
  const wheelGroup = new THREE.Group();
  wheelGroup.name = `wheel_${side}`;
  const spinGroup = new THREE.Group();
  spinGroup.name = `wheel_spin_${side}`;
  wheelGroup.add(spinGroup);
  const halfW = width / 2;
  const rimOuterR = radius * 0.66;
  const rimInnerR = radius * 0.55;
  const shoulderR = radius * 0.95;
  const lipX = halfW * 0.88;
  const tirePts = [
    new THREE.Vector2(rimOuterR * 0.99, -lipX),
    new THREE.Vector2(shoulderR, -halfW),
    new THREE.Vector2(radius, -halfW * 0.68),
    new THREE.Vector2(radius, halfW * 0.68),
    new THREE.Vector2(rimOuterR, lipX)
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, segs);
  tireGeo.rotateZ(-Math.PI / 2);
  tireGeo.computeVertexNormals();
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);
  const hubX = halfW * 0.55 - dishDepth;
  const rimPts = [
    new THREE.Vector2(rimOuterR * 1.01, lipX * 1.04),
    new THREE.Vector2(rimInnerR, lipX * 1.06),
    new THREE.Vector2(rimInnerR * 0.94, hubX)
  ];
  const rimGeo = new THREE.LatheGeometry(rimPts, segs);
  rimGeo.rotateZ(-Math.PI / 2);
  rimGeo.computeVertexNormals();
  const rimMesh = new THREE.Mesh(rimGeo, rimMat);
  rimMesh.castShadow = true;
  rimMesh.receiveShadow = true;
  spinGroup.add(rimMesh);
  const backDisc = new THREE.Mesh(
    new THREE.CircleGeometry(rimInnerR * 0.96, 8).rotateY(Math.PI / 2),
    rimMat
  );
  backDisc.position.x = hubX - 5e-3;
  spinGroup.add(backDisc);
  const hubCap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.056, 0.072, 0.054, 6, 1, true).rotateZ(-Math.PI / 2),
    hubMat
  );
  hubCap.position.x = hubX + 0.025;
  spinGroup.add(hubCap);
  const hubFace = new THREE.Mesh(
    new THREE.CircleGeometry(0.056, 6).rotateY(Math.PI / 2),
    hubMat
  );
  hubFace.position.x = hubX + 0.052;
  spinGroup.add(hubFace);
  const innerCap = new THREE.Mesh(
    new THREE.CircleGeometry(rimOuterR * 0.99, 6).rotateY(-Math.PI / 2),
    tireMat
  );
  innerCap.position.x = -lipX;
  spinGroup.add(innerCap);
  if (side === "right") {
    spinGroup.rotation.y = Math.PI;
  }
  return { wheelGroup, spinGroup };
}
function buildTaxiSedan(options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const bodyPaint = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options?.paintHex ?? "#eea544"),
    roughness: 0.44,
    metalness: 0.06,
    flatShading: true
  });
  const glass = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6a7dd2"),
    roughness: 0.25,
    metalness: 0.14,
    flatShading: true
  });
  const bumperGray = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#9a968e"),
    roughness: 0.54,
    metalness: 0.25,
    flatShading: true
  });
  const darkTrim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#343942"),
    roughness: 0.8,
    metalness: 0.16,
    flatShading: true
  });
  const wheelWell = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#14171c"),
    roughness: 0.95,
    metalness: 0,
    flatShading: true
  });
  const pipeMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#808792"),
    roughness: 0.36,
    metalness: 0.68,
    flatShading: true
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#3d4047"),
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#a4abb5"),
    roughness: 0.38,
    metalness: 0.48,
    flatShading: true
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#656c77"),
    roughness: 0.44,
    metalness: 0.52,
    flatShading: true
  });
  const chrome = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#d2d8e0"),
    roughness: 0.2,
    metalness: 0.85,
    flatShading: true
  });
  const plateWhite = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e8eaee"),
    roughness: 0.48,
    metalness: 0.05,
    flatShading: true
  });
  const headlight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff4d0"),
    emissive: new THREE.Color("#ffc94d"),
    emissiveIntensity: 1.55,
    roughness: 0.18,
    metalness: 0
  });
  const taillight = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e0303e"),
    emissive: new THREE.Color("#d11b2a"),
    emissiveIntensity: 1.4,
    roughness: 0.24,
    metalness: 0.05
  });
  const amberMarker = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f58622"),
    emissive: new THREE.Color("#ff7b12"),
    emissiveIntensity: 1.15,
    roughness: 0.28,
    metalness: 0.02
  });
  const signGlowMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#ffebc2"),
    emissive: new THREE.Color("#ffcf6e"),
    emissiveIntensity: 0.95,
    roughness: 0.3,
    metalness: 0
  });
  const checkerDoorTex = createCheckerTexture(maxAniso, 12);
  const checkerDoorMat = new THREE.MeshStandardMaterial({
    map: checkerDoorTex,
    roughness: 0.52,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const checkerRearSideTex = createCheckerTexture(maxAniso, 4);
  const checkerRearSideMat = new THREE.MeshStandardMaterial({
    map: checkerRearSideTex,
    roughness: 0.52,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const checkerBackTex = createCheckerTexture(maxAniso, 14);
  const checkerBackMat = new THREE.MeshStandardMaterial({
    map: checkerBackTex,
    roughness: 0.52,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const grilleTex = createVerticalGrilleTexture2(maxAniso);
  const grilleMat = new THREE.MeshStandardMaterial({
    map: grilleTex,
    roughness: 0.38,
    metalness: 0.42,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const taxiSignTex = createTaxiSignTexture(maxAniso);
  const taxiSignFaceMat = new THREE.MeshStandardMaterial({
    map: taxiSignTex,
    emissiveMap: taxiSignTex,
    emissive: new THREE.Color("#ffd373"),
    emissiveIntensity: 1.15,
    roughness: 0.25,
    metalness: 0
  });
  const rearPlateTex = createTaxiPlateTexture(maxAniso);
  const rearPlateMat = new THREE.MeshStandardMaterial({
    map: rearPlateTex,
    roughness: 0.52,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  const allMaterials = [
    bodyPaint,
    glass,
    bumperGray,
    darkTrim,
    wheelWell,
    pipeMetal,
    tireMat,
    rimMat,
    hubMat,
    chrome,
    plateWhite,
    headlight,
    taillight,
    amberMarker,
    signGlowMat,
    checkerDoorMat,
    checkerRearSideMat,
    checkerBackMat,
    grilleMat,
    taxiSignFaceMat,
    rearPlateMat
  ];
  const root = new THREE.Group();
  root.name = "taxi_sedan_root";
  const bodyTiltGroup = new THREE.Group();
  bodyTiltGroup.name = "body_tilt_group";
  root.add(bodyTiltGroup);
  const explodeParts = [];
  const frontWheels = [];
  const rearWheels = [];
  const allWheelSpinGroups = [];
  const wheelR = 0.285;
  const wheelGroundY = wheelR * Math.cos(Math.PI / 10);
  const frontAxleZ = 0.96;
  const rearAxleZ = -0.96;
  const bodyHalfW = 0.72;
  const bodyWidth = bodyHalfW * 2;
  const beltlineY = 0.69;
  const lowerBodyGroup = new THREE.Group();
  lowerBodyGroup.name = "lower_body";
  const hullProfile = [
    // Lower rear tail + trunk deck
    [-1.44, 0.16],
    [-1.5, 0.23],
    [-1.5, 0.66],
    [-1.44, 0.7],
    // Cabin base beltline
    [0.54, 0.7],
    // Longer classic sedan hood sloping slightly forward
    [1.42, 0.6],
    [1.5, 0.54],
    [1.5, 0.21],
    [1.44, 0.16],
    // Front wheel well cutout
    [1.3, 0.16],
    [1.26, 0.42],
    [1.13, 0.57],
    [0.96, 0.6],
    [0.79, 0.57],
    [0.66, 0.42],
    [0.62, 0.16],
    // Slammed side sill between axles
    [-0.62, 0.16],
    // Rear wheel well cutout
    [-0.66, 0.42],
    [-0.79, 0.57],
    [-0.96, 0.6],
    [-1.13, 0.57],
    [-1.26, 0.42],
    [-1.3, 0.16]
  ];
  const hullMesh = new THREE.Mesh(extrudeSideProfileX(hullProfile, bodyWidth), bodyPaint);
  hullMesh.name = "hull_shell";
  lowerBodyGroup.add(hullMesh);
  const chinSplitter = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.085, 0.16), bodyPaint);
  chinSplitter.position.set(0, 0.17, 1.54);
  lowerBodyGroup.add(chinSplitter);
  const skirtGeo = new THREE.BoxGeometry(0.11, 0.095, 1.22);
  for (const side of [1, -1]) {
    const skirt = new THREE.Mesh(skirtGeo, bodyPaint);
    skirt.position.set(side * (bodyHalfW + 0.015), 0.195, 0);
    lowerBodyGroup.add(skirt);
  }
  const innerCore = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.34, 2.66), wheelWell);
  innerCore.position.set(0, 0.35, 0);
  lowerBodyGroup.add(innerCore);
  const doorCheckerGeo = new THREE.PlaneGeometry(1.24, 0.115);
  const rearSideCheckerGeo = new THREE.PlaneGeometry(0.32, 0.115);
  for (const side of [1, -1]) {
    const rotY = side === 1 ? Math.PI / 2 : -Math.PI / 2;
    const xOut = side * (bodyHalfW + 5e-3);
    const doorStripe = new THREE.Mesh(doorCheckerGeo, checkerDoorMat);
    doorStripe.rotation.y = rotY;
    doorStripe.position.set(xOut, 0.505, 0);
    doorStripe.name = side === 1 ? "checker_door_left" : "checker_door_right";
    lowerBodyGroup.add(doorStripe);
    const rearSideStripe = new THREE.Mesh(rearSideCheckerGeo, checkerRearSideMat);
    rearSideStripe.rotation.y = rotY;
    rearSideStripe.position.set(xOut, 0.505, -1.34);
    lowerBodyGroup.add(rearSideStripe);
  }
  const backChecker = new THREE.Mesh(new THREE.PlaneGeometry(1.44, 0.115), checkerBackMat);
  backChecker.rotation.y = Math.PI;
  backChecker.position.set(0, 0.365, -1.505);
  lowerBodyGroup.add(backChecker);
  enableShadows16(lowerBodyGroup);
  tagExplode16(lowerBodyGroup, [0, 0, 0]);
  bodyTiltGroup.add(lowerBodyGroup);
  explodeParts.push(lowerBodyGroup);
  const fendersGroup = new THREE.Group();
  fendersGroup.name = "widebody_fenders";
  const fenderGeo = createWidebodyFenderGeometry({
    innerRadius: 0.32,
    outerRadius: 0.435,
    topFlat: 0.39,
    bottomY: -0.105,
    width: 0.15,
    segments: 4
  });
  const fL = new THREE.Mesh(fenderGeo, bodyPaint);
  fL.position.set(bodyHalfW - 0.01, wheelR, frontAxleZ);
  fendersGroup.add(fL);
  const fR = new THREE.Mesh(fenderGeo, bodyPaint);
  fR.rotation.y = Math.PI;
  fR.position.set(-(bodyHalfW - 0.01), wheelR, frontAxleZ);
  fendersGroup.add(fR);
  const rL = new THREE.Mesh(fenderGeo, bodyPaint);
  rL.position.set(bodyHalfW - 0.01, wheelR, rearAxleZ);
  fendersGroup.add(rL);
  const rR = new THREE.Mesh(fenderGeo, bodyPaint);
  rR.rotation.y = Math.PI;
  rR.position.set(-(bodyHalfW - 0.01), wheelR, rearAxleZ);
  fendersGroup.add(rR);
  enableShadows16(fendersGroup);
  tagExplode16(fendersGroup, [0, 0.14, 0]);
  bodyTiltGroup.add(fendersGroup);
  explodeParts.push(fendersGroup);
  const cabinGroup = new THREE.Group();
  cabinGroup.name = "cabin_greenhouse";
  const cabY0 = beltlineY - 0.01;
  const cabY1 = 1.32;
  const cabHalfW0 = 0.68;
  const cabHalfW1 = 0.56;
  const cabFrontZ0 = 0.54;
  const cabFrontZ1 = 0.24;
  const cabRearZ0 = -0.96;
  const cabRearZ1 = -0.58;
  const cabinMesh = new THREE.Mesh(
    createTaperedPrism12({
      y0: cabY0,
      y1: cabY1,
      halfW0: cabHalfW0,
      halfW1: cabHalfW1,
      zFront0: cabFrontZ0,
      zFront1: cabFrontZ1,
      zRear0: cabRearZ0,
      zRear1: cabRearZ1
    }),
    bodyPaint
  );
  cabinMesh.name = "cabin_shell";
  cabinGroup.add(cabinMesh);
  const signBase = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.036, 0.21), darkTrim);
  signBase.position.set(0, 1.335, -0.14);
  cabinGroup.add(signBase);
  const signBox = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.2, 0.16), signGlowMat);
  signBox.position.set(0, 1.445, -0.14);
  signBox.name = "taxi_sign";
  cabinGroup.add(signBox);
  const signFront = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.175), taxiSignFaceMat);
  signFront.position.set(0, 1.445, -0.058);
  signFront.name = "taxi_sign_front";
  cabinGroup.add(signFront);
  const signBack = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.175), taxiSignFaceMat);
  signBack.rotation.y = Math.PI;
  signBack.position.set(0, 1.445, -0.222);
  signBack.name = "taxi_sign_back";
  cabinGroup.add(signBack);
  enableShadows16(cabinGroup);
  tagExplode16(cabinGroup, [0, 0.5, 0]);
  bodyTiltGroup.add(cabinGroup);
  explodeParts.push(cabinGroup);
  const windowsGroup = new THREE.Group();
  windowsGroup.name = "windows";
  const faceOffset = 0.01;
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabFrontZ0 - cabFrontZ1);
    const nY = (cabFrontZ0 - cabFrontZ1) / nLen;
    const nZ = (cabY1 - cabY0) / nLen;
    const tBot = 0.09;
    const tTop = 0.89;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.075;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.07;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabFrontZ0, cabFrontZ1, tTop) + nZ * faceOffset;
    const ws = new THREE.Mesh(
      createQuadGeometry([-xBot, yBot, zBot], [xBot, yBot, zBot], [xTop, yTop, zTop], [-xTop, yTop, zTop]),
      glass
    );
    ws.name = "windshield";
    windowsGroup.add(ws);
  }
  {
    const nLen = Math.hypot(cabY1 - cabY0, cabRearZ1 - cabRearZ0);
    const nY = (cabRearZ1 - cabRearZ0) / nLen;
    const nZ = -(cabY1 - cabY0) / nLen;
    const tBot = 0.11;
    const tTop = 0.88;
    const xBot = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tBot) - 0.085;
    const xTop = THREE.MathUtils.lerp(cabHalfW0, cabHalfW1, tTop) - 0.08;
    const yBot = THREE.MathUtils.lerp(cabY0, cabY1, tBot) + nY * faceOffset;
    const zBot = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tBot) + nZ * faceOffset;
    const yTop = THREE.MathUtils.lerp(cabY0, cabY1, tTop) + nY * faceOffset;
    const zTop = THREE.MathUtils.lerp(cabRearZ0, cabRearZ1, tTop) + nZ * faceOffset;
    const rw = new THREE.Mesh(
      createQuadGeometry([xBot, yBot, zBot], [-xBot, yBot, zBot], [-xTop, yTop, zTop], [xTop, yTop, zTop]),
      glass
    );
    rw.name = "rear_window";
    windowsGroup.add(rw);
  }
  for (const side of [1, -1]) {
    const tBot = 0.1;
    const tTop = 0.88;
    const eps = 0.011;
    const dFL = cabinSidePoint8(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.08, eps);
    const dRL = cabinSidePoint8(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.49, eps);
    const dRT = cabinSidePoint8(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.56, eps);
    const dFT = cabinSidePoint8(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.12, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(dFL, dRL, dRT, dFT) : createQuadGeometry(dRL, dFL, dFT, dRT), glass)
    );
    const rFL = cabinSidePoint8(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.55, eps);
    const rRL = cabinSidePoint8(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tBot, 0.9, eps);
    const rRT = cabinSidePoint8(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.9, eps);
    const rFT = cabinSidePoint8(side, cabHalfW0, cabHalfW1, cabY0, cabY1, cabFrontZ0, cabFrontZ1, cabRearZ0, cabRearZ1, tTop, 0.65, eps);
    windowsGroup.add(
      new THREE.Mesh(side === 1 ? createQuadGeometry(rFL, rRL, rRT, rFT) : createQuadGeometry(rRL, rFL, rFT, rRT), glass)
    );
  }
  enableShadows16(windowsGroup, false, true);
  tagExplode16(windowsGroup, [0, 0.78, 0]);
  bodyTiltGroup.add(windowsGroup);
  explodeParts.push(windowsGroup);
  const aeroGroup = new THREE.Group();
  aeroGroup.name = "spoiler_and_exhaust";
  const spoiler = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.068, 0.16), darkTrim);
  spoiler.position.set(0, 0.735, -1.42);
  spoiler.rotation.x = -0.18;
  spoiler.name = "trunk_spoiler";
  aeroGroup.add(spoiler);
  const exhGroup = new THREE.Group();
  exhGroup.position.set(-0.42, 0.185, -1.52);
  const exhPipe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.056, 0.24, 7, 1, true).rotateX(Math.PI / 2),
    pipeMetal
  );
  exhGroup.add(exhPipe);
  const exhHole = new THREE.Mesh(
    new THREE.CircleGeometry(0.052, 7).rotateY(Math.PI),
    wheelWell
  );
  exhHole.position.z = -0.121;
  exhGroup.add(exhHole);
  aeroGroup.add(exhGroup);
  enableShadows16(aeroGroup);
  tagExplode16(aeroGroup, [0, 0.3, -0.52]);
  bodyTiltGroup.add(aeroGroup);
  explodeParts.push(aeroGroup);
  const bumpersGroup = new THREE.Group();
  bumpersGroup.name = "bumpers_and_grille";
  const grilleMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.25), grilleMat);
  grilleMesh.position.set(0, 0.43, 1.506);
  grilleMesh.name = "front_grille";
  bumpersGroup.add(grilleMesh);
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.088, 0.12), bumperGray);
  frontBumper.position.set(0, 0.265, 1.52);
  bumpersGroup.add(frontBumper);
  const fetteGeo = new THREE.BoxGeometry(0.085, 0.128, 0.14);
  for (const side of [1, -1]) {
    const fette = new THREE.Mesh(fetteGeo, bumperGray);
    fette.position.set(side * 0.5, 0.27, 1.535);
    bumpersGroup.add(fette);
  }
  const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.105, 0.025), plateWhite);
  frontPlate.position.set(0, 0.265, 1.585);
  bumpersGroup.add(frontPlate);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.09, 0.12), bumperGray);
  rearBumper.position.set(0, 0.26, -1.535);
  bumpersGroup.add(rearBumper);
  const plateFrame = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.19, 0.024), darkTrim);
  plateFrame.position.set(0, 0.53, -1.506);
  bumpersGroup.add(plateFrame);
  const plateMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.16), rearPlateMat);
  plateMesh.rotation.y = Math.PI;
  plateMesh.position.set(0, 0.53, -1.52);
  plateMesh.name = "rear_plate";
  bumpersGroup.add(plateMesh);
  enableShadows16(bumpersGroup);
  tagExplode16(bumpersGroup, [0, -0.05, 0.44]);
  bodyTiltGroup.add(bumpersGroup);
  explodeParts.push(bumpersGroup);
  const lightsGroup = new THREE.Group();
  lightsGroup.name = "lights";
  const hlBezelGeo = new THREE.CylinderGeometry(0.128, 0.138, 0.048, 8).rotateX(Math.PI / 2);
  const hlLensGeo = new THREE.CircleGeometry(0.106, 8);
  for (const side of [1, -1]) {
    const bezel = new THREE.Mesh(hlBezelGeo, darkTrim);
    bezel.position.set(side * 0.5, 0.435, 1.508);
    lightsGroup.add(bezel);
    const lens = new THREE.Mesh(hlLensGeo, headlight);
    lens.position.set(side * 0.5, 0.435, 1.535);
    lens.name = side === 1 ? "headlight_left" : "headlight_right";
    lightsGroup.add(lens);
  }
  const markerGeo = new THREE.BoxGeometry(0.024, 0.048, 0.062);
  for (const side of [1, -1]) {
    const m = new THREE.Mesh(markerGeo, amberMarker);
    m.position.set(side * (bodyHalfW + 6e-3), 0.43, 1.41);
    lightsGroup.add(m);
  }
  const tlBezelGeo = new THREE.BoxGeometry(0.3, 0.12, 0.026);
  const tlRedGeo = new THREE.PlaneGeometry(0.19, 0.086);
  const tlAmberGeo = new THREE.PlaneGeometry(0.072, 0.086);
  for (const side of [1, -1]) {
    const cx = side * 0.48;
    const bezel = new THREE.Mesh(tlBezelGeo, darkTrim);
    bezel.position.set(cx, 0.535, -1.506);
    lightsGroup.add(bezel);
    const redLens = new THREE.Mesh(tlRedGeo, taillight);
    redLens.rotation.y = Math.PI;
    redLens.position.set(cx - side * 0.042, 0.535, -1.522);
    lightsGroup.add(redLens);
    const amberLens = new THREE.Mesh(tlAmberGeo, amberMarker);
    amberLens.rotation.y = Math.PI;
    amberLens.position.set(cx + side * 0.095, 0.535, -1.522);
    lightsGroup.add(amberLens);
  }
  tagExplode16(lightsGroup, [0, 0.04, 0.6]);
  bodyTiltGroup.add(lightsGroup);
  explodeParts.push(lightsGroup);
  const trimGroup = new THREE.Group();
  trimGroup.name = "mirrors_and_handles";
  const stalkGeo = new THREE.BoxGeometry(0.11, 0.026, 0.032);
  const capGeo = new THREE.BoxGeometry(0.105, 0.07, 0.06);
  const mGlassGeo = new THREE.PlaneGeometry(0.082, 0.05);
  const handleGeo = new THREE.BoxGeometry(0.032, 0.028, 0.16);
  for (const side of [1, -1]) {
    const mirrorUnit = new THREE.Group();
    mirrorUnit.name = side === 1 ? "mirror_left" : "mirror_right";
    mirrorUnit.position.set(side * 0.685, 0.745, 0.39);
    const stalk = new THREE.Mesh(stalkGeo, bumperGray);
    stalk.position.set(side * 0.05, -0.015, 0);
    stalk.rotation.z = side * 0.34;
    mirrorUnit.add(stalk);
    const cap = new THREE.Mesh(capGeo, bodyPaint);
    cap.position.set(side * 0.11, 0.02, 0);
    mirrorUnit.add(cap);
    const mGlass = new THREE.Mesh(mGlassGeo, chrome);
    mGlass.rotation.y = Math.PI;
    mGlass.position.set(side * 0.11, 0.02, -0.032);
    mirrorUnit.add(mGlass);
    trimGroup.add(mirrorUnit);
    const handle = new THREE.Mesh(handleGeo, bumperGray);
    handle.position.set(side * (bodyHalfW + 0.012), 0.605, -0.1);
    trimGroup.add(handle);
  }
  enableShadows16(trimGroup);
  tagExplode16(trimGroup, [0, 0.22, 0.12]);
  bodyTiltGroup.add(trimGroup);
  explodeParts.push(trimGroup);
  const wheelPlacements = [
    { name: "wheel_fl", x: 0.75, z: frontAxleZ, width: 0.25, dish: 0.088, side: "left", isFront: true },
    { name: "wheel_fr", x: -0.75, z: frontAxleZ, width: 0.25, dish: 0.088, side: "right", isFront: true },
    { name: "wheel_rl", x: 0.77, z: rearAxleZ, width: 0.275, dish: 0.102, side: "left", isFront: false },
    { name: "wheel_rr", x: -0.77, z: rearAxleZ, width: 0.275, dish: 0.102, side: "right", isFront: false }
  ];
  for (const wp of wheelPlacements) {
    const { wheelGroup, spinGroup } = createTaxiWheel({
      radius: wheelR,
      width: wp.width,
      dishDepth: wp.dish,
      side: wp.side,
      tireMat,
      rimMat,
      hubMat
    });
    wheelGroup.name = wp.name;
    wheelGroup.position.set(wp.x, wheelGroundY, wp.z);
    tagExplode16(wheelGroup, [wp.side === "left" ? 0.56 : -0.56, 0, wp.isFront ? 0.14 : -0.14]);
    root.add(wheelGroup);
    explodeParts.push(wheelGroup);
    allWheelSpinGroups.push(spinGroup);
    if (wp.isFront) {
      frontWheels.push(wheelGroup);
    } else {
      rearWheels.push(wheelGroup);
    }
  }
  const stats = computeObjectStats(root);
  return {
    root,
    bodyTiltGroup,
    frontWheels,
    rearWheels,
    allWheelSpinGroups,
    explodeParts,
    headlightMaterials: [headlight],
    taillightMaterials: [taillight],
    markerMaterials: [amberMarker, signGlowMat],
    stats,
    setLightsEnabled: (enabled) => {
      headlight.emissiveIntensity = enabled ? 1.55 : 0.08;
      taillight.emissiveIntensity = enabled ? 1.4 : 0.1;
      amberMarker.emissiveIntensity = enabled ? 1.15 : 0.05;
      signGlowMat.emissiveIntensity = enabled ? 0.95 : 0.08;
      taxiSignFaceMat.emissiveIntensity = enabled ? 1.15 : 0.08;
    },
    setPaintColor: (hex) => {
      bodyPaint.color.set(hex);
    },
    dispose: () => {
      disposeGeometries(root);
      checkerDoorTex.dispose();
      checkerRearSideTex.dispose();
      checkerBackTex.dispose();
      grilleTex.dispose();
      taxiSignTex.dispose();
      rearPlateTex.dispose();
      for (const m of allMaterials) {
        m.dispose();
      }
    }
  };
}

// src/three/optimizer.ts

var PAD = 4;
var SOLID_INNER = 16;
var MAX_TEX_TILE = 256;
var HEAVY_UTILITY_IDS = /* @__PURE__ */ new Set([
  "short-school-bus",
  "mini-firetruck",
  "ice-cream-truck",
  "mini-ambulance",
  "mini-tractor"
]);
var _tmpVec = new THREE.Vector3();
var _vA = new THREE.Vector3();
var _vB = new THREE.Vector3();
var _vC = new THREE.Vector3();
var _e1 = new THREE.Vector3();
var _e2 = new THREE.Vector3();
var _faceNormal = new THREE.Vector3();
var _invTarget = new THREE.Matrix4();
var _relMatrix = new THREE.Matrix4();
var _tmpColor = new THREE.Color();
var _emissiveColor = new THREE.Color();
function nextPow2(value) {
  let n = 64;
  while (n < value && n < 2048) {
    n *= 2;
  }
  return n;
}
function getMatTextureSource(map) {
  if (!map || !map.image) {
    return null;
  }
  return map.image;
}
function getSourceSize(img) {
  const anyImg = img;
  const w = anyImg.naturalWidth || anyImg.width || 64;
  const h = anyImg.naturalHeight || anyImg.height || 64;
  return { w, h };
}
function packTiles(sizes) {
  const sorted = [...sizes].sort((a, b) => b.h - a.h || b.w - a.w);
  let totalArea = 0;
  let maxW = 0;
  for (const s of sorted) {
    const pw = s.w + PAD * 2;
    const ph = s.h + PAD * 2;
    totalArea += pw * ph;
    if (pw > maxW) {
      maxW = pw;
    }
  }
  let atlasW = nextPow2(Math.max(maxW, Math.ceil(Math.sqrt(totalArea))));
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const rects = /* @__PURE__ */ new Map();
    let curX = 0;
    let curY = 0;
    let shelfH = 0;
    let overflow = false;
    for (const s of sorted) {
      const pw = s.w + PAD * 2;
      const ph = s.h + PAD * 2;
      if (pw > atlasW) {
        overflow = true;
        break;
      }
      if (curX + pw > atlasW) {
        curX = 0;
        curY += shelfH;
        shelfH = 0;
      }
      rects.set(s.key, {
        padX: curX,
        padY: curY,
        padW: pw,
        padH: ph,
        x: curX + PAD,
        y: curY + PAD,
        w: s.w,
        h: s.h
      });
      curX += pw;
      if (ph > shelfH) {
        shelfH = ph;
      }
    }
    const usedH = curY + shelfH;
    const atlasH = nextPow2(usedH);
    if (!overflow && atlasH <= 2048) {
      return { width: atlasW, height: atlasH, rects };
    }
    atlasW = Math.min(2048, atlasW * 2);
  }
  const fallbackRects = /* @__PURE__ */ new Map();
  return { width: 1024, height: 1024, rects: fallbackRects };
}
function extrudeTileBorder(ctx, rect) {
  const { x, y, w, h } = rect;
  ctx.drawImage(ctx.canvas, x, y, w, 1, x, y - PAD, w, PAD);
  ctx.drawImage(ctx.canvas, x, y + h - 1, w, 1, x, y + h, w, PAD);
  ctx.drawImage(ctx.canvas, x, y - PAD, 1, h + PAD * 2, x - PAD, y - PAD, PAD, h + PAD * 2);
  ctx.drawImage(ctx.canvas, x + w - 1, y - PAD, 1, h + PAD * 2, x + w, y - PAD, PAD, h + PAD * 2);
}
function drawTextureTileToAtlas(ctx, rect, mat) {
  const map = mat.map;
  const img = getMatTextureSource(map);
  if (!map || !img) {
    return;
  }
  const { x, y, w, h } = rect;
  const rx = map.repeat ? map.repeat.x : 1;
  const ry = map.repeat ? map.repeat.y : 1;
  const tileCanvas = document.createElement("canvas");
  tileCanvas.width = w;
  tileCanvas.height = h;
  const tctx = tileCanvas.getContext("2d");
  if (!tctx) {
    return;
  }
  tctx.clearRect(0, 0, w, h);
  if (Math.abs(rx - 1) > 1e-3 || Math.abs(ry - 1) > 1e-3) {
    const srcSize = getSourceSize(img);
    const cellW = Math.max(1, w / rx);
    const cellH = Math.max(1, h / ry);
    const cols = Math.ceil(rx);
    const rows = Math.ceil(ry);
    const unitCanvas = document.createElement("canvas");
    unitCanvas.width = Math.max(1, Math.round(srcSize.w));
    unitCanvas.height = Math.max(1, Math.round(srcSize.h));
    const uctx = unitCanvas.getContext("2d");
    if (uctx) {
      uctx.drawImage(img, 0, 0, unitCanvas.width, unitCanvas.height);
      tctx.save();
      tctx.beginPath();
      tctx.rect(0, 0, w, h);
      tctx.clip();
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          tctx.drawImage(unitCanvas, c * cellW, r * cellH, cellW, cellH);
        }
      }
      tctx.restore();
    }
  } else {
    tctx.drawImage(img, 0, 0, w, h);
  }
  const cr = mat.color.r;
  const cg = mat.color.g;
  const cb = mat.color.b;
  if (Math.abs(cr - 1) > 0.01 || Math.abs(cg - 1) > 0.01 || Math.abs(cb - 1) > 0.01) {
    tctx.globalCompositeOperation = "multiply";
    tctx.fillStyle = `#${mat.color.getHexString()}`;
    tctx.fillRect(0, 0, w, h);
    tctx.globalCompositeOperation = "source-over";
  }
  ctx.clearRect(rect.padX, rect.padY, rect.padW, rect.padH);
  ctx.drawImage(tileCanvas, x, y, w, h);
  extrudeTileBorder(ctx, rect);
}
function getEmissiveLuminance(mat) {
  if (!mat.emissive || mat.emissiveIntensity <= 0.01) {
    return 0;
  }
  const lum = mat.emissive.r * 0.2126 + mat.emissive.g * 0.7152 + mat.emissive.b * 0.0722;
  return lum * mat.emissiveIntensity;
}
function isGlassMaterial(mat) {
  if (getMatTextureSource(mat.map)) {
    return false;
  }
  if (getEmissiveLuminance(mat) > 0.05) {
    return false;
  }
  const { r, g, b } = mat.color;
  const sr = Math.pow(r, 1 / 2.2);
  const sg = Math.pow(g, 1 / 2.2);
  const sb = Math.pow(b, 1 / 2.2);
  return sr >= 0.34 && sr <= 0.58 && sg >= 0.4 && sg <= 0.68 && sb >= 0.7 && sb <= 0.94 && sb - sr > 0.25 && mat.roughness <= 0.32;
}
function getMaterialAoStrength(mat, isGlass) {
  if (isGlass) {
    return 0.22;
  }
  if (getEmissiveLuminance(mat) > 0.15) {
    return 0.18;
  }
  if (getMatTextureSource(mat.map)) {
    return 0.42;
  }
  return 1;
}
function getBakedSolidHex(mat) {
  _tmpColor.copy(mat.color);
  const emLum = getEmissiveLuminance(mat);
  if (emLum > 0.02) {
    _emissiveColor.copy(mat.emissive);
    const mix = Math.min(0.45, mat.emissiveIntensity * 0.25);
    _tmpColor.lerp(_emissiveColor, mix);
  }
  return `#${_tmpColor.getHexString()}`;
}
function detectPaintMaterial(built, uniqueMaterials) {
  if (uniqueMaterials.length === 0) {
    return null;
  }
  const savedHex = uniqueMaterials.map((m) => m.color.getHex());
  const probeHex = 1309308;
  let found = null;
  try {
    built.setPaintColor(`#${probeHex.toString(16).padStart(6, "0")}`);
    for (let i = 0; i < uniqueMaterials.length; i += 1) {
      if (uniqueMaterials[i].color.getHex() !== savedHex[i]) {
        found = uniqueMaterials[i];
        break;
      }
    }
  } finally {
    for (let i = 0; i < uniqueMaterials.length; i += 1) {
      uniqueMaterials[i].color.setHex(savedHex[i]);
    }
  }
  return found;
}
function computeBodyVertexAo(v, normalY, minY, maxY, wheels) {
  const heightSpan = Math.max(0.4, maxY - minY);
  const hNorm = THREE.MathUtils.clamp((v.y - minY) / heightSpan, 0, 1);
  let shade = THREE.MathUtils.lerp(0.74, 1.04, Math.pow(hNorm, 0.72));
  if (normalY < -0.25) {
    shade *= 0.76;
  } else if (normalY < 0.15) {
    shade *= 0.96;
  } else if (normalY > 0.65) {
    shade *= 1.03;
  }
  for (let i = 0; i < wheels.length; i += 1) {
    const w = wheels[i];
    const dy = v.y - w.y;
    const dz = v.z - w.z;
    const distYZ = Math.hypot(dy, dz);
    const dx = Math.abs(v.x - w.x);
    if (distYZ < w.radius * 1.45 && dx < 0.36 && v.y < w.y + w.radius * 1.35) {
      const radialFalloff = 1 - THREE.MathUtils.clamp((distYZ - w.radius * 0.72) / (w.radius * 0.73), 0, 1);
      const sideFalloff = 1 - THREE.MathUtils.clamp(dx / 0.36, 0, 1);
      const cavity = radialFalloff * sideFalloff;
      shade *= 1 - cavity * 0.3;
    }
  }
  return THREE.MathUtils.clamp(shade, 0.56, 1.05);
}
function computeWheelVertexAo(v, outerSign, radius) {
  const rNorm = THREE.MathUtils.clamp(Math.hypot(v.y, v.z) / Math.max(0.1, radius), 0, 1);
  const depthFromOuter = outerSign * v.x;
  let shade = 0.98;
  if (depthFromOuter < -0.02) {
    shade *= 0.62;
  } else if (rNorm < 0.62) {
    shade *= THREE.MathUtils.lerp(0.72, 1, rNorm / 0.62);
  }
  return THREE.MathUtils.clamp(shade, 0.56, 1.04);
}
function mergeBucketMeshes(bucketRoot, meshes, tileMap, atlasW, atlasH, aoConfig) {
  bucketRoot.updateMatrixWorld(true);
  _invTarget.copy(bucketRoot.matrixWorld).invert();
  let minY = Infinity;
  let maxY = -Infinity;
  if (aoConfig.mode === "body") {
    for (const mesh of meshes) {
      const posAttr = mesh.geometry?.getAttribute("position");
      if (!posAttr) {
        continue;
      }
      _relMatrix.multiplyMatrices(_invTarget, mesh.matrixWorld);
      for (let i = 0; i < posAttr.count; i += 1) {
        _tmpVec.fromBufferAttribute(posAttr, i).applyMatrix4(_relMatrix);
        if (_tmpVec.y < minY) minY = _tmpVec.y;
        if (_tmpVec.y > maxY) maxY = _tmpVec.y;
      }
    }
    if (!Number.isFinite(minY)) {
      minY = 0;
      maxY = 1.5;
    }
  }
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  for (const mesh of meshes) {
    const rawMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const tile = tileMap.get(rawMat);
    if (!tile) {
      continue;
    }
    const srcGeo = mesh.geometry;
    if (!srcGeo) {
      continue;
    }
    const nonIndexed = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
    const posAttr = nonIndexed.getAttribute("position");
    if (!posAttr || posAttr.count < 3) {
      nonIndexed.dispose();
      continue;
    }
    const uvAttr = nonIndexed.getAttribute("uv");
    _relMatrix.multiplyMatrices(_invTarget, mesh.matrixWorld);
    const flippedWinding = _relMatrix.determinant() < 0;
    const isDoubleSide = rawMat.side === THREE.DoubleSide;
    const layer = rawMat instanceof THREE.Material && rawMat.polygonOffset ? Math.max(1, Math.min(4, Math.abs(rawMat.polygonOffsetFactor || 1))) : 0;
    const nudge = layer * 3e-3;
    const { x, y, w, h } = tile.rect;
    const uMin = x / atlasW;
    const uMax = (x + w) / atlasW;
    const vMax = 1 - y / atlasH;
    const vMin = 1 - (y + h) / atlasH;
    const uCenter = (uMin + uMax) * 0.5;
    const vCenter = (vMin + vMax) * 0.5;
    const cosCrease = Math.cos(
      THREE.MathUtils.degToRad(aoConfig.mode === "wheel" ? 56 : 47)
    );
    const allowSmooth = !tile.isGlass;
    const posKey = (x2, y2, z, dir) => `${dir}|${Math.round(x2 * 2e3)}|${Math.round(y2 * 2e3)}|${Math.round(z * 2e3)}`;
    const meshTris = [];
    const vertBuckets = allowSmooth ? /* @__PURE__ */ new Map() : null;
    const addToBucket = (key, tri) => {
      if (!vertBuckets) return;
      let list = vertBuckets.get(key);
      if (!list) {
        list = [];
        vertBuckets.set(key, list);
      }
      list.push(tri);
    };
    const triCount = Math.floor(posAttr.count / 3);
    for (let t = 0; t < triCount; t += 1) {
      const i0 = t * 3;
      const i1 = flippedWinding ? t * 3 + 2 : t * 3 + 1;
      const i2 = flippedWinding ? t * 3 + 1 : t * 3 + 2;
      _vA.fromBufferAttribute(posAttr, i0).applyMatrix4(_relMatrix);
      _vB.fromBufferAttribute(posAttr, i1).applyMatrix4(_relMatrix);
      _vC.fromBufferAttribute(posAttr, i2).applyMatrix4(_relMatrix);
      _e1.subVectors(_vB, _vA);
      _e2.subVectors(_vC, _vA);
      _faceNormal.crossVectors(_e1, _e2);
      const nLen = _faceNormal.length();
      if (nLen < 1e-8) {
        continue;
      }
      const anx = _faceNormal.x;
      const any = _faceNormal.y;
      const anz = _faceNormal.z;
      _faceNormal.divideScalar(nLen);
      if (nudge > 0) {
        _tmpVec.copy(_faceNormal).multiplyScalar(nudge);
        _vA.add(_tmpVec);
        _vB.add(_tmpVec);
        _vC.add(_tmpVec);
      }
      const getUv = (attrIdx) => {
        if (tile.isSolid || !uvAttr) {
          return [uCenter, vCenter];
        }
        const u = THREE.MathUtils.clamp(uvAttr.getX(attrIdx), 0, 1);
        const vv = THREE.MathUtils.clamp(uvAttr.getY(attrIdx), 0, 1);
        return [uMin + u * (uMax - uMin), vMin + vv * (vMax - vMin)];
      };
      const [ua0, va0] = getUv(i0);
      const [ub0, vb0] = getUv(i1);
      const [uc0, vc0] = getUv(i2);
      const frontTri = {
        ax: _vA.x,
        ay: _vA.y,
        az: _vA.z,
        ua: ua0,
        va: va0,
        bx: _vB.x,
        by: _vB.y,
        bz: _vB.z,
        ub: ub0,
        vb: vb0,
        cx: _vC.x,
        cy: _vC.y,
        cz: _vC.z,
        uc: uc0,
        vc: vc0,
        nx: _faceNormal.x,
        ny: _faceNormal.y,
        nz: _faceNormal.z,
        anx,
        any,
        anz,
        normalDir: 1,
        kA: allowSmooth ? posKey(_vA.x, _vA.y, _vA.z, 1) : "",
        kB: allowSmooth ? posKey(_vB.x, _vB.y, _vB.z, 1) : "",
        kC: allowSmooth ? posKey(_vC.x, _vC.y, _vC.z, 1) : ""
      };
      meshTris.push(frontTri);
      if (allowSmooth) {
        addToBucket(frontTri.kA, frontTri);
        addToBucket(frontTri.kB, frontTri);
        addToBucket(frontTri.kC, frontTri);
      }
      if (isDoubleSide) {
        const backTri = {
          ax: _vA.x,
          ay: _vA.y,
          az: _vA.z,
          ua: ua0,
          va: va0,
          bx: _vC.x,
          by: _vC.y,
          bz: _vC.z,
          ub: uc0,
          vb: vc0,
          cx: _vB.x,
          cy: _vB.y,
          cz: _vB.z,
          uc: ub0,
          vc: vb0,
          nx: -_faceNormal.x,
          ny: -_faceNormal.y,
          nz: -_faceNormal.z,
          anx: -anx,
          any: -any,
          anz: -anz,
          normalDir: -1,
          kA: allowSmooth ? posKey(_vA.x, _vA.y, _vA.z, -1) : "",
          kB: allowSmooth ? posKey(_vC.x, _vC.y, _vC.z, -1) : "",
          kC: allowSmooth ? posKey(_vB.x, _vB.y, _vB.z, -1) : ""
        };
        meshTris.push(backTri);
        if (allowSmooth) {
          addToBucket(backTri.kA, backTri);
          addToBucket(backTri.kB, backTri);
          addToBucket(backTri.kC, backTri);
        }
      }
    }
    const emitVertex = (x2, y2, z, u, v, tri, key) => {
      positions.push(x2, y2, z);
      let snx = tri.nx;
      let sny = tri.ny;
      let snz = tri.nz;
      if (vertBuckets && key) {
        const neighbors = vertBuckets.get(key);
        if (neighbors && neighbors.length > 1) {
          let sx = 0;
          let sy = 0;
          let sz = 0;
          for (let j = 0; j < neighbors.length; j += 1) {
            const nb = neighbors[j];
            const dot = tri.nx * nb.nx + tri.ny * nb.ny + tri.nz * nb.nz;
            if (dot >= cosCrease) {
              sx += nb.anx;
              sy += nb.any;
              sz += nb.anz;
            }
          }
          const slen = Math.hypot(sx, sy, sz);
          if (slen > 1e-8) {
            snx = sx / slen;
            sny = sy / slen;
            snz = sz / slen;
          }
        }
      }
      normals.push(snx, sny, snz);
      _tmpVec.set(x2, y2, z);
      const rawAo = aoConfig.mode === "body" ? computeBodyVertexAo(_tmpVec, sny, minY, maxY, aoConfig.wheels) : computeWheelVertexAo(_tmpVec, aoConfig.outerSign, aoConfig.radius);
      const finalAo = THREE.MathUtils.lerp(1, rawAo, tile.aoStrength);
      const coolShift = Math.max(0, 1 - finalAo) * 0.08;
      colors.push(
        THREE.MathUtils.clamp(finalAo - coolShift * 0.45, 0.52, 1),
        THREE.MathUtils.clamp(finalAo - coolShift * 0.12, 0.52, 1),
        THREE.MathUtils.clamp(finalAo + coolShift * 0.28, 0.52, 1)
      );
      uvs.push(u, v);
    };
    for (let i = 0; i < meshTris.length; i += 1) {
      const tr = meshTris[i];
      emitVertex(tr.ax, tr.ay, tr.az, tr.ua, tr.va, tr, tr.kA);
      emitVertex(tr.bx, tr.by, tr.bz, tr.ub, tr.vb, tr, tr.kB);
      emitVertex(tr.cx, tr.cy, tr.cz, tr.uc, tr.vc, tr, tr.kC);
    }
    nonIndexed.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  merged.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  merged.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  merged.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}
function optimizeVehicle(built, options) {
  const maxAniso = options?.maxAnisotropy ?? 4;
  const isHeavyUtility = options?.vehicleId ? HEAVY_UTILITY_IDS.has(options.vehicleId) : false;
  built.root.updateMatrixWorld(true);
  const originalStats = computeObjectStats(built.root);
  const wheelSpinSet = new Set(built.allWheelSpinGroups);
  const wheelInfos = [];
  const wheelRadiusBySpin = /* @__PURE__ */ new Map();
  const wheelHalfWBySpin = /* @__PURE__ */ new Map();
  const tmpBox = new THREE.Box3();
  const tmpSize = new THREE.Vector3();
  const tmpCenter = new THREE.Vector3();
  for (const wg of [...built.frontWheels, ...built.rearWheels]) {
    tmpBox.setFromObject(wg);
    tmpBox.getSize(tmpSize);
    tmpBox.getCenter(tmpCenter);
    const radius = Math.max(0.2, Math.max(tmpSize.y, tmpSize.z) * 0.5);
    wheelInfos.push({
      x: wg.position.x,
      y: wg.position.y,
      z: wg.position.z,
      radius
    });
    for (const child of wg.children) {
      if (wheelSpinSet.has(child)) {
        wheelRadiusBySpin.set(child, radius);
        wheelHalfWBySpin.set(child, tmpSize.x * 0.5);
      }
    }
  }
  const bodyMeshes = [];
  const wheelMeshes = /* @__PURE__ */ new Map();
  for (const sg of built.allWheelSpinGroups) {
    wheelMeshes.set(sg, []);
  }
  const uniqueMaterials = [];
  const matSeen = /* @__PURE__ */ new Set();
  built.root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) {
      return;
    }
    const rawMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    if (rawMat instanceof THREE.MeshStandardMaterial && !matSeen.has(rawMat)) {
      matSeen.add(rawMat);
      uniqueMaterials.push(rawMat);
    }
    let parent = obj;
    let matchedWheel = null;
    while (parent && parent !== built.root) {
      if (wheelSpinSet.has(parent)) {
        matchedWheel = parent;
        break;
      }
      parent = parent.parent;
    }
    if (matchedWheel) {
      wheelMeshes.get(matchedWheel)?.push(obj);
    } else {
      bodyMeshes.push(obj);
    }
  });
  const originalMaterialCount = uniqueMaterials.length;
  const paintMaterial = detectPaintMaterial(built, uniqueMaterials);
  const tileRequests = [];
  const matKeyMap = /* @__PURE__ */ new Map();
  const matGlassMap = /* @__PURE__ */ new Map();
  let hasAlphaCutout = false;
  uniqueMaterials.forEach((mat, idx) => {
    const key = `m_${idx}`;
    matKeyMap.set(mat, key);
    const img = getMatTextureSource(mat.map);
    const isGlass = isGlassMaterial(mat);
    matGlassMap.set(mat, isGlass);
    if (img) {
      const src = getSourceSize(img);
      const rx = mat.map?.repeat?.x ?? 1;
      const ry = mat.map?.repeat?.y ?? 1;
      const targetW = Math.min(MAX_TEX_TILE, Math.max(32, Math.round(src.w * Math.min(2, rx))));
      const targetH = Math.min(MAX_TEX_TILE, Math.max(32, Math.round(src.h * Math.min(2, ry))));
      tileRequests.push({ key, w: targetW, h: targetH });
      if (mat.alphaTest > 0 || mat.transparent) {
        hasAlphaCutout = true;
      }
    } else {
      tileRequests.push({ key, w: SOLID_INNER, h: SOLID_INNER });
    }
  });
  const packed = packTiles(tileRequests);
  const albedoCanvas = document.createElement("canvas");
  albedoCanvas.width = packed.width;
  albedoCanvas.height = packed.height;
  const albedoCtx = albedoCanvas.getContext("2d");
  const mrCanvas = document.createElement("canvas");
  mrCanvas.width = packed.width;
  mrCanvas.height = packed.height;
  const mrCtx = mrCanvas.getContext("2d");
  if (albedoCtx && mrCtx) {
    albedoCtx.clearRect(0, 0, packed.width, packed.height);
    mrCtx.fillStyle = "rgb(255, 128, 25)";
    mrCtx.fillRect(0, 0, packed.width, packed.height);
  }
  const tileInfoMap = /* @__PURE__ */ new Map();
  let paintRect = null;
  for (const mat of uniqueMaterials) {
    const key = matKeyMap.get(mat);
    if (!key) {
      continue;
    }
    const rect = packed.rects.get(key);
    if (!rect) {
      continue;
    }
    const isSolid = !getMatTextureSource(mat.map);
    const isPaint = mat === paintMaterial;
    const isGlass = Boolean(matGlassMap.get(mat));
    const isAlphaCutout = !isSolid && (mat.alphaTest > 0 || mat.transparent);
    let roughness = THREE.MathUtils.clamp(mat.roughness ?? 0.5, 0, 1);
    let metalness = THREE.MathUtils.clamp(mat.metalness ?? 0, 0, 1);
    if (isGlass) {
      roughness = 0.14;
      metalness = 0.28;
    } else if (metalness > 0.55) {
      roughness = Math.min(roughness, 0.22);
      metalness = Math.max(metalness, 0.78);
    } else if (roughness > 0.85 && metalness < 0.1) {
      roughness = 0.92;
      metalness = 0.02;
    }
    const rx = mat.map?.repeat?.x ?? 1;
    const ry = mat.map?.repeat?.y ?? 1;
    if (isPaint) {
      paintRect = rect;
    }
    if (albedoCtx) {
      if (isSolid) {
        const hex = getBakedSolidHex(mat);
        albedoCtx.fillStyle = hex;
        albedoCtx.fillRect(rect.padX, rect.padY, rect.padW, rect.padH);
      } else {
        drawTextureTileToAtlas(albedoCtx, rect, mat);
      }
    }
    if (mrCtx) {
      const g = Math.round(roughness * 255);
      const b = Math.round(metalness * 255);
      mrCtx.fillStyle = `rgb(255, ${g}, ${b})`;
      mrCtx.fillRect(rect.padX, rect.padY, rect.padW, rect.padH);
    }
    tileInfoMap.set(mat, {
      rect,
      isSolid,
      isPaint,
      isGlass,
      isAlphaCutout,
      aoStrength: getMaterialAoStrength(mat, isGlass),
      roughness,
      metalness,
      sourceMat: mat,
      repeatX: rx,
      repeatY: ry
    });
  }
  const albedoTex = new THREE.CanvasTexture(albedoCanvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.anisotropy = maxAniso;
  albedoTex.flipY = true;
  albedoTex.wrapS = THREE.ClampToEdgeWrapping;
  albedoTex.wrapT = THREE.ClampToEdgeWrapping;
  albedoTex.needsUpdate = true;
  const mrTex = new THREE.CanvasTexture(mrCanvas);
  mrTex.colorSpace = THREE.NoColorSpace;
  mrTex.anisotropy = 1;
  mrTex.flipY = true;
  mrTex.wrapS = THREE.ClampToEdgeWrapping;
  mrTex.wrapT = THREE.ClampToEdgeWrapping;
  mrTex.needsUpdate = true;
  const sharedMaterial = new THREE.MeshStandardMaterial({
    color: 16777215,
    map: albedoTex,
    roughnessMap: mrTex,
    metalnessMap: mrTex,
    roughness: 1,
    metalness: 1,
    vertexColors: true,
    flatShading: false,
    alphaTest: hasAlphaCutout ? 0.25 : 0,
    side: THREE.FrontSide
  });
  const bodyMergedGeo = mergeBucketMeshes(
    built.bodyTiltGroup,
    bodyMeshes,
    tileInfoMap,
    packed.width,
    packed.height,
    { mode: "body", wheels: wheelInfos }
  );
  const wheelMergedGeos = /* @__PURE__ */ new Map();
  for (const [spinGroup, meshes] of wheelMeshes.entries()) {
    if (meshes.length > 0) {
      const parentWheel = spinGroup.parent;
      const isLeft = parentWheel ? parentWheel.position.x >= 0 : true;
      const outerSign = isLeft ? 1 : -1;
      const radius = wheelRadiusBySpin.get(spinGroup) ?? 0.3;
      wheelMergedGeos.set(
        spinGroup,
        mergeBucketMeshes(
          spinGroup,
          meshes,
          tileInfoMap,
          packed.width,
          packed.height,
          { mode: "wheel", outerSign, radius }
        )
      );
    }
  }
  const oldDispose = built.dispose;
  oldDispose();
  built.bodyTiltGroup.clear();
  const bodyMesh = new THREE.Mesh(bodyMergedGeo, sharedMaterial);
  bodyMesh.name = `${built.root.name}_body`;
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  built.bodyTiltGroup.add(bodyMesh);
  const allMergedGeos = [bodyMergedGeo];
  for (const [spinGroup, geo] of wheelMergedGeos.entries()) {
    spinGroup.clear();
    const wMesh = new THREE.Mesh(geo, sharedMaterial);
    wMesh.name = `${spinGroup.name}_mesh`;
    wMesh.castShadow = true;
    wMesh.receiveShadow = true;
    spinGroup.add(wMesh);
    allMergedGeos.push(geo);
  }
  const frontCamber = THREE.MathUtils.degToRad(isHeavyUtility ? 2.6 : 5.5);
  const rearCamber = THREE.MathUtils.degToRad(isHeavyUtility ? 1.2 : 3);
  const applyWheelCamber = (wg, camberRad) => {
    const sideSign = wg.position.x >= 0 ? 1 : -1;
    wg.rotation.order = "ZXY";
    wg.rotation.z = sideSign * camberRad;
    let halfW = 0.13;
    for (const child of wg.children) {
      const found = wheelHalfWBySpin.get(child);
      if (found) {
        halfW = found;
        break;
      }
    }
    wg.position.y += Math.abs(Math.sin(camberRad)) * (halfW * 0.65);
    if (!isHeavyUtility) {
      wg.position.x += sideSign * 0.012;
    }
    wg.userData.basePosition = wg.position.clone();
  };
  for (const fw of built.frontWheels) {
    applyWheelCamber(fw, frontCamber);
  }
  for (const rw of built.rearWheels) {
    applyWheelCamber(rw, rearCamber);
  }
  const wheelSet = /* @__PURE__ */ new Set([
    ...built.frontWheels,
    ...built.rearWheels
  ]);
  const optimizedExplodeParts = [];
  for (const part of built.explodeParts) {
    if (wheelSet.has(part)) {
      optimizedExplodeParts.push(part);
    }
  }
  const finalStats = computeObjectStats(built.root);
  finalStats.materials = 1;
  finalStats.drawParts = finalStats.meshes;
  finalStats.originalMeshes = originalStats.meshes;
  finalStats.originalMaterials = originalMaterialCount;
  return {
    root: built.root,
    bodyTiltGroup: built.bodyTiltGroup,
    frontWheels: built.frontWheels,
    rearWheels: built.rearWheels,
    allWheelSpinGroups: built.allWheelSpinGroups,
    explodeParts: optimizedExplodeParts,
    headlightMaterials: [],
    taillightMaterials: [],
    markerMaterials: [],
    stats: finalStats,
    setLightsEnabled: () => {
    },
    setPaintColor: (hex) => {
      if (!albedoCtx || !paintRect) {
        return;
      }
      albedoCtx.fillStyle = hex;
      albedoCtx.fillRect(
        paintRect.padX,
        paintRect.padY,
        paintRect.padW,
        paintRect.padH
      );
      albedoTex.needsUpdate = true;
    },
    dispose: () => {
      for (const geo of allMergedGeos) {
        geo.dispose();
      }
      albedoTex.dispose();
      mrTex.dispose();
      sharedMaterial.dispose();
    }
  };
}

// src/three/registry.ts
var VEHICLE_MODEL_REGISTRY = {
  "compact-hatch": {
    builder: buildCompactHatch,
    defaultPaintHex: "#3ba4e6"
  },
  "micro-kei": {
    builder: buildMicroKei,
    defaultPaintHex: "#8cc248"
  },
  "beach-buggy": {
    builder: buildBeachBuggy,
    defaultPaintHex: "#35c4b8"
  },
  "street-kart": {
    builder: buildStreetKart,
    defaultPaintHex: "#f28c38"
  },
  "rally-coupe": {
    builder: buildRallyCoupe,
    defaultPaintHex: "#eaecef"
  },
  "taxi-sedan": {
    builder: buildTaxiSedan,
    defaultPaintHex: "#eea544"
  },
  "police-sedan": {
    builder: buildPoliceSedan,
    defaultPaintHex: "#383d46"
  },
  "pink-lowrider": {
    builder: buildPinkLowrider,
    defaultPaintHex: "#e85f9d"
  },
  "pizza-pickup": {
    builder: buildPizzaPickup,
    defaultPaintHex: "#df4d36"
  },
  "surfer-van": {
    builder: buildSurferVan,
    defaultPaintHex: "#3b849b"
  },
  "taco-van": {
    builder: buildTacoVan,
    defaultPaintHex: "#eba144"
  },
  "short-school-bus": {
    builder: buildShortSchoolBus,
    defaultPaintHex: "#f2c138"
  },
  "mini-firetruck": {
    builder: buildMiniFiretruck,
    defaultPaintHex: "#cf2438"
  },
  "ice-cream-truck": {
    builder: buildIceCreamTruck,
    defaultPaintHex: "#8fe0c6"
  },
  "mini-ambulance": {
    builder: buildMiniAmbulance,
    defaultPaintHex: "#edf0f4"
  },
  "mini-tractor": {
    builder: buildMiniTractor,
    defaultPaintHex: "#f0bd32"
  }
};
function get3DModelBuilder(vehicleId) {
  const rawBuilder = VEHICLE_MODEL_REGISTRY[vehicleId]?.builder;
  if (!rawBuilder) {
    return null;
  }
  return (options) => optimizeVehicle(rawBuilder(options), {
    maxAnisotropy: options?.maxAnisotropy,
    vehicleId
  });
}
function get3DDefaultPaint(vehicleId) {
  return VEHICLE_MODEL_REGISTRY[vehicleId]?.defaultPaintHex ?? "#3ba4e6";
}
function getReady3DModelIds() {
  return Object.keys(VEHICLE_MODEL_REGISTRY);
}
export { VEHICLE_MODEL_REGISTRY, get3DModelBuilder, get3DDefaultPaint, getReady3DModelIds, optimizeVehicle };
