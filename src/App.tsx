import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Music, Upload } from 'lucide-react';
import { audioEngine } from './audio/audioEngine';
import {
  createDemoMidiProject,
  DEMO_COMPOSITIONS,
  formatTimecode,
  parseMidiArrayBuffer,
} from './audio/midiParser';
import { CanvasStage } from './components/CanvasStage';
import { StudioHeader, type StudioTabId } from './components/StudioHeader';
import { StudioSidebar } from './components/StudioSidebar';
import { TransportBar } from './components/TransportBar';
import {
  is3DScenario,
  type ExportProgress,
  type ExportSettings,
  type MidiTrackItem,
  type ParsedMidiProject,
  type Piano3DLoadInfo,
  type RenderSettings,
  type Tv3DLoadInfo,
  type TvVideoSettings,
} from './types/music';
import { videoExporter } from './video/videoExporter';
import {
  clearPersistedGlbModel,
  clearPersistedTvGlbModel,
  loadPersistedGlbModel,
  loadPersistedTvGlbModel,
  savePersistedGlbModel,
  savePersistedTvGlbModel,
} from './visual/glbStorage';
import {
  loadGrandPianoFromGlbBuffer,
  loadGrandPianoFromGlbFile,
  loadGrandPianoFromGlbUrl,
  type ProcessedGrandPiano,
} from './visual/pianoGlbLoader';
import {
  loadRetroTvFromGlbBuffer,
  loadRetroTvFromGlbFile,
  loadRetroTvFromGlbUrl,
  type ProcessedRetroTv,
} from './visual/tvGlbLoader';

const INITIAL_RENDER_SETTINGS: RenderSettings = {
  scenario: 'piano-3d-glb',
  palette: 'amber-noir',
  showTitleOverlay: true,
  customTitle: '',
  customSubtitle: '',
  showNoteTrails: true,
  glowIntensity: 0.9,
  lookAheadSeconds: 3.0,
  showChair: true,
  visualMode3D: 'combined',
  cameraPreset3D: 'classic',
  environmentPreset: 'studio-neutral',
  environmentRotation: 0,
  environmentIntensity: 1.0,
  backgroundBlurriness: 0.1,
  showBackground360: true,
  toneMappingExposure: 0.85,
};

const INITIAL_EXPORT_SETTINGS: ExportSettings = {
  resolution: '1080p',
  format: 'mp4',
  fps: 60,
  includeAudio: true,
};

const INITIAL_EXPORT_PROGRESS: ExportProgress = {
  phase: 'idle',
  progress: 0,
  elapsedSeconds: 0,
  totalSeconds: 0,
  message: '',
};

const INITIAL_TV_SETTINGS: TvVideoSettings = {
  showTv: true,
  sourceMode: 'none',
  youtubeVideoId: '',
  youtubeTitle: '',
  localVideoUrl: '',
  localVideoName: '',
  startOffsetSeconds: 0,
  muted: true,
};

