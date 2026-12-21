import { Layers, Pause, Play, RotateCcw, Volume2 } from 'lucide-react';
import { formatTimecodePrecise } from '../audio/midiParser';
import type { Piano3DVisualMode } from '../types/music';

interface TransportBarProps {
  isPlaying: boolean;
  isExporting: boolean;
  currentTime: number;
  duration: number;
  masterVolumeDb: number;
  disabled: boolean;
  is3DMode: boolean;
  visualMode3D: Piano3DVisualMode;
  onChangeVisualMode3D: (mode: Piano3DVisualMode) => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onSeek: (time: number) => void;
  onMasterVolumeChange: (db: number) => void;
}

const VISUAL_MODE_3D_OPTIONS: { id: Piano3DVisualMode; label: string }[] = [
  { id: 'keys-only', label: 'Solo Teclas Iluminadas' },
  { id: 'notes-only', label: 'Solo Notas Flotantes' },
  { id: 'combined', label: 'Ambos (Combinado)' },
];

export function TransportBar({
  isPlaying,
  isExporting,
  currentTime,
  duration,
  masterVolumeDb,
  disabled,
  is3DMode,
  visualMode3D,
  onChangeVisualMode3D,
  onTogglePlay,
  onStop,
  onSeek,
  onMasterVolumeChange,
}: TransportBarProps) {
  const safeDuration = Math.max(0.1, duration);
  const clampedTime = Math.max(0, Math.min(safeDuration, currentTime));

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#14171E] p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onTogglePlay}
            disabled={disabled || isExporting}
            aria-label={isPlaying ? 'Pausar reproducción' : 'Reproducir composición'}
            className="inline-flex h-10 min-w-[126px] items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 text-sm font-semibold text-[#0C0E12] transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {isPlaying ? (
              <>
                <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>Pausar</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                <span>Reproducir</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onStop}
            disabled={disabled || isExporting}
            aria-label="Reiniciar al principio"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-[#0C0E12] px-3 text-sm font-medium text-[#E5E7EB] transition-colors hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Reiniciar</span>
          </button>
        </div>

        <div className="flex flex-1 items-center gap-3 min-w-0">
          <label htmlFor="timeline-scrubber" className="sr-only">
            Posición de reproducción
          </label>
          <input
            id="timeline-scrubber"
            type="range"
            min={0}
            max={safeDuration}
            step={0.05}
            value={clampedTime}
            disabled={disabled || isExporting}
            onChange={(e) => onSeek(parseFloat(e.target.value))}
            className="h-1.5 flex-1 cursor-pointer accent-amber-500 disabled:cursor-not-allowed"
          />
          <span
            data-testid="timecode-display"
            className="font-mono text-xs text-[#E5E7EB] tabular-nums whitespace-nowrap shrink-0"
          >
            {formatTimecodePrecise(clampedTime)} / {formatTimecodePrecise(duration)}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 sm:border-l sm:border-white/10 sm:pl-4">
          <Volume2 className="h-4 w-4 text-[#9CA3AF] shrink-0" aria-hidden="true" />
          <label htmlFor="master-volume" className="sr-only">
            Volumen maestro
          </label>
          <input
            id="master-volume"
            type="range"
            min={-36}
            max={6}
            step={1}
            value={masterVolumeDb}
            onChange={(e) => onMasterVolumeChange(parseFloat(e.target.value))}
            className="h-1.5 w-24 cursor-pointer accent-amber-500"
          />
          <span className="w-12 text-right font-mono text-xs text-[#9CA3AF] tabular-nums">
            {masterVolumeDb > 0 ? `+${masterVolumeDb}` : masterVolumeDb} dB
          </span>
        </div>
      </div>

      {is3DMode && (
        <div className="flex flex-col gap-2 border-t border-white/10 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-xs font-medium text-[#9CA3AF] shrink-0">
            <Layers className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            <span>Modo visual 3D</span>
          </div>

          <div
            role="group"
            aria-label="Selector de modo visual 3D"
            className="grid grid-cols-1 gap-1 rounded-lg border border-white/10 bg-[#0C0E12] p-1 sm:inline-grid sm:grid-cols-3"
          >
            {VISUAL_MODE_3D_OPTIONS.map((option) => {
              const active = visualMode3D === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={isExporting}
                  onClick={() => onChangeVisualMode3D(option.id)}
                  aria-pressed={active}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-amber-500 text-[#0C0E12] font-semibold'
                      : 'text-[#D1D5DB] hover:bg-white/5 hover:text-[#F3F4F6]'
                  } disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
