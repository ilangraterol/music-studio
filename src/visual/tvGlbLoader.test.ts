import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import * as THREE from 'three';
import {
  createBuiltInFallbackTv,
  loadRetroTvFromGlbBuffer,
  processRetroTvScene,
} from './tvGlbLoader';

test('processRetroTvScene oculta Land/material a, elimina luces/cámaras, fuerza materiales opacos y apoya base en Y=0', () => {
  const root = new THREE.Group();

  const land = new THREE.Mesh(
    new THREE.BoxGeometry(27, 0.1, 27),
    new THREE.MeshStandardMaterial({ name: 'a' })
  );
  land.name = 'Land';

  const cam = new THREE.PerspectiveCamera();
  cam.name = 'Camera';
  const pointLight = new THREE.PointLight();
  pointLight.name = 'Point';

  const tv = new THREE.Group();
  tv.name = 'TV';

  const bezelMat = new THREE.MeshStandardMaterial({
    name: 'Material.023',
    transparent: true,
    opacity: 0.4,
    depthWrite: false,
  });
  const cabinetMat = new THREE.MeshStandardMaterial({
    name: 'Material.022',
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
  });
  const innerScreenMat = new THREE.MeshStandardMaterial({
    name: 'tv',
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
  });

  const cabinetMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 1.2, 0.8),
    cabinetMat
  );
  cabinetMesh.position.set(0, 1.6, 0);

  const bezelMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 0.9, 0.05),
    bezelMat
  );
  bezelMesh.position.set(0, 1.65, 0.41);

  const innerMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.0, 0.72, 0.02),
    innerScreenMat
  );
  innerMesh.position.set(0, 1.65, 0.42);

  tv.add(cabinetMesh, bezelMesh, innerMesh);
  root.add(land, cam, pointLight, tv);

  const processed = processRetroTvScene(root, 'TestTV.glb', true);

  assert.equal(land.visible, false, 'Land debe quedar oculto');
  assert.equal(
    root.getObjectByName('Camera'),
    undefined,
    'La cámara embebida debe eliminarse'
  );
  assert.equal(
    root.getObjectByName('Point'),
    undefined,
    'La luz embebida debe eliminarse'
  );

  for (const mat of [bezelMat, cabinetMat, innerScreenMat]) {
    assert.equal(mat.transparent, false);
    assert.equal(mat.opacity, 1);
    assert.equal(mat.depthWrite, true);
  }

  const tvBox = new THREE.Box3().setFromObject(processed.root);
  assert.ok(
    Math.abs(tvBox.min.y) < 0.01,
    `Base de la TV debe quedar en Y=0, obtuvo ${tvBox.min.y}`
  );
  assert.ok(processed.screenWidth > 0.2);
  assert.ok(processed.screenHeight > 0.15);

  processed.dispose();
});

test('Old_TV_fJOAh4.glb real se carga limpio sin Land ni luces y con dimensiones CRT válidas', async () => {
  const glbPath = path.resolve(process.cwd(), 'Old_TV_fJOAh4.glb');
  const buf = await fs.readFile(glbPath);
  const arrayBuf = buf.buffer.slice(
    buf.byteOffset,
    buf.byteOffset + buf.byteLength
  );

  const processed = await loadRetroTvFromGlbBuffer(
    arrayBuf,
    'Old_TV_fJOAh4.glb',
    false
  );

  assert.ok(
    processed.info.detectedMaterials.includes('Material.023'),
    'Debe detectar Material.023'
  );
  assert.ok(
    processed.info.detectedMaterials.includes('Material.022'),
    'Debe detectar Material.022'
  );
  assert.ok(
    !processed.info.detectedMaterials.includes('a'),
    'No debe incluir material a (Land oculto)'
  );

  processed.root.traverse((obj) => {
    const asAny = obj as unknown as { isLight?: boolean; isCamera?: boolean };
    assert.ok(!asAny.isLight, 'No deben quedar luces embebidas');
    assert.ok(!asAny.isCamera, 'No deben quedar cámaras embebidas');
    if (obj instanceof THREE.Mesh) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        assert.equal(m.transparent, false);
        assert.equal(m.depthWrite, true);
      }
    }
  });

  processed.root.updateMatrixWorld(true);
  const tvBox = new THREE.Box3();
  const v = new THREE.Vector3();
  processed.root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.visible) {
      const pos = obj.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
        tvBox.expandByPoint(v);
      }
    }
  });
  assert.ok(Math.abs(tvBox.min.y) < 0.015);
  assert.ok(processed.screenWidth > 0.35 && processed.screenWidth < 1.2);
  assert.ok(processed.screenHeight > 0.25 && processed.screenHeight < 0.9);

  processed.dispose();
});

test('createBuiltInFallbackTv genera geometría válida con apoyo en Y=0', () => {
  const fallback = createBuiltInFallbackTv();
  const box = new THREE.Box3().setFromObject(fallback.root);
  assert.ok(Math.abs(box.min.y) < 0.01);
  assert.ok(fallback.screenWidth > 0.2);
  assert.ok(fallback.screenHeight > 0.15);
  fallback.dispose();
});
