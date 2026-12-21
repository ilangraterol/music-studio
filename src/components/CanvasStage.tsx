import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { Loader2, X } from 'lucide-react';
import { audioEngine } from '../audio/audioEngine';
import {
  is3DScenario,
  type ExportProgress,
  type ParsedMidiProject,
  type Piano3DLoadInfo,
  type RenderSettings,
  type Tv3DLoadInfo,
  type TvVideoSettings,
} from '../types/music';
import {
  computeTvSyncedVideoTime,
  loadYouTubeIframeApi,
  type YouTubePlayerInstance,
} from '../video/youtubeService';
import { renderMusicVideoFrame } from '../visual/canvasRenderer';
import {
  createBuiltInGrandPiano,
  type ProcessedGrandPiano,
} from '../visual/pianoGlbLoader';
import { ThreePianoStage } from '../visual/threePianoStage';
import {
  createBuiltInFallbackTv,
  type ProcessedRetroTv,
} from '../visual/tvGlbLoader';

interface CanvasStageProps {
  project: ParsedMidiProject | null;
  renderSettings: RenderSettings;
  isPlaying: boolean;
  playbackTime: number;
  onSyncTime: (time: number) => void;
  onPlaybackEnded: () => void;
  exportProgress: ExportProgress;
  onCancelExport: () => void;
  importedPianoModel: ProcessedGrandPiano | null;
  onPianoInfoChange: (info: Piano3DLoadInfo) => void;
  importedTvModel: ProcessedRetroTv | null;
  tvSettings: TvVideoSettings;
  onTvInfoChange: (info: Tv3DLoadInfo) => void;
  tvTimeCaptureRef: React.MutableRefObject<() => number>;
  threeExportBridgeRef: React.MutableRefObject<{
    getCanvas: () => HTMLCanvasElement | null;
    prepareForExport?: (width: number, height: number) => void;
    renderFrame: (time: number, delta: number) => void;
    finishExport?: () => void;
  }>;
}

const CSS_SCREEN_W = 640;
const CSS_SCREEN_H = 464;

