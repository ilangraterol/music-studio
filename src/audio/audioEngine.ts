import * as Tone from 'tone';
import type {
  InstrumentPresetId,
  MidiTrackItem,
  ParsedMidiProject,
} from '../types/music';

export const INSTRUMENT_PRESET_LABELS: Record<InstrumentPresetId, string> = {
  piano: 'Piano de Cola',
  synth: 'Sintetizador Cálido',
  bass: 'Bajo Profundo',
  strings: 'Cuerdas Sinfónicas',
  bell: 'Campanas FM',
  brass: 'Metales Suaves',
};

interface TrackAudioNode {
  trackIndex: number;
  presetId: InstrumentPresetId;
  synth: Tone.PolySynth;
  volumeNode: Tone.Volume;
  part: Tone.Part | null;
}

class AudioEngine {
  private trackNodes: Map<number, TrackAudioNode> = new Map();
  private masterLimiter: Tone.Limiter | null = null;
  private masterGain: Tone.Gain | null = null;
  private mediaStreamDest: MediaStreamAudioDestinationNode | null = null;
  private currentProject: ParsedMidiProject | null = null;
  private masterVolumeDb = 0;
  private initialized = false;

  private ensureMasterChain(): void {
    if (this.initialized && this.masterGain && this.masterLimiter) return;

    this.masterLimiter = new Tone.Limiter(-1.5).toDestination();
    this.masterGain = new Tone.Gain(Tone.dbToGain(this.masterVolumeDb)).connect(
      this.masterLimiter
    );

    try {
      const rawCtx = Tone.getContext().rawContext as AudioContext;
      if (rawCtx && typeof rawCtx.createMediaStreamDestination === 'function') {
        this.mediaStreamDest = rawCtx.createMediaStreamDestination();
        this.masterLimiter.connect(this.mediaStreamDest);
      }
    } catch {
      this.mediaStreamDest = null;
    }

    this.initialized = true;
  }

  private createPolySynthForPreset(presetId: InstrumentPresetId): Tone.PolySynth {
    // Regla estricta: siempre usar maxPolyphony: 128 para evitar cortes de notas.
    switch (presetId) {
      case 'piano':
        return new Tone.PolySynth({
          maxPolyphony: 128,
          voice: Tone.Synth,
          options: {
            oscillator: { type: 'triangle8' },
            envelope: {
              attack: 0.008,
              decay: 0.42,
              sustain: 0.28,
              release: 0.9,
            },
          },
        });
      case 'synth':
        return new Tone.PolySynth({
          maxPolyphony: 128,
          voice: Tone.Synth,
          options: {
            oscillator: { type: 'sawtooth' },
            envelope: {
              attack: 0.02,
              decay: 0.25,
              sustain: 0.55,
              release: 0.65,
            },
          },
        });
      case 'bass':
        return new Tone.PolySynth({
          maxPolyphony: 128,
          voice: Tone.MonoSynth,
          options: {
            oscillator: { type: 'sawtooth' },
            filter: {
              Q: 2,
              type: 'lowpass',
              rolloff: -24,
            },
            envelope: {
              attack: 0.012,
              decay: 0.22,
              sustain: 0.62,
              release: 0.45,
            },
            filterEnvelope: {
              attack: 0.01,
              decay: 0.2,
              sustain: 0.35,
              release: 0.4,
              baseFrequency: 140,
              octaves: 2.5,
            },
          },
        }) as unknown as Tone.PolySynth;
      case 'strings':
        return new Tone.PolySynth({
          maxPolyphony: 128,
          voice: Tone.Synth,
          options: {
            oscillator: { type: 'fatsawtooth', count: 3, spread: 18 },
            envelope: {
              attack: 0.28,
              decay: 0.35,
              sustain: 0.78,
              release: 1.35,
            },
          },
        });
      case 'bell':
        return new Tone.PolySynth({
          maxPolyphony: 128,
          voice: Tone.FMSynth,
          options: {
            harmonicity: 3.5,
            modulationIndex: 8,
            oscillator: { type: 'sine' },
            envelope: {
              attack: 0.004,
              decay: 1.1,
              sustain: 0.08,
              release: 1.4,
            },
            modulation: { type: 'triangle' },
            modulationEnvelope: {
              attack: 0.005,
              decay: 0.6,
              sustain: 0,
              release: 0.6,
            },
          },
        }) as unknown as Tone.PolySynth;
      case 'brass':
        return new Tone.PolySynth({
          maxPolyphony: 128,
          voice: Tone.Synth,
          options: {
            oscillator: { type: 'sawtooth' },
            envelope: {
              attack: 0.08,
              decay: 0.22,
              sustain: 0.72,
              release: 0.55,
            },
          },
        });
    }
  }

  public async ensureAudioUnlocked(): Promise<void> {
    if (Tone.getContext().state !== 'running') {
      await Tone.start();
    }
    this.ensureMasterChain();
    if (this.currentProject && this.trackNodes.size === 0) {
      this.rebuildScheduledTracks();
    }
  }

  public loadProject(project: ParsedMidiProject): void {
    this.clearScheduledTracks();
    this.currentProject = project;

    if (Tone.getContext().state === 'running' || this.initialized) {
      this.ensureMasterChain();
      this.rebuildScheduledTracks();
    }
  }

