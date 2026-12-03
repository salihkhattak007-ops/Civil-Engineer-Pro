import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  BookmarkPlus,
  Box,
  Camera,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Grid,
  Layers,
  RotateCcw,
  RotateCw,
  Ruler,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { CommandButton, StatusPill } from '../../components/ui/TechnicalPrimitives';
import {
  compute3DPointMeasurement,
  type Studio3DAssemblyStats,
  type Studio3DCameraPresetId,
  type Studio3DLightingId,
  type Studio3DMeasurement,
  type Studio3DPartMeta,
  type Studio3DPoint,
  type Studio3DPresetId,
} from '../../engineering/studio3dMath';
import { hasPermission } from '../../security/rbac';
import { useAppState } from '../../state/AppStateContext';
import type { StudioSceneRecord } from '../../types/domain';
import { createStudio3DTexturePack } from './studio3dTextures';
import {
  buildEngineeringAssembly,
  LIGHTING_PRESETS,
  type BuiltAssembly,
} from './studio3dScene';

type DockTabId = 'section' | 'lighting' | 'inspect';

interface ScenePresetMeta {
  label: string;
  shortLabel: string;
  summary: string;
}

const SCENE_PRESETS: Record<Studio3DPresetId, ScenePresetMeta> = {
  frame: {
    label: '6-Storey RCC & Composite Steel Frame',
    shortLabel: 'RCC Frame',
    summary: 'Drilled pile grid, mat plinth, shear core, curtain-wall glass & post-tensioned slabs',
  },
  bridge: {
    label: 'Highway Viaduct Pier & Hollow PSC Box Girder',
    shortLabel: 'Flyover Pier',
    summary: 'Pile cap, flared piers, tapered hammerhead, hollow box girder, asphalt deck & NJ barriers',
  },
  topo: {
    label: 'Cantilever Retaining Wall & Cut/Fill Pad',
    shortLabel: 'Grading Pad',
    summary: 'Battered cut slope, shear-key footing, tapered stem, buttress ribs & subdrain pipe',
  },
  truss: {
    label: 'Long-Span Steel Pratt Truss Footbridge',
    shortLabel: 'Steel Truss',
    summary: 'RCC abutments, pinned bearings, composite deck, Pratt web chords & glazed skylight',
  },
};

const CAMERA_VIEWS: Record<
  Studio3DCameraPresetId,
  { pos: [number, number, number]; target: [number, number, number]; label: string }
> = {
  iso: { pos: [15.5, 11.5, 15.5], target: [0, 3.6, 0], label: 'Isometric' },
  plan: { pos: [0.01, 22, 0.01], target: [0, 2.5, 0], label: 'Plan Top' },
  front: { pos: [0, 5.5, 19.5], target: [0, 3.8, 0], label: 'Front Elev' },
  side: { pos: [19.5, 5.5, 0], target: [0, 3.8, 0], label: 'Side Elev' },
  low: { pos: [11.5, 2.3, 12.5], target: [0, 4.2, 0], label: 'Pedestrian' },
};

