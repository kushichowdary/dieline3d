import * as THREE from 'three';
import { ParsedDieline, UVRect } from '../utils/dielineParser';

export type MaterialMode = 'dieline' | 'kraft' | 'white';

export interface FoldAngles {
  sideDeg: number;
  dustDeg: number;
  backDeg: number;
  glueDeg: number;
  lidDeg: number;
  tuckDeg: number;
  standDeg: number;
  stageIndex: 1 | 2 | 3;
  stageLabel: string;
}

export interface BoxRig {
  root: THREE.Group;
  innerAssembly: THREE.Group;
  pivots: {
    leftSide: THREE.Group;
    rightSide: THREE.Group;
    back: THREE.Group;
    glueFlap: THREE.Group;
    topLeftDust: THREE.Group;
    bottomLeftDust: THREE.Group;
    topRightDust: THREE.Group;
    bottomRightDust: THREE.Group;
    topLid: THREE.Group;
    topTuck: THREE.Group;
    bottomBase: THREE.Group;
    bottomTuck: THREE.Group;
  };
  lineGroupList: THREE.Object3D[];
  outerMeshes: THREE.Mesh[];
  materials: {
    dielineOuter: THREE.MeshStandardMaterial;
    kraftOuter: THREE.MeshStandardMaterial;
    whiteOuter: THREE.MeshStandardMaterial;
    kraftInner: THREE.MeshStandardMaterial;
    whiteInner: THREE.MeshStandardMaterial;
    edgeKraft: THREE.MeshStandardMaterial;
    edgeWhite: THREE.MeshStandardMaterial;
    cutLine: THREE.LineBasicMaterial;
    creaseLine: THREE.LineBasicMaterial;
  };
  textures: THREE.Texture[];
  geometries: THREE.BufferGeometry[];
  setMaterialMode: (mode: MaterialMode) => void;
  setShowLines: (visible: boolean) => void;
  applyFold: (progress: number) => FoldAngles;
  dispose: () => void;
}

// Reusable math objects to avoid GC pressure during animation
const _boundsBox = new THREE.Box3();

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

/**
 * Computes exact staged angles (degrees) from normalized fold progress [0..1]:
 *   0% – 35%: Side walls and inner dust flaps fold up 90°.
 *  35% – 70%: Back main wall and glue flap fold 90° to close the box tube.
 *  70% – 100%: Top lid, bottom base, and tuck flaps fold 90° and tuck neatly.
 */
export function computeFoldAngles(progress: number): FoldAngles {
  const p = Math.max(0, Math.min(1, progress));

  // Stage 1: Side walls fold first, dust flaps lead smoothly inward
  const sideT = smoothstep(0.0, 0.35, p);
  const dustT = smoothstep(0.05, 0.34, p);

  // Stage 2: Back wall folds over sides; glue flap tucks slightly ahead to clear side wall
  const glueT = smoothstep(0.32, 0.56, p);
  const backT = smoothstep(0.35, 0.70, p);

  // Stage 3: Top/bottom tuck flaps begin curling slightly before lids fully close
  const lidT = smoothstep(0.70, 0.94, p);
  const tuckT = smoothstep(0.74, 1.0, p);

  // Smoothly stand the carton upright during the closing half so the front face displays toward camera
  const standT = easeOutCubic(Math.max(0, Math.min(1, (p - 0.58) / 0.38)));

  let stageIndex: 1 | 2 | 3 = 1;
  let stageLabel = 'Sides & dust flaps';
  if (p >= 0.70) {
    stageIndex = 3;
    stageLabel = 'Lids & tuck closure';
  } else if (p >= 0.35) {
    stageIndex = 2;
    stageLabel = 'Main body & glue seam';
  }

  return {
    sideDeg: sideT * 90,
    dustDeg: dustT * 90,
    backDeg: backT * 90,
    glueDeg: glueT * 90,
    lidDeg: lidT * 90,
    tuckDeg: tuckT * 90,
    standDeg: standT * 90,
    stageIndex,
    stageLabel,
  };
}

/**
 * Generates procedural paperboard/cardboard textures (color map + subtle fiber roughness map).
 */
