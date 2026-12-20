/**
 * Pure face-culled voxel mesher with 4-level baked corner Ambient Occlusion (AO).
 * Produces crisp MagicaVoxel-style crease shadows with ~85% fewer triangles than raw boxes.
 * Zero Three.js or DOM dependencies so it is fast and unit-testable.
 */

export interface VoxelColorRGB {
  r: number; // 0..1 linear-ish sRGB channel
  g: number;
  b: number;
}

export interface VoxelMeshData {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  faceCount: number;
  voxelCount: number;
}

export class VoxelGrid {
  private readonly voxels = new Map<string, number>();
  private readonly palette: VoxelColorRGB[] = [{ r: 1, g: 1, b: 1 }]; // index 0 unused (empty)
  private readonly colorToIndex = new Map<string, number>();

  private key(x: number, y: number, z: number): string {
    return `${x},${y},${z}`;
  }

  private getOrAddColorIndex(hex: number): number {
    const k = String(hex);
    const existing = this.colorToIndex.get(k);
    if (existing !== undefined) return existing;
    const r = ((hex >> 16) & 255) / 255;
    const g = ((hex >> 8) & 255) / 255;
    const b = (hex & 255) / 255;
    // Convert sRGB byte -> approximate linear for Three.js vertex colors
    const toLin = (c: number) => Math.pow(c, 2.2);
    const idx = this.palette.length;
    this.palette.push({ r: toLin(r), g: toLin(g), b: toLin(b) });
    this.colorToIndex.set(k, idx);
    return idx;
  }

  set(x: number, y: number, z: number, hexColor: number): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iz = Math.round(z);
    this.voxels.set(this.key(ix, iy, iz), this.getOrAddColorIndex(hexColor));
  }

  delete(x: number, y: number, z: number): void {
    this.voxels.delete(this.key(Math.round(x), Math.round(y), Math.round(z)));
  }

  has(x: number, y: number, z: number): boolean {
    return this.voxels.has(this.key(x, y, z));
  }

  getColor(idx: number): VoxelColorRGB {
    return this.palette[idx] ?? this.palette[0];
  }

  get size(): number {
    return this.voxels.size;
  }

  entries(): IterableIterator<[string, number]> {
    return this.voxels.entries();
  }
}

interface FaceDef {
  dir: [number, number, number];
  /**
   * 4 corners in CCW order when looking AT the face from outside (right-handed outward normal).
   */
  corners: [
    [number, number, number],
    [number, number, number],
    [number, number, number],
    [number, number, number]
  ];
  /**
   * Subtle directional face shade to reinforce voxel silhouette legibility.
   */
  faceShade: number;
  /**
   * Side axes used to sample the 3 neighbor voxels for baked corner AO.
   */
  aoOffsets: Array<[[number, number, number], [number, number, number], [number, number, number]]>;
}