// Pre-allocated scratch helpers outside render loop (zero GC churn)
const _mouseVec = new THREE.Vector2();
const _hitColorHighlight = new THREE.Color(0x00b4d8);
const _hitColorReset = new THREE.Color(0x000000);

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export function Studio3DWorkspace() {
  const {
    snapshot,
    activeUser,
    activeProject,
    createStudioScene,
    deleteStudioScene,
    createDocument,
  } = useAppState();

  const canvasMountRef = useRef<HTMLDivElement | null>(null);

  const [scenePreset, setScenePreset] = useState<Studio3DPresetId>('frame');
  const [activeCameraPreset, setActiveCameraPreset] = useState<Studio3DCameraPresetId>('iso');
  const [wireframe, setWireframe] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [sectionY, setSectionY] = useState(13);
  const [lightingId, setLightingId] = useState<Studio3DLightingId>('studio');
  const [sunAzimuthDeg, setSunAzimuthDeg] = useState(42);
  const [turntable, setTurntable] = useState(false);
  const [dockTab, setDockTab] = useState<DockTabId>('section');
  const [hudCollapsed, setHudCollapsed] = useState(false);

  const [measure3DMode, setMeasure3DMode] = useState(false);
  const [measurePoints, setMeasurePoints] = useState<Studio3DPoint[]>([]);
  const [measurement3D, setMeasurement3D] = useState<Studio3DMeasurement | null>(null);

  const [selectedPart, setSelectedPart] = useState<Studio3DPartMeta | null>(null);
  const [isolatedPartId, setIsolatedPartId] = useState<string | null>(null);
  const [assemblyStats, setAssemblyStats] = useState<Studio3DAssemblyStats>({
    partCount: 0,
    concreteVolumeM3: 0,
    steelMassTonnes: 0,
    totalEstimatedMassTonnes: 0,
  });

  const [webglError, setWebglError] = useState<string | null>(null);
  const [rendererMode, setRendererMode] = useState<string>('Initializing WebGL');

  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [saveBarOpen, setSaveBarOpen] = useState(false);
  const [sceneTitleInput, setSceneTitleInput] = useState('');
  const [savingScene, setSavingScene] = useState(false);
  const [uploadingSnapshot, setUploadingSnapshot] = useState(false);
  const [studioStatus, setStudioStatus] = useState<{
    tone: 'ok' | 'warn' | 'err';
    text: string;
  } | null>(null);

  // Mutable ref mirrors so Three.js event callbacks never trigger canvas teardown
  const measureModeRef = useRef(measure3DMode);
  const turntableRef = useRef(turntable);

  useEffect(() => {
    measureModeRef.current = measure3DMode;
    turntableRef.current = turntable;
  }, [measure3DMode, turntable]);

  const pendingRestoreRef = useRef<StudioSceneRecord | null>(null);

  const controlsApiRef = useRef<{
    setCameraPreset: (preset: Studio3DCameraPresetId) => void;
    rebuildAssembly: (preset: Studio3DPresetId, wireframeMode: boolean) => void;
    setTargets: (explode: number, clipY: number, gridVisible: boolean) => void;
    setLighting: (id: Studio3DLightingId, azimuthDeg: number) => void;
    setIsolation: (partId: string | null) => void;
    clearSelectedPart: () => void;
    setMeasurementMarkers: (pts: Studio3DPoint[]) => void;
    setTurntable: (enabled: boolean) => void;
    exportPngSnapshot: (presetName: string) => void;
    capturePngFile: (filenameBase: string) => Promise<File | null>;
  } | null>(null);

  // Keyboard shortcut: H to toggle cinema/zen HUD collapse
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'h' || e.key === 'H') {
        setHudCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const container = canvasMountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      setWebglError(
        err instanceof Error ? err.message : 'WebGL context is unavailable in this browser.'
      );
      return;
    }

    setRendererMode(
      isSoftwareGl ? 'Software WebGL · 1x DPR' : 'Hardware WebGL · Adaptive DPR'
    );

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || 800, container.clientHeight || 580);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.localClippingEnabled = true;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const textures = createStudio3DTexturePack(
      isSoftwareGl ? 1 : renderer.capabilities.getMaxAnisotropy()
    );

    const scene = new THREE.Scene();
    const initialLightCfg = LIGHTING_PRESETS.studio;
    scene.background = new THREE.Color(initialLightCfg.bgHex);
    scene.fog = new THREE.FogExp2(initialLightCfg.fogHex, initialLightCfg.fogDensity);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();

    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || 800) / Math.max(1, container.clientHeight || 580),
      0.1,
      220
    );
    camera.position.set(...CAMERA_VIEWS.iso.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 4;
    controls.maxDistance = 48;
    controls.autoRotate = false;
    controls.autoRotateSpeed = 1.25;
    controls.target.set(...CAMERA_VIEWS.iso.target);
    controls.update();

    // 3-Point Warm/Cool Studio & Solar Rig
    const hemiLight = new THREE.HemisphereLight(
      initialLightCfg.skyHex,
      initialLightCfg.groundHex,
      initialLightCfg.hemiIntensity
    );
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(initialLightCfg.keyHex, initialLightCfg.keyIntensity);
    keyLight.position.set(14, 22, 12);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 55;
    keyLight.shadow.camera.left = -14;
    keyLight.shadow.camera.right = 14;
    keyLight.shadow.camera.top = 14;
    keyLight.shadow.camera.bottom = -14;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(initialLightCfg.rimHex, initialLightCfg.rimIntensity);
    rimLight.position.set(-14, 9, -12);
    scene.add(rimLight);

    // Ground Grid + Soft Radial Contact Shadow Plane (prevents floating appearance)
    const gridHelper = new THREE.GridHelper(28, 28, 0x00b4d8, 0x1e2d48);
    const gridMat = gridHelper.material as THREE.Material;
    gridMat.polygonOffset = true;
    gridMat.polygonOffsetFactor = -1;
    gridMat.polygonOffsetUnits = -1;
    scene.add(gridHelper);

    const shadowPlaneGeo = new THREE.PlaneGeometry(24, 24);
    shadowPlaneGeo.rotateX(-Math.PI / 2);
    const shadowPlaneMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    const contactShadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    contactShadowPlane.position.set(0, 0.015, 0);
    scene.add(contactShadowPlane);

    // Live Horizontal Section Cut Indicator Frame
    const cutGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-7.2, 0, -7.2),
      new THREE.Vector3(7.2, 0, -7.2),
      new THREE.Vector3(7.2, 0, 7.2),
      new THREE.Vector3(-7.2, 0, 7.2),
    ]);
    const cutMat = new THREE.LineBasicMaterial({
      color: 0x00b4d8,
      transparent: true,
      opacity: 0.85,
    });
    const sectionCutLoop = new THREE.LineLoop(cutGeo, cutMat);
    sectionCutLoop.visible = false;
    scene.add(sectionCutLoop);

    // 3D Measurement Gizmo Group (Endpoint Spheres + 3D Dimension Beam)
    const measureGroup = new THREE.Group();
    const markerGeo = new THREE.SphereGeometry(0.18, 16, 16);
    const markerMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e, depthTest: false });
    const markerA = new THREE.Mesh(markerGeo, markerMat);
    const markerB = new THREE.Mesh(markerGeo, markerMat);
    markerA.renderOrder = 22;
    markerB.renderOrder = 22;
    markerA.visible = false;
    markerB.visible = false;

    const lineGeo = new THREE.CylinderGeometry(0.045, 0.045, 1, 10);
    const lineMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      depthTest: false,
      transparent: true,
      opacity: 0.96,
    });
    const measureBeam = new THREE.Mesh(lineGeo, lineMat);
    measureBeam.renderOrder = 21;
    measureBeam.visible = false;
    measureGroup.add(markerA, markerB, measureBeam);
    scene.add(measureGroup);

    // Horizontal Clip Plane
    const clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 13);
    renderer.clippingPlanes = [clipPlane];

    // Current Structural Assembly
    let currentAssembly: BuiltAssembly = buildEngineeringAssembly('frame', textures, {
      wireframe: false,
      isSoftwareGl,
    });
    scene.add(currentAssembly.root);
    setAssemblyStats(currentAssembly.stats);

    // Highlighted mesh state (cloned emissive material so shared materials aren't tainted)
    let highlightedMesh: THREE.Mesh | null = null;
    let highlightedOriginalMat: THREE.Material | THREE.Material[] | null = null;
    let highlightCloneMat: THREE.MeshStandardMaterial | null = null;

    const clearHighlight = () => {
      if (highlightedMesh && highlightedOriginalMat) {
        highlightedMesh.material = highlightedOriginalMat;
      }
      if (highlightCloneMat) {
        highlightCloneMat.dispose();
        highlightCloneMat = null;
      }
      highlightedMesh = null;
      highlightedOriginalMat = null;
    };

    const highlightMesh = (mesh: THREE.Mesh) => {
      clearHighlight();
      const origMat = mesh.material;
      if (Array.isArray(origMat)) return;
      highlightedMesh = mesh;
      highlightedOriginalMat = origMat;
      const cloned = (origMat as THREE.MeshStandardMaterial).clone();
      cloned.emissive.copy(_hitColorHighlight);
      cloned.emissiveIntensity = 0.42;
      highlightCloneMat = cloned;
      mesh.material = cloned;
    };

    const disposeBuiltAssembly = (asm: BuiltAssembly) => {
      clearHighlight();
      asm.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
        }
      });
      asm.materials.forEach((m) => m.dispose());
    };

    // Smooth Transitions & Render-on-Demand Pacing (Software WebGL Safe)
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    let cameraTransitionActive = false;
    const goalPos = new THREE.Vector3(...CAMERA_VIEWS.iso.pos);
    const goalTarget = new THREE.Vector3(...CAMERA_VIEWS.iso.target);

    let currentExplode = 0;
    let targetExplode = 0;
    let lastTickMs = performance.now();

    function applyExplodePositions(explodeVal: number) {
      currentAssembly.root.traverse((obj) => {
        if (typeof obj.userData.baseY === 'number') {
          obj.position.y =
            obj.userData.baseY + (Number(obj.userData.explodeWeight) || 0) * explodeVal;
        }
      });
    }

    function afterDraw(cb: () => void) {
      if (disposed) return;
      try {
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (gl && typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          let polls = 0;
          const poll = () => {
            if (disposed) return;
            polls += 1;
            const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
            if (state === gl.UNSIGNALED && polls < 16) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              frameId = window.setTimeout(cb, 80);
            }
          };
          frameId = window.setTimeout(poll, 5);
          return;
        }
      } catch {
        // Fallback if WebGL1 context lacks fenceSync
      }
      frameId = window.setTimeout(cb, 80);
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
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.004, (now - lastTickMs) / 1000));
        lastTickMs = now;

        let needsFollowUp = false;

        if (cameraTransitionActive) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, goalPos.x, 7.5, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, goalPos.y, 7.5, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, goalPos.z, 7.5, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, goalTarget.x, 7.5, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, goalTarget.y, 7.5, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, goalTarget.z, 7.5, dt);

          if (
            camera.position.distanceTo(goalPos) < 0.04 &&
            controls.target.distanceTo(goalTarget) < 0.04
          ) {
            camera.position.copy(goalPos);
            controls.target.copy(goalTarget);
            cameraTransitionActive = false;
          } else {
            needsFollowUp = true;
          }
        }

        if (Math.abs(currentExplode - targetExplode) > 0.003) {
          currentExplode = THREE.MathUtils.damp(currentExplode, targetExplode, 9, dt);
          applyExplodePositions(currentExplode);
          needsFollowUp = true;
        } else if (currentExplode !== targetExplode) {
          currentExplode = targetExplode;
          applyExplodePositions(currentExplode);
        }

        if (turntableRef.current && !isSoftwareGl) {
          needsFollowUp = true;
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsFollowUp) {
            requestRender();
          }
        };

        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    }

    const onControlsStart = () => {
      cameraTransitionActive = false;
    };
    const onControlsChange = () => requestRender();
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('change', onControlsChange);

    // Pre-compile shaders on hardware GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycaster for 3D Part Inspection & 3D Point-to-Point Measurement
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    let pointerDownPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const distMoved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (distMoved > 5) return; // Ignore orbit/pan drags

      const rect = renderer.domElement.getBoundingClientRect();
      _mouseVec.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _mouseVec.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(_mouseVec, camera);
      const hits = raycaster.intersectObjects(currentAssembly.selectableMeshes, false);

      // Filter hits respecting visibility and horizontal section clip plane
      const visibleHit = hits.find(
        (h) => h.object.visible && h.point.y <= clipPlane.constant + 0.02
      );

      if (!visibleHit) {
        if (!measureModeRef.current) {
          clearHighlight();
          setSelectedPart(null);
          requestRender();
        }
        return;
      }

      if (measureModeRef.current) {
        const pt: Studio3DPoint = {
          x: Number(visibleHit.point.x.toFixed(3)),
          y: Number(visibleHit.point.y.toFixed(3)),
          z: Number(visibleHit.point.z.toFixed(3)),
        };
        setMeasurePoints((prev) => {
          const next = prev.length >= 2 ? [pt] : [...prev, pt];
          if (next.length === 2) {
            setMeasurement3D(compute3DPointMeasurement(next[0], next[1]));
          } else {
            setMeasurement3D(null);
          }
          return next;
        });
        setDockTab('inspect');
        return;
      }

      const hitMesh = visibleHit.object as THREE.Mesh;
      const meta = hitMesh.userData.partMeta as Studio3DPartMeta | undefined;
      if (meta) {
        highlightMesh(hitMesh);
        setSelectedPart(meta);
        setDockTab('inspect');
        requestRender();
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    controlsApiRef.current = {
      setCameraPreset: (preset) => {
        const view = CAMERA_VIEWS[preset];
        goalPos.set(...view.pos);
        goalTarget.set(...view.target);
        cameraTransitionActive = true;
        requestRender();
      },
      rebuildAssembly: (preset, wireframeMode) => {
        scene.remove(currentAssembly.root);
        disposeBuiltAssembly(currentAssembly);
        currentAssembly = buildEngineeringAssembly(preset, textures, {
          wireframe: wireframeMode,
          isSoftwareGl,
        });
        scene.add(currentAssembly.root);
        setAssemblyStats(currentAssembly.stats);
        setSelectedPart(null);
        setIsolatedPartId(null);
        applyExplodePositions(currentExplode);
        requestRender();
      },
      setTargets: (explode, clipY, gridVisible) => {
        targetExplode = explode;
        clipPlane.constant = clipY;
        gridHelper.visible = gridVisible;
        if (clipY < 12.6) {
          sectionCutLoop.position.y = clipY;
          sectionCutLoop.visible = true;
        } else {
          sectionCutLoop.visible = false;
        }
        requestRender();
      },
      setLighting: (id, azimuthDeg) => {
        const cfg = LIGHTING_PRESETS[id];
        (scene.background as THREE.Color).setHex(cfg.bgHex);
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.setHex(cfg.fogHex);
          scene.fog.density = cfg.fogDensity;
        }
        hemiLight.color.setHex(cfg.skyHex);
        hemiLight.groundColor.setHex(cfg.groundHex);
        hemiLight.intensity = cfg.hemiIntensity;

        keyLight.color.setHex(cfg.keyHex);
        keyLight.intensity = cfg.keyIntensity;

        const azRad = THREE.MathUtils.degToRad(azimuthDeg);
        const elRad = THREE.MathUtils.degToRad(cfg.keyElevationDeg);
        const radius = 26;
        keyLight.position.set(
          Math.cos(elRad) * Math.cos(azRad) * radius,
          Math.sin(elRad) * radius,
          Math.cos(elRad) * Math.sin(azRad) * radius
        );

        rimLight.color.setHex(cfg.rimHex);
        rimLight.intensity = cfg.rimIntensity;
        requestRender();
      },
      setIsolation: (partId) => {
        currentAssembly.selectableMeshes.forEach((mesh) => {
          const meta = mesh.userData.partMeta as Studio3DPartMeta | undefined;
          mesh.visible = !partId || meta?.id === partId;
        });
        requestRender();
      },
      clearSelectedPart: () => {
        clearHighlight();
        setSelectedPart(null);
        setIsolatedPartId(null);
        currentAssembly.selectableMeshes.forEach((mesh) => {
          mesh.visible = true;
        });
        requestRender();
      },
      setMeasurementMarkers: (pts) => {
        if (pts.length >= 1) {
          markerA.position.set(pts[0].x, pts[0].y, pts[0].z);
          markerA.visible = true;
        } else {
          markerA.visible = false;
        }
        if (pts.length >= 2) {
          markerB.position.set(pts[1].x, pts[1].y, pts[1].z);
          markerB.visible = true;
          const vA = new THREE.Vector3(pts[0].x, pts[0].y, pts[0].z);
          const vB = new THREE.Vector3(pts[1].x, pts[1].y, pts[1].z);
          const delta = new THREE.Vector3().subVectors(vB, vA);
          const len = delta.length();
          measureBeam.position.copy(vA).addScaledVector(delta, 0.5);
          measureBeam.scale.set(1, Math.max(0.01, len), 1);
          if (len > 1e-4) {
            measureBeam.quaternion.setFromUnitVectors(
              new THREE.Vector3(0, 1, 0),
              delta.clone().normalize()
            );
          }
          measureBeam.visible = true;
        } else {
          markerB.visible = false;
          measureBeam.visible = false;
        }
        requestRender();
      },
      setTurntable: (enabled) => {
        controls.autoRotate = enabled && !isSoftwareGl;
        requestRender();
      },
      exportPngSnapshot: (presetName) => {
        // Synchronous render immediately prior to toDataURL since drawing buffer clears after present
        renderer.render(scene, camera);
        const dataUrl = renderer.domElement.toDataURL('image/png');
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = `CEP-3D-${presetName}-${new Date().toISOString().slice(0, 10)}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
      },
      capturePngFile: async (filenameBase) => {
        renderer.render(scene, camera);
        const blob = await new Promise<Blob | null>((resolve) => {
          renderer.domElement.toBlob((b) => resolve(b), 'image/png');
        });
        if (!blob) return null;
        return new File([blob], `${filenameBase}-${new Date().toISOString().slice(0, 10)}.png`, {
          type: 'image/png',
        });
      },
    };

    const resizeObserver = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width < 10 || rect.height < 10) return;
      camera.aspect = rect.width / rect.height;
      camera.updateProjectionMatrix();
      renderer.setSize(rect.width, rect.height);
      requestRender();
    });
    resizeObserver.observe(container);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL context lost — awaiting GPU recovery.');
    };
    const onContextRestored = () => {
      setWebglError(null);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      disposeBuiltAssembly(currentAssembly);
      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();
      cutGeo.dispose();
      cutMat.dispose();
      markerGeo.dispose();
      markerMat.dispose();
      lineGeo.dispose();
      lineMat.dispose();
      textures.dispose();
      envTarget.dispose();
      pmremGenerator.dispose();
      renderer.dispose();
    };
  }, []);

  useEffect(() => {
    controlsApiRef.current?.rebuildAssembly(scenePreset, wireframe);
    controlsApiRef.current?.setTargets(explodeFactor, sectionY, showGrid);
    const restore = pendingRestoreRef.current;
    if (restore && restore.preset === scenePreset && restore.wireframe === wireframe) {
      pendingRestoreRef.current = null;
      const pts = restore.measurePoints.slice(0, 2);
      setMeasurePoints(pts);
      setMeasurement3D(
        restore.measurement
          ? {
              ...restore.measurement,
              pointA: pts[0] ?? { x: 0, y: 0, z: 0 },
              pointB: pts[1] ?? { x: 0, y: 0, z: 0 },
            }
          : null
      );
      setIsolatedPartId(restore.isolatedPartId ?? null);
      controlsApiRef.current?.setMeasurementMarkers(pts);
      controlsApiRef.current?.setIsolation(restore.isolatedPartId ?? null);
      controlsApiRef.current?.setCameraPreset(restore.cameraPreset);
    } else {
      controlsApiRef.current?.setMeasurementMarkers([]);
      setMeasurePoints([]);
      setMeasurement3D(null);
    }
  }, [scenePreset, wireframe]);

  useEffect(() => {
    controlsApiRef.current?.setTargets(explodeFactor, sectionY, showGrid);
  }, [explodeFactor, sectionY, showGrid]);

  useEffect(() => {
    controlsApiRef.current?.setLighting(lightingId, sunAzimuthDeg);
  }, [lightingId, sunAzimuthDeg]);

  useEffect(() => {
    controlsApiRef.current?.setIsolation(isolatedPartId);
  }, [isolatedPartId]);

  useEffect(() => {
    controlsApiRef.current?.setMeasurementMarkers(measurePoints);
  }, [measurePoints]);

  useEffect(() => {
    controlsApiRef.current?.setTurntable(turntable);
  }, [turntable]);

  const activeInfo = SCENE_PRESETS[scenePreset];
  const projects = snapshot?.projects ?? [];
  const targetProjectId =
    (projects.some((p) => p.id === selectedProjectId) ? selectedProjectId : activeProject?.id) ??
    projects[0]?.id ??
    '';
  const targetProject = projects.find((p) => p.id === targetProjectId) ?? null;
  const projectScenes = (snapshot?.studioScenes ?? [])
    .filter((scn) => !targetProjectId || scn.projectId === targetProjectId)
    .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
  const canSave = activeUser ? hasPermission(activeUser.role, 'calc:save') : false;

  // Clean zero-pill emissive unused constant silence
  void _hitColorReset;

  const openSaveSceneBar = () => {
    setSceneTitleInput(
      `${activeInfo.shortLabel} · Section ${sectionY.toFixed(1)}m`
    );
    setSaveBarOpen(true);
    setStudioStatus(null);
  };

  const handleConfirmSaveScene = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetProjectId || !canSave) return;
    const cleanTitle = sceneTitleInput.trim();
    if (cleanTitle.length < 2) {
      setStudioStatus({ tone: 'err', text: 'Enter at least 2 characters for the 3D scene title.' });
      return;
    }
    setSavingScene(true);
    setStudioStatus(null);
    try {
      const created = await createStudioScene({
        projectId: targetProjectId,
        title: cleanTitle,
        preset: scenePreset,
        cameraPreset: activeCameraPreset,
        lightingId,
        sunAzimuthDeg,
        explodeFactor,
        sectionY,
        wireframe,
        showGrid,
        turntable,
        isolatedPartId: isolatedPartId ?? undefined,
        measurePoints: measurePoints.slice(0, 2),
        measurement: measurement3D ?? undefined,
        assemblyStats,
      });
      setSaveBarOpen(false);
      setSceneTitleInput('');
      setStudioStatus({
        tone: 'ok',
        text: `Saved 3D scene '${created.title}' in local IndexedDB.`,
      });
    } catch (err) {
      setStudioStatus({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to save 3D scene.',
      });
    } finally {
      setSavingScene(false);
    }
  };

  const handleLoadSavedScene = (saved: StudioSceneRecord) => {
    setActiveCameraPreset(saved.cameraPreset);
    setExplodeFactor(saved.explodeFactor);
    setSectionY(saved.sectionY);
    setLightingId(saved.lightingId);
    setSunAzimuthDeg(saved.sunAzimuthDeg);
    setShowGrid(saved.showGrid);
    setTurntable(saved.turntable);
    if (saved.preset !== scenePreset || saved.wireframe !== wireframe) {
      pendingRestoreRef.current = saved;
      setScenePreset(saved.preset);
      setWireframe(saved.wireframe);
    } else {
      const pts = saved.measurePoints.slice(0, 2);
      setMeasurePoints(pts);
      setMeasurement3D(
        saved.measurement
          ? {
              ...saved.measurement,
              pointA: pts[0] ?? { x: 0, y: 0, z: 0 },
              pointB: pts[1] ?? { x: 0, y: 0, z: 0 },
            }
          : null
      );
      setIsolatedPartId(saved.isolatedPartId ?? null);
      controlsApiRef.current?.setMeasurementMarkers(pts);
      controlsApiRef.current?.setIsolation(saved.isolatedPartId ?? null);
      controlsApiRef.current?.setCameraPreset(saved.cameraPreset);
    }
    setStudioStatus({
      tone: 'ok',
      text: `Loaded 3D scene '${saved.title}' (${SCENE_PRESETS[saved.preset].shortLabel}).`,
    });
  };

  const handleDeleteSavedScene = async (saved: StudioSceneRecord) => {
    setStudioStatus(null);
    try {
      await deleteStudioScene(saved.id);
      setStudioStatus({
        tone: 'ok',
        text: `Deleted saved 3D scene '${saved.title}'.`,
      });
    } catch (err) {
      setStudioStatus({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to delete 3D scene.',
      });
    }
  };

  const handleArchiveSnapshotToDocuments = async () => {
    if (!targetProjectId || !canSave) return;
    setUploadingSnapshot(true);
    setStudioStatus(null);
    try {
      const file = await controlsApiRef.current?.capturePngFile(`CEP-3D-${scenePreset}`);
      if (!file) {
        throw new Error('3D viewport canvas image could not be captured.');
      }
      const created = await createDocument({
        projectId: targetProjectId,
        docNo: `CEP-3D-${Date.now().toString().slice(-6)}`,
        type: 'Drawing',
        title: `3D BIM Snapshot — ${activeInfo.shortLabel} (${CAMERA_VIEWS[activeCameraPreset].label})`,
        revision: 'R0',
        status: 'Draft',
        file,
      });
      setStudioStatus({
        tone: 'ok',
        text: `Archived 3D snapshot '${created.fileName ?? file.name}' to Document Register (${created.docNo}).`,
      });
    } catch (err) {
      setStudioStatus({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Failed to archive 3D snapshot to Document Register.',
      });
    } finally {
      setUploadingSnapshot(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 p-3 sm:p-4 max-w-[1600px] mx-auto w-full min-w-0">
      {/* Top Studio Header */}
      <section className="flex flex-col gap-2.5 border border-[var(--cep-border)] bg-[var(--cep-surface)] px-3 py-2.5 rounded-[4px] min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 min-w-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-mono-tech text-[var(--cep-text-muted)]">
              <span className="text-[var(--cep-vector)] font-medium">10 · 3D Engineering Studio</span>
              <StatusPill tone="ok">Local IndexedDB Mode</StatusPill>
              <span aria-hidden="true">·</span>
              <span>{rendererMode}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums text-[var(--cep-text)]">
                {assemblyStats.partCount} Components
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {assemblyStats.concreteVolumeM3} m³ RCC / {assemblyStats.steelMassTonnes} t Steel
              </span>
            </div>
            <h1 className="text-[16px] font-semibold text-[var(--cep-text)] mt-0.5 truncate">
              {activeInfo.label}
            </h1>
            <p className="text-[12px] text-[var(--cep-text-muted)] truncate">{activeInfo.summary}</p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {(Object.keys(SCENE_PRESETS) as Studio3DPresetId[]).map((id) => (
              <CommandButton
                key={id}
                variant={scenePreset === id ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setScenePreset(id)}
              >
                <Box className="h-3.5 w-3.5" />
                {SCENE_PRESETS[id].shortLabel}
              </CommandButton>
            ))}
          </div>
        </div>

        {/* Local Scene Persistence & Snapshot Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--cep-border-subtle)] pt-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <label htmlFor="studio-3d-project" className="label-caps text-[var(--cep-text-muted)]">
              Project
            </label>
            <select
              id="studio-3d-project"
              value={targetProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="h-7 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] text-[var(--cep-text)] max-w-[260px]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
            <span className="font-mono-tech text-[11px] text-[var(--cep-text-muted)]">
              {projectScenes.length} saved scene{projectScenes.length === 1 ? '' : 's'}
              {targetProject ? ` · ${targetProject.code}` : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <CommandButton
              variant="secondary"
              size="sm"
              data-testid="studio-save-scene-trigger"
              disabled={!canSave || !targetProjectId}
              onClick={openSaveSceneBar}
            >
              <BookmarkPlus className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
              Save Scene
            </CommandButton>
            <CommandButton
              variant="secondary"
              size="sm"
              data-testid="studio-cloud-snapshot-btn"
              disabled={!canSave || !targetProjectId || uploadingSnapshot}
              onClick={() => void handleArchiveSnapshotToDocuments()}
            >
              <Camera className="h-3.5 w-3.5 text-[var(--cep-vector)]" />
              {uploadingSnapshot ? 'Archiving PNG...' : 'Archive Snapshot'}
            </CommandButton>
          </div>
        </div>

        {/* Inline Save Scene Title Form */}
        {saveBarOpen ? (
          <form
            onSubmit={(e) => void handleConfirmSaveScene(e)}
            className="flex flex-wrap items-center gap-2 border border-[var(--cep-vector)]/40 bg-[var(--cep-canvas)] px-2.5 py-2 rounded-[4px]"
          >
            <label htmlFor="studio-scene-title" className="label-caps text-[var(--cep-text)] shrink-0">
              Scene Name
            </label>
            <input
              id="studio-scene-title"
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={sceneTitleInput}
              onChange={(e) => setSceneTitleInput(e.target.value)}
              placeholder="e.g. RCC Frame — Section +4.2m"
              className="flex-1 min-w-[200px] h-7 px-2 text-[12px] rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-surface)] text-[var(--cep-text)]"
            />
            <CommandButton type="submit" variant="primary" size="sm" disabled={savingScene}>
              {savingScene ? 'Saving...' : 'Confirm Save'}
            </CommandButton>
            <CommandButton
              variant="ghost"
              size="sm"
              disabled={savingScene}
              onClick={() => setSaveBarOpen(false)}
            >
              Cancel
            </CommandButton>
          </form>
        ) : null}

        {/* Saved Project Scenes Strip */}
        {projectScenes.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5" data-testid="studio-saved-scenes-strip">
            <span className="label-caps text-[var(--cep-text-muted)] mr-1">Saved Scenes:</span>
            {projectScenes.map((saved) => (
              <div
                key={saved.id}
                className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--cep-border)] bg-[var(--cep-canvas)] pl-2 pr-1 py-0.5 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => handleLoadSavedScene(saved)}
                  className="inline-flex items-center gap-1.5 text-[var(--cep-text)] hover:text-[var(--cep-vector)] cursor-pointer"
                  title={`Load scene (${SCENE_PRESETS[saved.preset].shortLabel}, section ${saved.sectionY.toFixed(1)}m)`}
                >
                  <span className="font-medium truncate max-w-[180px]">{saved.title}</span>
                  <span className="font-mono-tech text-[10px] text-[var(--cep-text-muted)]">
                    [{SCENE_PRESETS[saved.preset].shortLabel}]
                  </span>
                </button>
                <StatusPill tone={saved.syncState === 'synced' ? 'ok' : 'warn'}>
                  {saved.syncState === 'synced' ? 'Synced' : 'Pending'}
                </StatusPill>
                {canSave ? (
                  <button
                    type="button"
                    aria-label={`Delete saved scene ${saved.title}`}
                    onClick={() => void handleDeleteSavedScene(saved)}
                    className="p-0.5 text-[var(--cep-text-muted)] hover:text-[var(--cep-err)] cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {studioStatus ? (
        <div
          role="status"
          className={`flex items-center justify-between gap-2 border px-3 py-2 rounded-[4px] text-[12px] ${
            studioStatus.tone === 'err'
              ? 'border-[var(--cep-err)] bg-[var(--cep-err-bg)] text-[var(--cep-err)]'
              : studioStatus.tone === 'warn'
              ? 'border-[var(--cep-warn)] bg-[var(--cep-warn-bg)] text-[var(--cep-warn)]'
              : 'border-[var(--cep-ok)] bg-[var(--cep-ok-bg)] text-[var(--cep-ok)]'
          }`}
        >
          <span>{studioStatus.text}</span>
          <button
            type="button"
            aria-label="Dismiss 3D studio status"
            onClick={() => setStudioStatus(null)}
            className="p-0.5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}

      {/* Unobstructed Central WebGL Spatial Viewport */}
      <section className="relative border border-[var(--cep-border)] bg-[#0B101B] rounded-[4px] overflow-hidden min-w-0">
        {webglError ? (
          <div className="h-[520px] flex flex-col items-center justify-center gap-2 p-6 text-center">
            <div className="text-[14px] font-semibold text-[var(--cep-warn)]">
              3D WebGL Context Fallback
            </div>
            <div className="text-[12px] text-[var(--cep-text-muted)] max-w-md">{webglError}</div>
          </div>
        ) : (
          <div
            ref={canvasMountRef}
            data-testid="studio-3d-viewport"
            className={`w-full h-[520px] sm:h-[600px] bg-[#0B101B] ${
              measure3DMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
            }`}
          />
        )}

        {/* Top-Left Camera Orbit Presets */}
        <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1 max-w-[calc(100%-20px)]">
          {(Object.keys(CAMERA_VIEWS) as Studio3DCameraPresetId[]).map((camId) => (
            <button
              key={camId}
              type="button"
              onClick={() => {
                setActiveCameraPreset(camId);
                controlsApiRef.current?.setCameraPreset(camId);
              }}
              className={`px-2 py-1 text-[11px] font-mono-tech rounded-[3px] border cursor-pointer ${
                activeCameraPreset === camId
                  ? 'border-[#00B4D8] bg-[#0F172A] text-[#00B4D8]'
                  : 'border-[#233251] bg-[#0F172A] text-[#E2E8F0] hover:border-[#00B4D8] hover:text-[#00B4D8]'
              }`}
            >
              {CAMERA_VIEWS[camId].label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setMeasure3DMode((m) => !m)}
            aria-pressed={measure3DMode}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono-tech rounded-[3px] border cursor-pointer ${
              measure3DMode
                ? 'border-[#F59E0B] bg-[#F59E0B]/20 text-[#FCD34D]'
                : 'border-[#233251] bg-[#0F172A] text-[#E2E8F0] hover:border-[#F59E0B]'
            }`}
          >
            <Ruler className="h-3 w-3" />
            {measure3DMode ? 'Measure 3D: ON' : 'Measure 3D'}
          </button>
        </div>

        {/* Single Unified Collapsible Bottom Control Dock (Zero Side Card Clutter, No backdrop-blur) */}
        <div
          data-testid="studio-3d-dock"
          className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[calc(100%-20px)] max-w-[780px] border border-[#233251] bg-[#0F172A] rounded-[4px] px-3 py-2 text-[#E2E8F0]"
        >
          {/* Dock Header & Tab Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="inline-flex items-center gap-0.5 rounded-[3px] bg-[#090E18] p-0.5 border border-[#1E293B]">
              <button
                type="button"
                onClick={() => {
                  setDockTab('section');
                  if (hudCollapsed) setHudCollapsed(false);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] whitespace-nowrap rounded-[2px] cursor-pointer ${
                  dockTab === 'section'
                    ? 'bg-[#1E293B] text-[#00B4D8] font-medium'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                <Layers className="h-3 w-3 shrink-0" />
                <span>
                  Section<span className="hidden sm:inline"> &amp; Explode</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDockTab('lighting');
                  if (hudCollapsed) setHudCollapsed(false);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] whitespace-nowrap rounded-[2px] cursor-pointer ${
                  dockTab === 'lighting'
                    ? 'bg-[#1E293B] text-[#00B4D8] font-medium'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                <Sun className="h-3 w-3 shrink-0" />
                <span>
                  Lighting<span className="hidden sm:inline"> &amp; Render</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDockTab('inspect');
                  if (hudCollapsed) setHudCollapsed(false);
                }}
                className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] whitespace-nowrap rounded-[2px] cursor-pointer ${
                  dockTab === 'inspect'
                    ? 'bg-[#1E293B] text-[#00B4D8] font-medium'
                    : 'text-[#94A3B8] hover:text-[#E2E8F0]'
                }`}
              >
                <Ruler className="h-3 w-3 shrink-0" />
                <span>
                  Inspect<span className="hidden sm:inline"> &amp; Measure</span>
                  {selectedPart || measurement3D ? ' •' : ''}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => controlsApiRef.current?.exportPngSnapshot(scenePreset)}
                title="Export 3D Viewport PNG Snapshot"
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-[3px] border border-[#233251] text-[#E2E8F0] hover:border-[#00B4D8] hover:text-[#00B4D8] cursor-pointer"
              >
                <Camera className="h-3 w-3" />
                Snapshot
              </button>
              <button
                type="button"
                aria-label="Reset 3D assembly sliders"
                onClick={() => {
                  setExplodeFactor(0);
                  setSectionY(13);
                  setWireframe(false);
                  setShowGrid(true);
                  setLightingId('studio');
                  setSunAzimuthDeg(42);
                  setTurntable(false);
                  setMeasure3DMode(false);
                  setMeasurePoints([]);
                  setMeasurement3D(null);
                  setActiveCameraPreset('iso');
                  controlsApiRef.current?.clearSelectedPart();
                  controlsApiRef.current?.setCameraPreset('iso');
                }}
                className="p-1.5 rounded-[3px] border border-[#233251] text-[#94A3B8] hover:text-[#E2E8F0] cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
              <button
                type="button"
                aria-label={hudCollapsed ? 'Expand 3D controls' : 'Collapse 3D controls'}
                title="Collapse / Expand Dock (H)"
                onClick={() => setHudCollapsed((c) => !c)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-[3px] border border-[#233251] text-[#94A3B8] hover:text-[#E2E8F0] cursor-pointer"
              >
                {hudCollapsed ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    Show
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" />
                    Hide
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Dock Tab Body */}
          {!hudCollapsed ? (
            <div className="mt-2 pt-2 border-t border-[#233251]">
              {dockTab === 'section' ? (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <div className="sm:col-span-4">
                    <div className="flex justify-between font-mono-tech text-[10px] text-[#94A3B8] mb-1">
                      <span>EXPLODE LEVELS</span>
                      <span className="text-[#00B4D8] tabular-nums">{explodeFactor.toFixed(2)}×</span>
                    </div>
                    <input
                      aria-label="Explode structural levels"
                      type="range"
                      min="0"
                      max="2.5"
                      step="0.05"
                      value={explodeFactor}
                      onChange={(e) => setExplodeFactor(Number(e.target.value))}
                      className="w-full accent-[#00B4D8]"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <div className="flex justify-between font-mono-tech text-[10px] text-[#94A3B8] mb-1">
                      <span>SECTION CUT HEIGHT</span>
                      <span className="text-[#00B4D8] tabular-nums">{sectionY.toFixed(1)} m</span>
                    </div>
                    <input
                      aria-label="Horizontal section cut height"
                      type="range"
                      min="1"
                      max="13"
                      step="0.2"
                      value={sectionY}
                      onChange={(e) => setSectionY(Number(e.target.value))}
                      className="w-full accent-[#00B4D8]"
                    />
                  </div>
                  <div className="sm:col-span-4 flex flex-wrap items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => setWireframe((w) => !w)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-[3px] border cursor-pointer ${
                        wireframe
                          ? 'border-[#00B4D8] bg-[#00B4D8]/20 text-[#00B4D8]'
                          : 'border-[#233251] text-[#94A3B8] hover:text-[#E2E8F0]'
                      }`}
                    >
                      <Eye className="h-3 w-3" />
                      Wireframe
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowGrid((g) => !g)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-[3px] border cursor-pointer ${
                        showGrid
                          ? 'border-[#00B4D8] bg-[#00B4D8]/20 text-[#00B4D8]'
                          : 'border-[#233251] text-[#94A3B8] hover:text-[#E2E8F0]'
                      }`}
                    >
                      <Grid className="h-3 w-3" />
                      Grid
                    </button>
                  </div>
                </div>
              ) : null}

              {dockTab === 'lighting' ? (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <div className="sm:col-span-6 flex flex-wrap items-center gap-1">
                    {(Object.keys(LIGHTING_PRESETS) as Studio3DLightingId[]).map((lid) => (
                      <button
                        key={lid}
                        type="button"
                        onClick={() => setLightingId(lid)}
                        className={`px-2 py-1 text-[11px] rounded-[3px] border cursor-pointer ${
                          lightingId === lid
                            ? 'border-[#00B4D8] bg-[#00B4D8]/20 text-[#00B4D8] font-medium'
                            : 'border-[#233251] text-[#94A3B8] hover:text-[#E2E8F0]'
                        }`}
                      >
                        {LIGHTING_PRESETS[lid].label}
                      </button>
                    ))}
                  </div>
                  <div className="sm:col-span-4">
                    <div className="flex justify-between font-mono-tech text-[10px] text-[#94A3B8] mb-1">
                      <span>SOLAR AZIMUTH</span>
                      <span className="text-[#00B4D8] tabular-nums">{sunAzimuthDeg}°</span>
                    </div>
                    <input
                      aria-label="Solar light azimuth angle"
                      type="range"
                      min="0"
                      max="360"
                      step="5"
                      value={sunAzimuthDeg}
                      onChange={(e) => setSunAzimuthDeg(Number(e.target.value))}
                      className="w-full accent-[#00B4D8]"
                    />
                  </div>
                  <div className="sm:col-span-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setTurntable((t) => !t)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded-[3px] border cursor-pointer ${
                        turntable
                          ? 'border-[#00B4D8] bg-[#00B4D8]/20 text-[#00B4D8]'
                          : 'border-[#233251] text-[#94A3B8] hover:text-[#E2E8F0]'
                      }`}
                    >
                      <RotateCw className="h-3 w-3" />
                      Orbit
                    </button>
                  </div>
                </div>
              ) : null}

              {dockTab === 'inspect' ? (
                <div className="space-y-2">
                  {/* 3D Point-to-Point Measurement Readout */}
                  {measure3DMode || measurement3D || measurePoints.length > 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-[#090E18] border border-[#1E293B] rounded-[3px] px-2.5 py-1.5">
                      {measurement3D ? (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono-tech tabular-nums">
                          <span className="text-[#F59E0B] font-medium">
                            Slope: {measurement3D.slopeDistanceM} m
                          </span>
                          <span className="text-[#E2E8F0]">
                            Plan: {measurement3D.horizontalDistanceM} m
                          </span>
                          <span className="text-[#00B4D8]">ΔY: {measurement3D.deltaYM} m</span>
                          <span className="text-[#94A3B8]">
                            Grade: {measurement3D.gradePercent}% ({measurement3D.inclinationDeg}°)
                          </span>
                        </div>
                      ) : (
                        <span className="text-[#94A3B8]">
                          {measurePoints.length === 1
                            ? `Point A set (${measurePoints[0].x}, ${measurePoints[0].y}, ${measurePoints[0].z}). Click Point B on the structure.`
                            : 'Click two points directly on any 3D structural element to measure slope distance & ΔY.'}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMeasurePoints([]);
                          setMeasurement3D(null);
                        }}
                        className="px-2 py-0.5 text-[10px] rounded-[2px] border border-[#233251] text-[#94A3B8] hover:text-[#E2E8F0] cursor-pointer"
                      >
                        Clear Pts
                      </button>
                    </div>
                  ) : null}

                  {/* Selected BIM Element Inspector */}
                  {selectedPart ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0 space-y-0.5">
                        <div className="font-medium text-[#E2E8F0] truncate">
                          {selectedPart.name}{' '}
                          <span className="text-[#94A3B8] font-normal">
                            · {selectedPart.category} · {selectedPart.materialGrade}
                          </span>
                        </div>
                        <div className="font-mono-tech text-[10px] text-[#00B4D8] tabular-nums">
                          Size: {selectedPart.dimensionsM[0]}×{selectedPart.dimensionsM[1]}×
                          {selectedPart.dimensionsM[2]} m · Vol: {selectedPart.volumeM3} m³ · Est.
                          Mass: {selectedPart.massTonnes} t · Base Y: {selectedPart.baseY} m
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setIsolatedPartId((cur) =>
                              cur === selectedPart.id ? null : selectedPart.id
                            )
                          }
                          className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-[3px] border cursor-pointer ${
                            isolatedPartId === selectedPart.id
                              ? 'border-[#00B4D8] bg-[#00B4D8]/20 text-[#00B4D8]'
                              : 'border-[#233251] text-[#E2E8F0] hover:border-[#00B4D8]'
                          }`}
                        >
                          {isolatedPartId === selectedPart.id ? (
                            <>
                              <Eye className="h-3 w-3" />
                              Show All
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-3 w-3" />
                              Isolate
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => controlsApiRef.current?.clearSelectedPart()}
                          className="px-2 py-1 text-[11px] rounded-[3px] border border-[#233251] text-[#94A3B8] hover:text-[#E2E8F0] cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                      <span>
                        Click any beam, pier, slab, or truss member to inspect BIM volume, mass &amp; material grade.
                      </span>
                      <span className="font-mono-tech text-[10px] text-[#E2E8F0] tabular-nums">
                        Total Mass: {assemblyStats.totalEstimatedMassTonnes} t
                      </span>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
