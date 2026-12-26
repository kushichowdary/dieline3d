import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Box,
  CheckCircle2,
  Eye,
  EyeOff,
  FileImage,
  Info,
  Layers,
  Upload,
} from 'lucide-react';
import { MaterialMode } from '../three/boxBuilder';
import { ParsedDieline, SampleStyle } from '../utils/dielineParser';

interface SidebarProps {
  dieline: ParsedDieline;
  materialMode: MaterialMode;
  showLines: boolean;
  sampleStyle: SampleStyle;
  isParsing: boolean;
  uploadError: string | null;
  onFileSelected: (file: File) => void;
  onLoadSample: (style: SampleStyle) => void;
  onMaterialChange: (mode: MaterialMode) => void;
  onShowLinesChange: (show: boolean) => void;
}

function buildSparklinePath(profile: number[], width: number, height: number): string {
  if (!profile.length) return '';
  const step = width / Math.max(1, profile.length - 1);
  let d = `M 0 ${height}`;
  for (let i = 0; i < profile.length; i++) {
    const x = i * step;
    const y = height - Math.max(0, Math.min(1, profile[i])) * (height - 2);
    d += ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  d += ` L ${width} ${height} Z`;
  return d;
}

export const Sidebar: React.FC<SidebarProps> = ({
  dieline,
  materialMode,
  showLines,
  sampleStyle,
  isParsing,
  uploadError,
  onFileSelected,
  onLoadSample,
  onMaterialChange,
  onShowLinesChange,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showDetectionOverlay, setShowDetectionOverlay] = useState(true);

  const vSparkPath = useMemo(
    () => buildSparklinePath(dieline.verticalProfile, 128, 26),
    [dieline.verticalProfile],
  );
  const hSparkPath = useMemo(
    () => buildSparklinePath(dieline.horizontalProfile, 128, 26),
    [dieline.horizontalProfile],
  );

  // Draw the 2D dieline preview with detected cut (red) and crease (viridian / brass) overlays
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const targetW = 300;
    const aspect = dieline.imageHeight / Math.max(1, dieline.imageWidth);
    const targetH = Math.max(150, Math.min(240, Math.round(targetW * aspect)));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = targetW * dpr;
    canvas.height = targetH * dpr;
    canvas.style.width = '100%';
    canvas.style.height = 'auto';

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, targetW, targetH);

    ctx.fillStyle = '#0e1011';
    ctx.fillRect(0, 0, targetW, targetH);

    const pad = 8;
    const availW = targetW - pad * 2;
    const availH = targetH - pad * 2;
    const scale = Math.min(availW / dieline.imageWidth, availH / dieline.imageHeight);
    const drawW = dieline.imageWidth * scale;
    const drawH = dieline.imageHeight * scale;
    const ox = (targetW - drawW) / 2;
    const oy = (targetH - drawH) / 2;

    ctx.drawImage(dieline.sourceCanvas, ox, oy, drawW, drawH);

    if (showDetectionOverlay) {
      const toX = (px: number) => ox + px * scale;
      const toY = (py: number) => oy + py * scale;

      const { minX, minY, maxX, maxY } = dieline.cutBounds;
      const bx = toX(minX);
      const by = toY(minY);
      const bw = toX(maxX) - bx;
      const bh = toY(maxY) - by;

      ctx.save();
      // Detected vertical crease projection lines (viridian green)
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.88)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      for (const vx of dieline.verticalCreases) {
        const sx = toX(vx);
        ctx.beginPath();
        ctx.moveTo(sx, by);
        ctx.lineTo(sx, by + bh);
        ctx.stroke();
      }

      // Detected horizontal crease projection lines (warm amber brass)
      ctx.strokeStyle = 'rgba(230, 162, 60, 0.9)';
      for (const hy of dieline.horizontalCreases) {
        const sy = toY(hy);
        ctx.beginPath();
        ctx.moveTo(bx, sy);
        ctx.lineTo(bx + bw, sy);
        ctx.stroke();
      }

      // Detected red outer cut bounding box
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(bx, by, bw, bh);

      // Corner registration ticks on outer cut bbox
      ctx.setLineDash([]);
      ctx.lineWidth = 2;
      const t = 7;
      const corners: [number, number, number, number][] = [
        [bx, by, 1, 1],
        [bx + bw, by, -1, 1],
        [bx, by + bh, 1, -1],
        [bx + bw, by + bh, -1, -1],
      ];
      for (const [cx, cy, dx, dy] of corners) {
        ctx.beginPath();
        ctx.moveTo(cx, cy + dy * t);
        ctx.lineTo(cx, cy);
        ctx.lineTo(cx + dx * t, cy);
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [dieline, showDetectionOverlay]);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onFileSelected(file);
    }
  };

  const mm = dieline.dimensions.displayMm;
  const bboxW = dieline.cutBounds.maxX - dieline.cutBounds.minX;
  const bboxH = dieline.cutBounds.maxY - dieline.cutBounds.minY;

  return (
    <aside className="liquid-glass-shell flex h-full w-full flex-col rounded-3xl">
      {/* Static frosted smoked-acetate backdrop decoupled from scrolling content */}
      <div aria-hidden="true" className="liquid-glass-backdrop" />

      {/* Brand Header */}
      <div className="relative z-10 flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-[#f4bd62]/45 bg-gradient-to-br from-[#f4bd62]/30 via-[#d98a26]/15 to-transparent text-[#fff4d8] shadow-[inset_0_1px_0_rgba(255,250,238,0.5)]">
            <Box className="h-4 w-4" />
          </div>
          <span className="text-[16px] font-semibold tracking-tight text-[#f5f2eb] whitespace-nowrap">
            Dieline3D
          </span>
        </div>
        <span className="font-mono text-[10px] tracking-wide text-[#f4bd62]/80 whitespace-nowrap">
          STE-04
        </span>
      </div>

      {/* GPU-composited Smooth Scrollable Body */}
      <div className="cad-scroll relative z-10 flex-1 px-5 py-4">
        {/* Section 1: Upload & Sample */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[#f5f2eb]">Dieline Input</h2>
            <span className="font-mono text-[10px] text-[#8f897e]">PNG · JPG · SVG</span>
          </div>

          {/* Drag & Drop Zone */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`group flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-5 text-center transition-all focus-visible:outline-2 focus-visible:outline-amber-300 ${
              isDragging
                ? 'border-[#f4bd62] bg-[#e6a23c]/15 shadow-[inset_0_0_24px_rgba(230,162,60,0.18)]'
                : 'liquid-glass-well border-white/18 hover:border-[#f4bd62]/55 hover:bg-white/[0.04]'
            }`}
          >
            <Upload
              className={`mb-2 h-5 w-5 transition-colors ${
                isDragging ? 'text-[#f4bd62]' : 'text-[#c9c3b8] group-hover:text-[#f4bd62]'
              }`}
            />
            <p className="text-xs font-medium text-[#f5f2eb]">
              {isParsing ? 'Analyzing dieline pixels…' : 'Drop dieline file or click to browse'}
            </p>
            <p className="mt-1 text-[11px] text-[#8f897e]">
              Red cut contour · Green/blue fold creases
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".png,.jpg,.jpeg,.svg,image/png,image/jpeg,image/svg+xml"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onFileSelected(file);
                e.target.value = '';
              }}
            />
          </div>

          {uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-400/40 bg-red-500/15 px-3 py-2 text-[11px] leading-relaxed text-red-100"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-300" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* Sample Generator Row */}
          <div className="space-y-2.5 pt-0.5">
            <button
              type="button"
              onClick={() => onLoadSample(sampleStyle)}
              className="liquid-glass-btn flex w-full cursor-pointer items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-medium text-[#f5f2eb] focus-visible:outline-2 focus-visible:outline-amber-300 whitespace-nowrap"
            >
              <FileImage className="h-3.5 w-3.5 text-[#f4bd62]" />
              Load Sample Dieline
            </button>

            <div className="liquid-glass-well grid grid-cols-2 gap-1 rounded-full p-1">
              {(
                [
                  { id: 'cad', label: 'CAD Linework' },
                  { id: 'printed', label: 'Printed Artwork' },
                ] as { id: SampleStyle; label: string }[]
              ).map((opt) => {
                const active = dieline.isSample && sampleStyle === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onLoadSample(opt.id)}
                    className={`cursor-pointer rounded-full px-2 py-1.5 text-[11px] font-medium transition-all whitespace-nowrap ${
                      active
                        ? 'liquid-glass-tab-active text-[#fffaf0]'
                        : 'text-[#c9c3b8]/75 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <hr className="liquid-divider my-4" />

        {/* Section 2: 2D Dieline Preview & Real Signal Projection Histograms */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[#f5f2eb]">2D Detection Preview</h2>
            <button
              type="button"
              onClick={() => setShowDetectionOverlay((v) => !v)}
              className="flex cursor-pointer items-center gap-1 text-[11px] text-[#c9c3b8] transition-colors hover:text-white whitespace-nowrap"
            >
              {showDetectionOverlay ? (
                <>
                  <Eye className="h-3 w-3 text-[#f4bd62]" /> Overlay on
                </>
              ) : (
                <>
                  <EyeOff className="h-3 w-3" /> Overlay off
                </>
              )}
            </button>
          </div>

          <div className="liquid-glass-well overflow-hidden rounded-2xl p-1">
            <canvas
              ref={previewCanvasRef}
              className="mx-auto block w-full rounded-xl"
              aria-label="Parsed 2D dieline preview with detected cut and crease overlay"
            />
          </div>

          {/* Inline Legend + Dimensions */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#c9c3b8]/85">
            <div className="flex items-center gap-3 font-mono">
              <span className="flex items-center gap-1">
                <span className="inline-block h-[2px] w-2.5 rounded bg-[#ef4444]" />
                Cut
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-[2px] w-2.5 rounded bg-[#22c55e]" />
                V-Crease
              </span>
              <span className="flex items-center gap-1">
                <span className="inline-block h-[2px] w-2.5 rounded bg-[#e6a23c]" />
                H-Crease
              </span>
            </div>
            <span
              className="truncate font-mono text-[#8f897e] max-w-[130px]"
              title={dieline.sourceName}
            >
              {bboxW}×{bboxH} px
            </span>
          </div>

          {/* Authentic Crease Projection Signal Traces */}
          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <div className="liquid-glass-well rounded-xl px-2.5 py-2">
              <div className="mb-1 flex items-center justify-between font-mono text-[9px] text-[#8f897e]">
                <span>X Scan Peaks</span>
                <span className="text-[#22c55e]">V:{dieline.verticalCreases.length}</span>
              </div>
              <svg viewBox="0 0 128 26" className="h-6 w-full overflow-visible" aria-hidden="true">
                <path d={vSparkPath} fill="rgba(34, 197, 94, 0.2)" stroke="#22c55e" strokeWidth="1.2" />
              </svg>
            </div>
            <div className="liquid-glass-well rounded-xl px-2.5 py-2">
              <div className="mb-1 flex items-center justify-between font-mono text-[9px] text-[#8f897e]">
                <span>Y Scan Peaks</span>
                <span className="text-[#f4bd62]">H:{dieline.horizontalCreases.length}</span>
              </div>
              <svg viewBox="0 0 128 26" className="h-6 w-full overflow-visible" aria-hidden="true">
                <path d={hSparkPath} fill="rgba(230, 162, 60, 0.22)" stroke="#e6a23c" strokeWidth="1.2" />
              </svg>
            </div>
          </div>

          {/* Detection status message */}
          <div className="flex items-start gap-1.5 text-[11px] leading-snug text-[#c9c3b8]/85">
            {dieline.detectionStatus === 'exact' ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#f4bd62]" />
            )}
            <span>{dieline.detectionNote}</span>
          </div>
        </section>

        <hr className="liquid-divider my-4" />

        {/* Section 3: Extracted Panel Dimensions */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-[#f5f2eb]">Extracted Dimensions</h2>
            <span className="font-mono text-[10px] text-[#8f897e]">mm (est.)</span>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 font-mono text-[11px] tabular-nums">
            <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
              <span className="font-sans text-[#c9c3b8]/85">Width (W)</span>
              <span className="text-[#f5f2eb]">{mm.width} mm</span>
            </div>
            <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
              <span className="font-sans text-[#c9c3b8]/85">Height (H)</span>
              <span className="text-[#f5f2eb]">{mm.height} mm</span>
            </div>
            <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
              <span className="font-sans text-[#c9c3b8]/85">Depth (D)</span>
              <span className="text-[#f5f2eb]">{mm.depth} mm</span>
            </div>
            <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
              <span className="font-sans text-[#c9c3b8]/85">Dust flap</span>
              <span className="text-[#f5f2eb]">{mm.dustFlap} mm</span>
            </div>
            <div className="flex items-center justify-between pb-0.5">
              <span className="font-sans text-[#c9c3b8]/85">Tuck flap</span>
              <span className="text-[#f5f2eb]">{mm.tuckFlap} mm</span>
            </div>
            <div className="flex items-center justify-between pb-0.5">
              <span className="font-sans text-[#c9c3b8]/85">Glue flap</span>
              <span className="text-[#f5f2eb]">{mm.glueFlap} mm</span>
            </div>
          </div>

          <div className="flex items-center justify-between pt-0.5 font-mono text-[10px] tabular-nums text-[#8f897e]">
            <span>Caliper {mm.caliper.toFixed(2)} mm</span>
            <span>
              {dieline.cutPixelsFound.toLocaleString()} cut ·{' '}
              {dieline.creasePixelsFound.toLocaleString()} crease px
            </span>
          </div>
        </section>

        <hr className="liquid-divider my-4" />

        {/* Section 4: Material & View Toggles */}
        <section className="space-y-3">
          <div className="flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-[#f4bd62]" />
            <h2 className="text-xs font-semibold text-[#f5f2eb]">Surface &amp; View</h2>
          </div>

          <div className="liquid-glass-well grid grid-cols-3 gap-1 rounded-full p-1">
            {(
              [
                { id: 'dieline', label: 'Dieline' },
                { id: 'kraft', label: 'Kraft' },
                { id: 'white', label: 'White' },
              ] as { id: MaterialMode; label: string }[]
            ).map((opt) => {
              const active = materialMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onMaterialChange(opt.id)}
                  className={`cursor-pointer rounded-full px-2 py-1.5 text-[11px] font-medium transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-amber-300 ${
                    active
                      ? 'liquid-glass-tab-active text-[#fffaf0]'
                      : 'text-[#c9c3b8]/75 hover:text-white'
                  }`}
                  title={
                    opt.id === 'dieline'
                      ? 'Dieline Texture'
                      : opt.id === 'kraft'
                        ? 'Kraft Cardboard'
                        : 'Matte White'
                  }
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onShowLinesChange(!showLines)}
            role="switch"
            aria-checked={showLines}
            className="liquid-glass-btn flex w-full cursor-pointer items-center justify-between rounded-full px-3.5 py-2.5 text-xs text-[#f5f2eb] focus-visible:outline-2 focus-visible:outline-amber-300"
          >
            <span>Show Crease / Cut Lines</span>
            <span
              className={`relative inline-flex h-5 w-9 items-center rounded-full border transition-all ${
                showLines
                  ? 'border-[#f6c978]/70 bg-gradient-to-r from-[#d98a26] to-[#f4bd62] shadow-[inset_0_1px_1px_rgba(255,255,255,0.4)]'
                  : 'border-white/15 bg-black/40 shadow-[inset_0_1px_3px_rgba(0,0,0,0.5)]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                  showLines ? 'translate-x-4.5' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>
        </section>
      </div>
    </aside>
  );
};
