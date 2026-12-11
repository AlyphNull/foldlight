import { useEffect, useRef, useState, type ReactNode } from "react";
import { Download, Eraser, Orbit, Pause, Play, Sparkles } from "lucide-react";
import {
  COLOR_MODES,
  driftPoint,
  isColorMode,
  KaleidoEngine,
  makeBurst,
  type ColorMode,
  type Point,
} from "../lib/kaleido-engine.ts";

const STORAGE_KEY = "foldlight-v1";

const MODE_META: { id: ColorMode; label: string; swatch: string }[] = [
  { id: "prism", label: "Prism", swatch: "swatch-prism" },
  { id: "ember", label: "Ember", swatch: "swatch-ember" },
  { id: "tide", label: "Tide", swatch: "swatch-tide" },
  { id: "nocturne", label: "Nocturne", swatch: "swatch-nocturne" },
  { id: "blossom", label: "Blossom", swatch: "swatch-blossom" },
];

type Settings = {
  segments: number;
  mode: ColorMode;
  drift: boolean;
  frozen: boolean;
};

type Burst = { pts: Point[]; i: number; instant: boolean };

function dataUrlToBlob(dataUrl: string): Blob | null {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return null;
  const bin = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: "image/png" });
}

function clampSegments(n: number) {
  return Math.max(3, Math.min(16, Math.round(n)));
}

function persistSettings(next: Pick<Settings, "segments" | "mode" | "drift">) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
}

function readSettings(): Partial<Settings> | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<Settings>;
    const next: Partial<Settings> = {};
    if (typeof data.segments === "number" && Number.isFinite(data.segments)) {
      next.segments = clampSegments(data.segments);
    }
    if (isColorMode(data.mode)) next.mode = data.mode;
    if (typeof data.drift === "boolean") next.drift = data.drift;
    return next;
  } catch {
    return null;
  }
}

