export const COLOR_MODES = ["prism", "ember", "tide", "nocturne", "blossom"] as const;

export type ColorMode = (typeof COLOR_MODES)[number];

export type Point = { x: number; y: number };

const BG = "#100e0c";

type Ink = { core: string; glow: string };

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function hsl(h: number, s: number, l: number) {
  const hue = ((h % 360) + 360) % 360;
  return `hsl(${hue} ${s}% ${l}%)`;
}

export function isColorMode(value: unknown): value is ColorMode {
  return typeof value === "string" && (COLOR_MODES as readonly string[]).includes(value);
}

export function pickInk(mode: ColorMode, time: number, radiusT: number, shift: number): Ink {
  let h = 0;
  let s = 82;
  let l = 64;
  const breathe = Math.sin(time * 0.7);

  switch (mode) {
    case "prism":
      h = shift + time * 42 + radiusT * 150;
      s = 88;
      l = 63;
      break;
    case "ember":
      h = 16 + shift * 0.05 + breathe * 12 + radiusT * 26;
      s = 92;
      l = 56 + radiusT * 10;
      break;
    case "tide":
      h = 176 + shift * 0.04 + breathe * 18 + radiusT * 34;
      s = 72;
      l = 58;
      break;
    case "nocturne":
      h = 258 + shift * 0.05 + Math.sin(time * 0.45) * 16 + radiusT * 28;
      s = 52;
      l = 72;
      break;
    case "blossom":
      h = 338 + shift * 0.04 + Math.sin(time * 0.5 + radiusT * 2) * 14;
      s = 76;
      l = 68;
      break;
  }

  return {
    core: hsl(h, s, l),
    glow: hsl(h, clamp(s + 6, 0, 100), clamp(l + 12, 0, 84)),
  };
}

export function driftPoint(t: number, radius: number): Point {
  const R = radius * 0.56;
  const r = radius * 0.2;
  const d = radius * 0.22;
  const w = 0.58;
  const breathe = 0.8 + 0.2 * Math.sin(t * 0.19);
  const k = ((R - r) / r) * w * t;
  return {
    x: ((R - r) * Math.cos(w * t) + d * Math.cos(k)) * breathe,
    y: ((R - r) * Math.sin(w * t) - d * Math.sin(k)) * breathe,
  };
}

export function makeBurst(radius: number): Point[] {
  const kind = Math.floor(Math.random() * 3);
  const phase = Math.random() * Math.PI * 2;
  const petals = 3 + Math.floor(Math.random() * 5);
  const turns = 1.35 + Math.random() * 2.1;
  const n = 300;
  const pts: Point[] = [];

  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const env = Math.sin(Math.PI * u) ** 0.85;
    let ang = phase;
    let rad = radius * env;
    if (kind === 0) {
      ang += u * turns * Math.PI * 2;
      rad *= 0.22 + 0.78 * u;
    } else if (kind === 1) {
      ang += u * Math.PI * 2 * 1.15;
      rad *= 0.32 + 0.68 * Math.abs(Math.sin(u * petals * Math.PI));
    } else {
      ang += u * petals * Math.PI;
      rad *= 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(u * (petals + 1) * Math.PI * 2));
    }
    pts.push({ x: Math.cos(ang) * rad, y: Math.sin(ang) * rad });
  }

  return pts;
}

export class KaleidoEngine {
  readonly view: HTMLCanvasElement;
  readonly ink: HTMLCanvasElement;
  private viewCtx: CanvasRenderingContext2D;
  private ctx: CanvasRenderingContext2D;
  dpr = 1;
  cssW = 0;
  cssH = 0;
  segments = 8;
  mode: ColorMode = "prism";
  frozen = false;
  fade = true;
  hueShift = 0;
  weight = 1;
  time = 0;
  penDown = false;

  private strokeOpen = false;
  private last: Point | null = null;
  private lastMid: Point | null = null;
  private lastTime = 0;

