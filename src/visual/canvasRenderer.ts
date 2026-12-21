import { formatTimecodePrecise } from '../audio/midiParser';
import type {
  MidiNoteItem,
  MidiTrackItem,
  ParsedMidiProject,
  RenderSettings,
  VideoResolutionId,
  VisualPaletteId,
} from '../types/music';

export interface PaletteTheme {
  id: VisualPaletteId;
  label: string;
  bgTop: string;
  bgBottom: string;
  ambientGlow: string;
  gridLine: string;
  pianoBedBg: string;
  whiteKey: string;
  whiteKeyBorder: string;
  blackKey: string;
  textPrimary: string;
  textSecondary: string;
  leftHandColor: string;
  rightHandColor: string;
}

export const PALETTE_THEMES: Record<VisualPaletteId, PaletteTheme> = {
  'amber-noir': {
    id: 'amber-noir',
    label: 'Ámbar Nocturno',
    bgTop: '#090B10',
    bgBottom: '#131620',
    ambientGlow: 'rgba(245, 158, 11, 0.14)',
    gridLine: 'rgba(255, 255, 255, 0.045)',
    pianoBedBg: '#0B0D13',
    whiteKey: '#E5E7EB',
    whiteKeyBorder: '#9CA3AF',
    blackKey: '#11141B',
    textPrimary: '#F9FAFB',
    textSecondary: 'rgba(229, 231, 235, 0.68)',
    leftHandColor: '#38BDF8',
    rightHandColor: '#F59E0B',
  },
  'cobalt-silver': {
    id: 'cobalt-silver',
    label: 'Cobalto Plata',
    bgTop: '#070B14',
    bgBottom: '#0F172A',
    ambientGlow: 'rgba(96, 165, 250, 0.16)',
    gridLine: 'rgba(148, 163, 184, 0.06)',
    pianoBedBg: '#080C16',
    whiteKey: '#F1F5F9',
    whiteKeyBorder: '#94A3B8',
    blackKey: '#0F172A',
    textPrimary: '#F8FAFC',
    textSecondary: 'rgba(226, 232, 240, 0.68)',
    leftHandColor: '#60A5FA',
    rightHandColor: '#E2E8F0',
  },
  'emerald-slate': {
    id: 'emerald-slate',
    label: 'Esmeralda',
    bgTop: '#060D0C',
    bgBottom: '#0D1B18',
    ambientGlow: 'rgba(52, 211, 153, 0.14)',
    gridLine: 'rgba(167, 243, 208, 0.05)',
    pianoBedBg: '#07100E',
    whiteKey: '#ECFDF5',
    whiteKeyBorder: '#94A3B8',
    blackKey: '#0B1614',
    textPrimary: '#F0FDF4',
    textSecondary: 'rgba(209, 250, 229, 0.68)',
    leftHandColor: '#34D399',
    rightHandColor: '#FBBF24',
  },
  'crimson-ivory': {
    id: 'crimson-ivory',
    label: 'Carmesí',
    bgTop: '#10090C',
    bgBottom: '#1C1016',
    ambientGlow: 'rgba(244, 63, 94, 0.14)',
    gridLine: 'rgba(255, 228, 230, 0.05)',
    pianoBedBg: '#120A0E',
    whiteKey: '#FFF1F2',
    whiteKeyBorder: '#FDA4AF',
    blackKey: '#1A0E14',
    textPrimary: '#FFF1F2',
    textSecondary: 'rgba(255, 228, 230, 0.68)',
    leftHandColor: '#FB7185',
    rightHandColor: '#FDE68A',
  },
};

export interface VisibleNoteRenderItem {
  note: MidiNoteItem;
  track: MidiTrackItem;
  isActive: boolean;
  activeProgress: number; // 0 to 1 while note is sounding
  timeUntilStart: number; // positive if upcoming, <=0 if sounding/past
}

export interface CanvasOverlayVisibility {
  showSafeFrameGuides: boolean;
  showPreviewTimecode: boolean;
}

