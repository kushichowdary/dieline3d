export type SampleStyle = 'cad' | 'printed';

export interface UVRect {
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

export interface PixelBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface PanelUVMap {
  front: UVRect;
  leftSide: UVRect;
  rightSide: UVRect;
  back: UVRect;
  glueFlap: UVRect;
  topLid: UVRect;
  topTuck: UVRect;
  bottomBase: UVRect;
  bottomTuck: UVRect;
  topLeftDust: UVRect;
  topRightDust: UVRect;
  bottomLeftDust: UVRect;
  bottomRightDust: UVRect;
}

export interface BoxDimensions {
  /** Normalized Three.js world units */
  width: number;
  height: number;
  depth: number;
  dustFlapHeight: number;
  tuckFlapHeight: number;
  glueFlapWidth: number;
  thickness: number;
  /** Approximate real-world scale ratio (mm equivalents based on 180mm reference height) */
  displayMm: {
    width: number;
    height: number;
    depth: number;
    dustFlap: number;
    tuckFlap: number;
    glueFlap: number;
    caliper: number;
  };
}

export interface ParsedDieline {
  id: string;
  sourceName: string;
  isSample: boolean;
  sampleStyle?: SampleStyle;
  sourceCanvas: HTMLCanvasElement;
  imageWidth: number;
  imageHeight: number;
  cutBounds: PixelBounds;
  verticalCreases: number[]; // [x1, x2, x3, x4] in pixel space
  horizontalCreases: number[]; // [y1, y2, y3, y4] in pixel space
  xEdges: number[]; // [x0, x1, x2, x3, x4, x5]
  yEdges: number[]; // [y0, y1, y2, y3, y4, y5]
  verticalProfile: number[]; // normalized 0..1 projection values across width
  horizontalProfile: number[]; // normalized 0..1 projection values across height
  dimensions: BoxDimensions;
  uvs: PanelUVMap;
  cutPixelsFound: number;
  creasePixelsFound: number;
  detectionStatus: 'exact' | 'partial' | 'fallback';
  detectionNote: string;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isRedCutPixel(r: number, g: number, b: number, a: number): boolean {
  if (a < 110) return false;
  return r > 150 && r - g > 50 && r - b > 50;
}

function isCreasePixel(r: number, g: number, b: number, a: number): boolean {
  if (a < 110) return false;
  const isGreen = g > 125 && g - r > 35 && g - b > 10;
  const isBlue = b > 125 && b - r > 35 && b - g > 8;
  return isGreen || isBlue;
}

/**
 * Finds local peak clusters along a 1D projection profile and returns up to `targetCount`
 * strongest well-separated peak coordinates (in absolute canvas pixels).
 */
function findProfilePeaks(
  profile: Float32Array,
  offset: number,
  threshold: number,
  minDistance: number,
  targetCount: number,
): number[] {
  const n = profile.length;
  if (n < 5) return [];

  // Smooth slightly with 3-tap box kernel to merge double-stroke lines cleanly
  const smooth = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = profile[Math.max(0, i - 1)];
    const b = profile[i];
    const c = profile[Math.min(n - 1, i + 1)];
    smooth[i] = (a + b * 2 + c) * 0.25;
  }

  let maxVal = 0;
  for (let i = 0; i < n; i++) {
    if (smooth[i] > maxVal) maxVal = smooth[i];
  }
  if (maxVal < threshold) return [];

  // Ignore extreme outer boundary pixels (which may touch red cut lines or margin bleed)
  const edgeMargin = Math.max(4, Math.floor(n * 0.03));

  // Cluster contiguous runs above relative threshold
  const relThreshold = Math.max(threshold, maxVal * 0.16);
  const clusters: { pos: number; score: number }[] = [];

  let i = edgeMargin;
  while (i < n - edgeMargin) {
    if (smooth[i] >= relThreshold) {
      let weightedSum = 0;
      let weightTotal = 0;
      let peakScore = 0;
      while (i < n - edgeMargin && smooth[i] >= relThreshold) {
        weightedSum += i * smooth[i];
        weightTotal += smooth[i];
        if (smooth[i] > peakScore) peakScore = smooth[i];
        i++;
      }
      if (weightTotal > 0) {
        clusters.push({ pos: weightedSum / weightTotal, score: peakScore });
      }
    } else {
      i++;
    }
  }

  // Sort by peak score descending and greedily select non-overlapping peaks
  clusters.sort((a, b) => b.score - a.score);
  const selected: number[] = [];
  for (const c of clusters) {
    if (selected.every((p) => Math.abs(p - c.pos) >= minDistance)) {
      selected.push(c.pos);
      if (selected.length === targetCount) break;
    }
  }

