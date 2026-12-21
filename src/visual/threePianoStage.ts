import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  CSS3DObject,
  CSS3DRenderer,
} from 'three/addons/renderers/CSS3DRenderer.js';
import type {
  ParsedMidiProject,
  Piano3DVisualMode,
  PianoCameraPresetId,
  RenderSettings,
} from '../types/music';
import { getVisibleNotesForWindow, PALETTE_THEMES } from './canvasRenderer';
import {
  createBuiltInGrandPiano,
  type AnimatedPianoKey,
  type ProcessedGrandPiano,
} from './pianoGlbLoader';
import {
  createBuiltInFallbackTv,
  type ProcessedRetroTv,
} from './tvGlbLoader';

const _tmpMat4 = new THREE.Matrix4();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();
const _tvScreenPos = new THREE.Vector3();
const _tvScreenQuat = new THREE.Quaternion();
const _tvScreenNormal = new THREE.Vector3();
const _camToScreen = new THREE.Vector3();

export interface ThreeTvRenderOptions {
  showTv: boolean;
  showYouTubeOverlay: boolean;
  isExporting: boolean;
}

const MAX_WATERFALL_BARS_PER_BUCKET = 128;
const DEFAULT_FALL_HEIGHT_SPAN = 1.05;

export interface VisualMode3DFlags {
  showFloatingNotes: boolean;
  glowKeys: boolean;
  animateKeys: boolean;
}

export function getVisualMode3DFlags(
  mode: Piano3DVisualMode
): VisualMode3DFlags {
  switch (mode) {
    case 'keys-only':
      return {
        showFloatingNotes: false,
        glowKeys: true,
        animateKeys: true,
      };
    case 'notes-only':
      return {
        showFloatingNotes: true,
        glowKeys: false,
        animateKeys: true,
      };
    case 'combined':
    default:
      return {
        showFloatingNotes: true,
        glowKeys: true,
        animateKeys: true,
      };
  }
}

export interface WaterfallNoteBarParams {
  noteTime: number;
  noteDuration: number;
  currentTime: number;
  lookAheadSeconds: number;
  keyPivotX: number;
  keyPivotY: number;
  keyPivotZ: number;
  keyWidth: number;
  keyLength: number;
  isBlackKey: boolean;
  fallHeightSpan?: number;
}

export interface WaterfallNoteBarTransform {
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
}

/**
 * Calcula la transformación 3D de una barra de nota flotante cayendo en el eje Y
 * hacia la superficie de la tecla correspondiente, recortando el extremo inferior
 * en `contactY` para que desaparezca exactamente al tocar el teclado sin atravesarlo.
 */
export function computeWaterfallNoteBarTransform(
  params: WaterfallNoteBarParams
): WaterfallNoteBarTransform | null {
  const lookAhead = Math.max(0.25, params.lookAheadSeconds);
  const fallHeightSpan = params.fallHeightSpan ?? DEFAULT_FALL_HEIGHT_SPAN;
  const fallSpeed = fallHeightSpan / lookAhead;
  const contactY = params.keyPivotY + (params.isBlackKey ? 0.004 : 0.005);
  const maxTopY = contactY + fallHeightSpan;

  const safeDuration = Math.max(0.03, params.noteDuration);
  const rawBottomY = contactY + (params.noteTime - params.currentTime) * fallSpeed;
  const rawTopY =
    contactY + (params.noteTime + safeDuration - params.currentTime) * fallSpeed;

  if (rawTopY <= contactY + 0.001 || rawBottomY >= maxTopY) {
    return null;
  }

  const clippedBottom = Math.max(contactY, rawBottomY);
  const clippedTop = Math.min(maxTopY, rawTopY);
  const height = clippedTop - clippedBottom;
  if (height <= 0.004) {
    return null;
  }

  const width = Math.max(
    0.005,
    params.keyWidth * (params.isBlackKey ? 0.72 : 0.66)
  );
  const depth = Math.max(
    0.008,
    params.keyLength * (params.isBlackKey ? 0.22 : 0.16)
  );

  return {
    x: params.keyPivotX,
    y: clippedBottom + height * 0.5,
    z: params.keyPivotZ + params.keyLength * (params.isBlackKey ? 0.54 : 0.68),
    width,
    height,
    depth,
  };
}

/**
 * Genera una geometría unitaria estilizada en forma de cápsula/prisma suave
 * normalizada en [-0.5, 0.5]^3 para haces luminosos con gradiente continuo.
 */
export function createBeveledNoteGeometry(): THREE.BufferGeometry {
  const w = 0.84;
  const h = 0.84;
  const r = 0.34;
  const hw = w * 0.5;
  const hh = h * 0.5;

  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.84,
    bevelEnabled: true,
    bevelSegments: 4,
    steps: 1,
    bevelSize: 0.08,
    bevelThickness: 0.08,
    curveSegments: 8,
  });

  geom.computeBoundingBox();
  if (geom.boundingBox) {
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    geom.boundingBox.getCenter(center);
    geom.boundingBox.getSize(size);
    geom.translate(-center.x, -center.y, -center.z);
    geom.scale(
      size.x > 1e-5 ? 1 / size.x : 1,
      size.y > 1e-5 ? 1 / size.y : 1,
      size.z > 1e-5 ? 1 / size.z : 1
    );
  }
  geom.computeVertexNormals();
  return geom;
}

