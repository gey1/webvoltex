import React, { useState, useCallback } from 'react';
import SongSelect from '@/components/SongSelect';
import GameCanvas from '@/components/GameCanvas';
import ResultScreen from '@/components/ResultScreen';
import { Chart } from '@/lib/kshParser';
import { GameState } from '@/lib/gameEngine';

type Screen = 'select' | 'game' | 'result';

const Index: React.FC = () => {
  const [screen, setScreen] = useState<Screen>('select');
  const [currentChart, setCurrentChart] = useState<Chart | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [gameResult, setGameResult] = useState<GameState | null>(null);
  const [cloudChartId, setCloudChartId] = useState<string | null>(null);
  const [jacketUrl, setJacketUrl] = useState<string | null>(null);
  const [practice, setPractice] = useState(false);

  const handleStartGame = useCallback((chart: Chart, audio: File | null, chartId?: string, jacket?: string, practiceMode?: boolean) => {
    setCurrentChart(chart);
    setAudioFile(audio);
    setCloudChartId(chartId || null);
    setJacketUrl(jacket || null);
    setPractice(!!practiceMode);
    setScreen('game');
  }, []);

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
    setPractice(false);
  }, []);

  if (screen === 'game' && currentChart) {
    return (
      <GameCanvas
        chart={currentChart}
        audioFile={audioFile}
        jacketUrl={jacketUrl}
        practice={practice}
        onGameEnd={handleGameEnd}
        onBack={handleBackToSelect}
      />
    );
  }

  if (screen === 'result' && currentChart && gameResult) {
    return (
      <ResultScreen
        state={gameResult}
        chart={currentChart}
        cloudChartId={cloudChartId}
        onReplay={handleReplay}
        onBack={handleBackToSelect}
      />
    );
  }

  return <SongSelect onStartGame={handleStartGame} />;
};

export default Index;