  selected.sort((a, b) => a - b);
  return selected.map((p) => Math.round(offset + p));
}

function pixelRectToUV(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  imgW: number,
  imgH: number,
): UVRect {
  return {
    u0: clamp(x0 / imgW, 0, 1),
    u1: clamp(x1 / imgW, 0, 1),
    v0: clamp(1 - y1 / imgH, 0, 1),
    v1: clamp(1 - y0 / imgH, 0, 1),
  };
}

/**
 * Normalizes a loaded image or canvas into a crisp offscreen canvas capped at `maxDim`.
 */
function rasterizeToCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  maxDim = 1600,
): HTMLCanvasElement {
  const srcW =
    source instanceof HTMLCanvasElement
      ? source.width
      : source.naturalWidth || source.width || 1200;
  const srcH =
    source instanceof HTMLCanvasElement
      ? source.height
      : source.naturalHeight || source.height || 900;

  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const width = Math.max(64, Math.round(srcW * scale));
  const height = Math.max(64, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
  }
  return canvas;
}

/**
 * Draws a standard Straight Tuck-End (STE) carton dieline procedurally on a canvas.
 * Supports either pure CAD linework or realistic printed packaging graphics overlaid with lines.
 */
export function generateSampleDielineCanvas(style: SampleStyle = 'cad'): HTMLCanvasElement {
  const width = 1400;
  const height = 1040;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Clean paper stock background
  ctx.fillStyle = '#f8f9fa';
  ctx.fillRect(0, 0, width, height);

  // Subtle registration grid in CAD mode
  if (style === 'cad') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
    ctx.lineWidth = 1;
    for (let x = 40; x < width; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 40; y < height; y += 40) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  }

  // Exact Straight Tuck-End proportions (px)
  // Layout horizontally: [Left Side D] | [Front W] | [Right Side D] | [Back W] | [Glue Flap G]
  const D = 210;
  const W = 380;
  const G = 58;
  const H = 480;
  const tuckH = 74;
  const dustH = Math.round(D * 0.62); // ~130px, fits cleanly inside lid depth

  const totalW = D + W + D + W + G; // 1238
  const totalH = tuckH + D + H + D + tuckH; // 1048 -> scale to fit margin

  const scale = 0.88;
  const sD = Math.round(D * scale);
  const sW = Math.round(W * scale);
  const sG = Math.round(G * scale);
  const sH = Math.round(H * scale);
  const sTuck = Math.round(tuckH * scale);
  const sDust = Math.round(dustH * scale);

  const startX = Math.round((width - totalW * scale) / 2);
  const startY = Math.round((height - totalH * scale) / 2);

  const x0 = startX;
  const x1 = x0 + sD;
  const x2 = x1 + sW;
  const x3 = x2 + sD;
  const x4 = x3 + sW;
  const x5 = x4 + sG;

  const y0 = startY;
  const y1 = y0 + sTuck;
  const y2 = y1 + sD;
  const y3 = y2 + sH;
  const y4 = y3 + sD;
  const y5 = y4 + sTuck;

  const glueSlope = Math.round(sG * 0.35);
  const dustTaper = Math.round(sD * 0.12);
  const dustShoulder = Math.round(sD * 0.12);
  const tuckRadius = Math.round(sTuck * 0.42);
  const tuckInset = Math.round(sW * 0.025);

  const traceOuterPath = (c: CanvasRenderingContext2D) => {
    c.beginPath();
    // Start at top-left of main band (x0, y2)
    c.moveTo(x0, y2);

    // Top-left dust flap
    c.lineTo(x0 + dustShoulder, y2 - sDust);
    c.lineTo(x1 - dustTaper, y2 - sDust);
    c.lineTo(x1, y2);

    // Top lid left edge -> Top tuck flap
    c.lineTo(x1, y1);
    c.lineTo(x1 + tuckInset, y1);
    c.lineTo(x1 + tuckInset, y0 + tuckRadius);
    c.quadraticCurveTo(x1 + tuckInset, y0, x1 + tuckInset + tuckRadius, y0);
    c.lineTo(x2 - tuckInset - tuckRadius, y0);
    c.quadraticCurveTo(x2 - tuckInset, y0, x2 - tuckInset, y0 + tuckRadius);
    c.lineTo(x2 - tuckInset, y1);
    c.lineTo(x2, y1);
    c.lineTo(x2, y2);

    // Top-right dust flap
    c.lineTo(x2 + dustTaper, y2 - sDust);
    c.lineTo(x3 - dustShoulder, y2 - sDust);
    c.lineTo(x3, y2);

    // Back panel top edge -> Glue flap
    c.lineTo(x4, y2);
    c.lineTo(x5, y2 + glueSlope);
    c.lineTo(x5, y3 - glueSlope);
    c.lineTo(x4, y3);

    // Bottom-right dust flap
    c.lineTo(x3, y3);
    c.lineTo(x3 - dustShoulder, y3 + sDust);
    c.lineTo(x2 + dustTaper, y3 + sDust);
    c.lineTo(x2, y3);

    // Bottom base -> Bottom tuck flap
    c.lineTo(x2, y4);
    c.lineTo(x2 - tuckInset, y4);
    c.lineTo(x2 - tuckInset, y5 - tuckRadius);
    c.quadraticCurveTo(x2 - tuckInset, y5, x2 - tuckInset - tuckRadius, y5);
    c.lineTo(x1 + tuckInset + tuckRadius, y5);
    c.quadraticCurveTo(x1 + tuckInset, y5, x1 + tuckInset, y5 - tuckRadius);
    c.lineTo(x1 + tuckInset, y4);
    c.lineTo(x1, y4);
    c.lineTo(x1, y3);

    // Bottom-left dust flap
    c.lineTo(x1 - dustTaper, y3 + sDust);
    c.lineTo(x0 + dustShoulder, y3 + sDust);
    c.lineTo(x0, y3);

    c.closePath();
  };

  // Fill carton interior background
  traceOuterPath(ctx);
  if (style === 'printed') {
    ctx.fillStyle = '#f2ede4';
  } else {
    ctx.fillStyle = '#ffffff';
  }
  ctx.fill();

  // Clip artwork inside outer silhouette
  if (style === 'printed') {
    ctx.save();
    traceOuterPath(ctx);
    ctx.clip();

    // Base editorial band color: warm alabaster upper, deep forest charcoal lower
    const splitY = y2 + Math.round(sH * 0.62);
    ctx.fillStyle = '#182622';
    ctx.fillRect(x0, splitY, x4 - x0, y3 - splitY);

    // Left Side Panel (D x H) — muted sage accent stripe & specs
    ctx.fillStyle = '#2d473e';
    ctx.fillRect(x0, y2, sD, sH);
    ctx.fillStyle = '#d4a373';
    ctx.fillRect(x0, y2 + Math.round(sH * 0.62), sD, 5);

    ctx.save();
    ctx.fillStyle = '#e7e2d5';
    ctx.font = '600 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ORIGINS', x0 + sD / 2, y2 + 64);
    ctx.fillStyle = 'rgba(231, 226, 213, 0.78)';
    ctx.font = '400 12px "JetBrains Mono", monospace';
    ctx.fillText('LOT 2026-04', x0 + sD / 2, y2 + 94);
    ctx.fillText('NET WT 250G', x0 + sD / 2, y2 + 114);
    ctx.fillText('ROAST: MEDIUM', x0 + sD / 2, y2 + 134);

    // Small minimal emblem ring
    ctx.strokeStyle = '#d4a373';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x0 + sD / 2, y2 + 210, 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#d4a373';
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.fillText('04', x0 + sD / 2, y2 + 215);

    ctx.fillStyle = 'rgba(231, 226, 213, 0.85)';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillText('100% RECYCLABLE', x0 + sD / 2, y3 - 54);
    ctx.fillText('FSC PAPERBOARD', x0 + sD / 2, y3 - 34);
    ctx.restore();

    // Front Panel (W x H) — Hero Retail Face
    ctx.fillStyle = '#d4a373';
    ctx.fillRect(x1, splitY - 5, sW, 5);

    // Geometric botanical/architectural graphic motif on front upper
    ctx.strokeStyle = 'rgba(24, 38, 34, 0.14)';
    ctx.lineWidth = 1.5;
    for (let r = 36; r <= 120; r += 28) {
      ctx.beginPath();
      ctx.arc(x1 + sW / 2, y2 + 145, r, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
    }

    ctx.fillStyle = '#182622';
    ctx.textAlign = 'center';
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText('ATELIER ROASTERS', x1 + sW / 2, y2 + 58);

    ctx.font = '700 48px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('VERDANT', x1 + sW / 2, y2 + 128);
    ctx.fillStyle = '#2d473e';
    ctx.font = '500 22px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Single Origin Reserve', x1 + sW / 2, y2 + 166);

    // Subtle line rule
    ctx.fillStyle = '#182622';
    ctx.fillRect(x1 + sW / 2 - 36, y2 + 190, 72, 2);

    ctx.fillStyle = '#475569';
    ctx.font = '500 13px "JetBrains Mono", monospace';
    ctx.fillText('YIRGACHEFFE · WASHED', x1 + sW / 2, y2 + 220);

    // Lower front dark block copy
    ctx.fillStyle = '#d4a373';
    ctx.font = '600 12px "JetBrains Mono", monospace';
    ctx.fillText('TASTING NOTES', x1 + sW / 2, splitY + 46);
    ctx.fillStyle = '#f2ede4';
    ctx.font = '500 18px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Bergamot · White Peach · Cocoa', x1 + sW / 2, splitY + 78);
    ctx.fillStyle = 'rgba(242, 237, 228, 0.65)';
    ctx.font = '500 12px "JetBrains Mono", monospace';
    ctx.fillText('WHOLE BEAN  /  250 G  (8.8 OZ)', x1 + sW / 2, y3 - 30);

    // Right Side Panel (D x H) — Brewing ratios
    ctx.fillStyle = '#1e332c';
    ctx.fillRect(x2, y2, sD, sH);
    ctx.fillStyle = '#d4a373';
    ctx.fillRect(x2, splitY - 5, sD, 5);
    ctx.fillStyle = '#f2ede4';
    ctx.textAlign = 'center';
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.fillText('BREW SPEC', x2 + sD / 2, y2 + 62);
    ctx.fillStyle = 'rgba(242, 237, 228, 0.78)';
    ctx.font = '400 12px "JetBrains Mono", monospace';
    ctx.fillText('RATIO  1 : 16', x2 + sD / 2, y2 + 108);
    ctx.fillText('TEMP   94 °C', x2 + sD / 2, y2 + 132);
    ctx.fillText('TIME   2:45', x2 + sD / 2, y2 + 156);
    ctx.fillText('GRIND  MED', x2 + sD / 2, y2 + 180);

    ctx.fillStyle = '#d4a373';
    ctx.font = '600 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('94°', x2 + sD / 2, splitY + 62);
    ctx.fillStyle = 'rgba(242, 237, 228, 0.7)';
    ctx.font = '400 11px "JetBrains Mono", monospace';
    ctx.fillText('POUR OVER', x2 + sD / 2, splitY + 90);

    // Back Panel (W x H) — Narrative + Barcode
    ctx.fillStyle = '#182622';
    ctx.fillRect(x3, splitY, sW, y3 - splitY);
    ctx.fillStyle = '#d4a373';
    ctx.fillRect(x3, splitY - 5, sW, 5);

    ctx.fillStyle = '#182622';
    ctx.textAlign = 'left';
    ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Small-batch precision.', x3 + 34, y2 + 70);
    ctx.fillStyle = '#334155';
    ctx.font = '400 14px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('Harvested at 1,950m elevation and roasted', x3 + 34, y2 + 106);
    ctx.fillText('weekly on cast-iron drums for clarity,', x3 + 34, y2 + 128);
    ctx.fillText('aroma, and a clean honeyed finish.', x3 + 34, y2 + 150);

    ctx.fillStyle = '#182622';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText('ALTITUDE    1,950M', x3 + 34, y2 + 198);
    ctx.fillText('VARIETAL    HEIRLOOM', x3 + 34, y2 + 218);
    ctx.fillText('PROCESS     WASHED', x3 + 34, y2 + 238);

    // Crisp barcode on back panel lower right
    const bcX = x3 + 34;
    const bcY = splitY + 34;
    const bcW = 148;
    const bcH = 74;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bcX, bcY, bcW, bcH);
    ctx.fillStyle = '#0f172a';
    let barPos = bcX + 10;
    const bars = [2, 1, 3, 1, 2, 1, 1, 3, 2, 1, 2, 2, 1, 3, 1, 1, 2, 1, 3, 1, 2, 1, 2, 1, 1, 2];
    bars.forEach((w, idx) => {
      if (idx % 2 === 0) {
        ctx.fillRect(barPos, bcY + 8, w * 2, bcH - 24);
      }
      barPos += w * 2 + 1.5;
    });
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('0 84912 00412 8', bcX + bcW / 2, bcY + bcH - 5);

    ctx.fillStyle = 'rgba(242, 237, 228, 0.72)';
    ctx.textAlign = 'right';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillText('ROASTED IN PORTLAND', x4 - 30, splitY + 62);
    ctx.fillText('CARTON CODE STE-04', x4 - 30, splitY + 82);

    // Top Lid (Front-attached)
    ctx.fillStyle = '#182622';
    ctx.fillRect(x1, y1, sW, sD);
    ctx.fillStyle = '#d4a373';
    ctx.fillRect(x1 + 36, y1 + sD / 2 - 1, sW - 72, 2);
    ctx.fillStyle = '#f2ede4';
    ctx.textAlign = 'center';
    ctx.font = '700 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillText('VERDANT', x1 + sW / 2, y1 + sD / 2 - 16);
    ctx.fillStyle = '#d4a373';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.fillText('OPEN TOP FLAP', x1 + sW / 2, y1 + sD / 2 + 26);

    // Bottom Base
    ctx.fillStyle = '#e5ded2';
    ctx.fillRect(x1, y3, sW, sD);
    ctx.fillStyle = '#334155';
    ctx.textAlign = 'center';
    ctx.font = '500 12px "JetBrains Mono", monospace';
    ctx.fillText('ATELIER ROASTERS · STE-114×63×144', x1 + sW / 2, y3 + sD / 2);

    // Glue flap hatching hint
    ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.fillRect(x4, y2, sG, sH);
    ctx.restore();
  } else {
    // Clean CAD dimension annotations on panels
    ctx.fillStyle = '#64748b';
    ctx.font = '500 14px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('LEFT SIDE', (x0 + x1) / 2, (y2 + y3) / 2 - 6);
    ctx.fillText('FRONT PANEL', (x1 + x2) / 2, (y2 + y3) / 2 - 6);
    ctx.fillText('RIGHT SIDE', (x2 + x3) / 2, (y2 + y3) / 2 - 6);
    ctx.fillText('BACK PANEL', (x3 + x4) / 2, (y2 + y3) / 2 - 6);
    ctx.fillText('TOP LID', (x1 + x2) / 2, (y1 + y2) / 2 + 4);
    ctx.fillText('BOTTOM BASE', (x1 + x2) / 2, (y3 + y4) / 2 + 4);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '400 11px "JetBrains Mono", monospace';
    ctx.fillText(`${sD} px`, (x0 + x1) / 2, (y2 + y3) / 2 + 16);
    ctx.fillText(`${sW} × ${sH} px`, (x1 + x2) / 2, (y2 + y3) / 2 + 16);
    ctx.fillText(`${sD} px`, (x2 + x3) / 2, (y2 + y3) / 2 + 16);
    ctx.fillText(`${sW} × ${sH} px`, (x3 + x4) / 2, (y2 + y3) / 2 + 16);
    ctx.fillText('DUST', (x0 + x1) / 2, y2 - sDust / 2 + 4);
    ctx.fillText('DUST', (x2 + x3) / 2, y2 - sDust / 2 + 4);
    ctx.fillText('DUST', (x0 + x1) / 2, y3 + sDust / 2 + 4);
    ctx.fillText('DUST', (x2 + x3) / 2, y3 + sDust / 2 + 4);
    ctx.fillText('TUCK FLAP', (x1 + x2) / 2, (y0 + y1) / 2 + 4);
    ctx.fillText('TUCK FLAP', (x1 + x2) / 2, (y4 + y5) / 2 + 4);

    ctx.save();
    ctx.translate((x4 + x5) / 2 + 4, (y2 + y3) / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText('GLUE FLAP', 0, 0);
    ctx.restore();
  }

  // Draw crisp GREEN crease lines (#22c55e) — drawn solidly for clean projection scanning
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 4;
  ctx.setLineDash([]);

  const drawLine = (ax: number, ay: number, bx: number, by: number) => {
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  };

  // Vertical crease lines (x1, x2, x3, x4)
  drawLine(x1, y2, x1, y3);
  drawLine(x2, y2, x2, y3);
  drawLine(x3, y2, x3, y3);
  drawLine(x4, y2, x4, y3);

  // Horizontal crease lines (y1, y2, y3, y4)
  drawLine(x1, y1, x2, y1);
  drawLine(x0, y2, x3, y2);
  drawLine(x0, y3, x3, y3);
  drawLine(x1, y4, x2, y4);

  // Draw crisp RED outer cut contour (#ef4444)
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 4;
  traceOuterPath(ctx);
  ctx.stroke();

  return canvas;
}

