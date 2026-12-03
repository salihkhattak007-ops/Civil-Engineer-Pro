import * as THREE from 'three';
import {
  computeBoxPartMetrics,
  summarizeAssemblyStats,
  type Studio3DAssemblyStats,
  type Studio3DLightingId,
  type Studio3DPartMeta,
  type Studio3DPresetId,
  type StructuralMaterialGrade,
} from '../../engineering/studio3dMath';
import type { Studio3DTexturePack } from './studio3dTextures';

export interface BuiltAssembly {
  root: THREE.Group;
  parts: Studio3DPartMeta[];
  stats: Studio3DAssemblyStats;
  selectableMeshes: THREE.Mesh[];
  materials: THREE.Material[];
}

export interface LightingConfig {
  label: string;
  bgHex: number;
  fogHex: number;
  fogDensity: number;
  skyHex: number;
  groundHex: number;
  hemiIntensity: number;
  keyHex: number;
  keyIntensity: number;
  keyElevationDeg: number;
  rimHex: number;
  rimIntensity: number;
}

export const LIGHTING_PRESETS: Record<Studio3DLightingId, LightingConfig> = {
  studio: {
    label: 'Studio Lab',
    bgHex: 0x0b101b,
    fogHex: 0x0b101b,
    fogDensity: 0.012,
    skyHex: 0xdbeafe,
    groundHex: 0x1e293b,
    hemiIntensity: 0.85,
    keyHex: 0xfff4e0,
    keyIntensity: 1.75,
    keyElevationDeg: 54,
    rimHex: 0x38bdf8,
    rimIntensity: 0.55,
  },
  daylight: {
    label: 'Site Daylight',
    bgHex: 0x162438,
    fogHex: 0x162438,
    fogDensity: 0.01,
    skyHex: 0xe0f2fe,
    groundHex: 0x334155,
    hemiIntensity: 1.05,
    keyHex: 0xffffff,
    keyIntensity: 2.15,
    keyElevationDeg: 66,
    rimHex: 0xbae6fd,
    rimIntensity: 0.4,
  },
  golden: {
    label: 'Golden Sun',
    bgHex: 0x17131e,
    fogHex: 0x17131e,
    fogDensity: 0.013,
    skyHex: 0xfde68a,
    groundHex: 0x1e1b2e,
    hemiIntensity: 0.72,
    keyHex: 0xffb347,
    keyIntensity: 2.1,
    keyElevationDeg: 22,
    rimHex: 0x60a5fa,
    rimIntensity: 0.7,
  },
  blueprint: {
    label: 'CAD Night',
    bgHex: 0x050b16,
    fogHex: 0x050b16,
    fogDensity: 0.014,
    skyHex: 0x67e8f9,
    groundHex: 0x0f172a,
    hemiIntensity: 0.65,
    keyHex: 0xe0f2fe,
    keyIntensity: 1.45,
    keyElevationDeg: 48,
    rimHex: 0x00b4d8,
    rimIntensity: 0.9,
  },
};

function createBeveledExtrude(
  shape: THREE.Shape,
  depth: number,
  bevelThickness = 0.04,
  bevelSize = 0.03
): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    steps: 1,
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

