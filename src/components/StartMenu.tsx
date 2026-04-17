import React, { useEffect, useState, useRef } from 'react';
import { Play, Target, Settings as SettingsIcon, LogOut, User, LogIn } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useNavigate } from 'react-router-dom';
import { loadSettings } from '@/lib/settings';
import SettingsMenu from './SettingsMenu';

export type StartChoice = 'play' | 'practice';

interface StartMenuProps {
  onChoose: (choice: StartChoice) => void;
}

interface MenuItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
  accent?: string;
}

const StartMenu: React.FC<StartMenuProps> = ({ onChoose }) => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [focusIdx, setFocusIdx] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef(loadSettings());
  const lastButtonsRef = useRef<boolean[]>([]);
  const gpRafRef = useRef<number>(0);

  const items: MenuItem[] = [
    { id: 'play', label: 'PLAY', icon: <Play className="w-5 h-5" />, onSelect: () => onChoose('play'), accent: '#00BBFF' },
    { id: 'practice', label: 'PRACTICE', icon: <Target className="w-5 h-5" />, onSelect: () => onChoose('practice'), accent: '#FFAA00' },
    { id: 'settings', label: 'SETTINGS', icon: <SettingsIcon className="w-5 h-5" />, onSelect: () => setSettingsOpen(true), accent: '#AA88FF' },
    {
      id: 'auth',
      label: user ? 'SIGN OUT' : 'SIGN IN',
      icon: user ? <LogOut className="w-5 h-5" /> : <LogIn className="w-5 h-5" />,
      onSelect: () => { if (user) signOut(); else navigate('/auth'); },
      accent: '#FF5577',
    },
  ];

  // Keyboard nav
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (settingsOpen) return;
      const m = settingsRef.current.menuBindings;
      if (e.key === m.up) { e.preventDefault(); setFocusIdx(i => (i - 1 + items.length) % items.length); }
      else if (e.key === m.down) { e.preventDefault(); setFocusIdx(i => (i + 1) % items.length); }
      else if (e.key === m.confirm || e.key === m.start) { e.preventDefault(); items[focusIdx].onSelect(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusIdx, settingsOpen, items]);

  // Gamepad nav
  useEffect(() => {
    let active = true;
    const poll = () => {
      if (!active) return;
      if (!settingsOpen) {
        const gps = navigator.getGamepads();
        const gp = Array.from(gps).find(g => g);
        if (gp) {
          const m = settingsRef.current.menuBindings;
          const pressed = gp.buttons.map(b => b.pressed);
          const wasPressed = lastButtonsRef.current;
          const justPressed = (idx: number) => idx >= 0 && pressed[idx] && !wasPressed[idx];
          if (justPressed(m.gpUp)) setFocusIdx(i => (i - 1 + items.length) % items.length);
          else if (justPressed(m.gpDown)) setFocusIdx(i => (i + 1) % items.length);
          else if (justPressed(m.gpConfirm) || justPressed(m.gpStart)) items[focusIdx].onSelect();
          lastButtonsRef.current = pressed;
        }
      }
      gpRafRef.current = requestAnimationFrame(poll);
    };
    gpRafRef.current = requestAnimationFrame(poll);
    return () => { active = false; cancelAnimationFrame(gpRafRef.current); };
  }, [focusIdx, settingsOpen, items]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center relative overflow-hidden" style={{ background: '#06060e' }}>
      {/* Backdrop gradient */}
      <div className="absolute inset-0 pointer-events-none" style={{
        background: 'radial-gradient(circle at 50% 30%, rgba(0,187,255,0.08), transparent 60%), radial-gradient(circle at 80% 80%, rgba(255,0,170,0.06), transparent 50%)',
      }} />

      {/* Title */}
      <div className="relative z-10 text-center mb-10">
        <h1 className="text-6xl md:text-7xl font-black tracking-widest" style={{
          background: 'linear-gradient(135deg, #00BBFF, #FF00AA)',
          WebkitBackgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
          letterSpacing: '0.15em',
        }}>WEBVOLTEX</h1>
        <p className="text-xs mt-2 tracking-[0.4em]" style={{ color: '#556' }}>WEB-BASED SDVX CLONE</p>
      </div>

      {/* Auth chip */}
      {user && (
        <div className="absolute top-4 right-4 flex items-center gap-2 px-3 py-1.5 rounded-full" style={{ background: '#0d0d1a', border: '1px solid #222' }}>
          <User className="w-3 h-3" style={{ color: '#00BBFF' }} />
          <span className="text-xs font-mono" style={{ color: '#AAB' }}>{user.email}</span>
        </div>
      )}

      {/* Menu */}
      <div className="relative z-10 flex flex-col gap-3 w-72">
        {items.map((it, i) => {
          const focused = i === focusIdx;
          return (
            <button
              key={it.id}
              onClick={() => { setFocusIdx(i); it.onSelect(); }}
              onMouseEnter={() => setFocusIdx(i)}
              className="group flex items-center gap-4 px-6 py-4 rounded-lg transition-all"
              style={{
                background: focused ? `${it.accent}18` : '#0d0d1a',
                border: `1px solid ${focused ? it.accent : '#1a1a2a'}`,
                transform: focused ? 'translateX(8px)' : 'none',
                boxShadow: focused ? `0 0 24px ${it.accent}44` : 'none',
              }}
            >
              <span style={{ color: focused ? it.accent : '#556' }}>{it.icon}</span>
              <span className="text-base font-bold tracking-[0.2em]" style={{ color: focused ? '#FFF' : '#778' }}>
                {it.label}
              </span>
              {focused && (
                <span className="ml-auto text-xs tracking-widest" style={{ color: it.accent }}>►</span>
              )}
            </button>
          );
        })}
      </div>

      <p className="relative z-10 mt-10 text-xs tracking-widest" style={{ color: '#445' }}>
        ↑/↓ NAVIGATE · ENTER SELECT · ESC BACK
      </p>

      <SettingsMenu
        isOpen={settingsOpen}
        onClose={() => { settingsRef.current = loadSettings(); setSettingsOpen(false); }}
        onSettingsChange={(s) => { settingsRef.current = s; }}
      />
    </div>
  );
};

export default StartMenu;
