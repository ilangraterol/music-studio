import type { YouTubeSearchResult } from '../types/music';

export interface YouTubePlayerInstance {
  loadVideoById: (
    videoIdOrOptions:
      | string
      | { videoId: string; startSeconds?: number; endSeconds?: number },
    startSeconds?: number
  ) => void;
  cueVideoById: (
    videoIdOrOptions:
      | string
      | { videoId: string; startSeconds?: number; endSeconds?: number },
    startSeconds?: number
  ) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getIframe?: () => HTMLIFrameElement;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          width?: string | number;
          height?: string | number;
          videoId?: string;
          playerVars?: Record<string, string | number | undefined>;
          events?: {
            onReady?: (event: { target: YouTubePlayerInstance }) => void;
            onStateChange?: (event: {
              data: number;
              target: YouTubePlayerInstance;
            }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YouTubePlayerInstance;
      PlayerState?: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

export function parseYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (YOUTUBE_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  try {
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const url = new URL(normalized);
    const host = url.hostname.replace(/^www\./i, '').toLowerCase();

    if (host === 'youtu.be') {
      const seg = url.pathname.split('/').filter(Boolean)[0] ?? '';
      return YOUTUBE_ID_REGEX.test(seg) ? seg : null;
    }

    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      const vParam = url.searchParams.get('v');
      if (vParam && YOUTUBE_ID_REGEX.test(vParam)) {
        return vParam;
      }
      const parts = url.pathname.split('/').filter(Boolean);
      if (
        parts.length >= 2 &&
        (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') &&
        YOUTUBE_ID_REGEX.test(parts[1])
      ) {
        return parts[1];
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function formatVideoDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '--:--';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function computeTvSyncedVideoTime(
  midiTimeSeconds: number,
  startOffsetSeconds: number
): number {
  const safeMidi = Number.isFinite(midiTimeSeconds)
    ? Math.max(0, midiTimeSeconds)
    : 0;
  const safeOffset = Number.isFinite(startOffsetSeconds)
    ? Math.max(0, startOffsetSeconds)
    : 0;
  return safeOffset + safeMidi;
}

function parseIso8601Duration(iso: string): number {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || '');
  if (!match) return 0;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  return h * 3600 + m * 60 + s;
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 4500
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function resolveSingleVideoMeta(
  videoId: string
): Promise<YouTubeSearchResult> {
  const fallback: YouTubeSearchResult = {
    videoId,
    title: `Video de YouTube (${videoId})`,
    channelName: 'YouTube',
    durationSeconds: 0,
    durationLabel: 'Video',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };

  try {
    const res = await fetchWithTimeout(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(
        `https://www.youtube.com/watch?v=${videoId}`
      )}&format=json`,
      3000
    );
    if (!res.ok) return fallback;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    return {
      videoId,
      title: data.title || fallback.title,
      channelName: data.author_name || 'YouTube',
      durationSeconds: 0,
      durationLabel: 'YouTube',
      thumbnailUrl: data.thumbnail_url || fallback.thumbnailUrl,
    };
  } catch {
    return fallback;
  }
}

const PIPED_INSTANCES = [
  'https://pipedapi.kavin.rocks',
  'https://pipedapi.adminforge.de',
  'https://api.piped.private.coffee',
];

export async function searchYouTubeVideos(
  query: string
): Promise<{ results: YouTubeSearchResult[]; warning?: string }> {
  const trimmed = query.trim();
  if (!trimmed) {
    return { results: [] };
  }

  // 1. Soporte directo para URL o ID de YouTube
  const directId = parseYouTubeVideoId(trimmed);
  if (directId) {
    const item = await resolveSingleVideoMeta(directId);
    return { results: [item] };
  }

  // 2. YouTube Data API v3 si existe clave configurada
  const ytApiKey = (import.meta.env?.VITE_YOUTUBE_API_KEY as string | undefined) || '';
  if (ytApiKey) {
    try {
      const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=6&q=${encodeURIComponent(
        trimmed
      )}&key=${encodeURIComponent(ytApiKey)}`;
      const searchRes = await fetchWithTimeout(searchUrl, 5000);
      if (searchRes.ok) {
        const searchData = (await searchRes.json()) as {
          items?: Array<{
            id?: { videoId?: string };
            snippet?: {
              title?: string;
              channelTitle?: string;
              thumbnails?: { medium?: { url?: string } };
            };
          }>;
        };
        const ids = (searchData.items ?? [])
          .map((it) => it.id?.videoId)
          .filter((id): id is string => Boolean(id));

        const durations = new Map<string, number>();
        if (ids.length > 0) {
          const videosRes = await fetchWithTimeout(
            `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${ids.join(
              ','
            )}&key=${encodeURIComponent(ytApiKey)}`,
            4000
          );
          if (videosRes.ok) {
            const vData = (await videosRes.json()) as {
              items?: Array<{
                id?: string;
                contentDetails?: { duration?: string };
              }>;
            };
            for (const v of vData.items ?? []) {
              if (v.id && v.contentDetails?.duration) {
                durations.set(v.id, parseIso8601Duration(v.contentDetails.duration));
              }
            }
          }
        }

        const results: YouTubeSearchResult[] = (searchData.items ?? [])
          .filter((it) => it.id?.videoId)
          .map((it) => {
            const vid = it.id!.videoId!;
            const dur = durations.get(vid) ?? 0;
            return {
              videoId: vid,
              title: it.snippet?.title || vid,
              channelName: it.snippet?.channelTitle || 'YouTube',
              durationSeconds: dur,
              durationLabel: formatVideoDuration(dur),
              thumbnailUrl:
                it.snippet?.thumbnails?.medium?.url ||
                `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            };
          });
        if (results.length > 0) {
          return { results };
        }
      }
    } catch {
      // Continuar hacia respaldo Piped
    }
  }

  // 3. Respaldo compatible mediante APIs públicas de Piped
  for (const base of PIPED_INSTANCES) {
    try {
      const res = await fetchWithTimeout(
        `${base}/search?q=${encodeURIComponent(trimmed)}&filter=videos`,
        4500
      );
      if (!res.ok) continue;
      const data = (await res.json()) as {
        items?: Array<{
          url?: string;
          type?: string;
          title?: string;
          uploaderName?: string;
          duration?: number;
          thumbnail?: string;
        }>;
      };
      const items = (data.items ?? [])
        .map((it): YouTubeSearchResult | null => {
          const rawUrl = it.url || '';
          const vidMatch = /[?&]v=([a-zA-Z0-9_-]{11})/.exec(rawUrl);
          const vid = vidMatch?.[1] ?? parseYouTubeVideoId(rawUrl);
          if (!vid) return null;
          const dur = Number(it.duration || 0);
          return {
            videoId: vid,
            title: it.title || vid,
            channelName: it.uploaderName || 'YouTube',
            durationSeconds: dur,
            durationLabel: formatVideoDuration(dur),
            thumbnailUrl:
              it.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
          };
        })
        .filter((x): x is YouTubeSearchResult => Boolean(x))
        .slice(0, 6);

      if (items.length > 0) {
        return { results: items };
      }
    } catch {
      // Probar siguiente instancia pública
    }
  }

  return {
    results: [],
    warning:
      'No se pudo consultar el buscador público en este momento. Pega directamente la URL o el ID de YouTube (11 caracteres) para cargarlo en el televisor.',
  };
}

let ytApiPromise: Promise<NonNullable<typeof window.YT>> | null = null;

export function loadYouTubeIframeApi(): Promise<NonNullable<typeof window.YT>> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API requiere navegador'));
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector(
      'script[src*="youtube.com/iframe_api"]'
    );
    const prevCallback = window.onYouTubeIframeAPIReady;
    const timeout = window.setTimeout(() => {
      ytApiPromise = null;
      reject(new Error('Tiempo de espera agotado al cargar YouTube IFrame API'));
    }, 12000);

    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      if (prevCallback) prevCallback();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        ytApiPromise = null;
        reject(new Error('YouTube IFrame API no expuso YT.Player'));
      }
    };

    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        ytApiPromise = null;
        reject(new Error('No se pudo descargar YouTube IFrame API'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}
