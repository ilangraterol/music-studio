import * as MidiPkg from '@tonejs/midi';
import type { Midi as MidiClass } from '@tonejs/midi';
import type {
  DemoCompositionMeta,
  InstrumentPresetId,
  MidiNoteItem,
  MidiTrackItem,
  ParsedMidiProject,
} from '../types/music';
import { EXTRA_DEMO_COMPOSITIONS, populateExtraDemoMidi } from './demoMelodies';

const Midi =
  (MidiPkg as unknown as { Midi?: typeof MidiClass }).Midi ??
  (MidiPkg as unknown as { default?: { Midi?: typeof MidiClass } }).default?.Midi ??
  (MidiPkg as unknown as typeof MidiClass);

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const TRACK_COLORS = [
  '#F59E0B', // Ámbar cálido
  '#60A5FA', // Azul acero
  '#34D399', // Esmeralda estudio
  '#F472B6', // Rosa coral
  '#A78BFA', // Violeta suave
  '#FB7185', // Carmesí
  '#2DD4BF', // Turquesa
  '#FBBF24', // Oro
];

export const DEMO_COMPOSITIONS: DemoCompositionMeta[] = [
  {
    id: 'demo-nocturno',
    title: 'Nocturno en La Menor',
    subtitle: 'Piano de Cola, Cuerdas y Bajo Profundo',
    bpm: 108,
    description: 'Arpegios expresivos y melodía lírica para visualización en cascada.',
  },
  {
    id: 'demo-pulso',
    title: 'Pulso Cinemático',
    subtitle: 'Sintetizador, Campanas FM y Bajo',
    bpm: 124,
    description: 'Secuencia armónica moderna con dinámica rítmica constante.',
  },
  {
    id: 'demo-cristal',
    title: 'Preludio de Cristal',
    subtitle: 'Campanas FM, Piano y Metales Suaves',
    bpm: 96,
    description: 'Texturas polifónicas amplias ideales para constelación y ondas.',
  },
  ...EXTRA_DEMO_COMPOSITIONS,
];