function createPaperboardTextures(
  kind: 'kraft' | 'white',
  maxAnisotropy: number,
): { colorMap: THREE.CanvasTexture; bumpMap: THREE.CanvasTexture } {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  // Deterministic pseudo-random generator for stable repeatable fiber grain
  let seed = kind === 'kraft' ? 41923 : 92817;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  if (kind === 'kraft') {
    cCtx.fillStyle = '#bc9668';
    cCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    // Subtle horizontal pulp streak variation
    for (let y = 0; y < size; y += 2) {
      const shift = Math.round((rand() - 0.5) * 14);
      cCtx.fillStyle =
        shift > 0 ? `rgba(220, 190, 145, ${0.03 + rand() * 0.05})` : `rgba(110, 78, 42, ${0.03 + rand() * 0.05})`;
      cCtx.fillRect(0, y, size, 2);

      const bv = 128 + shift * 2;
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(0, y, size, 2);
    }

    // Cellulose fibers & dark specks
    for (let i = 0; i < 3600; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const len = 3 + rand() * 14;
      const angle = (rand() - 0.5) * 0.45;
      const dark = rand() > 0.35;
      cCtx.strokeStyle = dark
        ? `rgba(88, 60, 32, ${0.08 + rand() * 0.14})`
        : `rgba(232, 208, 174, ${0.08 + rand() * 0.12})`;
      cCtx.lineWidth = 0.7 + rand() * 0.8;
      cCtx.beginPath();
      cCtx.moveTo(x, y);
      cCtx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
      cCtx.stroke();

      const bs = dark ? 105 : 152;
      bCtx.strokeStyle = `rgba(${bs},${bs},${bs},0.35)`;
      bCtx.lineWidth = 0.9;
      bCtx.beginPath();
      bCtx.moveTo(x, y);
      bCtx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
      bCtx.stroke();
    }

    // Tiny recycled flecks
    for (let i = 0; i < 650; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 0.5 + rand() * 1.1;
      cCtx.fillStyle = `rgba(68, 45, 24, ${0.18 + rand() * 0.25})`;
      cCtx.fillRect(x, y, r, r);
    }
  } else {
    // Coated Matte White packaging board
    cCtx.fillStyle = '#eceef1';
    cCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    for (let i = 0; i < 2200; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const w = 1 + rand() * 3;
      const shade = 228 + Math.round(rand() * 20);
      cCtx.fillStyle = `rgba(${shade},${shade},${shade + 2},0.32)`;
      cCtx.fillRect(x, y, w, 1);

      const bv = 122 + Math.round(rand() * 12);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x, y, w, 1);
    }
  }

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.RepeatWrapping;
  colorMap.anisotropy = maxAnisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAnisotropy;

  return { colorMap, bumpMap };
}

/**
 * Builds an extruded flat panel resting in local XZ space (y in [0..thickness]),
 * with exact non-mirrored UVs for the outer +Y face, split material groups:
 *   0 = outer (+Y) face
 *   1 = inner (-Y) face
 *   2 = cut side edge
 */
