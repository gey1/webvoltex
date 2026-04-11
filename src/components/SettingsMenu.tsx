import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { GameSettings, loadSettings, saveSettings, getDefaultSettings } from '@/lib/settings';
import { Settings, X, RotateCcw, Gamepad2, Keyboard, Music, Volume2 } from 'lucide-react';

interface SettingsMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onSettingsChange: (settings: GameSettings) => void;
}

type Tab = 'input' | 'audio' | 'gamepad' | 'calibration';

const SettingsMenu: React.FC<SettingsMenuProps> = ({ isOpen, onClose, onSettingsChange }) => {
  const [settings, setSettings] = useState<GameSettings>(loadSettings());
  const [activeTab, setActiveTab] = useState<Tab>('input');
  const [rebindingKey, setRebindingKey] = useState<string | null>(null);
  const [calibrationBeats, setCalibrationBeats] = useState<number[]>([]);
  const calibrationAudioRef = useRef<AudioContext | null>(null);
  const calibrationIntervalRef = useRef<NodeJS.Timer | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSettings(loadSettings());
    }
  }, [isOpen]);

  const updateSetting = useCallback(<K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
    setSettings(prev => {
      const next = { ...prev, [key]: value };
      saveSettings(next);
      onSettingsChange(next);
      return next;
    });
  }, [onSettingsChange]);

  const updateKeyBinding = useCallback((group: 'bt' | 'fx' | 'knobLeft' | 'knobRight', index: number, key: string) => {
    setSettings(prev => {
      const bindings = { ...prev.keyBindings };
      const arr = [...bindings[group]] as any;
      arr[index] = key;
      bindings[group] = arr;
      const next = { ...prev, keyBindings: bindings };
      saveSettings(next);
      onSettingsChange(next);
      return next;
    });
    setRebindingKey(null);
  }, [onSettingsChange]);

  const handleRebind = useCallback((bindId: string) => {
    setRebindingKey(bindId);
  }, []);

  useEffect(() => {
    if (!rebindingKey) return;
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      const [group, idxStr] = rebindingKey.split('-');
      const idx = parseInt(idxStr);
      updateKeyBinding(group as any, idx, e.key.toLowerCase());
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [rebindingKey, updateKeyBinding]);

  // Offset calibration
  const startCalibration = useCallback(() => {
    setCalibrationBeats([]);
    const ctx = new AudioContext();
    calibrationAudioRef.current = ctx;
    const bpm = 120;
    const interval = 60000 / bpm;
    let beat = 0;

    calibrationIntervalRef.current = setInterval(() => {
      // Play click sound
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.frequency.value = beat % 4 === 0 ? 1000 : 800;
      gain.gain.value = 0.3;
      osc.start();
      osc.stop(ctx.currentTime + 0.05);
      beat++;
    }, interval);
  }, []);

  const tapCalibration = useCallback(() => {
    setCalibrationBeats(prev => [...prev, performance.now()]);
  }, []);

  const stopCalibration = useCallback(() => {
    if (calibrationIntervalRef.current) {
      clearInterval(calibrationIntervalRef.current as any);
    }
    if (calibrationAudioRef.current) {
      calibrationAudioRef.current.close();
    }

    if (calibrationBeats.length >= 4) {
      // Calculate average offset from beats
      const intervals = [];
      for (let i = 1; i < calibrationBeats.length; i++) {
        intervals.push(calibrationBeats[i] - calibrationBeats[i - 1]);
      }
      const avgInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      const expectedInterval = 500; // 120 BPM
      const offset = Math.round(avgInterval - expectedInterval);
      updateSetting('audioOffset', offset);
    }
  }, [calibrationBeats, updateSetting]);

  const resetToDefaults = useCallback(() => {
    const defaults = getDefaultSettings();
    setSettings(defaults);
    saveSettings(defaults);
    onSettingsChange(defaults);
  }, [onSettingsChange]);

  if (!isOpen) return null;

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'input', label: 'Keys', icon: <Keyboard className="w-4 h-4" /> },
    { id: 'audio', label: 'Audio', icon: <Volume2 className="w-4 h-4" /> },
    { id: 'gamepad', label: 'Gamepad', icon: <Gamepad2 className="w-4 h-4" /> },
    { id: 'calibration', label: 'Offset', icon: <Music className="w-4 h-4" /> },
  ];

  const KeyButton: React.FC<{ bindId: string; currentKey: string; label: string }> = ({ bindId, currentKey, label }) => (
    <div className="flex items-center justify-between py-2">
      <span className="text-sm" style={{ color: '#AAB' }}>{label}</span>
      <button
        onClick={() => handleRebind(bindId)}
        className="px-4 py-1.5 rounded text-sm font-mono font-bold min-w-[60px] text-center transition-all"
        style={{
          background: rebindingKey === bindId ? '#FF00AA33' : '#111',
          border: `1px solid ${rebindingKey === bindId ? '#FF00AA' : '#334'}`,
          color: rebindingKey === bindId ? '#FF00AA' : '#FFF',
        }}
      >
        {rebindingKey === bindId ? '...' : currentKey.toUpperCase()}
      </button>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-xl p-6 relative"
        style={{ background: '#0d0d1a', border: '1px solid #222' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5" style={{ color: '#00BBFF' }} />
            <h2 className="text-lg font-bold text-white tracking-wider">SETTINGS</h2>
          </div>
          <div className="flex gap-2">
            <button onClick={resetToDefaults} className="p-2 rounded hover:bg-white/5" title="Reset to defaults">
              <RotateCcw className="w-4 h-4" style={{ color: '#667' }} />
            </button>
            <button onClick={onClose} className="p-2 rounded hover:bg-white/5">
              <X className="w-4 h-4" style={{ color: '#667' }} />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 mb-6">
          {tabs.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold tracking-wider transition-all"
              style={{
                background: activeTab === tab.id ? '#00BBFF22' : 'transparent',
                color: activeTab === tab.id ? '#00BBFF' : '#667',
                border: `1px solid ${activeTab === tab.id ? '#00BBFF33' : 'transparent'}`,
              }}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div className="space-y-4">
          {activeTab === 'input' && (
            <>
              <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>BT KEYS</div>
              {['A', 'B', 'C', 'D'].map((label, i) => (
                <KeyButton key={`bt-${i}`} bindId={`bt-${i}`} currentKey={settings.keyBindings.bt[i]} label={`BT-${label}`} />
              ))}
              
              <div className="text-xs font-bold tracking-wider mb-3 mt-6" style={{ color: '#556' }}>FX KEYS</div>
              {['L', 'R'].map((label, i) => (
                <KeyButton key={`fx-${i}`} bindId={`fx-${i}`} currentKey={settings.keyBindings.fx[i]} label={`FX-${label}`} />
              ))}

              <div className="text-xs font-bold tracking-wider mb-3 mt-6" style={{ color: '#556' }}>KNOB KEYS</div>
              <KeyButton bindId="knobLeft-0" currentKey={settings.keyBindings.knobLeft[0]} label="Left Knob ←" />
              <KeyButton bindId="knobLeft-1" currentKey={settings.keyBindings.knobLeft[1]} label="Left Knob →" />
              <KeyButton bindId="knobRight-0" currentKey={settings.keyBindings.knobRight[0]} label="Right Knob ←" />
              <KeyButton bindId="knobRight-1" currentKey={settings.keyBindings.knobRight[1]} label="Right Knob →" />

              <div className="mt-6">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm" style={{ color: '#AAB' }}>Scroll Speed</span>
                  <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{settings.scrollSpeed.toFixed(1)}x</span>
                </div>
                <Slider
                  value={[settings.scrollSpeed]}
                  min={0.5}
                  max={3.0}
                  step={0.1}
                  onValueChange={([v]) => updateSetting('scrollSpeed', v)}
                />
              </div>
            </>
          )}

          {activeTab === 'audio' && (
            <>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm" style={{ color: '#AAB' }}>Master Volume</span>
                <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{settings.masterVolume}%</span>
              </div>
              <Slider
                value={[settings.masterVolume]}
                min={0} max={100} step={1}
                onValueChange={([v]) => updateSetting('masterVolume', v)}
              />

              <div className="flex items-center justify-between mb-2 mt-6">
                <span className="text-sm" style={{ color: '#AAB' }}>Effect Volume</span>
                <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{settings.effectVolume}%</span>
              </div>
              <Slider
                value={[settings.effectVolume]}
                min={0} max={100} step={1}
                onValueChange={([v]) => updateSetting('effectVolume', v)}
              />

              <div className="flex items-center justify-between mb-2 mt-6">
                <span className="text-sm" style={{ color: '#AAB' }}>Background Dim</span>
                <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{settings.bgDim}%</span>
              </div>
              <Slider
                value={[settings.bgDim]}
                min={0} max={100} step={5}
                onValueChange={([v]) => updateSetting('bgDim', v)}
              />
            </>
          )}

          {activeTab === 'gamepad' && (
            <>
              <div className="flex items-center justify-between mb-4">
                <span className="text-sm" style={{ color: '#AAB' }}>Enable Gamepad</span>
                <button
                  onClick={() => updateSetting('gamepadEnabled', !settings.gamepadEnabled)}
                  className="px-4 py-1.5 rounded text-sm font-bold"
                  style={{
                    background: settings.gamepadEnabled ? '#00FF8822' : '#FF222222',
                    color: settings.gamepadEnabled ? '#00FF88' : '#FF2222',
                    border: `1px solid ${settings.gamepadEnabled ? '#00FF8844' : '#FF222244'}`,
                  }}
                >
                  {settings.gamepadEnabled ? 'ON' : 'OFF'}
                </button>
              </div>

              {settings.gamepadEnabled && (
                <>
                  <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>
                    BUTTON MAPPING (BT)
                  </div>
                  {['A', 'B', 'C', 'D'].map((label, i) => (
                    <div key={i} className="flex items-center justify-between py-2">
                      <span className="text-sm" style={{ color: '#AAB' }}>BT-{label}</span>
                      <div className="flex gap-2 items-center">
                        <button
                          onClick={() => {
                            const next = { ...settings.gamepadBindings };
                            next.bt = [...next.bt] as [number, number, number, number];
                            next.bt[i] = Math.max(0, next.bt[i] - 1);
                            updateSetting('gamepadBindings', next);
                          }}
                          className="px-2 py-1 rounded text-xs"
                          style={{ background: '#111', border: '1px solid #334', color: '#AAB' }}
                        >-</button>
                        <span className="text-sm font-mono min-w-[30px] text-center" style={{ color: '#FFF' }}>
                          {settings.gamepadBindings.bt[i]}
                        </span>
                        <button
                          onClick={() => {
                            const next = { ...settings.gamepadBindings };
                            next.bt = [...next.bt] as [number, number, number, number];
                            next.bt[i] = next.bt[i] + 1;
                            updateSetting('gamepadBindings', next);
                          }}
                          className="px-2 py-1 rounded text-xs"
                          style={{ background: '#111', border: '1px solid #334', color: '#AAB' }}
                        >+</button>
                      </div>
                    </div>
                  ))}

                  <div className="text-xs font-bold tracking-wider mb-3 mt-4" style={{ color: '#556' }}>
                    JOYSTICK AXES (KNOBS)
                  </div>
                  {['Left Knob', 'Right Knob'].map((label, i) => (
                    <div key={i} className="flex items-center justify-between py-2">
                      <span className="text-sm" style={{ color: '#AAB' }}>{label}</span>
                      <span className="text-sm font-mono" style={{ color: '#FFF' }}>
                        Axis {i === 0 ? settings.gamepadBindings.knobLeftAxis : settings.gamepadBindings.knobRightAxis}
                      </span>
                    </div>
                  ))}

                  <div className="flex items-center justify-between mb-2 mt-4">
                    <span className="text-sm" style={{ color: '#AAB' }}>Deadzone</span>
                    <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>
                      {(settings.gamepadDeadzone * 100).toFixed(0)}%
                    </span>
                  </div>
                  <Slider
                    value={[settings.gamepadDeadzone]}
                    min={0.05} max={0.5} step={0.05}
                    onValueChange={([v]) => updateSetting('gamepadDeadzone', v)}
                  />
                </>
              )}
            </>
          )}

          {activeTab === 'calibration' && (
            <>
              <div className="text-sm mb-4" style={{ color: '#AAB' }}>
                Adjust the audio offset to sync notes with the music. Positive values mean the audio plays earlier.
              </div>

              <div className="flex items-center justify-between mb-2">
                <span className="text-sm" style={{ color: '#AAB' }}>Audio Offset</span>
                <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{settings.audioOffset}ms</span>
              </div>
              <Slider
                value={[settings.audioOffset]}
                min={-200} max={200} step={1}
                onValueChange={([v]) => updateSetting('audioOffset', v)}
              />

              <div className="flex items-center justify-between mb-2 mt-6">
                <span className="text-sm" style={{ color: '#AAB' }}>Input Offset</span>
                <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{settings.inputOffset}ms</span>
              </div>
              <Slider
                value={[settings.inputOffset]}
                min={-100} max={100} step={1}
                onValueChange={([v]) => updateSetting('inputOffset', v)}
              />

              <div className="mt-6 p-4 rounded-lg" style={{ background: '#111', border: '1px solid #222' }}>
                <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>
                  TAP CALIBRATION
                </div>
                <p className="text-xs mb-3" style={{ color: '#778' }}>
                  Listen to the metronome clicks and tap the button in sync. After 8+ taps, stop to calculate your offset.
                </p>
                <div className="flex gap-2">
                  <Button
                    onClick={startCalibration}
                    className="text-xs px-4 py-2"
                    style={{ background: '#00BBFF22', color: '#00BBFF', border: '1px solid #00BBFF33' }}
                  >
                    Start
                  </Button>
                  <Button
                    onClick={tapCalibration}
                    className="text-xs px-6 py-2 flex-1"
                    style={{ background: '#FF00AA22', color: '#FF00AA', border: '1px solid #FF00AA33' }}
                  >
                    TAP ({calibrationBeats.length})
                  </Button>
                  <Button
                    onClick={stopCalibration}
                    className="text-xs px-4 py-2"
                    style={{ background: '#00FF8822', color: '#00FF88', border: '1px solid #00FF8833' }}
                  >
                    Apply
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default SettingsMenu;
