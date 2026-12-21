import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { isBlackKey } from './canvasRenderer';
import type { Piano3DLoadInfo } from '../types/music';

export interface AnimatedPianoKey {
  midi: number;
  isBlack: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  baseColor: THREE.Color;
  pivotX: number;
  pivotY: number;
  pivotZ: number;
  width: number;
  length: number;
  currentAngle: number;
  targetAngle: number;
  currentEmissive: number;
  targetEmissive: number;
}

export interface ProcessedGrandPiano {
  root: THREE.Group;
  keys: AnimatedPianoKey[];
  chairMeshes: THREE.Object3D[];
  keyboardCenter: THREE.Vector3;
  keyboardWidth: number;
  keyboardY: number;
  keyboardFrontZ: number;
  info: Piano3DLoadInfo;
  dispose: () => void;
}

interface IslandData {
  triIndices: number[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  cx: number;
  cy: number;
  cz: number;
  dx: number;
  dy: number;
  dz: number;
}

class UnionFind {
  private parent: Int32Array;
  private rank: Uint8Array;

  constructor(size: number) {
    this.parent = new Int32Array(size);
    this.rank = new Uint8Array(size);
    for (let i = 0; i < size; i++) {
      this.parent[i] = i;
    }
  }

  public find(x: number): number {
    let root = x;
    while (this.parent[root] !== root) {
      root = this.parent[root];
    }
    let curr = x;
    while (curr !== root) {
      const next = this.parent[curr];
      this.parent[curr] = root;
      curr = next;
    }
    return root;
  }

  public union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (this.rank[ra] < this.rank[rb]) {
      this.parent[ra] = rb;
    } else if (this.rank[ra] > this.rank[rb]) {
      this.parent[rb] = ra;
    } else {
      this.parent[rb] = ra;
      this.rank[ra]++;
    }
  }
}

function getMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) * 0.5
    : sorted[mid];
}

