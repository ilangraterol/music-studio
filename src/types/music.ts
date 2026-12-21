export type InstrumentPresetId =
  | 'piano'
  | 'synth'
  | 'bass'
  | 'strings'
  | 'bell'
  | 'brass';

export type VisualScenarioId =
  | 'piano-cascade'
  | 'orbital-constellation'
  | 'cinematic-waves'
  | 'harmonic-columns'
  | 'piano-3d-glb'
  | 'piano-3d-tour';

export function is3DScenario(scenario: VisualScenarioId): boolean {
  return scenario === 'piano-3d-glb' || scenario === 'piano-3d-tour';
}

export type PianoCameraPresetId = 'classic' | 'overhead' | 'cinematic';

export type Piano3DVisualMode = 'keys-only' | 'notes-only' | 'combined';

export type VisualPaletteId =
  | 'amber-noir'
  | 'cobalt-silver'
  | 'emerald-slate'
  | 'crimson-ivory';

export type VideoResolutionId = '720p' | '1080p';

export type VideoExportFormatId = 'mp4' | 'webm';

export interface MidiNoteItem {
  id: string;
  midi: number;
  name: string;
  time: number;
  duration: number;
  velocity: number;
  trackIndex: number;
}

export interface MidiTrackItem {
  index: number;
  name: string;
  channel: number;
  instrumentFamily: string;
  presetId: InstrumentPresetId;
  color: string;
  muted: boolean;
  solo: boolean;
  volume: number; // -24 to +6 dB
  notes: MidiNoteItem[];
}

export interface ParsedMidiProject {
  id: string;
  title: string;
  bpm: number;
  timeSignature: [number, number];
  duration: number;
  totalNotes: number;
  tracks: MidiTrackItem[];
  isDemo: boolean;
}

export type EnvironmentPresetId =
  | 'studio-neutral'
  | 'sunset-golden'
  | 'neon-night'
  | 'concert-hall'
  | 'clear-sky'
  | 'custom';

export interface RenderSettings {
  scenario: VisualScenarioId;
  palette: VisualPaletteId;
  showTitleOverlay: boolean;
  customTitle: string;
  customSubtitle: string;
  showNoteTrails: boolean;
  glowIntensity: number; // 0.2 to 1.5
  lookAheadSeconds: number; // 1.5 to 5.0
  showChair: boolean;
  visualMode3D: Piano3DVisualMode;
  cameraPreset3D: PianoCameraPresetId;
  environmentPreset: EnvironmentPresetId;
  customEnvironmentUrl?: string;
  customEnvironmentName?: string;
  customEnvironmentType?: 'hdr' | 'exr' | 'skybox';
  environmentRotation: number; // 0 a 360 grados
  environmentIntensity: number; // 0.2 a 2.5
  backgroundBlurriness: number; // 0.0 a 1.0
  showBackground360: boolean;
  toneMappingExposure: number; // 0.4 a 1.8
}

export interface Piano3DLoadInfo {
  sourceName: string;
  isCustomGlb: boolean;
  totalKeysDetected: number;
  whiteKeysCount: number;
  blackKeysCount: number;
  detectedMaterials: string[];
  hasChair: boolean;
  statusMessage: string;
}

export interface ExportSettings {
  resolution: VideoResolutionId;
  format: VideoExportFormatId;
  fps: 60;
  includeAudio: boolean;
}

export type ExportPhase =
  | 'idle'
  | 'preparing'
  | 'recording'
  | 'finalizing'
  | 'completed'
  | 'error';

export interface ExportProgress {
  phase: ExportPhase;
  progress: number; // 0 to 100
  elapsedSeconds: number;
  totalSeconds: number;
  message: string;
  downloadUrl?: string;
  filename?: string;
}

export interface DemoCompositionMeta {
  id: string;
  title: string;
  subtitle: string;
  bpm: number;
  description: string;
}

export type TvVideoSourceMode = 'none' | 'youtube' | 'local-mp4';

export interface TvVideoSettings {
  showTv: boolean;
  sourceMode: TvVideoSourceMode;
  youtubeVideoId: string;
  youtubeTitle: string;
  localVideoUrl: string;
  localVideoName: string;
  startOffsetSeconds: number;
  muted: boolean;
}

export interface Tv3DLoadInfo {
  sourceName: string;
  isCustomGlb: boolean;
  detectedMaterials: string[];
  screenWidth: number;
  screenHeight: number;
  statusMessage: string;
}

export interface YouTubeSearchResult {
  videoId: string;
  title: string;
  channelName: string;
  durationSeconds: number;
  durationLabel: string;
  thumbnailUrl: string;
}

