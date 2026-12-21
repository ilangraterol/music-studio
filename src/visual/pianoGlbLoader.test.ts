import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  createBuiltInGrandPiano,
  enhancePbrMaterial,
  processGrandPianoScene,
  separatePianoKeysFromBodyGeometry,
} from './pianoGlbLoader';
import { is3DScenario } from '../types/music';
import {
  computeWaterfallNoteBarTransform,
  getTourCameraPose,
  getVisualMode3DFlags,
} from './threePianoStage';

test('separatePianoKeysFromBodyGeometry aísla 88 teclas de una geometría fusionada y recalcula pivote superior trasero', () => {
  const built = createBuiltInGrandPiano();
  assert.equal(built.keys.length, 88);
  assert.equal(built.info.whiteKeysCount, 52);
  assert.equal(built.info.blackKeysCount, 36);
  assert.equal(built.info.hasChair, true);

  // Verificar orden MIDI 21..108 de izquierda a derecha en X
  assert.equal(built.keys[0].midi, 21);
  assert.equal(built.keys[87].midi, 108);
  for (let i = 1; i < built.keys.length; i++) {
    assert.ok(
      built.keys[i].pivotX > built.keys[i - 1].pivotX,
      `La tecla ${i} debe estar a la derecha de ${i - 1}`
    );
  }

  // Verificar que el pivote de cada tecla quede en su borde trasero superior (z >= 0, y <= 0 en espacio local)
  const sampleKey = built.keys[39]; // C4 (midi 60)
  sampleKey.mesh.geometry.computeBoundingBox();
  const keyBox = sampleKey.mesh.geometry.boundingBox!;
  assert.ok(keyBox.min.z >= -0.002, 'El borde trasero local debe estar en Z >= 0');
  assert.ok(keyBox.max.y <= 0.002, 'El borde superior local debe estar en Y <= 0');

  // Verificar calibración del teclado ~1.22 unidades y apoyo en Y = 0
  assert.ok(
    Math.abs(built.keyboardWidth - 1.22) < 0.05,
    `Ancho del teclado esperado ~1.22, obtenido ${built.keyboardWidth}`
  );
  const fullBox = new THREE.Box3().setFromObject(built.root);
  assert.ok(Math.abs(fullBox.min.y) < 0.01, 'El modelo debe apoyarse en Y = 0');

  built.dispose();
});

test('processGrandPianoScene identifica partes exclusivamente por mesh.material.name incluso si todos los meshes se llaman defaultMaterial', () => {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ name: 'piano_body_mt' });
  const velvetMat = new THREE.MeshStandardMaterial({ name: 'piano_velvet_mt' });
  const chairMat = new THREE.MeshStandardMaterial({ name: 'chair_mt' });

  const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.7, 1.2), bodyMat);
  bodyMesh.name = 'defaultMaterial';
  const velvetMesh = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.02, 0.03), velvetMat);
  velvetMesh.name = 'defaultMaterial';
  const chairMesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.3), chairMat);
  chairMesh.name = 'defaultMaterial';

  group.add(bodyMesh, velvetMesh, chairMesh);

  const processed = processGrandPianoScene(group, 'test.glb', true);
  assert.ok(processed.info.detectedMaterials.includes('piano_body_mt'));
  assert.ok(processed.info.detectedMaterials.includes('piano_velvet_mt'));
  assert.ok(processed.info.detectedMaterials.includes('chair_mt'));
  assert.equal(processed.chairMeshes.length, 1);

  // Verificar separación directa de geometría sintética sin atributo tangent
  const dummyGeom = new THREE.BoxGeometry(0.02, 0.02, 0.14);
  dummyGeom.deleteAttribute('tangent');
  const res = separatePianoKeysFromBodyGeometry(
    dummyGeom,
    bodyMat,
    new THREE.Matrix4()
  );
  assert.ok(res.bodyGeometry.getAttribute('position'));
  dummyGeom.dispose();
  processed.dispose();
});

test('processGrandPianoScene normaliza modelos descentrados y reescalados manteniendo pivotes de teclas alineados', () => {
  const rawGroup = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ name: 'piano_body_mt' });
  const positions: number[] = [];
  const appendBox = (cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => {
    const g = new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
    g.translate(cx, cy, cz);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      positions.push(p.getX(i), p.getY(i), p.getZ(i));
    }
    g.dispose();
  };

  // Carcasa grande desplazada y escalada 4x
  appendBox(40, 20, -10, 6.0, 3.6, 5.2);
  // 88 teclas en frente (+Z) del cuerpo escalado 4x
  for (let i = 0; i < 88; i++) {
    const x = 40 - 2.4 + (i / 87) * 4.8;
    appendBox(x, 21.4, -7.2, 0.045, 0.08, 0.6);
  }
  const mergedGeom = new THREE.BufferGeometry();
  mergedGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  mergedGeom.computeVertexNormals();
  const mesh = new THREE.Mesh(mergedGeom, bodyMat);
  mesh.name = 'defaultMaterial';
  rawGroup.add(mesh);

  const normalized = processGrandPianoScene(rawGroup, 'scaled_shifted.glb', true);
  assert.equal(normalized.keys.length, 88);
  assert.ok(Math.abs(normalized.keyboardWidth - 1.22) < 0.05);

  const box = new THREE.Box3().setFromObject(normalized.root);
  assert.ok(Math.abs(box.min.y) < 0.01);
  assert.ok(Math.abs(normalized.keyboardCenter.x) < 0.05);
  assert.ok(normalized.keys[0].pivotX < -0.5);
  assert.ok(normalized.keys[87].pivotX > 0.5);

  normalized.dispose();
});

