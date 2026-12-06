import React, { useState, useCallback } from 'react';
import StartMenu, { StartChoice } from '@/components/StartMenu';
import SongSelect from '@/components/SongSelect';
import GameCanvas from '@/components/GameCanvas';
import ResultScreen from '@/components/ResultScreen';
import { Chart } from '@/lib/kshParser';
import { GameState } from '@/lib/gameEngine';
import { buildCameraPreviewChart } from '@/lib/previewChart';
import type { GameplaySkinId } from '@/lib/settings';

type Screen = 'start' | 'select' | 'game' | 'result';

/** Local harness: /?preview=camera or /?preview=classic. Not linked from the menus. */
function readPreview(): 'camera' | 'classic' | 'miss' | 'error' | null {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get('preview');
  if (value === 'camera' || value === 'classic' || value === 'miss' || value === 'error') return value;
  return null;
}

const PREVIEW = readPreview();

const Index: React.FC = () => {
  const [screen, setScreen] = useState<Screen>(PREVIEW ? 'game' : 'start');
  const [currentChart, setCurrentChart] = useState<Chart | null>(PREVIEW ? buildCameraPreviewChart() : null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [gameResult, setGameResult] = useState<GameState | null>(null);
  const [cloudChartId, setCloudChartId] = useState<string | null>(null);
  const [jacketUrl, setJacketUrl] = useState<string | null>(null);
  const [practice, setPractice] = useState(false);
  const [sampleFiles, setSampleFiles] = useState<File[] | undefined>(undefined);
  /** When true, song select defaults the start action to PRACTICE for charts launched without an explicit override. */
  const [practiceLaunchDefault, setPracticeLaunchDefault] = useState(false);

  const handleStartChoice = useCallback((choice: StartChoice) => {
    setPracticeLaunchDefault(choice === 'practice');
    setScreen('select');
  }, []);

  const handleStartGame = useCallback((chart: Chart, audio: File | null, chartId?: string, jacket?: string, practiceMode?: boolean, samples?: File[]) => {
    setCurrentChart(chart);
    setAudioFile(audio);
    setCloudChartId(chartId || null);
    setJacketUrl(jacket || null);
    setSampleFiles(samples);
    // explicit override > start-menu default
    setPractice(practiceMode !== undefined ? !!practiceMode : practiceLaunchDefault);
    setScreen('game');
  }, [practiceLaunchDefault]);

  const handleGameEnd = useCallback((state: GameState) => {
    setGameResult(state);
    setScreen('result');
  }, []);

  const handleReplay = useCallback(() => {
    setScreen('game');
  }, []);

  const handleBackToSelect = useCallback(() => {
    setScreen('select');
    setCurrentChart(null);
    setAudioFile(null);
    setGameResult(null);
    setCloudChartId(null);
    setJacketUrl(null);
    setSampleFiles(undefined);
    setPractice(false);
  }, []);

  const handleBackToStart = useCallback(() => {
    setScreen('start');
    setCurrentChart(null);
    setAudioFile(null);
    setGameResult(null);
    setCloudChartId(null);
    setJacketUrl(null);
    setSampleFiles(undefined);
    setPractice(false);
    setPracticeLaunchDefault(false);
  }, []);

  if (PREVIEW && currentChart && (screen === 'game' || screen === 'result')) {
    const skinOverride: GameplaySkinId = PREVIEW === 'classic' ? 'classic' : 'exceed-gear';
    const autoplayOverride = PREVIEW === 'miss' ? 'button' : PREVIEW === 'error' ? 'off' : 'all';
    return (
      <>
        {screen === 'game' && (
          <GameCanvas
            chart={currentChart}
            audioFile={null}
            skinOverride={skinOverride}
            autoplayOverride={autoplayOverride}
            previewApi
            onGameEnd={handleGameEnd}
            onBack={handleBackToStart}
          />
        )}
        {screen === 'result' && gameResult && (
          <ResultScreen
            state={gameResult}
            chart={currentChart}
            cloudChartId={null}
            onReplay={handleReplay}
            onBack={handleBackToStart}
          />
        )}
      </>
    );
  }

  if (screen === 'start') {
    return <StartMenu onChoose={handleStartChoice} />;
  }

  // Keep SongSelect mounted across game/result so loaded charts + pagination
  // state are preserved (avoids refetching cloud lists or re-importing locals).
  return (
    <>
      <div style={{ display: screen === 'select' ? 'block' : 'none' }}>
        <SongSelect onStartGame={handleStartGame} onBack={handleBackToStart} />
      </div>
      {screen === 'game' && currentChart && (
        <GameCanvas
          chart={currentChart}
          audioFile={audioFile}
          jacketUrl={jacketUrl}
          sampleFiles={sampleFiles}
          practice={practice}
          onGameEnd={handleGameEnd}
          onBack={handleBackToSelect}
        />
      )}
      {screen === 'result' && currentChart && gameResult && (
        <ResultScreen
          state={gameResult}
          chart={currentChart}
          cloudChartId={cloudChartId}
          onReplay={handleReplay}
          onBack={handleBackToSelect}
        />
      )}
    </>
  );
};

export default Index;
