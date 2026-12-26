import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  BoxRig,
  buildFoldableBox,
  computeFoldAngles,
  MaterialMode,
} from '../three/boxBuilder';
import { ParsedDieline } from '../utils/dielineParser';

export type CameraPreset = 'iso' | 'top' | 'front' | 'side';

interface Viewport3DProps {
  dieline: ParsedDieline;
  foldProgress: number;
  isPlaying: boolean;
  playDirection: 1 | -1;
  playSpeed: number;
  materialMode: MaterialMode;
  showLines: boolean;
  cameraRequest: { preset: CameraPreset; seq: number };
  onFoldChange: (value: number) => void;
  onPlayToggle: () => void;
  onStopPlaying: () => void;
  onToggleDirection: () => void;
  onCycleSpeed: () => void;
  onSelectCamera: (preset: CameraPreset) => void;
}

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: THREE.Vector3; target: THREE.Vector3; label: string }
> = {
  iso: {
    pos: new THREE.Vector3(6.8, 6.2, 8.8),
    target: new THREE.Vector3(-0.7, 1.15, 0),
    label: 'Iso',
  },
  top: {
    pos: new THREE.Vector3(-0.7, 12.2, 0.25),
    target: new THREE.Vector3(-0.7, 0.2, 0),
    label: 'Top',
  },
  front: {
    pos: new THREE.Vector3(-0.7, 1.8, 9.6),
    target: new THREE.Vector3(-0.7, 1.35, 0),
    label: 'Front',
  },
  side: {
    pos: new THREE.Vector3(9.4, 2.2, 0.4),
    target: new THREE.Vector3(0, 1.35, 0),
    label: 'Side',
  },
};