export function midiNumberToName(midi: number): string {
  const clamped = Math.max(0, Math.min(127, Math.round(midi)));
  const octave = Math.floor(clamped / 12) - 1;
  const pitch = NOTE_NAMES[clamped % 12];
  return `${pitch}${octave}`;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00';
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTimecodePrecise(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '00:00.0';
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function inferInstrumentPreset(
  instrumentName: string,
  instrumentFamily: string,
  averageMidi: number,
  channel: number
): InstrumentPresetId {
  const combined = `${instrumentName} ${instrumentFamily}`.toLowerCase();

  if (combined.includes('bass') || combined.includes('bajo') || averageMidi < 45) {
    return 'bass';
  }
  if (
    combined.includes('string') ||
    combined.includes('cuerda') ||
    combined.includes('violin') ||
    combined.includes('cello') ||
    combined.includes('ensemble') ||
    combined.includes('pad')
  ) {
    return 'strings';
  }
  if (
    combined.includes('bell') ||
    combined.includes('celesta') ||
    combined.includes('glock') ||
    combined.includes('marimba') ||
    combined.includes('vibra') ||
    combined.includes('music box')
  ) {
    return 'bell';
  }
  if (
    combined.includes('brass') ||
    combined.includes('horn') ||
    combined.includes('trumpet') ||
    combined.includes('trombone') ||
    combined.includes('sax')
  ) {
    return 'brass';
  }
  if (
    combined.includes('piano') ||
    combined.includes('keys') ||
    combined.includes('harpsi') ||
    combined.includes('organ')
  ) {
    return 'piano';
  }
  if (channel === 9) {
    return 'bell';
  }
  return averageMidi >= 72 ? 'bell' : 'piano';
}

export function shouldTrackStartMuted(presetId: InstrumentPresetId): boolean {
  return presetId !== 'piano';
}

export function hasValidMidiHeader(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 14) return false;
  const view = new Uint8Array(buffer, 0, 4);
  // "MThd" in ASCII: 0x4D 0x54 0x68 0x64
  return view[0] === 0x4d && view[1] === 0x54 && view[2] === 0x68 && view[3] === 0x64;
}

export function parseMidiArrayBuffer(
  buffer: ArrayBuffer,
  sourceTitle: string,
  options?: { id?: string; isDemo?: boolean; presetOverrides?: InstrumentPresetId[] }
): ParsedMidiProject {
  if (!hasValidMidiHeader(buffer)) {
    throw new Error(
      'El archivo seleccionado no tiene una cabecera MIDI válida (MThd). Verifica que sea un archivo .mid o .midi.'
    );
  }

  let midi: MidiClass;
  try {
    midi = new Midi(buffer);
  } catch {
    throw new Error(
      'No se pudo decodificar el archivo MIDI. Es posible que esté dañado o tenga un formato incompatible.'
    );
  }

  const nonEmptyTracks = midi.tracks.filter((track) => track.notes.length > 0);
  if (nonEmptyTracks.length === 0) {
    throw new Error(
      'El archivo MIDI no contiene notas musicales reproducibles en ninguna pista.'
    );
  }

  const bpm =
    midi.header.tempos.length > 0
      ? Math.round(midi.header.tempos[0].bpm)
      : 120;

  const sig = midi.header.timeSignatures[0]?.timeSignature;
  const timeSignature: [number, number] =
    Array.isArray(sig) && sig.length >= 2 ? [sig[0], sig[1]] : [4, 4];

  let totalNotes = 0;
  let maxEndTime = 0;

  const tracks: MidiTrackItem[] = nonEmptyTracks.map((track, idx) => {
    const notes: MidiNoteItem[] = track.notes
      .map((note, noteIdx) => {
        const end = note.time + Math.max(0.05, note.duration);
        if (end > maxEndTime) maxEndTime = end;
        return {
          id: `t${idx}-n${noteIdx}-${note.midi}`,
          midi: note.midi,
          name: note.name || midiNumberToName(note.midi),
          time: note.time,
          duration: Math.max(0.06, note.duration),
          velocity: Math.max(0.15, Math.min(1, note.velocity)),
          trackIndex: idx,
        };
      })
      .sort((a, b) => a.time - b.time);

    totalNotes += notes.length;

    const avgMidi =
      notes.reduce((sum, item) => sum + item.midi, 0) / Math.max(1, notes.length);

    const family = track.instrument?.family || 'piano';
    const rawName = track.name?.trim();
    const displayName =
      rawName && rawName.length > 0
        ? rawName
        : `Pista ${idx + 1} (${track.instrument?.name || 'Instrumento'})`;

    const presetId =
      options?.presetOverrides?.[idx] ??
      inferInstrumentPreset(
        track.instrument?.name || displayName,
        family,
        avgMidi,
        track.channel
      );

    return {
      index: idx,
      name: displayName,
      channel: track.channel,
      instrumentFamily: family,
      presetId,
      color: TRACK_COLORS[idx % TRACK_COLORS.length],
      muted: shouldTrackStartMuted(presetId),
      solo: false,
      volume: 0,
      notes,
    };
  });

  const cleanTitle =
    sourceTitle.replace(/\.(mid|midi)$/i, '').trim() ||
    midi.name?.trim() ||
    'Composición MIDI';

  return {
    id: options?.id || `midi-${Date.now()}`,
    title: cleanTitle,
    bpm,
    timeSignature,
    duration: Math.max(maxEndTime, midi.duration || 1),
    totalNotes,
    tracks,
    isDemo: Boolean(options?.isDemo),
  };
}

function addChordArpeggio(
  track: ReturnType<MidiClass['addTrack']>,
  notes: number[],
  startTime: number,
  step: number,
  duration: number,
  velocity: number
) {
  notes.forEach((midi, idx) => {
    track.addNote({
      midi,
      time: startTime + idx * step,
      duration,
      velocity,
    });
  });
}

export function createDemoMidiProject(demoId: string): ParsedMidiProject {
  const midi = new Midi();

  const extra = populateExtraDemoMidi(demoId, midi);
  if (extra) {
    const bytes = midi.toArray();
    return parseMidiArrayBuffer(new Uint8Array(bytes).buffer, extra.title, {
      id: demoId,
      isDemo: true,
      presetOverrides: extra.presetOverrides,
    });
  }

  if (demoId === 'demo-pulso') {
    midi.header.setTempo(124);
    const leadTrack = midi.addTrack();
    leadTrack.name = 'Sintetizador Principal';
    const bassTrack = midi.addTrack();
    bassTrack.name = 'Bajo Profundo';
    const bellTrack = midi.addTrack();
    bellTrack.name = 'Campanas Armónicas';
    const padTrack = midi.addTrack();
    padTrack.name = 'Cuerdas Atmosféricas';

    const beat = 60 / 124;
    const progression = [
      { root: 38, chord: [62, 65, 69, 72] }, // Dm7
      { root: 34, chord: [58, 62, 65, 69] }, // Bbmaj7
      { root: 36, chord: [60, 64, 67, 71] }, // Cmaj7
      { root: 33, chord: [57, 60, 64, 67] }, // Am7
    ];

    for (let cycle = 0; cycle < 3; cycle++) {
      progression.forEach((bar, barIdx) => {
        const barStart = (cycle * 4 + barIdx) * 4 * beat;
        // Pad sustain
        bar.chord.forEach((n) => {
          padTrack.addNote({
            midi: n,
            time: barStart,
            duration: beat * 3.8,
            velocity: 0.45,
          });
        });

        // Driving 8th bass
        for (let step = 0; step < 8; step++) {
          bassTrack.addNote({
            midi: step % 4 === 3 ? bar.root + 12 : bar.root,
            time: barStart + step * (beat * 0.5),
            duration: beat * 0.4,
            velocity: step % 2 === 0 ? 0.88 : 0.68,
          });
        }

        // Synth arpeggio
        for (let step = 0; step < 16; step++) {
          const note = bar.chord[step % bar.chord.length] + (step >= 8 ? 12 : 0);
          leadTrack.addNote({
            midi: note,
            time: barStart + step * (beat * 0.25),
            duration: beat * 0.22,
            velocity: 0.65 + (step % 4 === 0 ? 0.2 : 0),
          });
        }

        // Bell accents
        bellTrack.addNote({
          midi: bar.chord[3] + 12,
          time: barStart,
          duration: beat * 1.5,
          velocity: 0.72,
        });
        bellTrack.addNote({
          midi: bar.chord[2] + 12,
          time: barStart + beat * 2,
          duration: beat * 1.5,
          velocity: 0.64,
        });
      });
    }

    const bytes = midi.toArray();
    return parseMidiArrayBuffer(new Uint8Array(bytes).buffer, 'Pulso Cinemático', {
      id: demoId,
      isDemo: true,
      presetOverrides: ['synth', 'bass', 'bell', 'strings'],
    });
  }

  if (demoId === 'demo-cristal') {
    midi.header.setTempo(96);
    const bellTrack = midi.addTrack();
    bellTrack.name = 'Campanas de Cristal';
    const pianoTrack = midi.addTrack();
    pianoTrack.name = 'Piano de Cola';
    const brassTrack = midi.addTrack();
    brassTrack.name = 'Metales Cálidos';

    const beat = 60 / 96;
    const chords = [
      [60, 64, 67, 71, 74], // Cmaj9
      [57, 60, 64, 67, 71], // Am9
      [53, 57, 60, 64, 67], // Fmaj9
      [55, 59, 62, 67, 71], // G6/9
    ];

    for (let cycle = 0; cycle < 2; cycle++) {
      chords.forEach((chord, idx) => {
        const start = (cycle * 4 + idx) * 4 * beat;
        addChordArpeggio(pianoTrack, chord, start, beat * 0.5, beat * 2.4, 0.72);
        addChordArpeggio(
          pianoTrack,
          [...chord].reverse(),
          start + beat * 2.25,
          beat * 0.35,
          beat * 1.4,
          0.6
        );

        bellTrack.addNote({
          midi: chord[4] + 12,
          time: start + beat * 0.5,
          duration: beat * 1.8,
          velocity: 0.75,
        });
        bellTrack.addNote({
          midi: chord[2] + 12,
          time: start + beat * 2.5,
          duration: beat * 1.4,
          velocity: 0.65,
        });

        brassTrack.addNote({
          midi: chord[0] - 12,
          time: start,
          duration: beat * 3.7,
          velocity: 0.55,
        });
        brassTrack.addNote({
          midi: chord[1] - 12,
          time: start,
          duration: beat * 3.7,
          velocity: 0.5,
        });
      });
    }

    const bytes = midi.toArray();
    return parseMidiArrayBuffer(new Uint8Array(bytes).buffer, 'Preludio de Cristal', {
      id: demoId,
      isDemo: true,
      presetOverrides: ['bell', 'piano', 'brass'],
    });
  }

  // Default: Nocturno en La Menor
  midi.header.setTempo(108);
  const pianoTrack = midi.addTrack();
  pianoTrack.name = 'Piano de Cola';
  const stringsTrack = midi.addTrack();
  stringsTrack.name = 'Cuerdas Líricas';
  const bassTrack = midi.addTrack();
  bassTrack.name = 'Bajo Acústico';

  const beat = 60 / 108;
  const sections = [
    { bass: 33, arp: [45, 52, 57, 60, 64, 60, 57, 52], melody: [72, 71, 69, 64] }, // Am
    { bass: 29, arp: [41, 48, 53, 57, 60, 57, 53, 48], melody: [69, 67, 65, 64] }, // F
    { bass: 36, arp: [48, 55, 60, 64, 67, 64, 60, 55], melody: [72, 74, 76, 72] }, // C
    { bass: 28, arp: [40, 47, 52, 56, 59, 56, 52, 47], melody: [71, 69, 68, 64] }, // E7
  ];

  for (let rep = 0; rep < 3; rep++) {
    sections.forEach((sec, barIdx) => {
      const start = (rep * 4 + barIdx) * 4 * beat;

      // Bass foundation
      bassTrack.addNote({
        midi: sec.bass,
        time: start,
        duration: beat * 3.8,
        velocity: 0.78,
      });

      // Flowing piano arpeggio
      sec.arp.forEach((note, stepIdx) => {
        pianoTrack.addNote({
          midi: note,
          time: start + stepIdx * (beat * 0.5),
          duration: beat * 0.85,
          velocity: stepIdx % 4 === 0 ? 0.78 : 0.62,
        });
      });

      // Expressive melody on piano + strings harmony
      sec.melody.forEach((melNote, mIdx) => {
        const noteTime = start + mIdx * beat;
        pianoTrack.addNote({
          midi: melNote + (rep === 2 ? 12 : 0),
          time: noteTime,
          duration: beat * 0.95,
          velocity: 0.86,
        });

        if (mIdx % 2 === 0) {
          stringsTrack.addNote({
            midi: melNote - 12,
            time: noteTime,
            duration: beat * 1.9,
            velocity: 0.52,
          });
        }
      });
    });
  }

  const bytes = midi.toArray();
  return parseMidiArrayBuffer(new Uint8Array(bytes).buffer, 'Nocturno en La Menor', {
    id: 'demo-nocturno',
    isDemo: true,
    presetOverrides: ['piano', 'strings', 'bass'],
  });
}
