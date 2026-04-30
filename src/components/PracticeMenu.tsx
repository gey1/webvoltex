import React, { useState, useEffect } from 'react';
import {
  PracticeSettings, SuccessMetric, GRADES, FailBehaviour, LoopMode,
} from '@/lib/practiceMode';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

interface Props {
  open: boolean;
  settings: PracticeSettings;
  totalBars: number;
  currentSpeed: number;
  attempts: number;
  consecutiveSuccesses: number;
  onChange: (s: PracticeSettings) => void;
  onClose: () => void;
  onRestartSection: () => void;
}

const PracticeMenu: React.FC<Props> = ({
  open, settings, totalBars, currentSpeed, attempts, consecutiveSuccesses,
  onChange, onClose, onRestartSection,
}) => {
  if (!open) return null;
  const set = <K extends keyof PracticeSettings>(k: K, v: PracticeSettings[K]) =>
    onChange({ ...settings, [k]: v });

  const maxBar = Math.max(0, totalBars - 1);

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/85" onClick={onClose}>
      <div
        className="bg-card border border-border rounded-lg p-5 w-[480px] max-h-[85vh] overflow-y-auto text-foreground"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-bold tracking-wider">PRACTICE MODE</h2>
          <span className="text-xs text-muted-foreground">
            speed {currentSpeed.toFixed(2)}x · attempts {attempts} · streak {consecutiveSuccesses}
          </span>
        </div>

        {/* Speed */}
        <Section title="Playback Speed">
          <SliderRow
            label={`${settings.speed.toFixed(2)}x`}
            value={settings.speed} min={settings.minSpeed} max={settings.maxSpeed} step={0.05}
            onChange={(v) => set('speed', v)}
          />
        </Section>

        {/* Section */}
        <Section title="Section">
          <div className="grid grid-cols-2 gap-2">
            <NumberRow label="Start bar" value={settings.startBar} min={0} max={maxBar}
              onCommit={(v) => set('startBar', v)} />
            <NumberRow label="End bar (0 = end of song)" value={settings.endBar} min={0} max={maxBar}
              onCommit={(v) => set('endBar', v)} />
            <NumberRow label="Start ±ms" value={settings.startBarOffsetMs} min={-2000} max={2000} step={10}
              onCommit={(v) => set('startBarOffsetMs', v)} />
            <NumberRow label="End ±ms" value={settings.endBarOffsetMs} min={-2000} max={2000} step={10}
              onCommit={(v) => set('endBarOffsetMs', v)} />
          </div>
          <SliderRow
            label={`Lead-in: ${settings.leadInBeats} beat(s)`}
            value={settings.leadInBeats} min={0} max={16} step={1}
            onChange={(v) => set('leadInBeats', v)}
          />

          <div className="text-xs mt-2">
            <Label>Loop section</Label>
            <Select value={settings.loopMode} onValueChange={(v) => set('loopMode', v as LoopMode)}>
              <SelectTrigger className="h-8 mt-1"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="off">No loop</SelectItem>
                <SelectItem value="section-end">Loop at end of section</SelectItem>
                <SelectItem value="failure">Restart on failure</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {settings.loopMode === 'failure' && (
            <SliderRow
              label={`Failure lead-in: ${settings.failLeadInBars} bar(s)`}
              value={settings.failLeadInBars} min={0} max={8} step={1}
              onChange={(v) => set('failLeadInBars', v)}
            />
          )}
        </Section>

        {/* Success conditions */}
        <Section title="Success Condition">
          <div className="text-xs">
            <Label>Metric</Label>
            <Select value={settings.successMetric} onValueChange={(v) => set('successMetric', v as SuccessMetric)}>
              <SelectTrigger className="h-8 mt-1"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None</SelectItem>
                <SelectItem value="grade">Grade ≥</SelectItem>
                <SelectItem value="score">Score ≥</SelectItem>
                <SelectItem value="errors">Errors ≤</SelectItem>
                <SelectItem value="nears">Nears ≤</SelectItem>
                <SelectItem value="missgood">Miss + Good ≤</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {settings.successMetric === 'grade' && (
            <div className="text-xs mt-2">
              <Label>Target grade</Label>
              <Select value={settings.successGrade} onValueChange={(v) => set('successGrade', v as any)}>
                <SelectTrigger className="h-8 mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {GRADES.map(g => <SelectItem key={g} value={g}>{g}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          {settings.successMetric === 'score' && (
            <NumberRow label="Min score" value={settings.successScore} min={0} max={10_000_000} step={10000}
              onCommit={(v) => set('successScore', v)} />
          )}
          {settings.successMetric === 'errors' && (
            <NumberRow label="Max errors" value={settings.successMaxErrors} min={0} max={9999}
              onCommit={(v) => set('successMaxErrors', v)} />
          )}
          {settings.successMetric === 'nears' && (
            <NumberRow label="Max nears" value={settings.successMaxNears} min={0} max={9999}
              onCommit={(v) => set('successMaxNears', v)} />
          )}
          {settings.successMetric === 'missgood' && (
            <NumberRow label="Max miss + good" value={settings.successMaxMissGood} min={0} max={9999}
              onCommit={(v) => set('successMaxMissGood', v)} />
          )}
        </Section>

        {/* Auto behaviour */}
        <Section title="Auto Speed">
          <NumberRow label="Successes to speed up" value={settings.successesNeeded} min={1} max={20}
            onCommit={(v) => set('successesNeeded', v)} />
          <SliderRow
            label={`Speed-up step: +${(settings.speedUpStep * 100).toFixed(0)}%`}
            value={settings.speedUpStep} min={0} max={0.25} step={0.01}
            onChange={(v) => set('speedUpStep', +v.toFixed(2))}
          />
          <div className="text-xs mt-2">
            <Label>On fail</Label>
            <Select value={settings.failBehaviour} onValueChange={(v) => set('failBehaviour', v as FailBehaviour)}>
              <SelectTrigger className="h-8 mt-1"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="maintain">Maintain speed</SelectItem>
                <SelectItem value="decrease">Decrease speed</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {settings.failBehaviour === 'decrease' && (
            <SliderRow
              label={`Speed-down step: -${(settings.speedDownStep * 100).toFixed(0)}%`}
              value={settings.speedDownStep} min={0} max={0.25} step={0.01}
              onChange={(v) => set('speedDownStep', +v.toFixed(2))}
            />
          )}
        </Section>

        <div className="flex gap-2 mt-4">
          <Button onClick={onRestartSection} className="flex-1">Restart Section</Button>
          <Button variant="secondary" onClick={onClose} className="flex-1">Resume</Button>
        </div>
      </div>
    </div>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="mb-4 pb-3 border-b border-border last:border-0">
    <div className="text-xs uppercase tracking-widest text-muted-foreground mb-2">{title}</div>
    <div className="space-y-2">{children}</div>
  </div>
);