function buildGeometryFromTriangles(
  sourcePos: Float32Array,
  sourceNorm: Float32Array | null,
  sourceUv: Float32Array | null,
  sourceColor: Float32Array | null,
  colorItemSize: number,
  sourceIndices: Uint32Array | Uint16Array | null,
  triIndices: number[],
  pivotOffset?: { x: number; y: number; z: number }
): THREE.BufferGeometry {
  const vertCount = triIndices.length * 3;
  const outPos = new Float32Array(vertCount * 3);
  const outNorm = sourceNorm ? new Float32Array(vertCount * 3) : null;
  const outUv = sourceUv ? new Float32Array(vertCount * 2) : null;
  const outColor = sourceColor
    ? new Float32Array(vertCount * colorItemSize)
    : null;

  const ox = pivotOffset?.x ?? 0;
  const oy = pivotOffset?.y ?? 0;
  const oz = pivotOffset?.z ?? 0;

  let writePos = 0;
  let writeUv = 0;
  let writeColor = 0;

  for (let i = 0; i < triIndices.length; i++) {
    const t = triIndices[i];
    for (let corner = 0; corner < 3; corner++) {
      const idx = sourceIndices ? sourceIndices[t * 3 + corner] : t * 3 + corner;

      outPos[writePos] = sourcePos[idx * 3] - ox;
      outPos[writePos + 1] = sourcePos[idx * 3 + 1] - oy;
      outPos[writePos + 2] = sourcePos[idx * 3 + 2] - oz;

      if (outNorm && sourceNorm) {
        outNorm[writePos] = sourceNorm[idx * 3];
        outNorm[writePos + 1] = sourceNorm[idx * 3 + 1];
        outNorm[writePos + 2] = sourceNorm[idx * 3 + 2];
      }
      writePos += 3;

      if (outUv && sourceUv) {
        outUv[writeUv] = sourceUv[idx * 2];
        outUv[writeUv + 1] = sourceUv[idx * 2 + 1];
        writeUv += 2;
      }

      if (outColor && sourceColor) {
        for (let c = 0; c < colorItemSize; c++) {
          outColor[writeColor + c] = sourceColor[idx * colorItemSize + c];
        }
        writeColor += colorItemSize;
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  if (outNorm) {
    geom.setAttribute('normal', new THREE.BufferAttribute(outNorm, 3));
  } else {
    geom.computeVertexNormals();
  }
  if (outUv) {
    geom.setAttribute('uv', new THREE.BufferAttribute(outUv, 2));
  }
  if (outColor) {
    geom.setAttribute('color', new THREE.BufferAttribute(outColor, colorItemSize));
  }
  geom.computeBoundingBox();
  geom.computeBoundingSphere();
  return geom;
}

/**
 * Separa las 88 teclas fusionadas dentro de `piano_body_mt` mediante islas de conectividad
 * espacial (vértices compartidos / soldados por posición) en la zona frontal (+Z),
 * recalcula el pivote superior trasero (minZ, maxY) y reconstruye la carcasa restante.
 */
export function separatePianoKeysFromBodyGeometry(
  sourceGeometry: THREE.BufferGeometry,
  bodyMaterial: THREE.Material,
  meshToRootMatrix: THREE.Matrix4
): {
  bodyGeometry: THREE.BufferGeometry;
  keyMeshes: AnimatedPianoKey[];
} {
  const posAttr = sourceGeometry.getAttribute('position');
  if (!posAttr) {
    return {
      bodyGeometry: sourceGeometry.clone(),
      keyMeshes: [],
    };
  }

  const normAttr = sourceGeometry.getAttribute('normal') || null;
  const uvAttr = sourceGeometry.getAttribute('uv') || null;
  const colorAttr = sourceGeometry.getAttribute('color') || null;
  const indexAttr = sourceGeometry.getIndex();

  const vertCount = posAttr.count;
  const transformedPos = new Float32Array(vertCount * 3);
  const transformedNorm = normAttr ? new Float32Array(vertCount * 3) : null;
  const rawUv = uvAttr ? new Float32Array(vertCount * 2) : null;
  const colorItemSize = colorAttr ? colorAttr.itemSize : 3;
  const rawColor = colorAttr
    ? new Float32Array(vertCount * colorItemSize)
    : null;

  const normalMat = new THREE.Matrix3().getNormalMatrix(meshToRootMatrix);
  const tmpVec = new THREE.Vector3();

  let bodyMinX = Infinity;
  let bodyMaxX = -Infinity;
  let bodyMinY = Infinity;
  let bodyMaxY = -Infinity;
  let bodyMinZ = Infinity;
  let bodyMaxZ = -Infinity;

  for (let i = 0; i < vertCount; i++) {
    tmpVec.fromBufferAttribute(posAttr, i).applyMatrix4(meshToRootMatrix);
    transformedPos[i * 3] = tmpVec.x;
    transformedPos[i * 3 + 1] = tmpVec.y;
    transformedPos[i * 3 + 2] = tmpVec.z;

    if (tmpVec.x < bodyMinX) bodyMinX = tmpVec.x;
    if (tmpVec.x > bodyMaxX) bodyMaxX = tmpVec.x;
    if (tmpVec.y < bodyMinY) bodyMinY = tmpVec.y;
    if (tmpVec.y > bodyMaxY) bodyMaxY = tmpVec.y;
    if (tmpVec.z < bodyMinZ) bodyMinZ = tmpVec.z;
    if (tmpVec.z > bodyMaxZ) bodyMaxZ = tmpVec.z;

    if (normAttr && transformedNorm) {
      tmpVec.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat).normalize();
      transformedNorm[i * 3] = tmpVec.x;
      transformedNorm[i * 3 + 1] = tmpVec.y;
      transformedNorm[i * 3 + 2] = tmpVec.z;
    }

    if (uvAttr && rawUv) {
      rawUv[i * 2] = uvAttr.getX(i);
      rawUv[i * 2 + 1] = uvAttr.getY(i);
    }

    if (colorAttr && rawColor) {
      rawColor[i * colorItemSize] = colorAttr.getX(i);
      rawColor[i * colorItemSize + 1] = colorAttr.getY(i);
      rawColor[i * colorItemSize + 2] = colorAttr.getZ(i);
      if (colorItemSize === 4) {
        rawColor[i * colorItemSize + 3] = colorAttr.getW(i);
      }
    }
  }

  const bodySizeX = Math.max(1e-4, bodyMaxX - bodyMinX);
  const bodySizeY = Math.max(1e-4, bodyMaxY - bodyMinY);
  const bodySizeZ = Math.max(1e-4, bodyMaxZ - bodyMinZ);

  const sourceIndices = indexAttr
    ? (indexAttr.array as Uint16Array | Uint32Array)
    : null;
  const triCount = sourceIndices
    ? Math.floor(sourceIndices.length / 3)
    : Math.floor(vertCount / 3);

  // Soldadura espacial de vértices para soportar normales divididas o costuras UV
  // Escala fina relativa al ancho (~0.01%) para no unir teclas adyacentes muy próximas
  const quantScale = 10000 / bodySizeX;
  const spatialMap = new Map<string, number>();
  const vertToWelded = new Int32Array(vertCount);
  let nextWeldId = 0;

  for (let i = 0; i < vertCount; i++) {
    const qx = Math.round(transformedPos[i * 3] * quantScale);
    const qy = Math.round(transformedPos[i * 3 + 1] * quantScale);
    const qz = Math.round(transformedPos[i * 3 + 2] * quantScale);
    const key = `${qx}_${qy}_${qz}`;
    let wid = spatialMap.get(key);
    if (wid === undefined) {
      wid = nextWeldId++;
      spatialMap.set(key, wid);
    }
    vertToWelded[i] = wid;
  }

  const uf = new UnionFind(nextWeldId);
  for (let t = 0; t < triCount; t++) {
    const i0 = sourceIndices ? sourceIndices[t * 3] : t * 3;
    const i1 = sourceIndices ? sourceIndices[t * 3 + 1] : t * 3 + 1;
    const i2 = sourceIndices ? sourceIndices[t * 3 + 2] : t * 3 + 2;
    const w0 = vertToWelded[i0];
    const w1 = vertToWelded[i1];
    const w2 = vertToWelded[i2];
    uf.union(w0, w1);
    uf.union(w1, w2);
  }

  const islandMap = new Map<number, IslandData>();
  for (let t = 0; t < triCount; t++) {
    const i0 = sourceIndices ? sourceIndices[t * 3] : t * 3;
    const i1 = sourceIndices ? sourceIndices[t * 3 + 1] : t * 3 + 1;
    const i2 = sourceIndices ? sourceIndices[t * 3 + 2] : t * 3 + 2;
    const rootId = uf.find(vertToWelded[i0]);

    let island = islandMap.get(rootId);
    if (!island) {
      island = {
        triIndices: [],
        minX: Infinity,
        maxX: -Infinity,
        minY: Infinity,
        maxY: -Infinity,
        minZ: Infinity,
        maxZ: -Infinity,
        cx: 0,
        cy: 0,
        cz: 0,
        dx: 0,
        dy: 0,
        dz: 0,
      };
      islandMap.set(rootId, island);
    }

    island.triIndices.push(t);
    const corners = [i0, i1, i2];
    for (let c = 0; c < 3; c++) {
      const idx = corners[c];
      const vx = transformedPos[idx * 3];
      const vy = transformedPos[idx * 3 + 1];
      const vz = transformedPos[idx * 3 + 2];
      if (vx < island.minX) island.minX = vx;
      if (vx > island.maxX) island.maxX = vx;
      if (vy < island.minY) island.minY = vy;
      if (vy > island.maxY) island.maxY = vy;
      if (vz < island.minZ) island.minZ = vz;
      if (vz > island.maxZ) island.maxZ = vz;
    }
  }

  const allIslands = Array.from(islandMap.values());
  allIslands.forEach((isl) => {
    isl.cx = (isl.minX + isl.maxX) * 0.5;
    isl.cy = (isl.minY + isl.maxY) * 0.5;
    isl.cz = (isl.minZ + isl.maxZ) * 0.5;
    isl.dx = isl.maxX - isl.minX;
    isl.dy = isl.maxY - isl.minY;
    isl.dz = isl.maxZ - isl.minZ;
  });

  // Filtro proporcional de teclas individuales en la zona frontal (+Z)
  const frontThresholdZ = bodyMinZ + bodySizeZ * 0.42;
  const rawCandidates = allIslands.filter((isl) => {
    if (isl.triIndices.length < 4) return false;
    const isTinyWidth = isl.dx < bodySizeX * 0.003 || isl.dx > bodySizeX * 0.032;
    const isTinyDepth = isl.dz < bodySizeX * 0.03 || isl.dz > bodySizeX * 0.25;
    const isTooTall = isl.dy < bodySizeX * 0.002 || isl.dy > bodySizeX * 0.09;
    if (isTinyWidth || isTinyDepth || isTooTall) return false;
    if (isl.dz <= isl.dx * 1.3) return false; // Las teclas son alargadas en Z
    if (isl.maxZ < frontThresholdZ) return false; // Zona frontal del teclado (+Z)
    return true;
  });

  // Agrupar alrededor de la banda dominante Y y Z trasera (minZ compartida por blancas y negras)
  let selectedIslands = rawCandidates;
  if (rawCandidates.length > 0) {
    const medianCy = getMedian(rawCandidates.map((i) => i.cy));
    const medianMinZ = getMedian(rawCandidates.map((i) => i.minZ));

    const bandFiltered = rawCandidates.filter(
      (isl) =>
        Math.abs(isl.cy - medianCy) <= bodySizeX * 0.05 &&
        Math.abs(isl.minZ - medianMinZ) <= bodySizeX * 0.08
    );

    if (bandFiltered.length >= 24) {
      const sortedWidths = bandFiltered.map((i) => i.dx).sort((a, b) => a - b);
      const p75Width = sortedWidths[Math.floor(sortedWidths.length * 0.75)] || 0;
      const widthFiltered =
        p75Width > 0
          ? bandFiltered.filter((isl) => isl.dx <= p75Width * 1.45)
          : bandFiltered;
      selectedIslands =
        widthFiltered.length >= 24 ? widthFiltered : bandFiltered;
    }

    if (selectedIslands.length > 88) {
      selectedIslands = [...selectedIslands]
        .sort(
          (a, b) =>
            Math.abs(a.cy - medianCy) +
            Math.abs(a.minZ - medianMinZ) -
            (Math.abs(b.cy - medianCy) + Math.abs(b.minZ - medianMinZ))
        )
        .slice(0, 88);
    }
  }

  // Ordenar de izquierda a derecha según centroide en eje X
  selectedIslands.sort((a, b) => a.cx - b.cx);

  const selectedSet = new Set<IslandData>(selectedIslands);
  const bodyTriIndices: number[] = [];
  for (const isl of allIslands) {
    if (!selectedSet.has(isl)) {
      for (let i = 0; i < isl.triIndices.length; i++) {
        bodyTriIndices.push(isl.triIndices[i]);
      }
    }
  }

  const bodyGeometry = buildGeometryFromTriangles(
    transformedPos,
    transformedNorm,
    rawUv,
    rawColor,
    colorItemSize,
    sourceIndices,
    bodyTriIndices
  );

  const baseStdMat =
    bodyMaterial instanceof THREE.MeshStandardMaterial
      ? bodyMaterial
      : new THREE.MeshStandardMaterial({
          name: bodyMaterial.name || 'piano_body_mt',
          color: 0x16181e,
          roughness: 0.18,
          metalness: 0.08,
        });

  const keyMeshes: AnimatedPianoKey[] = selectedIslands.map((isl, idx) => {
    const midi =
      selectedIslands.length === 88
        ? 21 + idx
        : Math.round(
            21 +
              (idx / Math.max(1, selectedIslands.length - 1)) * (108 - 21)
          );

    // Pivote en el borde trasero superior (eje X centro, eje Y máximo, eje Z mínimo)
    const pivotX = isl.cx;
    const pivotY = isl.maxY;
    const pivotZ = isl.minZ;

    const keyGeom = buildGeometryFromTriangles(
      transformedPos,
      transformedNorm,
      rawUv,
      rawColor,
      colorItemSize,
      sourceIndices,
      isl.triIndices,
      { x: pivotX, y: pivotY, z: pivotZ }
    );

    const keyMat = baseStdMat.clone();
    keyMat.name = `${baseStdMat.name}_key_${midi}`;
    keyMat.transparent = false;
    keyMat.opacity = 1.0;
    keyMat.depthWrite = true;
    keyMat.depthTest = true;
    keyMat.alphaTest = 0;
    keyMat.emissive = new THREE.Color(0x000000);
    keyMat.emissiveIntensity = 0;
    keyMat.needsUpdate = true;

    const keyMesh = new THREE.Mesh(keyGeom, keyMat);
    keyMesh.name = `piano_key_${midi}`;
    keyMesh.position.set(pivotX, pivotY, pivotZ);
    keyMesh.castShadow = true;
    keyMesh.receiveShadow = true;

    return {
      midi,
      isBlack: isBlackKey(midi),
      mesh: keyMesh,
      material: keyMat,
      baseColor: keyMat.color.clone(),
      pivotX,
      pivotY,
      pivotZ,
      width: isl.dx,
      length: isl.dz,
      currentAngle: 0,
      targetAngle: 0,
      currentEmissive: 0,
      targetEmissive: 0,
    };
  });

  return { bodyGeometry, keyMeshes };
}

function getMaterialsArray(
  mat: THREE.Material | THREE.Material[]
): THREE.Material[] {
  return Array.isArray(mat) ? mat : [mat];
}

export function enhancePbrMaterial(material: THREE.Material): void {
  const name = material.name || '';

  // Corrección obligatoria de transparencia (alphaMode: BLEND -> opaco con Z-buffer)
  if (name === 'piano_logo_mt') {
    material.transparent = true;
    material.depthWrite = false;
    material.depthTest = true;
  } else {
    material.transparent = false;
    material.opacity = 1.0;
    material.depthWrite = true;
    material.depthTest = true;
    material.alphaTest = 0;
  }
  material.needsUpdate = true;

  if (!(material instanceof THREE.MeshStandardMaterial)) return;

  if (name === 'piano_body_mt') {
    material.envMapIntensity = Math.max(material.envMapIntensity ?? 1, 1.35);
    if (material.roughness > 0.45 && !material.roughnessMap) {
      material.roughness = 0.14;
    }
  } else if (name === 'piano_metal_mt') {
    material.envMapIntensity = Math.max(material.envMapIntensity ?? 1, 1.5);
    if (!material.metalnessMap && material.metalness < 0.7) {
      material.metalness = 0.88;
    }
    if (!material.roughnessMap && material.roughness > 0.45) {
      material.roughness = 0.24;
    }
  } else if (name === 'piano_velvet_mt') {
    material.roughness = Math.max(material.roughness, 0.85);
    material.metalness = 0;
  } else if (name === 'piano_wood_mt') {
    material.envMapIntensity = 0.85;
  } else if (name === 'piano_logo_mt') {
    material.envMapIntensity = 1.4;
  }
}

/**
 * Recorre la escena con scene.traverse() identificando partes EXCLUSIVAMENTE por
 * mesh.material.name, separa las 88 teclas de piano_body_mt, normaliza el modelo
 * centrado en (0, 0, 0) apoyado en Y = 0 con un ancho de teclado de ~1.22 unidades.
 */
export function processGrandPianoScene(
  rawScene: THREE.Group,
  sourceName: string,
  isCustomGlb: boolean
): ProcessedGrandPiano {
  const root = new THREE.Group();
  root.name = 'grand_piano_root';
  root.add(rawScene);
  root.updateMatrixWorld(true);

  // Normalización provisional para trabajar en unidades métricas estables
  const initialBox = new THREE.Box3().setFromObject(root);
  const initialSize = initialBox.getSize(new THREE.Vector3());
  const initialCenter = initialBox.getCenter(new THREE.Vector3());
  const provisionalScale = 1.48 / Math.max(initialSize.x, 1e-4);

  rawScene.scale.multiplyScalar(provisionalScale);
  rawScene.position.set(
    -initialCenter.x * provisionalScale,
    -initialBox.min.y * provisionalScale,
    -initialCenter.z * provisionalScale
  );
  root.updateMatrixWorld(true);

  const detectedMaterials = new Set<string>();
  const chairMeshes: THREE.Object3D[] = [];
  const bodyTargets: { mesh: THREE.Mesh; material: THREE.Material }[] = [];

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;

    const mats = getMaterialsArray(obj.material);
    for (const mat of mats) {
      const matName = mat.name || '';
      if (matName) {
        detectedMaterials.add(matName);
      }
      enhancePbrMaterial(mat);

      if (matName === 'chair_mt') {
        chairMeshes.push(obj);
      }
      if (matName === 'piano_body_mt') {
        bodyTargets.push({ mesh: obj, material: mat });
      }
    }
  });

  const keysGroup = new THREE.Group();
  keysGroup.name = 'piano_keys_group';
  root.add(keysGroup);

  const extractedKeys: AnimatedPianoKey[] = [];
  const rootWorldInv = root.matrixWorld.clone().invert();

  for (const { mesh, material } of bodyTargets) {
    const meshToRoot = rootWorldInv.clone().multiply(mesh.matrixWorld);
    const { bodyGeometry, keyMeshes } = separatePianoKeysFromBodyGeometry(
      mesh.geometry,
      material,
      meshToRoot
    );

    if (keyMeshes.length > 0) {
      const newBodyMesh = new THREE.Mesh(bodyGeometry, material);
      newBodyMesh.name = 'piano_body_shell';
      newBodyMesh.castShadow = true;
      newBodyMesh.receiveShadow = true;
      root.add(newBodyMesh);

      // Ocultamos el mesh fusionado original para reemplazarlo por carcasa + 88 teclas
      mesh.visible = false;
      mesh.geometry.dispose();

      for (const k of keyMeshes) {
        keysGroup.add(k.mesh);
        extractedKeys.push(k);
      }
    } else {
      bodyGeometry.dispose();
    }
  }

  // Reordenar todas las teclas encontradas de izquierda a derecha por si había múltiples submeshes
  extractedKeys.sort((a, b) => a.pivotX - b.pivotX);
  extractedKeys.forEach((k, idx) => {
    const midi =
      extractedKeys.length === 88
        ? 21 + idx
        : Math.round(
            21 + (idx / Math.max(1, extractedKeys.length - 1)) * (108 - 21)
          );
    k.midi = midi;
    k.isBlack = isBlackKey(midi);
    k.mesh.name = `piano_key_${midi}`;
  });

  // Calibración final de escala: ancho del teclado ~ 1.22 unidades en X
  let keyboardWidth = 1.22;
  if (extractedKeys.length >= 2) {
    const first = extractedKeys[0];
    const last = extractedKeys[extractedKeys.length - 1];
    const rawKeysWidth = Math.max(
      0.1,
      last.pivotX + last.width * 0.5 - (first.pivotX - first.width * 0.5)
    );
    const targetScale = 1.22 / rawKeysWidth;
    root.scale.multiplyScalar(targetScale);
    root.updateMatrixWorld(true);
  }

  // Centrado final en (0, 0, 0) apoyado en Y = 0
  const finalBox = new THREE.Box3().setFromObject(root);
  const finalCenter = finalBox.getCenter(new THREE.Vector3());
  root.position.set(
    root.position.x - finalCenter.x,
    root.position.y - finalBox.min.y,
    root.position.z - finalCenter.z
  );
  root.updateMatrixWorld(true);

  const keyboardBox = new THREE.Box3();
  const keyTmpBox = new THREE.Box3();
  const keySize = new THREE.Vector3();
  const keyWorldPos = new THREE.Vector3();
  for (const k of extractedKeys) {
    keyTmpBox.setFromObject(k.mesh);
    keyboardBox.union(keyTmpBox);
    keyTmpBox.getSize(keySize);
    k.mesh.getWorldPosition(keyWorldPos);
    k.pivotX = keyWorldPos.x;
    k.pivotY = keyWorldPos.y;
    k.pivotZ = keyWorldPos.z;
    k.width = keySize.x;
    k.length = keySize.z;
  }

  const keyboardCenter = keyboardBox.isEmpty()
    ? new THREE.Vector3(0, 0.74, 0.45)
    : keyboardBox.getCenter(new THREE.Vector3());
  if (!keyboardBox.isEmpty()) {
    keyboardWidth = keyboardBox.getSize(new THREE.Vector3()).x;
  }

  const whiteKeysCount = extractedKeys.filter((k) => !k.isBlack).length;
  const blackKeysCount = extractedKeys.length - whiteKeysCount;

  const statusMessage =
    extractedKeys.length === 88
      ? `88 teclas separadas (${whiteKeysCount} blancas, ${blackKeysCount} negras)`
      : `${extractedKeys.length} teclas detectadas (${whiteKeysCount} blancas, ${blackKeysCount} negras)`;

  const dispose = () => {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose();
        const mats = getMaterialsArray(obj.material);
        mats.forEach((m) => {
          if (m instanceof THREE.MeshStandardMaterial) {
            m.map?.dispose();
            m.normalMap?.dispose();
            m.roughnessMap?.dispose();
            m.metalnessMap?.dispose();
          }
          m.dispose();
        });
      }
    });
  };

  return {
    root,
    keys: extractedKeys,
    chairMeshes,
    keyboardCenter,
    keyboardWidth,
    keyboardY: keyboardBox.isEmpty() ? 0.74 : keyboardBox.max.y,
    keyboardFrontZ: keyboardBox.isEmpty() ? 0.56 : keyboardBox.max.z,
    info: {
      sourceName,
      isCustomGlb,
      totalKeysDetected: extractedKeys.length,
      whiteKeysCount,
      blackKeysCount,
      detectedMaterials: Array.from(detectedMaterials),
      hasChair: chairMeshes.length > 0,
      statusMessage,
    },
    dispose,
  };
}

