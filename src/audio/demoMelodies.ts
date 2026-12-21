import type { Midi as MidiClass } from '@tonejs/midi';
import type { DemoCompositionMeta, InstrumentPresetId } from '../types/music';

interface NoteStep {
  midi: number | null; // null = silencio
  beats: number;
  velocity?: number;
}

export const EXTRA_DEMO_COMPOSITIONS: DemoCompositionMeta[] = [
  {
    id: 'demo-naruto',
    title: 'Naruto - Sadness and Sorrow',
    subtitle: 'Piano de Cola, Cuerdas y Campanas',
    bpm: 84,
    description: 'Melodía emotiva en Mi menor con arpegios fluidos de piano y cuerdas.',
  },
  {
    id: 'demo-mario',
    title: 'Super Mario Bros - Tema Principal',
    subtitle: 'Piano Brillante, Campanas FM y Bajo',
    bpm: 176,
    description: 'Clásico tema en Do mayor con síncopas alegres y bajo caminante.',
  },
  {
    id: 'demo-castlevania',
    title: 'Castlevania - Vampire Killer',
    subtitle: 'Piano Barroco, Metales y Bajo Intenso',
    bpm: 138,
    description: 'Motivo gótico en Re menor con arpegios rápidos y acentos épicos.',
  },
  {
    id: 'demo-zelda',
    title: 'The Legend of Zelda - Overworld',
    subtitle: 'Metales Heroicos, Piano y Cuerdas',
    bpm: 126,
    description: 'Marcha épica en Si bemol mayor con fanfarria y armonía orquestal.',
  },
  {
    id: 'demo-tetris',
    title: 'Tetris - Korobeiniki',
    subtitle: 'Piano Acrobático, Sintetizador y Bajo',
    bpm: 144,
    description: 'Tema clásico en Mi menor con ritmo acelerado ideal para cascada 3D.',
  },
  {
    id: 'demo-megalovania',
    title: 'Undertale - Megalovania',
    subtitle: 'Sintetizador Principal, Piano y Bajo',
    bpm: 120,
    description: 'Riff sincopado en Re menor con progresión cromática descendente.',
  },
];

function writeStepSequence(
  track: ReturnType<MidiClass['addTrack']>,
  steps: NoteStep[],
  startTime: number,
  beatSec: number,
  defaultVelocity = 0.82,
  transpose = 0,
  gate = 0.92
): number {
  let cursor = startTime;
  for (const step of steps) {
    const dur = Math.max(0.05, step.beats * beatSec);
    if (step.midi !== null) {
      const clampedMidi = Math.max(21, Math.min(108, step.midi + transpose));
      track.addNote({
        midi: clampedMidi,
        time: cursor,
        duration: Math.max(0.05, dur * gate),
        velocity: step.velocity ?? defaultVelocity,
      });
    }
    cursor += dur;
  }
  return cursor;
}

