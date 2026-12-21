import {
  AlertTriangle,
  Clock,
  Download,
  Film,
  Globe,
  Loader2,
  Search,
  Sliders,
  Tv,
  Upload,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { INSTRUMENT_PRESET_LABELS } from '../audio/audioEngine';
import {
  is3DScenario,
  type ExportProgress,
  type ExportSettings,
  type InstrumentPresetId,
  type MidiTrackItem,
  type ParsedMidiProject,
  type Piano3DLoadInfo,
  type PianoCameraPresetId,
  type RenderSettings,
  type Tv3DLoadInfo,
  type TvVideoSettings,
  type VideoExportFormatId,
  type VideoResolutionId,
  type VisualPaletteId,
  type VisualScenarioId,
  type YouTubeSearchResult,
} from '../types/music';
import {
  isMp4ExportSupported,
} from '../video/videoExporter';
import {
  parseYouTubeVideoId,
  searchYouTubeVideos,
} from '../video/youtubeService';
import { PALETTE_THEMES } from '../visual/canvasRenderer';
import type { StudioTabId } from './StudioHeader';

interface StudioSidebarProps {
  activeTab: StudioTabId;
  onSelectTab: (tab: StudioTabId) => void;
  project: ParsedMidiProject | null;
  renderSettings: RenderSettings;
  onUpdateRenderSettings: (patch: Partial<RenderSettings>) => void;
  onUpdateTrack: (
    trackIndex: number,
    patch: Partial<Pick<MidiTrackItem, 'presetId' | 'muted' | 'solo' | 'volume'>>
  ) => void;
  exportSettings: ExportSettings;
  onUpdateExportSettings: (patch: Partial<ExportSettings>) => void;
  exportProgress: ExportProgress;
  onStartExport: () => void;
  onCancelExport: () => void;
  piano3dInfo: Piano3DLoadInfo | null;
  onResetDefaultGlb: () => void;
  tvSettings: TvVideoSettings;
  onUpdateTvSettings: (patch: Partial<TvVideoSettings>) => void;
  tv3dInfo: Tv3DLoadInfo | null;
  isImportingTvGlb: boolean;
  onImportTvGlbFile: (file: File) => void;
  onResetDefaultTvGlb: () => void;
  onSelectLocalVideoFile: (file: File) => void;
  onCaptureCurrentTvTime: () => void;
  onSelectEnvironmentFile: (file: File) => void;
}

const SCENARIO_OPTIONS: {
  id: VisualScenarioId;
  title: string;
  description: string;
}[] = [
  {
    id: 'piano-3d-glb',
    title: 'Piano de Cola 3D (GLB)',
    description: 'Modelo 3D PBR con 88 teclas separadas y cámara orbital.',
  },
  {
    id: 'piano-3d-tour',
    title: 'Recorrido Automático 3D',
    description: 'Cámara cinematográfica en órbita continua por todo el escenario.',
  },
  {
    id: 'piano-cascade',
    title: 'Cascada de Piano',
    description: 'Notas descendentes con teclado iluminado de 88 teclas.',
  },
  {
    id: 'orbital-constellation',
    title: 'Constelación Orbital',
    description: 'Anillos armónicos de 12 tonos con enlaces y ondas.',
  },
  {
    id: 'cinematic-waves',
    title: 'Ondas Cinemáticas',
    description: 'Filamentos acústicos por pista que reaccionan a la polifonía.',
  },
  {
    id: 'harmonic-columns',
    title: 'Columnas Armónicas',
    description: 'Espectro vertical arquitectónico con reflejo en suelo oscuro.',
  },
];

const CAMERA_PRESETS: { id: PianoCameraPresetId; label: string }[] = [
  { id: 'classic', label: 'Clásica' },
  { id: 'overhead', label: 'Teclado' },
  { id: 'cinematic', label: 'Lateral' },
];

const INSTRUMENT_OPTIONS: InstrumentPresetId[] = [
  'piano',
  'synth',
  'bass',
  'strings',
  'bell',
  'brass',
];

export function StudioSidebar({
  activeTab,
  onSelectTab,
  project,
  renderSettings,
  onUpdateRenderSettings,
  onUpdateTrack,
  exportSettings,
  onUpdateExportSettings,
  exportProgress,
  onStartExport,
  onCancelExport,
  piano3dInfo,
  onResetDefaultGlb,
  tvSettings,
  onUpdateTvSettings,
  tv3dInfo,
  isImportingTvGlb,
  onImportTvGlbFile,
  onResetDefaultTvGlb,
  onSelectLocalVideoFile,
  onCaptureCurrentTvTime,
  onSelectEnvironmentFile,
}: StudioSidebarProps) {
  const isExporting =
    exportProgress.phase === 'preparing' ||
    exportProgress.phase === 'recording' ||
    exportProgress.phase === 'finalizing';

  const is3DMode = is3DScenario(renderSettings.scenario);
  const isTourMode = renderSettings.scenario === 'piano-3d-tour';

  const tvGlbInputRef = useRef<HTMLInputElement | null>(null);
  const envFileInputRef = useRef<HTMLInputElement | null>(null);
  const localVideoInputRef = useRef<HTMLInputElement | null>(null);

  const [ytQuery, setYtQuery] = useState<string>(project?.title || '');
  const [ytSearchLoading, setYtSearchLoading] = useState(false);
  const [ytSearchWarning, setYtSearchWarning] = useState<string | null>(null);
  const [ytResults, setYtResults] = useState<YouTubeSearchResult[]>([]);
  const lastProjectIdRef = useRef<string | undefined>(project?.id);

  useEffect(() => {
    if (project?.id && project.id !== lastProjectIdRef.current) {
      lastProjectIdRef.current = project.id;
      setYtQuery(project.title);
    } else if (project?.title && !ytQuery) {
      setYtQuery(project.title);
    }
  }, [project?.id, project?.title, ytQuery]);

  const handleRunYouTubeSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = ytQuery.trim();
    if (!trimmed) return;

    setYtSearchLoading(true);
    setYtSearchWarning(null);
    try {
      const directId = parseYouTubeVideoId(trimmed);
      const response = await searchYouTubeVideos(trimmed);
      setYtResults(response.results);
      if (response.warning) {
        setYtSearchWarning(response.warning);
      }
      if (directId && response.results.length > 0) {
        const first = response.results[0];
        onUpdateTvSettings({
          showTv: true,
          sourceMode: 'youtube',
          youtubeVideoId: first.videoId,
          youtubeTitle: first.title,
        });
      }
    } finally {
      setYtSearchLoading(false);
    }
  };

  return (
    <aside className="flex flex-col rounded-xl border border-white/10 bg-[#14171E] overflow-hidden lg:max-h-[calc(100vh-104px)]">
      <div
        role="tablist"
        aria-label="Paneles de configuración"
        className="grid grid-cols-3 border-b border-white/10 bg-[#0C0E12]/60 p-1.5 gap-1 shrink-0"
      >
        {(
          [
            { id: 'escenario', label: 'Escenario' },
            { id: 'pistas', label: 'Pistas' },
            { id: 'exportar', label: 'Exportación' },
          ] as { id: StudioTabId; label: string }[]
        ).map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => onSelectTab(tab.id)}
              className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                selected
                  ? 'bg-[#1E232E] text-[#F3F4F6]'
                  : 'text-[#9CA3AF] hover:text-[#F3F4F6]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {activeTab === 'escenario' && (
          <>
            <section className="space-y-3">
              <h2 className="font-display text-sm font-semibold text-[#F3F4F6]">
                Escenario visual
              </h2>
              <div className="grid grid-cols-1 gap-2">
                {SCENARIO_OPTIONS.map((option) => {
                  const active = renderSettings.scenario === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() =>
                        onUpdateRenderSettings({ scenario: option.id })
                      }
                      aria-pressed={active}
                      className={`w-full rounded-lg border p-2.5 text-left transition-colors ${
                        active
                          ? 'border-amber-500 bg-amber-500/10'
                          : 'border-white/10 bg-[#0C0E12]/60 hover:border-white/20'
                      }`}
                    >
                      <div className="text-sm font-semibold text-[#F3F4F6]">
                        {option.title}
                      </div>
                      <div className="mt-0.5 text-xs text-[#9CA3AF]">
                        {option.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {is3DMode && (
              <section className="space-y-3.5 border-t border-white/10 pt-4">
                <h2 className="font-display text-sm font-semibold text-[#F3F4F6]">
                  Modelo 3D y cámara
                </h2>

                {piano3dInfo && (
                  <div className="text-xs text-[#9CA3AF] space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-medium text-[#E5E7EB] truncate">
                        {piano3dInfo.sourceName}
                      </p>
                      {piano3dInfo.isCustomGlb && (
                        <button
                          type="button"
                          onClick={onResetDefaultGlb}
                          className="text-[11px] font-medium text-amber-400 hover:text-amber-300 underline shrink-0"
                        >
                          Usar integrado
                        </button>
                      )}
                    </div>
                    <p className="tabular-nums">{piano3dInfo.statusMessage}</p>
                    {piano3dInfo.detectedMaterials.length > 0 && (
                      <p className="text-[11px] text-[#6B7280] truncate">
                        Materiales: {piano3dInfo.detectedMaterials.join(' · ')}
                      </p>
                    )}
                  </div>
                )}

                {isTourMode ? (
                  <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    Recorrido automático activo: la cámara orbita suavemente por todo el escenario en sincronía con la obra.
                  </p>
                ) : (
                  <div>
                    <span className="block text-xs font-medium text-[#9CA3AF] mb-1.5">
                      Ángulo de cámara
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {CAMERA_PRESETS.map((cam) => {
                        const active = renderSettings.cameraPreset3D === cam.id;
                        return (
                          <button
                            key={cam.id}
                            type="button"
                            onClick={() =>
                              onUpdateRenderSettings({ cameraPreset3D: cam.id })
                            }
                            aria-pressed={active}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                              active
                                ? 'border-amber-500 bg-amber-500/15 text-[#F3F4F6]'
                                : 'border-white/10 bg-[#0C0E12]/60 text-[#D1D5DB] hover:border-white/20'
                            }`}
                          >
                            {cam.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <label className="flex items-center justify-between gap-3 text-sm text-[#D1D5DB] cursor-pointer">
                  <span>Mostrar taburete</span>
                  <input
                    type="checkbox"
                    checked={renderSettings.showChair}
                    onChange={(e) =>
                      onUpdateRenderSettings({ showChair: e.target.checked })
                    }
                    className="h-4 w-4 accent-amber-500"
                  />
                </label>

                <div className="border-t border-white/10 pt-3 space-y-2.5">
                  <label className="flex items-center justify-between gap-3 text-sm text-[#D1D5DB] cursor-pointer">
                    <span>Mostrar TV Retro</span>
                    <input
                      type="checkbox"
                      checked={tvSettings.showTv}
                      onChange={(e) =>
                        onUpdateTvSettings({ showTv: e.target.checked })
                      }
                      className="h-4 w-4 accent-amber-500"
                    />
                  </label>

                  <input
                    ref={tvGlbInputRef}
                    type="file"
                    accept=".glb"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) onImportTvGlbFile(file);
                    }}
                    className="hidden"
                    aria-label="Importar modelo 3D de televisor GLB"
                  />

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={isExporting || isImportingTvGlb}
                      onClick={() => tvGlbInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0C0E12] px-3 py-1.5 text-xs font-medium text-[#E5E7EB] hover:bg-white/5 disabled:opacity-50 transition-colors"
                    >
                      <Upload className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                      <span>
                        {isImportingTvGlb ? 'Cargando TV...' : 'Importar TV (.GLB)'}
                      </span>
                    </button>

                    {tv3dInfo?.isCustomGlb && (
                      <button
                        type="button"
                        onClick={onResetDefaultTvGlb}
                        className="text-[11px] font-medium text-amber-400 hover:text-amber-300 underline shrink-0"
                      >
                        Usar TV integrada
                      </button>
                    )}
                  </div>

                  {tv3dInfo && (
                    <p className="text-[11px] text-[#6B7280] truncate">
                      {tv3dInfo.sourceName} · {tv3dInfo.statusMessage}
                    </p>
                  )}
                </div>
              </section>
            )}

            {is3DMode && (
              <section className="space-y-3.5 border-t border-white/10 pt-4">
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-amber-400" aria-hidden="true" />
                  <h2 className="font-display text-sm font-semibold text-[#F3F4F6]">
                    Entorno 360° e Iluminación
                  </h2>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'studio-neutral', label: 'Estudio Neutro' },
                    { id: 'sunset-golden', label: 'Atardecer Dorado' },
                    { id: 'neon-night', label: 'Noche Neón' },
                    { id: 'concert-hall', label: 'Sala de Conciertos' },
                    { id: 'clear-sky', label: 'Cielo Despejado' },
                  ].map((preset) => {
                    const active = renderSettings.environmentPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          onUpdateRenderSettings({
                            environmentPreset: preset.id as any,
                            customEnvironmentUrl: undefined,
                            customEnvironmentName: undefined,
                          })
                        }
                        className={`rounded-lg border px-3 py-2 text-xs font-medium text-left transition-colors ${
                          active
                            ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                            : 'border-white/10 bg-[#0C0E12] text-[#D1D5DB] hover:bg-white/5'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <input
                  ref={envFileInputRef}
                  type="file"
                  accept=".hdr,.exr,.jpg,.jpeg,.png,.webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) onSelectEnvironmentFile(file);
                  }}
                  className="hidden"
                  aria-label="Cargar archivo HDRI o Skybox 360"
                />

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => envFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0C0E12] px-3 py-1.5 text-xs font-medium text-[#E5E7EB] hover:bg-white/5 transition-colors"
                  >
                    <Upload className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                    <span>Subir HDRI / Skybox (.hdr, .exr, .jpg)</span>
                  </button>

                  {renderSettings.environmentPreset === 'custom' && (
                    <span className="text-[11px] text-amber-300 truncate max-w-[140px]" title={renderSettings.customEnvironmentName}>
                      {renderSettings.customEnvironmentName || 'Personalizado'}
                    </span>
                  )}
                </div>

                <div className="space-y-3 pt-2">
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[#9CA3AF]">Exposición de escena (Brillo)</span>
                      <span className="font-mono text-[#E5E7EB] tabular-nums">
                        {renderSettings.toneMappingExposure.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.4}
                      max={1.8}
                      step={0.05}
                      value={renderSettings.toneMappingExposure}
                      onChange={(e) =>
                        onUpdateRenderSettings({
                          toneMappingExposure: parseFloat(e.target.value),
                        })
                      }
                      className="h-1.5 w-full cursor-pointer accent-amber-500"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[#9CA3AF]">Intensidad ambiental HDRI</span>
                      <span className="font-mono text-[#E5E7EB] tabular-nums">
                        {Math.round(renderSettings.environmentIntensity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={2.5}
                      step={0.05}
                      value={renderSettings.environmentIntensity}
                      onChange={(e) =>
                        onUpdateRenderSettings({
                          environmentIntensity: parseFloat(e.target.value),
                        })
                      }
                      className="h-1.5 w-full cursor-pointer accent-amber-500"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[#9CA3AF]">Rotación horizontal 360°</span>
                      <span className="font-mono text-[#E5E7EB] tabular-nums">
                        {Math.round(renderSettings.environmentRotation)}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={360}
                      step={5}
                      value={renderSettings.environmentRotation}
                      onChange={(e) =>
                        onUpdateRenderSettings({
                          environmentRotation: parseFloat(e.target.value),
                        })
                      }
                      className="h-1.5 w-full cursor-pointer accent-amber-500"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="text-[#9CA3AF]">Desenfoque de fondo (Bokeh)</span>
                      <span className="font-mono text-[#E5E7EB] tabular-nums">
                        {Math.round(renderSettings.backgroundBlurriness * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.0}
                      max={1.0}
                      step={0.05}
                      value={renderSettings.backgroundBlurriness}
                      onChange={(e) =>
                        onUpdateRenderSettings({
                          backgroundBlurriness: parseFloat(e.target.value),
                        })
                      }
                      className="h-1.5 w-full cursor-pointer accent-amber-500"
                    />
                  </div>

                  <label className="flex items-center justify-between gap-3 text-xs text-[#D1D5DB] cursor-pointer pt-1">
                    <span>Mostrar fondo 360° visible</span>
                    <input
                      type="checkbox"
                      checked={renderSettings.showBackground360}
                      onChange={(e) =>
                        onUpdateRenderSettings({
                          showBackground360: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-amber-500"
                    />
                  </label>
                </div>
              </section>
            )}

            {is3DMode && (
              <section className="space-y-3.5 border-t border-white/10 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Tv className="h-4 w-4 text-amber-400" aria-hidden="true" />
                    <h2 className="font-display text-sm font-semibold text-[#F3F4F6]">
                      Televisor &amp; Video
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateTvSettings({ muted: !tvSettings.muted })
                    }
                    aria-pressed={!tvSettings.muted}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                      tvSettings.muted
                        ? 'border-white/10 bg-[#0C0E12] text-[#9CA3AF] hover:text-[#F3F4F6]'
                        : 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                    }`}
                  >
                    {tvSettings.muted ? (
                      <VolumeX className="h-3 w-3" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-3 w-3" aria-hidden="true" />
                    )}
                    <span>{tvSettings.muted ? 'TV Silenciada' : 'Audio TV'}</span>
                  </button>
                </div>

                <form onSubmit={handleRunYouTubeSearch} className="space-y-2">
                  <label
                    htmlFor="tv-youtube-search"
                    className="block text-xs font-medium text-[#9CA3AF]"
                  >
                    Buscar en YouTube (o pegar URL / ID)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="tv-youtube-search"
                      type="text"
                      value={ytQuery}
                      onChange={(e) => setYtQuery(e.target.value)}
                      placeholder="Título, URL o ID de YouTube"
                      className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0C0E12] px-2.5 py-1.5 text-xs text-[#F3F4F6] placeholder:text-[#6B7280] focus:border-amber-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={ytSearchLoading || !ytQuery.trim()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-[#0C0E12] hover:bg-amber-400 disabled:opacity-50 shrink-0 transition-colors"
                    >
                      {ytSearchLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Search className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Buscar</span>
                    </button>
                  </div>
                </form>

                {ytSearchWarning && (
                  <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-200">
                    {ytSearchWarning}
                  </p>
                )}

                {ytResults.length > 0 && (
                  <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                    {ytResults.map((item) => {
                      const isActiveYt =
                        tvSettings.sourceMode === 'youtube' &&
                        tvSettings.youtubeVideoId === item.videoId;
                      return (
                        <button
                          key={item.videoId}
                          type="button"
                          onClick={() =>
                            onUpdateTvSettings({
                              showTv: true,
                              sourceMode: 'youtube',
                              youtubeVideoId: item.videoId,
                              youtubeTitle: item.title,
                            })
                          }
                          className={`flex w-full items-center gap-2.5 rounded-lg border p-1.5 text-left transition-colors ${
                            isActiveYt
                              ? 'border-amber-500 bg-amber-500/10'
                              : 'border-white/10 bg-[#0C0E12]/60 hover:border-white/25'
                          }`}
                        >
                          <img
                            src={item.thumbnailUrl}
                            alt=""
                            className="h-11 w-16 rounded object-cover shrink-0 bg-black"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium text-[#F3F4F6]">
                              {item.title}
                            </p>
                            <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
                              <span className="truncate">{item.channelName}</span>
                              <span className="font-mono shrink-0 tabular-nums">
                                {item.durationLabel}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-2 border-t border-white/10 pt-3">
                  <input
                    ref={localVideoInputRef}
                    type="file"
                    accept="video/mp4,video/webm,video/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) onSelectLocalVideoFile(file);
                    }}
                    className="hidden"
                    aria-label="Seleccionar video local MP4 para el televisor"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => localVideoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#0C0E12] px-3 py-1.5 text-xs font-medium text-[#E5E7EB] hover:bg-white/5 disabled:opacity-50 transition-colors"
                    >
                      <Video className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                      <span>Video Local (.MP4)</span>
                    </button>

                    {tvSettings.sourceMode !== 'none' && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateTvSettings({
                            sourceMode: 'none',
                            youtubeVideoId: '',
                            youtubeTitle: '',
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-[#9CA3AF] hover:text-rose-300 transition-colors"
                      >
                        <X className="h-3 w-3" aria-hidden="true" />
                        <span>Quitar video</span>
                      </button>
                    )}
                  </div>

                  {tvSettings.sourceMode !== 'none' && (
                    <div className="rounded-lg border border-white/10 bg-[#0C0E12]/70 px-2.5 py-2 text-[11px] text-[#D1D5DB]">
                      <span className="font-semibold text-amber-400">
                        {tvSettings.sourceMode === 'youtube'
                          ? 'YouTube activo: '
                          : 'MP4 local activo: '}
                      </span>
                      <span className="break-all">
                        {tvSettings.sourceMode === 'youtube'
                          ? tvSettings.youtubeTitle || tvSettings.youtubeVideoId
                          : tvSettings.localVideoName}
                      </span>
                    </div>
                  )}
                </div>

                <div className="space-y-2 border-t border-white/10 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="tv-start-offset-number"
                      className="text-xs font-medium text-[#9CA3AF]"
                    >
                      Inicio del video (seg)
                    </label>
                    <input
                      id="tv-start-offset-number"
                      type="number"
                      min={0}
                      max={36000}
                      step={0.1}
                      value={tvSettings.startOffsetSeconds}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        onUpdateTvSettings({
                          startOffsetSeconds:
                            Number.isFinite(val) && val >= 0 ? val : 0,
                        });
                      }}
                      className="w-20 rounded-md border border-white/10 bg-[#0C0E12] px-2 py-1 text-right font-mono text-xs text-[#F3F4F6] tabular-nums focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <input
                    aria-label="Deslizador de inicio del video en segundos"
                    type="range"
                    min={0}
                    max={300}
                    step={0.1}
                    value={Math.min(300, tvSettings.startOffsetSeconds)}
                    onChange={(e) =>
                      onUpdateTvSettings({
                        startOffsetSeconds: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="h-1.5 w-full cursor-pointer accent-amber-500"
                  />
                  <button
                    type="button"
                    disabled={tvSettings.sourceMode === 'none'}
                    onClick={onCaptureCurrentTvTime}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#0C0E12] px-3 py-1.5 text-xs font-medium text-[#E5E7EB] hover:bg-white/5 disabled:opacity-40 transition-colors"
                  >
                    <Clock className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
                    <span>Fijar momento actual</span>
                  </button>
                </div>
              </section>
            )}

            <section className="space-y-3 border-t border-white/10 pt-4">
              <h2 className="font-display text-sm font-semibold text-[#F3F4F6]">
                Paleta cromática
              </h2>
              <div className="grid grid-cols-2 gap-2">
                {(Object.keys(PALETTE_THEMES) as VisualPaletteId[]).map(
                  (paletteId) => {
                    const theme = PALETTE_THEMES[paletteId];
                    const active = renderSettings.palette === paletteId;
                    return (
                      <button
                        key={paletteId}
                        type="button"
                        onClick={() =>
                          onUpdateRenderSettings({ palette: paletteId })
                        }
                        aria-pressed={active}
                        className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                          active
                            ? 'border-amber-500 bg-amber-500/10 text-[#F3F4F6]'
                            : 'border-white/10 bg-[#0C0E12]/60 text-[#D1D5DB] hover:border-white/20'
                        }`}
                      >
                        <span
                          className="h-3.5 w-3.5 rounded-sm border border-white/20 shrink-0"
                          style={{
                            background: `linear-gradient(135deg, ${theme.bgBottom}, ${theme.ambientGlow})`,
                          }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{theme.label}</span>
                      </button>
                    );
                  }
                )}
              </div>
            </section>

            <section className="space-y-4 border-t border-white/10 pt-4">
              <h2 className="font-display text-sm font-semibold text-[#F3F4F6]">
                Títulos y acabado
              </h2>

              <label className="flex items-center justify-between gap-3 text-sm text-[#D1D5DB] cursor-pointer">
                <span>Mostrar título en el video</span>
                <input
                  type="checkbox"
                  checked={renderSettings.showTitleOverlay}
                  onChange={(e) =>
                    onUpdateRenderSettings({
                      showTitleOverlay: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-amber-500"
                />
              </label>

              {renderSettings.showTitleOverlay && (
                <div className="space-y-2.5">
                  <div>
                    <label
                      htmlFor="custom-title-input"
                      className="block text-xs font-medium text-[#9CA3AF] mb-1"
                    >
                      Título de la obra
                    </label>
                    <input
                      id="custom-title-input"
                      type="text"
                      value={renderSettings.customTitle}
                      placeholder={project?.title || 'Título del video'}
                      onChange={(e) =>
                        onUpdateRenderSettings({ customTitle: e.target.value })
                      }
                      className="w-full rounded-lg border border-white/10 bg-[#0C0E12] px-3 py-2 text-sm text-[#F3F4F6] placeholder:text-[#6B7280] focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="custom-subtitle-input"
                      className="block text-xs font-medium text-[#9CA3AF] mb-1"
                    >
                      Subtítulo opcional
                    </label>
                    <input
                      id="custom-subtitle-input"
                      type="text"
                      value={renderSettings.customSubtitle}
                      placeholder="Ej. Arreglo para Piano y Cuerdas"
                      onChange={(e) =>
                        onUpdateRenderSettings({
                          customSubtitle: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-white/10 bg-[#0C0E12] px-3 py-2 text-sm text-[#F3F4F6] placeholder:text-[#6B7280] focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {!is3DMode && (
                <label className="flex items-center justify-between gap-3 text-sm text-[#D1D5DB] cursor-pointer">
                  <span>Estelas luminosas</span>
                  <input
                    type="checkbox"
                    checked={renderSettings.showNoteTrails}
                    onChange={(e) =>
                      onUpdateRenderSettings({
                        showNoteTrails: e.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-amber-500"
                  />
                </label>
              )}

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="glow-range" className="text-[#9CA3AF]">
                    Intensidad de brillo
                  </label>
                  <span className="font-mono text-[#E5E7EB] tabular-nums">
                    {Math.round(renderSettings.glowIntensity * 100)}%
                  </span>
                </div>
                <input
                  id="glow-range"
                  type="range"
                  min={0.2}
                  max={1.5}
                  step={0.05}
                  value={renderSettings.glowIntensity}
                  onChange={(e) =>
                    onUpdateRenderSettings({
                      glowIntensity: parseFloat(e.target.value),
                    })
                  }
                  className="h-1.5 w-full cursor-pointer accent-amber-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <label htmlFor="lookahead-range" className="text-[#9CA3AF]">
                    Ventana de anticipación
                  </label>
                  <span className="font-mono text-[#E5E7EB] tabular-nums">
                    {renderSettings.lookAheadSeconds.toFixed(1)} s
                  </span>
                </div>
                <input
                  id="lookahead-range"
                  type="range"
                  min={1.5}
                  max={5.0}
                  step={0.25}
                  value={renderSettings.lookAheadSeconds}
                  onChange={(e) =>
                    onUpdateRenderSettings({
                      lookAheadSeconds: parseFloat(e.target.value),
                    })
                  }
                  className="h-1.5 w-full cursor-pointer accent-amber-500"
                />
              </div>
            </section>
          </>
        )}

        {activeTab === 'pistas' && (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-[#F3F4F6]">
                Pistas e instrumentos
              </h2>
              {project && (
                <span className="font-mono text-xs text-[#9CA3AF] tabular-nums">
                  {project.tracks.length}{' '}
                  {project.tracks.length === 1 ? 'pista' : 'pistas'}
                </span>
              )}
            </div>

            {!project ? (
              <p className="text-sm text-[#9CA3AF]">
                Carga un archivo MIDI para asignar instrumentos y mezclar pistas.
              </p>
            ) : (
              <div className="divide-y divide-white/10">
                {project.tracks.map((track) => (
                  <div
                    key={track.index}
                    className="py-4 first:pt-0 last:pb-0 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: track.color }}
                            aria-hidden="true"
                          />
                          <span className="truncate text-sm font-semibold text-[#F3F4F6]">
                            {track.name}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-[#9CA3AF] tabular-nums">
                          {track.notes.length} notas · Canal {track.channel + 1}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTrack(track.index, { muted: !track.muted })
                          }
                          aria-pressed={track.muted}
                          aria-label={`Silenciar ${track.name}`}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                            track.muted
                              ? 'border-rose-500/60 bg-rose-500/15 text-rose-200'
                              : 'border-white/10 bg-[#0C0E12] text-[#D1D5DB] hover:bg-white/5'
                          }`}
                        >
                          {track.muted ? (
                            <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>Silenciar</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTrack(track.index, { solo: !track.solo })
                          }
                          aria-pressed={track.solo}
                          aria-label={`Solo en ${track.name}`}
                          className={`rounded-md border px-2 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                            track.solo
                              ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                              : 'border-white/10 bg-[#0C0E12] text-[#D1D5DB] hover:bg-white/5'
                          }`}
                        >
                          Solo
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor={`instrument-select-${track.index}`}
                          className="block text-[11px] font-medium text-[#9CA3AF] mb-1"
                        >
                          Instrumento
                        </label>
                        <select
                          id={`instrument-select-${track.index}`}
                          value={track.presetId}
                          onChange={(e) =>
                            onUpdateTrack(track.index, {
                              presetId: e.target.value as InstrumentPresetId,
                            })
                          }
                          className="w-full rounded-lg border border-white/10 bg-[#0C0E12] px-2.5 py-1.5 text-xs text-[#F3F4F6] focus:border-amber-500 focus:outline-none"
                        >
                          {INSTRUMENT_OPTIONS.map((preset) => (
                            <option key={preset} value={preset}>
                              {INSTRUMENT_PRESET_LABELS[preset]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[11px] mb-1">
                          <label
                            htmlFor={`track-vol-${track.index}`}
                            className="text-[#9CA3AF]"
                          >
                            Nivel
                          </label>
                          <span className="font-mono text-[#D1D5DB] tabular-nums">
                            {track.volume > 0 ? `+${track.volume}` : track.volume}{' '}
                            dB
                          </span>
                        </div>
                        <input
                          id={`track-vol-${track.index}`}
                          type="range"
                          min={-24}
                          max={6}
                          step={1}
                          value={track.volume}
                          onChange={(e) =>
                            onUpdateTrack(track.index, {
                              volume: parseFloat(e.target.value),
                            })
                          }
                          className="mt-1.5 h-1.5 w-full cursor-pointer accent-amber-500"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'exportar' && (
          <section className="space-y-5">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#F3F4F6]">
                Exportación de video limpio
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#9CA3AF]">
                El renderizado final oculta automáticamente las guías de encuadre y el código de tiempo interno del lienzo, manteniendo la sincronización exacta a 60 FPS.
              </p>
            </div>

            <div className="space-y-2.5">
              <span className="block text-xs font-medium text-[#D1D5DB]">
                Formato de archivo
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {
                      id: 'mp4',
                      label: 'MP4',
                      desc: isMp4ExportSupported()
                        ? 'Universal (H.264 / AVC)'
                        : 'Sin soporte nativo (usará WebM)',
                    },
                    {
                      id: 'webm',
                      label: 'WebM',
                      desc: 'Optimizado y nativo (VP9 / Opus)',
                    },
                  ] as { id: VideoExportFormatId; label: string; desc: string }[]
                ).map((fmt) => {
                  const active = exportSettings.format === fmt.id;
                  return (
                    <button
                      key={fmt.id}
                      type="button"
                      disabled={isExporting}
                      onClick={() =>
                        onUpdateExportSettings({ format: fmt.id })
                      }
                      aria-pressed={active}
                      className={`rounded-lg border p-3 text-left transition-colors ${
                        active
                          ? 'border-amber-500 bg-amber-500/10'
                          : 'border-white/10 bg-[#0C0E12]/60 hover:border-white/20'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#F3F4F6]">
                        {fmt.label}
                      </div>
                      <div className="mt-0.5 text-[11px] text-[#9CA3AF]">
                        {fmt.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
              {exportSettings.format === 'mp4' && !isMp4ExportSupported() && (
                <p className="text-[11px] text-amber-300/90 leading-tight">
                  Tu navegador actual no admite codificación nativa directa en MP4 mediante MediaRecorder. Si inicias el renderizado, el video se procesará automáticamente en WebM con máxima compatibilidad.
                </p>
              )}
            </div>

            <div className="space-y-2.5">
              <span className="block text-xs font-medium text-[#D1D5DB]">
                Resolución de salida
              </span>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: '720p', label: '720p HD', dims: '1280 × 720', bitrate: '12 Mbps' },
                    { id: '1080p', label: '1080p Full HD', dims: '1920 × 1080', bitrate: '22 Mbps (Ultra Nítido)' },
                  ] as { id: VideoResolutionId; label: string; dims: string; bitrate: string }[]
                ).map((res) => {
                  const active = exportSettings.resolution === res.id;
                  return (
                    <button
                      key={res.id}
                      type="button"
                      disabled={isExporting}
                      onClick={() =>
                        onUpdateExportSettings({ resolution: res.id })
                      }
                      aria-pressed={active}
                      className={`rounded-lg border p-3 text-left transition-colors ${
                        active
                          ? 'border-amber-500 bg-amber-500/10'
                          : 'border-white/10 bg-[#0C0E12]/60 hover:border-white/20'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#F3F4F6]">
                        {res.label}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[#9CA3AF] tabular-nums">
                        {res.dims} · {res.bitrate}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 text-sm text-[#D1D5DB] cursor-pointer border-t border-white/10 pt-4">
              <span>Incluir audio sintetizado</span>
              <input
                type="checkbox"
                checked={exportSettings.includeAudio}
                disabled={isExporting}
                onChange={(e) =>
                  onUpdateExportSettings({ includeAudio: e.target.checked })
                }
                className="h-4 w-4 accent-amber-500"
              />
            </label>

            {is3DMode && tvSettings.showTv && tvSettings.sourceMode === 'youtube' && (
              <div
                role="note"
                className="flex items-start gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-200"
              >
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
                  aria-hidden="true"
                />
                <div>
                  <p className="font-semibold text-amber-100">
                    Aviso CORS sobre YouTube en el televisor 3D
                  </p>
                  <p className="mt-1">
                    Los navegadores bloquean la captura de un reproductor de YouTube dentro del archivo de video exportado. Para que el video aparezca en la pantalla de la TV al renderizar, carga un{' '}
                    <span className="font-semibold">Video Local (.MP4)</span> en la pestaña Escenario.
                  </p>
                </div>
              </div>
            )}

            <div className="border-t border-white/10 pt-4 space-y-3">
              {!isExporting ? (
                <button
                  type="button"
                  onClick={onStartExport}
                  disabled={!project}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-[#0C0E12] transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Film className="h-4 w-4" aria-hidden="true" />
                  <span>Iniciar renderizado de video</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onCancelExport}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-[#0C0E12] px-4 py-2.5 text-sm font-semibold text-[#F3F4F6] hover:bg-white/5"
                >
                  <Sliders className="h-4 w-4" aria-hidden="true" />
                  <span>Cancelar exportación</span>
                </button>
              )}

              {exportProgress.phase !== 'idle' && (
                <div
                  role="status"
                  className={`rounded-lg border p-3.5 text-xs ${
                    exportProgress.phase === 'error'
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                      : exportProgress.phase === 'completed'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                      : 'border-white/10 bg-[#0C0E12] text-[#D1D5DB]'
                  }`}
                >
                  <p className="font-medium">{exportProgress.message}</p>
                  {exportProgress.phase === 'completed' &&
                    exportProgress.downloadUrl && (
                      <a
                        href={exportProgress.downloadUrl}
                        download={exportProgress.filename || 'video-musical.mp4'}
                        className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-[#0C0E12] hover:bg-emerald-400 transition-colors"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Descargar video ({exportProgress.filename})</span>
                      </a>
                    )}
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </aside>
  );
}