  constructor(view: HTMLCanvasElement) {
    this.view = view;
    const viewCtx = view.getContext("2d", { alpha: false });
    const ink = document.createElement("canvas");
    const ctx = ink.getContext("2d", { alpha: false });
    if (!viewCtx || !ctx) throw new Error("Canvas is not available");
    this.viewCtx = viewCtx;
    this.ink = ink;
    this.ctx = ctx;
  }

  get radius() {
    return Math.max(1, Math.min(this.cssW, this.cssH) * 0.455);
  }

  resize(cssW: number, cssH: number) {
    const w = Math.max(1, Math.floor(cssW));
    const h = Math.max(1, Math.floor(cssH));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.floor(w * dpr);
    const bh = Math.floor(h * dpr);
    if (bw === this.ink.width && bh === this.ink.height && this.cssW === w && this.cssH === h) return;

    const prev = document.createElement("canvas");
    const had = this.ink.width > 0 && this.ink.height > 0;
    if (had) {
      prev.width = this.ink.width;
      prev.height = this.ink.height;
      prev.getContext("2d")?.drawImage(this.ink, 0, 0);
    }

    this.cssW = w;
    this.cssH = h;
    this.dpr = dpr;
    this.ink.width = bw;
    this.ink.height = bh;
    this.view.width = bw;
    this.view.height = bh;

    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.fillStyle = BG;
    this.ctx.fillRect(0, 0, bw, bh);
    if (had) {
      const ox = (bw - prev.width) / 2;
      const oy = (bh - prev.height) / 2;
      this.ctx.drawImage(prev, ox, oy);
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.present();
  }

  lift() {
    this.strokeOpen = false;
    this.last = null;
    this.lastMid = null;
  }

  beginPointer() {
    this.penDown = true;
    this.lift();
  }

  endPointer() {
    this.penDown = false;
    this.lift();
  }

  drawTo(canvasX: number, canvasY: number, nowMs: number, speedHint?: number) {
    const p = { x: canvasX - this.cssW / 2, y: canvasY - this.cssH / 2 };
    this.drawLocal(p, nowMs, speedHint);
  }

  drawLocal(p: Point, nowMs: number, speedHint?: number) {
    if (this.frozen || this.cssW < 2) return;
    if (!this.strokeOpen || !this.last || !this.lastMid) {
      this.last = p;
      this.lastMid = p;
      this.lastTime = nowMs;
      this.strokeOpen = true;
      return;
    }
    const dist = Math.hypot(p.x - this.last.x, p.y - this.last.y);
    if (dist < 0.4) return;
    const dt = Math.max(0.001, (nowMs - this.lastTime) / 1000);
    const speed = speedHint ?? dist / dt;
    this.lastTime = nowMs;
    const mid = { x: (this.last.x + p.x) / 2, y: (this.last.y + p.y) / 2 };
    this.stamp(this.lastMid, this.last, mid, speed);
    this.last = p;
    this.lastMid = mid;
  }

  clear() {
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.globalAlpha = 1;
    this.ctx.globalCompositeOperation = "source-over";
    this.ctx.fillStyle = BG;
    this.ctx.fillRect(0, 0, this.ink.width, this.ink.height);
    this.ctx.restore();
    this.lift();
    this.present();
  }

  tick(dt: number) {
    if (!this.frozen && this.fade && !this.penDown && this.cssW > 0) {
      const alpha = 1 - Math.exp(-0.036 * dt);
      this.ctx.save();
      this.ctx.setTransform(1, 0, 0, 1, 0, 0);
      this.ctx.globalCompositeOperation = "source-over";
      this.ctx.globalAlpha = alpha;
      this.ctx.fillStyle = BG;
      this.ctx.fillRect(0, 0, this.ink.width, this.ink.height);
      this.ctx.restore();
    }
    this.present();
  }

  exportPNG(): Promise<Blob | null> {
    this.present();
    return new Promise((resolve) => {
      this.view.toBlob((blob) => resolve(blob), "image/png");
    });
  }

  private stamp(a: Point, c: Point, b: Point, speed: number) {
    const ctx = this.ctx;
    const slice = (Math.PI * 2) / this.segments;
    const dist = Math.hypot((a.x + b.x) / 2, (a.y + b.y) / 2);
    const ink = pickInk(this.mode, this.time, clamp(dist / this.radius, 0, 1.2), this.hueShift);
    const size = clamp(this.radius / 280, 0.8, 2.1);
    const t = clamp(speed / 1500, 0, 1);
    const width = (7.2 - t * 5.1) * this.weight * size;

    ctx.save();
    ctx.beginPath();
    ctx.arc(this.cssW / 2, this.cssH / 2, this.radius, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(this.cssW / 2, this.cssH / 2);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalCompositeOperation = "source-over";

    for (let i = 0; i < this.segments; i++) {
      ctx.save();
      ctx.rotate(i * slice);
      this.paint(ctx, a, c, b, ink, width);
      ctx.scale(1, -1);
      this.paint(ctx, a, c, b, ink, width);
      ctx.restore();
    }
    ctx.restore();
  }

  private paint(
    ctx: CanvasRenderingContext2D,
    a: Point,
    c: Point,
    b: Point,
    ink: Ink,
    width: number,
  ) {
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
    ctx.strokeStyle = ink.glow;
    ctx.globalAlpha = 0.2;
    ctx.lineWidth = width * 2.8;
    ctx.stroke();

    ctx.strokeStyle = ink.core;
    ctx.globalAlpha = 0.78;
    ctx.lineWidth = Math.max(1.05, width);
    ctx.stroke();

    ctx.fillStyle = ink.core;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(b.x, b.y, Math.max(0.7, width * 0.22), 0, Math.PI * 2);
    ctx.fill();
  }

  present() {
    const v = this.viewCtx;
    if (this.view.width === 0) return;
    v.setTransform(1, 0, 0, 1, 0, 0);
    v.drawImage(this.ink, 0, 0);
    v.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const cx = this.cssW / 2;
    const cy = this.cssH / 2;
    const r = this.radius;

    const shade = v.createRadialGradient(cx, cy, r * 0.42, cx, cy, r * 1.05);
    shade.addColorStop(0, "rgba(16,14,12,0)");
    shade.addColorStop(1, "rgba(16,14,12,0.55)");
    v.fillStyle = shade;
    v.fillRect(0, 0, this.cssW, this.cssH);

    v.save();
    v.translate(cx, cy);
    v.strokeStyle = "rgba(246,241,232,0.045)";
    v.lineWidth = 1;
    const slice = (Math.PI * 2) / this.segments;
    for (let i = 0; i < this.segments; i++) {
      v.rotate(slice);
      v.beginPath();
      v.moveTo(0, 0);
      v.lineTo(r, 0);
      v.stroke();
    }
    v.restore();

    v.beginPath();
    v.arc(cx, cy, r, 0, Math.PI * 2);
    v.strokeStyle = "rgba(228,161,90,0.55)";
    v.lineWidth = 1.5;
    v.stroke();

    v.beginPath();
    v.arc(cx, cy, r + 6, 0, Math.PI * 2);
    v.strokeStyle = "rgba(246,241,232,0.12)";
    v.lineWidth = 1;
    v.stroke();

    const jewel = v.createRadialGradient(cx, cy, 0, cx, cy, 8);
    jewel.addColorStop(0, "rgba(246,241,232,0.95)");
    jewel.addColorStop(0.4, "rgba(228,161,90,0.7)");
    jewel.addColorStop(1, "rgba(228,161,90,0)");
    v.fillStyle = jewel;
    v.beginPath();
    v.arc(cx, cy, 8, 0, Math.PI * 2);
    v.fill();
  }
}