// Reusable temp vectors outside render loop to avoid GC churn
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.5,
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  dieline,
  foldProgress,
  isPlaying,
  playDirection,
  playSpeed,
  materialMode,
  showLines,
  cameraRequest,
  onFoldChange,
  onPlayToggle,
  onStopPlaying,
  onToggleDirection,
  onCycleSpeed,
  onSelectCamera,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [activePreset, setActivePreset] = useState<CameraPreset>('iso');

  // Refs synced with latest React props so Three.js lifecycle never tears down
  const foldRef = useRef(foldProgress);
  const playingRef = useRef(isPlaying);
  const directionRef = useRef<1 | -1>(playDirection);
  const speedRef = useRef(playSpeed);
  const materialRef = useRef<MaterialMode>(materialMode);
  const showLinesRef = useRef(showLines);
  const onFoldChangeRef = useRef(onFoldChange);
  const onStopPlayingRef = useRef(onStopPlaying);

  const boxRigRef = useRef<BoxRig | null>(null);
  const requestRenderRef = useRef<(() => void) | null>(null);
  const triggerCameraPresetRef = useRef<((preset: CameraPreset) => void) | null>(null);
  const rebuildBoxRef = useRef<((d: ParsedDieline) => void) | null>(null);
  const syncClockRef = useRef<(() => void) | null>(null);
  const captureSnapshotRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    onFoldChangeRef.current = onFoldChange;
  }, [onFoldChange]);

  useEffect(() => {
    onStopPlayingRef.current = onStopPlaying;
  }, [onStopPlaying]);

  useEffect(() => {
    directionRef.current = playDirection;
  }, [playDirection]);

  useEffect(() => {
    speedRef.current = playSpeed;
  }, [playSpeed]);

  useEffect(() => {
    foldRef.current = foldProgress;
    if (!playingRef.current && boxRigRef.current) {
      boxRigRef.current.applyFold(foldProgress);
      requestRenderRef.current?.();
    }
  }, [foldProgress]);

  useEffect(() => {
    const wasPlaying = playingRef.current;
    playingRef.current = isPlaying;
    if (isPlaying) {
      if (!wasPlaying) {
        syncClockRef.current?.();
      }
      requestRenderRef.current?.();
    }
  }, [isPlaying]);

  useEffect(() => {
    materialRef.current = materialMode;
    if (boxRigRef.current) {
      boxRigRef.current.setMaterialMode(materialMode);
      requestRenderRef.current?.();
    }
  }, [materialMode]);

  useEffect(() => {
    showLinesRef.current = showLines;
    if (boxRigRef.current) {
      boxRigRef.current.setShowLines(showLines);
      requestRenderRef.current?.();
    }
  }, [showLines]);

  useEffect(() => {
    if (rebuildBoxRef.current) {
      rebuildBoxRef.current(dieline);
    }
  }, [dieline]);

  useEffect(() => {
    if (cameraRequest.seq > 0 && triggerCameraPresetRef.current) {
      setActivePreset(cameraRequest.preset);
      triggerCameraPresetRef.current(cameraRequest.preset);
    }
  }, [cameraRequest]);

  // One-time Three.js scene initialization
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Detect software WebGL strictly from GPU renderer string (not user agent)
    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) || '');
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    // Gate real-time CSS backdrop-filter blur to hardware GPUs only so software WebGL stays fast
    document.documentElement.dataset.gpu = isSoftwareGl ? 'false' : 'true';

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL is unavailable in this browser environment.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initW = Math.max(1, container.clientWidth);
    const initH = Math.max(1, container.clientHeight);
    renderer.setSize(initW, initH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0c0e10);
    scene.fog = new THREE.Fog(0x0c0e10, 18, 46);

    // Procedural studio environment reflection map on every device
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(38, initW / initH, 0.1, 100);
    camera.position.copy(CAMERA_PRESETS.iso.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(CAMERA_PRESETS.iso.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = true;
    controls.enableZoom = true;
    controls.minDistance = 2.6;
    controls.maxDistance = 28;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.update();

    // Drafting-desk lighting rig: warm tungsten key + soft neutral hemi + brushed-brass rim
    const hemiLight = new THREE.HemisphereLight(0xf5efe6, 0x161918, 0.78);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.35);
    keyLight.position.set(7.5, 11.5, 8.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 32;
    const d = 7.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe6c896, 0.95);
    rimLight.position.set(-8.0, 5.5, -7.5);
    scene.add(rimLight);

    // Matte cutting-mat studio floor shadow receiver
    const floorGeo = new THREE.PlaneGeometry(56, 56);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x101312,
      roughness: 0.92,
      metalness: 0.04,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -0.006;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    // Subtle olive-graphite drafting mat grid
    const gridHelper = new THREE.GridHelper(30, 30, 0x354039, 0x1a201d);
    gridHelper.position.y = -0.002;
    const gridMaterials = Array.isArray(gridHelper.material)
      ? gridHelper.material
      : [gridHelper.material];
    gridMaterials.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.52;
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1;
      m.polygonOffsetUnits = -1;
    });
    scene.add(gridHelper);

    // Soft radial contact shadow beneath carton
    const contactShadowTex = createContactShadowTexture();
    const contactGeo = new THREE.PlaneGeometry(11.5, 9.5);
    const contactMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.74,
    });
    const contactMesh = new THREE.Mesh(contactGeo, contactMat);
    contactMesh.rotation.x = -Math.PI / 2;
    contactMesh.position.y = -0.001;
    scene.add(contactMesh);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();

    // Animation / render scheduling state
    let disposed = false;
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let inRenderFrame = false;
    let cameraResetting = false;
    let lastTimestamp = performance.now();
    let lastUiEmit = 0;

    syncClockRef.current = () => {
      lastTimestamp = performance.now();
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (gl && typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl.deleteSync(sync);
            return;
          }
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    };

    const renderFrame = (now: number) => {
      if (disposed) return;

      const delta = Math.min(0.05, Math.max(0.001, (now - lastTimestamp) / 1000));
      lastTimestamp = now;

      let needsMoreFrames = false;

      // Advance fold or unfold animation cleanly with variable speed
      if (playingRef.current && boxRigRef.current) {
        const step = delta * 0.21 * speedRef.current * directionRef.current;
        const nextFold = foldRef.current + step;
        if (nextFold >= 1) {
          foldRef.current = 1;
          playingRef.current = false;
          boxRigRef.current.applyFold(1);
          onFoldChangeRef.current(1);
          onStopPlayingRef.current();
        } else if (nextFold <= 0) {
          foldRef.current = 0;
          playingRef.current = false;
          boxRigRef.current.applyFold(0);
          onFoldChangeRef.current(0);
          onStopPlayingRef.current();
        } else {
          foldRef.current = nextFold;
          boxRigRef.current.applyFold(nextFold);
          if (now - lastUiEmit > 32) {
            lastUiEmit = now;
            onFoldChangeRef.current(nextFold);
          }
          needsMoreFrames = true;
        }
      }

      // Smooth damped camera preset transition
      if (cameraResetting) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 7.5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 7.5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 7.5, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLookAt.x, 7.5, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLookAt.y, 7.5, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLookAt.z, 7.5, delta);

        const posDist = camera.position.distanceTo(_targetCamPos);
        const tgtDist = controls.target.distanceTo(_targetLookAt);
        if (posDist < 0.015 && tgtDist < 0.015) {
          camera.position.copy(_targetCamPos);
          controls.target.copy(_targetLookAt);
          cameraResetting = false;
        } else {
          needsMoreFrames = true;
        }
      }

      inRenderFrame = true;
      const moved = controls.update();
      inRenderFrame = false;
      if (moved && !isSoftwareGl) {
        needsMoreFrames = true;
      }

      // Scale contact shadow footprint subtly as carton closes
      const p = foldRef.current;
      const sx = THREE.MathUtils.lerp(1.05, 0.44, Math.min(1, p / 0.85));
      const sz = THREE.MathUtils.lerp(0.88, 0.36, Math.min(1, p / 0.92));
      contactMesh.scale.set(sx, sz, 1);

      renderer.render(scene, camera);

      const done = () => {
        renderBusy = false;
        if (!disposed && (renderDirty || needsMoreFrames || playingRef.current)) {
          requestRender();
        }
      };

      if (isSoftwareGl) {
        afterDraw(done);
      } else {
        done();
      }
    };

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      renderDirty = false;
      frameId = requestAnimationFrame(renderFrame);
    }

    requestRenderRef.current = requestRender;

    const onControlStart = () => {
      cameraResetting = false;
    };
    const onControlChange = () => {
      if (!inRenderFrame) {
        requestRender();
      }
    };
    controls.addEventListener('start', onControlStart);
    controls.addEventListener('change', onControlChange);

    triggerCameraPresetRef.current = (preset: CameraPreset) => {
      const target = CAMERA_PRESETS[preset] || CAMERA_PRESETS.iso;
      _targetCamPos.copy(target.pos);
      _targetLookAt.copy(target.target);
      cameraResetting = true;
      lastTimestamp = performance.now();
      requestRender();
    };

    captureSnapshotRef.current = () => {
      // Synchronous render immediately prior to toDataURL since drawing buffer clears after present
      renderer.render(scene, camera);
      try {
        const dataUrl = renderer.domElement.toDataURL('image/png');
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = `dieline3d-proof-${Math.round(foldRef.current * 100)}pct.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      } catch {
        // Ignore export failures silently in restricted contexts
      }
    };

    const rebuildBox = (nextDieline: ParsedDieline) => {
      if (boxRigRef.current) {
        scene.remove(boxRigRef.current.root);
        boxRigRef.current.dispose();
        boxRigRef.current = null;
      }
      const rig = buildFoldableBox(nextDieline, maxAnisotropy);
      rig.setMaterialMode(materialRef.current);
      rig.setShowLines(showLinesRef.current);
      rig.applyFold(foldRef.current);
      scene.add(rig.root);
      boxRigRef.current = rig;
      requestRender();
    };

    rebuildBoxRef.current = rebuildBox;
    rebuildBox(dieline);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const handleResize = () => {
      if (!container || disposed) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      if (boxRigRef.current) {
        scene.remove(boxRigRef.current.root);
        boxRigRef.current.dispose();
        boxRigRef.current = null;
      }

      floorGeo.dispose();
      floorMat.dispose();
      contactGeo.dispose();
      contactMat.dispose();
      contactShadowTex.dispose();
      gridHelper.geometry.dispose();
      gridMaterials.forEach((m) => m.dispose());
      envTarget.dispose();

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }

      requestRenderRef.current = null;
      rebuildBoxRef.current = null;
      triggerCameraPresetRef.current = null;
      syncClockRef.current = null;
      captureSnapshotRef.current = null;
    };
    // Intentionally run once on mount; subsequent updates flow through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const angles = computeFoldAngles(foldProgress);
  const pct = Math.round(foldProgress * 100);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0c0e10] select-none">
      {/* Isolated WebGL canvas mount point */}
      <div ref={mountRef} className="h-full w-full" />

      {/* Subtle die-press optical crop marks framing the right working canvas */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-10 hidden lg:block">
        <span className="absolute right-5 bottom-12 h-3 w-[1px] bg-[#f5f2eb]/15" />
        <span className="absolute right-5 bottom-12 h-[1px] w-3 bg-[#f5f2eb]/15" />
        <span className="absolute top-16 right-5 h-3 w-[1px] bg-[#f5f2eb]/15" />
        <span className="absolute top-16 right-5 h-[1px] w-3 bg-[#f5f2eb]/15" />
      </div>

      {/* WebGL unavailable or lost fallback */}
      {(webglError || contextLost) && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0c0e10] p-6">
          <div className="liquid-glass-elevated max-w-sm rounded-2xl p-6 text-center">
            <h2 className="text-sm font-semibold text-[#f5f2eb]">
              {webglError ? '3D Viewport Unavailable' : 'Graphics Context Interrupted'}
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-[#c9c3b8]">
              {webglError ?? 'Attempting to restore the WebGL rendering context.'}
            </p>
          </div>
        </div>
      )}

      {/* Smoked Acetate top-left stage readout */}
      <div className="pointer-events-none absolute top-4 left-16 z-10 md:left-[372px]">
        <div className="liquid-glass rounded-2xl px-3.5 py-2">
          <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-[#f5f2eb]">
            <span className="font-semibold text-[#f4bd62]">0{angles.stageIndex}</span>
            <span aria-hidden="true" className="text-white/25">
              /
            </span>
            <span>{angles.stageLabel}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-3 font-mono text-[10px] tabular-nums text-[#c9c3b8]/80">
            <span>Side {angles.sideDeg.toFixed(0)}°</span>
            <span>Back {angles.backDeg.toFixed(0)}°</span>
            <span>Lid {angles.lidDeg.toFixed(0)}°</span>
            <span>Tuck {angles.tuckDeg.toFixed(0)}°</span>
          </div>
        </div>
      </div>

      {/* Top-right CAD camera presets, PNG proof snapshot & Reset strip */}
      <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
        <div className="liquid-glass-well hidden items-center gap-0.5 rounded-full p-1 sm:flex">
          {(['iso', 'top', 'front', 'side'] as CameraPreset[]).map((preset) => {
            const active = activePreset === preset;
            return (
              <button
                key={preset}
                type="button"
                onClick={() => onSelectCamera(preset)}
                className={`cursor-pointer rounded-full px-2.5 py-1 text-[11px] font-medium transition-all whitespace-nowrap ${
                  active
                    ? 'liquid-glass-tab-active text-[#fffaf0]'
                    : 'text-[#c9c3b8]/80 hover:text-white'
                }`}
              >
                {CAMERA_PRESETS[preset].label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => captureSnapshotRef.current?.()}
          className="liquid-glass-btn flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#f5f2eb] focus-visible:outline-2 focus-visible:outline-amber-300"
          title="Export PNG snapshot"
          aria-label="Export PNG snapshot"
        >
          <Camera className="h-3.5 w-3.5 text-[#f4bd62]" />
        </button>

        <button
          type="button"
          onClick={() => onSelectCamera('iso')}
          className="liquid-glass-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-2 text-xs font-medium text-[#f5f2eb] focus-visible:outline-2 focus-visible:outline-amber-300 whitespace-nowrap shrink-0"
          title="Reset view"
        >
          <RotateCcw className="h-3.5 w-3.5 text-[#f4bd62]" />
          <span className="hidden sm:inline">Reset View</span>
        </button>
      </div>

      {/* Floating Smoked Acetate Bottom Fold Dock */}
      <div className="absolute bottom-5 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center md:left-[calc(50%+176px)]">
        <button
          type="button"
          onClick={() => setHudCollapsed((c) => !c)}
          className="liquid-glass-btn mb-2 flex cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-[10px] font-medium text-[#c9c3b8] hover:text-white whitespace-nowrap"
        >
          {hudCollapsed ? (
            <>
              <ChevronUp className="h-3 w-3 text-[#f4bd62]" /> Show Fold Controls
            </>
          ) : (
            <>
              <ChevronDown className="h-3 w-3 text-[#f4bd62]" /> Hide Controls
            </>
          )}
        </button>

        {!hudCollapsed && (
          <div className="liquid-glass-elevated flex w-[min(640px,calc(100vw-32px))] min-w-[280px] items-center gap-3.5 rounded-3xl px-4 py-3.5 sm:px-5 md:w-[min(640px,calc(100vw-404px))]">
            {/* Machined Brass Liquid Orb Play / Pause Button */}
            <button
              type="button"
              onClick={onPlayToggle}
              className="liquid-orb flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#1b1104] focus-visible:outline-2 focus-visible:outline-amber-300"
              aria-label={isPlaying ? 'Pause folding animation' : 'Play folding animation'}
              title={
                isPlaying
                  ? 'Pause'
                  : playDirection === -1
                    ? 'Unfold carton'
                    : 'Fold carton'
              }
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px] fill-current" />
              )}
            </button>

            {/* Direction & Speed utility cluster */}
            <div className="hidden shrink-0 flex-col gap-1 sm:flex">
              <button
                type="button"
                onClick={onToggleDirection}
                className="flex cursor-pointer items-center justify-center gap-1 rounded-full border border-white/12 bg-black/30 px-2.5 py-0.5 font-mono text-[10px] text-[#f5f2eb] transition-colors hover:border-[#f4bd62]/50 whitespace-nowrap"
                title="Toggle fold / unfold direction"
              >
                {playDirection === 1 ? (
                  <>
                    <ArrowRight className="h-2.5 w-2.5 text-[#f4bd62]" /> Fold
                  </>
                ) : (
                  <>
                    <ArrowLeft className="h-2.5 w-2.5 text-[#f4bd62]" /> Unfold
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={onCycleSpeed}
                className="cursor-pointer rounded-full border border-white/12 bg-black/30 px-2.5 py-0.5 font-mono text-[10px] tabular-nums text-[#c9c3b8] transition-colors hover:border-[#f4bd62]/50 hover:text-white whitespace-nowrap"
                title="Cycle animation speed"
              >
                {playSpeed}×
              </button>
            </div>

            {/* Scrubber Slider + Stage Markers */}
            <div className="flex flex-1 flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-[#f5f2eb]">Fold Progress</span>
                <span className="font-mono font-semibold tabular-nums text-white">
                  {pct}%{' '}
                  <span className="font-normal text-[#f4bd62]/85">
                    {pct === 0 ? 'Flat' : pct === 100 ? 'Sealed' : playDirection === 1 ? 'Folding' : 'Unfolding'}
                  </span>
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={1000}
                step={1}
                value={Math.round(foldProgress * 1000)}
                style={{ '--fill': `${(foldProgress * 100).toFixed(1)}%` } as React.CSSProperties}
                onChange={(e) => {
                  const val = Number(e.target.value) / 1000;
                  if (isPlaying) onStopPlaying();
                  onFoldChange(val);
                }}
                aria-label="Fold progress slider"
                className="cad-slider w-full"
              />

              {/* Quick clickable stage ticks */}
              <div className="flex items-center justify-between font-mono text-[10px] tabular-nums text-[#8f897e]">
                {[
                  { label: '0% Flat', value: 0 },
                  { label: '35% Sides', value: 0.35 },
                  { label: '70% Body', value: 0.7 },
                  { label: '100% Sealed', value: 1 },
                ].map((tick) => {
                  const isActive = Math.abs(foldProgress - tick.value) < 0.04;
                  return (
                    <button
                      key={tick.label}
                      type="button"
                      onClick={() => {
                        if (isPlaying) onStopPlaying();
                        onFoldChange(tick.value);
                      }}
                      className={`cursor-pointer transition-colors hover:text-white whitespace-nowrap ${
                        isActive ? 'font-semibold text-[#f4bd62]' : 'text-[#c9c3b8]/70'
                      }`}
                    >
                      {tick.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