export function populateExtraDemoMidi(
  demoId: string,
  midi: MidiClass
): { title: string; presetOverrides: InstrumentPresetId[] } | null {
  if (demoId === 'demo-naruto') {
    const bpm = 84;
    midi.header.setTempo(bpm);
    const beat = 60 / bpm;

    const pianoTrack = midi.addTrack();
    pianoTrack.name = 'Piano Principal';
    const stringsTrack = midi.addTrack();
    stringsTrack.name = 'Cuerdas Emotivas';
    const bellTrack = midi.addTrack();
    bellTrack.name = 'Campanas Suaves';
    const bassTrack = midi.addTrack();
    bassTrack.name = 'Bajo Profundo';

    const phrase: NoteStep[] = [
      // Em (4 beats)
      { midi: 76, beats: 0.5 },
      { midi: 78, beats: 0.5 },
      { midi: 79, beats: 1.0 },
      { midi: 78, beats: 0.5 },
      { midi: 76, beats: 0.5 },
      { midi: 71, beats: 1.0 },
      // C (4 beats)
      { midi: 76, beats: 0.5 },
      { midi: 78, beats: 0.5 },
      { midi: 79, beats: 0.5 },
      { midi: 81, beats: 0.5 },
      { midi: 79, beats: 0.5 },
      { midi: 78, beats: 0.5 },
      { midi: 74, beats: 1.0 },
      // D (4 beats)
      { midi: 74, beats: 0.5 },
      { midi: 76, beats: 0.5 },
      { midi: 78, beats: 1.0 },
      { midi: 76, beats: 0.5 },
      { midi: 74, beats: 0.5 },
      { midi: 69, beats: 1.0 },
      // Bm -> Em (4 beats)
      { midi: 71, beats: 0.5 },
      { midi: 72, beats: 0.5 },
      { midi: 74, beats: 0.5 },
      { midi: 76, beats: 1.5 },
      { midi: 71, beats: 1.0 },
    ];

    const chords = [
      { bass: 40, arp: [52, 59, 64, 67, 71, 67, 64, 59], pad: [59, 64, 67] }, // Em
      { bass: 36, arp: [48, 55, 60, 64, 67, 64, 60, 55], pad: [60, 64, 67] }, // C
      { bass: 38, arp: [50, 57, 62, 66, 69, 66, 62, 57], pad: [57, 62, 66] }, // D
      { bass: 35, arp: [47, 54, 59, 62, 66, 62, 59, 54], pad: [59, 62, 66] }, // Bm
    ];

    for (let rep = 0; rep < 2; rep++) {
      const cycleStart = rep * 16 * beat;
      writeStepSequence(
        pianoTrack,
        phrase,
        cycleStart,
        beat,
        rep === 1 ? 0.88 : 0.8,
        rep === 1 ? 12 : 0,
        0.94
      );

      chords.forEach((ch, barIdx) => {
        const barStart = cycleStart + barIdx * 4 * beat;
        bassTrack.addNote({
          midi: ch.bass,
          time: barStart,
          duration: beat * 3.85,
          velocity: 0.72,
        });

        ch.arp.forEach((note, stepIdx) => {
          pianoTrack.addNote({
            midi: note,
            time: barStart + stepIdx * (beat * 0.5),
            duration: beat * 0.85,
            velocity: stepIdx % 4 === 0 ? 0.66 : 0.52,
          });
        });

        ch.pad.forEach((n) => {
          stringsTrack.addNote({
            midi: n,
            time: barStart,
            duration: beat * 3.75,
            velocity: 0.44,
          });
        });

        bellTrack.addNote({
          midi: ch.pad[2] + 12,
          time: barStart,
          duration: beat * 1.8,
          velocity: 0.56,
        });
      });
    }

    return {
      title: 'Naruto - Sadness and Sorrow',
      presetOverrides: ['piano', 'strings', 'bell', 'bass'],
    };
  }

  if (demoId === 'demo-mario') {
    const bpm = 176;
    midi.header.setTempo(bpm);
    const beat = 60 / bpm;

    const leadTrack = midi.addTrack();
    leadTrack.name = 'Melodía Principal';
    const harmonyTrack = midi.addTrack();
    harmonyTrack.name = 'Acordes de Piano';
    const bassTrack = midi.addTrack();
    bassTrack.name = 'Bajo Caminante';
    const bellTrack = midi.addTrack();
    bellTrack.name = 'Acentos de Moneda';

    const introLead: NoteStep[] = [
      { midi: 76, beats: 0.5 },
      { midi: 76, beats: 0.5 },
      { midi: null, beats: 0.5 },
      { midi: 76, beats: 0.5 },
      { midi: null, beats: 0.5 },
      { midi: 72, beats: 0.5 },
      { midi: 76, beats: 1.0 },
      { midi: 79, beats: 1.0 },
      { midi: null, beats: 1.0 },
      { midi: 67, beats: 1.0 },
      { midi: null, beats: 1.0 },
    ];

    const introBass: NoteStep[] = [
      { midi: 50, beats: 0.5 },
      { midi: 50, beats: 0.5 },
      { midi: null, beats: 0.5 },
      { midi: 50, beats: 0.5 },
      { midi: null, beats: 0.5 },
      { midi: 50, beats: 0.5 },
      { midi: 50, beats: 1.0 },
      { midi: 55, beats: 1.0 },
      { midi: null, beats: 1.0 },
      { midi: 43, beats: 1.0 },
      { midi: null, beats: 1.0 },
    ];

    const mainSectionLead: NoteStep[] = [
      // Frase A1
      { midi: 72, beats: 1.5 },
      { midi: 67, beats: 1.5 },
      { midi: 64, beats: 1.0 },
      { midi: 69, beats: 1.0 },
      { midi: 71, beats: 1.0 },
      { midi: 70, beats: 0.5 },
      { midi: 69, beats: 1.5 },
      // Tresillo característico + frase A2
      { midi: 67, beats: 0.67 },
      { midi: 76, beats: 0.67 },
      { midi: 79, beats: 0.66 },
      { midi: 81, beats: 1.0 },
      { midi: 77, beats: 0.5 },
      { midi: 79, beats: 0.5 },
      { midi: null, beats: 0.5 },
      { midi: 76, beats: 1.0 },
      { midi: 72, beats: 0.5 },
      { midi: 74, beats: 0.5 },
      { midi: 71, beats: 1.5 },
      // Frase B1
      { midi: null, beats: 1.0 },
      { midi: 79, beats: 0.5 },
      { midi: 78, beats: 0.5 },
      { midi: 77, beats: 0.5 },
      { midi: 75, beats: 1.0 },
      { midi: 76, beats: 0.5 },
      { midi: null, beats: 0.5 },
      { midi: 68, beats: 0.5 },
      { midi: 69, beats: 0.5 },
      { midi: 72, beats: 0.5 },
      { midi: null, beats: 0.5 },
      { midi: 69, beats: 0.5 },
      { midi: 72, beats: 0.5 },
      { midi: 74, beats: 1.0 },
      // Frase B2
      { midi: null, beats: 1.0 },
      { midi: 79, beats: 0.5 },
      { midi: 78, beats: 0.5 },
      { midi: 77, beats: 0.5 },
      { midi: 75, beats: 1.0 },
      { midi: 76, beats: 0.5 },
      { midi: null, beats: 0.5 },
      { midi: 84, beats: 1.0 },
      { midi: 84, beats: 0.5 },
      { midi: 84, beats: 1.5 },
      { midi: null, beats: 1.0 },
    ];

    const mainSectionBass: NoteStep[] = [
      { midi: 43, beats: 1.5 },
      { midi: 40, beats: 1.5 },
      { midi: 36, beats: 1.0 },
      { midi: 41, beats: 1.0 },
      { midi: 43, beats: 1.0 },
      { midi: 42, beats: 0.5 },
      { midi: 41, beats: 1.5 },
      { midi: 40, beats: 0.67 },
      { midi: 48, beats: 0.67 },
      { midi: 52, beats: 0.66 },
      { midi: 45, beats: 1.0 },
      { midi: 41, beats: 1.0 },
      { midi: 43, beats: 1.5 },
      { midi: 48, beats: 1.0 },
      { midi: 43, beats: 1.5 },
      { midi: 48, beats: 1.0 },
      { midi: 43, beats: 1.0 },
      { midi: 48, beats: 1.0 },
      { midi: 41, beats: 1.0 },
      { midi: 48, beats: 1.0 },
      { midi: 43, beats: 1.0 },
      { midi: 48, beats: 1.0 },
      { midi: 36, beats: 1.0 },
      { midi: 43, beats: 1.0 },
      { midi: 40, beats: 1.0 },
      { midi: 43, beats: 1.0 },
      { midi: 48, beats: 1.0 },
      { midi: 55, beats: 1.0 },
      { midi: 48, beats: 2.0 },
    ];

    let t = writeStepSequence(leadTrack, introLead, 0, beat, 0.9, 0, 0.78);
    writeStepSequence(bassTrack, introBass, 0, beat, 0.85, 0, 0.78);

    // Acorde de remate de intro
    bellTrack.addNote({ midi: 83, time: 0, duration: beat * 0.4, velocity: 0.7 });
    bellTrack.addNote({ midi: 88, time: 4 * beat, duration: beat * 0.6, velocity: 0.78 });

    for (let rep = 0; rep < 2; rep++) {
      const nextT = writeStepSequence(leadTrack, mainSectionLead, t, beat, 0.88, 0, 0.82);
      writeStepSequence(bassTrack, mainSectionBass, t, beat, 0.8, 0, 0.82);

      // Acompañamiento rítmico de acordes
      const sectionBeats = (nextT - t) / beat;
      for (let b = 0; b < sectionBeats; b += 2) {
        const chord = b % 8 < 4 ? [60, 64, 67] : [59, 62, 67];
        chord.forEach((n) => {
          harmonyTrack.addNote({
            midi: n,
            time: t + b * beat,
            duration: beat * 0.6,
            velocity: 0.52,
          });
        });
      }

      // Campanita clásica B5 -> E6 al final de la vuelta
      bellTrack.addNote({
        midi: 83,
        time: nextT - beat * 2.5,
        duration: beat * 0.25,
        velocity: 0.72,
      });
      bellTrack.addNote({
        midi: 88,
        time: nextT - beat * 2.25,
        duration: beat * 0.9,
        velocity: 0.8,
      });

      t = nextT;
    }

    return {
      title: 'Super Mario Bros - Tema Principal',
      presetOverrides: ['piano', 'piano', 'bass', 'bell'],
    };
  }

  if (demoId === 'demo-castlevania') {
    const bpm = 138;
    midi.header.setTempo(bpm);
    const beat = 60 / bpm;

    const leadTrack = midi.addTrack();
    leadTrack.name = 'Clave / Piano Barroco';
    const brassTrack = midi.addTrack();
    brassTrack.name = 'Metales Góticos';
    const synthTrack = midi.addTrack();
    synthTrack.name = 'Sintetizador Principal';
    const bassTrack = midi.addTrack();
    bassTrack.name = 'Bajo Impulsor';

    const motif: NoteStep[] = [
      // Dm
      { midi: 74, beats: 0.5 },
      { midi: 69, beats: 0.5 },
      { midi: 65, beats: 0.5 },
      { midi: 69, beats: 0.5 },
      { midi: 74, beats: 0.5 },
      { midi: 77, beats: 0.5 },
      { midi: 76, beats: 0.5 },
      { midi: 74, beats: 0.5 },
      // A7
      { midi: 73, beats: 1.0 },
      { midi: 69, beats: 0.5 },
      { midi: 76, beats: 0.5 },
      { midi: 73, beats: 1.0 },
      { midi: 69, beats: 1.0 },
      // Bb
      { midi: 70, beats: 0.5 },
      { midi: 65, beats: 0.5 },
      { midi: 62, beats: 0.5 },
      { midi: 65, beats: 0.5 },
      { midi: 70, beats: 0.5 },
      { midi: 74, beats: 0.5 },
      { midi: 72, beats: 0.5 },
      { midi: 70, beats: 0.5 },
      // C -> A
      { midi: 69, beats: 1.0 },
      { midi: 67, beats: 0.5 },
      { midi: 65, beats: 0.5 },
      { midi: 64, beats: 1.0 },
      { midi: 69, beats: 1.0 },
      // Hook Vampire Killer
      { midi: 74, beats: 0.75 },
      { midi: 74, beats: 0.25 },
      { midi: 76, beats: 0.5 },
      { midi: 77, beats: 0.5 },
      { midi: 79, beats: 0.5 },
      { midi: 77, beats: 0.5 },
      { midi: 76, beats: 0.5 },
      { midi: 72, beats: 0.5 },
      { midi: 74, beats: 1.5 },
      { midi: 69, beats: 0.5 },
      { midi: 70, beats: 0.5 },
      { midi: 72, beats: 0.5 },
      { midi: 74, beats: 0.5 },
      { midi: 76, beats: 0.5 },
      { midi: 77, beats: 0.5 },
      { midi: 79, beats: 0.5 },
      { midi: 81, beats: 2.5 },
    ];

    const bassRoots = [38, 33, 34, 36, 38, 36, 34, 33]; // Dm A Bb C Dm C Bb A

    for (let rep = 0; rep < 2; rep++) {
      const start = rep * 32 * beat;
      writeStepSequence(leadTrack, motif, start, beat, 0.88, 0, 0.88);
      writeStepSequence(synthTrack, motif, start, beat, 0.74, rep === 1 ? 12 : 0, 0.82);

      bassRoots.forEach((root, barIdx) => {
        const barStart = start + barIdx * 4 * beat;
        for (let step = 0; step < 8; step++) {
          bassTrack.addNote({
            midi: step % 4 === 3 ? root + 12 : root,
            time: barStart + step * (beat * 0.5),
            duration: beat * 0.42,
            velocity: step % 2 === 0 ? 0.88 : 0.68,
          });
        }
        // Acentos épicos de metales cada compás
        [root + 24, root + 27, root + 31].forEach((brassNote) => {
          brassTrack.addNote({
            midi: brassNote,
            time: barStart,
            duration: beat * 1.4,
            velocity: 0.62,
          });
        });
      });
    }

    return {
      title: 'Castlevania - Vampire Killer',
      presetOverrides: ['piano', 'brass', 'synth', 'bass'],
    };
  }

  if (demoId === 'demo-zelda') {
    const bpm = 126;
    midi.header.setTempo(bpm);
    const beat = 60 / bpm;

    const brassTrack = midi.addTrack();
    brassTrack.name = 'Metales Heroicos';
    const pianoTrack = midi.addTrack();
    pianoTrack.name = 'Piano Orquestal';
    const stringsTrack = midi.addTrack();
    stringsTrack.name = 'Cuerdas de Aventura';
    const bassTrack = midi.addTrack();
    bassTrack.name = 'Bajo de Marcha';

    const theme: NoteStep[] = [
      // Bb4 - F4 - Bb4 - Bb C D Eb F
      { midi: 70, beats: 1.0 },
      { midi: null, beats: 0.5 },
      { midi: 65, beats: 0.5 },
      { midi: 70, beats: 1.0 },
      { midi: 70, beats: 0.25 },
      { midi: 72, beats: 0.25 },
      { midi: 74, beats: 0.25 },
      { midi: 75, beats: 0.25 },
      { midi: 77, beats: 2.0 },
      // F5 -> F#5 G#5 Bb5
      { midi: 77, beats: 0.5 },
      { midi: 77, beats: 0.5 },
      { midi: 78, beats: 0.5 },
      { midi: 80, beats: 0.5 },
      { midi: 82, beats: 2.0 },
      // Bb5 -> G#5 F#5 G#5 F#5 F5
      { midi: 82, beats: 0.5 },
      { midi: 82, beats: 0.5 },
      { midi: 80, beats: 0.5 },
      { midi: 78, beats: 0.5 },
      { midi: 80, beats: 0.75 },
      { midi: 78, beats: 0.25 },
      { midi: 77, beats: 2.0 },
      // F5 -> Eb5 -> Gb5 -> F5 Eb5
      { midi: 77, beats: 1.0 },
      { midi: 75, beats: 0.5 },
      { midi: 75, beats: 0.25 },
      { midi: 77, beats: 0.25 },
      { midi: 78, beats: 2.0 },
      { midi: 77, beats: 0.5 },
      { midi: 75, beats: 0.5 },
      // Db5 -> Eb5 -> F5 -> Eb5 Db5
      { midi: 73, beats: 0.5 },
      { midi: 73, beats: 0.25 },
      { midi: 75, beats: 0.25 },
      { midi: 77, beats: 2.0 },
      { midi: 75, beats: 0.5 },
      { midi: 73, beats: 0.5 },
      // C5 -> D5 -> E5 -> G5 F5
      { midi: 72, beats: 0.5 },
      { midi: 72, beats: 0.25 },
      { midi: 74, beats: 0.25 },
      { midi: 76, beats: 1.5 },
      { midi: 79, beats: 0.5 },
      { midi: 77, beats: 1.0 },
      // Fanfarria final F4 -> Bb4
      { midi: 65, beats: 0.5 },
      { midi: 65, beats: 0.5 },
      { midi: 65, beats: 0.5 },
      { midi: 70, beats: 2.5 },
    ];

    const marchChords = [
      { bass: 34, triad: [58, 62, 65] }, // Bb
      { bass: 34, triad: [58, 62, 65] }, // Bb
      { bass: 32, triad: [56, 61, 65] }, // Db/Ab
      { bass: 30, triad: [54, 58, 61] }, // Gb
      { bass: 34, triad: [58, 62, 65] }, // Bb
      { bass: 39, triad: [55, 58, 63] }, // Eb
      { bass: 37, triad: [53, 56, 61] }, // Db
      { bass: 36, triad: [55, 60, 64] }, // C
      { bass: 41, triad: [53, 57, 60] }, // F
    ];

    for (let rep = 0; rep < 2; rep++) {
      const start = rep * 36 * beat;
      writeStepSequence(brassTrack, theme, start, beat, 0.9, 0, 0.9);
      writeStepSequence(pianoTrack, theme, start, beat, 0.78, -12, 0.85);

      marchChords.forEach((ch, barIdx) => {
        const barStart = start + barIdx * 4 * beat;
        for (let step = 0; step < 4; step++) {
          bassTrack.addNote({
            midi: step % 2 === 0 ? ch.bass : ch.bass + 12,
            time: barStart + step * beat,
            duration: beat * 0.78,
            velocity: step === 0 ? 0.88 : 0.68,
          });
          ch.triad.forEach((n, idx) => {
            pianoTrack.addNote({
              midi: n,
              time: barStart + step * beat + idx * (beat * 0.12),
              duration: beat * 0.55,
              velocity: 0.55,
            });
          });
        }
        ch.triad.forEach((n) => {
          stringsTrack.addNote({
            midi: n + 12,
            time: barStart,
            duration: beat * 3.7,
            velocity: 0.45,
          });
        });
      });
    }

    return {
      title: 'The Legend of Zelda - Overworld',
      presetOverrides: ['brass', 'piano', 'strings', 'bass'],
    };
  }

  if (demoId === 'demo-tetris') {
    const bpm = 144;
    midi.header.setTempo(bpm);
    const beat = 60 / bpm;

    const pianoTrack = midi.addTrack();
    pianoTrack.name = 'Piano Principal';
    const synthTrack = midi.addTrack();
    synthTrack.name = 'Sintetizador Retro';
    const bassTrack = midi.addTrack();
    bassTrack.name = 'Bajo Ruso';

    const korobeiniki: NoteStep[] = [
      // Parte A
      { midi: 76, beats: 1.0 },
      { midi: 71, beats: 0.5 },
      { midi: 72, beats: 0.5 },
      { midi: 74, beats: 1.0 },
      { midi: 72, beats: 0.5 },
      { midi: 71, beats: 0.5 },
      { midi: 69, beats: 1.0 },
      { midi: 69, beats: 0.5 },
      { midi: 72, beats: 0.5 },
      { midi: 76, beats: 1.0 },
      { midi: 74, beats: 0.5 },
      { midi: 72, beats: 0.5 },
      { midi: 71, beats: 1.5 },
      { midi: 72, beats: 0.5 },
      { midi: 74, beats: 1.0 },
      { midi: 76, beats: 1.0 },
      { midi: 72, beats: 1.0 },
      { midi: 69, beats: 1.0 },
      { midi: 69, beats: 2.0 },
      // Parte B
      { midi: null, beats: 0.5 },
      { midi: 74, beats: 1.0 },
      { midi: 77, beats: 0.5 },
      { midi: 81, beats: 1.0 },
      { midi: 79, beats: 0.5 },
      { midi: 77, beats: 0.5 },
      { midi: 76, beats: 1.5 },
      { midi: 72, beats: 0.5 },
      { midi: 76, beats: 1.0 },
      { midi: 74, beats: 0.5 },
      { midi: 72, beats: 0.5 },
      { midi: 71, beats: 1.0 },
      { midi: 71, beats: 0.5 },
      { midi: 72, beats: 0.5 },
      { midi: 74, beats: 1.0 },
      { midi: 76, beats: 1.0 },
      { midi: 72, beats: 1.0 },
      { midi: 69, beats: 1.0 },
      { midi: 69, beats: 2.0 },
    ];

    const barProgression = [
      { bass: 40, stab: [59, 64, 68] }, // E7
      { bass: 33, stab: [57, 60, 64] }, // Am
      { bass: 40, stab: [59, 64, 68] }, // E7
      { bass: 33, stab: [57, 60, 64] }, // Am
      { bass: 38, stab: [57, 62, 65] }, // Dm
      { bass: 36, stab: [60, 64, 67] }, // C
      { bass: 40, stab: [59, 64, 68] }, // E7
      { bass: 33, stab: [57, 60, 64] }, // Am
    ];

    for (let rep = 0; rep < 2; rep++) {
      const start = rep * 32 * beat;
      writeStepSequence(pianoTrack, korobeiniki, start, beat, 0.88, 0, 0.88);
      writeStepSequence(
        synthTrack,
        korobeiniki,
        start,
        beat,
        0.66,
        rep === 1 ? 12 : 0,
        0.75
      );

      barProgression.forEach((bar, barIdx) => {
        const barStart = start + barIdx * 4 * beat;
        for (let step = 0; step < 4; step++) {
          bassTrack.addNote({
            midi: step % 2 === 0 ? bar.bass : bar.bass + 12,
            time: barStart + step * beat,
            duration: beat * 0.48,
            velocity: step % 2 === 0 ? 0.84 : 0.7,
          });
          if (step % 2 === 1) {
            bar.stab.forEach((n) => {
              pianoTrack.addNote({
                midi: n,
                time: barStart + step * beat,
                duration: beat * 0.42,
                velocity: 0.56,
              });
            });
          }
        }
      });
    }

    return {
      title: 'Tetris - Korobeiniki',
      presetOverrides: ['piano', 'synth', 'bass'],
    };
  }

  if (demoId === 'demo-megalovania') {
    const bpm = 120;
    midi.header.setTempo(bpm);
    const beat = 60 / bpm;

    const synthTrack = midi.addTrack();
    synthTrack.name = 'Sintetizador Principal';
    const pianoTrack = midi.addTrack();
    pianoTrack.name = 'Piano Percusivo';
    const bassTrack = midi.addTrack();
    bassTrack.name = 'Bajo Eléctrico';

    const bassRoots = [38, 36, 35, 34]; // D C B Bb

    const makeRiffBar = (firstTwoNotes: number): NoteStep[] => [
      { midi: firstTwoNotes, beats: 0.25 },
      { midi: firstTwoNotes, beats: 0.25 },
      { midi: 74, beats: 0.5 },
      { midi: 69, beats: 0.75 },
      { midi: 68, beats: 0.5 },
      { midi: 67, beats: 0.5 },
      { midi: 65, beats: 0.5 },
      { midi: 62, beats: 0.25 },
      { midi: 65, beats: 0.25 },
      { midi: 67, beats: 0.25 },
    ];

    const firstNotes = [62, 60, 59, 58]; // D4, C4, B3, Bb3

    for (let rep = 0; rep < 3; rep++) {
      firstNotes.forEach((fn, barIdx) => {
        const barStart = (rep * 4 + barIdx) * 4 * beat;
        const barSteps = makeRiffBar(fn);

        writeStepSequence(synthTrack, barSteps, barStart, beat, 0.9, 0, 0.85);
        writeStepSequence(
          pianoTrack,
          barSteps,
          barStart,
          beat,
          0.78,
          rep === 2 ? 12 : 0,
          0.85
        );

        const root = bassRoots[barIdx];
        for (let step = 0; step < 8; step++) {
          bassTrack.addNote({
            midi: step % 4 === 3 ? root + 12 : root,
            time: barStart + step * (beat * 0.5),
            duration: beat * 0.42,
            velocity: step % 2 === 0 ? 0.88 : 0.72,
          });
        }
      });
    }

    return {
      title: 'Undertale - Megalovania',
      presetOverrides: ['synth', 'piano', 'bass'],
    };
  }

  return null;
}
