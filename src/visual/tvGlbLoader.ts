import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Tv3DLoadInfo } from '../types/music';

export interface ProcessedRetroTv {
  root: THREE.Group;
  screenAnchor: THREE.Object3D;
  videoSurfaceMesh: THREE.Mesh;
  videoSurfaceMaterial: THREE.MeshStandardMaterial;
  screenMaterials: THREE.MeshStandardMaterial[];
  screenWidth: number;
  screenHeight: number;
  info: Tv3DLoadInfo;
  dispose: () => void;
}

const TARGET_TV_HEIGHT = 0.66;

function getMaterialsArray(
  mat: THREE.Material | THREE.Material[]
): THREE.Material[] {
  return Array.isArray(mat) ? mat : [mat];
}

function forceOpaqueTvMaterial(material: THREE.Material): void {
  material.transparent = false;
  material.opacity = 1.0;
  material.depthWrite = true;
  material.depthTest = true;
  material.alphaTest = 0;
  material.needsUpdate = true;

  if (material instanceof THREE.MeshStandardMaterial) {
    material.envMapIntensity = Math.max(material.envMapIntensity ?? 1, 0.9);
  }
}

function computeTransformedVertexBox(
  object: THREE.Object3D,
  rootInverse?: THREE.Matrix4
): THREE.Box3 {
  object.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const mat = new THREE.Matrix4();

  object.traverse((child) => {
    if (child instanceof THREE.Mesh && child.visible && child.geometry) {
      const pos = child.geometry.getAttribute('position');
      if (!pos) return;
      if (rootInverse) {
        mat.multiplyMatrices(rootInverse, child.matrixWorld);
      } else {
        mat.copy(child.matrixWorld);
      }
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mat);
        box.expandByPoint(v);
      }
    }
  });

  return box;
}

function hasValidUvSpread(geometry: THREE.BufferGeometry): boolean {
  const uv = geometry.getAttribute('uv');
  if (!uv || uv.count < 3) return false;
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    const v = uv.getY(i);
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  return maxU - minU > 0.05 && maxV - minV > 0.05;
}

function estimateMeshFrontNormal(mesh: THREE.Mesh): THREE.Vector3 {
  mesh.updateMatrixWorld(true);
  const normalAttr = mesh.geometry.getAttribute('normal');
  const accum = new THREE.Vector3(0, 0, 1);

  if (normalAttr && normalAttr.count > 0) {
    accum.set(0, 0, 0);
    const nMat = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
    const v = new THREE.Vector3();
    for (let i = 0; i < normalAttr.count; i++) {
      v.fromBufferAttribute(normalAttr, i).applyMatrix3(nMat).normalize();
      accum.add(v);
    }
    accum.y = 0;
    if (accum.lengthSq() > 1e-4) {
      accum.normalize();
      return accum;
    }
  }

  return new THREE.Vector3(0, 0, 1);
}

/**
 * Procesa una escena GLTF de televisor retro (`Old_TV_fJOAh4.glb` o similar):
 * 1. Oculta el nodo `Land` o cualquier malla con material `a`.
 * 2. Desactiva/elimina luces (`isLight`) y cámaras (`isCamera`) embebidas.
 * 3. Fuerza renderizado sólido opaco (`transparent = false`, `depthWrite = true`) en todos los materiales.
 * 4. Aísla el nodo `TV`, orienta su pantalla hacia +Z, normaliza escala y apoya su base en Y = 0.
 * 5. Calcula las dimensiones y centro exacto de la pantalla (`Material.023` / cavidad CRT `tv`).
 */