function buildPanelGeometry(
  pointsXZ: [number, number][],
  thickness: number,
  uvBounds: { xMin: number; xMax: number; zMin: number; zMax: number },
  uvRect: UVRect,
  shapeBuilder?: (shape: THREE.Shape) => void,
): { geometry: THREE.BufferGeometry; outlinePts: THREE.Vector3[] } {
  const shape = new THREE.Shape();
  if (shapeBuilder) {
    shapeBuilder(shape);
  } else {
    // Shape XY uses (x, -z) so after rotateX(-PI/2) it lands accurately on (x, z)
    shape.moveTo(pointsXZ[0][0], -pointsXZ[0][1]);
    for (let i = 1; i < pointsXZ.length; i++) {
      shape.lineTo(pointsXZ[i][0], -pointsXZ[i][1]);
    }
    shape.closePath();
  }

  const extruded = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 10,
  });

  // Transform so extrusion runs along +Y (from y=0 inner face to y=thickness outer face)
  extruded.rotateX(-Math.PI / 2);

  // Convert to non-indexed so we can classify each triangle cleanly into outer / inner / edge
  const nonIndexed = extruded.toNonIndexed();
  extruded.dispose();

  nonIndexed.computeVertexNormals();

  const pos = nonIndexed.attributes.position as THREE.BufferAttribute;
  const norm = nonIndexed.attributes.normal as THREE.BufferAttribute;
  const uvArr = new Float32Array(pos.count * 2);

  const spanX = Math.max(1e-5, uvBounds.xMax - uvBounds.xMin);
  const spanZ = Math.max(1e-5, uvBounds.zMax - uvBounds.zMin);

  const triCount = Math.floor(pos.count / 3);
  const outerIdx: number[] = [];
  const innerIdx: number[] = [];
  const edgeIdx: number[] = [];

  // Reorder vertices into [outer..., inner..., edge...] so groups are contiguous
  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3;
    const ny = (norm.getY(i0) + norm.getY(i0 + 1) + norm.getY(i0 + 2)) / 3;
    if (ny > 0.6) {
      outerIdx.push(i0, i0 + 1, i0 + 2);
    } else if (ny < -0.6) {
      innerIdx.push(i0, i0 + 1, i0 + 2);
    } else {
      edgeIdx.push(i0, i0 + 1, i0 + 2);
    }
  }

  const ordered = [...outerIdx, ...innerIdx, ...edgeIdx];
  const newPos = new Float32Array(ordered.length * 3);
  const newNorm = new Float32Array(ordered.length * 3);

  for (let i = 0; i < ordered.length; i++) {
    const src = ordered[i];
    const x = pos.getX(src);
    const y = pos.getY(src);
    const z = pos.getZ(src);
    newPos[i * 3] = x;
    newPos[i * 3 + 1] = y;
    newPos[i * 3 + 2] = z;

    newNorm[i * 3] = norm.getX(src);
    newNorm[i * 3 + 1] = norm.getY(src);
    newNorm[i * 3 + 2] = norm.getZ(src);

    const tx = Math.max(0, Math.min(1, (x - uvBounds.xMin) / spanX));
    const tz = Math.max(0, Math.min(1, (z - uvBounds.zMin) / spanZ));
    uvArr[i * 2] = uvRect.u0 + tx * (uvRect.u1 - uvRect.u0);
    // zMin is north/top of dieline (v1), zMax is south/bottom (v0)
    uvArr[i * 2 + 1] = uvRect.v1 + tz * (uvRect.v0 - uvRect.v1);
  }

  const finalGeo = new THREE.BufferGeometry();
  finalGeo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
  finalGeo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
  finalGeo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));

  finalGeo.clearGroups();
  if (outerIdx.length > 0) finalGeo.addGroup(0, outerIdx.length, 0);
  if (innerIdx.length > 0) finalGeo.addGroup(outerIdx.length, innerIdx.length, 1);
  if (edgeIdx.length > 0) finalGeo.addGroup(outerIdx.length + innerIdx.length, edgeIdx.length, 2);

  finalGeo.computeBoundingBox();
  finalGeo.computeBoundingSphere();

  nonIndexed.dispose();

  // Extract clean contour points along top outer surface for CAD cut-edge lines
  const outlinePts: THREE.Vector3[] = [];
  const samplePts = shape.getPoints(16);
  for (const pt of samplePts) {
    outlinePts.push(new THREE.Vector3(pt.x, thickness + 0.0025, -pt.y));
  }

  return { geometry: finalGeo, outlinePts };
}

/**
 * Helper to create a rounded tuck-flap THREE.Shape in local (x, -z) space.
 */
function buildTuckShape(
  halfW: number,
  tuckH: number,
  isTop: boolean,
): (shape: THREE.Shape) => void {
  const inset = halfW * 0.04;
  const r = Math.min(tuckH * 0.42, (halfW - inset) * 0.35);

  return (shape: THREE.Shape) => {
    if (isTop) {
      // Hinge at z = 0 (shape y = 0), extends toward -z (shape y = +tuckH)
      shape.moveTo(-halfW + inset, 0);
      shape.lineTo(-halfW + inset, tuckH - r);
      shape.quadraticCurveTo(-halfW + inset, tuckH, -halfW + inset + r, tuckH);
      shape.lineTo(halfW - inset - r, tuckH);
      shape.quadraticCurveTo(halfW - inset, tuckH, halfW - inset, tuckH - r);
      shape.lineTo(halfW - inset, 0);
      shape.closePath();
    } else {
      // Hinge at z = 0 (shape y = 0), extends toward +z (shape y = -tuckH)
      shape.moveTo(-halfW + inset, 0);
      shape.lineTo(halfW - inset, 0);
      shape.lineTo(halfW - inset, -tuckH + r);
      shape.quadraticCurveTo(halfW - inset, -tuckH, halfW - inset - r, -tuckH);
      shape.lineTo(-halfW + inset + r, -tuckH);
      shape.quadraticCurveTo(-halfW + inset, -tuckH, -halfW + inset, -tuckH + r);
      shape.closePath();
    }
  };
}

