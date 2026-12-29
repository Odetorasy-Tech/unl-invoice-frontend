// A slow field of hexagon cells (the UNL logo's shape) drawn with WebGL, used behind the login
// panel and the dashboard header. Cells warm to the brand orange as a soft noise passes; a few
// glint in the second accent. It is decoration, so it stays cheap and polite:
//   - draws at most ~30 frames a second, at no more than 1.5x pixel density
//   - stops when off screen, when the tab is hidden, and when the canvas is removed
//   - with "reduce motion" on, draws one still frame
//   - follows the light/dark theme (colours come from the CSS variables --brand and --accent-2)
//   - if WebGL is missing, nothing is drawn and the CSS backdrop behind it shows instead
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

const VERT = `
attribute vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }
`;

const FRAG = `
precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform float uScale;
uniform vec3 uBrand;
uniform vec3 uAccent;
uniform float uStrength;

// flat-topped hexagon grid: returns (local offset to cell centre, cell id)
vec4 hexCell(vec2 p) {
  const vec2 s = vec2(1.5, 1.7320508);
  vec2 h = s * 0.5;
  vec2 a = mod(p, s) - h;
  vec2 b = mod(p - h, s) - h;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  return vec4(g, p - g);
}
float hexDist(vec2 p) {
  p = abs(p);
  return max(dot(p, vec2(0.5, 0.8660254)), p.x);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes.y;
  vec4 c = hexCell(uv * uScale);
  vec2 id = c.zw;
  float edge = hexDist(c.xy);                       // 0 at centre, ~0.5 at the rim

  // soft drifting field sampled once per cell
  float f = noise(id * 0.22 + vec2(uTime * 0.045, -uTime * 0.03));
  f = 0.65 * f + 0.35 * noise(id * 0.55 - uTime * 0.02);
  float lit = smoothstep(0.6, 0.92, f);
  lit *= lit;                                       // keep the dim cells dark, not brown

  // fade toward the left and the bottom, where the text sits
  vec2 q = gl_FragCoord.xy / uRes;
  float fade = smoothstep(0.18, 0.9, q.x) * (0.35 + 0.65 * smoothstep(0.0, 0.8, q.y));

  float inner = 1.0 - smoothstep(0.40, 0.46, edge);  // cell body with a gap between cells
  float rim = smoothstep(0.43, 0.46, edge) - smoothstep(0.47, 0.5, edge);

  float pulse = 0.5 + 0.5 * sin(uTime * 0.8 + hash(id + 3.1) * 6.28);
  float glint = step(0.972, hash(id)) * pulse * pulse;

  // premultiplied colour: each layer adds its colour times its own opacity
  float aBrand = lit * inner * 0.9;
  float aRim = rim * 0.07;
  float aGlint = glint * inner * 0.95;
  vec3 col = uBrand * (aBrand + aRim) + uAccent * aGlint;
  float alpha = clamp(aBrand + aRim + aGlint, 0.0, 1.0);
  gl_FragColor = vec4(col, alpha) * fade * uStrength;
}
`;

/** "31 82% 51%" (the HSL triplets in index.css) -> [r, g, b] in 0..1 */
function hslVar(name: string, fallback: [number, number, number]): [number, number, number] {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const m = raw.match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/);
  if (!m) return fallback;
  const h = Number(m[1]) / 360, s = Number(m[2]) / 100, l = Number(m[3]) / 100;
  const k = (n: number) => (n + h * 12) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

export function HexField({ className, scale = 9, strength = 1 }: { className?: string; scale?: number; strength?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false, alpha: true });
    if (!gl) return; // the CSS backdrop stays

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const u = (n: string) => gl.getUniformLocation(prog, n);
    const uRes = u("uRes"), uTime = u("uTime"), uScale = u("uScale"), uBrand = u("uBrand"), uAccent = u("uAccent"), uStrength = u("uStrength");

    const readColours = () => {
      const dark = document.documentElement.classList.contains("dark");
      gl.uniform3fv(uBrand, hslVar("--brand", [0.91, 0.52, 0.1]));
      gl.uniform3fv(uAccent, hslVar("--accent-2", [0.3, 0.77, 0.71]));
      gl.uniform1f(uStrength, strength * (dark ? 1 : 0.55));
    };
    readColours();
    gl.uniform1f(uScale, scale);

    const resize = () => {
      // phones: one pixel per CSS pixel is plenty for a soft background and saves battery
      const dpr = Math.min(window.devicePixelRatio || 1, window.matchMedia("(pointer: coarse)").matches ? 1 : 1.5);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(uRes, w, h);
    };

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let visible = true;
    let last = 0;
    const start = performance.now() - 40_000; // start mid-drift, not on a blank field

    const draw = (now: number) => {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uTime, (now - start) / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const frame = (now: number) => {
      raf = 0;
      if (!visible || document.hidden || reduce.matches) return;
      if (now - last >= 33) {
        last = now;
        draw(now);
      }
      raf = requestAnimationFrame(frame);
    };
    const kick = () => {
      resize();
      draw(performance.now());
      if (!raf && visible && !document.hidden && !reduce.matches) raf = requestAnimationFrame(frame);
    };

    const ro = new ResizeObserver(kick);
    ro.observe(canvas);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) kick();
    });
    io.observe(canvas);
    const theme = new MutationObserver(() => {
      readColours();
      kick();
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    document.addEventListener("visibilitychange", kick);
    reduce.addEventListener?.("change", kick);
    kick();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      theme.disconnect();
      document.removeEventListener("visibilitychange", kick);
      reduce.removeEventListener?.("change", kick);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [scale, strength]);

  return <canvas ref={ref} aria-hidden className={cn("pointer-events-none block h-full w-full", className)} />;
}