export function processRetroTvScene(
  rawScene: THREE.Group,
  sourceName: string,
  isCustomGlb: boolean
): ProcessedRetroTv {
  const detectedMaterials = new Set<string>();
  const nodesToRemove: THREE.Object3D[] = [];
  let mat023Mesh: THREE.Mesh | null = null;
  let mat022Mesh: THREE.Mesh | null = null;
  let innerTvScreenMesh: THREE.Mesh | null = null;
  const screenMaterials: THREE.MeshStandardMaterial[] = [];

  rawScene.traverse((node) => {
    const asAny = node as unknown as { isLight?: boolean; isCamera?: boolean };
    if (
      asAny.isLight ||
      asAny.isCamera ||
      /^(Camera|Area|Light|Point)/i.test(node.name)
    ) {
      if (!(node instanceof THREE.Mesh)) {
        node.visible = false;
        nodesToRemove.push(node);
        return;
      }
    }

    if (node.name === 'Land') {
      node.visible = false;
      return;
    }

    if (node instanceof THREE.Mesh) {
      const mats = getMaterialsArray(node.material);
      if (mats.some((m) => (m.name || '') === 'a')) {
        node.visible = false;
        return;
      }

      node.castShadow = true;
      node.receiveShadow = true;

      for (const m of mats) {
        const matName = m.name || 'material';
        detectedMaterials.add(matName);
        forceOpaqueTvMaterial(m);

        if (matName === 'Material.023') {
          mat023Mesh = node;
          if (m instanceof THREE.MeshStandardMaterial) {
            screenMaterials.push(m);
          }
        } else if (matName === 'Material.022') {
          mat022Mesh = node;
        } else if (matName === 'tv') {
          innerTvScreenMesh = node;
          if (m instanceof THREE.MeshStandardMaterial) {
            screenMaterials.push(m);
          }
        }
      }
    }
  });

  for (const rem of nodesToRemove) {
    rem.parent?.remove(rem);
  }

  // Aislar nodo 'TV' (o crear grupo con las mallas visibles restantes)
  const isolatedTv = rawScene.getObjectByName('TV');
  const tvAssembly = new THREE.Group();
  tvAssembly.name = 'tv_isolated_assembly';

  if (isolatedTv) {
    isolatedTv.updateMatrixWorld(true);
    tvAssembly.add(isolatedTv);
  } else {
    rawScene.updateMatrixWorld(true);
    tvAssembly.add(rawScene);
  }

  const root = new THREE.Group();
  root.name = 'retro_tv_root';
  root.add(tvAssembly);
  root.updateMatrixWorld(true);

  // Determinar normal frontal para girar la pantalla hacia +Z
  const refFrontMesh = mat022Mesh ?? mat023Mesh;
  if (refFrontMesh) {
    const frontNormal = estimateMeshFrontNormal(refFrontMesh);
    // Queremos alinear frontNormal con +Z (0, 0, 1)
    const yawToPlusZ = Math.atan2(-frontNormal.x, frontNormal.z);
    // Ajustar a rotación limpia en Y
    tvAssembly.rotation.y += yawToPlusZ;
    tvAssembly.updateMatrixWorld(true);
  }

  // Calcular Box3 exacto por vértices y apoyar base en Y = 0 centrado en XZ
  const preBox = computeTransformedVertexBox(tvAssembly);
  const preSize = preBox.getSize(new THREE.Vector3());
  const scale = preSize.y > 1e-4 ? TARGET_TV_HEIGHT / preSize.y : 1;

  tvAssembly.scale.multiplyScalar(scale);
  tvAssembly.updateMatrixWorld(true);

  const scaledBox = computeTransformedVertexBox(tvAssembly);
  const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
  tvAssembly.position.x -= scaledCenter.x;
  tvAssembly.position.z -= scaledCenter.z;
  tvAssembly.position.y -= scaledBox.min.y;
  tvAssembly.updateMatrixWorld(true);

  // Medir la pantalla exacta (Material.023 + cavidad CRT `tv` si está anidada dentro)
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();

  const mat023Box = mat023Mesh
    ? computeTransformedVertexBox(mat023Mesh, rootInv)
    : computeTransformedVertexBox(tvAssembly, rootInv);

  const innerBox = innerTvScreenMesh
    ? computeTransformedVertexBox(innerTvScreenMesh, rootInv)
    : null;

  // Si `tv` está anidado dentro del marco `Material.023`, usar esa apertura CRT exacta;
  // si no, ajustar dentro de `Material.023` respetando su ancho y alto mundial.
  let screenWidth: number;
  let screenHeight: number;
  let screenCenterX: number;
  let screenCenterY: number;
  let screenFrontZ: number;

  const mat023Size = mat023Box.getSize(new THREE.Vector3());
  const mat023Center = mat023Box.getCenter(new THREE.Vector3());

  if (innerBox && !innerBox.isEmpty()) {
    const innerSize = innerBox.getSize(new THREE.Vector3());
    const innerCenter = innerBox.getCenter(new THREE.Vector3());
    screenWidth = Math.max(0.18, innerSize.x * 0.95);
    screenHeight = Math.max(0.14, innerSize.y * 0.94);
    screenCenterX = innerCenter.x;
    screenCenterY = innerCenter.y;
    screenFrontZ = Math.max(innerBox.max.z, mat023Box.max.z - 0.005) + 0.002;
  } else {
    screenWidth = Math.max(0.24, mat023Size.x * 0.82);
    screenHeight = Math.max(0.18, mat023Size.y * 0.8);
    screenCenterX = mat023Center.x;
    screenCenterY = mat023Center.y;
    screenFrontZ = mat023Box.max.z + 0.003;
  }

  // Plano dedicado con UVs limpios [0..1] para mostrar VideoTexture o cristal CRT oscuro
  const videoSurfaceMaterial = new THREE.MeshStandardMaterial({
    name: 'tv_video_surface_mat',
    color: 0x05070c,
    roughness: 0.14,
    metalness: 0.08,
    emissive: 0x000000,
    emissiveIntensity: 0,
    transparent: false,
    opacity: 1.0,
    depthWrite: true,
  });

  const videoSurfaceGeom = new THREE.PlaneGeometry(screenWidth, screenHeight);
  const videoSurfaceMesh = new THREE.Mesh(
    videoSurfaceGeom,
    videoSurfaceMaterial
  );
  videoSurfaceMesh.name = 'tv_video_surface_mesh';
  videoSurfaceMesh.position.set(screenCenterX, screenCenterY, screenFrontZ);
  videoSurfaceMesh.castShadow = false;
  videoSurfaceMesh.receiveShadow = false;
  root.add(videoSurfaceMesh);

  // Ancla 3D para posicionar exactamente el iframe de YouTube mediante CSS3DRenderer
  const screenAnchor = new THREE.Object3D();
  screenAnchor.name = 'tv_youtube_screen_anchor';
  screenAnchor.position.set(screenCenterX, screenCenterY, screenFrontZ + 0.001);
  screenAnchor.userData = {
    screenWidth,
    screenHeight,
    mat023HasValidUvs: mat023Mesh
      ? hasValidUvSpread((mat023Mesh as THREE.Mesh).geometry)
      : false,
  };
  root.add(screenAnchor);

  const info: Tv3DLoadInfo = {
    sourceName,
    isCustomGlb,
    detectedMaterials: Array.from(detectedMaterials),
    screenWidth,
    screenHeight,
    statusMessage: `TV lista (${screenWidth.toFixed(2)} × ${screenHeight.toFixed(2)} m)`,
  };

  const dispose = () => {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = getMaterialsArray(obj.material);
        for (const m of mats) {
          m.dispose();
        }
      }
    });
  };

  return {
    root,
    screenAnchor,
    videoSurfaceMesh,
    videoSurfaceMaterial,
    screenMaterials,
    screenWidth,
    screenHeight,
    info,
    dispose,
  };
}

