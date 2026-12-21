import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  computeWaterfallNoteBarTransform,
  createBeveledNoteGeometry,
  getVisualMode3DFlags,
} from './threePianoStage';

test('getVisualMode3DFlags controla correctamente las 3 vistas 3D', () => {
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
});

test('computeWaterfallNoteBarTransform recorta haces luminosos en contacto sin atravesar la tecla', () => {
  const transform = computeWaterfallNoteBarTransform({
    noteTime: 1.0,
    noteDuration: 1.0,
    currentTime: 1.5,
    lookAheadSeconds: 3.0,
    keyPivotX: 0.12,
    keyPivotY: 0.75,
    keyPivotZ: 0.3,
    keyWidth: 0.022,
    keyLength: 0.14,
    isBlackKey: false,
  });

  assert.ok(transform);
  const contactY = 0.75 + 0.005;
  const bottomEdge = transform.y - transform.height * 0.5;
  assert.ok(
    Math.abs(bottomEdge - contactY) < 1e-5,
    `El borde inferior debe recortarse en contactY=${contactY}, obtuvo ${bottomEdge}`
  );
  assert.ok(transform.width < 0.022, 'El haz debe ser más esbelto que la tecla');
  assert.ok(transform.depth < 0.03, 'El perfil Z debe ser estilizado tipo haz de luz');
});

test('computeWaterfallNoteBarTransform devuelve null cuando la nota ya terminó o está fuera de ventana', () => {
  const past = computeWaterfallNoteBarTransform({
    noteTime: 1.0,
    noteDuration: 0.5,
    currentTime: 2.0,
    lookAheadSeconds: 3.0,
    keyPivotX: 0,
    keyPivotY: 0.75,
    keyPivotZ: 0.3,
    keyWidth: 0.02,
    keyLength: 0.14,
    isBlackKey: false,
  });
  assert.equal(past, null);

  const farFuture = computeWaterfallNoteBarTransform({
    noteTime: 10.0,
    noteDuration: 0.5,
    currentTime: 1.0,
    lookAheadSeconds: 3.0,
    keyPivotX: 0,
    keyPivotY: 0.75,
    keyPivotZ: 0.3,
    keyWidth: 0.02,
    keyLength: 0.14,
    isBlackKey: true,
  });
  assert.equal(farFuture, null);
});

test('createBeveledNoteGeometry normaliza la cápsula luminosa en [-0.5, 0.5]^3', () => {
  const geom = createBeveledNoteGeometry();
  geom.computeBoundingBox();
  assert.ok(geom.boundingBox);
  const size = geom.boundingBox.getSize(new THREE.Vector3());
  assert.ok(Math.abs(size.x - 1) < 1e-3);
  assert.ok(Math.abs(size.y - 1) < 1e-3);
  assert.ok(Math.abs(size.z - 1) < 1e-3);
  geom.dispose();
});
