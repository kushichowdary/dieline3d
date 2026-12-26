import { useCallback, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { Viewport3D } from './components/Viewport3D';
import { MaterialMode } from './three/boxBuilder';
import {
  loadSampleDieline,
  ParsedDieline,
  parseDielineFile,
  SampleStyle,
} from './utils/dielineParser';

export default function App() {
  const [sampleStyle, setSampleStyle] = useState<SampleStyle>('printed');
  const [dieline, setDieline] = useState<ParsedDieline>(() => loadSampleDieline('printed'));
  const [foldProgress, setFoldProgress] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [materialMode, setMaterialMode] = useState<MaterialMode>('dieline');
  const [showLines, setShowLines] = useState<boolean>(true);
  const [resetCounter, setResetCounter] = useState<number>(0);
  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [sidebarOpenMobile, setSidebarOpenMobile] = useState<boolean>(false);

  const handleFileSelected = useCallback(async (file: File) => {
    setUploadError(null);
    setIsParsing(true);
    setIsPlaying(false);
    try {
      const parsed = await parseDielineFile(file);
      setDieline(parsed);
      setFoldProgress(0);
      setMaterialMode('dieline');
      setResetCounter((c) => c + 1);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to parse the uploaded dieline file.',
      );
    } finally {
      setIsParsing(false);
    }
  }, []);

  const handleLoadSample = useCallback((style: SampleStyle) => {
    setUploadError(null);
    setIsPlaying(false);
    setSampleStyle(style);
    const parsed = loadSampleDieline(style);
    setDieline(parsed);
    setFoldProgress(0);
    setMaterialMode('dieline');
    setResetCounter((c) => c + 1);
  }, []);

  const handlePlayToggle = useCallback(() => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (foldProgress >= 0.995) {
      setFoldProgress(0);
    }
    setIsPlaying(true);
  }, [isPlaying, foldProgress]);

  const handleStopPlaying = useCallback(() => {
    setIsPlaying(false);
  }, []);

  const handleResetView = useCallback(() => {
    setResetCounter((c) => c + 1);
  }, []);

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[#060a12] text-slate-100">
      {/* Subtle ambient caustic glows behind floating glass surfaces */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      >
        <div
          className="absolute -top-32 -left-24 h-[460px] w-[460px] rounded-full opacity-55"
          style={{
            background:
              'radial-gradient(circle, rgba(56, 189, 248, 0.28) 0%, rgba(56, 189, 248, 0.06) 46%, transparent 72%)',
          }}
        />
        <div
          className="absolute -bottom-40 left-[220px] h-[520px] w-[520px] rounded-full opacity-45"
          style={{
            background:
              'radial-gradient(circle, rgba(99, 102, 241, 0.26) 0%, rgba(30, 58, 138, 0.08) 48%, transparent 72%)',
          }}
        />
        <div
          className="absolute -top-36 right-[-80px] h-[440px] w-[440px] rounded-full opacity-40"
          style={{
            background:
              'radial-gradient(circle, rgba(14, 165, 233, 0.22) 0%, rgba(15, 23, 42, 0.06) 52%, transparent 74%)',
          }}
        />
      </div>

      {/* Main 3D Studio Viewport fills full screen so floating glass refracts the scene */}
      <main className="relative z-10 h-full w-full flex-1">
        <Viewport3D
          dieline={dieline}
          foldProgress={foldProgress}
          isPlaying={isPlaying}
          materialMode={materialMode}
          showLines={showLines}
          resetCounter={resetCounter}
          onFoldChange={setFoldProgress}
          onPlayToggle={handlePlayToggle}
          onStopPlaying={handleStopPlaying}
          onResetView={handleResetView}
        />
      </main>

      {/* Floating Liquid Glass Sidebar (desktop) & slide-over drawer (mobile) */}
      <div
        className={`${
          sidebarOpenMobile
            ? 'fixed inset-y-3 left-3 z-40 flex w-[324px] max-w-[calc(100vw-24px)]'
            : 'hidden'
        } md:fixed md:inset-y-4 md:left-4 md:z-30 md:flex md:w-[336px]`}
      >
        <Sidebar
          dieline={dieline}
          materialMode={materialMode}
          showLines={showLines}
          sampleStyle={sampleStyle}
          isParsing={isParsing}
          uploadError={uploadError}
          onFileSelected={handleFileSelected}
          onLoadSample={handleLoadSample}
          onMaterialChange={setMaterialMode}
          onShowLinesChange={setShowLines}
        />
      </div>

      {/* Mobile drawer scrim */}
      {sidebarOpenMobile && (
        <button
          type="button"
          aria-label="Close sidebar"
          onClick={() => setSidebarOpenMobile(false)}
          className="fixed inset-0 z-30 bg-black/55 md:hidden"
        />
      )}

      {/* Mobile drawer toggle */}
      <button
        type="button"
        onClick={() => setSidebarOpenMobile((o) => !o)}
        className="liquid-glass-btn fixed top-4 left-4 z-50 flex h-10 w-10 items-center justify-center rounded-full text-slate-100 md:hidden"
        aria-label={sidebarOpenMobile ? 'Close sidebar' : 'Open sidebar'}
      >
        {sidebarOpenMobile ? (
          <PanelLeftClose className="h-4 w-4" />
        ) : (
          <PanelLeftOpen className="h-4 w-4" />
        )}
      </button>
    </div>
  );
}