/**
 * Construye un piano de cola compuesto de estudio con los mismos materiales nombrados
 * (`piano_body_mt`, `piano_velvet_mt`, `piano_metal_mt`, `piano_wood_mt`, `piano_logo_mt`, `chair_mt`)
 * y todas las 88 teclas fusionadas en `piano_body_mt`, pasando por el mismo algoritmo de separación.
 */
export function createBuiltInGrandPiano(): ProcessedGrandPiano {
  const sceneGroup = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    name: 'piano_body_mt',
    color: 0xffffff,
    roughness: 0.14,
    metalness: 0.08,
    vertexColors: true,
  });

  const velvetMat = new THREE.MeshStandardMaterial({
    name: 'piano_velvet_mt',
    color: 0x8b1a24,
    roughness: 0.9,
    metalness: 0.0,
  });

  const metalMat = new THREE.MeshStandardMaterial({
    name: 'piano_metal_mt',
    color: 0xd4a94f,
    roughness: 0.24,
    metalness: 0.92,
  });

  const woodMat = new THREE.MeshStandardMaterial({
    name: 'piano_wood_mt',
    color: 0x8d5730,
    roughness: 0.45,
    metalness: 0.02,
  });

  const logoMat = new THREE.MeshStandardMaterial({
    name: 'piano_logo_mt',
    color: 0xe5c16c,
    roughness: 0.22,
    metalness: 0.88,
  });

  const chairMat = new THREE.MeshStandardMaterial({
    name: 'chair_mt',
    color: 0x191b22,
    roughness: 0.34,
    metalness: 0.05,
  });

  // Helper para fusionar partes no indexadas con vertexColors en piano_body_mt
  const mergedPositions: number[] = [];
  const mergedNormals: number[] = [];
  const mergedUvs: number[] = [];
  const mergedColors: number[] = [];

  const appendGeometryToBody = (
    rawGeom: THREE.BufferGeometry,
    colorHex: number,
    matrix?: THREE.Matrix4
  ) => {
    const geom = rawGeom.index ? rawGeom.toNonIndexed() : rawGeom.clone();
    if (matrix) geom.applyMatrix4(matrix);
    geom.computeVertexNormals();

    const pos = geom.getAttribute('position');
    const norm = geom.getAttribute('normal');
    const uv = geom.getAttribute('uv');
    const c = new THREE.Color(colorHex);

    for (let i = 0; i < pos.count; i++) {
      mergedPositions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      mergedNormals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
      if (uv) {
        mergedUvs.push(uv.getX(i), uv.getY(i));
      } else {
        mergedUvs.push(0, 0);
      }
      mergedColors.push(c.r, c.g, c.b);
    }
    geom.dispose();
  };

  // 1. Silueta curva del cuerpo del piano de cola (ExtrudeGeometry)
  const rimShape = new THREE.Shape();
  rimShape.moveTo(-0.74, 0.32);
  rimShape.lineTo(0.74, 0.32);
  rimShape.lineTo(0.74, 0.08);
  rimShape.bezierCurveTo(0.72, -0.32, 0.36, -0.45, 0.34, -0.92);
  rimShape.bezierCurveTo(0.32, -1.26, -0.14, -1.36, -0.48, -1.16);
  rimShape.bezierCurveTo(-0.74, -0.98, -0.74, -0.42, -0.74, 0.32);

  const bodyRimGeom = new THREE.ExtrudeGeometry(rimShape, {
    depth: 0.28,
    bevelEnabled: true,
    bevelThickness: 0.015,
    bevelSize: 0.015,
    bevelSegments: 2,
  });
  bodyRimGeom.rotateX(Math.PI / 2);
  const rimMat = new THREE.Matrix4().makeTranslation(0, 0.94, 0);
  appendGeometryToBody(bodyRimGeom, 0x111318, rimMat);
  bodyRimGeom.dispose();

  // Tapa superior abierta en ángulo elegante (bisagra en el lado izquierdo -X)
  const lidGeom = new THREE.ExtrudeGeometry(rimShape, {
    depth: 0.025,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
  });
  lidGeom.rotateX(Math.PI / 2);
  const lidPivot = new THREE.Matrix4()
    .makeTranslation(-0.74, 0.96, 0)
    .multiply(new THREE.Matrix4().makeRotationZ(0.42))
    .multiply(new THREE.Matrix4().makeTranslation(0.74, 0, 0));
  appendGeometryToBody(lidGeom, 0x14171f, lidPivot);
  lidGeom.dispose();

  // Cama del teclado y mejillas laterales
  const keybedGeom = new THREE.BoxGeometry(1.48, 0.075, 0.36);
  appendGeometryToBody(
    keybedGeom,
    0x111318,
    new THREE.Matrix4().makeTranslation(0, 0.685, 0.44)
  );
  keybedGeom.dispose();

  const cheekGeom = new THREE.BoxGeometry(0.11, 0.14, 0.36);
  appendGeometryToBody(
    cheekGeom,
    0x111318,
    new THREE.Matrix4().makeTranslation(-0.685, 0.74, 0.44)
  );
  appendGeometryToBody(
    cheekGeom,
    0x111318,
    new THREE.Matrix4().makeTranslation(0.685, 0.74, 0.44)
  );
  cheekGeom.dispose();

  // Atril / Fallboard
  const fallboardGeom = new THREE.BoxGeometry(1.28, 0.13, 0.04);
  appendGeometryToBody(
    fallboardGeom,
    0x14171f,
    new THREE.Matrix4().makeTranslation(0, 0.81, 0.33)
  );
  fallboardGeom.dispose();

  // 3 Patas torneadas y lira de pedales
  const legGeom = new THREE.CylinderGeometry(0.048, 0.032, 0.66, 12);
  const legPositions: [number, number, number][] = [
    [-0.62, 0.33, 0.42],
    [0.62, 0.33, 0.42],
    [-0.18, 0.33, -0.96],
  ];
  for (const [lx, ly, lz] of legPositions) {
    appendGeometryToBody(
      legGeom,
      0x111318,
      new THREE.Matrix4().makeTranslation(lx, ly, lz)
    );
  }
  legGeom.dispose();

  const lyreGeom = new THREE.BoxGeometry(0.16, 0.52, 0.05);
  appendGeometryToBody(
    lyreGeom,
    0x111318,
    new THREE.Matrix4().makeTranslation(0, 0.38, 0.28)
  );
  lyreGeom.dispose();

  // 88 teclas individuales fusionadas en piano_body_mt (52 blancas + 36 negras)
  const whiteCount = 52;
  const keyboardTotalW = 1.22;
  const whiteSlotW = keyboardTotalW / whiteCount;
  const whiteW = whiteSlotW * 0.9;
  const whiteH = 0.022;
  const whiteD = 0.15;
  const blackW = whiteSlotW * 0.56;
  const blackH = 0.024;
  const blackD = 0.095;

  const whiteKeyGeom = new THREE.BoxGeometry(whiteW, whiteH, whiteD);
  const blackKeyGeom = new THREE.BoxGeometry(blackW, blackH, blackD);

  let whiteIdx = 0;
  for (let midi = 21; midi <= 108; midi++) {
    if (!isBlackKey(midi)) {
      const kx = -keyboardTotalW * 0.5 + (whiteIdx + 0.5) * whiteSlotW;
      appendGeometryToBody(
        whiteKeyGeom,
        0xf3f2ec,
        new THREE.Matrix4().makeTranslation(kx, 0.735, 0.49)
      );
      whiteIdx++;
    } else {
      const kx = -keyboardTotalW * 0.5 + whiteIdx * whiteSlotW;
      appendGeometryToBody(
        blackKeyGeom,
        0x171a21,
        new THREE.Matrix4().makeTranslation(kx, 0.752, 0.462)
      );
    }
  }
  whiteKeyGeom.dispose();
  blackKeyGeom.dispose();

  const fusedBodyGeom = new THREE.BufferGeometry();
  fusedBodyGeom.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(mergedPositions, 3)
  );
  fusedBodyGeom.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(mergedNormals, 3)
  );
  fusedBodyGeom.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(mergedUvs, 2)
  );
  fusedBodyGeom.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(mergedColors, 3)
  );

  const bodyMesh = new THREE.Mesh(fusedBodyGeom, bodyMat);
  bodyMesh.name = 'defaultMaterial';
  sceneGroup.add(bodyMesh);

  // Fieltro rojo encima del borde trasero de las teclas (piano_velvet_mt)
  const velvetMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.24, 0.012, 0.02),
    velvetMat
  );
  velvetMesh.name = 'defaultMaterial';
  velvetMesh.position.set(0, 0.755, 0.405);
  sceneGroup.add(velvetMesh);

  // Tabla armónica de madera interna (piano_wood_mt)
  const soundboardGeom = new THREE.ExtrudeGeometry(rimShape, {
    depth: 0.02,
    bevelEnabled: false,
  });
  soundboardGeom.rotateX(Math.PI / 2);
  const soundboardMesh = new THREE.Mesh(soundboardGeom, woodMat);
  soundboardMesh.name = 'defaultMaterial';
  soundboardMesh.scale.set(0.88, 1, 0.88);
  soundboardMesh.position.set(0, 0.78, -0.02);
  sceneGroup.add(soundboardMesh);

  // Arpa de bronce, cuerdas y pedales (piano_metal_mt)
  const metalGroup = new THREE.Group();
  const harpFrame = new THREE.Mesh(
    new THREE.BoxGeometry(1.06, 0.018, 0.85),
    metalMat
  );
  harpFrame.name = 'defaultMaterial';
  harpFrame.position.set(-0.04, 0.795, -0.34);
  metalGroup.add(harpFrame);

  for (let p = -1; p <= 1; p++) {
    const pedal = new THREE.Mesh(
      new THREE.BoxGeometry(0.026, 0.014, 0.09),
      metalMat
    );
    pedal.name = 'defaultMaterial';
    pedal.position.set(p * 0.055, 0.11, 0.31);
    metalGroup.add(pedal);
  }

  for (let s = 0; s < 16; s++) {
    const strLen = 0.5 + (1 - s / 15) * 0.6;
    const strMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0022, 0.0022, strLen, 6),
      metalMat
    );
    strMesh.name = 'defaultMaterial';
    strMesh.rotation.x = Math.PI / 2;
    strMesh.position.set(-0.48 + s * 0.064, 0.815, -0.05 - strLen * 0.45);
    metalGroup.add(strMesh);
  }
  sceneGroup.add(metalGroup);

  // Logotipo frontal dorado (piano_logo_mt)
  const logoMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.014, 0.008),
    logoMat
  );
  logoMesh.name = 'defaultMaterial';
  logoMesh.position.set(0, 0.82, 0.352);
  sceneGroup.add(logoMesh);

  // Taburete (chair_mt)
  const chairSeat = new THREE.Mesh(
    new THREE.BoxGeometry(0.58, 0.06, 0.32),
    chairMat
  );
  chairSeat.name = 'defaultMaterial';
  chairSeat.position.set(0, 0.49, 0.98);
  sceneGroup.add(chairSeat);

  const benchLegGeom = new THREE.BoxGeometry(0.042, 0.46, 0.042);
  const benchOffsets: [number, number][] = [
    [-0.25, 0.86],
    [0.25, 0.86],
    [-0.25, 1.1],
    [0.25, 1.1],
  ];
  for (const [bx, bz] of benchOffsets) {
    const bLeg = new THREE.Mesh(benchLegGeom, chairMat);
    bLeg.name = 'defaultMaterial';
    bLeg.position.set(bx, 0.23, bz);
    sceneGroup.add(bLeg);
  }

  return processGrandPianoScene(
    sceneGroup,
    'Piano de Cola de Estudio (integrado)',
    false
  );
}

