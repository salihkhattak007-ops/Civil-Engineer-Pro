import * as THREE from 'three';

export interface Studio3DTexturePack {
  concreteMap: THREE.CanvasTexture;
  concreteRoughnessMap: THREE.CanvasTexture;
  steelMap: THREE.CanvasTexture;
  asphaltMap: THREE.CanvasTexture;
  soilMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  dispose: () => void;
}

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context unavailable for procedural textures.');
  }
  return [canvas, ctx];
}

// Deterministic pseudo-random generator for clean, reproducible surface grain
function seededNoise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  maxAnisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

export function createStudio3DTexturePack(maxAnisotropy: number): Studio3DTexturePack {
  const rand = seededNoise(20260511);

  // 1. Formwork Architectural Concrete (Albedo + Roughness)
  const [concCanvas, concCtx] = makeCanvas(256, 256);
  concCtx.fillStyle = '#9aa5b4';
  concCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 2400; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    const shade = 135 + Math.floor(rand() * 44);
    concCtx.fillStyle = `rgba(${shade}, ${shade + 4}, ${shade + 10}, 0.28)`;
    concCtx.fillRect(x, y, 2, 2);
  }
  // Subtle formwork panel joints & tie-cone recesses
  concCtx.strokeStyle = 'rgba(51, 65, 85, 0.28)';
  concCtx.lineWidth = 1.5;
  for (let p = 0; p <= 256; p += 64) {
    concCtx.beginPath();
    concCtx.moveTo(p, 0);
    concCtx.lineTo(p, 256);
    concCtx.stroke();
    concCtx.beginPath();
    concCtx.moveTo(0, p);
    concCtx.lineTo(256, p);
    concCtx.stroke();
  }
  concCtx.fillStyle = 'rgba(30, 41, 59, 0.36)';
  for (let gx = 32; gx < 256; gx += 64) {
    for (let gy = 32; gy < 256; gy += 64) {
      concCtx.beginPath();
      concCtx.arc(gx, gy, 2.2, 0, Math.PI * 2);
      concCtx.fill();
    }
  }
  const concreteMap = configureTexture(concCanvas, true, maxAnisotropy, 2, 2);

  const [roughCanvas, roughCtx] = makeCanvas(256, 256);
  roughCtx.fillStyle = 'rgb(195, 195, 195)';
  roughCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    const v = 160 + Math.floor(rand() * 70);
    roughCtx.fillStyle = `rgb(${v},${v},${v})`;
    roughCtx.fillRect(x, y, 3, 3);
  }
  const concreteRoughnessMap = configureTexture(roughCanvas, false, maxAnisotropy, 2, 2);

  // 2. Brushed Structural Steel
  const [steelCanvas, steelCtx] = makeCanvas(256, 256);
  steelCtx.fillStyle = '#0ea5c6';
  steelCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const lum = Math.floor((rand() - 0.5) * 28);
    steelCtx.fillStyle =
      lum >= 0 ? `rgba(224, 242, 254, ${0.06 + rand() * 0.08})` : `rgba(12, 74, 110, ${0.08 + rand() * 0.08})`;
    steelCtx.fillRect(0, y, 256, 1.5);
  }
  const steelMap = configureTexture(steelCanvas, true, maxAnisotropy, 2, 2);

  // 3. Highway Asphalt Wearing Course with Subtle Lane Markings
  const [asphaltCanvas, asphaltCtx] = makeCanvas(256, 256);
  asphaltCtx.fillStyle = '#1f2937';
  asphaltCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3200; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    const v = 25 + Math.floor(rand() * 48);
    asphaltCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    asphaltCtx.fillRect(x, y, 2, 2);
  }
  // Yellow edge stripes & dashed centerline
  asphaltCtx.fillStyle = 'rgba(245, 158, 11, 0.88)';
  asphaltCtx.fillRect(14, 0, 5, 256);
  asphaltCtx.fillRect(237, 0, 5, 256);
  asphaltCtx.fillStyle = 'rgba(241, 245, 249, 0.85)';
  for (let y = 10; y < 256; y += 44) {
    asphaltCtx.fillRect(126, y, 4, 24);
  }
  const asphaltMap = configureTexture(asphaltCanvas, true, maxAnisotropy, 1, 2);

  // 4. Stratified Compacted Soil / Cut Embankment
  const [soilCanvas, soilCtx] = makeCanvas(256, 256);
  soilCtx.fillStyle = '#6f4e37';
  soilCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 6) {
    const tint = rand() > 0.5 ? 'rgba(139, 94, 60, 0.35)' : 'rgba(67, 44, 29, 0.35)';
    soilCtx.fillStyle = tint;
    soilCtx.fillRect(0, y, 256, 4);
  }
  for (let i = 0; i < 1600; i++) {
    const x = Math.floor(rand() * 256);
    const y = Math.floor(rand() * 256);
    soilCtx.fillStyle = rand() > 0.5 ? 'rgba(180, 145, 112, 0.28)' : 'rgba(42, 27, 17, 0.35)';
    soilCtx.fillRect(x, y, 2, 2);
  }
  const soilMap = configureTexture(soilCanvas, true, maxAnisotropy, 2, 1);

  // 5. Soft Radial Contact Shadow Plane
  const [shadowCanvas, shadowCtx] = makeCanvas(256, 256);
  const grad = shadowCtx.createRadialGradient(128, 128, 14, 128, 128, 124);
  grad.addColorStop(0, 'rgba(2, 6, 14, 0.72)');
  grad.addColorStop(0.55, 'rgba(2, 6, 14, 0.36)');
  grad.addColorStop(1, 'rgba(2, 6, 14, 0)');
  shadowCtx.fillStyle = grad;
  shadowCtx.fillRect(0, 0, 256, 256);
  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;
  contactShadowMap.needsUpdate = true;

  return {
    concreteMap,
    concreteRoughnessMap,
    steelMap,
    asphaltMap,
    soilMap,
    contactShadowMap,
    dispose: () => {
      concreteMap.dispose();
      concreteRoughnessMap.dispose();
      steelMap.dispose();
      asphaltMap.dispose();
      soilMap.dispose();
      contactShadowMap.dispose();
    },
  };
}
