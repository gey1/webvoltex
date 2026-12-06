import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { GameSettings, GaugeType, GameplaySkinId, LaneSpeedType, InputMode, GamepadBindings, MenuBindings, loadSettings, saveSettings, getDefaultSettings, switchInputMode, DEFAULT_LASER_COLORS } from '@/lib/settings';
import { pushCloudSettings } from '@/lib/cloudSettings';
import { Settings, X, RotateCcw, Gamepad2, Keyboard, Music, Volume2, Gauge, Mouse, Navigation } from 'lucide-react';

interface SettingsMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onSettingsChange: (settings: GameSettings) => void;
}

type Tab = 'input' | 'menunav' | 'audio' | 'gameplay' | 'calibration';

// Gamepad detection binding target
type GamepadBindTarget = 
  | { type: 'bt'; index: number }
  | { type: 'fx'; index: number }
  | { type: 'knobAxis'; side: 'left' | 'right' }
  | null;

const GAUGE_OPTIONS: { value: GaugeType; label: string; desc: string; color: string }[] = [
  { value: 'EFFECTIVE', label: 'EFFECTIVE RATE', desc: 'Starts 0%, clear at ≥70%', color: '#00FF88' },
  { value: 'EXCESSIVE', label: 'EXCESSIVE RATE', desc: 'Starts 100%, fail at 0%', color: '#FF4444' },
  { value: 'EXCESSIVE+ARS', label: 'EXCESSIVE + ARS', desc: 'Falls back to EFFECTIVE at 0%', color: '#FF8800' },
  { value: 'MAXXIVE', label: 'MAXXIVE RATE', desc: 'Starts 100%, harsh penalties', color: '#FF00AA' },
  { value: 'MAXXIVE+ARS', label: 'MAXXIVE + ARS', desc: 'Falls back through gauges', color: '#AA00FF' },
];