test('enhancePbrMaterial corrige alphaMode BLEND en materiales del piano excepto piano_logo_mt', () => {
  const opaqueNames = [
    'piano_body_mt',
    'piano_wood_mt',
    'piano_metal_mt',
    'piano_velvet_mt',
    'chair_mt',
  ];

  for (const name of opaqueNames) {
    const mat = new THREE.MeshStandardMaterial({
      name,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      depthTest: false,
      alphaTest: 0.25,
    });
    enhancePbrMaterial(mat);
    assert.equal(mat.transparent, false, `${name} debe ser opaco`);
    assert.equal(mat.opacity, 1.0, `${name} debe tener opacity 1.0`);
    assert.equal(mat.depthWrite, true, `${name} debe escribir en Z-buffer`);
    assert.equal(mat.depthTest, true, `${name} debe usar depthTest`);
    assert.equal(mat.alphaTest, 0, `${name} debe tener alphaTest 0`);
    mat.dispose();
  }

  const logoMat = new THREE.MeshStandardMaterial({
    name: 'piano_logo_mt',
    transparent: false,
    depthWrite: true,
  });
  enhancePbrMaterial(logoMat);
  assert.equal(logoMat.transparent, true, 'piano_logo_mt debe conservar transparencia');
  assert.equal(logoMat.depthWrite, false, 'piano_logo_mt debe desactivar depthWrite');
  logoMat.dispose();
});

test('getVisualMode3DFlags y computeWaterfallNoteBarTransform respetan modos visuales y recortan en superficie', () => {
  assert.deepEqual(getVisualMode3DFlags('keys-only'), {
    showFloatingNotes: false,
    glowKeys: true,
    animateKeys: true,
  });
  assert.deepEqual(getVisualMode3DFlags('notes-only'), {
    showFloatingNotes: true,
    glowKeys: false,
    animateKeys: true,
  });
  assert.deepEqual(getVisualMode3DFlags('combined'), {
    showFloatingNotes: true,
    glowKeys: true,
    animateKeys: true,
  });

  const baseParams = {
    noteTime: 2.0,
    noteDuration: 1.0,
    lookAheadSeconds: 2.0,
    keyPivotX: 0.12,
    keyPivotY: 0.72,
    keyPivotZ: 0.53,
    keyWidth: 0.023,
    keyLength: 0.15,
    isBlackKey: false,
    fallHeightSpan: 1.0,
  };

  // Antes de tocar: barra cayendo por encima de contactY (0.725)
  const falling = computeWaterfallNoteBarTransform({
    ...baseParams,
    currentTime: 1.0,
  });
  assert.ok(falling);
  const fallingBottom = falling.y - falling.height * 0.5;
  assert.ok(fallingBottom > 0.725, 'La barra futura debe estar sobre la tecla');

  // Durante la nota: extremo inferior recortado exactamente en contactY (sin atravesar teclado)
  const active = computeWaterfallNoteBarTransform({
    ...baseParams,
    currentTime: 2.4,
  });
  assert.ok(active);
  const activeBottom = active.y - active.height * 0.5;
  assert.ok(
    Math.abs(activeBottom - 0.725) < 1e-6,
    `El extremo inferior debe quedar recortado en 0.725, obtenido ${activeBottom}`
  );

  // Después de finalizar la nota: desaparece completamente
  const finished = computeWaterfallNoteBarTransform({
    ...baseParams,
    currentTime: 3.05,
  });
  assert.equal(finished, null);
});

test('getTourCameraPose genera trayectoria orbital continua sin NaN y is3DScenario identifica modos 3D', () => {
  assert.equal(is3DScenario('piano-3d-glb'), true);
  assert.equal(is3DScenario('piano-3d-tour'), true);
  assert.equal(is3DScenario('piano-cascade'), false);

  const center = new THREE.Vector3(0, 0.72, 0.52);
  const p0 = getTourCameraPose(0, center);
  const p8 = getTourCameraPose(8, center);
  const p32 = getTourCameraPose(32, center);

  assert.ok(Number.isFinite(p0.position.x) && Number.isFinite(p0.position.y));
  assert.ok(p0.position.distanceTo(p8.position) > 0.5);
  assert.ok(p0.position.distanceTo(p32.position) < 0.01);
});

