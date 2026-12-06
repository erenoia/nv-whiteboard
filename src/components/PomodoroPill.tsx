import { useEffect, useRef, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { clamp } from '../engine';
import { useTranslation } from '../i18n';
import { useWhiteboardStore } from '../store/whiteboardStore';

function playGentleChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playNote = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.14, now + startOffset + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playNote(523.25, 0, 0.55); // C5
    playNote(659.25, 0.22, 0.7); // E5
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1200);
  } catch {
    // Ignore audio context restrictions gracefully
  }
}

export function PomodoroPill() {
  const { t } = useTranslation();
  const pomodoroOpen = useWhiteboardStore((s) => s.pomodoroOpen);
  const setPomodoroOpen = useWhiteboardStore((s) => s.setPomodoroOpen);
  const theme = useWhiteboardStore((s) => s.theme);

  const [focusMin, setFocusMin] = useState(25);
  const [breakMin, setBreakMin] = useState(5);
  const [focusDraft, setFocusDraft] = useState('25');
  const [breakDraft, setBreakDraft] = useState('5');
  const [phase, setPhase] = useState<'focus' | 'break'>('focus');
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [muted, setMuted] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);

  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    if (!running || secondsLeft > 0) return;
    if (!mutedRef.current) {
      playGentleChime();
    }
    const nextPhase = phase === 'focus' ? 'break' : 'focus';
    setPhase(nextPhase);
    setSecondsLeft((nextPhase === 'focus' ? focusMin : breakMin) * 60);
  }, [running, secondsLeft, phase, focusMin, breakMin]);

  if (!pomodoroOpen) return null;

  const darkMode = theme === 'dark';
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  const handleReset = () => {
    setRunning(false);
    setSecondsLeft((phase === 'focus' ? focusMin : breakMin) * 60);
  };

  const switchPhase = (next: 'focus' | 'break') => {
    setRunning(false);
    setPhase(next);
    setSecondsLeft((next === 'focus' ? focusMin : breakMin) * 60);
  };

  const btnClass = `flex h-7 w-7 items-center justify-center rounded-full transition-colors ${
    darkMode
      ? 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
      : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
  }`;

  return (
    <div
      data-canvas-ui="modal"
      style={{
        bottom: 'max(5.25rem, calc(env(safe-area-inset-bottom) + 4.25rem))',
        left: 'max(0.875rem, env(safe-area-inset-left))',
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto fixed z-30"
    >
      {configOpen && (
        <div
          className={`mb-2 w-52 rounded-2xl border p-3 shadow-xl backdrop-blur-xl ${
            darkMode
              ? 'border-zinc-700/80 bg-zinc-900/95 text-zinc-100'
              : 'border-zinc-200/90 bg-white/95 text-zinc-800'
          }`}
        >
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="block text-[10px] opacity-70">{t.pomodoro.focusMin}</span>
              <input
                type="number"
                min={1}
                max={90}
                value={focusDraft}
                onChange={(e) => {
                  const val = e.target.value;
                  setFocusDraft(val);
                  const num = Number(val);
                  if (val.trim() !== '' && Number.isFinite(num) && num >= 1 && num <= 90) {
                    const next = Math.round(num);
                    setFocusMin(next);
                    if (!running && phase === 'focus') setSecondsLeft(next * 60);
                  }
                }}
                onBlur={() => {
                  const num = Number(focusDraft);
                  const next = clamp(Number.isFinite(num) && focusDraft.trim() !== '' ? num : focusMin, 1, 90);
                  setFocusMin(next);
                  setFocusDraft(String(next));
                  if (!running && phase === 'focus') setSecondsLeft(next * 60);
                }}
                className={`h-7 w-full rounded-lg border px-2 text-xs outline-none ${
                  darkMode
                    ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                    : 'border-zinc-200 bg-zinc-50 text-zinc-800'
                }`}
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] opacity-70">{t.pomodoro.breakMin}</span>
              <input
                type="number"
                min={1}
                max={60}
                value={breakDraft}
                onChange={(e) => {
                  const val = e.target.value;
                  setBreakDraft(val);
                  const num = Number(val);
                  if (val.trim() !== '' && Number.isFinite(num) && num >= 1 && num <= 60) {
                    const next = Math.round(num);
                    setBreakMin(next);
                    if (!running && phase === 'break') setSecondsLeft(next * 60);
                  }
                }}
                onBlur={() => {
                  const num = Number(breakDraft);
                  const next = clamp(Number.isFinite(num) && breakDraft.trim() !== '' ? num : breakMin, 1, 60);
                  setBreakMin(next);
                  setBreakDraft(String(next));
                  if (!running && phase === 'break') setSecondsLeft(next * 60);
                }}
                className={`h-7 w-full rounded-lg border px-2 text-xs outline-none ${
                  darkMode
                    ? 'border-zinc-700 bg-zinc-800 text-zinc-100'
                    : 'border-zinc-200 bg-zinc-50 text-zinc-800'
                }`}
              />
            </label>
          </div>
        </div>
      )}

      <div
        className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 shadow-lg backdrop-blur-xl ${
          darkMode
            ? 'border-zinc-700/80 bg-zinc-900/90 text-zinc-100'
            : 'border-zinc-200/90 bg-white/92 text-zinc-800'
        }`}
      >
        <button
          type="button"
          onClick={() => switchPhase(phase === 'focus' ? 'break' : 'focus')}
          className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors ${
            phase === 'focus'
              ? darkMode
                ? 'bg-blue-500/20 text-blue-300'
                : 'bg-blue-50 text-blue-600'
              : darkMode
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-emerald-50 text-emerald-700'
          }`}
        >
          <Timer className="h-3 w-3" />
          <span>{phase === 'focus' ? t.pomodoro.focus : t.pomodoro.break}</span>
        </button>

        <span className="px-1 text-xs font-bold tabular-nums">
          {mm}:{ss}
        </span>

        <button
          type="button"
          title={running ? t.pomodoro.pause : t.pomodoro.start}
          aria-label={running ? t.pomodoro.pause : t.pomodoro.start}
          onClick={() => setRunning((r) => !r)}
          className={btnClass}
        >
          {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          title={t.pomodoro.reset}
          aria-label={t.pomodoro.reset}
          onClick={handleReset}
          className={btnClass}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title={muted ? t.pomodoro.unmute : t.pomodoro.mute}
          aria-label={muted ? t.pomodoro.unmute : t.pomodoro.mute}
          onClick={() => setMuted((m) => !m)}
          className={btnClass}
        >
          {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          title="Timer settings"
          aria-label="Timer settings"
          onClick={() => setConfigOpen((o) => !o)}
          className={btnClass}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          title={t.pomodoro.close}
          aria-label={t.pomodoro.close}
          onClick={() => {
            setRunning(false);
            setPomodoroOpen(false);
          }}
          className={btnClass}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
