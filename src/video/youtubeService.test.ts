import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTvSyncedVideoTime,
  formatVideoDuration,
  parseYouTubeVideoId,
} from './youtubeService';
import { computeExportMaxDurationSeconds } from './videoExporter';
import type { ParsedMidiProject } from '../types/music';

test('parseYouTubeVideoId extrae correctamente IDs de URLs largas, cortas, shorts y embed', () => {
  assert.equal(parseYouTubeVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(
    parseYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'),
    'dQw4w9WgXcQ'
  );
  assert.equal(
    parseYouTubeVideoId('https://youtu.be/9bZkp7q19f0?si=abc'),
    '9bZkp7q19f0'
  );
  assert.equal(
    parseYouTubeVideoId('https://www.youtube.com/shorts/abcdefghijk'),
    'abcdefghijk'
  );
  assert.equal(
    parseYouTubeVideoId('https://www.youtube.com/embed/12345678901'),
    '12345678901'
  );
  assert.equal(parseYouTubeVideoId('nocturno en mi bemol'), null);
});

test('formatVideoDuration formatea segundos a mm:ss y hh:mm:ss', () => {
  assert.equal(formatVideoDuration(0), '--:--');
  assert.equal(formatVideoDuration(75), '1:15');
  assert.equal(formatVideoDuration(3665), '1:01:05');
});

test('computeTvSyncedVideoTime suma offset dinámico al tiempo MIDI y evita valores negativos', () => {
  assert.equal(computeTvSyncedVideoTime(0, 42.5), 42.5);
  assert.equal(computeTvSyncedVideoTime(12.3, 42.5), 54.8);
  assert.equal(computeTvSyncedVideoTime(-5, -10), 0);
});

test('computeExportMaxDurationSeconds limita estrictamente la exportación a la duración del MIDI', () => {
  const sampleProject: ParsedMidiProject = {
    id: 'test-midi',
    title: 'Obra de prueba',
    bpm: 120,
    timeSignature: [4, 4],
    duration: 24.5,
    totalNotes: 1,
    isDemo: true,
    tracks: [
      {
        index: 0,
        name: 'Piano',
        channel: 0,
        instrumentFamily: 'Piano',
        presetId: 'piano',
        color: '#f59e0b',
        muted: false,
        solo: false,
        volume: 0,
        notes: [
          {
            id: 'n1',
            midi: 60,
            name: 'C4',
            time: 23.0,
            duration: 1.5,
            velocity: 0.8,
            trackIndex: 0,
          },
        ],
      },
    ],
  };

  const maxDur = computeExportMaxDurationSeconds(sampleProject);
  assert.equal(maxDur, 24.5);
  assert.ok(maxDur <= sampleProject.duration);
});