const FACES: readonly FaceDef[] = [
  // +Y (top)
  {
    dir: [0, 1, 0],
    corners: [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
    faceShade: 1.0,
    aoOffsets: [
      [[-1, 1, 0], [0, 1, 1], [-1, 1, 1]],
      [[1, 1, 0], [0, 1, 1], [1, 1, 1]],
      [[1, 1, 0], [0, 1, -1], [1, 1, -1]],
      [[-1, 1, 0], [0, 1, -1], [-1, 1, -1]],
    ],
  },
  // -Y (bottom)
  {
    dir: [0, -1, 0],
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
    faceShade: 0.62,
    aoOffsets: [
      [[-1, -1, 0], [0, -1, -1], [-1, -1, -1]],
      [[1, -1, 0], [0, -1, -1], [1, -1, -1]],
      [[1, -1, 0], [0, -1, 1], [1, -1, 1]],
      [[-1, -1, 0], [0, -1, 1], [-1, -1, 1]],
    ],
  },
  // +X (right)
  {
    dir: [1, 0, 0],
    corners: [
      [1, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ],
    faceShade: 0.88,
    aoOffsets: [
      [[1, -1, 0], [1, 0, 1], [1, -1, 1]],
      [[1, -1, 0], [1, 0, -1], [1, -1, -1]],
      [[1, 1, 0], [1, 0, -1], [1, 1, -1]],
      [[1, 1, 0], [1, 0, 1], [1, 1, 1]],
    ],
  },
  // -X (left)
  {
    dir: [-1, 0, 0],
    corners: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
    faceShade: 0.78,
    aoOffsets: [
      [[-1, -1, 0], [-1, 0, -1], [-1, -1, -1]],
      [[-1, -1, 0], [-1, 0, 1], [-1, -1, 1]],
      [[-1, 1, 0], [-1, 0, 1], [-1, 1, 1]],
      [[-1, 1, 0], [-1, 0, -1], [-1, 1, -1]],
    ],
  },
  // +Z (front)
  {
    dir: [0, 0, 1],
    corners: [
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ],
    faceShade: 0.92,
    aoOffsets: [
      [[-1, 0, 1], [0, -1, 1], [-1, -1, 1]],
      [[1, 0, 1], [0, -1, 1], [1, -1, 1]],
      [[1, 0, 1], [0, 1, 1], [1, 1, 1]],
      [[-1, 0, 1], [0, 1, 1], [-1, 1, 1]],
    ],
  },
  // -Z (back)
  {
    dir: [0, 0, -1],
    corners: [
      [1, 0, 0],
      [0, 0, 0],
      [0, 1, 0],
      [1, 1, 0],
    ],
    faceShade: 0.74,
    aoOffsets: [
      [[1, 0, -1], [0, -1, -1], [1, -1, -1]],
      [[-1, 0, -1], [0, -1, -1], [-1, -1, -1]],
      [[-1, 0, -1], [0, 1, -1], [-1, 1, -1]],
      [[1, 0, -1], [0, 1, -1], [1, 1, -1]],
    ],
  },
];

// Soft voxel ambient occlusion curve: level 0 = deep corner, 3 = fully exposed
const AO_CURVE = [0.46, 0.68, 0.85, 1.0] as const;

function computeVertexAO(side1: boolean, side2: boolean, corner: boolean): number {
  if (side1 && side2) return AO_CURVE[0];
  const occluders = (side1 ? 1 : 0) + (side2 ? 1 : 0) + (corner ? 1 : 0);
  return AO_CURVE[3 - occluders];
}

export interface MeshOptions {
  voxelSize?: number;
  enableAO?: boolean;
  /** Subtle deterministic brightness jitter per voxel for tactile handcrafted richness */
  colorJitter?: number;
  /** Emissive/unshaded flag (skips faceShade/AO for glowing crystal cores) */
  unshaded?: boolean;
}

function voxelHash(x: number, y: number, z: number): number {
  let n = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
  n = (n ^ (n >>> 13)) >>> 0;
  return ((Math.imul(n, 1274126177) >>> 0) % 1000) / 1000;
}

export function meshVoxelGrid(grid: VoxelGrid, options: MeshOptions = {}): VoxelMeshData {
  const voxelSize = options.voxelSize ?? 1;
  const enableAO = options.enableAO ?? true;
  const colorJitter = options.colorJitter ?? 0.04;
  const unshaded = options.unshaded ?? false;

  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  let faceCount = 0;

  for (const [k, colorIdx] of grid.entries()) {
    const firstComma = k.indexOf(',');
    const secondComma = k.indexOf(',', firstComma + 1);
    const x = parseInt(k.slice(0, firstComma), 10);
    const y = parseInt(k.slice(firstComma + 1, secondComma), 10);
    const z = parseInt(k.slice(secondComma + 1), 10);

    const baseColor = grid.getColor(colorIdx);
    const jitter = unshaded ? 1 : 1 + (voxelHash(x, y, z) - 0.5) * 2 * colorJitter;

    for (let f = 0; f < 6; f++) {
      const face = FACES[f];
      const nx = x + face.dir[0];
      const ny = y + face.dir[1];
      const nz = z + face.dir[2];

      // Cull internal shared faces
      if (grid.has(nx, ny, nz)) continue;

      const baseVertex = positions.length / 3;
      const shade = unshaded ? 1 : face.faceShade;
      const aos: [number, number, number, number] = [1, 1, 1, 1];

      for (let c = 0; c < 4; c++) {
        const corner = face.corners[c];
        positions.push(
          (x + corner[0]) * voxelSize,
          (y + corner[1]) * voxelSize,
          (z + corner[2]) * voxelSize
        );
        normals.push(face.dir[0], face.dir[1], face.dir[2]);

        let ao = 1.0;
        if (enableAO && !unshaded) {
          const [s1, s2, cr] = face.aoOffsets[c];
          ao = computeVertexAO(
            grid.has(x + s1[0], y + s1[1], z + s1[2]),
            grid.has(x + s2[0], y + s2[1], z + s2[2]),
            grid.has(x + cr[0], y + cr[1], z + cr[2])
          );
        }
        aos[c] = ao;

        const mul = shade * ao * jitter;
        colors.push(
          Math.min(1, baseColor.r * mul),
          Math.min(1, baseColor.g * mul),
          Math.min(1, baseColor.b * mul)
        );
      }

      // Flip quad diagonal to avoid interpolation anisotropy artifacts on AO corners
      if (aos[0] + aos[2] < aos[1] + aos[3]) {
        indices.push(baseVertex + 1, baseVertex + 2, baseVertex + 3);
        indices.push(baseVertex + 1, baseVertex + 3, baseVertex + 0);
      } else {
        indices.push(baseVertex + 0, baseVertex + 1, baseVertex + 2);
        indices.push(baseVertex + 0, baseVertex + 2, baseVertex + 3);
      }

      faceCount++;
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    colors: new Float32Array(colors),
    indices: new Uint32Array(indices),
    faceCount,
    voxelCount: grid.size,
  };
}