export function getExportDimensions(resolution: VideoResolutionId): {
  width: number;
  height: number;
} {
  if (resolution === '1080p') {
    return { width: 1920, height: 1080 };
  }
  return { width: 1280, height: 720 };
}

/**
 * Regla estricta: Al exportar video, ocultar cualquier elemento de interfaz
 * dentro del Canvas para que el video final salga completamente limpio.
 */
export function getCanvasOverlayVisibility(
  isExporting: boolean
): CanvasOverlayVisibility {
  if (isExporting) {
    return {
      showSafeFrameGuides: false,
      showPreviewTimecode: false,
    };
  }
  return {
    showSafeFrameGuides: true,
    showPreviewTimecode: true,
  };
}

export function isBlackKey(midi: number): boolean {
  const pc = ((midi % 12) + 12) % 12;
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10;
}

const MIN_PIANO_MIDI = 21; // A0
const MAX_PIANO_MIDI = 108; // C8
const WHITE_KEYS_COUNT = 52;

const WHITE_KEY_INDEX_IN_OCTAVE: Record<number, number> = {
  0: 0,
  2: 1,
  4: 2,
  5: 3,
  7: 4,
  9: 5,
  11: 6,
};

export function getPianoKeyGeometry(
  midi: number,
  canvasWidth: number
): { x: number; w: number; isBlack: boolean } {
  const clamped = Math.max(MIN_PIANO_MIDI, Math.min(MAX_PIANO_MIDI, midi));
  const whiteW = canvasWidth / WHITE_KEYS_COUNT;
  const blackW = whiteW * 0.62;

  // Count white keys from MIDI 21 up to clamped
  let whiteIdx = 0;
  for (let m = MIN_PIANO_MIDI; m < clamped; m++) {
    if (!isBlackKey(m)) {
      whiteIdx++;
    }
  }

  if (!isBlackKey(clamped)) {
    return {
      x: whiteIdx * whiteW,
      w: whiteW,
      isBlack: false,
    };
  }

  // Black key sits centered over the boundary after the preceding white key
  const x = whiteIdx * whiteW - blackW * 0.5;
  return {
    x,
    w: blackW,
    isBlack: true,
  };
}

export function getVisibleNotesForWindow(
  tracks: MidiTrackItem[],
  currentTime: number,
  lookAheadSeconds: number,
  lookBehindSeconds = 0.6
): VisibleNoteRenderItem[] {
  const anySolo = tracks.some((t) => t.solo);
  const result: VisibleNoteRenderItem[] = [];

  for (const track of tracks) {
    const isAudible = anySolo ? track.solo : !track.muted;
    if (!isAudible) continue;

    for (const note of track.notes) {
      const noteEnd = note.time + note.duration;
      if (noteEnd < currentTime - lookBehindSeconds) continue;
      if (note.time > currentTime + lookAheadSeconds) break;

      const isActive = currentTime >= note.time && currentTime <= noteEnd;
      const activeProgress = isActive
        ? Math.max(0, Math.min(1, (currentTime - note.time) / Math.max(0.05, note.duration)))
        : currentTime > noteEnd
        ? 1
        : 0;

      result.push({
        note,
        track,
        isActive,
        activeProgress,
        timeUntilStart: note.time - currentTime,
      });
    }
  }

  return result;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const r = parseInt(full.slice(0, 2), 16) || 245;
  const g = parseInt(full.slice(2, 4), 16) || 158;
  const b = parseInt(full.slice(4, 6), 16) || 11;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: PaletteTheme,
  energy: number,
  glowIntensity: number
) {
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, theme.bgTop);
  grad.addColorStop(1, theme.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle reactive ambient glow centered behind stage
  const radial = ctx.createRadialGradient(
    width * 0.5,
    height * 0.45,
    width * 0.04,
    width * 0.5,
    height * 0.45,
    width * 0.65
  );
  const pulseAlpha = Math.min(0.45, (0.1 + energy * 0.22) * glowIntensity);
  radial.addColorStop(0, theme.ambientGlow.replace(/[\d.]+\)$/, `${pulseAlpha})`));
  radial.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, width, height);
}

