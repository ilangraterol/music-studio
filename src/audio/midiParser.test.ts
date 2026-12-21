import test from 'node:test';
import assert from 'node:assert/strict';
import * as MidiPkg from '@tonejs/midi';
import type { Midi as MidiClass } from '@tonejs/midi';
import {
  createDemoMidiProject,
  DEMO_COMPOSITIONS,
  formatTimecode,
  formatTimecodePrecise,
  hasValidMidiHeader,
  midiNumberToName,
  parseMidiArrayBuffer,
  shouldTrackStartMuted,
} from './midiParser';

const Midi =
  (MidiPkg as unknown as { Midi?: typeof MidiClass }).Midi ??
  (MidiPkg as unknown as { default?: { Midi?: typeof MidiClass } }).default?.Midi ??
  (MidiPkg as unknown as typeof MidiClass);

test('midiNumberToName convierte notas MIDI estándar con precisión', () => {
  assert.equal(midiNumberToName(60), 'C4');
  assert.equal(midiNumberToName(69), 'A4');
  assert.equal(midiNumberToName(21), 'A0');
  assert.equal(midiNumberToName(108), 'C8');
});

test('formatTimecode y formatTimecodePrecise formatean correctamente', () => {
  assert.equal(formatTimecode(0), '00:00');
  assert.equal(formatTimecode(65.9), '01:05');
  assert.equal(formatTimecodePrecise(12.34), '00:12.3');
  assert.equal(formatTimecode(-5), '00:00');
});

test('hasValidMidiHeader detecta cabeceras MThd válidas e inválidas', () => {
  const valid = new Uint8Array([0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, 1, 0, 96]).buffer;
  const invalid = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]).buffer;
  const tooShort = new Uint8Array([0x4d, 0x54]).buffer;

  assert.equal(hasValidMidiHeader(valid), true);
  assert.equal(hasValidMidiHeader(invalid), false);
  assert.equal(hasValidMidiHeader(tooShort), false);
});

test('parseMidiArrayBuffer rechaza archivos inválidos con error descriptivo en español', () => {
  const invalidBuffer = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]).buffer;
  assert.throws(
    () => parseMidiArrayBuffer(invalidBuffer, 'archivo-roto.mid'),
    /cabecera MIDI válida/
  );
});

test('todas las composiciones demo se generan y analizan con pistas y notas', () => {
  const ids = DEMO_COMPOSITIONS.map((d) => d.id);
  assert.ok(ids.includes('demo-naruto'));
  assert.ok(ids.includes('demo-mario'));
  assert.ok(ids.includes('demo-castlevania'));
  assert.ok(ids.includes('demo-zelda'));
  assert.ok(ids.includes('demo-tetris'));
  assert.ok(ids.includes('demo-megalovania'));

  for (const meta of DEMO_COMPOSITIONS) {
    const project = createDemoMidiProject(meta.id);
    assert.equal(project.id, meta.id);
    assert.equal(project.isDemo, true);
    assert.ok(project.tracks.length >= 3, `${meta.id} debe tener al menos 3 pistas`);
    assert.ok(project.totalNotes > 40, `${meta.id} debe tener notas suficientes`);
    assert.ok(project.duration > 10, `${meta.id} debe durar más de 10 segundos`);
    for (const track of project.tracks) {
      assert.equal(
        track.muted,
        track.presetId !== 'piano',
        `${meta.id} pista ${track.name} (${track.presetId}) debe tener muted=${track.presetId !== 'piano'}`
      );
      for (const note of track.notes) {
        assert.ok(note.midi >= 21 && note.midi <= 108, `${meta.id} nota fuera de rango piano 88 teclas: ${note.midi}`);
      }
    }
  }
});

test('shouldTrackStartMuted y parseMidiArrayBuffer silencian por defecto todas las pistas excepto el piano', () => {
  assert.equal(shouldTrackStartMuted('piano'), false);
  assert.equal(shouldTrackStartMuted('strings'), true);
  assert.equal(shouldTrackStartMuted('bass'), true);
  assert.equal(shouldTrackStartMuted('synth'), true);
  assert.equal(shouldTrackStartMuted('bell'), true);
  assert.equal(shouldTrackStartMuted('brass'), true);

  const midi = new Midi();
  const pianoTrack = midi.addTrack();
  pianoTrack.name = 'Acoustic Grand Piano';
  pianoTrack.addNote({ midi: 60, time: 0, duration: 0.5, velocity: 0.8 });

  const stringsTrack = midi.addTrack();
  stringsTrack.name = 'String Ensemble';
  stringsTrack.instrument.number = 48;
  stringsTrack.addNote({ midi: 64, time: 0, duration: 0.5, velocity: 0.7 });

  const bassTrack = midi.addTrack();
  bassTrack.name = 'Electric Bass';
  bassTrack.instrument.number = 33;
  bassTrack.addNote({ midi: 36, time: 0, duration: 0.5, velocity: 0.8 });

  const bytes = midi.toArray();
  const parsed = parseMidiArrayBuffer(new Uint8Array(bytes).buffer, 'prueba-pistas.mid');

  assert.equal(parsed.tracks.length, 3);
  assert.equal(parsed.tracks[0].presetId, 'piano');
  assert.equal(parsed.tracks[0].muted, false);
  assert.equal(parsed.tracks[1].presetId, 'strings');
  assert.equal(parsed.tracks[1].muted, true);
  assert.equal(parsed.tracks[2].presetId, 'bass');
  assert.equal(parsed.tracks[2].muted, true);
});