const SettingsMenu: React.FC<SettingsMenuProps> = ({ isOpen, onClose, onSettingsChange }) => {
  const [settings, setSettings] = useState<GameSettings>(loadSettings());
  const [activeTab, setActiveTab] = useState<Tab>('input');
  const [rebindingKey, setRebindingKey] = useState<string | null>(null);
  const [calibrationBeats, setCalibrationBeats] = useState<number[]>([]);
  const calibrationAudioRef = useRef<AudioContext | null>(null);
  const calibrationIntervalRef = useRef<NodeJS.Timer | null>(null);
  const [gpBindTarget, setGpBindTarget] = useState<GamepadBindTarget>(null);
  const [gpDetectedName, setGpDetectedName] = useState<string | null>(null);
  const [gpRawButtons, setGpRawButtons] = useState<{ pressed: boolean; value: number }[]>([]);
  const [gpRawAxes, setGpRawAxes] = useState<number[]>([]);
  const [showRawInput, setShowRawInput] = useState(false);
  const [kbKeysDown, setKbKeysDown] = useState<Set<string>>(new Set());
  const gpPollRef = useRef<number>(0);
  const gpBaselineRef = useRef<{ buttons: boolean[]; axes: number[] } | null>(null);
  const rawPollRef = useRef<number>(0);

  useEffect(() => {
    if (isOpen) setSettings(loadSettings());
  }, [isOpen]);

  // Continuously poll for gamepad detection (Gamepad API requires user interaction first)
  useEffect(() => {
    let rafId: number;
    let active = true;
    const poll = () => {
      if (!active) return;
      const gps = navigator.getGamepads();
      const found = Array.from(gps).find(g => g);
      setGpDetectedName(found?.id || null);
      rafId = requestAnimationFrame(poll);
    };
    rafId = requestAnimationFrame(poll);
    const h1 = (e: GamepadEvent) => setGpDetectedName(e.gamepad.id);
    const h2 = () => { const gps = navigator.getGamepads(); setGpDetectedName(Array.from(gps).find(g => g)?.id || null); };
    window.addEventListener('gamepadconnected', h1);
    window.addEventListener('gamepaddisconnected', h2);
    return () => { active = false; cancelAnimationFrame(rafId); window.removeEventListener('gamepadconnected', h1); window.removeEventListener('gamepaddisconnected', h2); };
  }, [isOpen]);

  // Raw input polling for visualizer
  useEffect(() => {
    if (!showRawInput) { 
      setGpRawButtons([]); setGpRawAxes([]); setKbKeysDown(new Set()); return; 
    }
    let active = true;

    // Gamepad polling
    const poll = () => {
      if (!active) return;
      const gps = navigator.getGamepads();
      const gp = Array.from(gps).find(g => g);
      if (gp) {
        setGpRawButtons(gp.buttons.map(b => ({ pressed: b.pressed, value: b.value })));
        setGpRawAxes([...gp.axes]);
      }
      rawPollRef.current = requestAnimationFrame(poll);
    };
    rawPollRef.current = requestAnimationFrame(poll);

    // Keyboard tracking
    const kbDown = (e: KeyboardEvent) => {
      setKbKeysDown(prev => new Set(prev).add(e.key.toLowerCase()));
    };
    const kbUp = (e: KeyboardEvent) => {
      setKbKeysDown(prev => {
        const next = new Set(prev);
        next.delete(e.key.toLowerCase());
        return next;
      });
    };
    window.addEventListener('keydown', kbDown);
    window.addEventListener('keyup', kbUp);

    return () => { 
      active = false; 
      cancelAnimationFrame(rawPollRef.current);
      window.removeEventListener('keydown', kbDown);
      window.removeEventListener('keyup', kbUp);
    };
  }, [showRawInput]);

  const updateSetting = useCallback(<K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
    setSettings(prev => {
      const next = { ...prev, [key]: value };
      saveSettings(next);
      pushCloudSettings(next);
      onSettingsChange(next);
      return next;
    });
  }, [onSettingsChange]);

  // Gamepad bind detection polling (must be after updateSetting)
  useEffect(() => {
    if (!gpBindTarget) return;
    
    const gps = navigator.getGamepads();
    const gp = Array.from(gps).find(g => g);
    if (gp) {
      gpBaselineRef.current = {
        buttons: gp.buttons.map(b => b.pressed),
        axes: [...gp.axes],
      };
    }

    const poll = () => {
      const gps = navigator.getGamepads();
      const gp = Array.from(gps).find(g => g);
      if (!gp || !gpBaselineRef.current) { gpPollRef.current = requestAnimationFrame(poll); return; }

      if (gpBindTarget.type === 'bt' || gpBindTarget.type === 'fx') {
        for (let i = 0; i < gp.buttons.length; i++) {
          if (gp.buttons[i].pressed && !gpBaselineRef.current.buttons[i]) {
            const next: GamepadBindings = { ...settings.gamepadBindings };
            if (gpBindTarget.type === 'bt') {
              next.bt = [...next.bt] as [number, number, number, number];
              next.bt[gpBindTarget.index] = i;
            } else {
              next.fx = [...next.fx] as [number, number];
              next.fx[gpBindTarget.index] = i;
            }
            updateSetting('gamepadBindings', next);
            setGpBindTarget(null);
            return;
          }
        }
      } else if (gpBindTarget.type === 'knobAxis') {
        for (let i = 0; i < gp.axes.length; i++) {
          const delta = Math.abs(gp.axes[i] - (gpBaselineRef.current.axes[i] || 0));
          if (delta > 0.4) {
            const next: GamepadBindings = { ...settings.gamepadBindings };
            if (gpBindTarget.side === 'left') next.knobLeftAxis = i;
            else next.knobRightAxis = i;
            updateSetting('gamepadBindings', next);
            setGpBindTarget(null);
            return;
          }
        }
      }

      gpPollRef.current = requestAnimationFrame(poll);
    };
    gpPollRef.current = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(gpPollRef.current);
  }, [gpBindTarget, settings.gamepadBindings, updateSetting]);

  const updateKeyBinding = useCallback((group: 'bt' | 'fx' | 'knobLeft' | 'knobRight' | 'pause' | 'start', index: number, key: string) => {
    setSettings(prev => {
      const bindings = { ...prev.keyBindings };
      if (group === 'pause') {
        bindings.pause = key;
      } else if (group === 'start') {
        bindings.start = key;
      } else {
        const arr = [...bindings[group]] as any;
        arr[index] = key;
        bindings[group] = arr;
      }
      // Persist to active mode's per-mode slot too.
      const next: GameSettings = {
        ...prev,
        keyBindings: bindings,
        perInputModeBindings: { ...prev.perInputModeBindings, [prev.inputMode]: bindings },
      };
      saveSettings(next);
      pushCloudSettings(next);
      onSettingsChange(next);
      return next;
    });
    setRebindingKey(null);
  }, [onSettingsChange]);

  const updateMenuBinding = useCallback((field: keyof MenuBindings, value: string | number) => {
    setSettings(prev => {
      const next = { ...prev, menuBindings: { ...prev.menuBindings, [field]: value } };
      saveSettings(next);
      pushCloudSettings(next);
      onSettingsChange(next);
      return next;
    });
    setRebindingKey(null);
  }, [onSettingsChange]);

  const handleInputModeChange = useCallback((mode: InputMode) => {
    setSettings(prev => {
      const next = switchInputMode(prev, mode);
      saveSettings(next);
      pushCloudSettings(next);
      onSettingsChange(next);
      return next;
    });
  }, [onSettingsChange]);

  const handleRebind = useCallback((bindId: string) => setRebindingKey(bindId), []);

  useEffect(() => {
    if (!rebindingKey) return;
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      // Menu-nav rebinds use prefix "menu-<field>" and store the raw e.key.
      if (rebindingKey.startsWith('menu-')) {
        const field = rebindingKey.slice(5) as keyof MenuBindings;
        updateMenuBinding(field, e.key);
        return;
      }
      const [group, idxStr] = rebindingKey.split('-');
      // For 'start' and 'pause' the original e.key (incl. ' ' for Space) is preserved.
      const keyVal = (group === 'pause' || group === 'start') ? e.key : e.key.toLowerCase();
      updateKeyBinding(group as any, parseInt(idxStr), keyVal);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [rebindingKey, updateKeyBinding, updateMenuBinding]);

  const startCalibration = useCallback(() => {
    setCalibrationBeats([]);
    const ctx = new AudioContext();
    calibrationAudioRef.current = ctx;
    const interval = 500;
    let beat = 0;
    calibrationIntervalRef.current = setInterval(() => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      osc.frequency.value = beat % 4 === 0 ? 1000 : 800;
      gain.gain.value = 0.3;
      osc.start(); osc.stop(ctx.currentTime + 0.05);
      beat++;
    }, interval);
  }, []);

  const tapCalibration = useCallback(() => setCalibrationBeats(prev => [...prev, performance.now()]), []);

  const stopCalibration = useCallback(() => {
    if (calibrationIntervalRef.current) clearInterval(calibrationIntervalRef.current as any);
    if (calibrationAudioRef.current) calibrationAudioRef.current.close();
    if (calibrationBeats.length >= 4) {
      const intervals = [];
      for (let i = 1; i < calibrationBeats.length; i++) intervals.push(calibrationBeats[i] - calibrationBeats[i - 1]);
      const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      updateSetting('audioOffset', Math.round(avg - 500));
    }
  }, [calibrationBeats, updateSetting]);

  const resetToDefaults = useCallback(() => {
    const defaults = getDefaultSettings();
    setSettings(defaults); saveSettings(defaults); onSettingsChange(defaults);
  }, [onSettingsChange]);

  if (!isOpen) return null;

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'input', label: 'Input', icon: <Keyboard className="w-4 h-4" /> },
    { id: 'menunav', label: 'Menu Nav', icon: <Navigation className="w-4 h-4" /> },
    { id: 'gameplay', label: 'Game', icon: <Gauge className="w-4 h-4" /> },
    { id: 'audio', label: 'Audio', icon: <Volume2 className="w-4 h-4" /> },
    { id: 'calibration', label: 'Offset', icon: <Music className="w-4 h-4" /> },
  ];

  const KeyButton: React.FC<{ bindId: string; currentKey: string; label: string }> = ({ bindId, currentKey, label }) => (
    <div className="flex items-center justify-between py-1.5">
      <span className="text-sm" style={{ color: '#AAB' }}>{label}</span>
      <button
        onClick={() => handleRebind(bindId)}
        className="px-4 py-1 rounded text-sm font-mono font-bold min-w-[60px] text-center transition-all"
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
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl p-6 relative"
        style={{ background: '#0d0d1a', border: '1px solid #222' }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5" style={{ color: '#00BBFF' }} />
            <h2 className="text-lg font-bold text-white tracking-wider">SETTINGS</h2>
          </div>
          <div className="flex gap-2">
            <button onClick={resetToDefaults} className="p-2 rounded hover:bg-white/5" title="Reset"><RotateCcw className="w-4 h-4" style={{ color: '#667' }} /></button>
            <button onClick={onClose} className="p-2 rounded hover:bg-white/5"><X className="w-4 h-4" style={{ color: '#667' }} /></button>
          </div>
        </div>

        <div className="flex gap-1 mb-5 flex-wrap">
          {tabs.map(tab => (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold tracking-wider transition-all"
              style={{ background: activeTab === tab.id ? '#00BBFF22' : 'transparent', color: activeTab === tab.id ? '#00BBFF' : '#667', border: `1px solid ${activeTab === tab.id ? '#00BBFF33' : 'transparent'}` }}>
              {tab.icon}{tab.label}
            </button>
          ))}
        </div>

        <div className="space-y-4">
          {activeTab === 'input' && (
            <>
              {/* Input Mode Selector */}
              <div className="p-4 rounded-lg mb-4" style={{ background: '#111', border: '1px solid #222' }}>
                <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>INPUT MODE</div>
                <div className="flex gap-2">
                  {([
                    { mode: 'keyboard' as InputMode, label: 'Keyboard', icon: <Keyboard className="w-3.5 h-3.5" /> },
                    { mode: 'mouse+keyboard' as InputMode, label: 'Mouse+KB', icon: <Mouse className="w-3.5 h-3.5" /> },
                    { mode: 'mouse+keyboard-poll' as InputMode, label: 'Mouse Poll', icon: <Mouse className="w-3.5 h-3.5" /> },
                    { mode: 'gamepad' as InputMode, label: 'Gamepad', icon: <Gamepad2 className="w-3.5 h-3.5" /> },
                  ]).map(({ mode, label, icon }) => (
                    <button key={mode} onClick={() => handleInputModeChange(mode)}
                      className="flex items-center gap-1 px-2 py-2 rounded-lg text-xs font-bold tracking-wider flex-1 justify-center transition-all"
                      style={{
                        background: settings.inputMode === mode ? '#00BBFF22' : '#0a0a15',
                        color: settings.inputMode === mode ? '#00BBFF' : '#556',
                        border: `1px solid ${settings.inputMode === mode ? '#00BBFF44' : '#222'}`,
                      }}>
                      {icon}{label}
                    </button>
                  ))}
                </div>
                <p className="text-xs mt-2" style={{ color: '#445' }}>
                  {settings.inputMode === 'keyboard' && 'All inputs via keyboard — knobs use key pairs'}
                  {settings.inputMode === 'mouse+keyboard' && 'BT/FX via keyboard, knobs via mouse movement (left/right half of screen)'}
                  {settings.inputMode === 'mouse+keyboard-poll' && 'BT/FX via keyboard, knobs via mouse position polling (vertical = one knob, horizontal = other)'}
                  {settings.inputMode === 'gamepad' && 'All inputs via connected gamepad controller'}
                </p>
              </div>

              {/* Keyboard bindings (shown for keyboard and mouse+keyboard modes) */}
              {settings.inputMode !== 'gamepad' && (
                <>
                  <div className="text-xs font-bold tracking-wider mb-2" style={{ color: '#556' }}>BT KEYS</div>
                  {['A', 'B', 'C', 'D'].map((l, i) => <KeyButton key={`bt-${i}`} bindId={`bt-${i}`} currentKey={settings.keyBindings.bt[i]} label={`BT-${l}`} />)}
                  <div className="text-xs font-bold tracking-wider mb-2 mt-4" style={{ color: '#556' }}>FX KEYS</div>
                  {['L', 'R'].map((l, i) => <KeyButton key={`fx-${i}`} bindId={`fx-${i}`} currentKey={settings.keyBindings.fx[i]} label={`FX-${l}`} />)}
                </>
              )}

              {/* Knob keys only for pure keyboard mode */}
              {settings.inputMode === 'keyboard' && (
                <>
                  <div className="text-xs font-bold tracking-wider mb-2 mt-4" style={{ color: '#556' }}>KNOB KEYS</div>
                  <KeyButton bindId="knobLeft-0" currentKey={settings.keyBindings.knobLeft[0]} label="Left Knob ←" />
                  <KeyButton bindId="knobLeft-1" currentKey={settings.keyBindings.knobLeft[1]} label="Left Knob →" />
                  <KeyButton bindId="knobRight-0" currentKey={settings.keyBindings.knobRight[0]} label="Right Knob ←" />
                  <KeyButton bindId="knobRight-1" currentKey={settings.keyBindings.knobRight[1]} label="Right Knob →" />
                  <div className="mt-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm" style={{ color: '#AAB' }}>Key Laser Sensitivity</span>
                      <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{(settings.keyLaserSensitivity ?? 3).toFixed(2)}</span>
                    </div>
                    <Slider value={[settings.keyLaserSensitivity ?? 3]} min={0} max={20} step={0.05} onValueChange={([v]) => updateSetting('keyLaserSensitivity', v)} />
                    <p className="text-xs mt-2" style={{ color: '#445' }}>
                      USC key laser sensitivity. 3.00 keeps the previous one-step knob speed. Mouse knobs use Mouse Sensitivity.
                    </p>
                  </div>
                </>
              )}

              {/* Pause + Start key bindings (USC start = open menu / confirm / skip countdown) */}
              <div className="text-xs font-bold tracking-wider mb-2 mt-4" style={{ color: '#556' }}>SYSTEM KEYS</div>
              <KeyButton bindId="pause-0" currentKey={settings.keyBindings.pause || 'Escape'} label="Pause / Menu" />
              <KeyButton bindId="start-0" currentKey={settings.keyBindings.start === ' ' ? 'Space' : (settings.keyBindings.start || 'Space')} label="Start" />

              {/* Laser colors */}
              <div className="text-xs font-bold tracking-wider mb-2 mt-4" style={{ color: '#556' }}>LASER COLORS</div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-sm" style={{ color: '#AAB' }}>Left Laser</span>
                <input type="color" value={settings.laserColors.left}
                  onChange={(e) => updateSetting('laserColors', { ...settings.laserColors, left: e.target.value })}
                  className="w-12 h-8 rounded cursor-pointer bg-transparent" />
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="text-sm" style={{ color: '#AAB' }}>Right Laser</span>
                <input type="color" value={settings.laserColors.right}
                  onChange={(e) => updateSetting('laserColors', { ...settings.laserColors, right: e.target.value })}
                  className="w-12 h-8 rounded cursor-pointer bg-transparent" />
              </div>
              <div className="flex justify-end pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => updateSetting('laserColors', { ...DEFAULT_LASER_COLORS })}
                >
                  Reset laser colors
                </Button>
              </div>

              {/* Mouse sensitivity for mouse+keyboard modes */}
              {(settings.inputMode === 'mouse+keyboard' || settings.inputMode === 'mouse+keyboard-poll') && (
                <div className="mt-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm" style={{ color: '#AAB' }}>Mouse Sensitivity</span>
                    <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>×{settings.mouseSensitivity.toFixed(1)}</span>
                  </div>
                  <Slider value={[settings.mouseSensitivity]} min={0.1} max={50.0} step={0.1} onValueChange={([v]) => updateSetting('mouseSensitivity', v)} />
                  {settings.inputMode === 'mouse+keyboard' && (
                    <p className="text-xs mt-2" style={{ color: '#445' }}>
                      Move mouse on left half of screen for left knob, right half for right knob
                    </p>
                  )}
                </div>
              )}

              {/* Mouse Poll axis mapping */}
              {settings.inputMode === 'mouse+keyboard-poll' && (
                <div className="mt-4 p-3 rounded-lg" style={{ background: '#111', border: '1px solid #222' }}>
                  <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>AXIS → KNOB MAPPING</div>
                  <div className="flex items-center justify-between py-1.5">
                    <span className="text-sm" style={{ color: '#AAB' }}>Horizontal (←→)</span>
                    <div className="flex gap-2">
                      {[0, 1].map(k => (
                        <button key={k} onClick={() => updateSetting('mouseHorizontalKnob', k as 0 | 1)}
                          className="px-3 py-1 rounded text-xs font-bold"
                          style={{
                            background: settings.mouseHorizontalKnob === k ? '#00BBFF22' : '#0a0a15',
                            color: settings.mouseHorizontalKnob === k ? '#00BBFF' : '#556',
                            border: `1px solid ${settings.mouseHorizontalKnob === k ? '#00BBFF44' : '#222'}`,
                          }}>
                          {k === 0 ? 'L Knob' : 'R Knob'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between py-1.5">
                    <span className="text-sm" style={{ color: '#AAB' }}>Vertical (↑↓)</span>
                    <div className="flex gap-2">
                      {[0, 1].map(k => (
                        <button key={k} onClick={() => updateSetting('mouseVerticalKnob', k as 0 | 1)}
                          className="px-3 py-1 rounded text-xs font-bold"
                          style={{
                            background: settings.mouseVerticalKnob === k ? '#FF00AA22' : '#0a0a15',
                            color: settings.mouseVerticalKnob === k ? '#FF00AA' : '#556',
                            border: `1px solid ${settings.mouseVerticalKnob === k ? '#FF00AA44' : '#222'}`,
                          }}>
                          {k === 0 ? 'L Knob' : 'R Knob'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between py-1.5 mt-2">
                    <span className="text-sm" style={{ color: '#AAB' }}>Invert Vertical Axis</span>
                    <button
                      onClick={() => updateSetting('invertVerticalKnob', !settings.invertVerticalKnob)}
                      className="px-3 py-1 rounded text-xs font-bold"
                      style={{
                        background: settings.invertVerticalKnob ? '#FF00AA22' : '#0a0a15',
                        color: settings.invertVerticalKnob ? '#FF00AA' : '#556',
                        border: `1px solid ${settings.invertVerticalKnob ? '#FF00AA44' : '#222'}`,
                      }}>
                      {settings.invertVerticalKnob ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <div className="flex items-center justify-between py-1.5 mt-2">
                    <span className="text-sm" style={{ color: '#AAB' }}>Invert Horizontal Axis</span>
                    <button
                      onClick={() => updateSetting('invertHorizontalKnob', !settings.invertHorizontalKnob)}
                      className="px-3 py-1 rounded text-xs font-bold"
                      style={{
                        background: settings.invertHorizontalKnob ? '#00BBFF22' : '#0a0a15',
                        color: settings.invertHorizontalKnob ? '#00BBFF' : '#556',
                        border: `1px solid ${settings.invertHorizontalKnob ? '#00BBFF44' : '#222'}`,
                      }}>
                      {settings.invertHorizontalKnob ? 'ON' : 'OFF'}
                    </button>
                  </div>
                  <p className="text-xs mt-2" style={{ color: '#445' }}>
                    Polls mouse position each frame. Move up/down for one knob, left/right for the other.
                  </p>
                </div>
              )}

              {/* Raw Input Visualizer (keyboard section) */}
              <div className="mt-6">
                <button
                  onClick={() => setShowRawInput(!showRawInput)}
                  className="w-full text-left p-3 rounded-lg text-xs font-bold tracking-wider transition-all"
                  style={{
                    background: showRawInput ? '#00BBFF11' : '#0a0a15',
                    color: showRawInput ? '#00BBFF' : '#556',
                    border: `1px solid ${showRawInput ? '#00BBFF33' : '#222'}`,
                  }}
                >
                  {showRawInput ? '▾ HIDE RAW INPUT' : '▸ SHOW RAW INPUT VISUALIZER'}
                </button>

                {showRawInput && (
                  <div className="mt-3 p-4 rounded-lg" style={{ background: '#080810', border: '1px solid #1a1a2a' }}>
                    <div className="text-xs font-bold tracking-wider mb-2" style={{ color: '#556' }}>
                      KEYBOARD ({kbKeysDown.size} keys down)
                    </div>
                    <div className="min-h-[32px] flex flex-wrap gap-1 mb-3">
                      {kbKeysDown.size === 0 ? (
                        <span className="text-xs" style={{ color: '#445' }}>Press any key...</span>
                      ) : (
                        Array.from(kbKeysDown).map(key => (
                          <span key={key} className="px-2 py-1 rounded text-xs font-mono font-bold"
                            style={{ background: '#00FF8833', border: '1px solid #00FF88', color: '#00FF88' }}>
                            {key === ' ' ? 'SPACE' : key.toUpperCase()}
                          </span>
                        ))
                      )}
                    </div>

                    {gpDetectedName && (
                      <>
                        <div className="text-xs font-bold tracking-wider mb-2" style={{ color: '#556' }}>
                          GAMEPAD BUTTONS ({gpRawButtons.length})
                        </div>
                        <div className="grid gap-1 mb-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(52px, 1fr))' }}>
                          {gpRawButtons.map((btn, i) => (
                            <div key={i} className="text-center py-1.5 rounded font-mono text-xs transition-all"
                              style={{
                                background: btn.pressed ? '#00FF8833' : '#111',
                                border: `1px solid ${btn.pressed ? '#00FF88' : '#222'}`,
                                color: btn.pressed ? '#00FF88' : '#445',
                              }}>
                              <div className="font-bold">{i}</div>
                              <div style={{ fontSize: '9px' }}>{btn.value.toFixed(2)}</div>
                            </div>
                          ))}
                        </div>
                        <div className="text-xs font-bold tracking-wider mb-2" style={{ color: '#556' }}>
                          GAMEPAD AXES ({gpRawAxes.length})
                        </div>
                        <div className="space-y-2">
                          {gpRawAxes.map((val, i) => (
                            <div key={i} className="flex items-center gap-3">
                              <span className="text-xs font-mono w-8 text-right" style={{ color: '#667' }}>{i}</span>
                              <div className="flex-1 h-4 rounded-full overflow-hidden relative" style={{ background: '#111', border: '1px solid #222' }}>
                                <div className="absolute top-0 bottom-0 w-px" style={{ left: '50%', background: '#334' }} />
                                <div className="absolute top-0 bottom-0 rounded-full transition-all"
                                  style={{
                                    left: val >= 0 ? '50%' : `${(0.5 + val / 2) * 100}%`,
                                    width: `${Math.abs(val) * 50}%`,
                                    background: Math.abs(val) > settings.gamepadDeadzone ? (val > 0 ? '#00BBFF' : '#FF00AA') : '#334',
                                  }} />
                              </div>
                              <span className="text-xs font-mono w-16 text-right" style={{ color: Math.abs(val) > settings.gamepadDeadzone ? '#FFF' : '#445' }}>
                                {val >= 0 ? '+' : ''}{val.toFixed(4)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'menunav' && (
            <>
              <p className="text-xs mb-4" style={{ color: '#778' }}>
                Each menu action has a paired keyboard key + gamepad button so you can use both at once.
                Click a value to rebind. Gamepad rebinds: click then press the button on your controller.
              </p>
              {([
                { key: 'up', label: 'Up' },
                { key: 'down', label: 'Down' },
                { key: 'left', label: 'Left' },
                { key: 'right', label: 'Right' },
                { key: 'confirm', label: 'Confirm' },
                { key: 'back', label: 'Back' },
                { key: 'start', label: 'Start' },
              ] as const).map(({ key, label }) => {
                const kbId = `menu-${key}`;
                const gpField = ('gp' + key.charAt(0).toUpperCase() + key.slice(1)) as keyof MenuBindings;
                const gpVal = settings.menuBindings[gpField] as number;
                const kbVal = settings.menuBindings[key] as string;
                return (
                  <div key={key} className="flex items-center justify-between py-2 border-b" style={{ borderColor: '#1a1a2a' }}>
                    <span className="text-sm font-bold" style={{ color: '#AAB' }}>{label}</span>
                    <div className="flex gap-2">
                      <button onClick={() => handleRebind(kbId)}
                        className="px-3 py-1 rounded text-xs font-mono font-bold min-w-[70px] text-center"
                        style={{
                          background: rebindingKey === kbId ? '#FF00AA33' : '#111',
                          border: `1px solid ${rebindingKey === kbId ? '#FF00AA' : '#334'}`,
                          color: rebindingKey === kbId ? '#FF00AA' : '#FFF',
                        }}>
                        {rebindingKey === kbId ? '...' : (kbVal === ' ' ? 'Space' : kbVal.toUpperCase())}
                      </button>
                      <button onClick={() => setGpBindTarget(gpBindTarget === null ? null : null)}
                        onMouseDown={(ev) => {
                          ev.preventDefault();
                          // Listen for next gp button press and assign
                          const baseline = (() => {
                            const gp = Array.from(navigator.getGamepads()).find(g => g);
                            return gp ? gp.buttons.map(b => b.pressed) : [];
                          })();
                          let raf = 0;
                          const poll = () => {
                            const gp = Array.from(navigator.getGamepads()).find(g => g);
                            if (gp) {
                              for (let i = 0; i < gp.buttons.length; i++) {
                                if (gp.buttons[i].pressed && !baseline[i]) {
                                  updateMenuBinding(gpField, i);
                                  cancelAnimationFrame(raf);
                                  return;
                                }
                              }
                            }
                            raf = requestAnimationFrame(poll);
                          };
                          raf = requestAnimationFrame(poll);
                          // auto-cancel after 5s
                          setTimeout(() => cancelAnimationFrame(raf), 5000);
                        }}
                        className="px-3 py-1 rounded text-xs font-mono font-bold min-w-[70px] text-center"
                        style={{ background: '#111', border: '1px solid #334', color: '#00BBFF' }}>
                        GP {gpVal >= 0 ? gpVal : '-'}
                      </button>
                    </div>
                  </div>
                );
              })}
              <p className="text-xs mt-4" style={{ color: '#445' }}>
                Click a GP button then press a button on your controller within 5s to rebind it.
              </p>
            </>
          )}

          {activeTab === 'gameplay' && (
            <>
              <div className="p-4 rounded-lg" style={{ background: '#111', border: '1px solid #222' }}>
                <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>GAMEPLAY SKIN</div>
                <div className="flex gap-2 flex-wrap">
                  {([
                    { value: 'exceed-gear' as GameplaySkinId, label: 'EXCEED GEAR' },
                    { value: 'classic' as GameplaySkinId, label: 'CLASSIC' },
                  ]).map(opt => (
                    <button key={opt.value} onClick={() => updateSetting('gameplaySkin', opt.value)}
                      className="px-3 py-1.5 rounded text-xs font-bold tracking-wider"
                      style={{
                        background: settings.gameplaySkin === opt.value ? '#00BBFF22' : '#0a0a15',
                        color: settings.gameplaySkin === opt.value ? '#00BBFF' : '#556',
                        border: `1px solid ${settings.gameplaySkin === opt.value ? '#00BBFF44' : '#222'}`,
                      }}>
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs mt-2" style={{ color: '#445' }}>
                  EXCEED GEAR is drawn in the game (no cabinet art). CLASSIC is the previous look. The console follows the highway either way.
                </p>
              </div>

              {/* Lane Speed */}
              <div className="p-4 rounded-lg" style={{ background: '#111', border: '1px solid #222' }}>
                <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>LANE SPEED</div>
                <div className="flex gap-2 mb-3">
                  {(['HI-SPEED', 'CONSTANT', 'MMOD'] as LaneSpeedType[]).map(type => (
                    <button key={type} onClick={() => updateSetting('laneSpeedType', type)}
                      className="px-3 py-1.5 rounded text-xs font-bold tracking-wider"
                      style={{ background: settings.laneSpeedType === type ? '#00BBFF22' : '#0a0a15', color: settings.laneSpeedType === type ? '#00BBFF' : '#556', border: `1px solid ${settings.laneSpeedType === type ? '#00BBFF44' : '#222'}` }}>
                      {type}
                    </button>
                  ))}
                </div>
                {settings.laneSpeedType === 'MMOD' ? (
                  <>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm" style={{ color: '#AAB' }}>MMOD target (× at peak BPM)</span>
                      <span className="text-sm font-mono font-bold" style={{ color: '#FFD700' }}>×{settings.mmodTarget.toFixed(1)}</span>
                    </div>
                    <Slider
                      value={[settings.mmodTarget]}
                      min={1.0} max={10.0} step={0.1}
                      onValueChange={([v]) => updateSetting('mmodTarget', v)}
                    />
                    <p className="text-xs mt-2" style={{ color: '#445' }}>
                      Fixed ceiling at peak BPM — slower sections scroll proportionally slower (BPM-aware, capped at peak).
                    </p>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm" style={{ color: '#AAB' }}>
                        {settings.laneSpeedType === 'HI-SPEED' ? 'HI-SPEED' : 'Constant BPM'}
                      </span>
                      <span className="text-sm font-mono font-bold" style={{ color: '#FFD700' }}>
                        {settings.laneSpeedType === 'HI-SPEED'
                          ? `×${settings.scrollSpeed.toFixed(1)}`
                          : `${Math.round(settings.scrollSpeed * 120)}`
                        }
                      </span>
                    </div>
                    <Slider
                      value={[settings.scrollSpeed]}
                      min={0.5} max={10.0} step={0.1}
                      onValueChange={([v]) => updateSetting('scrollSpeed', v)}
                    />
                    <p className="text-xs mt-2" style={{ color: '#445' }}>
                      {settings.laneSpeedType === 'HI-SPEED'
                        ? 'Multiplied by current BPM to determine scroll speed'
                        : 'Notes scroll at a fixed speed regardless of BPM'
                      }
                    </p>
                  </>
                )}
              </div>

              {/* Gauge Type */}
              <div className="p-4 rounded-lg" style={{ background: '#111', border: '1px solid #222' }}>
                <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>GAUGE TYPE</div>
                <div className="space-y-2">
                  {GAUGE_OPTIONS.map(opt => (
                    <button key={opt.value} onClick={() => updateSetting('gaugeType', opt.value)}
                      className="w-full text-left p-3 rounded-lg transition-all"
                      style={{
                        background: settings.gaugeType === opt.value ? `${opt.color}11` : '#0a0a15',
                        border: `1px solid ${settings.gaugeType === opt.value ? `${opt.color}44` : '#1a1a2a'}`,
                      }}>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold" style={{ color: settings.gaugeType === opt.value ? opt.color : '#778' }}>
                          {opt.label}
                        </span>
                        {settings.gaugeType === opt.value && (
                          <span className="text-xs px-2 py-0.5 rounded" style={{ background: `${opt.color}22`, color: opt.color }}>ACTIVE</span>
                        )}
                      </div>
                      <p className="text-xs mt-1" style={{ color: '#556' }}>{opt.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Chain Position */}
              <div className="p-4 rounded-lg mt-4" style={{ background: '#111', border: '1px solid #222' }}>
                <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>CHAIN DISPLAY POSITION</div>
                <div className="flex gap-2 flex-wrap">
                  {([
                    { value: 'center' as const, label: 'Center' },
                    { value: 'upper' as const, label: 'Upper' },
                    { value: 'upper+' as const, label: 'Upper +' },
                    { value: 'judge-line' as const, label: 'Judge Line' },
                  ]).map(opt => (
                    <button key={opt.value} onClick={() => updateSetting('chainPosition', opt.value)}
                      className="px-3 py-1.5 rounded text-xs font-bold tracking-wider"
                      style={{
                        background: settings.chainPosition === opt.value ? '#00BBFF22' : '#0a0a15',
                        color: settings.chainPosition === opt.value ? '#00BBFF' : '#556',
                        border: `1px solid ${settings.chainPosition === opt.value ? '#00BBFF44' : '#222'}`,
                      }}>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* BG Dim */}
              <div className="flex items-center justify-between mb-2 mt-4">
                <span className="text-sm" style={{ color: '#AAB' }}>Background Dim</span>
                <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{settings.bgDim}%</span>
              </div>
              <Slider value={[settings.bgDim]} min={0} max={100} step={5} onValueChange={([v]) => updateSetting('bgDim', v)} />

              {/* Auto-play Lasers */}
              <div className="p-4 rounded-lg mt-4" style={{ background: '#111', border: '1px solid #222' }}>
                <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>AUTO-PLAY</div>
                <div className="flex gap-2 flex-wrap">
                  {([
                    { value: 'off' as const, label: 'OFF' },
                    { value: 'laser' as const, label: 'LASER' },
                    { value: 'button' as const, label: 'BUTTON' },
                    { value: 'all' as const, label: 'ALL' },
                  ]).map(opt => (
                    <button key={opt.value} onClick={() => {
                      updateSetting('autoPlayMode', opt.value);
                      updateSetting('autoPlayLasers', opt.value === 'laser' || opt.value === 'all');
                    }}
                      className="px-3 py-1.5 rounded text-xs font-bold tracking-wider flex-1"
                      style={{
                        background: (settings.autoPlayMode || (settings.autoPlayLasers ? 'laser' : 'off')) === opt.value ? '#00BBFF22' : '#0a0a15',
                        color: (settings.autoPlayMode || (settings.autoPlayLasers ? 'laser' : 'off')) === opt.value ? '#00BBFF' : '#556',
                        border: `1px solid ${(settings.autoPlayMode || (settings.autoPlayLasers ? 'laser' : 'off')) === opt.value ? '#00BBFF44' : '#222'}`,
                      }}>
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs mt-2" style={{ color: '#445' }}>
                  Laser = auto-play TSUMAMI only · Button = auto-play BT/FX only · All = full auto
                </p>
              </div>

              {/* Framerate Cap */}
              <div className="p-4 rounded-lg mt-4" style={{ background: '#111', border: '1px solid #222' }}>
                <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>FRAMERATE CAP</div>
                <div className="flex gap-2 flex-wrap">
                  {[
                    { v: 0, label: 'Uncapped' },
                    { v: 60, label: '60' },
                    { v: 120, label: '120' },
                    { v: 144, label: '144' },
                    { v: 240, label: '240' },
                  ].map(opt => (
                    <button key={opt.v} onClick={() => updateSetting('framerateCap', opt.v)}
                      className="px-3 py-1.5 rounded text-xs font-bold tracking-wider"
                      style={{
                        background: settings.framerateCap === opt.v ? '#00BBFF22' : '#0a0a15',
                        color: settings.framerateCap === opt.v ? '#00BBFF' : '#556',
                        border: `1px solid ${settings.framerateCap === opt.v ? '#00BBFF44' : '#222'}`,
                      }}>
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs mt-2" style={{ color: '#445' }}>
                  Limits render rate. Logic still runs every frame for accurate scoring/input.
                </p>
              </div>

              {/* Landscape Highway Zoom */}
              <div className="p-4 rounded-lg mt-4" style={{ background: '#111', border: '1px solid #222' }}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm" style={{ color: '#AAB' }}>Landscape Highway Zoom</span>
                  <span className="text-sm font-mono" style={{ color: '#FFD700' }}>×{settings.landscapeZoom.toFixed(2)}</span>
                </div>
                <Slider value={[settings.landscapeZoom]} min={1.0} max={1.5} step={0.05}
                  onValueChange={([v]) => updateSetting('landscapeZoom', v)} />
                <p className="text-xs mt-2" style={{ color: '#445' }}>
                  USC-style: zooms the highway in landscape orientation. HUD stays snapped to viewport edges.
                </p>
              </div>
            </>
          )}

          {activeTab === 'audio' && (
            <>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm" style={{ color: '#AAB' }}>Master Volume</span>
                <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{settings.masterVolume}%</span>
              </div>
              <Slider value={[settings.masterVolume]} min={0} max={100} step={1} onValueChange={([v]) => updateSetting('masterVolume', v)} />
              <div className="flex items-center justify-between mb-2 mt-6">
                <span className="text-sm" style={{ color: '#AAB' }}>Effect Volume</span>
                <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{settings.effectVolume}%</span>
              </div>
              <Slider value={[settings.effectVolume]} min={0} max={100} step={1} onValueChange={([v]) => updateSetting('effectVolume', v)} />
              <p className="text-xs mt-2" style={{ color: '#445' }}>
                Scales slam, clap and FX-chip samples under master volume. The song uses master only.
              </p>
            </>
          )}

          {activeTab === 'input' && settings.inputMode === 'gamepad' && (
            <>
              {/* Detected gamepad */}
              <div className="p-3 rounded-lg mb-4" style={{ background: gpDetectedName ? '#00FF8808' : '#FF222208', border: `1px solid ${gpDetectedName ? '#00FF8822' : '#FF222222'}` }}>
                <div className="text-xs font-bold tracking-wider mb-1" style={{ color: '#556' }}>DETECTED CONTROLLER</div>
                <div className="text-sm font-mono" style={{ color: gpDetectedName ? '#00FF88' : '#FF4444' }}>
                  {gpDetectedName || 'No gamepad detected'}
                </div>
                {!gpDetectedName && (
                  <div className="text-xs mt-2" style={{ color: '#778' }}>
                    <p>• Ensure controller is in <strong style={{ color: '#FA4' }}>Mode 3</strong> (Gamepad/HID mode)</p>
                    <p>• <strong style={{ color: '#FA4' }}>Press any button</strong> on the controller — browsers require interaction before detection</p>
                    <p>• Try a different USB port or cable</p>
                    <p>• Check <strong style={{ color: '#FA4' }}>chrome://device-log</strong> for USB issues</p>
                  </div>
                )}
              </div>

              {settings.inputMode !== 'gamepad' && (
                <div className="p-3 rounded-lg mb-4" style={{ background: '#FF880011', border: '1px solid #FF880022' }}>
                  <p className="text-xs" style={{ color: '#FA4' }}>
                    Switch to <strong>Gamepad</strong> input mode in the Keys tab to use controller input during gameplay.
                  </p>
                </div>
              )}

              {(
                <>
                  <p className="text-xs mb-4" style={{ color: '#556' }}>
                    Click a binding then press the corresponding button/move the axis on your controller to assign it.
                  </p>

                  {/* BT Buttons */}
                  <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>BT BUTTONS</div>
                  {['A', 'B', 'C', 'D'].map((label, i) => {
                    const isBinding = gpBindTarget?.type === 'bt' && gpBindTarget.index === i;
                    return (
                      <div key={`bt-${i}`} className="flex items-center justify-between py-2">
                        <span className="text-sm" style={{ color: '#AAB' }}>BT-{label}</span>
                        <button
                          onClick={() => setGpBindTarget(isBinding ? null : { type: 'bt', index: i })}
                          className="px-4 py-1.5 rounded text-sm font-mono font-bold min-w-[80px] text-center transition-all"
                          style={{
                            background: isBinding ? '#FF00AA33' : '#111',
                            border: `1px solid ${isBinding ? '#FF00AA' : '#334'}`,
                            color: isBinding ? '#FF00AA' : '#FFF',
                            animation: isBinding ? 'pulse 1s infinite' : 'none',
                          }}
                        >
                          {isBinding ? 'Press...' : `Button ${settings.gamepadBindings.bt[i]}`}
                        </button>
                      </div>
                    );
                  })}

                  {/* FX Buttons */}
                  <div className="text-xs font-bold tracking-wider mb-3 mt-4" style={{ color: '#556' }}>FX BUTTONS</div>
                  {['L', 'R'].map((label, i) => {
                    const isBinding = gpBindTarget?.type === 'fx' && gpBindTarget.index === i;
                    return (
                      <div key={`fx-${i}`} className="flex items-center justify-between py-2">
                        <span className="text-sm" style={{ color: '#FA4' }}>FX-{label}</span>
                        <button
                          onClick={() => setGpBindTarget(isBinding ? null : { type: 'fx', index: i })}
                          className="px-4 py-1.5 rounded text-sm font-mono font-bold min-w-[80px] text-center transition-all"
                          style={{
                            background: isBinding ? '#FF00AA33' : '#111',
                            border: `1px solid ${isBinding ? '#FF00AA' : '#643'}`,
                            color: isBinding ? '#FF00AA' : '#FA4',
                            animation: isBinding ? 'pulse 1s infinite' : 'none',
                          }}
                        >
                          {isBinding ? 'Press...' : `Button ${settings.gamepadBindings.fx[i]}`}
                        </button>
                      </div>
                    );
                  })}

                  {/* Knob Axes */}
                  <div className="text-xs font-bold tracking-wider mb-3 mt-4" style={{ color: '#556' }}>KNOB AXES</div>
                  {[
                    { label: 'Left Knob', side: 'left' as const, color: '#00BBFF', value: settings.gamepadBindings.knobLeftAxis },
                    { label: 'Right Knob', side: 'right' as const, color: '#FF00AA', value: settings.gamepadBindings.knobRightAxis },
                  ].map(({ label, side, color, value }) => {
                    const isBinding = gpBindTarget?.type === 'knobAxis' && gpBindTarget.side === side;
                    return (
                      <div key={side} className="flex items-center justify-between py-2">
                        <span className="text-sm" style={{ color }}>{label}</span>
                        <button
                          onClick={() => setGpBindTarget(isBinding ? null : { type: 'knobAxis', side })}
                          className="px-4 py-1.5 rounded text-sm font-mono font-bold min-w-[80px] text-center transition-all"
                          style={{
                            background: isBinding ? '#FF00AA33' : '#111',
                            border: `1px solid ${isBinding ? '#FF00AA' : '#334'}`,
                            color: isBinding ? '#FF00AA' : color,
                            animation: isBinding ? 'pulse 1s infinite' : 'none',
                          }}
                        >
                          {isBinding ? 'Move...' : `Axis ${value}`}
                        </button>
                      </div>
                    );
                  })}

                  {/* Deadzone */}
                  <div className="flex items-center justify-between mb-2 mt-4">
                    <span className="text-sm" style={{ color: '#AAB' }}>Deadzone</span>
                    <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{(settings.gamepadDeadzone * 100).toFixed(0)}%</span>
                  </div>
                  <Slider value={[settings.gamepadDeadzone]} min={0.05} max={0.5} step={0.05} onValueChange={([v]) => updateSetting('gamepadDeadzone', v)} />

                  <div className="flex items-center justify-between mb-2 mt-4">
                    <span className="text-sm" style={{ color: '#AAB' }}>Controller Laser Sensitivity</span>
                    <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{(settings.laserSensitivity ?? 1).toFixed(2)}</span>
                  </div>
                  <Slider value={[settings.laserSensitivity ?? 1]} min={0} max={20} step={0.05} onValueChange={([v]) => updateSetting('laserSensitivity', v)} />
                  <p className="text-xs mt-2" style={{ color: '#445' }}>
                    USC controller sensitivity. 1.00 keeps the previous knob speed.
                  </p>

                  {/* Raw Input Visualizer */}
                  <div className="mt-6">
                    <button
                      onClick={() => setShowRawInput(!showRawInput)}
                      className="w-full text-left p-3 rounded-lg text-xs font-bold tracking-wider transition-all"
                      style={{
                        background: showRawInput ? '#00BBFF11' : '#0a0a15',
                        color: showRawInput ? '#00BBFF' : '#556',
                        border: `1px solid ${showRawInput ? '#00BBFF33' : '#222'}`,
                      }}
                    >
                      {showRawInput ? '▾ HIDE RAW INPUT' : '▸ SHOW RAW INPUT VISUALIZER'}
                    </button>

                    {showRawInput && (
                      <div className="mt-3 p-4 rounded-lg" style={{ background: '#080810', border: '1px solid #1a1a2a' }}>
                        {/* Keyboard */}
                        <div className="text-xs font-bold tracking-wider mb-2" style={{ color: '#556' }}>
                          KEYBOARD ({kbKeysDown.size} keys down)
                        </div>
                        <div className="min-h-[32px] flex flex-wrap gap-1 mb-4">
                          {kbKeysDown.size === 0 ? (
                            <span className="text-xs" style={{ color: '#445' }}>Press any key...</span>
                          ) : (
                            Array.from(kbKeysDown).map(key => (
                              <span key={key} className="px-2 py-1 rounded text-xs font-mono font-bold"
                                style={{ background: '#00FF8833', border: '1px solid #00FF88', color: '#00FF88' }}>
                                {key === ' ' ? 'SPACE' : key.toUpperCase()}
                              </span>
                            ))
                          )}
                        </div>

                        {!gpDetectedName ? (
                          <p className="text-xs text-center" style={{ color: '#FF4444' }}>No gamepad detected — press a button on your controller</p>
                        ) : (
                          <>
                            <div className="text-xs font-bold tracking-wider mb-2" style={{ color: '#556' }}>
                              BUTTONS ({gpRawButtons.length})
                            </div>
                            <div className="grid gap-1 mb-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(52px, 1fr))' }}>
                              {gpRawButtons.map((btn, i) => (
                                <div key={i} className="text-center py-1.5 rounded font-mono text-xs transition-all"
                                  style={{
                                    background: btn.pressed ? '#00FF8833' : '#111',
                                    border: `1px solid ${btn.pressed ? '#00FF88' : '#222'}`,
                                    color: btn.pressed ? '#00FF88' : '#445',
                                    boxShadow: btn.pressed ? '0 0 8px #00FF8844' : 'none',
                                  }}>
                                  <div className="font-bold">{i}</div>
                                  <div style={{ fontSize: '9px' }}>{btn.value.toFixed(2)}</div>
                                </div>
                              ))}
                            </div>
                            <div className="text-xs font-bold tracking-wider mb-2" style={{ color: '#556' }}>
                              AXES ({gpRawAxes.length})
                            </div>
                            <div className="space-y-2">
                              {gpRawAxes.map((val, i) => (
                                <div key={i} className="flex items-center gap-3">
                                  <span className="text-xs font-mono w-8 text-right" style={{ color: '#667' }}>{i}</span>
                                  <div className="flex-1 h-4 rounded-full overflow-hidden relative" style={{ background: '#111', border: '1px solid #222' }}>
                                    <div className="absolute top-0 bottom-0 w-px" style={{ left: '50%', background: '#334' }} />
                                    <div className="absolute top-0 bottom-0 rounded-full transition-all"
                                      style={{
                                        left: val >= 0 ? '50%' : `${(0.5 + val / 2) * 100}%`,
                                        width: `${Math.abs(val) * 50}%`,
                                        background: Math.abs(val) > settings.gamepadDeadzone ? (val > 0 ? '#00BBFF' : '#FF00AA') : '#334',
                                      }} />
                                  </div>
                                  <span className="text-xs font-mono w-16 text-right" style={{ color: Math.abs(val) > settings.gamepadDeadzone ? '#FFF' : '#445' }}>
                                    {val >= 0 ? '+' : ''}{val.toFixed(4)}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </>
          )}

          {activeTab === 'calibration' && (
            <>
              <div className="text-sm mb-4" style={{ color: '#AAB' }}>Adjust offset to sync notes with music.</div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm" style={{ color: '#AAB' }}>Audio Offset</span>
                <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{settings.audioOffset}ms</span>
              </div>
              <Slider value={[settings.audioOffset]} min={-200} max={200} step={1} onValueChange={([v]) => updateSetting('audioOffset', v)} />
              <div className="flex items-center justify-between mb-2 mt-6">
                <span className="text-sm" style={{ color: '#AAB' }}>Input Offset</span>
                <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{settings.inputOffset}ms</span>
              </div>
              <Slider value={[settings.inputOffset]} min={-100} max={100} step={1} onValueChange={([v]) => updateSetting('inputOffset', v)} />
              <div className="flex items-center justify-between mb-2 mt-6">
                <span className="text-sm" style={{ color: '#AAB' }}>Laser Offset</span>
                <span className="text-sm font-mono" style={{ color: '#FF00AA' }}>{settings.laserOffset}ms</span>
              </div>
              <Slider value={[settings.laserOffset]} min={-200} max={200} step={1} onValueChange={([v]) => updateSetting('laserOffset', v)} />
              <p className="text-[10px] mt-1" style={{ color: '#445' }}>Laser judgement only, same sign as button input offset. Buttons keep using Input Offset. Visuals are unchanged.</p>
              <div className="flex items-center justify-between mb-2 mt-6">
                <span className="text-sm" style={{ color: '#AAB' }}>Visual Offset</span>
                <span className="text-sm font-mono" style={{ color: '#00BBFF' }}>{settings.visualOffset}ms</span>
              </div>
              <Slider value={[settings.visualOffset]} min={-100} max={100} step={1} onValueChange={([v]) => updateSetting('visualOffset', v)} />
              <p className="text-[10px] mt-1" style={{ color: '#445' }}>Negative = notes appear earlier (compensates audio latency)</p>
              <div className="mt-6 p-4 rounded-lg" style={{ background: '#111', border: '1px solid #222' }}>
                <div className="text-xs font-bold tracking-wider mb-3" style={{ color: '#556' }}>TAP CALIBRATION</div>
                <p className="text-xs mb-3" style={{ color: '#778' }}>Tap in sync with the metronome, then apply.</p>
                <div className="flex gap-2">
                  <Button onClick={startCalibration} className="text-xs px-4 py-2" style={{ background: '#00BBFF22', color: '#00BBFF', border: '1px solid #00BBFF33' }}>Start</Button>
                  <Button onClick={tapCalibration} className="text-xs px-6 py-2 flex-1" style={{ background: '#FF00AA22', color: '#FF00AA', border: '1px solid #FF00AA33' }}>TAP ({calibrationBeats.length})</Button>
                  <Button onClick={stopCalibration} className="text-xs px-4 py-2" style={{ background: '#00FF8822', color: '#00FF88', border: '1px solid #00FF8833' }}>Apply</Button>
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