function renderPianoCascade(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  project: ParsedMidiProject,
  currentTime: number,
  settings: RenderSettings,
  theme: PaletteTheme,
  visibleNotes: VisibleNoteRenderItem[]
) {
  const keyboardHeight = Math.round(height * 0.165);
  const stageHeight = height - keyboardHeight;

  // Vertical octave guide lines (C notes)
  ctx.strokeStyle = theme.gridLine;
  ctx.lineWidth = 1;
  for (let m = 24; m <= 108; m += 12) {
    const geom = getPianoKeyGeometry(m, width);
    ctx.beginPath();
    ctx.moveTo(geom.x, 0);
    ctx.lineTo(geom.x, stageHeight);
    ctx.stroke();
  }

  // Beat horizontal lines synced to BPM
  const beatDuration = 60 / Math.max(40, project.bpm);
  const firstBeat = Math.floor(currentTime / beatDuration);
  const maxBeat = Math.ceil((currentTime + settings.lookAheadSeconds) / beatDuration);
  for (let b = firstBeat; b <= maxBeat; b++) {
    const beatTime = b * beatDuration;
    const dt = beatTime - currentTime;
    if (dt < 0 || dt > settings.lookAheadSeconds) continue;
    const y = stageHeight - (dt / settings.lookAheadSeconds) * stageHeight;
    ctx.strokeStyle =
      b % 4 === 0 ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.03)';
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  const activeMidiMap = new Map<number, { color: string; velocity: number }>();

  // Falling note ribbons
  for (const item of visibleNotes) {
    const { note, track, isActive } = item;
    const geom = getPianoKeyGeometry(note.midi, width);
    const padX = geom.isBlack ? 1 : 1.5;
    const noteW = Math.max(4, geom.w - padX * 2);
    const noteX = geom.x + padX;

    const noteStartY =
      stageHeight - ((note.time - currentTime) / settings.lookAheadSeconds) * stageHeight;
    const noteEndY =
      stageHeight -
      ((note.time + note.duration - currentTime) / settings.lookAheadSeconds) *
        stageHeight;

    const clampedBottom = Math.min(stageHeight, noteStartY);
    const clampedTop = Math.max(-20, noteEndY);
    const noteH = clampedBottom - clampedTop;

    if (isActive) {
      activeMidiMap.set(note.midi, {
        color: track.color,
        velocity: note.velocity,
      });
    }

    if (noteH <= 1) continue;

    ctx.save();
    if (settings.showNoteTrails) {
      const trailGrad = ctx.createLinearGradient(0, clampedTop, 0, clampedBottom);
      trailGrad.addColorStop(0, hexToRgba(track.color, isActive ? 0.35 : 0.25));
      trailGrad.addColorStop(1, hexToRgba(track.color, isActive ? 0.98 : 0.82));
      ctx.fillStyle = trailGrad;
    } else {
      ctx.fillStyle = hexToRgba(track.color, isActive ? 0.95 : 0.8);
    }

    if (isActive && settings.glowIntensity > 0.2) {
      ctx.shadowColor = track.color;
      ctx.shadowBlur = 14 * settings.glowIntensity;
    }

    drawRoundedRect(ctx, noteX, clampedTop, noteW, noteH, Math.min(5, noteW * 0.35));
    ctx.fill();

    // Subtle crisp top highlight inside note bar
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    drawRoundedRect(
      ctx,
      noteX + 1,
      clampedTop + 1,
      Math.max(1, noteW - 2),
      Math.min(4, noteH * 0.3),
      2
    );
    ctx.fill();
    ctx.restore();

    // Active impact bloom right above the keybed
    if (isActive) {
      ctx.save();
      const keyCenterX = noteX + noteW / 2;
      const glowRadius = Math.max(14, noteW * 2.2) * settings.glowIntensity;
      const impactGlow = ctx.createRadialGradient(
        keyCenterX,
        stageHeight,
        1,
        keyCenterX,
        stageHeight,
        glowRadius
      );
      impactGlow.addColorStop(0, hexToRgba(track.color, 0.72));
      impactGlow.addColorStop(1, hexToRgba(track.color, 0));
      ctx.fillStyle = impactGlow;
      ctx.beginPath();
      ctx.arc(keyCenterX, stageHeight, glowRadius, Math.PI, 0);
      ctx.fill();
      ctx.restore();
    }
  }

  // Piano bed background
  ctx.fillStyle = theme.pianoBedBg;
  ctx.fillRect(0, stageHeight, width, keyboardHeight);

  // Subtle top lip separation
  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.fillRect(0, stageHeight - 1, width, 2);

  // Draw white keys first
  for (let m = MIN_PIANO_MIDI; m <= MAX_PIANO_MIDI; m++) {
    if (isBlackKey(m)) continue;
    const geom = getPianoKeyGeometry(m, width);
    const active = activeMidiMap.get(m);

    ctx.fillStyle = active ? active.color : theme.whiteKey;
    ctx.fillRect(geom.x + 0.5, stageHeight + 2, geom.w - 1, keyboardHeight - 4);

    if (!active) {
      ctx.strokeStyle = theme.whiteKeyBorder;
      ctx.lineWidth = 0.6;
      ctx.strokeRect(geom.x + 0.5, stageHeight + 2, geom.w - 1, keyboardHeight - 4);
    }
  }

  // Draw black keys on top
  const blackKeyH = keyboardHeight * 0.63;
  for (let m = MIN_PIANO_MIDI; m <= MAX_PIANO_MIDI; m++) {
    if (!isBlackKey(m)) continue;
    const geom = getPianoKeyGeometry(m, width);
    const active = activeMidiMap.get(m);

    ctx.save();
    if (active) {
      ctx.shadowColor = active.color;
      ctx.shadowBlur = 10 * settings.glowIntensity;
      ctx.fillStyle = active.color;
    } else {
      ctx.fillStyle = theme.blackKey;
    }
    drawRoundedRect(ctx, geom.x, stageHeight + 2, geom.w, blackKeyH, 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();
  }

  // Suppress unused constant lint while keeping map available if needed
  void WHITE_KEY_INDEX_IN_OCTAVE;
}

function renderOrbitalConstellation(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  currentTime: number,
  settings: RenderSettings,
  theme: PaletteTheme,
  visibleNotes: VisibleNoteRenderItem[]
) {
  const cx = width * 0.5;
  const cy = height * 0.52;
  const maxR = Math.min(width, height) * 0.38;
  const minR = maxR * 0.24;

  // Concentric octave rings
  ctx.save();
  ctx.strokeStyle = theme.gridLine;
  ctx.lineWidth = 1;
  for (let ring = 0; ring <= 5; ring++) {
    const r = minR + ((maxR - minR) * ring) / 5;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 12 radial pitch axes
  for (let pc = 0; pc < 12; pc++) {
    const angle = (pc / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * minR, cy + Math.sin(angle) * minR);
    ctx.lineTo(cx + Math.cos(angle) * maxR, cy + Math.sin(angle) * maxR);
    ctx.stroke();
  }
  ctx.restore();

  const activePoints: { x: number; y: number; color: string; velocity: number }[] = [];

  // Upcoming/active orbital stars
  for (const item of visibleNotes) {
    const { note, track, isActive, activeProgress, timeUntilStart } = item;
    const pitchClass = ((note.midi % 12) + 12) % 12;
    const octaveNorm = Math.max(0, Math.min(1, (note.midi - 24) / 72));
    const slowDrift = currentTime * 0.08;
    const angle = (pitchClass / 12) * Math.PI * 2 - Math.PI / 2 + slowDrift;
    const baseRadius = minR + octaveNorm * (maxR - minR);

    if (isActive) {
      const px = cx + Math.cos(angle) * baseRadius;
      const py = cy + Math.sin(angle) * baseRadius;
      activePoints.push({ x: px, y: py, color: track.color, velocity: note.velocity });

      // Expanding harmonic ripple
      const rippleR = 8 + activeProgress * 34 * note.velocity;
      ctx.save();
      ctx.strokeStyle = hexToRgba(track.color, (1 - activeProgress) * 0.65);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(px, py, rippleR, 0, Math.PI * 2);
      ctx.stroke();

      // Core star
      ctx.shadowColor = track.color;
      ctx.shadowBlur = 18 * settings.glowIntensity;
      ctx.fillStyle = track.color;
      ctx.beginPath();
      ctx.arc(px, py, 5 + note.velocity * 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (timeUntilStart > 0 && timeUntilStart <= settings.lookAheadSeconds) {
      // Approaching comet along radial orbit
      const approachNorm = timeUntilStart / settings.lookAheadSeconds;
      const approachR = baseRadius + approachNorm * (maxR * 0.35);
      const px = cx + Math.cos(angle) * approachR;
      const py = cy + Math.sin(angle) * approachR;
      const alpha = (1 - approachNorm) * 0.55;

      ctx.fillStyle = hexToRgba(track.color, alpha);
      ctx.beginPath();
      ctx.arc(px, py, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Constellation harmonic chords connecting simultaneous active notes
  if (activePoints.length > 1) {
    ctx.save();
    for (let i = 0; i < activePoints.length; i++) {
      const a = activePoints[i];
      const b = activePoints[(i + 1) % activePoints.length];
      const lineGrad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      lineGrad.addColorStop(0, hexToRgba(a.color, 0.45));
      lineGrad.addColorStop(1, hexToRgba(b.color, 0.45));
      ctx.strokeStyle = lineGrad;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function renderCinematicWaves(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  project: ParsedMidiProject,
  currentTime: number,
  settings: RenderSettings,
  theme: PaletteTheme,
  visibleNotes: VisibleNoteRenderItem[]
) {
  const centerY = height * 0.54;
  const activeNotes = visibleNotes.filter((n) => n.isActive);

  // Subtle horizon line
  ctx.strokeStyle = theme.gridLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, centerY);
  ctx.lineTo(width, centerY);
  ctx.stroke();

  // Per-track layered acoustic wave ribbons
  project.tracks.forEach((track, tIdx) => {
    const trackActive = activeNotes.filter((item) => item.track.index === track.index);
    const totalEnergy = trackActive.reduce(
      (acc, item) => acc + item.note.velocity * (1 - item.activeProgress * 0.4),
      0
    );

    const baseOffset = (tIdx - (project.tracks.length - 1) / 2) * (height * 0.085);
    const waveY = centerY + baseOffset;

    ctx.save();
    ctx.beginPath();
    const steps = 96;
    for (let s = 0; s <= steps; s++) {
      const u = s / steps;
      const x = u * width;
      const envelope = Math.sin(u * Math.PI);
      let displacement = Math.sin(u * 8 + currentTime * 2.1 + tIdx) * 6;

      for (const item of trackActive) {
        const freqFactor = 2 + ((item.note.midi % 24) / 24) * 10;
        const amp = (14 + item.note.velocity * 38) * (1 - item.activeProgress * 0.5);
        displacement +=
          Math.sin(u * freqFactor * Math.PI + currentTime * (5 + tIdx)) * amp * 0.45;
      }

      const y = waveY + displacement * envelope;
      if (s === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    ctx.strokeStyle = hexToRgba(
      track.color,
      Math.min(0.95, 0.3 + totalEnergy * 0.35)
    );
    ctx.lineWidth = 2 + Math.min(3, totalEnergy * 1.4);
    if (totalEnergy > 0.1) {
      ctx.shadowColor = track.color;
      ctx.shadowBlur = 14 * settings.glowIntensity;
    }
    ctx.stroke();
    ctx.restore();
  });

  // Floating luminous note filaments along horizontal pitch axis
  for (const item of visibleNotes) {
    const { note, track, isActive, activeProgress, timeUntilStart } = item;
    const xNorm = Math.max(0.05, Math.min(0.95, (note.midi - 21) / 87));
    const x = xNorm * width;

    if (isActive) {
      const pillarH = (height * 0.28) * note.velocity * (1 - activeProgress * 0.35);
      const grad = ctx.createLinearGradient(x, centerY - pillarH, x, centerY + pillarH);
      grad.addColorStop(0, hexToRgba(track.color, 0));
      grad.addColorStop(0.5, hexToRgba(track.color, 0.85));
      grad.addColorStop(1, hexToRgba(track.color, 0));

      ctx.save();
      ctx.fillStyle = grad;
      ctx.fillRect(x - 3, centerY - pillarH, 6, pillarH * 2);
      ctx.restore();
    } else if (
      settings.showNoteTrails &&
      timeUntilStart > 0 &&
      timeUntilStart < 1.2
    ) {
      const yOffset = (timeUntilStart / 1.2) * (height * 0.28);
      ctx.fillStyle = hexToRgba(track.color, (1 - timeUntilStart / 1.2) * 0.45);
      ctx.beginPath();
      ctx.arc(x, centerY - yOffset, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function renderHarmonicColumns(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  settings: RenderSettings,
  theme: PaletteTheme,
  visibleNotes: VisibleNoteRenderItem[]
) {
  const floorY = height * 0.78;
  const maxBarH = height * 0.56;

  // Floor horizon
  const floorGrad = ctx.createLinearGradient(0, floorY, 0, height);
  floorGrad.addColorStop(0, 'rgba(255, 255, 255, 0.06)');
  floorGrad.addColorStop(1, 'rgba(0, 0, 0, 0.25)');
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, floorY, width, height - floorY);

  ctx.strokeStyle = theme.gridLine;
  ctx.beginPath();
  ctx.moveTo(0, floorY);
  ctx.lineTo(width, floorY);
  ctx.stroke();

  const columnsCount = 44;
  const slotW = width / columnsCount;

  // Aggregate energy per pitch column
  const columnData: { energy: number; color: string }[] = Array.from(
    { length: columnsCount },
    () => ({ energy: 0, color: '#F59E0B' })
  );

  for (const item of visibleNotes) {
    const colIdx = Math.max(
      0,
      Math.min(
        columnsCount - 1,
        Math.floor(((item.note.midi - 21) / 87) * (columnsCount - 1))
      )
    );
    let contribution = 0;
    if (item.isActive) {
      contribution = item.note.velocity * (1 - item.activeProgress * 0.25);
    } else if (item.timeUntilStart > 0 && item.timeUntilStart < 0.4) {
      contribution = item.note.velocity * (1 - item.timeUntilStart / 0.4) * 0.3;
    }

    if (contribution > columnData[colIdx].energy) {
      columnData[colIdx].energy = contribution;
      columnData[colIdx].color = item.track.color;
    }
  }

  for (let i = 0; i < columnsCount; i++) {
    const { energy, color } = columnData[i];
    const barW = Math.max(4, slotW * 0.64);
    const barX = i * slotW + (slotW - barW) / 2;
    const barH = Math.max(4, energy * maxBarH);

    ctx.save();
    if (energy > 0.08) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 16 * settings.glowIntensity;
    }
    const barGrad = ctx.createLinearGradient(0, floorY - barH, 0, floorY);
    barGrad.addColorStop(0, hexToRgba(color, Math.max(0.18, energy)));
    barGrad.addColorStop(1, hexToRgba(color, Math.max(0.08, energy * 0.55)));
    ctx.fillStyle = barGrad;
    drawRoundedRect(ctx, barX, floorY - barH, barW, barH, 3);
    ctx.fill();

    // Floor reflection
    if (energy > 0.05) {
      const reflH = barH * 0.28;
      const reflGrad = ctx.createLinearGradient(0, floorY, 0, floorY + reflH);
      reflGrad.addColorStop(0, hexToRgba(color, energy * 0.28));
      reflGrad.addColorStop(1, hexToRgba(color, 0));
      ctx.fillStyle = reflGrad;
      ctx.fillRect(barX, floorY + 2, barW, reflH);
    }
    ctx.restore();
  }
}

function renderTitleArtwork(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  project: ParsedMidiProject,
  settings: RenderSettings,
  theme: PaletteTheme
) {
  if (!settings.showTitleOverlay) return;

  const title = settings.customTitle.trim() || project.title;
  const subtitle =
    settings.customSubtitle.trim() ||
    `${project.bpm} BPM · ${project.tracks.length} ${
      project.tracks.length === 1 ? 'pista' : 'pistas'
    }`;

  const padX = Math.round(width * 0.036);
  const padY = Math.round(height * 0.05);
  const titleSize = Math.max(18, Math.round(height * 0.036));
  const subSize = Math.max(11, Math.round(height * 0.019));

  ctx.save();
  ctx.textBaseline = 'top';
  ctx.fillStyle = theme.textPrimary;
  ctx.font = `600 ${titleSize}px "Outfit", system-ui, sans-serif`;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = 10;
  ctx.fillText(title, padX, padY);

  ctx.fillStyle = theme.textSecondary;
  ctx.font = `500 ${subSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillText(subtitle, padX, padY + titleSize + 6);
  ctx.restore();
}

function renderPreviewOnlyGuides(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  currentTime: number,
  duration: number
) {
  // Subtle framing ticks at corners in preview only (hidden during export)
  const margin = 16;
  const tick = 12;
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1;

  // Top-left
  ctx.beginPath();
  ctx.moveTo(margin, margin + tick);
  ctx.lineTo(margin, margin);
  ctx.lineTo(margin + tick, margin);
  // Top-right
  ctx.moveTo(width - margin - tick, margin);
  ctx.lineTo(width - margin, margin);
  ctx.lineTo(width - margin, margin + tick);
  // Bottom-left
  ctx.moveTo(margin, height - margin - tick);
  ctx.lineTo(margin, height - margin);
  ctx.lineTo(margin + tick, height - margin);
  // Bottom-right
  ctx.moveTo(width - margin - tick, height - margin);
  ctx.lineTo(width - margin, height - margin);
  ctx.lineTo(width - margin, height - margin - tick);
  ctx.stroke();

  // Quiet preview timecode in top-right (hidden on export)
  const label = `${formatTimecodePrecise(currentTime)} / ${formatTimecodePrecise(duration)}`;
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText(label, width - margin - 6, margin + 4);
  ctx.restore();
}

export function renderMusicVideoFrame(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  project: ParsedMidiProject | null;
  currentTime: number;
  settings: RenderSettings;
  isExporting: boolean;
}): void {
  const { ctx, width, height, project, currentTime, settings, isExporting } = params;
  const theme = PALETTE_THEMES[settings.palette] || PALETTE_THEMES['amber-noir'];

  if (!project) {
    drawBackdrop(ctx, width, height, theme, 0, settings.glowIntensity);
    return;
  }

  const visibleNotes = getVisibleNotesForWindow(
    project.tracks,
    currentTime,
    settings.lookAheadSeconds
  );
  const activeCount = visibleNotes.reduce((sum, n) => sum + (n.isActive ? 1 : 0), 0);
  const energy = Math.min(1, activeCount / 8);

  drawBackdrop(ctx, width, height, theme, energy, settings.glowIntensity);

  switch (settings.scenario) {
    case 'piano-cascade':
      renderPianoCascade(
        ctx,
        width,
        height,
        project,
        currentTime,
        settings,
        theme,
        visibleNotes
      );
      break;
    case 'orbital-constellation':
      renderOrbitalConstellation(
        ctx,
        width,
        height,
        currentTime,
        settings,
        theme,
        visibleNotes
      );
      break;
    case 'cinematic-waves':
      renderCinematicWaves(
        ctx,
        width,
        height,
        project,
        currentTime,
        settings,
        theme,
        visibleNotes
      );
      break;
    case 'harmonic-columns':
      renderHarmonicColumns(
        ctx,
        width,
        height,
        settings,
        theme,
        visibleNotes
      );
      break;
  }

  renderTitleArtwork(ctx, width, height, project, settings, theme);

  const overlays = getCanvasOverlayVisibility(isExporting);
  if (overlays.showSafeFrameGuides || overlays.showPreviewTimecode) {
    renderPreviewOnlyGuides(ctx, width, height, currentTime, project.duration);
  }
}