/**
 * Carga un archivo .glb desde un ArrayBuffer (por ejemplo desde IndexedDB o lectura local).
 */
export async function loadGrandPianoFromGlbBuffer(
  buffer: ArrayBuffer,
  sourceName: string,
  isCustomGlb = true
): Promise<ProcessedGrandPiano> {
  const loader = new GLTFLoader();
  try {
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(buffer, '', (loaded) => resolve(loaded), (err) => reject(err));
    });
    return processGrandPianoScene(gltf.scene, sourceName, isCustomGlb);
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? `No se pudo importar el modelo 3D (${sourceName}): ${err.message}`
        : `No se pudo cargar el archivo ${sourceName}.`
    );
  }
}

/**
 * Carga un archivo .glb desde una URL estática del proyecto.
 */
export async function loadGrandPianoFromGlbUrl(
  url: string,
  sourceName = 'grand_piano.glb',
  isCustomGlb = false
): Promise<ProcessedGrandPiano> {
  const loader = new GLTFLoader();
  try {
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.load(
        url,
        (loaded) => resolve(loaded),
        undefined,
        (error) => reject(error)
      );
    });
    return processGrandPianoScene(gltf.scene, sourceName, isCustomGlb);
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? `No se pudo cargar el modelo 3D (${sourceName}): ${err.message}`
        : `No se pudo cargar el modelo ${sourceName}.`
    );
  }
}

/**
 * Carga un archivo .glb local mediante URL.createObjectURL(file) y GLTFLoader,
 * ejecutando la rutina de identificación por material y separación de 88 teclas.
 */
export async function loadGrandPianoFromGlbFile(
  file: File
): Promise<ProcessedGrandPiano> {
  const objectUrl = URL.createObjectURL(file);
  const loader = new GLTFLoader();

  try {
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.load(
        objectUrl,
        (loaded) => resolve(loaded),
        undefined,
        (error) => reject(error)
      );
    });

    return processGrandPianoScene(gltf.scene, file.name, true);
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? `No se pudo importar el modelo 3D (${file.name}): ${err.message}`
        : `No se pudo cargar el archivo ${file.name}.`
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
