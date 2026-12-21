import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeExportMaxDurationSeconds,
  getExportBitrate,
  getPreferredMimeCandidates,
  isMp4ExportSupported,
  selectSupportedMimeType,
} from './videoExporter';
import type { ParsedMidiProject } from '../types/music';

test('getPreferredMimeCandidates prioriza MP4 por defecto antes que WebM', () => {
  const defaultCandidates = getPreferredMimeCandidates();
  assert.equal(defaultCandidates[0].extension, 'mp4');
  assert.ok(defaultCandidates[0].mimeType.startsWith('video/mp4'));

  const firstWebmIdx = defaultCandidates.findIndex((c) => c.extension === 'webm');
  const lastMp4Idx = defaultCandidates
    .map((c) => c.extension)
    .lastIndexOf('mp4');
  assert.ok(firstWebmIdx > lastMp4Idx);
});

test('getPreferredMimeCandidates adapta la lista cuando includeAudio es falso', () => {
  const videoOnlyCandidates = getPreferredMimeCandidates('mp4', false);
  assert.equal(videoOnlyCandidates[0].extension, 'mp4');
  for (const c of videoOnlyCandidates) {
    assert.ok(!c.mimeType.includes('opus') && !c.mimeType.includes('mp4a'));
  }
});

test('isMp4ExportSupported detecta correctamente si el entorno soporta codecs MP4', () => {
  const supported = isMp4ExportSupported(
    (mime) => mime === 'video/mp4;codecs=avc1,opus'
  );
  assert.equal(supported, true);

  const unsupported = isMp4ExportSupported(
    (mime) => mime === 'video/webm;codecs=vp9,opus'
  );
  assert.equal(unsupported, false);
});

test('selectSupportedMimeType selecciona MP4 por defecto cuando el navegador lo soporta', () => {
  const result = selectSupportedMimeType(
    'mp4',
    (mime) => mime === 'video/mp4;codecs=avc1,opus' || mime === 'video/webm;codecs=vp9,opus'
  );
  assert.equal(result.extension, 'mp4');
  assert.equal(result.mimeType, 'video/mp4;codecs=avc1,opus');
});

test('selectSupportedMimeType respeta WebM cuando el usuario lo selecciona y respalda si MP4 no está disponible', () => {
  const webmChoice = selectSupportedMimeType(
    'webm',
    (mime) => mime === 'video/webm;codecs=vp9,opus' || mime === 'video/mp4'
  );
  assert.equal(webmChoice.extension, 'webm');
  assert.equal(webmChoice.mimeType, 'video/webm;codecs=vp9,opus');

  const mp4Fallback = selectSupportedMimeType(
    'mp4',
    (mime) => mime === 'video/webm;codecs=vp9,opus'
  );
  assert.equal(mp4Fallback.extension, 'webm');
  assert.equal(mp4Fallback.mimeType, 'video/webm;codecs=vp9,opus');
});

test('computeExportMaxDurationSeconds calcula la duración máxima basada en notas o duración de proyecto', () => {
  const mockProject: ParsedMidiProject = {
    id: 'test-proj',
    title: 'Test',
    bpm: 120,
    timeSignature: [4, 4],
    duration: 15.5,
    totalNotes: 2,
    tracks: [
      {
        index: 0,
        name: 'Track',
        channel: 0,
        instrumentFamily: 'piano',
        presetId: 'piano',
        color: '#fff',
        muted: false,
        solo: false,
        volume: 0,
        notes: [
          { id: '1', midi: 60, name: 'C4', time: 10, duration: 8, velocity: 0.8, trackIndex: 0 },
        ],
      },
    ],
    isDemo: true,
  };

  const dur = computeExportMaxDurationSeconds(mockProject);
  assert.equal(dur, 15.5); // Respeta project.duration estricto si está definido
});

test('getExportBitrate asigna tasas de bits elevadas (22 Mbps para 1080p y 12 Mbps para 720p)', () => {
  assert.equal(getExportBitrate('1080p'), 22_000_000);
  assert.equal(getExportBitrate('720p'), 12_000_000);
});