/**
 * Constructs the full hierarchical 3D Straight Tuck-End box rig from a ParsedDieline.
 */
export function buildFoldableBox(
  dieline: ParsedDieline,
  maxAnisotropy = 4,
): BoxRig {
  const { width: W, height: H, depth: D, dustFlapHeight: dustH, tuckFlapHeight: tuckH, glueFlapWidth: G, thickness: T } =
    dieline.dimensions;
  const { uvs } = dieline;

  const textures: THREE.Texture[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const lineGroupList: THREE.Object3D[] = [];
  const outerMeshes: THREE.Mesh[] = [];

  // Create dieline image texture
  const dielineTex = new THREE.CanvasTexture(dieline.sourceCanvas);
  dielineTex.colorSpace = THREE.SRGBColorSpace;
  dielineTex.anisotropy = maxAnisotropy;
  dielineTex.minFilter = THREE.LinearMipmapLinearFilter;
  dielineTex.magFilter = THREE.LinearFilter;
  dielineTex.needsUpdate = true;
  textures.push(dielineTex);

  // Create procedural Kraft & Matte White paperboard textures
  const kraftMaps = createPaperboardTextures('kraft', maxAnisotropy);
  const whiteMaps = createPaperboardTextures('white', maxAnisotropy);
  textures.push(kraftMaps.colorMap, kraftMaps.bumpMap, whiteMaps.colorMap, whiteMaps.bumpMap);

  const dielineOuter = new THREE.MeshStandardMaterial({
    map: dielineTex,
    roughness: 0.72,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  const kraftOuter = new THREE.MeshStandardMaterial({
    map: kraftMaps.colorMap,
    bumpMap: kraftMaps.bumpMap,
    bumpScale: 0.012,
    roughness: 0.88,
    metalness: 0.0,
  });

  const whiteOuter = new THREE.MeshStandardMaterial({
    map: whiteMaps.colorMap,
    bumpMap: whiteMaps.bumpMap,
    bumpScale: 0.006,
    roughness: 0.74,
    metalness: 0.02,
  });

  const kraftInner = new THREE.MeshStandardMaterial({
    map: kraftMaps.colorMap,
    color: 0xd9c2a3,
    roughness: 0.92,
    metalness: 0.0,
  });

  const whiteInner = new THREE.MeshStandardMaterial({
    color: 0xe6e8eb,
    roughness: 0.88,
    metalness: 0.0,
  });

  const edgeKraft = new THREE.MeshStandardMaterial({
    color: 0x8d6e4a,
    roughness: 0.94,
    metalness: 0.0,
  });

  const edgeWhite = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.88,
    metalness: 0.0,
  });

  const cutLineMat = new THREE.LineBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.92,
  });

  const creaseLineMat = new THREE.LineBasicMaterial({
    color: 0x22c55e,
    transparent: true,
    opacity: 0.95,
  });

  const makePanel = (
    name: string,
    pointsXZ: [number, number][],
    uvBounds: { xMin: number; xMax: number; zMin: number; zMax: number },
    uvRect: UVRect,
    creaseSegments: [THREE.Vector3, THREE.Vector3][] = [],
    shapeBuilder?: (shape: THREE.Shape) => void,
    skipCutIndices: number[] = [],
  ): THREE.Group => {
    const group = new THREE.Group();
    group.name = name;

    const { geometry, outlinePts } = buildPanelGeometry(
      pointsXZ,
      T,
      uvBounds,
      uvRect,
      shapeBuilder,
    );
    geometries.push(geometry);

    const mesh = new THREE.Mesh(geometry, [dielineOuter, whiteInner, edgeWhite]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `${name}_mesh`;
    group.add(mesh);
    outerMeshes.push(mesh);

    // Cut contour line segments (red)
    if (outlinePts.length > 1) {
      const cutPositions: number[] = [];
      for (let i = 0; i < outlinePts.length - 1; i++) {
        if (skipCutIndices.includes(i)) continue;
        const a = outlinePts[i];
        const b = outlinePts[i + 1];
        cutPositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
      if (cutPositions.length > 0) {
        const cutGeo = new THREE.BufferGeometry();
        cutGeo.setAttribute('position', new THREE.Float32BufferAttribute(cutPositions, 3));
        geometries.push(cutGeo);
        const cutLines = new THREE.LineSegments(cutGeo, cutLineMat);
        cutLines.name = `${name}_cut`;
        group.add(cutLines);
        lineGroupList.push(cutLines);
      }
    }

    // Crease hinge line segments (green) — visible on both outer & inner faces
    if (creaseSegments.length > 0) {
      const creasePos: number[] = [];
      for (const [a, b] of creaseSegments) {
        // Outer top crease
        creasePos.push(a.x, T + 0.003, a.z, b.x, T + 0.003, b.z);
        // Inner bottom crease
        creasePos.push(a.x, -0.003, a.z, b.x, -0.003, b.z);
      }
      const cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute('position', new THREE.Float32BufferAttribute(creasePos, 3));
      geometries.push(cGeo);
      const creaseLines = new THREE.LineSegments(cGeo, creaseLineMat);
      creaseLines.name = `${name}_crease`;
      group.add(creaseLines);
      lineGroupList.push(creaseLines);
    }

    return group;
  };

  // Root container (handles dynamic standing tilt and Y ground contact)
  const root = new THREE.Group();
  root.name = 'Dieline3D_BoxRoot';

  const innerAssembly = new THREE.Group();
  innerAssembly.name = 'Dieline3D_Assembly';
  root.add(innerAssembly);

  const hw = W / 2;
  const hh = H / 2;

  // 1. Central Front Panel (stationary root of the pivot tree)
  const frontPanel = makePanel(
    'frontPanel',
    [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ],
    { xMin: -hw, xMax: hw, zMin: -hh, zMax: hh },
    uvs.front,
    [
      [new THREE.Vector3(-hw, 0, -hh), new THREE.Vector3(hw, 0, -hh)], // top lid crease
      [new THREE.Vector3(-hw, 0, hh), new THREE.Vector3(hw, 0, hh)], // bottom base crease
      [new THREE.Vector3(-hw, 0, -hh), new THREE.Vector3(-hw, 0, hh)], // left side crease
      [new THREE.Vector3(hw, 0, -hh), new THREE.Vector3(hw, 0, hh)], // right side crease
    ],
  );
  // Hide redundant red lines on shared crease edges of front panel
  const frontCut = frontPanel.getObjectByName('frontPanel_cut');
  if (frontCut) {
    frontCut.visible = false;
    const idx = lineGroupList.indexOf(frontCut);
    if (idx !== -1) lineGroupList.splice(idx, 1);
  }
  innerAssembly.add(frontPanel);

  // 2. Left Side Wall Pivot (hinged at x = -W/2, y = 0 inner surface)
  const leftSidePivot = new THREE.Group();
  leftSidePivot.name = 'leftSidePivot';
  leftSidePivot.position.set(-hw, 0, 0);
  innerAssembly.add(leftSidePivot);

  const leftSidePanel = makePanel(
    'leftSidePanel',
    [
      [-D, -hh],
      [0, -hh],
      [0, hh],
      [-D, hh],
    ],
    { xMin: -D, xMax: 0, zMin: -hh, zMax: hh },
    uvs.leftSide,
    [
      [new THREE.Vector3(-D, 0, -hh), new THREE.Vector3(0, 0, -hh)],
      [new THREE.Vector3(-D, 0, hh), new THREE.Vector3(0, 0, hh)],
    ],
  );
  leftSidePivot.add(leftSidePanel);

  // Left Dust Flaps (slightly inset downward along local -Y by T * 1.15 so they sit cleanly inside lids)
  const dustTaper = D * 0.12;
  const dustShoulder = D * 0.12;

  const topLeftDustPivot = new THREE.Group();
  topLeftDustPivot.name = 'topLeftDustPivot';
  topLeftDustPivot.position.set(0, -T * 1.12, -hh);
  leftSidePivot.add(topLeftDustPivot);

  const topLeftDustPanel = makePanel(
    'topLeftDustPanel',
    [
      [-D, 0],
      [-D + dustShoulder, -dustH],
      [-dustTaper, -dustH],
      [0, 0],
    ],
    { xMin: -D, xMax: 0, zMin: -dustH, zMax: 0 },
    uvs.topLeftDust,
  );
  topLeftDustPivot.add(topLeftDustPanel);

  const bottomLeftDustPivot = new THREE.Group();
  bottomLeftDustPivot.name = 'bottomLeftDustPivot';
  bottomLeftDustPivot.position.set(0, -T * 1.12, hh);
  leftSidePivot.add(bottomLeftDustPivot);

  const bottomLeftDustPanel = makePanel(
    'bottomLeftDustPanel',
    [
      [-D, 0],
      [0, 0],
      [-dustTaper, dustH],
      [-D + dustShoulder, dustH],
    ],
    { xMin: -D, xMax: 0, zMin: 0, zMax: dustH },
    uvs.bottomLeftDust,
  );
  bottomLeftDustPivot.add(bottomLeftDustPanel);

  // 3. Right Side Wall Pivot (hinged at x = +W/2, y = 0 inner surface)
  const rightSidePivot = new THREE.Group();
  rightSidePivot.name = 'rightSidePivot';
  rightSidePivot.position.set(hw, 0, 0);
  innerAssembly.add(rightSidePivot);

  const rightSidePanel = makePanel(
    'rightSidePanel',
    [
      [0, -hh],
      [D, -hh],
      [D, hh],
      [0, hh],
    ],
    { xMin: 0, xMax: D, zMin: -hh, zMax: hh },
    uvs.rightSide,
    [
      [new THREE.Vector3(0, 0, -hh), new THREE.Vector3(D, 0, -hh)],
      [new THREE.Vector3(0, 0, hh), new THREE.Vector3(D, 0, hh)],
      [new THREE.Vector3(D, 0, -hh), new THREE.Vector3(D, 0, hh)],
    ],
  );
  rightSidePivot.add(rightSidePanel);

  // Right Dust Flaps
  const topRightDustPivot = new THREE.Group();
  topRightDustPivot.name = 'topRightDustPivot';
  topRightDustPivot.position.set(0, -T * 1.12, -hh);
  rightSidePivot.add(topRightDustPivot);

  const topRightDustPanel = makePanel(
    'topRightDustPanel',
    [
      [0, 0],
      [dustTaper, -dustH],
      [D - dustShoulder, -dustH],
      [D, 0],
    ],
    { xMin: 0, xMax: D, zMin: -dustH, zMax: 0 },
    uvs.topRightDust,
  );
  topRightDustPivot.add(topRightDustPanel);

  const bottomRightDustPivot = new THREE.Group();
  bottomRightDustPivot.name = 'bottomRightDustPivot';
  bottomRightDustPivot.position.set(0, -T * 1.12, hh);
  rightSidePivot.add(bottomRightDustPivot);

  const bottomRightDustPanel = makePanel(
    'bottomRightDustPanel',
    [
      [0, 0],
      [D, 0],
      [D - dustShoulder, dustH],
      [dustTaper, dustH],
    ],
    { xMin: 0, xMax: D, zMin: 0, zMax: dustH },
    uvs.bottomRightDust,
  );
  bottomRightDustPivot.add(bottomRightDustPanel);

  // 4. Back Panel Pivot (child of Right Side Wall at x = +D)
  const backPivot = new THREE.Group();
  backPivot.name = 'backPivot';
  backPivot.position.set(D, 0, 0);
  rightSidePivot.add(backPivot);

  const backPanel = makePanel(
    'backPanel',
    [
      [0, -hh],
      [W, -hh],
      [W, hh],
      [0, hh],
    ],
    { xMin: 0, xMax: W, zMin: -hh, zMax: hh },
    uvs.back,
    [[new THREE.Vector3(W, 0, -hh), new THREE.Vector3(W, 0, hh)]],
  );
  backPivot.add(backPanel);

  // 5. Glue Flap Pivot (child of Back Panel at x = +W, tucked slightly inward to clear left side)
  const glueFlapPivot = new THREE.Group();
  glueFlapPivot.name = 'glueFlapPivot';
  glueFlapPivot.position.set(W - T * 0.6, -T * 1.1, 0);
  backPivot.add(glueFlapPivot);

  const glueSlope = Math.min(G * 0.42, H * 0.14);
  const gluePanel = makePanel(
    'gluePanel',
    [
      [0, -hh],
      [G, -hh + glueSlope],
      [G, hh - glueSlope],
      [0, hh],
    ],
    { xMin: 0, xMax: G, zMin: -hh, zMax: hh },
    uvs.glueFlap,
  );
  glueFlapPivot.add(gluePanel);

  // 6. Top Lid Pivot (child of Front Panel at z = -H/2)
  const topLidPivot = new THREE.Group();
  topLidPivot.name = 'topLidPivot';
  topLidPivot.position.set(0, 0, -hh);
  innerAssembly.add(topLidPivot);

  const topLidPanel = makePanel(
    'topLidPanel',
    [
      [-hw, -D],
      [hw, -D],
      [hw, 0],
      [-hw, 0],
    ],
    { xMin: -hw, xMax: hw, zMin: -D, zMax: 0 },
    uvs.topLid,
    [[new THREE.Vector3(-hw, 0, -D), new THREE.Vector3(hw, 0, -D)]],
  );
  topLidPivot.add(topLidPanel);

  // 7. Top Tuck Flap Pivot (child of Top Lid at z = -D, inset inside back panel)
  const topTuckPivot = new THREE.Group();
  topTuckPivot.name = 'topTuckPivot';
  topTuckPivot.position.set(0, -T * 1.25, -D + T * 0.6);
  topLidPivot.add(topTuckPivot);

  const topTuckPanel = makePanel(
    'topTuckPanel',
    [],
    { xMin: -hw, xMax: hw, zMin: -tuckH, zMax: 0 },
    uvs.topTuck,
    [],
    buildTuckShape(hw, tuckH, true),
  );
  topTuckPivot.add(topTuckPanel);

  // 8. Bottom Base Pivot (child of Front Panel at z = +H/2)
  const bottomBasePivot = new THREE.Group();
  bottomBasePivot.name = 'bottomBasePivot';
  bottomBasePivot.position.set(0, 0, hh);
  innerAssembly.add(bottomBasePivot);

  const bottomBasePanel = makePanel(
    'bottomBasePanel',
    [
      [-hw, 0],
      [hw, 0],
      [hw, D],
      [-hw, D],
    ],
    { xMin: -hw, xMax: hw, zMin: 0, zMax: D },
    uvs.bottomBase,
    [[new THREE.Vector3(-hw, 0, D), new THREE.Vector3(hw, 0, D)]],
  );
  bottomBasePivot.add(bottomBasePanel);

  // 9. Bottom Tuck Flap Pivot (child of Bottom Base at z = +D, inset inside back panel)
  const bottomTuckPivot = new THREE.Group();
  bottomTuckPivot.name = 'bottomTuckPivot';
  bottomTuckPivot.position.set(0, -T * 1.25, D - T * 0.6);
  bottomBasePivot.add(bottomTuckPivot);

  const bottomTuckPanel = makePanel(
    'bottomTuckPanel',
    [],
    { xMin: -hw, xMax: hw, zMin: 0, zMax: tuckH },
    uvs.bottomTuck,
    [],
    buildTuckShape(hw, tuckH, false),
  );
  bottomTuckPivot.add(bottomTuckPanel);

  // Material switching helper (updates faces & edges in place with zero geometry rebuild)
  const setMaterialMode = (mode: MaterialMode) => {
    const outerMat =
      mode === 'dieline' ? dielineOuter : mode === 'kraft' ? kraftOuter : whiteOuter;
    const innerMat = mode === 'kraft' ? kraftInner : whiteInner;
    const edgeMat = mode === 'kraft' ? edgeKraft : edgeWhite;

    for (const mesh of outerMeshes) {
      mesh.material = [outerMat, innerMat, edgeMat];
    }
  };

  const setShowLines = (visible: boolean) => {
    for (const line of lineGroupList) {
      line.visible = visible;
    }
  };

  // Apply fold angles and keep bottom bounding box flush on y = 0 ground plane
  const applyFold = (progress: number): FoldAngles => {
    const angles = computeFoldAngles(progress);

    const sideRad = THREE.MathUtils.degToRad(angles.sideDeg);
    const dustRad = THREE.MathUtils.degToRad(angles.dustDeg);
    const backRad = THREE.MathUtils.degToRad(angles.backDeg);
    const glueRad = THREE.MathUtils.degToRad(angles.glueDeg);
    const lidRad = THREE.MathUtils.degToRad(angles.lidDeg);
    const tuckRad = THREE.MathUtils.degToRad(angles.tuckDeg);
    const standRad = THREE.MathUtils.degToRad(angles.standDeg);

    const dustT = angles.dustDeg / 90;
    const glueT = angles.glueDeg / 90;
    const tuckT = angles.tuckDeg / 90;

    // Side walls fold downward inward toward -Y
    leftSidePivot.rotation.z = sideRad;
    rightSidePivot.rotation.z = -sideRad;

    // Dust flaps fold inward perpendicular to side walls; ease strictly inside lids by T*1.15
    topLeftDustPivot.position.set(0, -T * 1.04 * dustT, -hh + T * 1.15 * dustT);
    bottomLeftDustPivot.position.set(0, -T * 1.04 * dustT, hh - T * 1.15 * dustT);
    topRightDustPivot.position.set(0, -T * 1.04 * dustT, -hh + T * 1.15 * dustT);
    bottomRightDustPivot.position.set(0, -T * 1.04 * dustT, hh - T * 1.15 * dustT);

    topLeftDustPivot.rotation.x = -dustRad;
    bottomLeftDustPivot.rotation.x = dustRad;
    topRightDustPivot.rotation.x = -dustRad;
    bottomRightDustPivot.rotation.x = dustRad;

    // Back wall folds around right side to seal box tube; glue flap clears inside left wall
    backPivot.rotation.z = -backRad;
    glueFlapPivot.position.set(W - T * 1.15 * glueT, -T * 0.2 * glueT, 0);
    glueFlapPivot.rotation.z = -glueRad;

    // Top lid & bottom base fold over dust flaps; tuck flaps clear strictly inside back wall
    topLidPivot.rotation.x = -lidRad;
    topTuckPivot.position.set(0, -T * 1.12 * tuckT, -D + T * 1.18 * tuckT);
    topTuckPivot.rotation.x = -tuckRad;

    bottomBasePivot.rotation.x = lidRad;
    bottomTuckPivot.position.set(0, -T * 1.12 * tuckT, D - T * 1.18 * tuckT);
    bottomTuckPivot.rotation.x = tuckRad;

    // Smoothly orient carton upright as it closes so the Front face faces camera (+Z)
    innerAssembly.rotation.x = standRad;

    // Reset root offset and ground dynamically to y = 0, centered over shadow disc & grid
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    _boundsBox.setFromObject(innerAssembly);
    const centerX = (_boundsBox.min.x + _boundsBox.max.x) * 0.5;
    const centerZ = (_boundsBox.min.z + _boundsBox.max.z) * 0.5;
    root.position.set(-centerX, -_boundsBox.min.y, -centerZ);

    return angles;
  };

  // Initialize flat
  applyFold(0);

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    textures.forEach((t) => t.dispose());
    dielineOuter.dispose();
    kraftOuter.dispose();
    whiteOuter.dispose();
    kraftInner.dispose();
    whiteInner.dispose();
    edgeKraft.dispose();
    edgeWhite.dispose();
    cutLineMat.dispose();
    creaseLineMat.dispose();
  };

  return {
    root,
    innerAssembly,
    pivots: {
      leftSide: leftSidePivot,
      rightSide: rightSidePivot,
      back: backPivot,
      glueFlap: glueFlapPivot,
      topLeftDust: topLeftDustPivot,
      bottomLeftDust: bottomLeftDustPivot,
      topRightDust: topRightDustPivot,
      bottomRightDust: bottomRightDustPivot,
      topLid: topLidPivot,
      topTuck: topTuckPivot,
      bottomBase: bottomBasePivot,
      bottomTuck: bottomTuckPivot,
    },
    lineGroupList,
    outerMeshes,
    materials: {
      dielineOuter,
      kraftOuter,
      whiteOuter,
      kraftInner,
      whiteInner,
      edgeKraft,
      edgeWhite,
      cutLine: cutLineMat,
      creaseLine: creaseLineMat,
    },
    textures,
    geometries,
    setMaterialMode,
    setShowLines,
    applyFold,
    dispose,
  };
}