/**
 * Parses a rasterized dieline canvas by detecting red cut bounds and green/blue crease
 * projection peaks, then extracts normalized 3D box dimensions and exact UV rectangles.
 */
export function parseDielineCanvas(
  sourceCanvas: HTMLCanvasElement,
  sourceName: string,
  options?: { isSample?: boolean; sampleStyle?: SampleStyle },
): ParsedDieline {
  const imgW = sourceCanvas.width;
  const imgH = sourceCanvas.height;
  const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context for dieline parsing.');
  }

  const imageData = ctx.getImageData(0, 0, imgW, imgH);
  const data = imageData.data;

  // 1. Scan for red cut pixels to locate outer bounding box
  let minX = imgW;
  let minY = imgH;
  let maxX = 0;
  let maxY = 0;
  let cutPixelsFound = 0;
  let creasePixelsFound = 0;

  for (let y = 0; y < imgH; y++) {
    const rowOffset = y * imgW * 4;
    for (let x = 0; x < imgW; x++) {
      const idx = rowOffset + x * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];

      if (isRedCutPixel(r, g, b, a)) {
        cutPixelsFound++;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      } else if (isCreasePixel(r, g, b, a)) {
        creasePixelsFound++;
      }
    }
  }

  let usedCutFallback = false;
  if (cutPixelsFound < 30 || maxX - minX < 40 || maxY - minY < 40) {
    usedCutFallback = true;
    // Try non-white content bounds before falling back to padded image
    let cMinX = imgW;
    let cMinY = imgH;
    let cMaxX = 0;
    let cMaxY = 0;
    let nonBgCount = 0;
    for (let y = 0; y < imgH; y++) {
      const rowOffset = y * imgW * 4;
      for (let x = 0; x < imgW; x++) {
        const idx = rowOffset + x * 4;
        const lum = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
        if (data[idx + 3] > 60 && lum < 240) {
          nonBgCount++;
          if (x < cMinX) cMinX = x;
          if (x > cMaxX) cMaxX = x;
          if (y < cMinY) cMinY = y;
          if (y > cMaxY) cMaxY = y;
        }
      }
    }
    if (nonBgCount > 100 && cMaxX - cMinX > 40 && cMaxY - cMinY > 40) {
      minX = cMinX;
      minY = cMinY;
      maxX = cMaxX;
      maxY = cMaxY;
    } else {
      minX = Math.round(imgW * 0.05);
      minY = Math.round(imgH * 0.05);
      maxX = Math.round(imgW * 0.95);
      maxY = Math.round(imgH * 0.95);
    }
  }

  const bboxW = Math.max(40, maxX - minX);
  const bboxH = Math.max(40, maxY - minY);

  // 2. Compute horizontal & vertical projection profiles of green/blue crease pixels
  const vRaw = new Float32Array(bboxW + 1);
  const hRaw = new Float32Array(bboxH + 1);

  for (let y = minY; y <= maxY; y++) {
    const rowOffset = y * imgW * 4;
    for (let x = minX; x <= maxX; x++) {
      const idx = rowOffset + x * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];
      if (isCreasePixel(r, g, b, a)) {
        vRaw[x - minX] += 1;
        hRaw[y - minY] += 1;
      }
    }
  }

  let vMax = 1;
  for (let i = 0; i < vRaw.length; i++) if (vRaw[i] > vMax) vMax = vRaw[i];
  let hMax = 1;
  for (let i = 0; i < hRaw.length; i++) if (hRaw[i] > hMax) hMax = hRaw[i];

  // Downsample profiles for clean optional UI display
  const verticalProfile: number[] = [];
  const vBins = 120;
  for (let b = 0; b < vBins; b++) {
    const s = Math.floor((b / vBins) * vRaw.length);
    const e = Math.min(vRaw.length, Math.floor(((b + 1) / vBins) * vRaw.length) + 1);
    let peak = 0;
    for (let i = s; i < e; i++) peak = Math.max(peak, vRaw[i]);
    verticalProfile.push(peak / vMax);
  }

  const horizontalProfile: number[] = [];
  const hBins = 100;
  for (let b = 0; b < hBins; b++) {
    const s = Math.floor((b / hBins) * hRaw.length);
    const e = Math.min(hRaw.length, Math.floor(((b + 1) / hBins) * hRaw.length) + 1);
    let peak = 0;
    for (let i = s; i < e; i++) peak = Math.max(peak, hRaw[i]);
    horizontalProfile.push(peak / hMax);
  }

  // Locate primary crease line peaks inside cut bounds
  const minVGap = Math.max(12, Math.floor(bboxW * 0.035));
  const minHGap = Math.max(12, Math.floor(bboxH * 0.045));
  const vThreshold = Math.max(4, bboxH * 0.06);
  const hThreshold = Math.max(4, bboxW * 0.06);

  const detectedV = findProfilePeaks(vRaw, minX, vThreshold, minVGap, 4);
  const detectedH = findProfilePeaks(hRaw, minY, hThreshold, minHGap, 4);

  // Standard STE fallback ratios within [minX..maxX] and [minY..maxY]
  const defaultV = [
    minX + bboxW * 0.17,
    minX + bboxW * 0.475,
    minX + bboxW * 0.645,
    minX + bboxW * 0.95,
  ].map(Math.round);

  const defaultH = [
    minY + bboxH * 0.072,
    minY + bboxH * 0.275,
    minY + bboxH * 0.725,
    minY + bboxH * 0.928,
  ].map(Math.round);

  const vCreases = detectedV.length === 4 ? detectedV : defaultV;
  const hCreases = detectedH.length === 4 ? detectedH : defaultH;

  let detectionStatus: 'exact' | 'partial' | 'fallback' = 'exact';
  let detectionNote = 'Detected red cut contour and all 4 vertical & 4 horizontal crease lines.';

  if (usedCutFallback && (detectedV.length < 4 || detectedH.length < 4)) {
    detectionStatus = 'fallback';
    detectionNote =
      'No red cut or green/blue crease lines found. Using estimated bounds with standard straight tuck-end ratios.';
  } else if (usedCutFallback) {
    detectionStatus = 'partial';
    detectionNote =
      'Crease lines detected, but outer red cut line was missing. Bounds estimated from image content.';
  } else if (detectedV.length < 4 || detectedH.length < 4) {
    detectionStatus = 'partial';
    detectionNote = `Cut contour detected (${detectedV.length}/4 vertical, ${detectedH.length}/4 horizontal creases). Interpolated missing fold axes.`;
  }

  const x0 = minX;
  const [x1, x2, x3, x4] = vCreases;
  const x5 = maxX;

  const y0 = minY;
  const [y1, y2, y3, y4] = hCreases;
  const y5 = maxY;

  // Compute physical panel dimensions in pixel space
  const leftSidePx = Math.max(12, x1 - x0);
  const frontPx = Math.max(20, x2 - x1);
  const rightSidePx = Math.max(12, x3 - x2);
  const backPx = Math.max(20, x4 - x3);
  const gluePx = clamp(x5 - x4, 8, Math.max(20, leftSidePx * 0.45));

  const topTuckPx = clamp(y1 - y0, 12, Math.max(24, (y2 - y1) * 0.65));
  const topLidPx = Math.max(16, y2 - y1);
  const bodyHeightPx = Math.max(30, y3 - y2);
  const bottomBasePx = Math.max(16, y4 - y3);
  const bottomTuckPx = clamp(y5 - y4, 12, Math.max(24, (y4 - y3) * 0.65));

  // Average paired sides for watertight 3D assembly
  const widthPx = (frontPx + backPx) * 0.5;
  const depthPx = (leftSidePx + rightSidePx + topLidPx + bottomBasePx) * 0.25;
  const tuckPx = (topTuckPx + bottomTuckPx) * 0.5;
  const dustPx = Math.min(depthPx * 0.62, topLidPx * 0.85, bottomBasePx * 0.85);

  // Normalize so the central body height = 3.2 Three.js world units
  const worldScale = 3.2 / bodyHeightPx;
  const width = Number((widthPx * worldScale).toFixed(4));
  const height = Number((bodyHeightPx * worldScale).toFixed(4));
  const depth = Number((depthPx * worldScale).toFixed(4));
  const tuckFlapHeight = Number((tuckPx * worldScale).toFixed(4));
  const dustFlapHeight = Number((dustPx * worldScale).toFixed(4));
  const glueFlapWidth = Number((gluePx * worldScale).toFixed(4));
  const thickness = 0.024; // Crisp, visible 3D cardboard caliper without visual bloat

  // Real-world mm readout assuming 150 mm carton height reference
  const mmScale = 150 / bodyHeightPx;
  const displayMm = {
    width: Math.round(widthPx * mmScale),
    height: Math.round(bodyHeightPx * mmScale),
    depth: Math.round(depthPx * mmScale),
    dustFlap: Math.round(dustPx * mmScale),
    tuckFlap: Math.round(tuckPx * mmScale),
    glueFlap: Math.round(gluePx * mmScale),
    caliper: 0.45,
  };

  // Exact UV rectangles matching the 2D dieline image
  const uvs: PanelUVMap = {
    leftSide: pixelRectToUV(x0, y2, x1, y3, imgW, imgH),
    front: pixelRectToUV(x1, y2, x2, y3, imgW, imgH),
    rightSide: pixelRectToUV(x2, y2, x3, y3, imgW, imgH),
    back: pixelRectToUV(x3, y2, x4, y3, imgW, imgH),
    glueFlap: pixelRectToUV(x4, y2, x5, y3, imgW, imgH),
    topLid: pixelRectToUV(x1, y1, x2, y2, imgW, imgH),
    topTuck: pixelRectToUV(x1, y0, x2, y1, imgW, imgH),
    bottomBase: pixelRectToUV(x1, y3, x2, y4, imgW, imgH),
    bottomTuck: pixelRectToUV(x1, y4, x2, y5, imgW, imgH),
    topLeftDust: pixelRectToUV(x0, y2 - dustPx, x1, y2, imgW, imgH),
    topRightDust: pixelRectToUV(x2, y2 - dustPx, x3, y2, imgW, imgH),
    bottomLeftDust: pixelRectToUV(x0, y3, x1, y3 + dustPx, imgW, imgH),
    bottomRightDust: pixelRectToUV(x2, y3, x3, y3 + dustPx, imgW, imgH),
  };

  return {
    id: `${sourceName}-${Date.now()}`,
    sourceName,
    isSample: options?.isSample ?? false,
    sampleStyle: options?.sampleStyle,
    sourceCanvas,
    imageWidth: imgW,
    imageHeight: imgH,
    cutBounds: { minX, minY, maxX, maxY },
    verticalCreases: vCreases,
    horizontalCreases: hCreases,
    xEdges: [x0, x1, x2, x3, x4, x5],
    yEdges: [y0, y1, y2, y3, y4, y5],
    verticalProfile,
    horizontalProfile,
    dimensions: {
      width,
      height,
      depth,
      dustFlapHeight,
      tuckFlapHeight,
      glueFlapWidth,
      thickness,
      displayMm,
    },
    uvs,
    cutPixelsFound,
    creasePixelsFound,
    detectionStatus,
    detectionNote,
  };
}

