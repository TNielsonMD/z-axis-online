/**
 * One shared spark canvas for the whole page (instead of one per checkbox).
 * It only exists while a burst is playing, then removes itself.
 */
type Burst = { x: number; y: number; t0: number; colors: string[]; angles: number[] };

let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let raf = 0;
const bursts: Burst[] = [];
const DURATION = 520;
const COUNT = 12;
const RADIUS = 30;

function ensureCanvas() {
  if (canvas) return;
  canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:60";
  document.body.appendChild(canvas);
  ctx = canvas.getContext("2d");
  resize();
}

function resize() {
  if (!canvas || !ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

function frame(now: number) {
  raf = 0;
  if (!ctx || !canvas) return;
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i];
    const p = (now - b.t0) / DURATION;
    if (p >= 1) {
      bursts.splice(i, 1);
      continue;
    }
    const e = easeOut(p);
    const len = 9 * (1 - e);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    b.angles.forEach((a, k) => {
      const d = 8 + RADIUS * e;
      const x1 = b.x + Math.cos(a) * d;
      const y1 = b.y + Math.sin(a) * d;
      ctx!.strokeStyle = b.colors[k % b.colors.length];
      ctx!.globalAlpha = 1 - p;
      ctx!.beginPath();
      ctx!.moveTo(x1, y1);
      ctx!.lineTo(x1 + Math.cos(a) * len, y1 + Math.sin(a) * len);
      ctx!.stroke();
    });
  }
  ctx.globalAlpha = 1;
  if (bursts.length) raf = requestAnimationFrame(frame);
  else {
    canvas.remove();
    canvas = null;
    ctx = null;
    window.removeEventListener("resize", resize);
  }
}

export function sparkAt(el: Element, colors: string[]) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = el.getBoundingClientRect();
  ensureCanvas();
  window.addEventListener("resize", resize);
  const spin = Math.random() * Math.PI;
  bursts.push({
    x: r.left + r.width / 2,
    y: r.top + r.height / 2,
    t0: performance.now(),
    colors,
    angles: Array.from({ length: COUNT }, (_, i) => spin + (i / COUNT) * Math.PI * 2),
  });
  if (!raf) raf = requestAnimationFrame(frame);
}