  private rebuildScheduledTracks(): void {
    if (!this.currentProject) return;
    const project = this.currentProject;

    const transport = Tone.getTransport();
    transport.stop();
    transport.seconds = 0;
    transport.bpm.value = project.bpm;

    project.tracks.forEach((track) => {
      this.setupTrackNode(track, project.tracks);
    });
  }

  private setupTrackNode(track: MidiTrackItem, allTracks: MidiTrackItem[]): void {
    if (!this.masterGain) return;

    const synth = this.createPolySynthForPreset(track.presetId);
    const volumeNode = new Tone.Volume(
      this.computeEffectiveVolumeDb(track, allTracks)
    ).connect(this.masterGain);
    synth.connect(volumeNode);

    const events = track.notes.map((n) => ({
      time: n.time,
      note: Tone.Frequency(n.midi, 'midi').toNote(),
      duration: n.duration,
      velocity: n.velocity,
    }));

    const part = new Tone.Part((time, value) => {
      synth.triggerAttackRelease(
        value.note,
        value.duration,
        time,
        value.velocity
      );
    }, events);
    part.start(0);

    this.trackNodes.set(track.index, {
      trackIndex: track.index,
      presetId: track.presetId,
      synth,
      volumeNode,
      part,
    });
  }

  private computeEffectiveVolumeDb(
    track: MidiTrackItem,
    allTracks: MidiTrackItem[]
  ): number {
    const anySolo = allTracks.some((t) => t.solo);
    const audible = anySolo ? track.solo : !track.muted;
    return audible ? track.volume : -Infinity;
  }

  public syncTracks(tracks: MidiTrackItem[]): void {
    if (!this.currentProject) return;
    this.currentProject = { ...this.currentProject, tracks };

    tracks.forEach((track) => {
      const existing = this.trackNodes.get(track.index);
      if (!existing) return;

      // Update volume/mute/solo immediately
      existing.volumeNode.volume.value = this.computeEffectiveVolumeDb(
        track,
        tracks
      );

      // If instrument preset changed, swap synth seamlessly
      if (existing.presetId !== track.presetId && this.masterGain) {
        const oldSynth = existing.synth;
        const newSynth = this.createPolySynthForPreset(track.presetId);
        newSynth.connect(existing.volumeNode);

        if (existing.part) {
          existing.part.dispose();
        }
        const events = track.notes.map((n) => ({
          time: n.time,
          note: Tone.Frequency(n.midi, 'midi').toNote(),
          duration: n.duration,
          velocity: n.velocity,
        }));
        const newPart = new Tone.Part((time, value) => {
          newSynth.triggerAttackRelease(
            value.note,
            value.duration,
            time,
            value.velocity
          );
        }, events);
        newPart.start(0);

        existing.synth = newSynth;
        existing.presetId = track.presetId;
        existing.part = newPart;

        oldSynth.releaseAll();
        setTimeout(() => {
          oldSynth.dispose();
        }, 250);
      }
    });
  }

  public setMasterVolumeDb(db: number): void {
    this.masterVolumeDb = db;
    if (this.masterGain) {
      this.masterGain.gain.rampTo(db <= -48 ? 0 : Tone.dbToGain(db), 0.05);
    }
  }

  public async play(): Promise<void> {
    await this.ensureAudioUnlocked();
    const transport = Tone.getTransport();
    if (
      this.currentProject &&
      transport.seconds >= this.currentProject.duration
    ) {
      transport.seconds = 0;
    }
    transport.start();
  }

  public pause(): void {
    const transport = Tone.getTransport();
    transport.pause();
    this.releaseAllActiveNotes();
  }

  public stop(): void {
    const transport = Tone.getTransport();
    transport.stop();
    transport.seconds = 0;
    this.releaseAllActiveNotes();
  }

  public seek(seconds: number): void {
    const transport = Tone.getTransport();
    const wasRunning = transport.state === 'started';
    this.releaseAllActiveNotes();
    transport.seconds = Math.max(0, seconds);
    if (wasRunning) {
      transport.start();
    }
  }

  public releaseAllActiveNotes(): void {
    this.trackNodes.forEach((node) => {
      try {
        node.synth.releaseAll();
      } catch {
        // Ignore if disposed
      }
    });
  }

  public getCurrentTime(): number {
    return Tone.getTransport().seconds;
  }

  public isPlaying(): boolean {
    return Tone.getTransport().state === 'started';
  }

  public getAudioStream(): MediaStream | null {
    this.ensureMasterChain();
    return this.mediaStreamDest ? this.mediaStreamDest.stream : null;
  }

  private clearScheduledTracks(): void {
    this.trackNodes.forEach((node) => {
      try {
        node.part?.dispose();
        node.synth.releaseAll();
        node.synth.dispose();
        node.volumeNode.dispose();
      } catch {
        // Ignore cleanup errors
      }
    });
    this.trackNodes.clear();
  }

  public dispose(): void {
    this.stop();
    this.clearScheduledTracks();
    this.masterGain?.dispose();
    this.masterLimiter?.dispose();
    this.masterGain = null;
    this.masterLimiter = null;
    this.mediaStreamDest = null;
    this.initialized = false;
  }
}

export const audioEngine = new AudioEngine();
