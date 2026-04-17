import React, { useEffect, useState, useRef } from 'react';
import { Play, Target, Settings as SettingsIcon, LogOut, User, LogIn, Cloud } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useNavigate } from 'react-router-dom';
import { loadSettings } from '@/lib/settings';
import SettingsMenu from './SettingsMenu';
import MenuShell from './menu/MenuShell';
import HexButton from './menu/HexButton';
import NeonPanel from './menu/NeonPanel';

export type StartChoice = 'play' | 'practice';

interface StartMenuProps {
  onChoose: (choice: StartChoice) => void;
}

interface MenuItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
  accent: string;
  topLabel?: string;
}

const StartMenu: React.FC<StartMenuProps> = ({ onChoose }) => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [focusIdx, setFocusIdx] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef(loadSettings());
  const lastButtonsRef = useRef<boolean[]>([]);
  const gpRafRef = useRef<number>(0);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const items: MenuItem[] = [
    { id: 'play',     label: 'PLAY',     icon: <Play className="w-5 h-5" />,         onSelect: () => onChoose('play'),     accent: '#00BBFF', topLabel: 'MODE 01' },
    { id: 'practice', label: 'PRACTICE', icon: <Target className="w-5 h-5" />,       onSelect: () => onChoose('practice'), accent: '#FFAA00', topLabel: 'MODE 02' },
    { id: 'settings', label: 'SETTINGS', icon: <SettingsIcon className="w-5 h-5" />, onSelect: () => setSettingsOpen(true), accent: '#AA88FF', topLabel: 'SYS 01' },
    {
      id: 'auth',
      label: user ? 'SIGN OUT' : 'SIGN IN',
      icon: user ? <LogOut className="w-5 h-5" /> : <LogIn className="w-5 h-5" />,
      onSelect: () => { if (user) signOut(); else navigate('/auth'); },
      accent: '#FF5577',
      topLabel: 'SYS 02',
    },
  ];

  // Keyboard nav
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (settingsOpen) return;
      const m = settingsRef.current.menuBindings;
      if (e.key === m.up || e.key === m.left)        { e.preventDefault(); setFocusIdx(i => (i - 1 + items.length) % items.length); }
      else if (e.key === m.down || e.key === m.right) { e.preventDefault(); setFocusIdx(i => (i + 1) % items.length); }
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

  const ts = now.toISOString().slice(11, 19);

  return (
    <MenuShell
      systemLabel="WEBVOLTEX // BOOT OK"
      systemValue={`SESSION ${ts}`}
    >
      <div className="flex-1 flex flex-col items-center justify-center px-6 py-16">
        {/* Mega title lockup */}
        <div className="relative mb-10 text-center select-none">
          <div className="absolute inset-x-0 -top-6 flex items-center justify-center gap-2 text-[9px] font-mono tracking-[0.5em]" style={{ color: '#445' }}>
            <span style={{ background: '#00BBFF', width: 16, height: 2 }} />
            SOUND VOLTEX // WEB EDITION
            <span style={{ background: '#FF00AA', width: 16, height: 2 }} />
          </div>
          <h1
            className="font-black tracking-[0.18em] animate-arcade-flicker"
            style={{
              fontSize: 'clamp(3.5rem, 11vw, 7.5rem)',
              lineHeight: 0.92,
              background: 'linear-gradient(180deg, #FFFFFF 0%, #00BBFF 45%, #FF00AA 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              filter: 'drop-shadow(0 0 24px rgba(0, 187, 255, 0.35))',
            }}
          >
            WEBVOLTEX
          </h1>
          {/* Mirror reflection */}
          <h1
            aria-hidden
            className="font-black tracking-[0.18em] absolute inset-x-0 top-full -mt-2 pointer-events-none"
            style={{
              fontSize: 'clamp(3.5rem, 11vw, 7.5rem)',
              lineHeight: 0.92,
              background: 'linear-gradient(0deg, transparent 30%, #00BBFF22 100%)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              transform: 'scaleY(-1)',
              maskImage: 'linear-gradient(0deg, transparent 0%, black 80%)',
            }}
          >
            WEBVOLTEX
          </h1>
        </div>

        {/* Mega PLAY */}
        <div className="relative mb-8">
          <HexButton
            size="xl"
            accent="#00BBFF"
            focused={focusIdx === 0}
            pulse={focusIdx === 0}
            onClick={() => { setFocusIdx(0); items[0].onSelect(); }}
            icon={<Play className="w-7 h-7" />}
            topLabel="MODE 01 / PRIMARY"
          >
            PLAY
          </HexButton>
        </div>

        {/* Secondary tiles row */}
        <div className="grid grid-cols-3 gap-3 max-w-2xl w-full">
          {items.slice(1).map((it, i) => {
            const idx = i + 1;
            const focused = focusIdx === idx;
            return (
              <HexButton
                key={it.id}
                size="md"
                accent={it.accent}
                focused={focused}
                onClick={() => { setFocusIdx(idx); it.onSelect(); }}
                icon={it.icon}
                topLabel={it.topLabel}
              >
                {it.label}
              </HexButton>
            );
          })}
        </div>

        {/* Help bar */}
        <p className="mt-12 text-[10px] tracking-[0.4em] font-mono" style={{ color: '#445' }}>
          ← / → NAVIGATE  ·  ENTER SELECT  ·  ESC BACK
        </p>
      </div>

      {/* Bottom HUD strip */}
      <div className="px-6 pb-4">
        <NeonPanel size="sm" static_ borderColor="rgba(0,187,255,0.35)" background="rgba(4, 6, 16, 0.92)">
          <div className="px-4 py-2 flex items-center gap-4 text-[10px] font-mono tracking-[0.3em]">
            <span style={{ color: '#00BBFF' }}>PLAYER 1</span>
            <span style={{ color: '#445' }}>·</span>
            <span style={{ color: '#AAB' }}>{user?.email ?? 'GUEST'}</span>
            <span style={{ color: '#445' }}>·</span>
            <span style={{ color: '#778' }}>{user ? 'CLOUD LINKED' : 'OFFLINE'}</span>
            <span className="ml-auto" style={{ color: '#FF00AA' }}>SYS / READY</span>
            <span style={{ color: '#445' }}>·</span>
            <span style={{ color: '#778' }}>v0.1.0</span>
            {user && (
              <span className="ml-3 inline-flex items-center gap-1.5" style={{ color: '#00BBFF' }}>
                <Cloud className="w-3 h-3" />
                ●
              </span>
            )}
            {!user && (
              <span className="ml-3 inline-flex items-center gap-1.5" style={{ color: '#445' }}>
                <User className="w-3 h-3" />
                ○
              </span>
            )}
          </div>
        </NeonPanel>
      </div>

      <SettingsMenu
        isOpen={settingsOpen}
        onClose={() => { settingsRef.current = loadSettings(); setSettingsOpen(false); }}
        onSettingsChange={(s) => { settingsRef.current = s; }}
      />
    </MenuShell>
  );
};

export default StartMenu;
