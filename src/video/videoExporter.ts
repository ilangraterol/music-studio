import { audioEngine } from '../audio/audioEngine';
import {
  is3DScenario,
  type ExportProgress,
  type ExportSettings,
  type ParsedMidiProject,
  type RenderSettings,
  type VideoExportFormatId,
  type VideoResolutionId,
} from '../types/music';
import {
  getExportDimensions,
  renderMusicVideoFrame,
} from '../visual/canvasRenderer';

export interface MimeCandidate {
  mimeType: string;
  extension: VideoExportFormatId;
}

export const MP4_CANDIDATES: MimeCandidate[] = [
  { mimeType: 'video/mp4;codecs=avc3,opus', extension: 'mp4' },
  { mimeType: 'video/mp4;codecs=avc1,opus', extension: 'mp4' },
  { mimeType: 'video/mp4;codecs=avc3,mp4a.40.2', extension: 'mp4' },
  { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', extension: 'mp4' },
  { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4' },
  { mimeType: 'video/mp4;codecs=vp9,opus', extension: 'mp4' },
  { mimeType: 'video/mp4;codecs=avc3', extension: 'mp4' },
  { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4' },
  { mimeType: 'video/mp4', extension: 'mp4' },
];

export const WEBM_CANDIDATES: MimeCandidate[] = [
  { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm' },
  { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm' },
  { mimeType: 'video/webm', extension: 'webm' },
];

export function isMp4ExportSupported(
  isTypeSupported: (mime: string) => boolean = (mime) =>
    typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? MediaRecorder.isTypeSupported(mime)
      : false
): boolean {
  return MP4_CANDIDATES.some((c) => isTypeSupported(c.mimeType));
}

export function getPreferredMimeCandidates(
  preferredFormat: VideoExportFormatId = 'mp4',
  includeAudio = true
): MimeCandidate[] {
  let mp4List = MP4_CANDIDATES;
  let webmList = WEBM_CANDIDATES;

  if (!includeAudio) {
    mp4List = [
      { mimeType: 'video/mp4;codecs=avc3', extension: 'mp4' },
      { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4' },
      { mimeType: 'video/mp4;codecs=vp9', extension: 'mp4' },
      { mimeType: 'video/mp4', extension: 'mp4' },
    ];
    webmList = [
      { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
      { mimeType: 'video/webm;codecs=vp8', extension: 'webm' },
      { mimeType: 'video/webm', extension: 'webm' },
    ];
  }

  return preferredFormat === 'webm'
    ? [...webmList, ...mp4List]
    : [...mp4List, ...webmList];
}

export function selectSupportedMimeType(
  preferredFormat: VideoExportFormatId = 'mp4',
  isTypeSupported: (mime: string) => boolean = (mime) =>
    typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? MediaRecorder.isTypeSupported(mime)
      : false,
  includeAudio = true
): { mimeType: string; extension: VideoExportFormatId } {
  const candidates = getPreferredMimeCandidates(preferredFormat, includeAudio);

  for (const candidate of candidates) {
    if (isTypeSupported(candidate.mimeType)) {
      return candidate;
    }
  }
  return { mimeType: '', extension: preferredFormat };
}

export function createMediaRecorderWithFallback(
  stream: MediaStream,
  preferredFormat: VideoExportFormatId,
  videoBitsPerSecond: number,
  includeAudio = true
): { recorder: MediaRecorder; mimeType: string; extension: VideoExportFormatId } {
  const candidates = getPreferredMimeCandidates(preferredFormat, includeAudio);

  for (const candidate of candidates) {
    if (
      typeof MediaRecorder.isTypeSupported === 'function' &&
      !MediaRecorder.isTypeSupported(candidate.mimeType)
    ) {
      continue;
    }
    try {
      const recorder = new MediaRecorder(stream, {
        videoBitsPerSecond,
        mimeType: candidate.mimeType,
      });
      return {
        recorder,
        mimeType: candidate.mimeType,
        extension: candidate.extension,
      };
    } catch {
      // Probar el siguiente códec compatible con las pistas del stream
    }
  }

  const fallback = selectSupportedMimeType(preferredFormat, undefined, includeAudio);
  const recorder = new MediaRecorder(stream, { videoBitsPerSecond });
  return {
    recorder,
    mimeType: recorder.mimeType || fallback.mimeType,
    extension:
      recorder.mimeType.includes('webm')
        ? 'webm'
        : recorder.mimeType.includes('mp4')
        ? 'mp4'
        : fallback.extension,
  };
}

export function getExportBitrate(resolution: VideoResolutionId): number {
  return resolution === '1080p' ? 22_000_000 : 12_000_000;
}

export function computeExportMaxDurationSeconds(
  project: ParsedMidiProject
): number {
  let lastNoteEnd = 0;
  for (const track of project.tracks) {
    for (const note of track.notes) {
      const end = note.time + note.duration;
      if (end > lastNoteEnd) {
        lastNoteEnd = end;
      }
    }
  }
  const midiDuration =
    Number.isFinite(project.duration) && project.duration > 0
      ? project.duration
      : lastNoteEnd;
  return Math.max(0.1, midiDuration);
}

class VideoExporter {
  private recorder: MediaRecorder | null = null;
  private rafId: number | null = null;
  private cancelled = false;
  private active = false;

  public isExporting(): boolean {
    return this.active;
  }

  public cancelExport(): void {
    if (!this.active) return;
    this.cancelled = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    audioEngine.stop();
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // Ignore stop errors on cancel
      }
    }
  }

  public async exportVideo(params: {
    project: ParsedMidiProject;
    renderSettings: RenderSettings;
    exportSettings: ExportSettings;
    threeCanvasProvider?: () => HTMLCanvasElement | null;
    prepareThreeExport?: (width: number, height: number) => void;
    renderThreeFrame?: (currentTime: number, deltaSeconds: number) => void;
    finishThreeExport?: () => void;
    onProgress: (progress: ExportProgress) => void;
  }): Promise<void> {
    const {
      project,
      renderSettings,
      exportSettings,
      threeCanvasProvider,
      prepareThreeExport,
      renderThreeFrame,
      finishThreeExport,
      onProgress,
    } = params;

    if (this.active) {
      return;
    }

    const totalSeconds = computeExportMaxDurationSeconds(project);

    if (typeof MediaRecorder === 'undefined') {
      onProgress({
        phase: 'error',
        progress: 0,
        elapsedSeconds: 0,
        totalSeconds,
        message:
          'Tu navegador no admite la grabación directa mediante MediaRecorder.',
      });
      return;
    }

    this.active = true;
    this.cancelled = false;

    const { width, height } = getExportDimensions(exportSettings.resolution);
    const is3D = is3DScenario(renderSettings.scenario);

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = width;
    exportCanvas.height = height;
    const ctx = exportCanvas.getContext('2d');

    if (!ctx) {
      this.active = false;
      onProgress({
        phase: 'error',
        progress: 0,
        elapsedSeconds: 0,
        totalSeconds,
        message: 'No se pudo inicializar el contexto gráfico del lienzo.',
      });
      return;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (is3D && prepareThreeExport) {
      prepareThreeExport(width, height);
    }

    const drawFrameToExportCanvas = (currentTime: number, dt: number) => {
      if (is3D && threeCanvasProvider && renderThreeFrame) {
        renderThreeFrame(currentTime, dt);
        const glCanvas = threeCanvasProvider();
        if (glCanvas) {
          ctx.drawImage(glCanvas, 0, 0, width, height);
          return;
        }
      }

      renderMusicVideoFrame({
        ctx,
        width,
        height,
        project,
        currentTime,
        settings: renderSettings,
        isExporting: true,
      });
    };

    const runSingleRecordingAttempt = async (
      formatToAttempt: VideoExportFormatId,
      isFallbackAttempt = false
    ): Promise<{ shouldFallbackToWebm: boolean }> => {
      onProgress({
        phase: 'preparing',
        progress: 0,
        elapsedSeconds: 0,
        totalSeconds,
        message: isFallbackAttempt
          ? 'El codificador MP4 de tu navegador no pudo inicializarse; cambiando automáticamente a WebM a 60 FPS...'
          : `Preparando lienzo limpio (${width}×${height} a 60 FPS en ${formatToAttempt.toUpperCase()})...`,
      });

      // Dibujar cuadro inicial en t = 0 antes de capturar el stream
      drawFrameToExportCanvas(0, 1 / 60);

      await audioEngine.ensureAudioUnlocked();
      audioEngine.stop();

      const canvasStream = exportCanvas.captureStream(exportSettings.fps);
      const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

      if (exportSettings.includeAudio) {
        const audioStream = audioEngine.getAudioStream();
        if (audioStream) {
          audioStream.getAudioTracks().forEach((t) => combinedTracks.push(t));
        }
      }

      const finalStream = new MediaStream(combinedTracks);
      const videoBitsPerSecond = getExportBitrate(exportSettings.resolution);

      const { recorder, mimeType, extension } = createMediaRecorderWithFallback(
        finalStream,
        formatToAttempt,
        videoBitsPerSecond,
        exportSettings.includeAudio
      );

      this.recorder = recorder;
      const chunks: BlobPart[] = [];

      const safeTitle =
        (renderSettings.customTitle.trim() || project.title)
          .toLowerCase()
          .replace(/[^a-z0-9-_]+/gi, '-')
          .replace(/^-|-$/g, '') || 'video-musical';
      const filename = `${safeTitle}-${exportSettings.resolution}.${extension}`;

      return new Promise<{ shouldFallbackToWebm: boolean }>((resolve, reject) => {
        let hasReceivedData = false;
        let totalRecordedBytes = 0;
        let recorderError: Error | null = null;
        let completedNormally = false;
        const startTimeMs = performance.now();

        recorder.ondataavailable = (event: BlobEvent) => {
          if (event.data && event.data.size > 0) {
            hasReceivedData = true;
            totalRecordedBytes += event.data.size;
            chunks.push(event.data);
          }
        };

        recorder.onerror = (event: Event) => {
          const err = (event as unknown as { error?: Error }).error;
          recorderError =
            err instanceof Error
              ? err
              : new Error(
                  (err && (err as { message?: string }).message) ||
                    'Error interno al codificar el video mediante MediaRecorder.'
                );
        };

        recorder.onstop = () => {
          if (this.rafId !== null) {
            cancelAnimationFrame(this.rafId);
            this.rafId = null;
          }

          if (this.cancelled) {
            onProgress({
              phase: 'idle',
              progress: 0,
              elapsedSeconds: 0,
              totalSeconds,
              message: 'Exportación cancelada.',
            });
            resolve({ shouldFallbackToWebm: false });
            return;
          }

          const elapsedWallClockMs = performance.now() - startTimeMs;
          const failedPrematurely =
            !completedNormally ||
            recorderError !== null ||
            !hasReceivedData ||
            totalRecordedBytes === 0;

          // Si falló de manera prematura (< 1.5s o sin datos o con error) y estábamos probando MP4
          if (failedPrematurely && formatToAttempt === 'mp4' && !isFallbackAttempt) {
            console.warn(
              'MediaRecorder con MP4 se detuvo prematuramente o falló. Intentando respaldo a WebM...',
              { elapsedWallClockMs, totalRecordedBytes, recorderError }
            );
            resolve({ shouldFallbackToWebm: true });
            return;
          }

          if (failedPrematurely) {
            const errorMsg =
              recorderError?.message ||
              (formatToAttempt === 'mp4'
                ? 'El codificador MP4 de tu navegador no pudo procesar los cuadros de video. Selecciona el formato WebM para máxima compatibilidad.'
                : 'El codificador de video de tu navegador se detuvo de forma inesperada sin capturar cuadros.');
            onProgress({
              phase: 'error',
              progress: 0,
              elapsedSeconds: 0,
              totalSeconds,
              message: errorMsg,
            });
            reject(new Error(errorMsg));
            return;
          }

          onProgress({
            phase: 'finalizing',
            progress: 98,
            elapsedSeconds: totalSeconds,
            totalSeconds,
            message: 'Empaquetando archivo de video...',
          });

          const blob = new Blob(chunks, {
            type:
              mimeType ||
              (extension === 'mp4' ? 'video/mp4' : 'video/webm'),
          });
          const downloadUrl = URL.createObjectURL(blob);

          onProgress({
            phase: 'completed',
            progress: 100,
            elapsedSeconds: totalSeconds,
            totalSeconds,
            message: `Video renderizado (${totalSeconds.toFixed(1)} s exactos en ${extension.toUpperCase()}) y listo para descargar.`,
            downloadUrl,
            filename,
          });
          resolve({ shouldFallbackToWebm: false });
        };

        try {
          recorder.start(250);
        } catch (startErr) {
          if (formatToAttempt === 'mp4' && !isFallbackAttempt) {
            console.warn('Fallo al invocar recorder.start() con MP4. Reintentando en WebM...');
            resolve({ shouldFallbackToWebm: true });
            return;
          }
          reject(startErr);
          return;
        }

        void audioEngine.play();

        let lastTimestamp = performance.now();

        const drawLoop = (now: number) => {
          if (this.cancelled) {
            return;
          }

          // Si el grabador se inactivó inesperadamente, no seguir dibujando en vano
          if (recorder.state === 'inactive') {
            return;
          }

          const dt = Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
          lastTimestamp = now;
          const currentTime = audioEngine.getCurrentTime();

          // Límite estricto: nunca superar la duración total del MIDI (totalSeconds)
          if (currentTime >= totalSeconds) {
            completedNormally = true;
            drawFrameToExportCanvas(totalSeconds, dt);
            audioEngine.stop();
            try {
              recorder.stop();
            } catch {
              // Ignore stop errors on finish
            }
            return;
          }

          drawFrameToExportCanvas(currentTime, dt);

          const pct = Math.min(96, Math.round((currentTime / totalSeconds) * 96));
          onProgress({
            phase: 'recording',
            progress: pct,
            elapsedSeconds: Math.min(totalSeconds, currentTime),
            totalSeconds,
            message: `Renderizando video limpio a 60 FPS (${Math.min(
              totalSeconds,
              currentTime
            ).toFixed(1)}s / ${totalSeconds.toFixed(1)}s en ${extension.toUpperCase()})...`,
          });

          this.rafId = requestAnimationFrame(drawLoop);
        };

        this.rafId = requestAnimationFrame(drawLoop);
      });
    };

    try {
      const preferred = exportSettings.format ?? 'mp4';
      const firstResult = await runSingleRecordingAttempt(preferred, false);

      if (firstResult.shouldFallbackToWebm && !this.cancelled) {
        audioEngine.stop();
        if (this.recorder && this.recorder.state !== 'inactive') {
          try {
            this.recorder.stop();
          } catch {
            // Ignore
          }
        }
        await new Promise((r) => setTimeout(r, 100));
        await runSingleRecordingAttempt('webm', true);
      }
    } catch (error) {
      audioEngine.stop();
      if (!this.cancelled) {
        onProgress({
          phase: 'error',
          progress: 0,
          elapsedSeconds: 0,
          totalSeconds,
          message:
            error instanceof Error
              ? error.message
              : 'Error inesperado al exportar el video.',
        });
      }
    } finally {
      if (is3D && finishThreeExport) {
        finishThreeExport();
      }
      this.active = false;
      this.recorder = null;
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }
  }
}

export const videoExporter = new VideoExporter();

