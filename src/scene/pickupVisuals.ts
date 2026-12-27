import * as THREE from 'three';
import { BOLT_MAX_CHARGES, POWER_UPS, PowerUpType, POWER_UP_ORDER } from './raceSystem';

function drawPowerUpVectorIcon(
  ctx: CanvasRenderingContext2D,
  type: PowerUpType,
  hex: string,
  accentHex: string
): void {
  ctx.fillStyle = hex;
  ctx.strokeStyle = hex;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (type) {
    case 'nitro': {
      ctx.beginPath();
      ctx.moveTo(0, -40);
      ctx.lineTo(34, 2);
      ctx.lineTo(18, 2);
      ctx.lineTo(0, -20);
      ctx.lineTo(-18, 2);
      ctx.lineTo(-34, 2);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = accentHex;
      ctx.beginPath();
      ctx.moveTo(0, -8);
      ctx.lineTo(30, 32);
      ctx.lineTo(14, 32);
      ctx.lineTo(0, 12);
      ctx.lineTo(-14, 32);
      ctx.lineTo(-30, 32);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'shunt': {
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, Math.PI * 2);
      ctx.stroke();
      for (const a of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 20, Math.sin(a) * 20);
        ctx.lineTo(Math.cos(a) * 44, Math.sin(a) * 44);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'bolt': {
      ctx.beginPath();
      ctx.moveTo(10, -44);
      ctx.lineTo(-26, 6);
      ctx.lineTo(-2, 6);
      ctx.lineTo(-12, 44);
      ctx.lineTo(28, -8);
      ctx.lineTo(4, -8);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = accentHex;
      ctx.stroke();
      break;
    }
    case 'barge': {
      ctx.fillStyle = accentHex;
      ctx.beginPath();
      ctx.arc(0, 0, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(0, 0, 28, -0.8, 0.8);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 28, Math.PI - 0.8, Math.PI + 0.8);
      ctx.stroke();
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.arc(0, 0, 42, -0.95, 0.95);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 42, Math.PI - 0.95, Math.PI + 0.95);
      ctx.stroke();
      break;
    }
    case 'mine': {
      ctx.beginPath();
      ctx.arc(0, 2, 24, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 18, 2 + Math.sin(a) * 18);
        ctx.lineTo(Math.cos(a) * 40, 2 + Math.sin(a) * 40);
        ctx.lineWidth = 9;
        ctx.stroke();
      }
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(0, 2, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(0, 2, 5.5, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'shield': {
      ctx.beginPath();
      ctx.moveTo(0, -40);
      ctx.lineTo(34, -24);
      ctx.lineTo(30, 8);
      ctx.quadraticCurveTo(22, 30, 0, 42);
      ctx.quadraticCurveTo(-22, 30, -30, 8);
      ctx.lineTo(-34, -24);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = accentHex;
      ctx.beginPath();
      ctx.moveTo(0, -32);
      ctx.lineTo(-26, -19);
      ctx.lineTo(-22, 6);
      ctx.quadraticCurveTo(-16, 22, 0, 32);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'repair': {
      ctx.fillRect(-13, -38, 26, 76);
      ctx.fillRect(-38, -13, 76, 26);
      ctx.fillStyle = accentHex;
      ctx.fillRect(-7, -30, 14, 60);
      ctx.fillRect(-30, -7, 60, 14);
      break;
    }
    case 'shock': {
      ctx.lineWidth = 7.5;
      for (const rad of [20, 34]) {
        ctx.beginPath();
        ctx.arc(0, -6, rad, -0.75, 0.75);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, -6, rad, Math.PI - 0.75, Math.PI + 0.75);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, -6, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(-14, 38);
      ctx.lineTo(0, 6);
      ctx.lineTo(14, 38);
      ctx.closePath();
      ctx.fillStyle = hex;
      ctx.fill();
      break;
    }
  }
}

/**
 * Draws a crystal-clear, high-contrast 256x256 Blur-style power-up medallion texture.
 * Always rendered on a billboard Sprite facing the driver so every item is 100% legible at 250+ km/h.
 */
function createPickupBadgeTexture(type: PowerUpType): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const meta = POWER_UPS[type];
  const cx = size / 2;
  const cy = 104;
  const r = 74;

  ctx.clearRect(0, 0, size, size);

  // Soft outer colored glow halo
  const halo = ctx.createRadialGradient(cx, cy, r * 0.72, cx, cy, r * 1.45);
  halo.addColorStop(0, `${meta.hex}88`);
  halo.addColorStop(0.55, `${meta.hex}2e`);
  halo.addColorStop(1, `${meta.hex}00`);
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.45, 0, Math.PI * 2);
  ctx.fill();

  // Solid dark slate circular medallion for unmistakable contrast against sky, crystals, or road
  const bg = ctx.createRadialGradient(cx, cy - 22, 10, cx, cy, r);
  bg.addColorStop(0, '#1e293b');
  bg.addColorStop(1, '#070e1f');
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Crisp glowing outer color ring
  ctx.lineWidth = 10;
  ctx.strokeStyle = meta.hex;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle inner bright rim highlight
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = `${meta.accentHex}cc`;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 11, 0, Math.PI * 2);
  ctx.stroke();

  // Ultra-clear bold vector icon matching DriveHud Lucide icons 1:1
  ctx.save();
  ctx.translate(cx, cy);
  drawPowerUpVectorIcon(ctx, type, meta.hex, meta.accentHex);
  ctx.restore();

  // High-contrast uppercase label pill right below medallion (e.g. "NITRO", "SHIELD")
  const label = meta.label.toUpperCase();
  ctx.font = '800 32px "Oxanium", "Plus Jakarta Sans", system-ui, sans-serif';
  const textW = ctx.measureText(label).width;
  const pillW = Math.min(232, Math.max(122, textW + 40));
  const pillH = 46;
  const pillX = (size - pillW) / 2;
  const pillY = 194;
  const pillR = 23;

  ctx.fillStyle = '#070e1f';
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, pillR);
  ctx.fill();

  ctx.lineWidth = 4;
  ctx.strokeStyle = meta.hex;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, pillR);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, pillY + pillH / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export interface PickupVisualEntry {
  id: string;
  index: number;
  basePos: THREE.Vector3;
  pillarPos: THREE.Vector3;
  quat: THREE.Quaternion;
  badge: THREE.Sprite;
}