/**
 * Loads an uploaded File (.png, .jpg, .svg) into an HTMLImageElement, rasterizes it
 * onto an offscreen canvas, and returns the parsed dieline result.
 */
export function parseDielineFile(file: File): Promise<ParsedDieline> {
  return new Promise((resolve, reject) => {
    const ext = file.name.toLowerCase();
    const isSvg = ext.endsWith('.svg') || file.type === 'image/svg+xml';
    const isValid =
      ext.endsWith('.png') ||
      ext.endsWith('.jpg') ||
      ext.endsWith('.jpeg') ||
      isSvg ||
      file.type.startsWith('image/png') ||
      file.type.startsWith('image/jpeg');

    if (!isValid) {
      reject(new Error('Unsupported file format. Please upload a PNG, JPG, or SVG dieline.'));
      return;
    }

    const decodeFromBlob = (blob: Blob) => {
      const objectUrl = URL.createObjectURL(blob);
      const img = new Image();
      img.crossOrigin = 'anonymous';

      img.onload = () => {
        try {
          const canvas = rasterizeToCanvas(img, 1400);
          URL.revokeObjectURL(objectUrl);
          const parsed = parseDielineCanvas(canvas, file.name, { isSample: false });
          resolve(parsed);
        } catch (err) {
          URL.revokeObjectURL(objectUrl);
          reject(err instanceof Error ? err : new Error('Failed to analyze dieline pixels.'));
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Could not decode the selected image. Verify the file is valid.'));
      };

      img.src = objectUrl;
    };

    if (isSvg) {
      file
        .text()
        .then((raw) => {
          const parser = new DOMParser();
          const doc = parser.parseFromString(raw, 'image/svg+xml');
          const svgEl = doc.querySelector('svg');
          if (!svgEl) {
            reject(new Error('Invalid SVG file: missing root <svg> element.'));
            return;
          }
          const hasW = svgEl.hasAttribute('width');
          const hasH = svgEl.hasAttribute('height');
          if (!hasW || !hasH) {
            const vb = svgEl.getAttribute('viewBox');
            if (vb) {
              const parts = vb.trim().split(/[\s,]+/).map(Number);
              if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
                const scale = 1400 / Math.max(parts[2], parts[3]);
                svgEl.setAttribute('width', String(Math.round(parts[2] * scale)));
                svgEl.setAttribute('height', String(Math.round(parts[3] * scale)));
              }
            } else {
              svgEl.setAttribute('width', '1400');
              svgEl.setAttribute('height', '1040');
            }
          }
          const serialized = new XMLSerializer().serializeToString(svgEl);
          decodeFromBlob(new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' }));
        })
        .catch(() => {
          decodeFromBlob(file);
        });
    } else {
      decodeFromBlob(file);
    }
  });
}

/**
 * Generates and parses the built-in procedural straight tuck-end sample dieline.
 */
export function loadSampleDieline(style: SampleStyle = 'cad'): ParsedDieline {
  const canvas = generateSampleDielineCanvas(style);
  const label =
    style === 'printed'
      ? 'sample_ste_verdant_printed.svg'
      : 'sample_ste_cad_layout.svg';
  return parseDielineCanvas(canvas, label, { isSample: true, sampleStyle: style });
}
