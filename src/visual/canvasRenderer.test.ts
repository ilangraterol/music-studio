import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCanvasOverlayVisibility,
  getExportDimensions,
  getPianoKeyGeometry,
  getVisibleNotesForWindow,
  isBlackKey,
} from './canvasRenderer';
import type { MidiTrackItem } from '../types/music';

test('getExportDimensions devuelve 720p y 1080p exactos', () => {
  assert.deepEqual(getExportDimensions('720p'), { width: 1280, height: 720 });
  assert.deepEqual(getExportDimensions('1080p'), { width: 1920, height: 1080 });
});

test('getCanvasOverlayVisibility oculta toda interfaz interna durante exportación', () => {
  const preview = getCanvasOverlayVisibility(false);
  assert.equal(preview.showSafeFrameGuides, true);
  assert.equal(preview.showPreviewTimecode, true);

  const exportMode = getCanvasOverlayVisibility(true);
  assert.equal(exportMode.showSafeFrameGuides, false);
  assert.equal(exportMode.showPreviewTimecode, false);
});

test('isBlackKey y getPianoKeyGeometry calculan teclas blancas y negras dentro del ancho', () => {
  assert.equal(isBlackKey(60), false); // C4
  assert.equal(isBlackKey(61), true); // C#4
  assert.equal(isBlackKey(64), false); // E4

  const c4 = getPianoKeyGeometry(60, 1280);
  const cs4 = getPianoKeyGeometry(61, 1280);
  assert.equal(c4.isBlack, false);
  assert.equal(cs4.isBlack, true);
  assert.ok(cs4.x > c4.x && cs4.x < c4.x + c4.w);
  assert.ok(cs4.w < c4.w);
});

test('getVisibleNotesForWindow filtra notas activas, futuras y pistas silenciadas/solo', () => {
  const tracks: MidiTrackItem[] = [
    {
      index: 0,
      name: 'Piano',
      channel: 0,
      instrumentFamily: 'piano',
      presetId: 'piano',
      color: '#F59E0B',
      muted: false,
      solo: false,
      volume: 0,
      notes: [
        { id: 'n1', midi: 60, name: 'C4', time: 1.0, duration: 1.0, velocity: 0.8, trackIndex: 0 },
        { id: 'n2', midi: 64, name: 'E4', time: 3.0, duration: 0.5, velocity: 0.7, trackIndex: 0 },
        { id: 'n3', midi: 67, name: 'G4', time: 12.0, duration: 1.0, velocity: 0.7, trackIndex: 0 },
      ],
    },
    {
      index: 1,
      name: 'Bajo',
      channel: 1,
      instrumentFamily: 'bass',
      presetId: 'bass',
      color: '#60A5FA',
      muted: true,
      solo: false,
      volume: 0,
      notes: [
        { id: 'b1', midi: 36, name: 'C2', time: 1.2, duration: 1.0, velocity: 0.9, trackIndex: 1 },
      ],
    },
  ];

  const visible = getVisibleNotesForWindow(tracks, 1.5, 3.0, 0.2);
  assert.equal(visible.length, 2);
  assert.equal(visible[0].note.id, 'n1');
  assert.equal(visible[0].isActive, true);
  assert.equal(visible[0].activeProgress, 0.5);
  assert.equal(visible[1].note.id, 'n2');
  assert.equal(visible[1].isActive, false);

  // Al activar solo en la pista 1 (aún con muted=false), se prioriza solo
  tracks[1].muted = false;
  tracks[1].solo = true;
  const soloVisible = getVisibleNotesForWindow(tracks, 1.5, 3.0, 0.2);
  assert.equal(soloVisible.length, 1);
  assert.equal(soloVisible[0].note.id, 'b1');
});