const SliderRow: React.FC<{
  label: string; value: number; min: number; max: number; step?: number;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 0.01, onChange }) => (
  <div className="text-xs">
    <Label className="block mb-1">{label}</Label>
    <Slider value={[value]} min={min} max={max} step={step} onValueChange={(vs) => onChange(vs[0])} />
  </div>
);

/**
 * Number input that commits on blur or Enter, allowing free typing in between.
 * Invalid or out-of-range values revert to the last committed value.
 */
const NumberRow: React.FC<{
  label: string; value: number; min?: number; max?: number; step?: number;
  onCommit: (v: number) => void;
}> = ({ label, value, min, max, step = 1, onCommit }) => {
  const [draft, setDraft] = useState(String(value));
  // Sync draft when external value changes (e.g. preset switch).
  useEffect(() => { setDraft(String(value)); }, [value]);

  const commit = () => {
    const n = parseFloat(draft);
    if (isNaN(n)) { setDraft(String(value)); return; }
    let clamped = n;
    if (typeof min === 'number') clamped = Math.max(min, clamped);
    if (typeof max === 'number') clamped = Math.min(max, clamped);
    if (clamped !== n) setDraft(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };

  return (
    <div className="text-xs">
      <Label className="block mb-1">{label}</Label>
      <Input
        type="number" className="h-8" value={draft} min={min} max={max} step={step}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); }
          else if (e.key === 'Escape') { setDraft(String(value)); (e.target as HTMLInputElement).blur(); }
        }}
      />
    </div>
  );
};

export default PracticeMenu;