export function Foldlight() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const engineRef = useRef<KaleidoEngine | null>(null);
  const settingsRef = useRef<Settings>({
    segments: 8,
    mode: "prism",
    drift: true,
    frozen: false,
  });
  const burstRef = useRef<Burst | null>(null);
  const quietUntilRef = useRef(0);
  const reduceRef = useRef(false);
  const pointerRef = useRef<number | null>(null);
  const inputRef = useRef<"none" | "pointer" | "touch">("none");
  const apiRef = useRef({
    nudge: (_d: number) => {},
    toggleFreeze: () => {},
    toggleDrift: () => {},
    randomize: () => {},
    clear: () => {},
    save: () => {},
  });

  const [segments, setSegments] = useState(8);
  const [mode, setMode] = useState<ColorMode>("prism");
  const [drift, setDrift] = useState(true);
  const [frozen, setFrozen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [exportUrl, setExportUrl] = useState<string | null>(null);

  settingsRef.current = { segments, mode, drift, frozen };

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(null), 1800);
    return () => window.clearTimeout(id);
  }, [notice]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const stored = readSettings();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    reduceRef.current = reduce;
    const next: Settings = {
      segments: stored?.segments ?? 8,
      mode: stored?.mode ?? "prism",
      drift: reduce ? false : (stored?.drift ?? true),
      frozen: false,
    };
    settingsRef.current = next;
    setSegments(next.segments);
    setMode(next.mode);
    setDrift(next.drift);

    const engine = new KaleidoEngine(canvas);
    engineRef.current = engine;
    engine.segments = next.segments;
    engine.mode = next.mode;
    engine.fade = !reduce;

    let raf = 0;
    let last = performance.now();
    let driftT = 0;
    let seeded = false;

    const seed = (instant: boolean) => {
      const radius = engine.radius * 0.9;
      burstRef.current = { pts: makeBurst(radius), i: 0, instant };
      engine.lift();
    };

    const applySettings = () => {
      const s = settingsRef.current;
      engine.segments = s.segments;
      engine.mode = s.mode;
      engine.frozen = s.frozen;
      engine.fade = !reduceRef.current;
    };

    const stepBurst = (now: number, dt: number) => {
      const burst = burstRef.current;
      if (!burst || engine.frozen) return;
      if (burst.instant) {
        let stamp = now;
        for (let i = burst.i; i < burst.pts.length; i++) {
          const p = burst.pts[i];
          if (!p) continue;
          stamp += 8;
          engine.drawLocal(p, stamp, 240 + 280 * Math.abs(Math.sin(i * 0.13)));
        }
        burstRef.current = null;
        engine.lift();
        return;
      }
      const steps = Math.max(1, Math.round(dt * 210));
      for (let n = 0; n < steps && burst.i < burst.pts.length; n++) {
        const p = burst.pts[burst.i];
        if (p) {
          const speed = 160 + 460 * Math.abs(Math.sin(burst.i * 0.11));
          engine.drawLocal(p, now, speed);
        }
        burst.i += 1;
      }
      if (burst.i >= burst.pts.length) {
        burstRef.current = null;
        engine.lift();
        quietUntilRef.current = Math.max(quietUntilRef.current, now + 600);
      }
    };

    const frame = (now: number) => {
      const raw = (now - last) / 1000;
      const dt = Math.min(0.05, raw);
      last = now;
      if (raw > 0.12) engine.lift();
      applySettings();
      engine.time += dt;

      if (!seeded && engine.cssW > 2) {
        seeded = true;
        seed(reduceRef.current);
      }

      const s = settingsRef.current;
      if (!s.frozen && burstRef.current) {
        stepBurst(now, dt);
      } else if (
        !s.frozen &&
        s.drift &&
        !engine.penDown &&
        !burstRef.current &&
        now > quietUntilRef.current &&
        engine.cssW > 2
      ) {
        driftT += dt;
        const p = driftPoint(driftT, engine.radius * 0.92);
        engine.drawLocal(p, now, 240);
      }

      engine.tick(dt);
      raf = requestAnimationFrame(frame);
    };

    const stage = stageRef.current ?? canvas.parentElement;
    const ro = new ResizeObserver(() => {
      const box = (stage ?? canvas).getBoundingClientRect();
      engine.resize(box.width, box.height);
    });
    ro.observe(stage ?? canvas);
    const box = (stage ?? canvas).getBoundingClientRect();
    if (box.width > 0 && box.height > 0) engine.resize(box.width, box.height);

    const fit = () => {
      const px = `${window.innerHeight}px`;
      document.documentElement.style.height = px;
      document.body.style.height = px;
      if (rootRef.current) rootRef.current.style.height = px;
    };
    fit();
    window.addEventListener("resize", fit);

    const drawAt = (clientX: number, clientY: number, time: number) => {
      const eng = engineRef.current;
      if (!eng || settingsRef.current.frozen) return;
      const bounds = canvas.getBoundingClientRect();
      eng.drawTo(clientX - bounds.left, clientY - bounds.top, time);
    };

    const beginStroke = () => {
      burstRef.current = null;
      engine.beginPointer();
    };

    const endStroke = () => {
      inputRef.current = "none";
      pointerRef.current = null;
      engine.endPointer();
      quietUntilRef.current = performance.now() + 1400;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (inputRef.current === "touch" || settingsRef.current.frozen) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      inputRef.current = "pointer";
      pointerRef.current = e.pointerId;
      beginStroke();
      drawAt(e.clientX, e.clientY, e.timeStamp || performance.now());
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // iOS preview webviews throw if the pointer can't be captured.
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (inputRef.current !== "pointer" || e.pointerId !== pointerRef.current) return;
      drawAt(e.clientX, e.clientY, e.timeStamp || performance.now());
    };

    const onPointerEnd = (e: PointerEvent) => {
      if (inputRef.current !== "pointer" || e.pointerId !== pointerRef.current) return;
      endStroke();
    };

    const onTouchStart = (e: TouchEvent) => {
      if (inputRef.current === "pointer" || settingsRef.current.frozen) return;
      const t = e.changedTouches[0];
      if (!t) return;
      e.preventDefault();
      inputRef.current = "touch";
      beginStroke();
      drawAt(t.clientX, t.clientY, performance.now());
    };

    const onTouchMove = (e: TouchEvent) => {
      if (inputRef.current !== "touch") return;
      const t = e.changedTouches[0];
      if (!t) return;
      e.preventDefault();
      drawAt(t.clientX, t.clientY, performance.now());
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length > 0) return;
      if (inputRef.current === "none") return;
      if (inputRef.current === "touch") e.preventDefault();
      endStroke();
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerEnd);
    window.addEventListener("pointercancel", onPointerEnd);
    canvas.addEventListener("touchstart", onTouchStart, { passive: false });
    canvas.addEventListener("touchmove", onTouchMove, { passive: false });
    canvas.addEventListener("touchend", onTouchEnd, { passive: false });
    canvas.addEventListener("touchcancel", onTouchEnd, { passive: false });

    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");
      if (typing && e.code !== "Escape") return;
      if (target?.tagName === "BUTTON" && e.code === "Space") return;
      const api = apiRef.current;
      if (e.code === "ArrowLeft" || e.code === "Minus" || e.code === "BracketLeft") {
        e.preventDefault();
        api.nudge(-1);
      } else if (e.code === "ArrowRight" || e.code === "Equal" || e.code === "BracketRight") {
        e.preventDefault();
        api.nudge(1);
      } else if (e.code === "Space") {
        e.preventDefault();
        api.toggleFreeze();
      } else if (e.code === "KeyR") {
        api.randomize();
      } else if (e.code === "KeyC") {
        api.clear();
      } else if (e.code === "KeyD") {
        api.toggleDrift();
      } else if (e.code === "KeyS" || e.code === "KeyE") {
        api.save();
      }
    };
    window.addEventListener("keydown", onKey);
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", fit);
      canvas.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
      canvas.removeEventListener("touchstart", onTouchStart);
      canvas.removeEventListener("touchmove", onTouchMove);
      canvas.removeEventListener("touchend", onTouchEnd);
      canvas.removeEventListener("touchcancel", onTouchEnd);
      window.removeEventListener("keydown", onKey);
      engineRef.current = null;
    };
  }, []);

  const nudge = (delta: number) => {
    setSegments((n) => {
      const next = clampSegments(n + delta);
      persistSettings({ segments: next, mode: settingsRef.current.mode, drift: settingsRef.current.drift });
      return next;
    });
  };

  const chooseMode = (next: ColorMode) => {
    setMode(next);
    const engine = engineRef.current;
    if (engine) {
      engine.mode = next;
      engine.hueShift = 0;
      engine.weight = 1;
    }
    persistSettings({ segments: settingsRef.current.segments, mode: next, drift: settingsRef.current.drift });
  };

  const toggleFreeze = () => {
    setFrozen((f) => {
      const next = !f;
      const engine = engineRef.current;
      if (engine) {
        engine.frozen = next;
        engine.lift();
      }
      return next;
    });
  };

  const toggleDrift = () => {
    if (reduceRef.current) {
      setNotice("Motion is reduced on this device");
      return;
    }
    setDrift((d) => {
      const next = !d;
      persistSettings({
        segments: settingsRef.current.segments,
        mode: settingsRef.current.mode,
        drift: next,
      });
      return next;
    });
    engineRef.current?.lift();
    quietUntilRef.current = performance.now() + 400;
  };

  const randomize = () => {
    const nextSegments = clampSegments(4 + Math.floor(Math.random() * 11));
    const nextMode = COLOR_MODES[Math.floor(Math.random() * COLOR_MODES.length)] ?? "prism";
    setSegments(nextSegments);
    setMode(nextMode);
    setFrozen(false);
    const engine = engineRef.current;
    if (!engine) return;
    engine.segments = nextSegments;
    engine.mode = nextMode;
    engine.frozen = false;
    engine.hueShift = Math.random() * 360;
    engine.weight = 0.75 + Math.random() * 0.7;
    engine.clear();
    burstRef.current = {
      pts: makeBurst(engine.radius * 0.9),
      i: 0,
      instant: reduceRef.current,
    };
    quietUntilRef.current = performance.now() + 1600;
    pointerRef.current = null;
    inputRef.current = "none";
    engine.endPointer();
    persistSettings({ segments: nextSegments, mode: nextMode, drift: settingsRef.current.drift });
  };

  const clearGlass = () => {
    const engine = engineRef.current;
    burstRef.current = null;
    engine?.clear();
    if (engine) {
      engine.hueShift = 0;
      engine.weight = 1;
    }
    quietUntilRef.current = performance.now() + 700;
  };

  const save = () => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.present();
    let dataUrl: string;
    try {
      dataUrl = engine.view.toDataURL("image/png");
    } catch {
      setNotice("Could not export");
      return;
    }
    const blob = dataUrlToBlob(dataUrl);
    const name = `foldlight-${mode}-${segments}.png`;
    if (blob) {
      const file = new File([blob], name, { type: "image/png" });
      const canShare = typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
      if (canShare) {
        navigator.share({ files: [file], title: "Foldlight" }).then(
          () => setNotice("Image ready"),
          (err: unknown) => {
            if (err instanceof DOMException && err.name === "AbortError") return;
            setExportUrl(dataUrl);
          },
        );
        return;
      }
    }
    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = name;
    link.click();
    if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) setExportUrl(dataUrl);
    else setNotice("Image saved");
  };

  apiRef.current = { nudge, toggleFreeze, toggleDrift, randomize, clear: clearGlass, save };

  const status = frozen ? "Frozen" : drift ? "Drifting" : "Live";

  return (
    <main ref={rootRef} className="flex h-full flex-col bg-bg text-fg">
      <header className="safe-top flex items-end justify-between gap-4 px-4 pb-2 sm:px-6">
        <div className="mx-auto flex w-full max-w-5xl items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl leading-none font-medium tracking-tight text-balance">
              Foldlight
            </h1>
            <p className="mt-1 text-sm text-pretty text-muted">Drag in the glass. It mirrors.</p>
          </div>
          <p className="pb-1 text-sm text-accent tabular-nums" role="status">
            {status}
          </p>
        </div>
      </header>

      <div ref={stageRef} className="relative min-h-0 flex-1">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full touch-none bg-bg select-none"
          role="application"
          aria-label="Kaleidoscope glass. Drag to draw a mirrored pattern."
          onContextMenu={(e) => e.preventDefault()}
        />
        {notice ? (
          <p
            role="status"
            className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-surface px-4 py-2 text-sm text-fg"
          >
            {notice}
          </p>
        ) : null}
      </div>

      {exportUrl ? (
        <div className="fixed inset-0 z-30 flex flex-col bg-bg px-4 pt-4 pb-4">
          <p className="pb-3 text-center text-sm text-pretty text-muted">Long-press the image to save it</p>
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <img src={exportUrl} alt="Saved kaleidoscope" className="max-h-full max-w-full rounded-2xl" />
          </div>
          <button
            type="button"
            onClick={() => setExportUrl(null)}
            className="mt-3 min-h-11 rounded-full bg-accent px-5 text-sm font-medium text-accent-ink"
          >
            Done
          </button>
        </div>
      ) : null}

      <section className="dock-pad border-t border-fg/10 bg-surface px-4 pt-3 sm:px-6" aria-label="Kaleidoscope controls">
        <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
          <label className="block">
            <span className="flex items-baseline justify-between">
              <span className="text-sm text-muted">Segments</span>
              <span className="font-display text-2xl leading-none text-accent tabular-nums">{segments}</span>
            </span>
            <input
              className="mirror-range"
              type="range"
              min={3}
              max={16}
              step={1}
              value={segments}
              aria-label="Segment count"
              onChange={(e) => {
                const next = clampSegments(Number(e.target.value));
                setSegments(next);
                persistSettings({ segments: next, mode, drift });
              }}
            />
          </label>

          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Color mode">
            {MODE_META.map((item) => {
              const on = mode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => chooseMode(item.id)}
                  className={
                    "motion-colors flex min-h-11 items-center gap-2 rounded-full border px-3 py-2 text-sm font-medium " +
                    (on
                      ? "border-accent bg-accent text-accent-ink"
                      : "border-fg/15 bg-bg text-fg")
                  }
                >
                  <span className={`size-3 shrink-0 rounded-full ${item.swatch}`} aria-hidden />
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            <ToolButton
              label={frozen ? "Frozen" : "Freeze"}
              pressed={frozen}
              onClick={toggleFreeze}
            >
              {frozen ? <Play aria-hidden /> : <Pause aria-hidden />}
            </ToolButton>
            <ToolButton label="Drift" pressed={drift} onClick={toggleDrift}>
              <Orbit aria-hidden />
            </ToolButton>
            <ToolButton label="Random" onClick={randomize}>
              <Sparkles aria-hidden />
            </ToolButton>
            <ToolButton label="Clear" onClick={clearGlass}>
              <Eraser aria-hidden />
            </ToolButton>
            <ToolButton label="Save" onClick={save}>
              <Download aria-hidden />
            </ToolButton>
          </div>
        </div>
      </section>
    </main>
  );
}

function ToolButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={
        "motion-colors flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-xs font-medium " +
        (pressed ? "bg-accent text-accent-ink" : "bg-bg text-fg")
      }
    >
      <span className="[&_svg]:size-4">{children}</span>
      {label}
    </button>
  );
}
