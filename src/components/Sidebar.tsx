import React, { useEffect, useRef, useState } from 'react';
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

  // Draw the 2D dieline preview with detected cut (red) and crease (green) overlays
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

    // Subtle dark backing
    ctx.fillStyle = '#0d1016';
    ctx.fillRect(0, 0, targetW, targetH);

    // Fit image cleanly preserving aspect ratio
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

      // Detected vertical crease projection lines (emerald green / cyan)
      ctx.save();
      ctx.strokeStyle = 'rgba(34, 197, 94, 0.85)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      for (const vx of dieline.verticalCreases) {
        const sx = toX(vx);
        ctx.beginPath();
        ctx.moveTo(sx, by);
        ctx.lineTo(sx, by + bh);
        ctx.stroke();
      }

      // Detected horizontal crease projection lines (sky blue to distinguish axes clearly)
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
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

      // Corner crosshair ticks on outer cut bbox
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
      {/* Static frosted backdrop layer — decoupled from scrolling children so blur never re-renders on scroll */}
      <div aria-hidden="true" className="liquid-glass-backdrop" />

      {/* Brand Header */}
      <div className="relative z-10 flex shrink-0 items-center justify-between border-b border-white/10 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/30 bg-gradient-to-br from-sky-300/35 via-cyan-400/20 to-indigo-500/20 text-sky-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.55)]">
            <Box className="h-4 w-4" />
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-white whitespace-nowrap">
            Dieline3D
          </span>
        </div>
        <span className="font-mono text-[11px] text-sky-200/75 whitespace-nowrap">STE Carton</span>
      </div>

      {/* GPU-composited Scrollable Body */}
      <div className="cad-scroll relative z-10 flex-1 px-5 py-4">
        {/* Section 1: Upload & Sample */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-white/95">Dieline Input</h2>
            <span className="font-mono text-[10px] text-slate-300/75">PNG · JPG · SVG</span>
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
            className={`group flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-5 text-center transition-all focus-visible:outline-2 focus-visible:outline-sky-300 ${
              isDragging
                ? 'border-sky-300/80 bg-sky-400/18 shadow-[inset_0_0_24px_rgba(125,211,252,0.22)]'
                : 'liquid-glass-well border-white/20 hover:border-sky-300/55 hover:bg-white/[0.06]'
            }`}
          >
            <Upload
              className={`mb-2 h-5 w-5 transition-colors ${
                isDragging ? 'text-sky-200' : 'text-sky-200/75 group-hover:text-white'
              }`}
            />
            <p className="text-xs font-medium text-white">
              {isParsing ? 'Analyzing dieline pixels…' : 'Drop dieline file or click to browse'}
            </p>
            <p className="mt-1 text-[11px] text-slate-300/75">
              Red outer cut line · Green/blue fold creases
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
              className="liquid-glass-btn flex w-full cursor-pointer items-center justify-center gap-2 rounded-full px-3 py-2 text-xs font-medium text-white focus-visible:outline-2 focus-visible:outline-sky-300 whitespace-nowrap"
            >
              <FileImage className="h-3.5 w-3.5 text-sky-300" />
              Load Sample Dieline
            </button>

            {/* Sample style switch (CAD linework vs Printed packaging artwork) */}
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
                        ? 'liquid-glass-tab-active text-white'
                        : 'text-slate-300/75 hover:text-white'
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

        {/* Section 2: 2D Dieline Preview & Detected Overlay */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-white/95">2D Detection Preview</h2>
            <button
              type="button"
              onClick={() => setShowDetectionOverlay((v) => !v)}
              className="flex cursor-pointer items-center gap-1 text-[11px] text-slate-300/80 transition-colors hover:text-white whitespace-nowrap"
            >
              {showDetectionOverlay ? (
                <>
                  <Eye className="h-3 w-3 text-sky-300" /> Overlay on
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

          {/* Inline Legend + File Meta */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-300/80">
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
                <span className="inline-block h-[2px] w-2.5 rounded bg-[#38bdf8]" />
                H-Crease
              </span>
            </div>
            <span
              className="truncate font-mono text-slate-300/70 max-w-[140px]"
              title={dieline.sourceName}
            >
              {bboxW}×{bboxH} px
            </span>
          </div>

          {/* Detection status message */}
          <div className="flex items-start gap-1.5 text-[11px] leading-snug text-slate-300/85">
            {dieline.detectionStatus === 'exact' ? (
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />
            ) : (
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
            )}
            <span>{dieline.detectionNote}</span>
          </div>
        </section>

        <hr className="liquid-divider my-4" />

        {/* Section 3: Extracted Panel Dimensions */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-white/95">Extracted Dimensions</h2>
            <span className="font-mono text-[10px] text-slate-300/70">mm (est.)</span>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 font-mono text-[11px] tabular-nums">
            <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
              <span className="font-sans text-slate-300/80">Width (W)</span>
              <span className="text-white">{mm.width} mm</span>
            </div>
            <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
              <span className="font-sans text-slate-300/80">Height (H)</span>
              <span className="text-white">{mm.height} mm</span>
            </div>
            <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
              <span className="font-sans text-slate-300/80">Depth (D)</span>
              <span className="text-white">{mm.depth} mm</span>
            </div>
            <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
              <span className="font-sans text-slate-300/80">Dust flap</span>
              <span className="text-white">{mm.dustFlap} mm</span>
            </div>
            <div className="flex items-center justify-between pb-0.5">
              <span className="font-sans text-slate-300/80">Tuck flap</span>
              <span className="text-white">{mm.tuckFlap} mm</span>
            </div>
            <div className="flex items-center justify-between pb-0.5">
              <span className="font-sans text-slate-300/80">Glue flap</span>
              <span className="text-white">{mm.glueFlap} mm</span>
            </div>
          </div>

          <div className="flex items-center justify-between pt-0.5 font-mono text-[10px] tabular-nums text-slate-300/65">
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
            <Layers className="h-3.5 w-3.5 text-sky-300" />
            <h2 className="text-xs font-semibold text-white/95">Surface &amp; View</h2>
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
                  className={`cursor-pointer rounded-full px-2 py-1.5 text-[11px] font-medium transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-sky-300 ${
                    active
                      ? 'liquid-glass-tab-active text-white'
                      : 'text-slate-300/75 hover:text-white'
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
            className="liquid-glass-btn flex w-full cursor-pointer items-center justify-between rounded-full px-3.5 py-2.5 text-xs text-white focus-visible:outline-2 focus-visible:outline-sky-300"
          >
            <span>Show Crease / Cut Lines</span>
            <span
              className={`relative inline-flex h-5 w-9 items-center rounded-full border transition-all ${
                showLines
                  ? 'border-sky-200/60 bg-gradient-to-r from-sky-400/75 to-cyan-300/65 shadow-[inset_0_1px_1px_rgba(255,255,255,0.45)]'
                  : 'border-white/15 bg-black/35 shadow-[inset_0_1px_3px_rgba(0,0,0,0.45)]'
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