export default function App() {
  const [project, setProject] = useState<ParsedMidiProject | null>(null);
  const [selectedDemoId, setSelectedDemoId] = useState<string>('demo-nocturno');
  const [activeTab, setActiveTab] = useState<StudioTabId>('escenario');
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackTime, setPlaybackTime] = useState(0);
  const [masterVolumeDb, setMasterVolumeDb] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isImportingGlb, setIsImportingGlb] = useState(false);
  const [importedPianoModel, setImportedPianoModel] =
    useState<ProcessedGrandPiano | null>(null);
  const [piano3dInfo, setPiano3dInfo] = useState<Piano3DLoadInfo | null>(null);

  const [isImportingTvGlb, setIsImportingTvGlb] = useState(false);
  const [importedTvModel, setImportedTvModel] =
    useState<ProcessedRetroTv | null>(null);
  const [tv3dInfo, setTv3dInfo] = useState<Tv3DLoadInfo | null>(null);
  const [tvSettings, setTvSettings] = useState<TvVideoSettings>(
    INITIAL_TV_SETTINGS
  );

  const [renderSettings, setRenderSettings] = useState<RenderSettings>(
    INITIAL_RENDER_SETTINGS
  );
  const [exportSettings, setExportSettings] = useState<ExportSettings>(
    INITIAL_EXPORT_SETTINGS
  );
  const [exportProgress, setExportProgress] = useState<ExportProgress>(
    INITIAL_EXPORT_PROGRESS
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastDownloadUrlRef = useRef<string | null>(null);
  const lastLocalVideoUrlRef = useRef<string | null>(null);
  const tvTimeCaptureRef = useRef<() => number>(() => 0);
  const threeExportBridgeRef = useRef<{
    getCanvas: () => HTMLCanvasElement | null;
    prepareForExport?: (width: number, height: number) => void;
    renderFrame: (time: number, delta: number) => void;
    finishExport?: () => void;
  }>({
    getCanvas: () => null,
    prepareForExport: () => {},
    renderFrame: () => {},
    finishExport: () => {},
  });

  const loadParsedProject = useCallback((parsed: ParsedMidiProject) => {
    videoExporter.cancelExport();
    audioEngine.loadProject(parsed);
    setProject(parsed);
    setIsPlaying(false);
    setPlaybackTime(0);
    setLoadError(null);
    setExportProgress(INITIAL_EXPORT_PROGRESS);
    setRenderSettings((prev) => ({
      ...prev,
      customTitle: '',
      customSubtitle: '',
    }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const initial = createDemoMidiProject('demo-nocturno');
    loadParsedProject(initial);

    const loadDefaultGlbIfAvailable = async () => {
      try {
        const persisted = await loadPersistedGlbModel();
        if (persisted && !cancelled) {
          const processed = await loadGrandPianoFromGlbBuffer(
            persisted.buffer,
            persisted.name,
            true
          );
          if (!cancelled) {
            setImportedPianoModel(processed);
            setPiano3dInfo(processed.info);
            return;
          }
          processed.dispose();
        }

        const staticGlbUrl = import.meta.env.VITE_DEFAULT_GLB_URL;
        if (staticGlbUrl && !cancelled) {
          const processed = await loadGrandPianoFromGlbUrl(
            staticGlbUrl,
            'grand_piano.glb'
          );
          if (!cancelled) {
            setImportedPianoModel(processed);
            setPiano3dInfo(processed.info);
            return;
          }
          processed.dispose();
        }
      } catch {
        // Si falla la carga del modelo guardado, mantener el piano integrado
      }
    };

    const loadDefaultTvGlbIfAvailable = async () => {
      try {
        const persistedTv = await loadPersistedTvGlbModel();
        if (persistedTv && !cancelled) {
          const processedTv = await loadRetroTvFromGlbBuffer(
            persistedTv.buffer,
            persistedTv.name,
            true
          );
          if (!cancelled) {
            setImportedTvModel(processedTv);
            setTv3dInfo(processedTv.info);
            return;
          }
          processedTv.dispose();
        }

        const staticTvUrl = import.meta.env.VITE_DEFAULT_TV_GLB_URL;
        if (staticTvUrl && !cancelled) {
          const processedTv = await loadRetroTvFromGlbUrl(
            staticTvUrl,
            'Old_TV_fJOAh4.glb',
            false
          );
          if (!cancelled) {
            setImportedTvModel(processedTv);
            setTv3dInfo(processedTv.info);
            return;
          }
          processedTv.dispose();
        }
      } catch {
        // Si falla la carga del GLB de TV guardado, mantener la TV integrada
      }
    };

    void loadDefaultGlbIfAvailable();
    void loadDefaultTvGlbIfAvailable();

    return () => {
      cancelled = true;
      if (lastDownloadUrlRef.current) {
        URL.revokeObjectURL(lastDownloadUrlRef.current);
      }
      if (lastLocalVideoUrlRef.current) {
        URL.revokeObjectURL(lastLocalVideoUrlRef.current);
      }
      videoExporter.cancelExport();
      audioEngine.dispose();
    };
  }, [loadParsedProject]);

  const handleSelectDemo = (demoId: string) => {
    setSelectedDemoId(demoId);
    const demoProject = createDemoMidiProject(demoId);
    loadParsedProject(demoProject);
  };

  const handleFileSelected = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseMidiArrayBuffer(buffer, file.name, { isDemo: false });
      setSelectedDemoId('');
      loadParsedProject(parsed);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar el archivo MIDI seleccionado.'
      );
    }
  };

  const handleImportGlbFile = async (file: File) => {
    setIsImportingGlb(true);
    setLoadError(null);
    try {
      const [processed, buffer] = await Promise.all([
        loadGrandPianoFromGlbFile(file),
        file.arrayBuffer(),
      ]);
      await savePersistedGlbModel(file.name, buffer);
      setImportedPianoModel(processed);
      setPiano3dInfo(processed.info);
      setRenderSettings((prev) => ({
        ...prev,
        scenario: 'piano-3d-glb',
      }));
      setActiveTab('escenario');
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'No se pudo importar el archivo .glb seleccionado.'
      );
    } finally {
      setIsImportingGlb(false);
    }
  };

  const handleResetDefaultGlb = async () => {
    await clearPersistedGlbModel();
    const staticGlbUrl = import.meta.env.VITE_DEFAULT_GLB_URL;
    if (staticGlbUrl) {
      try {
        const processed = await loadGrandPianoFromGlbUrl(
          staticGlbUrl,
          'grand_piano.glb',
          false
        );
        setImportedPianoModel(processed);
        setPiano3dInfo(processed.info);
        return;
      } catch {
        // Fallback al modelo integrado si falla
      }
    }
    setImportedPianoModel(null);
  };

  const handleImportTvGlbFile = async (file: File) => {
    setIsImportingTvGlb(true);
    setLoadError(null);
    try {
      const [processed, buffer] = await Promise.all([
        loadRetroTvFromGlbFile(file),
        file.arrayBuffer(),
      ]);
      await savePersistedTvGlbModel(file.name, buffer);
      setImportedTvModel(processed);
      setTv3dInfo(processed.info);
      setTvSettings((prev) => ({ ...prev, showTv: true }));
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'No se pudo importar el modelo .glb del televisor.'
      );
    } finally {
      setIsImportingTvGlb(false);
    }
  };

  const handleResetDefaultTvGlb = async () => {
    await clearPersistedTvGlbModel();
    const staticTvUrl = import.meta.env.VITE_DEFAULT_TV_GLB_URL;
    if (staticTvUrl) {
      try {
        const processed = await loadRetroTvFromGlbUrl(
          staticTvUrl,
          'Old_TV_fJOAh4.glb',
          false
        );
        setImportedTvModel(processed);
        setTv3dInfo(processed.info);
        return;
      } catch {
        // Fallback a la TV integrada si falla
      }
    }
    setImportedTvModel(null);
  };

  const handleUpdateTvSettings = (patch: Partial<TvVideoSettings>) => {
    setTvSettings((prev) => ({ ...prev, ...patch }));
  };

  const handleSelectLocalVideoFile = (file: File) => {
    if (lastLocalVideoUrlRef.current) {
      URL.revokeObjectURL(lastLocalVideoUrlRef.current);
    }
    const blobUrl = URL.createObjectURL(file);
    lastLocalVideoUrlRef.current = blobUrl;
    setTvSettings((prev) => ({
      ...prev,
      showTv: true,
      sourceMode: 'local-mp4',
      localVideoUrl: blobUrl,
      localVideoName: file.name,
    }));
  };

  const handleCaptureCurrentTvTime = () => {
    const captured = tvTimeCaptureRef.current();
    const rounded = Math.max(0, Math.round(captured * 10) / 10);
    setTvSettings((prev) => ({
      ...prev,
      startOffsetSeconds: rounded,
    }));
  };

  const handleEnvironmentFileSelected = (file: File) => {
    const url = URL.createObjectURL(file);
    const lower = file.name.toLowerCase();
    const type = lower.endsWith('.hdr') ? 'hdr' : lower.endsWith('.exr') ? 'exr' : 'skybox';
    handleUpdateRenderSettings({
      environmentPreset: 'custom',
      customEnvironmentUrl: url,
      customEnvironmentName: file.name,
      customEnvironmentType: type,
    });
  };

  const handleTogglePlay = async () => {
    if (!project) return;
    if (isPlaying) {
      audioEngine.pause();
      setIsPlaying(false);
      setPlaybackTime(audioEngine.getCurrentTime());
    } else {
      await audioEngine.play();
      setIsPlaying(true);
    }
  };

  const handleStop = () => {
    audioEngine.stop();
    setIsPlaying(false);
    setPlaybackTime(0);
  };

  const handleSeek = (time: number) => {
    audioEngine.seek(time);
    setPlaybackTime(time);
  };

  const handlePlaybackEnded = useCallback(() => {
    audioEngine.stop();
    setIsPlaying(false);
    setPlaybackTime(0);
  }, []);

  const handleMasterVolumeChange = (db: number) => {
    setMasterVolumeDb(db);
    audioEngine.setMasterVolumeDb(db);
  };

  const handleUpdateRenderSettings = (patch: Partial<RenderSettings>) => {
    setRenderSettings((prev) => ({ ...prev, ...patch }));
  };

  const handleUpdateTrack = (
    trackIndex: number,
    patch: Partial<Pick<MidiTrackItem, 'presetId' | 'muted' | 'solo' | 'volume'>>
  ) => {
    setProject((prev) => {
      if (!prev) return prev;
      const nextTracks = prev.tracks.map((track) =>
        track.index === trackIndex ? { ...track, ...patch } : track
      );
      audioEngine.syncTracks(nextTracks);
      return { ...prev, tracks: nextTracks };
    });
  };

  const handleUpdateExportSettings = (patch: Partial<ExportSettings>) => {
    setExportSettings((prev) => ({ ...prev, ...patch }));
  };

  const handleStartExport = async () => {
    if (!project || videoExporter.isExporting()) return;

    setActiveTab('exportar');
    setIsPlaying(false);

    if (lastDownloadUrlRef.current) {
      URL.revokeObjectURL(lastDownloadUrlRef.current);
      lastDownloadUrlRef.current = null;
    }

    await videoExporter.exportVideo({
      project,
      renderSettings,
      exportSettings,
      threeCanvasProvider: () => threeExportBridgeRef.current.getCanvas(),
      prepareThreeExport: (w, h) =>
        threeExportBridgeRef.current.prepareForExport?.(w, h),
      renderThreeFrame: (time, delta) =>
        threeExportBridgeRef.current.renderFrame(time, delta),
      finishThreeExport: () =>
        threeExportBridgeRef.current.finishExport?.(),
      onProgress: (nextProgress) => {
        if (nextProgress.downloadUrl) {
          lastDownloadUrlRef.current = nextProgress.downloadUrl;
        }
        setExportProgress(nextProgress);
        if (nextProgress.phase === 'completed' || nextProgress.phase === 'error') {
          setPlaybackTime(0);
        }
      },
    });
  };

  const handleCancelExport = () => {
    videoExporter.cancelExport();
    setIsPlaying(false);
    setPlaybackTime(0);
  };

  const isExporting =
    exportProgress.phase === 'preparing' ||
    exportProgress.phase === 'recording' ||
    exportProgress.phase === 'finalizing';

  return (
    <div id="top" className="min-h-screen flex flex-col bg-[#0C0E12] text-[#F3F4F6]">
      <StudioHeader
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onStartExport={handleStartExport}
        onImportGlbFile={handleImportGlbFile}
        isExporting={isExporting}
        isImportingGlb={isImportingGlb}
        hasProject={Boolean(project)}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_370px] lg:items-start">
          {/* Columna principal: fuente MIDI, lienzo 16:9 y barra de transporte */}
          <div className="flex flex-col gap-4 min-w-0">
            <section
              aria-label="Fuente MIDI y metadatos"
              className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#14171E] px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Music
                    className="h-4 w-4 text-amber-400 shrink-0"
                    aria-hidden="true"
                  />
                  <h1 className="font-display text-base font-semibold text-[#F3F4F6] truncate">
                    {project ? project.title : 'Sin composición activa'}
                  </h1>
                </div>
                {project && (
                  <p className="mt-0.5 text-xs text-[#9CA3AF] tabular-nums">
                    <span>{project.bpm} BPM</span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span>
                      {project.tracks.length}{' '}
                      {project.tracks.length === 1 ? 'pista' : 'pistas'}
                    </span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span>{project.totalNotes} notas</span>
                    <span className="mx-1.5" aria-hidden="true">
                      ·
                    </span>
                    <span>{formatTimecode(project.duration)}</span>
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <div className="flex items-center gap-2">
                  <label htmlFor="demo-selector" className="sr-only">
                    Composición de demostración
                  </label>
                  <select
                    id="demo-selector"
                    value={selectedDemoId}
                    disabled={isExporting}
                    onChange={(e) => {
                      if (e.target.value) {
                        handleSelectDemo(e.target.value);
                      }
                    }}
                    className="h-9 rounded-lg border border-white/10 bg-[#0C0E12] px-3 text-xs font-medium text-[#E5E7EB] focus:border-amber-500 focus:outline-none disabled:opacity-50"
                  >
                    {!selectedDemoId && (
                      <option value="">Archivo personalizado</option>
                    )}
                    {DEMO_COMPOSITIONS.map((demo) => (
                      <option key={demo.id} value={demo.id}>
                        Demo: {demo.title}
                      </option>
                    ))}
                  </select>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mid,.midi,audio/midi,audio/x-midi"
                  onChange={handleFileSelected}
                  className="hidden"
                  aria-label="Seleccionar archivo MIDI"
                />
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/15 bg-[#0C0E12] px-3.5 text-xs font-semibold text-[#F3F4F6] transition-colors hover:bg-white/5 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cargar MIDI (.mid)</span>
                </button>
              </div>
            </section>

            {loadError && (
              <div
                role="alert"
                className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-rose-400"
                    aria-hidden="true"
                  />
                  <span>{loadError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setLoadError(null)}
                  className="text-xs font-medium text-rose-200 underline hover:text-white shrink-0"
                >
                  Cerrar
                </button>
              </div>
            )}

            <CanvasStage
              project={project}
              renderSettings={renderSettings}
              isPlaying={isPlaying}
              playbackTime={playbackTime}
              onSyncTime={setPlaybackTime}
              onPlaybackEnded={handlePlaybackEnded}
              exportProgress={exportProgress}
              onCancelExport={handleCancelExport}
              importedPianoModel={importedPianoModel}
              onPianoInfoChange={setPiano3dInfo}
              importedTvModel={importedTvModel}
              tvSettings={tvSettings}
              onTvInfoChange={setTv3dInfo}
              tvTimeCaptureRef={tvTimeCaptureRef}
              threeExportBridgeRef={threeExportBridgeRef}
            />

            <TransportBar
              isPlaying={isPlaying}
              isExporting={isExporting}
              currentTime={playbackTime}
              duration={project?.duration ?? 0}
              masterVolumeDb={masterVolumeDb}
              disabled={!project}
              is3DMode={is3DScenario(renderSettings.scenario)}
              visualMode3D={renderSettings.visualMode3D}
              onChangeVisualMode3D={(visualMode3D) =>
                handleUpdateRenderSettings({ visualMode3D })
              }
              onTogglePlay={handleTogglePlay}
              onStop={handleStop}
              onSeek={handleSeek}
              onMasterVolumeChange={handleMasterVolumeChange}
            />
          </div>

          {/* Panel lateral de configuración del estudio */}
          <StudioSidebar
            activeTab={activeTab}
            onSelectTab={setActiveTab}
            project={project}
            renderSettings={renderSettings}
            onUpdateRenderSettings={handleUpdateRenderSettings}
            onUpdateTrack={handleUpdateTrack}
            exportSettings={exportSettings}
            onUpdateExportSettings={handleUpdateExportSettings}
            exportProgress={exportProgress}
            onStartExport={handleStartExport}
            onCancelExport={handleCancelExport}
            piano3dInfo={piano3dInfo}
            onResetDefaultGlb={handleResetDefaultGlb}
            tvSettings={tvSettings}
            onUpdateTvSettings={handleUpdateTvSettings}
            tv3dInfo={tv3dInfo}
            isImportingTvGlb={isImportingTvGlb}
            onImportTvGlbFile={handleImportTvGlbFile}
            onResetDefaultTvGlb={handleResetDefaultTvGlb}
            onSelectLocalVideoFile={handleSelectLocalVideoFile}
            onCaptureCurrentTvTime={handleCaptureCurrentTvTime}
            onSelectEnvironmentFile={handleEnvironmentFileSelected}
          />
        </div>
      </main>
    </div>
  );
}
