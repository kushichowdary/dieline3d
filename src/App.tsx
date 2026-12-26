import { useCallback, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Sidebar } from './components/Sidebar';
import { CameraPreset, Viewport3D } from './components/Viewport3D';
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
  const [playDirection, setPlayDirection] = useState<1 | -1>(1);
  const [playSpeed, setPlaySpeed] = useState<number>(1);
  const [materialMode, setMaterialMode] = useState<MaterialMode>('dieline');
  const [showLines, setShowLines] = useState<boolean>(true);
  const [cameraRequest, setCameraRequest] = useState<{ preset: CameraPreset; seq: number }>({
    preset: 'iso',
    seq: 0,
  });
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
      setCameraRequest((prev) => ({ preset: 'iso', seq: prev.seq + 1 }));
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
    setCameraRequest((prev) => ({ preset: 'iso', seq: prev.seq + 1 }));
  }, []);

  const handlePlayToggle = useCallback(() => {
    if (isPlaying) {
      setIsPlaying(false);
      return;
    }
    if (playDirection === 1 && foldProgress >= 0.995) {
      setFoldProgress(0);
    } else if (playDirection === -1 && foldProgress <= 0.005) {
      setFoldProgress(1);
    }
    setIsPlaying(true);
  }, [isPlaying, playDirection, foldProgress]);

  const handleStopPlaying = useCallback(() => {
    setIsPlaying(false);
  }, []);

  const handleToggleDirection = useCallback(() => {
    setPlayDirection((d) => (d === 1 ? -1 : 1));
  }, []);

  const handleCycleSpeed = useCallback(() => {
    setPlaySpeed((s) => (s === 1 ? 0.5 : s === 0.5 ? 2 : 1));
  }, []);

  const handleSelectCamera = useCallback((preset: CameraPreset) => {
    setCameraRequest((prev) => ({ preset, seq: prev.seq + 1 }));
  }, []);

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-[#0c0e10] text-[#f5f2eb]">
      {/* Restrained tungsten drafting lamp & sage cutting-mat ambient light pools */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
      >
        <div
          className="absolute -top-44 -left-24 h-[520px] w-[520px] rounded-full opacity-55"
          style={{
            background:
              'radial-gradient(circle, rgba(230, 162, 60, 0.2) 0%, rgba(168, 114, 42, 0.06) 46%, transparent 72%)',
          }}
        />
        <div
          className="absolute -bottom-48 left-[180px] h-[560px] w-[560px] rounded-full opacity-50"
          style={{
            background:
              'radial-gradient(circle, rgba(74, 112, 92, 0.22) 0%, rgba(34, 52, 44, 0.08) 48%, transparent 74%)',
          }}
        />
        <div
          className="absolute -top-36 right-[-100px] h-[440px] w-[440px] rounded-full opacity-40"
          style={{
            background:
              'radial-gradient(circle, rgba(238, 224, 198, 0.14) 0%, rgba(44, 42, 38, 0.05) 52%, transparent 74%)',
          }}
        />
      </div>

      {/* Main 3D Studio Viewport fills full screen */}
      <main className="relative z-10 h-full w-full flex-1">
        <Viewport3D
          dieline={dieline}
          foldProgress={foldProgress}
          isPlaying={isPlaying}
          playDirection={playDirection}
          playSpeed={playSpeed}
          materialMode={materialMode}
          showLines={showLines}
          cameraRequest={cameraRequest}
          onFoldChange={setFoldProgress}
          onPlayToggle={handlePlayToggle}
          onStopPlaying={handleStopPlaying}
          onToggleDirection={handleToggleDirection}
          onCycleSpeed={handleCycleSpeed}
          onSelectCamera={handleSelectCamera}
        />
      </main>

      {/* Floating Smoked-Acetate Sidebar (desktop) & slide-over drawer (mobile) */}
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
          className="fixed inset-0 z-30 bg-black/60 md:hidden"
        />
      )}

      {/* Mobile drawer toggle */}
      <button
        type="button"
        onClick={() => setSidebarOpenMobile((o) => !o)}
        className="liquid-glass-btn fixed top-4 left-4 z-50 flex h-10 w-10 items-center justify-center rounded-full text-[#f5f2eb] md:hidden"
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
