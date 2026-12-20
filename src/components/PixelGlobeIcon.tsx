import { useEffect, useRef } from 'react';

interface PixelGlobeIconProps {
  size?: number;
  scanning?: boolean;
  active?: boolean;
  className?: string;
}

const SPHERE_POINTS: Array<{ lat: number; lon: number; eq: boolean }> = [];
for (const latDeg of [-60, -35, -12, 12, 35, 60]) {
  const lat = (latDeg * Math.PI) / 180;
  const steps = Math.abs(latDeg) < 48 ? 12 : 8;
  for (let i = 0; i < steps; i += 1) {
    SPHERE_POINTS.push({
      lat,
      lon: (Math.PI * 2 * i) / steps,
      eq: Math.abs(latDeg) === 12,
    });
  }
}
for (let i = 0; i < 14; i += 1) {
  SPHERE_POINTS.push({
    lat: 0,
    lon: (Math.PI * 2 * i) / 14,
    eq: true,
  });
}

export function PixelGlobeIcon({
  size = 26,
  scanning = false,
  active = false,
  className = '',
}: PixelGlobeIconProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const modeRef = useRef({ scanning, active });

  useEffect(() => {
    modeRef.current = { scanning, active };
  }, [scanning, active]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let angle = 0;
    let lastTs = 0;
    const tilt = 0.28;
    const cosT = Math.cos(tilt);
    const sinT = Math.sin(tilt);

    const draw = (ts: number) => {
      if (ts - lastTs >= 45) {
        lastTs = ts;
        const { scanning: isScan, active: isAct } = modeRef.current;
        angle = (angle + (isScan ? 0.14 : isAct ? 0.09 : 0.045)) % (Math.PI * 2);

        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const pxSize = Math.round(size * dpr);
        if (canvas.width !== pxSize || canvas.height !== pxSize) {
          canvas.width = pxSize;
          canvas.height = pxSize;
        }

        ctx.clearRect(0, 0, pxSize, pxSize);
        const cx = pxSize / 2;
        const cy = pxSize / 2;
        const rad = pxSize * 0.42;

        // Subtle pixel globe ring
        ctx.beginPath();
        ctx.arc(cx, cy, rad + dpr, 0, Math.PI * 2);
        ctx.strokeStyle = isScan
          ? 'rgba(52, 211, 153, 0.55)'
          : isAct
            ? 'rgba(168, 199, 250, 0.5)'
            : 'rgba(148, 163, 184, 0.3)';
        ctx.lineWidth = Math.max(1, dpr);
        ctx.stroke();

        const frontColor = isScan ? '#6EE7B7' : isAct ? '#A8C7FA' : '#CBD5E1';
        const midColor = isScan ? '#10B981' : isAct ? '#3B82F6' : '#64748B';

        for (const pt of SPHERE_POINTS) {
          const x3 = Math.cos(pt.lat) * Math.sin(pt.lon + angle);
          const y3Raw = Math.sin(pt.lat);
          const z3Raw = Math.cos(pt.lat) * Math.cos(pt.lon + angle);
          const y3 = y3Raw * cosT - z3Raw * sinT;
          const z3 = y3Raw * sinT + z3Raw * cosT;
          if (z3 < -0.15) continue;

          const px = Math.round(cx + x3 * rad);
          const py = Math.round(cy - y3 * rad);
          const dotSize = Math.max(2, Math.round((z3 > 0.35 || pt.eq ? 2.4 : 1.5) * dpr));
          ctx.fillStyle = z3 > 0.32 ? frontColor : midColor;
          ctx.fillRect(px - dotSize / 2, py - dotSize / 2, dotSize, dotSize);
        }
      }
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [size]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    />
  );
}