export function createBuiltInFallbackTv(): ProcessedRetroTv {
  const group = new THREE.Group();
  const tvNode = new THREE.Group();
  tvNode.name = 'TV';

  const cabinetMat = new THREE.MeshStandardMaterial({
    name: 't1',
    color: 0x3b2a1f,
    roughness: 0.55,
  });
  const bezelMat = new THREE.MeshStandardMaterial({
    name: 'Material.023',
    color: 0x111318,
    roughness: 0.38,
  });

  const cabinet = new THREE.Mesh(
    new THREE.BoxGeometry(1.12, 0.88, 0.68),
    cabinetMat
  );
  cabinet.position.set(0, 0.44, -0.02);

  const bezel = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 0.7, 0.04),
    bezelMat
  );
  bezel.position.set(0, 0.45, 0.32);

  tvNode.add(cabinet, bezel);
  group.add(tvNode);

  return processRetroTvScene(group, 'TV Retro (integrada)', false);
}

export async function loadRetroTvFromGlbBuffer(
  buffer: ArrayBuffer,
  sourceName: string,
  isCustomGlb: boolean
): Promise<ProcessedRetroTv> {
  const loader = new GLTFLoader();
  return new Promise<ProcessedRetroTv>((resolve, reject) => {
    loader.parse(
      buffer,
      '',
      (gltf) => {
        try {
          resolve(processRetroTvScene(gltf.scene, sourceName, isCustomGlb));
        } catch (err) {
          reject(err);
        }
      },
      (err) => {
        reject(
          err instanceof Error
            ? err
            : new Error('No se pudo analizar el archivo .GLB del televisor.')
        );
      }
    );
  });
}

export async function loadRetroTvFromGlbFile(
  file: File
): Promise<ProcessedRetroTv> {
  const buffer = await file.arrayBuffer();
  return loadRetroTvFromGlbBuffer(buffer, file.name, true);
}

export async function loadRetroTvFromGlbUrl(
  url: string,
  sourceName = 'Old_TV_fJOAh4.glb',
  isCustomGlb = false
): Promise<ProcessedRetroTv> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`No se pudo descargar ${sourceName} (${response.status})`);
  }
  const buffer = await response.arrayBuffer();
  return loadRetroTvFromGlbBuffer(buffer, sourceName, isCustomGlb);
}