export interface PickupVisualSet {
  group: THREE.Group;
  entries: Map<string, PickupVisualEntry>;
  update: (
    time: number,
    activeStates: ReadonlyArray<{ id: string; respawnTimer: number }>
  ) => void;
  dispose: () => void;
}

export function createPickupVisualSet(
  spawns: ReadonlyArray<{
    id: string;
    type: PowerUpType;
    position: THREE.Vector3;
    normal: THREE.Vector3;
  }>
): PickupVisualSet {
  const group = new THREE.Group();
  group.name = 'TrackPickups';

  const disposables: Array<{ dispose: () => void }> = [];
  const spriteMats = new Map<PowerUpType, THREE.SpriteMaterial>();

  const baseRingGeom = new THREE.RingGeometry(1.1, 1.72, 28);
  baseRingGeom.rotateX(-Math.PI * 0.5);
  const pillarGeom = new THREE.CylinderGeometry(0.18, 1.25, 2.5, 16, 1, true);
  const baseInstMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.78,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const pillarInstMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  disposables.push(baseRingGeom, pillarGeom, baseInstMat, pillarInstMat);

  for (const type of POWER_UP_ORDER) {
    const tex = createPickupBadgeTexture(type);
    const sm = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
    });
    spriteMats.set(type, sm);
    disposables.push(tex, sm);
  }

  const count = spawns.length;
  const baseInst = new THREE.InstancedMesh(baseRingGeom, baseInstMat, Math.max(1, count));
  const pillarInst = new THREE.InstancedMesh(pillarGeom, pillarInstMat, Math.max(1, count));
  baseInst.count = count;
  pillarInst.count = count;
  baseInst.renderOrder = 3;
  pillarInst.renderOrder = 3;
  baseInst.name = 'PickupBaseRingsInst';
  pillarInst.name = 'PickupPillarsInst';

  const entries = new Map<string, PickupVisualEntry>();
  const upDefault = new THREE.Vector3(0, 1, 0);
  const _mat4 = new THREE.Matrix4();
  const _scale = new THREE.Vector3();
  const _zeroScale = new THREE.Vector3(0, 0, 0);
  const _unitScale = new THREE.Vector3(1, 1, 1);
  const _color = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const sp = spawns[i];
    const quat = new THREE.Quaternion().setFromUnitVectors(upDefault, sp.normal);
    const basePos = sp.position.clone().addScaledVector(sp.normal, 0.15);
    const pillarPos = sp.position.clone().addScaledVector(sp.normal, 1.3);

    _mat4.compose(basePos, quat, _unitScale);
    baseInst.setMatrixAt(i, _mat4);
    _mat4.compose(pillarPos, quat, _unitScale);
    pillarInst.setMatrixAt(i, _mat4);

    _color.setHex(POWER_UPS[sp.type].color);
    baseInst.setColorAt(i, _color);
    pillarInst.setColorAt(i, _color);

    const badge = new THREE.Sprite(spriteMats.get(sp.type)!);
    badge.position.copy(sp.position).addScaledVector(sp.normal, 2.85);
    badge.scale.set(4.1, 4.1, 1);
    badge.renderOrder = 5;
    group.add(badge);

    entries.set(sp.id, { id: sp.id, index: i, basePos, pillarPos, quat, badge });
  }
  baseInst.instanceMatrix.needsUpdate = true;
  pillarInst.instanceMatrix.needsUpdate = true;
  if (baseInst.instanceColor) baseInst.instanceColor.needsUpdate = true;
  if (pillarInst.instanceColor) pillarInst.instanceColor.needsUpdate = true;
  baseInst.computeBoundingSphere();
  pillarInst.computeBoundingSphere();
  group.add(baseInst, pillarInst);

  const _badgeOffset = new THREE.Vector3();
  const _normalTmp = new THREE.Vector3();

  const update = (
    time: number,
    activeStates: ReadonlyArray<{ id: string; respawnTimer: number }>
  ) => {
    let baseDirty = false;
    let pillarDirty = false;
    for (let i = 0; i < activeStates.length; i++) {
      const st = activeStates[i];
      const entry = entries.get(st.id);
      if (!entry) continue;
      if (st.respawnTimer > 0) {
        entry.badge.visible = false;
        _mat4.compose(entry.pillarPos, entry.quat, _zeroScale);
        pillarInst.setMatrixAt(entry.index, _mat4);
        pillarDirty = true;

        const frac = 1 - Math.min(1, st.respawnTimer / 6.0);
        const s = 0.3 + frac * 0.7;
        _scale.set(s, s, s);
        _mat4.compose(entry.basePos, entry.quat, _scale);
        baseInst.setMatrixAt(entry.index, _mat4);
        baseDirty = true;
      } else {
        entry.badge.visible = true;
        _normalTmp.copy(upDefault).applyQuaternion(entry.quat);
        const bob = Math.sin(time * 2.4 + i * 0.7) * 0.32;
        _badgeOffset.copy(entry.basePos).addScaledVector(_normalTmp, 2.7 + bob);
        entry.badge.position.copy(_badgeOffset);
        const pulse = 1 + Math.sin(time * 3.6 + i) * 0.05;
        entry.badge.scale.set(4.1 * pulse, 4.1 * pulse, 1);

        const bs = 0.95 + Math.sin(time * 3.4 + i) * 0.08;
        _scale.set(bs, bs, bs);
        _mat4.compose(entry.basePos, entry.quat, _scale);
        baseInst.setMatrixAt(entry.index, _mat4);
        baseDirty = true;

        _mat4.compose(entry.pillarPos, entry.quat, _unitScale);
        pillarInst.setMatrixAt(entry.index, _mat4);
        pillarDirty = true;
      }
    }
    if (baseDirty) baseInst.instanceMatrix.needsUpdate = true;
    if (pillarDirty) pillarInst.instanceMatrix.needsUpdate = true;
  };

  return {
    group,
    entries,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/**
 * Translucent glowing Fresnel-style crystalline shield dome with subtle faceted energy cage
 * mounted on any shielded kart.
 */
export function createShieldDome(): THREE.Mesh {
  const geom = new THREE.IcosahedronGeometry(2.55, 1);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x67e8f9) },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying float vCamDist;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mv.xyz);
        vCamDist = length(mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying float vCamDist;
      void main() {
        float fresnel = pow(1.0 - max(0.0, dot(vNormal, vViewDir)), 2.05);
        float scan = 0.88 + 0.12 * sin(uTime * 10.0 - vViewDir.y * 14.0);
        float pulse = (0.8 + 0.2 * sin(uTime * 8.0)) * scan;
        // Fade gracefully when a shielded rival drifts right against the camera lens
        float nearFade = smoothstep(1.8, 5.2, vCamDist);
        float alpha = (0.09 + fresnel * 0.62) * pulse * nearFade;
        gl_FragColor = vec4(uColor * (0.9 + fresnel * 0.65), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.y = 0.85;
  mesh.visible = false;
  mesh.renderOrder = 6;

  // Crisp subtle faceted wireframe rim so the shield reads vividly against bright sky
  const cageGeom = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(2.58, 1));
  const cageMat = new THREE.LineBasicMaterial({
    color: 0xa5f3fc,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const cage = new THREE.LineSegments(cageGeom, cageMat);
  cage.name = 'shieldCage';
  mesh.add(cage);

  return mesh;
}

interface CombatVisualPool {
  // Shunt homing missile parts
  shuntBodyGeom: THREE.BufferGeometry;
  shuntNoseGeom: THREE.BufferGeometry;
  shuntCollarGeom: THREE.BufferGeometry;
  shuntFinGeom: THREE.BufferGeometry;
  shuntRingGeom: THREE.BufferGeometry;
  shuntNozzleGeom: THREE.BufferGeometry;
  shuntFlameOuterGeom: THREE.BufferGeometry;
  shuntFlameCoreGeom: THREE.BufferGeometry;
  // Bolt electric lance parts
  boltTipGeom: THREE.BufferGeometry;
  boltShaftGeom: THREE.BufferGeometry;
  boltFinGeom: THREE.BufferGeometry;
  boltRingGeom: THREE.BufferGeometry;
  boltWakeGeom: THREE.BufferGeometry;
  // Mine naval hazard parts
  mineBodyGeom: THREE.BufferGeometry;
  mineBandGeom: THREE.BufferGeometry;
  mineSpikeGeom: THREE.BufferGeometry;
  mineSpikeTipGeom: THREE.BufferGeometry;
  mineCollarGeom: THREE.BufferGeometry;
  mineBeaconGeom: THREE.BufferGeometry;
  mineInnerRingGeom: THREE.BufferGeometry;
  mineOuterRingGeom: THREE.BufferGeometry;
  // Shock EMP pylon parts
  shockBaseGeom: THREE.BufferGeometry;
  shockLegGeom: THREE.BufferGeometry;
  shockSpireGeom: THREE.BufferGeometry;
  shockCoilGeom: THREE.BufferGeometry;
  shockOrbGeom: THREE.BufferGeometry;
  shockPulseRingGeom: THREE.BufferGeometry;
  shockGroundRingGeom: THREE.BufferGeometry;
  shockDomeGeom: THREE.BufferGeometry;
  // Barge wave & activation burst parts
  bargeOuterRingGeom: THREE.BufferGeometry;
  bargeInnerRingGeom: THREE.BufferGeometry;
  bargeDomeGeom: THREE.BufferGeometry;
  bargeFinGeom: THREE.BufferGeometry;
  fxRingGeom: THREE.BufferGeometry;
  fxConeGeom: THREE.BufferGeometry;
  fxCrossBarGeom: THREE.BufferGeometry;
  // Shared materials
  armorDarkMat: THREE.Material;
  armorMidMat: THREE.Material;
  shuntAccentMat: THREE.Material;
  shuntNoseMat: THREE.Material;
  shuntGlowMat: THREE.Material;
  whiteHotMat: THREE.Material;
  boltCoreMat: THREE.Material;
  boltGoldMat: THREE.Material;
  boltWakeMat: THREE.Material;
  mineAccentMat: THREE.Material;
  mineBeaconMat: THREE.Material;
  mineRingMat: THREE.Material;
  mineOuterRingMat: THREE.Material;
  shockCoreMat: THREE.Material;
  shockCoilMat: THREE.Material;
  shockGlowMat: THREE.Material;
  shockDomeMat: THREE.Material;
}

let cachedCombatPool: CombatVisualPool | null = null;

function markShared<T extends THREE.BufferGeometry | THREE.Material>(obj: T): T {
  obj.userData.shared = true;
  return obj;
}

function getCombatPool(): CombatVisualPool {
  if (cachedCombatPool) return cachedCombatPool;

  const shuntBodyGeom = new THREE.CylinderGeometry(0.32, 0.42, 2.25, 8);
  shuntBodyGeom.rotateX(Math.PI * 0.5);
  const shuntNoseGeom = new THREE.ConeGeometry(0.34, 1.05, 8);
  shuntNoseGeom.rotateX(Math.PI * 0.5);
  const shuntCollarGeom = new THREE.CylinderGeometry(0.39, 0.39, 0.24, 8);
  shuntCollarGeom.rotateX(Math.PI * 0.5);
  const shuntFinGeom = new THREE.BoxGeometry(0.08, 0.68, 0.78);
  const shuntNozzleGeom = new THREE.CylinderGeometry(0.3, 0.2, 0.34, 8);
  shuntNozzleGeom.rotateX(Math.PI * 0.5);
  const shuntFlameOuterGeom = new THREE.ConeGeometry(0.34, 1.65, 7);
  shuntFlameOuterGeom.rotateX(-Math.PI * 0.5);
  const shuntFlameCoreGeom = new THREE.ConeGeometry(0.18, 1.0, 6);
  shuntFlameCoreGeom.rotateX(-Math.PI * 0.5);

  const boltTipGeom = new THREE.ConeGeometry(0.32, 1.45, 6);
  boltTipGeom.rotateX(Math.PI * 0.5);
  const boltShaftGeom = new THREE.CylinderGeometry(0.19, 0.09, 2.45, 6);
  boltShaftGeom.rotateX(Math.PI * 0.5);
  const boltFinGeom = new THREE.BoxGeometry(0.06, 0.52, 0.95);
  const boltWakeGeom = new THREE.ConeGeometry(0.46, 2.0, 6);
  boltWakeGeom.rotateX(-Math.PI * 0.5);

  const shockPulseRingGeom = new THREE.TorusGeometry(1.15, 0.075, 6, 20);
  shockPulseRingGeom.rotateX(Math.PI * 0.5);
  const shockCoilGeom = new THREE.TorusGeometry(0.44, 0.07, 6, 14);
  shockCoilGeom.rotateX(Math.PI * 0.5);
  const shockGroundRingGeom = new THREE.TorusGeometry(3.45, 0.14, 6, 28);
  shockGroundRingGeom.rotateX(Math.PI * 0.5);

  const mineBandGeom = new THREE.TorusGeometry(0.88, 0.11, 6, 12);
  mineBandGeom.rotateX(Math.PI * 0.5);

  const fxConeGeom = new THREE.ConeGeometry(1.15, 2.4, 10, 1, true);
  fxConeGeom.rotateX(Math.PI * 0.5);

  cachedCombatPool = {
    // Shunt
    shuntBodyGeom: markShared(shuntBodyGeom),
    shuntNoseGeom: markShared(shuntNoseGeom),
    shuntCollarGeom: markShared(shuntCollarGeom),
    shuntFinGeom: markShared(shuntFinGeom),
    shuntRingGeom: markShared(new THREE.TorusGeometry(0.86, 0.075, 6, 16)),
    shuntNozzleGeom: markShared(shuntNozzleGeom),
    shuntFlameOuterGeom: markShared(shuntFlameOuterGeom),
    shuntFlameCoreGeom: markShared(shuntFlameCoreGeom),
    // Bolt
    boltTipGeom: markShared(boltTipGeom),
    boltShaftGeom: markShared(boltShaftGeom),
    boltFinGeom: markShared(boltFinGeom),
    boltRingGeom: markShared(new THREE.TorusGeometry(0.58, 0.055, 6, 12)),
    boltWakeGeom: markShared(boltWakeGeom),
    // Mine
    mineBodyGeom: markShared(new THREE.IcosahedronGeometry(0.86, 0)),
    mineBandGeom: markShared(mineBandGeom),
    mineSpikeGeom: markShared(new THREE.ConeGeometry(0.16, 0.62, 6)),
    mineSpikeTipGeom: markShared(new THREE.OctahedronGeometry(0.13, 0)),
    mineCollarGeom: markShared(new THREE.CylinderGeometry(0.32, 0.42, 0.24, 8)),
    mineBeaconGeom: markShared(new THREE.SphereGeometry(0.28, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55)),
    mineInnerRingGeom: markShared(new THREE.RingGeometry(1.38, 1.72, 20).rotateX(-Math.PI * 0.5)),
    mineOuterRingGeom: markShared(new THREE.RingGeometry(2.1, 2.48, 24).rotateX(-Math.PI * 0.5)),
    // Shock
    shockBaseGeom: markShared(new THREE.CylinderGeometry(1.05, 1.42, 0.28, 6)),
    shockLegGeom: markShared(new THREE.BoxGeometry(0.22, 0.9, 0.34)),
    shockSpireGeom: markShared(new THREE.CylinderGeometry(0.16, 0.34, 2.05, 6)),
    shockCoilGeom: markShared(shockCoilGeom),
    shockOrbGeom: markShared(new THREE.OctahedronGeometry(0.42, 0)),
    shockPulseRingGeom: markShared(shockPulseRingGeom),
    shockGroundRingGeom: markShared(shockGroundRingGeom),
    shockDomeGeom: markShared(new THREE.SphereGeometry(3.42, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)),
    // Barge & activation FX
    bargeOuterRingGeom: markShared(new THREE.TorusGeometry(1, 0.072, 8, 36).rotateX(Math.PI * 0.5)),
    bargeInnerRingGeom: markShared(new THREE.TorusGeometry(0.76, 0.032, 6, 28).rotateX(Math.PI * 0.5)),
    bargeDomeGeom: markShared(new THREE.SphereGeometry(0.98, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5)),
    bargeFinGeom: markShared(new THREE.BoxGeometry(0.055, 0.26, 0.28)),
    fxRingGeom: markShared(new THREE.TorusGeometry(1, 0.085, 6, 24)),
    fxConeGeom: markShared(fxConeGeom),
    fxCrossBarGeom: markShared(new THREE.BoxGeometry(0.18, 0.62, 0.14)),
    // Materials
    armorDarkMat: markShared(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.62, flatShading: true })),
    armorMidMat: markShared(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.38, metalness: 0.55, flatShading: true })),
    shuntAccentMat: markShared(new THREE.MeshStandardMaterial({ color: POWER_UPS.shunt.color, emissive: 0xbe123c, emissiveIntensity: 0.45, roughness: 0.35, metalness: 0.25, flatShading: true })),
    shuntNoseMat: markShared(new THREE.MeshBasicMaterial({ color: 0xff4d6d })),
    shuntGlowMat: markShared(
      new THREE.MeshBasicMaterial({
        color: POWER_UPS.shunt.color,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    ),
    whiteHotMat: markShared(new THREE.MeshBasicMaterial({ color: 0xffffff })),
    boltCoreMat: markShared(new THREE.MeshBasicMaterial({ color: 0xfef9c3 })),
    boltGoldMat: markShared(
      new THREE.MeshBasicMaterial({
        color: POWER_UPS.bolt.color,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    ),
    boltWakeMat: markShared(
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    ),
    mineAccentMat: markShared(new THREE.MeshStandardMaterial({ color: POWER_UPS.mine.color, emissive: 0xc2410c, emissiveIntensity: 0.5, roughness: 0.36, metalness: 0.2, flatShading: true })),
    mineBeaconMat: markShared(new THREE.MeshBasicMaterial({ color: 0xffedd5 })),
    mineRingMat: markShared(
      new THREE.MeshBasicMaterial({
        color: POWER_UPS.mine.color,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    ),
    mineOuterRingMat: markShared(
      new THREE.MeshBasicMaterial({
        color: 0xfdba74,
        transparent: true,
        opacity: 0.46,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    ),
    shockCoreMat: markShared(new THREE.MeshStandardMaterial({ color: POWER_UPS.shock.color, emissive: 0x2563eb, emissiveIntensity: 0.65, roughness: 0.28, metalness: 0.35, flatShading: true })),
    shockCoilMat: markShared(new THREE.MeshStandardMaterial({ color: 0x93c5fd, roughness: 0.25, metalness: 0.72, flatShading: true })),
    shockGlowMat: markShared(
      new THREE.MeshBasicMaterial({
        color: 0x60a5fa,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    ),
    shockDomeMat: markShared(
      new THREE.MeshBasicMaterial({
        color: 0x3b82f6,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    ),
  };
  return cachedCombatPool;
}

/**
 * Builds crisp stylized low-poly 3D combat projectile/hazard assemblies
 * reusing pooled geometries & materials.
 */
export function createProjectileVisual(kind: 'shunt' | 'bolt' | 'mine' | 'shock'): THREE.Group {
  const g = new THREE.Group();
  const pool = getCombatPool();

  if (kind === 'shunt') {
    // Homing Plasma Torpedo / Missile
    const body = new THREE.Mesh(pool.shuntBodyGeom, pool.armorDarkMat);
    const nose = new THREE.Mesh(pool.shuntNoseGeom, pool.shuntNoseMat);
    nose.position.z = 1.62;
    const collar = new THREE.Mesh(pool.shuntCollarGeom, pool.whiteHotMat);
    collar.position.z = 0.96;
    const nozzle = new THREE.Mesh(pool.shuntNozzleGeom, pool.armorMidMat);
    nozzle.position.z = -1.2;

    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(pool.shuntFinGeom, pool.shuntAccentMat);
      const ang = (i * Math.PI) / 2 + Math.PI / 4;
      fin.position.set(Math.cos(ang) * 0.44, Math.sin(ang) * 0.44, -0.78);
      fin.rotation.z = ang - Math.PI / 2;
      g.add(fin);
    }

    const ringGroup = new THREE.Group();
    ringGroup.name = 'shuntRing';
    const ring = new THREE.Mesh(pool.shuntRingGeom, pool.shuntGlowMat);
    ring.position.z = 0.12;
    ringGroup.add(ring);

    const flameGroup = new THREE.Group();
    flameGroup.name = 'shuntFlame';
    flameGroup.position.z = -1.32;
    const flameOuter = new THREE.Mesh(pool.shuntFlameOuterGeom, pool.shuntGlowMat);
    flameOuter.position.z = -0.82;
    const flameCore = new THREE.Mesh(pool.shuntFlameCoreGeom, pool.whiteHotMat);
    flameCore.position.z = -0.48;
    flameGroup.add(flameOuter, flameCore);

    g.add(body, nose, collar, nozzle, ringGroup, flameGroup);
  } else if (kind === 'bolt') {
    // Crackling Electric Energy Lance
    const tip = new THREE.Mesh(pool.boltTipGeom, pool.boltCoreMat);
    tip.position.z = 1.45;
    const shaft = new THREE.Mesh(pool.boltShaftGeom, pool.boltCoreMat);
    shaft.position.z = -0.35;

    for (let i = 0; i < 3; i++) {
      const fin = new THREE.Mesh(pool.boltFinGeom, pool.boltGoldMat);
      const ang = (i / 3) * Math.PI * 2;
      fin.position.set(Math.cos(ang) * 0.28, Math.sin(ang) * 0.28, 0.35);
      fin.rotation.z = ang - Math.PI / 2;
      g.add(fin);
    }

    const arcs = new THREE.Group();
    arcs.name = 'boltArcs';
    const r1 = new THREE.Mesh(pool.boltRingGeom, pool.boltGoldMat);
    r1.position.z = 0.4;
    r1.rotation.x = 0.55;
    const r2 = new THREE.Mesh(pool.boltRingGeom, pool.boltGoldMat);
    r2.position.z = -0.45;
    r2.rotation.y = 0.65;
    r2.scale.setScalar(0.82);
    arcs.add(r1, r2);

    const wake = new THREE.Mesh(pool.boltWakeGeom, pool.boltWakeMat);
    wake.name = 'boltWake';
    wake.position.z = -1.65;

    g.add(tip, shaft, arcs, wake);
  } else if (kind === 'mine') {
    // Armored Spiked Naval Mine (sits flush on track surface)
    const hull = new THREE.Group();
    hull.name = 'mineHull';
    hull.position.y = 0.78;

    const body = new THREE.Mesh(pool.mineBodyGeom, pool.armorDarkMat);
    const band = new THREE.Mesh(pool.mineBandGeom, pool.mineAccentMat);
    hull.add(body, band);

    // 8 outward spikes covering upper hemisphere & equator (no spike clipping down into road)
    const _up = new THREE.Vector3(0, 1, 0);
    const _dir = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      const isUpper = i < 4;
      const az = ((i % 4) / 4) * Math.PI * 2 + (isUpper ? Math.PI / 4 : 0);
      const elev = isUpper ? 0.68 : 0.14;
      _dir.set(
        Math.cos(elev) * Math.cos(az),
        Math.sin(elev),
        Math.cos(elev) * Math.sin(az)
      ).normalize();
      const spikeGroup = new THREE.Group();
      spikeGroup.quaternion.setFromUnitVectors(_up, _dir);
      const cone = new THREE.Mesh(pool.mineSpikeGeom, pool.armorMidMat);
      cone.position.y = 1.02;
      const tip = new THREE.Mesh(pool.mineSpikeTipGeom, pool.mineAccentMat);
      tip.position.y = 1.33;
      spikeGroup.add(cone, tip);
      hull.add(spikeGroup);
    }

    const collar = new THREE.Mesh(pool.mineCollarGeom, pool.armorMidMat);
    collar.position.y = 0.78;
    const beacon = new THREE.Mesh(pool.mineBeaconGeom, pool.mineBeaconMat);
    beacon.name = 'mineBeacon';
    beacon.position.y = 0.88;
    hull.add(collar, beacon);

    const innerRing = new THREE.Mesh(pool.mineInnerRingGeom, pool.mineRingMat);
    innerRing.name = 'mineRing';
    innerRing.position.y = 0.14;
    const outerRing = new THREE.Mesh(pool.mineOuterRingGeom, pool.mineOuterRingMat);
    outerRing.name = 'mineOuterRing';
    outerRing.position.y = 0.12;

    g.add(hull, innerRing, outerRing);
  } else {
    // EMP Tesla Pylon Hazard
    const base = new THREE.Mesh(pool.shockBaseGeom, pool.armorDarkMat);
    base.position.y = 0.14;

    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const leg = new THREE.Mesh(pool.shockLegGeom, pool.armorMidMat);
      leg.position.set(Math.cos(ang) * 0.62, 0.56, Math.sin(ang) * 0.62);
      leg.rotation.y = -ang + Math.PI * 0.5;
      leg.rotation.x = 0.42;
      g.add(leg);
    }

    const spire = new THREE.Mesh(pool.shockSpireGeom, pool.shockCoreMat);
    spire.position.y = 1.28;

    const coil1 = new THREE.Mesh(pool.shockCoilGeom, pool.shockCoilMat);
    coil1.position.y = 1.3;
    const coil2 = new THREE.Mesh(pool.shockCoilGeom, pool.shockCoilMat);
    coil2.position.y = 1.85;
    coil2.scale.setScalar(0.84);

    const orb = new THREE.Mesh(pool.shockOrbGeom, pool.whiteHotMat);
    orb.name = 'shockOrb';
    orb.position.y = 2.65;

    const pulseRing = new THREE.Mesh(pool.shockPulseRingGeom, pool.shockGlowMat);
    pulseRing.name = 'shockPulseRing';
    pulseRing.position.y = 0.35;

    const groundRing = new THREE.Mesh(pool.shockGroundRingGeom, pool.shockGlowMat);
    groundRing.position.y = 0.18;

    const dome = new THREE.Mesh(pool.shockDomeGeom, pool.shockDomeMat);
    dome.position.y = 0.1;

    g.add(base, spire, coil1, coil2, orb, pulseRing, groundRing, dome);
  }
  return g;
}

/**
 * Multi-layered expanding repulsion pulse for Barge.
 * Each wave owns lightweight materials so overlapping waves fade independently.
 */
export function createBargeWaveMesh(): THREE.Group {
  const pool = getCombatPool();
  const group = new THREE.Group();

  const outerMat = new THREE.MeshBasicMaterial({
    color: 0xc084fc,
    transparent: true,
    opacity: 0.94,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xf3e8ff,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const domeMat = new THREE.MeshBasicMaterial({
    color: 0xa855f7,
    transparent: true,
    opacity: 0.22,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const outerRing = new THREE.Mesh(pool.bargeOuterRingGeom, outerMat);
  const innerRing = new THREE.Mesh(pool.bargeInnerRingGeom, innerMat);
  innerRing.position.y = 0.08;
  const dome = new THREE.Mesh(pool.bargeDomeGeom, domeMat);
  dome.scale.set(1, 0.32, 1);

  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(pool.bargeFinGeom, innerMat);
    const a = (i / 4) * Math.PI * 2;
    fin.position.set(Math.cos(a) * 0.95, 0.08, Math.sin(a) * 0.95);
    fin.rotation.y = -a + Math.PI * 0.5;
    group.add(fin);
  }

  group.add(outerRing, innerRing, dome);
  group.renderOrder = 6;
  return group;
}

/**
 * Short-lived 3D activation burst meshes when Nitro, Repair, or a Bolt shot is triggered.
 */
export function createItemActivationEffect(kind: 'nitro' | 'repair' | 'bolt'): THREE.Group {
  const pool = getCombatPool();
  const group = new THREE.Group();
  group.renderOrder = 7;

  if (kind === 'nitro') {
    const matA = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const matB = new THREE.MeshBasicMaterial({
      color: 0xe0faff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring1 = new THREE.Mesh(pool.fxRingGeom, matA);
    ring1.name = 'fxRing1';
    ring1.position.set(0, 0.9, -1.6);
    const ring2 = new THREE.Mesh(pool.fxRingGeom, matB);
    ring2.name = 'fxRing2';
    ring2.position.set(0, 0.9, -2.1);
    const cone = new THREE.Mesh(pool.fxConeGeom, matA);
    cone.name = 'fxCone';
    cone.position.set(0, 0.9, -2.4);
    group.add(ring1, ring2, cone);
  } else if (kind === 'repair') {
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const crossMat = new THREE.MeshBasicMaterial({
      color: 0x6ee7b7,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(pool.fxRingGeom, ringMat);
    ring.name = 'fxHealRing';
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 0.25;
    group.add(ring);

    const orbit = new THREE.Group();
    orbit.name = 'fxHealCrosses';
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const cross = new THREE.Group();
      const v = new THREE.Mesh(pool.fxCrossBarGeom, crossMat);
      const h = new THREE.Mesh(pool.fxCrossBarGeom, crossMat);
      h.rotation.z = Math.PI * 0.5;
      cross.add(v, h);
      cross.position.set(Math.cos(a) * 1.9, 1.15, Math.sin(a) * 1.9);
      orbit.add(cross);
    }
    group.add(orbit);
  } else {
    // Crisp Bolt muzzle flash ring
    const mat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const matCore = new THREE.MeshBasicMaterial({
      color: 0xfef9c3,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(pool.fxRingGeom, mat);
    ring.name = 'fxMuzzleRing';
    ring.position.set(0, 1.05, 2.25);
    const ring2 = new THREE.Mesh(pool.fxRingGeom, matCore);
    ring2.name = 'fxMuzzleCore';
    ring2.position.set(0, 1.05, 2.35);
    ring2.scale.setScalar(0.55);
    group.add(ring, ring2);
  }

  return group;
}

/**
 * High-contrast crimson lock-on target diamond hovering over the nearest rival ahead
 * whenever the player holds a Shunt power-up.
 */
export function createLockOnReticle(): THREE.Sprite {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  // Outer rotating diamond frame
  ctx.save();
  ctx.translate(c, c);
  ctx.rotate(Math.PI / 4);
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#ff4d6d';
  ctx.strokeRect(-68, -68, 136, 136);
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#fecdd3';
  ctx.strokeRect(-52, -52, 104, 104);
  ctx.restore();

  // Four crisp crosshair ticks
  ctx.strokeStyle = '#ff4d6d';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  for (const a of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 58, c + Math.sin(a) * 58);
    ctx.lineTo(c + Math.cos(a) * 114, c + Math.sin(a) * 114);
    ctx.stroke();
  }

  // "LOCK" crisp tag
  ctx.fillStyle = '#070e1f';
  ctx.beginPath();
  ctx.roundRect(c - 44, c + 78, 88, 30, 15);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ff4d6d';
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.font = '800 18px "Oxanium", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('LOCK', c, c + 94);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(5.4, 5.4, 1);
  sprite.visible = false;
  sprite.renderOrder = 12;
  return sprite;
}

/**
 * Generates a sleek low-opacity frosted holographic card texture for the diegetic
 * Blur-style 3-slot rack behind the player's rear bumper.
 */
function createHoloCardTexture(type: PowerUpType | null): THREE.CanvasTexture {
  const w = 220;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const pad = 16;
  const cut = 26; // angled sci-fi corner chamfer
  const cardPath = () => {
    ctx.beginPath();
    ctx.moveTo(pad + cut, pad);
    ctx.lineTo(w - pad, pad);
    ctx.lineTo(w - pad, h - pad - cut);
    ctx.lineTo(w - pad - cut, h - pad);
    ctx.lineTo(pad, h - pad);
    ctx.lineTo(pad, pad + cut);
    ctx.closePath();
  };

  if (!type) {
    // Minimal ghost frame for empty slots when the player holds at least one item
    ctx.fillStyle = 'rgba(10, 18, 38, 0.22)';
    cardPath();
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.setLineDash([14, 12]);
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.42)';
    cardPath();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(186, 230, 253, 0.28)';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 7, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const meta = POWER_UPS[type];
    // Low-opacity dark glass fill so the road and exhaust shine right through
    const grad = ctx.createLinearGradient(0, pad, 0, h - pad);
    grad.addColorStop(0, `${meta.hex}36`);
    grad.addColorStop(0.55, 'rgba(9, 16, 36, 0.56)');
    grad.addColorStop(1, 'rgba(6, 11, 26, 0.72)');
    ctx.fillStyle = grad;
    cardPath();
    ctx.fill();

    // Subtle horizontal scanlines for holo feel
    ctx.save();
    cardPath();
    ctx.clip();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    for (let y = pad; y < h - pad; y += 10) {
      ctx.fillRect(pad, y, w - pad * 2, 3);
    }
    ctx.restore();

    // Crisp neon edge border
    ctx.lineWidth = 7;
    ctx.strokeStyle = meta.hex;
    ctx.shadowColor = meta.hex;
    ctx.shadowBlur = 16;
    cardPath();
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Fine inner accent sheen
    ctx.lineWidth = 2;
    ctx.strokeStyle = `${meta.accentHex}88`;
    ctx.strokeRect(pad + 14, pad + 14, w - (pad + 14) * 2, h - (pad + 14) * 2);

    // Bold vector icon matching HUD & track pickups
    ctx.save();
    ctx.translate(w / 2, 108);
    ctx.scale(1.18, 1.18);
    ctx.shadowColor = meta.hex;
    ctx.shadowBlur = 14;
    drawPowerUpVectorIcon(ctx, type, meta.hex, meta.accentHex);
    ctx.restore();

    // Crisp uppercase item tag at bottom of card
    ctx.fillStyle = '#f8fafc';
    ctx.font = '800 28px "Oxanium", "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(4, 9, 24, 0.9)';
    ctx.shadowBlur = 8;
    ctx.fillText(meta.label.toUpperCase(), w / 2, 200);
    ctx.shadowBlur = 0;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export interface BumperPowerUpRack {
  group: THREE.Group;
  setAnchor: (rearZ: number, heightY: number) => void;
  update: (
    time: number,
    dt: number,
    slots: readonly PowerUpType[],
    charges: readonly number[],
    selectedIndex: number,
    shuntLocked: boolean,
    visible: boolean
  ) => void;
  dispose: () => void;
}

/**
 * Diegetic Blur-style 3-slot translucent holographic card rack mounted behind the
 * player's rear bumper. Local kart coords: +X = left, +Y = up, +Z = forward.
 * Cards face backward (-Z) with a slight concave fan arc toward the elevated chase camera.
 */
export function createBumperPowerUpRack(): BumperPowerUpRack {
  const group = new THREE.Group();
  group.name = 'BumperPowerUpRack';
  group.renderOrder = 10;

  const disposables: Array<{ dispose: () => void }> = [];
  const textures = new Map<PowerUpType | 'empty', THREE.CanvasTexture>();
  const emptyTex = createHoloCardTexture(null);
  textures.set('empty', emptyTex);
  disposables.push(emptyTex);

  for (const type of POWER_UP_ORDER) {
    const tex = createHoloCardTexture(type);
    textures.set(type, tex);
    disposables.push(tex);
  }

  const cardGeom = new THREE.PlaneGeometry(0.66, 0.77);
  const glowGeom = new THREE.PlaneGeometry(0.84, 0.96);
  const pipGeom = new THREE.PlaneGeometry(0.16, 0.065);
  disposables.push(cardGeom, glowGeom, pipGeom);

  interface SlotVisual {
    pivot: THREE.Group;
    cardMesh: THREE.Mesh;
    cardMat: THREE.MeshBasicMaterial;
    glowMesh: THREE.Mesh;
    glowMat: THREE.MeshBasicMaterial;
    pipGroup: THREE.Group;
    pips: THREE.Mesh[];
    pipMats: THREE.MeshBasicMaterial[];
    baseX: number;
    baseYaw: number;
    curScale: number;
    curLift: number;
    curBack: number;
    curOpacity: number;
    popFlash: number;
    lastType: PowerUpType | null;
    lastCharges: number;
  }

  const slotVisuals: SlotVisual[] = [];
  // Left-to-right from behind the car (+X is left in kart local space!)
  const slotOffsets = [
    { x: 0.76, yaw: Math.PI - 0.14 },
    { x: 0.0, yaw: Math.PI },
    { x: -0.76, yaw: Math.PI + 0.14 },
  ];

  for (let i = 0; i < 3; i++) {
    const pivot = new THREE.Group();
    pivot.position.set(slotOffsets[i].x, 0, 0);
    pivot.rotation.order = 'YXZ';
    pivot.rotation.y = slotOffsets[i].yaw;
    pivot.rotation.x = -0.22;

    const glowMat = new THREE.MeshBasicMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const glowMesh = new THREE.Mesh(glowGeom, glowMat);
    glowMesh.position.z = -0.015;
    glowMesh.renderOrder = 9;

    const cardMat = new THREE.MeshBasicMaterial({
      map: emptyTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const cardMesh = new THREE.Mesh(cardGeom, cardMat);
    cardMesh.renderOrder = 10;

    // 3 crisp charge pips tucked underneath the card (used for Bolt)
    const pipGroup = new THREE.Group();
    pipGroup.position.set(0, -0.45, 0.01);
    const pips: THREE.Mesh[] = [];
    const pipMats: THREE.MeshBasicMaterial[] = [];
    for (let p = 0; p < BOLT_MAX_CHARGES; p++) {
      const pm = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const pip = new THREE.Mesh(pipGeom, pm);
      pip.position.set((p - 1) * 0.2, 0, 0);
      pip.renderOrder = 11;
      pipGroup.add(pip);
      pips.push(pip);
      pipMats.push(pm);
      disposables.push(pm);
    }

    pivot.add(glowMesh, cardMesh, pipGroup);
    group.add(pivot);
    disposables.push(cardMat, glowMat);

    slotVisuals.push({
      pivot,
      cardMesh,
      cardMat,
      glowMesh,
      glowMat,
      pipGroup,
      pips,
      pipMats,
      baseX: slotOffsets[i].x,
      baseYaw: slotOffsets[i].yaw,
      curScale: 0.85,
      curLift: 0,
      curBack: 0,
      curOpacity: 0,
      popFlash: 0,
      lastType: null,
      lastCharges: 0,
    });
  }

  let anchorZ = -2.3;
  let anchorY = 1.65;
  group.position.set(0, anchorY, anchorZ);

  const setAnchor = (rearZ: number, heightY: number) => {
    anchorZ = rearZ;
    anchorY = heightY;
    group.position.set(0, anchorY, anchorZ);
  };

  const update = (
    time: number,
    dt: number,
    slots: readonly PowerUpType[],
    charges: readonly number[],
    selectedIndex: number,
    shuntLocked: boolean,
    visible: boolean
  ) => {
    const hasAny = slots.length > 0;
    group.visible = visible && hasAny;
    if (!group.visible) {
      for (const sv of slotVisuals) {
        sv.curOpacity = 0;
        sv.lastType = null;
        sv.lastCharges = 0;
        sv.popFlash = 0;
      }
      return;
    }

    const lerpK = 1 - Math.exp(-14 * dt);

    for (let i = 0; i < 3; i++) {
      const sv = slotVisuals[i];
      const itemType = slots[i] ?? null;
      const itemCharges = itemType ? (charges[i] ?? 1) : 0;
      const isSelected = itemType !== null && i === selectedIndex;

      if (itemType !== sv.lastType) {
        sv.cardMat.map = itemType ? textures.get(itemType)! : emptyTex;
        sv.cardMat.needsUpdate = true;
        if (itemType) {
          sv.popFlash = 1.0;
          sv.glowMat.color.setHex(POWER_UPS[itemType].color);
        }
        sv.lastType = itemType;
        sv.lastCharges = itemCharges;
      } else if (itemCharges !== sv.lastCharges) {
        if (itemType) sv.popFlash = 0.85;
        sv.lastCharges = itemCharges;
      }

      if (sv.popFlash > 0) {
        sv.popFlash = Math.max(0, sv.popFlash - dt * 3.8);
      }

      const targetScale = isSelected ? 1.18 + sv.popFlash * 0.14 : itemType ? 0.9 + sv.popFlash * 0.08 : 0.78;
      const targetLift = isSelected ? 0.16 : 0;
      const targetBack = isSelected ? -0.14 : 0;
      const targetOpacity = isSelected ? 0.92 : itemType ? 0.52 : 0.24;

      sv.curScale = THREE.MathUtils.lerp(sv.curScale, targetScale, lerpK);
      sv.curLift = THREE.MathUtils.lerp(sv.curLift, targetLift, lerpK);
      sv.curBack = THREE.MathUtils.lerp(sv.curBack, targetBack, lerpK);
      sv.curOpacity = THREE.MathUtils.lerp(sv.curOpacity, targetOpacity, lerpK);

      const bob = Math.sin(time * 3.1 + i * 0.95) * 0.032;
      sv.pivot.position.set(sv.baseX, sv.curLift + bob, sv.curBack);
      sv.pivot.scale.setScalar(sv.curScale);
      sv.cardMat.opacity = Math.min(1, sv.curOpacity + sv.popFlash * 0.18);

      // Soft neon halo behind active card (pulses faster on Shunt lock-on!)
      if (isSelected && itemType) {
        const lockPulse =
          itemType === 'shunt' && shuntLocked
            ? 0.24 + Math.abs(Math.sin(time * 13)) * 0.22
            : 0.12 + Math.sin(time * 4.5) * 0.04;
        sv.glowMat.opacity = Math.min(0.65, lockPulse + sv.popFlash * 0.35);
      } else {
        sv.glowMat.opacity = sv.popFlash * 0.22;
      }

      // Show crisp charge pips underneath multi-charge items (Bolt)
      const showPips = itemType === 'bolt';
      sv.pipGroup.visible = showPips;
      if (showPips) {
        const pipAlphaBase = isSelected ? 0.95 : 0.55;
        for (let p = 0; p < BOLT_MAX_CHARGES; p++) {
          const lit = p < itemCharges;
          sv.pipMats[p].color.setHex(lit ? 0xfbbf24 : 0x334155);
          sv.pipMats[p].opacity = lit ? pipAlphaBase : pipAlphaBase * 0.35;
        }
      }
    }
  };

  return {
    group,
    setAnchor,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
