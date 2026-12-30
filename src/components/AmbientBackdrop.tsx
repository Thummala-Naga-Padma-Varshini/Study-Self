import { useEffect, useRef } from 'react';

interface AmbientBackdropProps {
  theme: 'light' | 'dark';
  enabled: boolean;
}

interface BokehParticle {
  x: number;
  y: number;
  radius: number;
  speedY: number;
  speedX: number;
  phase: number;
  swayAmp: number;
  swaySpeed: number;
  alpha: number;
  color: string;
  halo: string;
}

const LIGHT_PARTICLE_PALETTES = [
  { color: 'rgba(59, 130, 246, 0.95)', halo: 'rgba(96, 165, 250, 0.45)' }, // pastel blue
  { color: 'rgba(139, 92, 246, 0.92)', halo: 'rgba(167, 139, 250, 0.42)' }, // lavender
  { color: 'rgba(16, 185, 129, 0.92)', halo: 'rgba(52, 211, 153, 0.42)' }, // mint
  { color: 'rgba(99, 102, 241, 0.88)', halo: 'rgba(129, 140, 248, 0.38)' }, // soft indigo
];

const DARK_PARTICLE_PALETTES = [
  { color: 'rgba(226, 246, 238, 0.96)', halo: 'rgba(110, 231, 183, 0.46)' }, // warm-white / mint glow
  { color: 'rgba(167, 243, 208, 0.92)', halo: 'rgba(52, 211, 153, 0.42)' }, // emerald bokeh
  { color: 'rgba(191, 219, 254, 0.9)', halo: 'rgba(96, 165, 250, 0.38)' }, // indigo-sky dot
  { color: 'rgba(221, 214, 254, 0.88)', halo: 'rgba(167, 139, 250, 0.36)' }, // soft violet bokeh
];

function createParticle(
  width: number,
  height: number,
  theme: 'light' | 'dark',
  randomY: boolean
): BokehParticle {
  const depth = Math.random(); // 0 = far, 1 = close
  const palettes = theme === 'dark' ? DARK_PARTICLE_PALETTES : LIGHT_PARTICLE_PALETTES;
  const palette = palettes[Math.floor(Math.random() * palettes.length)];

  return {
    x: Math.random() * width,
    y: randomY ? Math.random() * height : -16 - Math.random() * 40,
    // Soft glowing bokeh dots clearly visible behind glass cards
    radius: 2.0 + depth * 3.0,
    speedY: 0.35 + depth * 0.55,
    speedX: -0.08 + Math.random() * 0.16,
    phase: Math.random() * Math.PI * 2,
    swayAmp: 0.3 + depth * 0.45,
    swaySpeed: 0.01 + Math.random() * 0.014,
    // Clearly visible 0.45–0.65 alpha in both Light and Dark modes
    alpha: 0.45 + depth * 0.2,
    color: palette.color,
    halo: palette.halo,
  };
}

export function AmbientBackdrop({ theme, enabled }: AmbientBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!enabled) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const motionQuery =
      typeof window !== 'undefined'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let rafId: number | null = null;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let lastTime = performance.now();

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    const count = width < 768 ? 38 : 64;
    const particles: BokehParticle[] = Array.from({ length: count }, () =>
      createParticle(width, height, theme, true)
    );

    const drawParticles = () => {
      ctx.clearRect(0, 0, width, height);
      for (const p of particles) {
        const breath = 0.9 + Math.sin(p.phase * 1.15) * 0.1;
        const outerR = p.radius * 2.6;

        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.globalAlpha = p.alpha * breath;
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, outerR);
        grad.addColorStop(0, p.color);
        grad.addColorStop(0.38, p.halo);
        grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, outerR, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    };

    // Draw initial frame immediately so particles are always visible even if reduced motion pauses drift
    drawParticles();

    const tick = (now: number) => {
      const dt = Math.min(2.2, (now - lastTime) / 16.67);
      lastTime = now;

      for (const p of particles) {
        p.phase += p.swaySpeed * dt;
        p.x += (p.speedX + Math.sin(p.phase) * p.swayAmp) * dt;
        p.y += p.speedY * dt;

        if (p.y > height + 20) {
          Object.assign(p, createParticle(width, height, theme, false));
        } else if (p.x < -20) {
          p.x = width + 16;
        } else if (p.x > width + 20) {
          p.x = -16;
        }
      }

      drawParticles();
      rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (rafId !== null || document.hidden || motionQuery?.matches) return;
      lastTime = performance.now();
      rafId = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    };

    const handleMotionChange = () => {
      if (motionQuery?.matches) {
        stopLoop();
        drawParticles();
      } else {
        startLoop();
      }
    };

    const handleResize = () => {
      resize();
      drawParticles();
    };

    startLoop();
    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibility);
    motionQuery?.addEventListener?.('change', handleMotionChange);

    return () => {
      stopLoop();
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibility);
      motionQuery?.removeEventListener?.('change', handleMotionChange);
    };
  }, [theme, enabled]);

  if (!enabled) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden w-screen h-screen"
    >
      {/* Layer 1: Clearly visible drifting aurora orbs (18–24s loops, no isolating parent opacity) */}
      <div
        className="orb-float-blue absolute -top-[12%] left-[4%] w-[36rem] h-[36rem] max-w-[65vw] max-h-[65vw] rounded-full"
        style={{
          background: 'var(--orb-blue)',
          opacity: 'var(--orb-opacity-blue)',
          filter: 'blur(80px)',
        }}
      />
      <div
        className="orb-float-lavender absolute top-[14%] -right-[10%] w-[38rem] h-[38rem] max-w-[68vw] max-h-[68vw] rounded-full"
        style={{
          background: 'var(--orb-lavender)',
          opacity: 'var(--orb-opacity-lavender)',
          filter: 'blur(80px)',
        }}
      />
      <div
        className="orb-float-mint absolute -bottom-[14%] left-[20%] w-[40rem] h-[40rem] max-w-[70vw] max-h-[70vw] rounded-full"
        style={{
          background: 'var(--orb-mint)',
          opacity: 'var(--orb-opacity-mint)',
          filter: 'blur(80px)',
        }}
      />
      <div
        className="orb-float-accent absolute bottom-[10%] -left-[8%] w-[30rem] h-[30rem] max-w-[54vw] max-h-[54vw] rounded-full"
        style={{
          background: 'var(--orb-accent)',
          opacity: 'var(--orb-opacity-accent)',
          filter: 'blur(80px)',
        }}
      />

      {/* Layer 2: Soft glowing bokeh particles (explicit 100vw x 100vh sizing, 0.45–0.65 alpha) */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="fixed inset-0 w-screen h-screen pointer-events-none select-none"
      />
    </div>
  );
}