export function buildEngineeringAssembly(
  preset: Studio3DPresetId,
  textures: Studio3DTexturePack,
  options: { wireframe: boolean; isSoftwareGl: boolean }
): BuiltAssembly {
  const { wireframe, isSoftwareGl } = options;
  const root = new THREE.Group();
  const parts: Studio3DPartMeta[] = [];
  const selectableMeshes: THREE.Mesh[] = [];

  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0xb8c4d4,
    map: wireframe ? null : textures.concreteMap,
    roughnessMap: wireframe ? null : textures.concreteRoughnessMap,
    roughness: 0.78,
    metalness: 0.06,
    wireframe,
  });

  const highStrengthConcreteMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    map: wireframe ? null : textures.concreteMap,
    roughness: 0.72,
    metalness: 0.1,
    wireframe,
  });

  const steelMat = new THREE.MeshPhysicalMaterial({
    color: 0x38bdf8,
    map: wireframe ? null : textures.steelMap,
    roughness: 0.28,
    metalness: 0.88,
    clearcoat: 0.35,
    clearcoatRoughness: 0.25,
    wireframe,
  });

  const accentSteelMat = new THREE.MeshPhysicalMaterial({
    color: 0xf59e0b,
    roughness: 0.38,
    metalness: 0.52,
    clearcoat: 0.25,
    wireframe,
  });

  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    map: wireframe ? null : textures.asphaltMap,
    roughness: 0.88,
    metalness: 0.04,
    wireframe,
  });

  const soilMat = new THREE.MeshStandardMaterial({
    color: 0xb08968,
    map: wireframe ? null : textures.soilMap,
    roughness: 0.94,
    metalness: 0.02,
    wireframe,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x7dd3fc,
    roughness: 0.08,
    metalness: 0.05,
    transmission: isSoftwareGl || wireframe ? 0 : 0.78,
    transparent: true,
    opacity: isSoftwareGl || wireframe ? 0.38 : 0.92,
    ior: 1.52,
    thickness: 0.3,
    clearcoat: 1.0,
    wireframe,
  });

  const hardwareMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.5,
    metalness: 0.35,
    wireframe,
  });

  const materials = [
    concreteMat,
    highStrengthConcreteMat,
    steelMat,
    accentSteelMat,
    asphaltMat,
    soilMat,
    glassMat,
    hardwareMat,
  ];

  let partSeq = 0;

  const registerPart = (
    mesh: THREE.Mesh,
    cfg: {
      name: string;
      category: Studio3DPartMeta['category'];
      materialGrade: StructuralMaterialGrade;
      dimensionsM: [number, number, number];
      fillFactor?: number;
      baseY: number;
      explodeWeight: number;
    }
  ) => {
    partSeq += 1;
    const id = `${preset}-part-${partSeq}`;
    const calc = computeBoxPartMetrics(cfg.dimensionsM, cfg.materialGrade, cfg.fillFactor ?? 1);
    const meta: Studio3DPartMeta = {
      id,
      name: cfg.name,
      category: cfg.category,
      materialGrade: cfg.materialGrade,
      densityKgM3: calc.densityKgM3,
      dimensionsM: cfg.dimensionsM,
      volumeM3: calc.volumeM3,
      massTonnes: calc.massTonnes,
      baseY: cfg.baseY,
      explodeWeight: cfg.explodeWeight,
    };
    mesh.name = cfg.name;
    mesh.castShadow = !isSoftwareGl;
    mesh.receiveShadow = !isSoftwareGl;
    mesh.layers.enable(1);
    mesh.userData.baseY = cfg.baseY;
    mesh.userData.explodeWeight = cfg.explodeWeight;
    mesh.userData.partMeta = meta;
    mesh.userData.originalColorHex = (mesh.material as THREE.MeshStandardMaterial).color.getHex();
    root.add(mesh);
    parts.push(meta);
    selectableMeshes.push(mesh);
  };

  // Helper: Instanced foundation piles seated below plinth
  const addFoundationPiles = (coords: [number, number][], yCenter: number, height: number, explodeW: number) => {
    const pileGeo = new THREE.CylinderGeometry(0.24, 0.24, height, 14);
    const inst = new THREE.InstancedMesh(pileGeo, highStrengthConcreteMat, coords.length);
    const dummy = new THREE.Object3D();
    coords.forEach(([x, z], idx) => {
      dummy.position.set(x, 0, z);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.position.set(0, yCenter, 0);
    inst.castShadow = !isSoftwareGl;
    inst.receiveShadow = !isSoftwareGl;
    inst.userData.baseY = yCenter;
    inst.userData.explodeWeight = explodeW;
    root.add(inst);
  };

  if (preset === 'frame') {
    // 1. Subsurface Drilled Piles (InstancedMesh)
    const pileGrid: [number, number][] = [];
    for (const px of [-4.2, -1.4, 1.4, 4.2]) {
      for (const pz of [-3.2, 0, 3.2]) {
        pileGrid.push([px, pz]);
      }
    }
    addFoundationPiles(pileGrid, 0.28, 0.56, -0.35);

    // 2. Mat Foundation Plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.6, 8.8), highStrengthConcreteMat);
    plinth.position.set(0, 0.6, 0);
    registerPart(plinth, {
      name: 'Mat Foundation Plinth',
      category: 'Foundation',
      materialGrade: 'C40/50 High-Strength Concrete',
      dimensionsM: [10.8, 0.6, 8.8],
      baseY: 0.6,
      explodeWeight: 0,
    });

    // 3. Central Shear Core Shaft
    const core = new THREE.Mesh(new THREE.BoxGeometry(2.3, 9.8, 2.1), highStrengthConcreteMat);
    core.position.set(0, 5.5, 0);
    registerPart(core, {
      name: 'Seismic Shear Core Shaft',
      category: 'Substructure',
      materialGrade: 'C40/50 High-Strength Concrete',
      dimensionsM: [2.3, 9.8, 2.1],
      fillFactor: 0.42,
      baseY: 5.5,
      explodeWeight: 0.35,
    });

    // 4. Glazed Curtain-Wall Atrium Sleeve (Envelope)
    const curtainGeo = new THREE.BoxGeometry(9.2, 7.6, 7.2);
    const curtain = new THREE.Mesh(curtainGeo, glassMat);
    curtain.position.set(0, 5.3, 0);
    registerPart(curtain, {
      name: 'Tempered Curtain-Wall Facade',
      category: 'Envelope & Safety',
      materialGrade: 'Tempered Architectural Glazing',
      dimensionsM: [9.2, 7.6, 7.2],
      fillFactor: 0.04,
      baseY: 5.3,
      explodeWeight: 1.15,
    });

    // 5. 6 Floor Slabs + Roof Slab
    for (let lvl = 1; lvl <= 6; lvl++) {
      const y = 0.9 + lvl * 1.5;
      const slab = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.24, 7.8), concreteMat);
      slab.position.set(0, y, 0);
      registerPart(slab, {
        name: lvl === 6 ? 'Roof Terrace Slab' : `Level ${lvl} Post-Tensioned Slab`,
        category: 'Superstructure',
        materialGrade: 'C35/45 RCC',
        dimensionsM: [9.8, 0.24, 7.8],
        baseY: y,
        explodeWeight: lvl * 0.45,
      });
    }

    // 6. Perimeter Steel-Composite Columns
    const colGeo = new THREE.BoxGeometry(0.44, 9.2, 0.44);
    const colCoords: [number, number][] = [
      [-4.4, -3.4],
      [0, -3.4],
      [4.4, -3.4],
      [-4.4, 3.4],
      [0, 3.4],
      [4.4, 3.4],
    ];
    colCoords.forEach(([cx, cz], idx) => {
      const col = new THREE.Mesh(colGeo, steelMat);
      col.position.set(cx, 5.5, cz);
      registerPart(col, {
        name: `Perimeter Composite Column C-${idx + 1}`,
        category: 'Superstructure',
        materialGrade: 'ASTM A992 Structural Steel',
        dimensionsM: [0.44, 9.2, 0.44],
        baseY: 5.5,
        explodeWeight: 0.2,
      });
    });

    // 7. Roof Mechanical Penthouse & Parapet Fascia
    const penthouse = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.1, 2.8), accentSteelMat);
    penthouse.position.set(0, 10.55, 0);
    registerPart(penthouse, {
      name: 'Roof MEP Penthouse Enclosure',
      category: 'Envelope & Safety',
      materialGrade: 'ASTM A992 Structural Steel',
      dimensionsM: [3.4, 1.1, 2.8],
      fillFactor: 0.22,
      baseY: 10.55,
      explodeWeight: 3.3,
    });

    const parapetShape = new THREE.Shape();
    parapetShape.moveTo(-4.9, -3.9);
    parapetShape.lineTo(4.9, -3.9);
    parapetShape.lineTo(4.9, 3.9);
    parapetShape.lineTo(-4.9, 3.9);
    parapetShape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-4.65, -3.65);
    hole.lineTo(4.65, -3.65);
    hole.lineTo(4.65, 3.65);
    hole.lineTo(-4.65, 3.65);
    hole.closePath();
    parapetShape.holes.push(hole);
    const parapetGeo = createBeveledExtrude(parapetShape, 0.45, 0.03, 0.02);
    parapetGeo.rotateX(Math.PI / 2);
    const parapet = new THREE.Mesh(parapetGeo, accentSteelMat);
    parapet.position.set(0, 10.22, 0);
    registerPart(parapet, {
      name: 'Perimeter Roof Parapet Ring',
      category: 'Envelope & Safety',
      materialGrade: 'C35/45 RCC',
      dimensionsM: [9.8, 0.45, 7.8],
      fillFactor: 0.14,
      baseY: 10.22,
      explodeWeight: 3.1,
    });
  } else if (preset === 'bridge') {
    // 1. Drilled Shaft Pile Group (InstancedMesh)
    const bridgePiles: [number, number][] = [
      [-2.8, -1.3],
      [0, -1.3],
      [2.8, -1.3],
      [-2.8, 1.3],
      [0, 1.3],
      [2.8, 1.3],
    ];
    addFoundationPiles(bridgePiles, 0.3, 0.6, -0.3);

    // 2. Pile Cap
    const pileCap = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.9, 4.4), highStrengthConcreteMat);
    pileCap.position.set(0, 0.85, 0);
    registerPart(pileCap, {
      name: 'Reinforced Pile Cap',
      category: 'Foundation',
      materialGrade: 'C40/50 High-Strength Concrete',
      dimensionsM: [7.6, 0.9, 4.4],
      baseY: 0.85,
      explodeWeight: 0,
    });

    // 3. Twin Flared Concrete Piers
    [-1.95, 1.95].forEach((px, idx) => {
      const pier = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.82, 4.1, 20), concreteMat);
      pier.position.set(px, 3.35, 0);
      registerPart(pier, {
        name: `Flared Circular Pier P-${idx + 1}`,
        category: 'Substructure',
        materialGrade: 'C40/50 High-Strength Concrete',
        dimensionsM: [1.5, 4.1, 1.5],
        fillFactor: 0.78,
        baseY: 3.35,
        explodeWeight: 0.45,
      });
    });

    // 4. Tapered Hammerhead Pier Cap (ExtrudeGeometry)
    const capShape = new THREE.Shape();
    capShape.moveTo(-4.8, 0.45);
    capShape.lineTo(4.8, 0.45);
    capShape.lineTo(4.8, -0.15);
    capShape.lineTo(3.1, -0.55);
    capShape.lineTo(-3.1, -0.55);
    capShape.lineTo(-4.8, -0.15);
    capShape.closePath();
    const capGeo = createBeveledExtrude(capShape, 2.2, 0.04, 0.03);
    const pierCap = new THREE.Mesh(capGeo, concreteMat);
    pierCap.position.set(0, 5.9, 0);
    registerPart(pierCap, {
      name: 'Tapered Hammerhead Pier Cap',
      category: 'Substructure',
      materialGrade: 'C40/50 High-Strength Concrete',
      dimensionsM: [9.6, 1.0, 2.2],
      fillFactor: 0.85,
      baseY: 5.9,
      explodeWeight: 1.05,
    });

    // 5. Elastomeric Pot Bearings (positioned directly beneath the trapezoidal soffit)
    [-1.65, 0, 1.65].forEach((bx, idx) => {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.22, 0.85), hardwareMat);
      pad.position.set(bx, 6.46, 0);
      registerPart(pad, {
        name: `Elastomeric Bearing Pad B-${idx + 1}`,
        category: 'Substructure',
        materialGrade: 'Elastomeric Neoprene / Hardware',
        dimensionsM: [0.66, 0.22, 0.85],
        baseY: 6.46,
        explodeWeight: 1.55,
      });
    });

    // 6. True Trapezoidal Hollow PSC Box Girder (ExtrudeGeometry with hollow void)
    const girderShape = new THREE.Shape();
    girderShape.moveTo(-4.9, 0.6);
    girderShape.lineTo(4.9, 0.6);
    girderShape.lineTo(4.9, 0.35);
    girderShape.lineTo(3.1, 0.2);
    girderShape.lineTo(2.45, -0.75);
    girderShape.lineTo(-2.45, -0.75);
    girderShape.lineTo(-3.1, 0.2);
    girderShape.lineTo(-4.9, 0.35);
    girderShape.closePath();

    const voidHole = new THREE.Path();
    voidHole.moveTo(-2.15, 0.3);
    voidHole.lineTo(2.15, 0.3);
    voidHole.lineTo(1.75, -0.48);
    voidHole.lineTo(-1.75, -0.48);
    voidHole.closePath();
    girderShape.holes.push(voidHole);

    const girderGeo = createBeveledExtrude(girderShape, 13.6, 0.03, 0.02);
    const boxGirder = new THREE.Mesh(girderGeo, highStrengthConcreteMat);
    boxGirder.position.set(0, 7.26, 0);
    registerPart(boxGirder, {
      name: 'Post-Tensioned Hollow Box Girder',
      category: 'Superstructure',
      materialGrade: 'C40/50 High-Strength Concrete',
      dimensionsM: [9.8, 1.35, 13.6],
      fillFactor: 0.44,
      baseY: 7.26,
      explodeWeight: 2.25,
    });

    // 7. Asphalt Wearing Course Deck (seated flush on girder top)
    const wearingCourse = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.14, 13.6), asphaltMat);
    wearingCourse.position.set(0, 8.02, 0);
    registerPart(wearingCourse, {
      name: 'Asphaltic Wearing Course & Lanes',
      category: 'Envelope & Safety',
      materialGrade: 'Asphalt Wearing Course',
      dimensionsM: [8.8, 0.14, 13.6],
      baseY: 8.02,
      explodeWeight: 2.85,
    });

    // 8. Profiled New Jersey Crash Barriers (ExtrudeGeometry)
    const njShape = new THREE.Shape();
    njShape.moveTo(-0.22, -0.42);
    njShape.lineTo(0.22, -0.42);
    njShape.lineTo(0.12, 0.42);
    njShape.lineTo(-0.08, 0.42);
    njShape.lineTo(-0.15, -0.15);
    njShape.closePath();
    const njGeo = createBeveledExtrude(njShape, 13.6, 0.02, 0.015);
    [-4.65, 4.65].forEach((bx, idx) => {
      const barrier = new THREE.Mesh(njGeo, accentSteelMat);
      barrier.position.set(bx, 8.38, 0);
      registerPart(barrier, {
        name: `New Jersey Safety Barrier ${idx + 1}`,
        category: 'Envelope & Safety',
        materialGrade: 'C35/45 RCC',
        dimensionsM: [0.44, 0.84, 13.6],
        fillFactor: 0.72,
        baseY: 8.38,
        explodeWeight: 3.35,
      });
    });

    // 9. Viaduct Lighting Masts (TubeGeometry)
    [-4.65, 4.65].forEach((lx, idx) => {
      const poleCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 2.0, 0),
        new THREE.Vector3(lx < 0 ? 0.65 : -0.65, 2.35, 0),
      ]);
      const poleGeo = new THREE.TubeGeometry(poleCurve, 18, 0.055, 8, false);
      const pole = new THREE.Mesh(poleGeo, steelMat);
      pole.position.set(lx, 8.78, idx === 0 ? -2.8 : 2.8);
      registerPart(pole, {
        name: `Highway Lighting Mast L-${idx + 1}`,
        category: 'Envelope & Safety',
        materialGrade: 'ASTM A992 Structural Steel',
        dimensionsM: [0.7, 2.35, 0.12],
        fillFactor: 0.15,
        baseY: 8.78,
        explodeWeight: 3.7,
      });
    });
  } else if (preset === 'topo') {
    // 1. Subgrade Datum Layer
    const bedrock = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.7, 10.6), soilMat);
    bedrock.position.set(0, 0.35, 0);
    registerPart(bedrock, {
      name: 'Subgrade Bearing Stratum',
      category: 'Earthworks',
      materialGrade: 'Compacted Engineered Soil',
      dimensionsM: [12.6, 0.7, 10.6],
      baseY: 0.35,
      explodeWeight: 0,
    });

    // 2. Compacted Engineered Backfill Bench
    const fillBench = new THREE.Mesh(new THREE.BoxGeometry(10.4, 1.3, 6.2), soilMat);
    fillBench.position.set(0, 1.35, 1.5);
    registerPart(fillBench, {
      name: 'Compacted Engineered Fill Bench',
      category: 'Earthworks',
      materialGrade: 'Compacted Engineered Soil',
      dimensionsM: [10.4, 1.3, 6.2],
      baseY: 1.35,
      explodeWeight: 0.45,
    });

    // 3. Excavated Cut Terrace Slope
    const slopeShape = new THREE.Shape();
    slopeShape.moveTo(-1.8, -1.4);
    slopeShape.lineTo(1.8, -1.4);
    slopeShape.lineTo(1.8, 1.4);
    slopeShape.lineTo(-0.7, 1.4);
    slopeShape.closePath();
    const slopeGeo = createBeveledExtrude(slopeShape, 11.2, 0.04, 0.03);
    slopeGeo.rotateY(Math.PI / 2);
    const cutTerrace = new THREE.Mesh(slopeGeo, soilMat);
    cutTerrace.position.set(0, 2.1, -3.4);
    registerPart(cutTerrace, {
      name: 'Excavated Battered Cut Slope',
      category: 'Earthworks',
      materialGrade: 'Compacted Engineered Soil',
      dimensionsM: [11.2, 2.8, 3.6],
      fillFactor: 0.78,
      baseY: 2.1,
      explodeWeight: 0.75,
    });

    // 4. Keyway Retaining Footing Slab
    const wallFooting = new THREE.Mesh(new THREE.BoxGeometry(11.0, 0.48, 2.6), highStrengthConcreteMat);
    wallFooting.position.set(0, 0.94, -1.2);
    registerPart(wallFooting, {
      name: 'Retaining Wall Shear-Key Base',
      category: 'Foundation',
      materialGrade: 'C35/45 RCC',
      dimensionsM: [11.0, 0.48, 2.6],
      baseY: 0.94,
      explodeWeight: 1.1,
    });

    // 5. Tapered Cantilever Stem Wall (ExtrudeGeometry)
    const stemShape = new THREE.Shape();
    stemShape.moveTo(-0.32, -1.75);
    stemShape.lineTo(0.24, -1.75);
    stemShape.lineTo(0.16, 1.75);
    stemShape.lineTo(-0.16, 1.75);
    stemShape.closePath();
    const stemGeo = createBeveledExtrude(stemShape, 11.0, 0.03, 0.02);
    stemGeo.rotateY(Math.PI / 2);
    const wallStem = new THREE.Mesh(stemGeo, concreteMat);
    wallStem.position.set(0, 2.9, -1.45);
    registerPart(wallStem, {
      name: 'Tapered Cantilever Retaining Stem',
      category: 'Substructure',
      materialGrade: 'C35/45 RCC',
      dimensionsM: [11.0, 3.5, 0.56],
      fillFactor: 0.82,
      baseY: 2.9,
      explodeWeight: 1.75,
    });

    // 6. Structural Counterfort Buttresses
    [-3.6, 0, 3.6].forEach((rx, idx) => {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.34, 2.8, 1.15), steelMat);
      rib.position.set(rx, 2.55, -0.82);
      registerPart(rib, {
        name: `Counterfort Buttress Rib ${idx + 1}`,
        category: 'Superstructure',
        materialGrade: 'C40/50 High-Strength Concrete',
        dimensionsM: [0.34, 2.8, 1.15],
        baseY: 2.55,
        explodeWeight: 2.2,
      });
    });

    // 7. Perforated French-Drain Subdrainage Pipe (TubeGeometry)
    const drainCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-5.5, 0, -0.95),
      new THREE.Vector3(0, 0, -0.95),
      new THREE.Vector3(5.5, 0, -0.95),
    ]);
    const drainPipe = new THREE.Mesh(new THREE.TubeGeometry(drainCurve, 24, 0.14, 12, false), steelMat);
    drainPipe.position.set(0, 1.35, 0);
    registerPart(drainPipe, {
      name: 'Perforated Weep Subdrain Pipe',
      category: 'Envelope & Safety',
      materialGrade: 'ASTM A992 Structural Steel',
      dimensionsM: [11.0, 0.28, 0.28],
      fillFactor: 0.45,
      baseY: 1.35,
      explodeWeight: 2.45,
    });

    // 8. Finished Asphalt Formation Pad
    const gradingPad = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.24, 4.5), asphaltMat);
    gradingPad.position.set(0, 2.12, 2.1);
    registerPart(gradingPad, {
      name: 'Finished Formation Wearing Pad',
      category: 'Envelope & Safety',
      materialGrade: 'Asphalt Wearing Course',
      dimensionsM: [7.6, 0.24, 4.5],
      baseY: 2.12,
      explodeWeight: 2.8,
    });
  } else {
    // 4th Engineering Preset: Long-Span Steel Pratt Truss Roof / Footbridge
    // 1. Twin End Concrete Abutments
    [-5.8, 5.8].forEach((ax, idx) => {
      const abut = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.4, 5.2), highStrengthConcreteMat);
      abut.position.set(ax, 1.2, 0);
      registerPart(abut, {
        name: `RCC End Abutment A-${idx + 1}`,
        category: 'Foundation',
        materialGrade: 'C40/50 High-Strength Concrete',
        dimensionsM: [1.6, 2.4, 5.2],
        baseY: 1.2,
        explodeWeight: 0,
      });
    });

    // 2. Rocker / Sliding Steel Bearings
    [
      [-5.4, -1.9],
      [-5.4, 1.9],
      [5.4, -1.9],
      [5.4, 1.9],
    ].forEach(([bx, bz], idx) => {
      const bearing = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.24, 0.45), accentSteelMat);
      bearing.position.set(bx, 2.52, bz);
      registerPart(bearing, {
        name: `Pinned Truss Bearing TB-${idx + 1}`,
        category: 'Substructure',
        materialGrade: 'Elastomeric Neoprene / Hardware',
        dimensionsM: [0.45, 0.24, 0.45],
        baseY: 2.52,
        explodeWeight: 0.45,
      });
    });

    // 3. Composite Concrete Deck Slab
    const deck = new THREE.Mesh(new THREE.BoxGeometry(12.0, 0.28, 4.2), concreteMat);
    deck.position.set(0, 2.78, 0);
    registerPart(deck, {
      name: 'Composite Pedestrian / Utility Deck',
      category: 'Superstructure',
      materialGrade: 'C35/45 RCC',
      dimensionsM: [12.0, 0.28, 4.2],
      baseY: 2.78,
      explodeWeight: 0.9,
    });

    // 4. Twin Bottom & Top Truss Chords
    [-1.95, 1.95].forEach((tz, idx) => {
      const botChord = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.22, 0.22), steelMat);
      botChord.position.set(0, 2.95, tz);
      registerPart(botChord, {
        name: `Pratt Bottom Chord BC-${idx + 1}`,
        category: 'Superstructure',
        materialGrade: 'ASTM A992 Structural Steel',
        dimensionsM: [12.2, 0.22, 0.22],
        baseY: 2.95,
        explodeWeight: 1.35,
      });

      const topChord = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.24, 0.24), steelMat);
      topChord.position.set(0, 5.25, tz);
      registerPart(topChord, {
        name: `Pratt Top Compression Chord TC-${idx + 1}`,
        category: 'Superstructure',
        materialGrade: 'ASTM A992 Structural Steel',
        dimensionsM: [11.6, 0.24, 0.24],
        baseY: 5.25,
        explodeWeight: 2.25,
      });
    });

    // 5. Pratt Vertical Posts & Diagonal Webs (TubeGeometry per truss plane)
    [-1.95, 1.95].forEach((tz, sideIdx) => {
      const panelXs = [-5.5, -3.66, -1.83, 0, 1.83, 3.66, 5.5];
      panelXs.forEach((px, pIdx) => {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.3, 0.16), accentSteelMat);
        post.position.set(px, 4.1, tz);
        registerPart(post, {
          name: `Truss Vertical Post V${sideIdx + 1}-${pIdx + 1}`,
          category: 'Superstructure',
          materialGrade: 'ASTM A992 Structural Steel',
          dimensionsM: [0.16, 2.3, 0.16],
          baseY: 4.1,
          explodeWeight: 1.75,
        });
      });

      for (let i = 0; i < panelXs.length - 1; i++) {
        const x1 = panelXs[i];
        const x2 = panelXs[i + 1];
        const midX = (x1 + x2) / 2;
        // Pratt diagonals slope downward toward center span
        const leftHalf = midX < 0;
        const pStart = new THREE.Vector3(x1, leftHalf ? 5.2 : 2.98, tz);
        const pEnd = new THREE.Vector3(x2, leftHalf ? 2.98 : 5.2, tz);
        const diagCurve = new THREE.LineCurve3(pStart, pEnd);
        const diagGeo = new THREE.TubeGeometry(diagCurve, 4, 0.075, 8, false);
        const diag = new THREE.Mesh(diagGeo, steelMat);
        // Center geometry around 0 for clean baseY explode offset
        diagGeo.computeBoundingBox();
        const c = new THREE.Vector3();
        diagGeo.boundingBox?.getCenter(c);
        diagGeo.translate(-c.x, -c.y, -c.z);
        diag.position.copy(c);
        registerPart(diag, {
          name: `Diagonal Tension Web D${sideIdx + 1}-${i + 1}`,
          category: 'Superstructure',
          materialGrade: 'ASTM A992 Structural Steel',
          dimensionsM: [1.85, 2.25, 0.15],
          fillFactor: 0.12,
          baseY: c.y,
          explodeWeight: 1.85,
        });
      }
    });

    // 6. Roof Transverse Purlins & Translucent Skylight Canopy
    [-4.5, -1.5, 1.5, 4.5].forEach((px, idx) => {
      const purlin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 4.3), accentSteelMat);
      purlin.position.set(px, 5.45, 0);
      registerPart(purlin, {
        name: `Roof Portal Bracing Strut RB-${idx + 1}`,
        category: 'Superstructure',
        materialGrade: 'ASTM A992 Structural Steel',
        dimensionsM: [0.18, 0.18, 4.3],
        baseY: 5.45,
        explodeWeight: 2.6,
      });
    });

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.1, 4.6), glassMat);
    canopy.position.set(0, 5.65, 0);
    registerPart(canopy, {
      name: 'Polycarbonate Skylight Canopy',
      category: 'Envelope & Safety',
      materialGrade: 'Tempered Architectural Glazing',
      dimensionsM: [12.2, 0.1, 4.6],
      baseY: 5.65,
      explodeWeight: 3.1,
    });
  }

  const stats = summarizeAssemblyStats(parts);
  return { root, parts, stats, selectableMeshes, materials };
}