export function CanvasStage({
  project,
  renderSettings,
  isPlaying,
  playbackTime,
  onSyncTime,
  onPlaybackEnded,
  exportProgress,
  onCancelExport,
  importedPianoModel,
  onPianoInfoChange,
  importedTvModel,
  tvSettings,
  onTvInfoChange,
  tvTimeCaptureRef,
  threeExportBridgeRef,
}: CanvasStageProps) {
  const canvas2dRef = useRef<HTMLCanvasElement | null>(null);
  const canvas3dRef = useRef<HTMLCanvasElement | null>(null);
  const cssOverlayRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stage3dRef = useRef<ThreePianoStage | null>(null);
  const request3DRenderRef = useRef<(() => void) | null>(null);

  const ytPlayerRef = useRef<YouTubePlayerInstance | null>(null);
  const ytReadyRef = useRef<boolean>(false);
  const ytMountElRef = useRef<HTMLDivElement | null>(null);
  const ytLoadedIdRef = useRef<string>('');

  const localVideoElRef = useRef<HTMLVideoElement | null>(null);
  const localVideoTexRef = useRef<THREE.VideoTexture | null>(null);

  const is3DMode = is3DScenario(renderSettings.scenario);
  const isExportingActive =
    exportProgress.phase === 'preparing' ||
    exportProgress.phase === 'recording' ||
    exportProgress.phase === 'finalizing';

  const stateRef = useRef({
    project,
    renderSettings,
    isPlaying,
    playbackTime,
    onSyncTime,
    onPlaybackEnded,
    isExporting: isExportingActive,
    tvSettings,
  });

  stateRef.current = {
    project,
    renderSettings,
    isPlaying,
    playbackTime,
    onSyncTime,
    onPlaybackEnded,
    isExporting: isExportingActive,
    tvSettings,
  };

  tvTimeCaptureRef.current = () => {
    const { tvSettings: tv } = stateRef.current;
    if (tv.sourceMode === 'local-mp4' && localVideoElRef.current) {
      return localVideoElRef.current.currentTime || 0;
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        return ytPlayerRef.current.getCurrentTime() || 0;
      } catch {
        return 0;
      }
    }
    return 0;
  };

  // Pipeline 2D Canvas (4 escenarios 2D existentes intactos)
  useEffect(() => {
    if (is3DMode) return;
    const canvas = canvas2dRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const drawCurrentFrame = () => {
      const ctx = canvas.getContext('2d');
      const {
        project: currentProject,
        renderSettings: currentSettings,
        isPlaying: playing,
        playbackTime: manualTime,
        isExporting,
      } = stateRef.current;
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = canvas.width / dpr;
      const cssH = canvas.height / dpr;

      ctx.save();
      ctx.scale(dpr, dpr);

      const transportSeconds =
        playing || isExporting ? audioEngine.getCurrentTime() : manualTime;

      renderMusicVideoFrame({
        ctx,
        width: cssW,
        height: cssH,
        project: currentProject,
        currentTime: transportSeconds,
        settings: currentSettings,
        isExporting,
      });

      ctx.restore();
    };

    const resizeCanvas = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(320, Math.round(rect.width * dpr));
      const targetH = Math.max(180, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      drawCurrentFrame();
    };

    resizeCanvas();
    const observer = new ResizeObserver(resizeCanvas);
    observer.observe(container);

    let rafId = 0;
    let lastUiSync = 0;

    if (isPlaying || isExportingActive) {
      const loop = (now: number) => {
        drawCurrentFrame();
        const {
          project: currentProject,
          isPlaying: playing,
          onSyncTime: syncUi,
          onPlaybackEnded: handleEnd,
          isExporting,
        } = stateRef.current;

        if (playing && !isExporting) {
          const transportSeconds = audioEngine.getCurrentTime();
          if (now - lastUiSync > 50) {
            lastUiSync = now;
            syncUi(transportSeconds);
          }
          if (currentProject && transportSeconds >= currentProject.duration + 0.4) {
            handleEnd();
          }
        }

        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [is3DMode, isPlaying, isExportingActive, project, renderSettings, playbackTime]);

  // Pipeline 3D Three.js + CSS3D pantalla TV
  useEffect(() => {
    if (!is3DMode) return;
    const canvas = canvas3dRef.current;
    const cssContainer = cssOverlayRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const stage = new ThreePianoStage(canvas, cssContainer);
    stage3dRef.current = stage;

    // Construir contenedor CSS3D puramente visual (sin interacción ni marco al pasar el cursor)
    const screenWrap = document.createElement('div');
    screenWrap.style.width = `${CSS_SCREEN_W}px`;
    screenWrap.style.height = `${CSS_SCREEN_H}px`;
    screenWrap.style.boxSizing = 'border-box';
    screenWrap.style.position = 'relative';
    screenWrap.style.overflow = 'hidden';
    screenWrap.style.borderRadius = '10px';
    screenWrap.style.backgroundColor = '#05070c';
    screenWrap.style.pointerEvents = 'none';
    screenWrap.style.userSelect = 'none';
    screenWrap.setAttribute('inert', '');
    screenWrap.setAttribute('aria-hidden', 'true');
    screenWrap.setAttribute('data-testid', 'tv-youtube-layer');

    const ytMount = document.createElement('div');
    ytMount.style.width = '100%';
    ytMount.style.height = '100%';
    ytMount.style.pointerEvents = 'none';
    ytMount.style.userSelect = 'none';
    ytMount.setAttribute('data-testid', 'tv-youtube-screen');
    screenWrap.appendChild(ytMount);

    // Ligero efecto de cristal CRT y líneas de barrido sobre el reproductor
    const crtOverlay = document.createElement('div');
    crtOverlay.style.position = 'absolute';
    crtOverlay.style.inset = '0';
    crtOverlay.style.pointerEvents = 'none';
    crtOverlay.style.background =
      'repeating-linear-gradient(0deg, rgba(255,255,255,0.015) 0px, rgba(255,255,255,0.015) 1px, transparent 1px, transparent 3px), radial-gradient(ellipse at 30% 25%, rgba(255,255,255,0.06) 0%, rgba(0,0,0,0.02) 55%, rgba(0,0,0,0.16) 100%)';
    screenWrap.appendChild(crtOverlay);

    ytMountElRef.current = ytMount;
    stage.setCssScreenElement(screenWrap, CSS_SCREEN_W, CSS_SCREEN_H);

    const initialInfo = stage.getPianoInfo();
    if (initialInfo) {
      onPianoInfoChange(initialInfo);
    }
    const initialTvInfo = stage.getTvInfo();
    if (initialTvInfo) {
      onTvInfoChange(initialTvInfo);
    }

    threeExportBridgeRef.current = {
      getCanvas: () => canvas3dRef.current,
      prepareForExport: (w: number, h: number) => {
        stage.resizeForExport(w, h);
      },
      renderFrame: (time: number, delta: number) => {
        const {
          project: currProj,
          renderSettings: currSettings,
          tvSettings: currTv,
        } = stateRef.current;

        // Sincronizar video local MP4 en exportación cuadro a cuadro
        const vidEl = localVideoElRef.current;
        if (
          currTv.showTv &&
          currTv.sourceMode === 'local-mp4' &&
          vidEl &&
          vidEl.readyState >= 2
        ) {
          const targetVidTime = computeTvSyncedVideoTime(
            time,
            currTv.startOffsetSeconds
          );
          if (Math.abs(vidEl.currentTime - targetVidTime) > 0.28) {
            vidEl.currentTime = Math.min(
              vidEl.duration || targetVidTime,
              targetVidTime
            );
          }
          if (vidEl.paused && time > 0.01) {
            void vidEl.play().catch(() => {});
          }
        }

        stage.updateAndRender(currProj, time, currSettings, delta, {
          showTv: currTv.showTv,
          showYouTubeOverlay: false,
          isExporting: true,
        });
      },
      finishExport: () => {
        resizeStage();
      },
    };

    const resizeStage = () => {
      const rect = container.getBoundingClientRect();
      stage.resize(Math.max(320, rect.width), Math.max(180, rect.height));
      requestRender();
    };

    let frameId = 0;
    let timeoutId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTimeMs = performance.now();
    let lastUiSync = 0;
    let disposed = false;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = stage.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          timeoutId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          timeoutId = window.setTimeout(cb, 80);
        }
      };
      timeoutId = window.setTimeout(poll, 5);
    }

    function stepFrame(): boolean {
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTimeMs) / 1000));
      lastTimeMs = now;

      const {
        project: currentProject,
        renderSettings: currentSettings,
        isPlaying: playing,
        playbackTime: manualTime,
        onSyncTime: syncUi,
        onPlaybackEnded: handleEnd,
        isExporting,
        tvSettings: currTv,
      } = stateRef.current;

      const transportSeconds =
        playing || isExporting ? audioEngine.getCurrentTime() : manualTime;

      const showYouTubeOverlay =
        currTv.showTv &&
        currTv.sourceMode === 'youtube' &&
        Boolean(currTv.youtubeVideoId);

      const hasKeyMotion = stage.updateAndRender(
        currentProject,
        transportSeconds,
        currentSettings,
        dt,
        {
          showTv: currTv.showTv,
          showYouTubeOverlay,
          isExporting,
        }
      );

      const hasLocalVideoMotion =
        currTv.showTv &&
        currTv.sourceMode === 'local-mp4' &&
        Boolean(localVideoElRef.current && !localVideoElRef.current.paused);

      if (playing && !isExporting) {
        if (now - lastUiSync > 50) {
          lastUiSync = now;
          syncUi(transportSeconds);
        }
        if (currentProject && transportSeconds >= currentProject.duration + 0.4) {
          handleEnd();
        }
      }

      return playing || isExporting || hasKeyMotion || hasLocalVideoMotion;
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const keepLooping = stepFrame();
        const done = () => {
          renderBusy = false;
          if (disposed) return;
          if (renderDirty || keepLooping) {
            requestRender();
          }
        };
        if (stage.isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    }

    request3DRenderRef.current = requestRender;

    const handleControlChange = () => {
      requestRender();
    };
    stage.controls.addEventListener('change', handleControlChange);

    resizeStage();
    const observer = new ResizeObserver(resizeStage);
    observer.observe(container);

    return () => {
      disposed = true;
      if (frameId) cancelAnimationFrame(frameId);
      if (timeoutId) clearTimeout(timeoutId);
      observer.disconnect();
      stage.controls.removeEventListener('change', handleControlChange);
      request3DRenderRef.current = null;
      stage3dRef.current = null;
      ytMountElRef.current = null;
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // Ignore destroy errors
        }
        ytPlayerRef.current = null;
        ytReadyRef.current = false;
        ytLoadedIdRef.current = '';
      }
      threeExportBridgeRef.current = {
        getCanvas: () => null,
        prepareForExport: () => {},
        renderFrame: () => {},
        finishExport: () => {},
      };
      stage.dispose();
    };
  }, [is3DMode, onPianoInfoChange, onTvInfoChange, threeExportBridgeRef]);

  // Aplicar modelo GLB del piano importado o restaurar el integrado
  useEffect(() => {
    if (!is3DMode || !stage3dRef.current) return;
    if (importedPianoModel) {
      stage3dRef.current.setPianoModel(
        importedPianoModel,
        stateRef.current.renderSettings.cameraPreset3D,
        false
      );
      onPianoInfoChange(importedPianoModel.info);
      request3DRenderRef.current?.();
    } else if (
      stage3dRef.current.getPianoInfo()?.sourceName === 'grand_piano.glb' ||
      stage3dRef.current.getPianoInfo()?.isCustomGlb
    ) {
      const builtIn = createBuiltInGrandPiano();
      stage3dRef.current.setPianoModel(
        builtIn,
        stateRef.current.renderSettings.cameraPreset3D,
        true
      );
      onPianoInfoChange(builtIn.info);
      request3DRenderRef.current?.();
    }
  }, [is3DMode, importedPianoModel, onPianoInfoChange]);

  // Aplicar modelo GLB de la TV retro importado o por defecto
  useEffect(() => {
    if (!is3DMode || !stage3dRef.current) return;
    if (importedTvModel) {
      stage3dRef.current.setTvModel(importedTvModel, false);
      onTvInfoChange(importedTvModel.info);
      request3DRenderRef.current?.();
    } else {
      const builtInTv = createBuiltInFallbackTv();
      stage3dRef.current.setTvModel(builtInTv, true);
      onTvInfoChange(builtInTv.info);
      request3DRenderRef.current?.();
    }
  }, [is3DMode, importedTvModel, onTvInfoChange]);

  // Gestionar YouTube IFrame Player API cuando sourceMode === 'youtube'
  useEffect(() => {
    if (!is3DMode || tvSettings.sourceMode !== 'youtube' || !tvSettings.youtubeVideoId) {
      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.pauseVideo();
        } catch {
          // Ignore pause error
        }
      }
      request3DRenderRef.current?.();
      return;
    }

    let cancelled = false;

    const mountOrUpdatePlayer = async () => {
      try {
        const YT = await loadYouTubeIframeApi();
        if (cancelled || !ytMountElRef.current) return;

        if (!ytPlayerRef.current) {
          ytReadyRef.current = false;
          ytLoadedIdRef.current = tvSettings.youtubeVideoId;
          const startSec = Math.floor(
            computeTvSyncedVideoTime(
              stateRef.current.playbackTime,
              stateRef.current.tvSettings.startOffsetSeconds
            )
          );
          ytPlayerRef.current = new YT.Player(ytMountElRef.current, {
            width: CSS_SCREEN_W,
            height: CSS_SCREEN_H,
            videoId: tvSettings.youtubeVideoId,
            playerVars: {
              controls: 0,
              disablekb: 1,
              fs: 0,
              iv_load_policy: 3,
              modestbranding: 1,
              rel: 0,
              playsinline: 1,
              enablejsapi: 1,
              start: startSec,
              origin: window.location.origin,
            },
            events: {
              onReady: ({ target }) => {
                if (cancelled) return;
                ytReadyRef.current = true;
                try {
                  const iframeEl =
                    target.getIframe?.() ??
                    cssOverlayRef.current?.querySelector('iframe');
                  if (iframeEl) {
                    iframeEl.style.pointerEvents = 'none';
                    iframeEl.style.border = '0';
                    iframeEl.style.outline = 'none';
                    iframeEl.tabIndex = -1;
                    iframeEl.setAttribute('aria-hidden', 'true');
                  }
                } catch {
                  // Ignorar si no es accesible el iframe
                }
                if (stateRef.current.tvSettings.muted) {
                  target.mute();
                } else {
                  target.unMute();
                }
                const targetTime = computeTvSyncedVideoTime(
                  stateRef.current.isPlaying
                    ? audioEngine.getCurrentTime()
                    : stateRef.current.playbackTime,
                  stateRef.current.tvSettings.startOffsetSeconds
                );
                target.seekTo(targetTime, true);
                if (stateRef.current.isPlaying) {
                  target.playVideo();
                } else {
                  target.pauseVideo();
                }
              },
            },
          });
        } else if (
          ytReadyRef.current &&
          ytLoadedIdRef.current !== tvSettings.youtubeVideoId
        ) {
          ytLoadedIdRef.current = tvSettings.youtubeVideoId;
          const targetTime = computeTvSyncedVideoTime(
            stateRef.current.isPlaying
              ? audioEngine.getCurrentTime()
              : stateRef.current.playbackTime,
            tvSettings.startOffsetSeconds
          );
          if (stateRef.current.isPlaying) {
            ytPlayerRef.current.loadVideoById({
              videoId: tvSettings.youtubeVideoId,
              startSeconds: targetTime,
            });
          } else {
            ytPlayerRef.current.cueVideoById({
              videoId: tvSettings.youtubeVideoId,
              startSeconds: targetTime,
            });
          }
        }
      } catch {
        // Silenciar error si el navegador bloquea iframe_api en modo offline
      }
      request3DRenderRef.current?.();
    };

    void mountOrUpdatePlayer();

    return () => {
      cancelled = true;
    };
  }, [is3DMode, tvSettings.sourceMode, tvSettings.youtubeVideoId, tvSettings.startOffsetSeconds]);

  // Gestionar Video Local (.MP4 / .WebM) con THREE.VideoTexture para WebGL y Exportación
  useEffect(() => {
    const stage = stage3dRef.current;
    if (!is3DMode || !stage) return;

    if (tvSettings.sourceMode !== 'local-mp4' || !tvSettings.localVideoUrl) {
      if (localVideoElRef.current) {
        localVideoElRef.current.pause();
        localVideoElRef.current = null;
      }
      if (localVideoTexRef.current) {
        stage.setLocalVideoTexture(null);
        localVideoTexRef.current.dispose();
        localVideoTexRef.current = null;
      }
      request3DRenderRef.current?.();
      return;
    }

    const video = document.createElement('video');
    video.src = tvSettings.localVideoUrl;
    video.crossOrigin = 'anonymous';
    video.playsInline = true;
    video.controls = false;
    video.disablePictureInPicture = true;
    video.preload = 'auto';
    video.muted = tvSettings.muted;
    video.loop = false;

    const tex = new THREE.VideoTexture(video);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;

    localVideoElRef.current = video;
    localVideoTexRef.current = tex;
    stage.setLocalVideoTexture(tex);

    const onLoadedMeta = () => {
      const targetTime = computeTvSyncedVideoTime(
        stateRef.current.playbackTime,
        stateRef.current.tvSettings.startOffsetSeconds
      );
      video.currentTime = Math.min(video.duration || targetTime, targetTime);
      if (stateRef.current.isPlaying) {
        void video.play().catch(() => {});
      }
      request3DRenderRef.current?.();
    };
    video.addEventListener('loadedmetadata', onLoadedMeta);
    video.load();

    return () => {
      video.removeEventListener('loadedmetadata', onLoadedMeta);
      video.pause();
      if (localVideoElRef.current === video) {
        localVideoElRef.current = null;
      }
      if (localVideoTexRef.current === tex) {
        stage.setLocalVideoTexture(null);
        tex.dispose();
        localVideoTexRef.current = null;
      }
    };
  }, [is3DMode, tvSettings.sourceMode, tvSettings.localVideoUrl]);

  // Sincronizar Mute/Unmute de TV (YouTube y Video Local)
  useEffect(() => {
    if (localVideoElRef.current) {
      localVideoElRef.current.muted = tvSettings.muted;
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        if (tvSettings.muted) {
          ytPlayerRef.current.mute();
        } else {
          ytPlayerRef.current.unMute();
        }
      } catch {
        // Ignore mute errors
      }
    }
  }, [tvSettings.muted]);

  // Sincronizar Play / Pause / Seek / Start Offset entre el piano MIDI y la TV
  useEffect(() => {
    if (!is3DMode || tvSettings.sourceMode === 'none') return;

    const midiTime = isPlaying ? audioEngine.getCurrentTime() : playbackTime;
    const syncedTime = computeTvSyncedVideoTime(
      midiTime,
      tvSettings.startOffsetSeconds
    );

    if (tvSettings.sourceMode === 'youtube' && ytPlayerRef.current && ytReadyRef.current) {
      try {
        const currentYtTime = ytPlayerRef.current.getCurrentTime() || 0;
        if (!isPlaying || isExportingActive) {
          ytPlayerRef.current.pauseVideo();
          if (Math.abs(currentYtTime - syncedTime) > 0.35 || midiTime === 0) {
            ytPlayerRef.current.seekTo(syncedTime, true);
          }
        } else {
          if (midiTime < 0.15 || Math.abs(currentYtTime - syncedTime) > 0.55) {
            ytPlayerRef.current.seekTo(syncedTime, true);
          }
          ytPlayerRef.current.playVideo();
        }
      } catch {
        // Ignore transient YT API state errors
      }
    }

    if (tvSettings.sourceMode === 'local-mp4' && localVideoElRef.current) {
      const vid = localVideoElRef.current;
      if (!isPlaying && !isExportingActive) {
        vid.pause();
        if (vid.readyState >= 1 && Math.abs(vid.currentTime - syncedTime) > 0.25) {
          vid.currentTime = Math.min(vid.duration || syncedTime, syncedTime);
        }
      } else if (isPlaying) {
        if (
          vid.readyState >= 1 &&
          (midiTime < 0.15 || Math.abs(vid.currentTime - syncedTime) > 0.5)
        ) {
          vid.currentTime = Math.min(vid.duration || syncedTime, syncedTime);
        }
        void vid.play().catch(() => {});
      }
      request3DRenderRef.current?.();
    }
  }, [
    is3DMode,
    isPlaying,
    isExportingActive,
    playbackTime,
    tvSettings.sourceMode,
    tvSettings.startOffsetSeconds,
  ]);

  // Disparar render bajo demanda en modo 3D cuando cambian ajustes, tiempo o reproducción
  useEffect(() => {
    if (!is3DMode) return;
    request3DRenderRef.current?.();
  }, [is3DMode, isPlaying, isExportingActive, project, renderSettings, playbackTime, tvSettings]);

  const titleText =
    renderSettings.customTitle.trim() || project?.title || 'Composición MIDI';
  const subtitleText =
    renderSettings.customSubtitle.trim() ||
    (project
      ? `${project.bpm} BPM · ${project.tracks.length} ${
          project.tracks.length === 1 ? 'pista' : 'pistas'
        }`
      : '');

  return (
    <div
      ref={containerRef}
      className="relative aspect-video w-full overflow-hidden rounded-xl border border-white/10 bg-[#090B10]"
    >
      {is3DMode ? (
        <>
          <div
            ref={cssOverlayRef}
            data-testid="tv-youtube-layer"
            aria-hidden="true"
            tabIndex={-1}
            inert
            className="pointer-events-none select-none absolute inset-0 z-0 overflow-hidden"
          />
          <canvas
            key="canvas-3d"
            ref={canvas3dRef}
            data-testid="studio-canvas-3d"
            aria-label="Escenario 3D del Piano de Cola"
            className="relative z-[1] block h-full w-full cursor-grab active:cursor-grabbing"
          />
        </>
      ) : (
        <canvas
          key="canvas-2d"
          ref={canvas2dRef}
          data-testid="studio-canvas"
          aria-label="Lienzo de visualización musical automática"
          className="block h-full w-full"
        />
      )}

      {is3DMode && renderSettings.showTitleOverlay && !isExportingActive && project && (
        <div className="pointer-events-none absolute top-4 left-5 z-10">
          <p className="font-display text-lg font-semibold text-[#F9FAFB] drop-shadow">
            {titleText}
          </p>
          {subtitleText && (
            <p className="text-xs font-medium text-white/70">{subtitleText}</p>
          )}
        </div>
      )}

      {!project && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#090B10]/85 p-6 text-center">
          <p className="font-display text-lg font-medium text-[#F3F4F6]">
            Ninguna composición MIDI cargada
          </p>
          <p className="mt-1.5 max-w-md text-sm text-[#9CA3AF]">
            Selecciona una composición de demostración o carga un archivo .mid desde tu equipo para comenzar.
          </p>
        </div>
      )}

      {isExportingActive && (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#0C0E12]/90 p-6 text-center"
        >
          <Loader2
            className="h-8 w-8 animate-spin text-amber-400"
            aria-hidden="true"
          />
          <p className="mt-3 font-display text-base font-semibold text-[#F3F4F6]">
            {exportProgress.message}
          </p>
          <div className="mt-4 w-full max-w-xs overflow-hidden rounded-full bg-white/10 h-2">
            <div
              className="h-full bg-amber-500 transition-all duration-150"
              style={{ width: `${exportProgress.progress}%` }}
            />
          </div>
          <p className="mt-2 font-mono text-xs text-[#9CA3AF] tabular-nums">
            {exportProgress.progress}% completado
          </p>
          <button
            type="button"
            onClick={onCancelExport}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#14171E] px-3.5 py-1.5 text-xs font-medium text-[#F3F4F6] hover:bg-white/10 transition-colors whitespace-nowrap"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cancelar exportación</span>
          </button>
        </div>
      )}
    </div>
  );
}
