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

  const handleStartGame = useCallback((chart: Chart, audio: File | null) => {
    setCurrentChart(chart);
    setAudioFile(audio);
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
  }, []);

  if (screen === 'game' && currentChart) {
    return (
      <GameCanvas
        chart={currentChart}
        audioFile={audioFile}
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
        onReplay={handleReplay}
        onBack={handleBackToSelect}
      />
    );
  }

  return <SongSelect onStartGame={handleStartGame} />;
};

export default Index;