const LIGHT_NOTE_VERTEX_SHADER = `
  varying vec3 vLocalPos;
  varying vec3 vViewNormal;
  varying vec3 vViewPos;

  void main() {
    vLocalPos = position;
    vec4 localPosition = vec4(position, 1.0);
    vec3 transformedNormal = normal;

    #ifdef USE_INSTANCING
      localPosition = instanceMatrix * localPosition;
      vec3 instScale = vec3(
        length(instanceMatrix[0].xyz),
        length(instanceMatrix[1].xyz),
        length(instanceMatrix[2].xyz)
      );
      transformedNormal = normal / max(instScale, vec3(0.0001));
    #endif

    vec4 mvPosition = modelViewMatrix * localPosition;
    vViewPos = -mvPosition.xyz;
    vViewNormal = normalize(normalMatrix * transformedNormal);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

function createLightCoreMaterial(
  initialColor: number,
  activeBoost: number,
  baseOpacity: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(initialColor) },
      uIntensity: { value: 0.9 },
      uActive: { value: activeBoost },
      uTime: { value: 0 },
      uOpacity: { value: baseOpacity },
    },
    vertexShader: LIGHT_NOTE_VERTEX_SHADER,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uActive;
      uniform float uTime;
      uniform float uOpacity;
      varying vec3 vLocalPos;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;

      void main() {
        vec3 n = normalize(vViewNormal);
        vec3 v = normalize(vViewPos);
        float ndotv = clamp(abs(dot(n, v)), 0.0, 1.0);

        float t = clamp(vLocalPos.y + 0.5, 0.0, 1.0);
        float bottomHead = smoothstep(0.0, 0.045, t);
        float topTrail = smoothstep(1.0, 0.08, t);
        float headEnergy = mix(1.55, 0.72, smoothstep(0.0, 0.52, t));
        float flowShimmer = 0.92 + 0.08 * sin(t * 16.0 - uTime * 7.0);

        float coreGlow = pow(ndotv, 1.75);
        float filament = pow(ndotv, 3.6);
        float rimFade = smoothstep(0.0, 0.36, ndotv);

        vec3 richHue = uColor * (1.22 + 0.4 * uActive);
        vec3 hotCenter = mix(uColor, vec3(1.0, 0.995, 0.97), 0.88);
        vec3 finalCol = mix(richHue, hotCenter, clamp(coreGlow * 0.65 + filament * 0.55, 0.0, 1.0));
        finalCol *= headEnergy * flowShimmer * (0.78 + 0.58 * uIntensity);

        float alpha = bottomHead * (0.22 + 0.78 * topTrail) * mix(0.32, 0.96, coreGlow) * rimFade * uOpacity;
        gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.98));
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    side: THREE.FrontSide,
    toneMapped: false,
  });
}

function createLightHaloMaterial(
  initialColor: number,
  activeBoost: number
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(initialColor) },
      uIntensity: { value: 0.9 },
      uActive: { value: activeBoost },
      uTime: { value: 0 },
    },
    vertexShader: LIGHT_NOTE_VERTEX_SHADER,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uActive;
      uniform float uTime;
      varying vec3 vLocalPos;
      varying vec3 vViewNormal;
      varying vec3 vViewPos;

      void main() {
        vec3 n = normalize(vViewNormal);
        vec3 v = normalize(vViewPos);
        float ndotv = clamp(abs(dot(n, v)), 0.0, 1.0);

        float t = clamp(vLocalPos.y + 0.5, 0.0, 1.0);
        float vFade = smoothstep(0.0, 0.09, t) * smoothstep(1.0, 0.08, t);
        float radialAura = pow(ndotv, 2.75);
        float shimmer = 0.94 + 0.06 * sin(t * 10.0 - uTime * 5.0);

        vec3 auraCol = uColor * radialAura * vFade * shimmer * (0.42 + 0.6 * uActive) * (0.65 + 0.55 * uIntensity);
        gl_FragColor = vec4(auraCol, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    toneMapped: false,
  });
}

function createKeyImpactFlareMaterial(initialColor: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(initialColor) },
      uIntensity: { value: 0.9 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 localPosition = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          localPosition = instanceMatrix * localPosition;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * localPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r2 = dot(p, p);
        float bloom = exp(-r2 * 4.5) * smoothstep(1.0, 0.15, sqrt(r2));
        float hotspot = exp(-r2 * 14.0);
        vec3 col = (uColor * bloom * 0.9 + vec3(1.0, 0.99, 0.96) * hotspot * 0.65) * (0.6 + 0.55 * uIntensity);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

export function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const testCanvas = document.createElement('canvas');
    const gl = testCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createRadialShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.08,
      size * 0.5,
      size * 0.5,
      size * 0.48
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function getCameraTargetForPreset(
  preset: PianoCameraPresetId,
  keyboardCenter: THREE.Vector3
): { position: THREE.Vector3; target: THREE.Vector3 } {
  switch (preset) {
    case 'overhead':
      return {
        position: new THREE.Vector3(0.02, 1.72, keyboardCenter.z + 0.78),
        target: new THREE.Vector3(0.02, keyboardCenter.y, keyboardCenter.z - 0.04),
      };
    case 'cinematic':
      return {
        position: new THREE.Vector3(1.78, 1.44, 1.62),
        target: new THREE.Vector3(-0.04, keyboardCenter.y + 0.06, -0.05),
      };
    case 'classic':
    default:
      return {
        position: new THREE.Vector3(1.26, 1.56, 2.08),
        target: new THREE.Vector3(-0.1, keyboardCenter.y + 0.08, 0.04),
      };
  }
}

const TOUR_LOOP_SECONDS = 32;

export function getTourCameraPose(
  tourTimeSeconds: number,
  keyboardCenter: THREE.Vector3
): { position: THREE.Vector3; target: THREE.Vector3 } {
  const kbY = keyboardCenter.y;
  const kbZ = keyboardCenter.z;

  const posCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(1.24, 1.54, 1.98),
      new THREE.Vector3(-0.76, kbY + 0.28, kbZ + 0.66),
      new THREE.Vector3(0.84, kbY + 0.26, kbZ + 0.62),
      new THREE.Vector3(0.02, 1.66, kbZ + 0.78),
      new THREE.Vector3(1.88, 1.42, -0.35),
      new THREE.Vector3(-1.42, 1.52, -1.25),
      new THREE.Vector3(-1.58, 1.16, 1.12),
    ],
    true,
    'centripetal'
  );

  const targetCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.02, kbY + 0.08, 0.04),
      new THREE.Vector3(-0.22, kbY + 0.02, kbZ - 0.06),
      new THREE.Vector3(0.24, kbY + 0.02, kbZ - 0.06),
      new THREE.Vector3(0.02, kbY, kbZ - 0.08),
      new THREE.Vector3(-0.06, kbY + 0.14, -0.18),
      new THREE.Vector3(0.0, kbY + 0.1, 0.0),
      new THREE.Vector3(-0.04, kbY + 0.02, 0.22),
    ],
    true,
    'centripetal'
  );

  const u =
    (((tourTimeSeconds % TOUR_LOOP_SECONDS) + TOUR_LOOP_SECONDS) %
      TOUR_LOOP_SECONDS) /
    TOUR_LOOP_SECONDS;

  return {
    position: posCurve.getPointAt(u),
    target: targetCurve.getPointAt(u),
  };
}

export class ThreePianoStage {
  public readonly canvas: HTMLCanvasElement;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly controls: OrbitControls;
  public readonly isSoftwareGl: boolean;

  private envTexture: THREE.Texture | null = null;
  private floorMesh: THREE.Mesh;
  private shadowDiscMesh: THREE.Mesh;
  private tvShadowDiscMesh: THREE.Mesh;
  private shadowTexture: THREE.CanvasTexture;

  private cssRenderer: CSS3DRenderer | null = null;
  private cssScene: THREE.Scene | null = null;
  private cssObject: CSS3DObject | null = null;
  private cssDomWidth = 640;
  private cssDomHeight = 480;

  private noteBarGeom: THREE.BufferGeometry;
  private flareGeom: THREE.BufferGeometry;
  private leftFallingMat: THREE.ShaderMaterial;
  private rightFallingMat: THREE.ShaderMaterial;
  private leftActiveMat: THREE.ShaderMaterial;
  private rightActiveMat: THREE.ShaderMaterial;
  private leftHaloFallingMat: THREE.ShaderMaterial;
  private rightHaloFallingMat: THREE.ShaderMaterial;
  private leftHaloActiveMat: THREE.ShaderMaterial;
  private rightHaloActiveMat: THREE.ShaderMaterial;
  private leftFlareMat: THREE.ShaderMaterial;
  private rightFlareMat: THREE.ShaderMaterial;

  private leftFallingMesh: THREE.InstancedMesh;
  private rightFallingMesh: THREE.InstancedMesh;
  private leftActiveMesh: THREE.InstancedMesh;
  private rightActiveMesh: THREE.InstancedMesh;
  private leftHaloFallingMesh: THREE.InstancedMesh;
  private rightHaloFallingMesh: THREE.InstancedMesh;
  private leftHaloActiveMesh: THREE.InstancedMesh;
  private rightHaloActiveMesh: THREE.InstancedMesh;
  private leftFlareMesh: THREE.InstancedMesh;
  private rightFlareMesh: THREE.InstancedMesh;

  private piano: ProcessedGrandPiano | null = null;
  private ownsPiano = true;
  private keyMap: Map<number, AnimatedPianoKey> = new Map();

  private tv: ProcessedRetroTv | null = null;
  private ownsTv = true;
  private activeVideoTexture: THREE.VideoTexture | null = null;
  private tvCutoutMaterial: THREE.MeshBasicMaterial;

  private desiredCamPos: THREE.Vector3 | null = null;
  private desiredCamTarget: THREE.Vector3 | null = null;
  private activePreset: PianoCameraPresetId | null = null;
  private tourPhaseSeconds = 0;
  private wasTourMode = false;
  private disposed = false;

  private rgbeLoader = new RGBELoader();
  private exrLoader = new EXRLoader();
  private textureLoader = new THREE.TextureLoader();
  private pmremGenerator: THREE.PMREMGenerator | null = null;
  private currentEnvKey = '';

  constructor(
    canvas: HTMLCanvasElement,
    cssOverlayContainer?: HTMLElement | null
  ) {
    this.canvas = canvas;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.tvCutoutMaterial = new THREE.MeshBasicMaterial({
      name: 'tv_youtube_cutout_mat',
      color: 0x000000,
      opacity: 0,
      transparent: false,
      blending: THREE.NoBlending,
      depthTest: true,
      depthWrite: true,
      toneMapped: false,
      side: THREE.FrontSide,
    });

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.85;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#090B10');
    this.scene.fog = new THREE.FogExp2('#090B10', 0.13);

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();

    // Entorno PBR de estudio por defecto
    const roomEnv = new RoomEnvironment();
    this.envTexture = this.pmremGenerator.fromScene(roomEnv, 0.04).texture;
    roomEnv.dispose();
    this.scene.environment = this.envTexture;

    this.camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.05, 40);
    this.camera.position.set(1.18, 1.36, 1.58);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 0.65;
    this.controls.maxDistance = 5.5;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.target.set(0, 0.76, 0.12);
    this.controls.addEventListener('start', () => {
      this.desiredCamPos = null;
      this.desiredCamTarget = null;
    });

    // Iluminación equilibrada para que las teclas blancas destaquen con nitidez
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x161922, 0.5);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 1.3);
    keyLight.position.set(2.2, 3.6, 2.4);
    if (!this.isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 1024;
      keyLight.shadow.mapSize.height = 1024;
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 10;
      const d = 2.45;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.6);
    rimLight.position.set(-2.0, 2.2, -2.2);
    this.scene.add(rimLight);

    // Suelo de estudio y sombra de contacto suave
    const floorGeom = new THREE.CircleGeometry(8, 48);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x07090d,
      roughness: 0.65,
      metalness: 0.14,
    });
    this.floorMesh = new THREE.Mesh(floorGeom, floorMat);
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.position.y = 0;
    this.floorMesh.receiveShadow = true;
    this.scene.add(this.floorMesh);

    this.shadowTexture = createRadialShadowTexture();
    const shadowDiscGeom = new THREE.PlaneGeometry(2.6, 2.8);
    const shadowDiscMat = new THREE.MeshBasicMaterial({
      map: this.shadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.58,
    });
    this.shadowDiscMesh = new THREE.Mesh(shadowDiscGeom, shadowDiscMat);
    this.shadowDiscMesh.rotation.x = -Math.PI / 2;
    this.shadowDiscMesh.position.y = 0.002;
    this.scene.add(this.shadowDiscMesh);

    const tvShadowGeom = new THREE.PlaneGeometry(1.18, 1.05);
    const tvShadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.52,
    });
    this.tvShadowDiscMesh = new THREE.Mesh(tvShadowGeom, tvShadowMat);
    this.tvShadowDiscMesh.rotation.x = -Math.PI / 2;
    this.tvShadowDiscMesh.position.set(-1.42, 0.003, 0.14);
    this.scene.add(this.tvShadowDiscMesh);

    if (cssOverlayContainer) {
      this.cssScene = new THREE.Scene();
      this.cssRenderer = new CSS3DRenderer();
      this.cssRenderer.domElement.style.position = 'absolute';
      this.cssRenderer.domElement.style.inset = '0';
      this.cssRenderer.domElement.style.pointerEvents = 'none';
      this.cssRenderer.domElement.style.userSelect = 'none';
      this.cssRenderer.domElement.style.overflow = 'hidden';
      const camLayer = this.cssRenderer.domElement.querySelector('div > div');
      if (camLayer instanceof HTMLElement) {
        camLayer.style.pointerEvents = 'none';
      }
      cssOverlayContainer.appendChild(this.cssRenderer.domElement);
    }

    // Sistema de notas flotantes luminosas 3D (núcleo incandescente + halo aditivo + destello en tecla)
    this.noteBarGeom = createBeveledNoteGeometry();
    this.flareGeom = new THREE.PlaneGeometry(1, 1);
    this.flareGeom.rotateX(-Math.PI / 2);

    this.leftFallingMat = createLightCoreMaterial(0x38bdf8, 0.0, 0.86);
    this.rightFallingMat = createLightCoreMaterial(0xfbbf24, 0.0, 0.86);
    this.leftActiveMat = createLightCoreMaterial(0x38bdf8, 1.0, 0.98);
    this.rightActiveMat = createLightCoreMaterial(0xfbbf24, 1.0, 0.98);

    this.leftHaloFallingMat = createLightHaloMaterial(0x38bdf8, 0.0);
    this.rightHaloFallingMat = createLightHaloMaterial(0xfbbf24, 0.0);
    this.leftHaloActiveMat = createLightHaloMaterial(0x38bdf8, 1.0);
    this.rightHaloActiveMat = createLightHaloMaterial(0xfbbf24, 1.0);

    this.leftFlareMat = createKeyImpactFlareMaterial(0x38bdf8);
    this.rightFlareMat = createKeyImpactFlareMaterial(0xfbbf24);

    const makeBucket = (
      geom: THREE.BufferGeometry,
      mat: THREE.Material,
      renderOrder: number
    ) => {
      const mesh = new THREE.InstancedMesh(
        geom,
        mat,
        MAX_WATERFALL_BARS_PER_BUCKET
      );
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.renderOrder = renderOrder;
      this.scene.add(mesh);
      return mesh;
    };

    this.leftFallingMesh = makeBucket(this.noteBarGeom, this.leftFallingMat, 2);
    this.rightFallingMesh = makeBucket(this.noteBarGeom, this.rightFallingMat, 2);
    this.leftActiveMesh = makeBucket(this.noteBarGeom, this.leftActiveMat, 2);
    this.rightActiveMesh = makeBucket(this.noteBarGeom, this.rightActiveMat, 2);

    this.leftHaloFallingMesh = makeBucket(this.noteBarGeom, this.leftHaloFallingMat, 3);
    this.rightHaloFallingMesh = makeBucket(this.noteBarGeom, this.rightHaloFallingMat, 3);
    this.leftHaloActiveMesh = makeBucket(this.noteBarGeom, this.leftHaloActiveMat, 3);
    this.rightHaloActiveMesh = makeBucket(this.noteBarGeom, this.rightHaloActiveMat, 3);

    this.leftFlareMesh = makeBucket(this.flareGeom, this.leftFlareMat, 4);
    this.rightFlareMesh = makeBucket(this.flareGeom, this.rightFlareMat, 4);

    // Cargar piano y TV retro integrados inicialmente (cero peticiones 404)
    this.setPianoModel(createBuiltInGrandPiano(), 'classic', true);
    this.setTvModel(createBuiltInFallbackTv(), true);
  }

  public setTvModel(
    processed: ProcessedRetroTv | null,
    ownsModel = false
  ): void {
    if (this.tv === processed) return;
    if (this.tv) {
      this.scene.remove(this.tv.root);
      if (this.ownsTv) {
        this.tv.dispose();
      }
      this.tv = null;
    }
    if (!processed) {
      this.tvShadowDiscMesh.visible = false;
      return;
    }

    this.tv = processed;
    this.ownsTv = ownsModel;
    // Ubicación estética a la izquierda del piano, completamente visible, apoyada en Y=0 y rotada hacia la cámara
    processed.root.position.set(-1.42, 0, 0.14);
    processed.root.rotation.set(0, 0.68, 0);
    processed.root.updateMatrixWorld(true);
    this.scene.add(processed.root);
    this.tvShadowDiscMesh.visible = processed.root.visible;

    if (this.activeVideoTexture) {
      this.applyTextureToTv(this.activeVideoTexture);
    }
  }

  public getTvInfo() {
    return this.tv?.info ?? null;
  }

  public setCssScreenElement(
    element: HTMLElement | null,
    domWidth = 640,
    domHeight = 480
  ): void {
    if (!this.cssScene) return;
    if (this.cssObject) {
      this.cssScene.remove(this.cssObject);
      this.cssObject = null;
    }
    if (!element) return;
    this.cssDomWidth = Math.max(1, domWidth);
    this.cssDomHeight = Math.max(1, domHeight);
    this.cssObject = new CSS3DObject(element);
    // CSS3DObject sobrescribe pointerEvents = 'auto' en su constructor; forzar 'none'
    this.cssObject.element.style.pointerEvents = 'none';
    this.cssObject.element.style.userSelect = 'none';
    this.cssObject.visible = false;
    this.cssScene.add(this.cssObject);
  }

  private applyTextureToTv(texture: THREE.VideoTexture | null): void {
    if (!this.tv) return;
    const surfMat = this.tv.videoSurfaceMaterial;
    if (texture) {
      surfMat.map = texture;
      surfMat.emissiveMap = texture;
      surfMat.color.set(0xffffff);
      surfMat.emissive.set(0xffffff);
      surfMat.emissiveIntensity = 0.9;
      surfMat.roughness = 0.22;
      surfMat.needsUpdate = true;

      if (this.tv.screenAnchor.userData.mat023HasValidUvs) {
        for (const m of this.tv.screenMaterials) {
          m.map = texture;
          m.emissiveMap = texture;
          m.color.set(0xffffff);
          m.emissive.set(0xffffff);
          m.emissiveIntensity = 0.85;
          m.needsUpdate = true;
        }
      }
    } else {
      surfMat.map = null;
      surfMat.emissiveMap = null;
      surfMat.color.set(0x05070c);
      surfMat.emissive.set(0x000000);
      surfMat.emissiveIntensity = 0;
      surfMat.roughness = 0.14;
      surfMat.needsUpdate = true;

      for (const m of this.tv.screenMaterials) {
        m.map = null;
        m.emissiveMap = null;
        m.emissive.set(0x000000);
        m.emissiveIntensity = 0;
        m.needsUpdate = true;
      }
    }
  }

  public setLocalVideoTexture(texture: THREE.VideoTexture | null): void {
    this.activeVideoTexture = texture;
    this.applyTextureToTv(texture);
  }

  public setPianoModel(
    processed: ProcessedGrandPiano,
    cameraPreset?: PianoCameraPresetId,
    ownsModel = false
  ): void {
    if (this.piano === processed) {
      if (cameraPreset) {
        this.applyCameraPresetImmediate(cameraPreset);
      }
      return;
    }
    if (this.piano) {
      this.scene.remove(this.piano.root);
      if (this.ownsPiano) {
        this.piano.dispose();
      }
    }

    this.piano = processed;
    this.ownsPiano = ownsModel;
    this.keyMap.clear();
    for (const k of processed.keys) {
      this.keyMap.set(k.midi, k);
    }

    this.scene.add(processed.root);

    if (cameraPreset) {
      this.applyCameraPresetImmediate(cameraPreset);
    }
  }

  public getPianoInfo() {
    return this.piano?.info ?? null;
  }

  public applyCameraPresetImmediate(preset: PianoCameraPresetId): void {
    if (!this.piano) return;
    const { position, target } = getCameraTargetForPreset(
      preset,
      this.piano.keyboardCenter
    );
    this.camera.position.copy(position);
    this.controls.target.copy(target);
    this.controls.update();
    this.activePreset = preset;
    this.desiredCamPos = null;
    this.desiredCamTarget = null;
  }

  public requestCameraPreset(preset: PianoCameraPresetId): void {
    if (!this.piano || this.activePreset === preset) return;
    this.activePreset = preset;
    const { position, target } = getCameraTargetForPreset(
      preset,
      this.piano.keyboardCenter
    );
    this.desiredCamPos = position;
    this.desiredCamTarget = target;
  }

  public resize(width: number, height: number): void {
    if (this.disposed || width <= 0 || height <= 0) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.setSize(width, height, false);
    this.cssRenderer?.setSize(width, height);
  }

  public resizeForExport(exportWidth: number, exportHeight: number): void {
    if (this.disposed || exportWidth <= 0 || exportHeight <= 0) return;
    this.camera.aspect = exportWidth / exportHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(exportWidth, exportHeight, false);
  }

  public setEnvironmentSettings(settings: RenderSettings): void {
    if (this.disposed || !this.pmremGenerator) return;

    this.renderer.toneMappingExposure = settings.toneMappingExposure ?? 0.85;

    const preset = settings.environmentPreset || 'studio-neutral';
    const customUrl = settings.customEnvironmentUrl || '';
    const envKey = `${preset}:${customUrl}:${settings.showBackground360}:${settings.backgroundBlurriness}:${settings.environmentIntensity}`;

    if (envKey === this.currentEnvKey) {
      const rad = THREE.MathUtils.degToRad(settings.environmentRotation ?? 0);
      this.scene.environmentRotation.y = rad;
      this.scene.backgroundRotation.y = rad;
      this.scene.backgroundBlurriness = settings.backgroundBlurriness ?? 0.1;
      return;
    }

    this.currentEnvKey = envKey;
    const intensity = settings.environmentIntensity ?? 1.0;

    const applyTexture = (texture: THREE.Texture, isHdrOrExr: boolean) => {
      texture.mapping = THREE.EquirectangularReflectionMapping;
      if (isHdrOrExr) {
        texture.colorSpace = THREE.LinearSRGBColorSpace;
      } else {
        texture.colorSpace = THREE.SRGBColorSpace;
      }

      const envMap = this.pmremGenerator!.fromEquirectangular(texture).texture;
      this.scene.environment = envMap;
      this.scene.environmentIntensity = intensity;

      if (settings.showBackground360) {
        this.scene.background = texture;
        this.scene.backgroundBlurriness = settings.backgroundBlurriness ?? 0.1;
      } else {
        const theme = PALETTE_THEMES[settings.palette] || PALETTE_THEMES['amber-noir'];
        this.scene.background = new THREE.Color(theme.bgTop);
      }

      const rad = THREE.MathUtils.degToRad(settings.environmentRotation ?? 0);
      this.scene.environmentRotation.y = rad;
      this.scene.backgroundRotation.y = rad;
    };

    if (preset === 'studio-neutral') {
      const roomEnv = new RoomEnvironment();
      const envMap = this.pmremGenerator.fromScene(roomEnv, 0.04).texture;
      roomEnv.dispose();
      this.scene.environment = envMap;
      this.scene.environmentIntensity = intensity;
      const theme = PALETTE_THEMES[settings.palette] || PALETTE_THEMES['amber-noir'];
      this.scene.background = new THREE.Color(theme.bgTop);
      this.scene.backgroundBlurriness = 0;
      return;
    }

    let url = '';
    let isHdr = false;
    let isExr = false;

    if (preset === 'custom' && customUrl) {
      url = customUrl;
      const type = settings.customEnvironmentType;
      isHdr = type === 'hdr';
      isExr = type === 'exr';
    } else {
      isHdr = true;
      switch (preset) {
        case 'sunset-golden':
          url = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/kiara_1_dawn_1k.hdr';
          break;
        case 'neon-night':
          url = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/lythwood_room_1k.hdr';
          break;
        case 'concert-hall':
          url = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/st_fagans_interior_1k.hdr';
          break;
        case 'clear-sky':
        default:
          url = 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/kloppenheim_06_puresky_1k.hdr';
          break;
      }
    }

    if (isHdr) {
      this.rgbeLoader.load(
        url,
        (texture) => applyTexture(texture, true),
        undefined,
        () => {
          const roomEnv = new RoomEnvironment();
          this.scene.environment = this.pmremGenerator!.fromScene(roomEnv, 0.04).texture;
          roomEnv.dispose();
        }
      );
    } else if (isExr) {
      this.exrLoader.load(
        url,
        (texture) => applyTexture(texture, true),
        undefined,
        () => {}
      );
    } else {
      this.textureLoader.load(
        url,
        (texture) => applyTexture(texture, false),
        undefined,
        () => {}
      );
    }
  }

  public updateAndRender(
    project: ParsedMidiProject | null,
    currentTime: number,
    settings: RenderSettings,
    deltaSeconds: number,
    tvOptions?: ThreeTvRenderOptions
  ): boolean {
    if (this.disposed) return false;

    this.setEnvironmentSettings(settings);

    const theme = PALETTE_THEMES[settings.palette] || PALETTE_THEMES['amber-noir'];
    if (this.scene.background instanceof THREE.Color && settings.environmentPreset === 'studio-neutral') {
      this.scene.background.set(theme.bgTop);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(theme.bgTop);
    }

    // Sincronizar colores e intensidad de luces (Mano Izquierda / Mano Derecha) con el tema activo
    const syncLightPair = (
      mat: THREE.ShaderMaterial,
      hex: string,
      glow: number,
      timeSec: number
    ) => {
      (mat.uniforms.uColor.value as THREE.Color).set(hex);
      mat.uniforms.uIntensity.value = glow;
      if (mat.uniforms.uTime) {
        mat.uniforms.uTime.value = timeSec;
      }
    };

    syncLightPair(this.leftFallingMat, theme.leftHandColor, settings.glowIntensity, currentTime);
    syncLightPair(this.rightFallingMat, theme.rightHandColor, settings.glowIntensity, currentTime);
    syncLightPair(this.leftActiveMat, theme.leftHandColor, settings.glowIntensity, currentTime);
    syncLightPair(this.rightActiveMat, theme.rightHandColor, settings.glowIntensity, currentTime);

    syncLightPair(this.leftHaloFallingMat, theme.leftHandColor, settings.glowIntensity, currentTime);
    syncLightPair(this.rightHaloFallingMat, theme.rightHandColor, settings.glowIntensity, currentTime);
    syncLightPair(this.leftHaloActiveMat, theme.leftHandColor, settings.glowIntensity, currentTime);
    syncLightPair(this.rightHaloActiveMat, theme.rightHandColor, settings.glowIntensity, currentTime);

    (this.leftFlareMat.uniforms.uColor.value as THREE.Color).set(theme.leftHandColor);
    this.leftFlareMat.uniforms.uIntensity.value = settings.glowIntensity;
    (this.rightFlareMat.uniforms.uColor.value as THREE.Color).set(theme.rightHandColor);
    this.rightFlareMat.uniforms.uIntensity.value = settings.glowIntensity;

    const isTourMode = settings.scenario === 'piano-3d-tour';
    let hasActiveMotion = false;
    const dt = Math.min(0.1, Math.max(0.001, deltaSeconds));

    if (isTourMode && this.piano) {
      if (!this.wasTourMode) {
        this.wasTourMode = true;
        this.desiredCamPos = null;
        this.desiredCamTarget = null;
        this.tourPhaseSeconds = currentTime;
      } else if (currentTime > 0.001) {
        this.tourPhaseSeconds = currentTime;
      } else {
        this.tourPhaseSeconds += dt;
      }

      const tourPose = getTourCameraPose(
        this.tourPhaseSeconds,
        this.piano.keyboardCenter
      );
      this.camera.position.copy(tourPose.position);
      this.controls.target.copy(tourPose.target);
      this.controls.enabled = false;
      this.controls.update();
      hasActiveMotion = true;
    } else {
      if (this.wasTourMode) {
        this.wasTourMode = false;
        this.controls.enabled = true;
        this.activePreset = null;
      }

      if (this.activePreset !== settings.cameraPreset3D) {
        this.requestCameraPreset(settings.cameraPreset3D);
      }

      if (this.desiredCamPos && this.desiredCamTarget) {
        const alpha = 1 - Math.exp(-6 * dt);
        this.camera.position.lerp(this.desiredCamPos, alpha);
        this.controls.target.lerp(this.desiredCamTarget, alpha);
        if (
          this.camera.position.distanceTo(this.desiredCamPos) < 0.005 &&
          this.controls.target.distanceTo(this.desiredCamTarget) < 0.005
        ) {
          this.camera.position.copy(this.desiredCamPos);
          this.controls.target.copy(this.desiredCamTarget);
          this.desiredCamPos = null;
          this.desiredCamTarget = null;
        } else {
          hasActiveMotion = true;
        }
      }

      this.controls.update();
    }

    if (this.piano) {
      const modeFlags = getVisualMode3DFlags(settings.visualMode3D);

      // Mostrar / ocultar taburete (chair_mt)
      for (const chairObj of this.piano.chairMeshes) {
        chairObj.visible = settings.showChair;
      }

      // Resetear estados objetivo de las 88 teclas
      for (const key of this.piano.keys) {
        key.targetAngle = 0;
        key.targetEmissive = 0;
      }

      const visibleNotes = project
        ? getVisibleNotesForWindow(
            project.tracks,
            currentTime,
            settings.lookAheadSeconds,
            0.03
          )
        : [];

      let leftFallingCount = 0;
      let rightFallingCount = 0;
      let leftActiveCount = 0;
      let rightActiveCount = 0;
      let leftHaloFallingCount = 0;
      let rightHaloFallingCount = 0;
      let leftHaloActiveCount = 0;
      let rightHaloActiveCount = 0;
      let leftFlareCount = 0;
      let rightFlareCount = 0;

      for (const item of visibleNotes) {
        const key = this.keyMap.get(item.note.midi);
        if (!key) continue;

        const isLeftHand = item.note.midi < 60;

        if (item.isActive) {
          // Pulsar tecla suavemente hacia abajo en +0.06 radianes
          if (modeFlags.animateKeys) {
            key.targetAngle = 0.06;
          }
          // Iluminar emisivo solo en modos 'keys-only' o 'combined'
          if (modeFlags.glowKeys) {
            key.targetEmissive =
              (0.45 + item.note.velocity * 0.7) * settings.glowIntensity;
            key.material.emissive.set(
              isLeftHand ? theme.leftHandColor : theme.rightHandColor
            );
          }
        }

        if (modeFlags.showFloatingNotes) {
          const barTransform = computeWaterfallNoteBarTransform({
            noteTime: item.note.time,
            noteDuration: item.note.duration,
            currentTime,
            lookAheadSeconds: settings.lookAheadSeconds,
            keyPivotX: key.pivotX,
            keyPivotY: key.pivotY,
            keyPivotZ: key.pivotZ,
            keyWidth: key.width,
            keyLength: key.length,
            isBlackKey: key.isBlack,
          });

          if (barTransform) {
            _tmpPos.set(barTransform.x, barTransform.y, barTransform.z);
            _tmpQuat.identity();
            _tmpScale.set(
              barTransform.width,
              barTransform.height,
              barTransform.depth
            );
            _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);

            if (item.isActive) {
              if (isLeftHand) {
                if (leftActiveCount < MAX_WATERFALL_BARS_PER_BUCKET) {
                  this.leftActiveMesh.setMatrixAt(leftActiveCount++, _tmpMat4);
                }
              } else if (rightActiveCount < MAX_WATERFALL_BARS_PER_BUCKET) {
                this.rightActiveMesh.setMatrixAt(rightActiveCount++, _tmpMat4);
              }
            } else if (isLeftHand) {
              if (leftFallingCount < MAX_WATERFALL_BARS_PER_BUCKET) {
                this.leftFallingMesh.setMatrixAt(leftFallingCount++, _tmpMat4);
              }
            } else if (rightFallingCount < MAX_WATERFALL_BARS_PER_BUCKET) {
              this.rightFallingMesh.setMatrixAt(rightFallingCount++, _tmpMat4);
            }

            // Halo volumétrico alrededor de cada haz luminoso
            _tmpScale.set(
              barTransform.width * 1.85,
              barTransform.height * 1.05,
              barTransform.depth * 2.1
            );
            _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);

            if (item.isActive) {
              if (isLeftHand) {
                if (leftHaloActiveCount < MAX_WATERFALL_BARS_PER_BUCKET) {
                  this.leftHaloActiveMesh.setMatrixAt(leftHaloActiveCount++, _tmpMat4);
                }
              } else if (rightHaloActiveCount < MAX_WATERFALL_BARS_PER_BUCKET) {
                this.rightHaloActiveMesh.setMatrixAt(rightHaloActiveCount++, _tmpMat4);
              }

              // Destello radial sobre la tecla al hacer contacto
              _tmpPos.set(
                barTransform.x,
                key.pivotY + (key.isBlack ? 0.011 : 0.009),
                barTransform.z
              );
              const flareDiameter = Math.max(0.042, barTransform.width * 3.4);
              _tmpScale.set(flareDiameter, 1, flareDiameter * 1.35);
              _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
              if (isLeftHand) {
                if (leftFlareCount < MAX_WATERFALL_BARS_PER_BUCKET) {
                  this.leftFlareMesh.setMatrixAt(leftFlareCount++, _tmpMat4);
                }
              } else if (rightFlareCount < MAX_WATERFALL_BARS_PER_BUCKET) {
                this.rightFlareMesh.setMatrixAt(rightFlareCount++, _tmpMat4);
              }
            } else if (isLeftHand) {
              if (leftHaloFallingCount < MAX_WATERFALL_BARS_PER_BUCKET) {
                this.leftHaloFallingMesh.setMatrixAt(leftHaloFallingCount++, _tmpMat4);
              }
            } else if (rightHaloFallingCount < MAX_WATERFALL_BARS_PER_BUCKET) {
              this.rightHaloFallingMesh.setMatrixAt(rightHaloFallingCount++, _tmpMat4);
            }
          }
        }
      }

      const syncBucket = (mesh: THREE.InstancedMesh, count: number) => {
        mesh.count = count;
        mesh.visible = modeFlags.showFloatingNotes && count > 0;
        if (count > 0) {
          mesh.instanceMatrix.needsUpdate = true;
        }
      };

      syncBucket(this.leftFallingMesh, leftFallingCount);
      syncBucket(this.rightFallingMesh, rightFallingCount);
      syncBucket(this.leftActiveMesh, leftActiveCount);
      syncBucket(this.rightActiveMesh, rightActiveCount);
      syncBucket(this.leftHaloFallingMesh, leftHaloFallingCount);
      syncBucket(this.rightHaloFallingMesh, rightHaloFallingCount);
      syncBucket(this.leftHaloActiveMesh, leftHaloActiveCount);
      syncBucket(this.rightHaloActiveMesh, rightHaloActiveCount);
      syncBucket(this.leftFlareMesh, leftFlareCount);
      syncBucket(this.rightFlareMesh, rightFlareCount);

      // Interpolación exponencial suave para cada una de las 88 teclas
      for (const key of this.piano.keys) {
        if (
          Math.abs(key.currentAngle - key.targetAngle) > 0.0005 ||
          Math.abs(key.currentEmissive - key.targetEmissive) > 0.002
        ) {
          key.currentAngle = THREE.MathUtils.damp(
            key.currentAngle,
            key.targetAngle,
            26,
            dt
          );
          key.currentEmissive = THREE.MathUtils.damp(
            key.currentEmissive,
            key.targetEmissive,
            22,
            dt
          );
          key.mesh.rotation.x = key.currentAngle;
          key.material.emissiveIntensity = key.currentEmissive;
          hasActiveMotion = true;
        } else {
          key.currentAngle = key.targetAngle;
          key.currentEmissive = key.targetEmissive;
          key.mesh.rotation.x = key.targetAngle;
          key.material.emissiveIntensity = key.targetEmissive;
        }

        if (key.currentEmissive > 0.005) {
          const tintFactor = Math.min(0.85, key.currentEmissive * 0.9);
          key.material.color
            .copy(key.baseColor)
            .lerp(key.material.emissive, tintFactor);
        } else {
          key.material.color.copy(key.baseColor);
        }
      }
    }

    const showTv = tvOptions?.showTv ?? true;
    const isExporting = tvOptions?.isExporting ?? false;
    const showYouTubeOverlay = tvOptions?.showYouTubeOverlay ?? false;

    if (this.tv) {
      this.tv.root.visible = showTv;
      this.tvShadowDiscMesh.visible = showTv;
      if (this.activeVideoTexture) {
        this.activeVideoTexture.needsUpdate = true;
      }
    } else {
      this.tvShadowDiscMesh.visible = false;
    }

    if (this.cssObject && this.cssScene && this.cssRenderer) {
      let useCutout = false;
      if (showTv && showYouTubeOverlay && !isExporting && this.tv) {
        this.tv.root.updateMatrixWorld(true);
        this.tv.screenAnchor.getWorldPosition(_tvScreenPos);
        this.tv.screenAnchor.getWorldQuaternion(_tvScreenQuat);

        _tvScreenNormal.set(0, 0, 1).applyQuaternion(_tvScreenQuat).normalize();
        _camToScreen.subVectors(this.camera.position, _tvScreenPos);
        const distToScreen = _camToScreen.length();
        if (distToScreen > 1e-4) {
          _camToScreen.divideScalar(distToScreen);
        }
        const facingFront = _tvScreenNormal.dot(_camToScreen) > 0.04;

        if (facingFront) {
          useCutout = true;
          this.cssObject.visible = true;
          this.cssObject.position.copy(_tvScreenPos);
          this.cssObject.quaternion.copy(_tvScreenQuat);
          this.cssObject.scale.set(
            (this.tv.screenWidth * 1.015) / this.cssDomWidth,
            (this.tv.screenHeight * 1.015) / this.cssDomHeight,
            1
          );
        } else {
          this.cssObject.visible = false;
        }
      } else {
        this.cssObject.visible = false;
      }

      if (this.tv) {
        const desiredSurfMat = useCutout
          ? this.tvCutoutMaterial
          : this.tv.videoSurfaceMaterial;
        if (this.tv.videoSurfaceMesh.material !== desiredSurfMat) {
          this.tv.videoSurfaceMesh.material = desiredSurfMat;
        }
      }

      this.cssRenderer.render(this.cssScene, this.camera);
    } else if (this.tv && this.tv.videoSurfaceMesh.material !== this.tv.videoSurfaceMaterial) {
      this.tv.videoSurfaceMesh.material = this.tv.videoSurfaceMaterial;
    }

    this.renderer.render(this.scene, this.camera);
    return hasActiveMotion;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.controls.dispose();
    if (this.piano) {
      this.scene.remove(this.piano.root);
      if (this.ownsPiano) {
        this.piano.dispose();
      }
      this.piano = null;
    }
    if (this.tv) {
      this.scene.remove(this.tv.root);
      if (this.ownsTv) {
        this.tv.dispose();
      }
      this.tv = null;
    }
    if (this.cssObject && this.cssScene) {
      this.cssScene.remove(this.cssObject);
      this.cssObject = null;
    }
    if (this.cssRenderer?.domElement.parentNode) {
      this.cssRenderer.domElement.parentNode.removeChild(
        this.cssRenderer.domElement
      );
    }
    this.floorMesh.geometry.dispose();
    (this.floorMesh.material as THREE.Material).dispose();
    this.shadowDiscMesh.geometry.dispose();
    (this.shadowDiscMesh.material as THREE.Material).dispose();
    this.tvShadowDiscMesh.geometry.dispose();
    (this.tvShadowDiscMesh.material as THREE.Material).dispose();
    this.shadowTexture.dispose();
    this.noteBarGeom.dispose();
    this.flareGeom.dispose();
    this.leftFallingMat.dispose();
    this.rightFallingMat.dispose();
    this.leftActiveMat.dispose();
    this.rightActiveMat.dispose();
    this.leftHaloFallingMat.dispose();
    this.rightHaloFallingMat.dispose();
    this.leftHaloActiveMat.dispose();
    this.rightHaloActiveMat.dispose();
    this.leftFlareMat.dispose();
    this.rightFlareMat.dispose();
    this.tvCutoutMaterial.dispose();
    this.envTexture?.dispose();
    this.renderer.dispose();
  }
}
