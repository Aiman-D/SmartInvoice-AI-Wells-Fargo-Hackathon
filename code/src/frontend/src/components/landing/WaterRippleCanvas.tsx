import React, { useEffect, useRef, useState } from 'react';

interface ConcentricPulse {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  ringCount: number;
  spacing: number;
}

/**
 * Balanced light-mode 2D water ripple canvas.
 * Uses sapphire-slate refraction troughs and crisp sky-white specular crests
 * so ripples stay clearly visible on a light fintech palette without clutter.
 */
export const WaterRippleCanvas: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = () => setReducedMotion(mediaQuery.matches);
    handleChange();
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    if (reducedMotion) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const bufferCanvas = document.createElement('canvas');
    const bufferCtx = bufferCanvas.getContext('2d');
    if (!bufferCtx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    let cols = 0;
    let rows = 0;
    let cellSize = 5;
    let prev = new Float32Array(0);
    let curr = new Float32Array(0);
    let next = new Float32Array(0);
    let imgData: ImageData | null = null;

    const clickPulses: ConcentricPulse[] = [];
    let lastPointer: { x: number; y: number } | null = null;
    let lastWakeTime = 0;
    let lastAmbientDrop = performance.now();
    let rafId = 0;

    const initGrid = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const targetCells = 50000;
      cellSize = Math.max(5, Math.ceil(Math.sqrt((width * height) / targetCells)));
      cols = Math.max(36, Math.ceil(width / cellSize));
      rows = Math.max(24, Math.ceil(height / cellSize));

      bufferCanvas.width = cols;
      bufferCanvas.height = rows;
      imgData = bufferCtx.createImageData(cols, rows);

      const len = cols * rows;
      prev = new Float32Array(len);
      curr = new Float32Array(len);
      next = new Float32Array(len);
    };

    const dropImpulse = (
      clientX: number,
      clientY: number,
      radiusPx: number,
      strength: number
    ) => {
      const gx = clientX / cellSize;
      const gy = clientY / cellSize;
      const gr = Math.max(1.8, radiusPx / cellSize);
      const minX = Math.max(1, Math.floor(gx - gr));
      const maxX = Math.min(cols - 2, Math.ceil(gx + gr));
      const minY = Math.max(1, Math.floor(gy - gr));
      const maxY = Math.min(rows - 2, Math.ceil(gy + gr));
      const rSq = gr * gr;

      for (let y = minY; y <= maxY; y++) {
        const dy = y - gy;
        const rowOffset = y * cols;
        for (let x = minX; x <= maxX; x++) {
          const dx = x - gx;
          const distSq = dx * dx + dy * dy;
          if (distSq < rSq) {
            const norm = Math.sqrt(distSq) / gr;
            const falloff = 0.5 * (1 + Math.cos(Math.PI * norm));
            curr[rowOffset + x] = Math.max(
              -180,
              Math.min(180, curr[rowOffset + x] - strength * falloff)
            );
          }
        }
      }
    };

    const spawnClickRipple = (x: number, y: number, isTouch = false) => {
      dropImpulse(x, y, isTouch ? 24 : 30, isTouch ? 60 : 74);
      clickPulses.push({
        x,
        y,
        radius: 8,
        maxRadius: Math.min(215, Math.max(145, width * 0.14)),
        alpha: 0.27,
        ringCount: 3,
        spacing: 14,
      });
      if (clickPulses.length > 7) {
        clickPulses.splice(0, clickPulses.length - 7);
      }
    };

    const handlePointerMove = (e: PointerEvent) => {
      const x = e.clientX;
      const y = e.clientY;
      const now = performance.now();

      if (lastPointer) {
        const dx = x - lastPointer.x;
        const dy = y - lastPointer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 7) return;

        const steps = Math.min(3, Math.max(1, Math.floor(dist / 24)));
        const speedFactor = Math.min(1.15, Math.max(0.45, dist / 32));
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          dropImpulse(
            lastPointer.x + dx * t,
            lastPointer.y + dy * t,
            14,
            7.8 * speedFactor
          );
        }
        lastWakeTime = now;
      } else {
        dropImpulse(x, y, 14, 7);
      }
      lastPointer = { x, y };
    };

    const handlePointerDown = (e: PointerEvent) => {
      lastPointer = { x: e.clientX, y: e.clientY };
      spawnClickRipple(e.clientX, e.clientY, e.pointerType === 'touch');
    };

    const handleTouchMove = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      const now = performance.now();
      if (now - lastWakeTime < 22) return;
      lastWakeTime = now;
      dropImpulse(touch.clientX, touch.clientY, 16, 13);
    };

    const handlePointerLeave = () => {
      lastPointer = null;
    };

    initGrid();

    // Gentle opening ripple on load
    dropImpulse(width * 0.44, height * 0.44, 24, 24);

    window.addEventListener('resize', initGrid, { passive: true });
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave, { passive: true });

    // Balanced damping: calm decay while keeping ripples visible
    const damping = 0.962;

    const stepAndRender = (now: number) => {
      if (!document.hidden && imgData) {
        if (now - lastAmbientDrop > 9500) {
          lastAmbientDrop = now;
          const ax = width * (0.22 + Math.random() * 0.56);
          const ay = height * (0.22 + Math.random() * 0.56);
          dropImpulse(ax, ay, 20, 12);
        }

        for (let y = 1; y < rows - 1; y++) {
          const row = y * cols;
          const up = (y - 1) * cols;
          const down = (y + 1) * cols;
          for (let x = 1; x < cols - 1; x++) {
            const i = row + x;
            const avg =
              (curr[i - 1] + curr[i + 1] + curr[up + x] + curr[down + x]) * 0.5;
            let val = (avg - prev[i]) * damping;
            if (Math.abs(val) < 0.01) val = 0;
            next[i] = val;
          }
        }

        const temp = prev;
        prev = curr;
        curr = next;
        next = temp;

        // Light-surface water contrast:
        // luminous sky-white crests + crisp slate-sapphire troughs
        const data = imgData.data;
        for (let y = 1; y < rows - 1; y++) {
          const row = y * cols;
          const up = (y - 1) * cols;
          const down = (y + 1) * cols;
          for (let x = 1; x < cols - 1; x++) {
            const i = row + x;
            const dx = curr[i + 1] - curr[i - 1];
            const dy = curr[down + x] - curr[up + x];
            const p = i * 4;

            const slopeMag = Math.abs(dx) + Math.abs(dy);
            if (slopeMag < 0.065) {
              data[p + 3] = 0;
              continue;
            }

            const lightDot = -dx * 0.72 - dy * 0.69;

            if (lightDot > 0) {
              // Bright crest with subtle cerulean-white sheen
              const specular = Math.min(1, lightDot * 0.028);
              data[p] = 248;
              data[p + 1] = 252;
              data[p + 2] = 255;
              data[p + 3] = Math.min(145, Math.round(specular * 135));
            } else {
              // Crisp slate-cobalt refraction trough so waves read cleanly on light paper
              const shadow = Math.min(1, -lightDot * 0.024);
              data[p] = 15;
              data[p + 1] = 65;
              data[p + 2] = 135;
              data[p + 3] = Math.min(76, Math.round(shadow * 72));
            }
          }
        }

        bufferCtx.putImageData(imgData, 0, 0);

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bufferCanvas, 0, 0, canvas.width, canvas.height);

        // Two-tone click ring ripples (cobalt shadow edge + sky/white crest)
        if (clickPulses.length > 0) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          for (let i = clickPulses.length - 1; i >= 0; i--) {
            const pulse = clickPulses[i];
            const progress = pulse.radius / pulse.maxRadius;
            pulse.radius += (1 - progress * 0.66) * 3.3 + 0.55;

            const baseAlpha = pulse.alpha * Math.pow(1 - progress, 1.4);
            if (pulse.radius >= pulse.maxRadius || baseAlpha <= 0.005) {
              clickPulses.splice(i, 1);
              continue;
            }

            for (let r = 0; r < pulse.ringCount; r++) {
              const ringRadius = pulse.radius - r * pulse.spacing;
              if (ringRadius <= 2) continue;
              const ringFade = baseAlpha * (1 - r * 0.28);
              if (ringFade <= 0.005) continue;

              // Cool sapphire trough ring
              ctx.beginPath();
              ctx.arc(pulse.x, pulse.y, ringRadius + 1.1, 0, Math.PI * 2);
              ctx.strokeStyle = `rgba(14, 74, 146, ${ringFade * 0.42})`;
              ctx.lineWidth = 1.6;
              ctx.stroke();

              // Bright specular water crest ring
              ctx.beginPath();
              ctx.arc(pulse.x, pulse.y, ringRadius, 0, Math.PI * 2);
              ctx.strokeStyle = `rgba(255, 255, 255, ${Math.min(0.92, ringFade * 1.9)})`;
              ctx.lineWidth = 1.2;
              ctx.stroke();
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(stepAndRender);
    };

    rafId = window.requestAnimationFrame(stepAndRender);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', initGrid);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, [reducedMotion]);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#EEF3F9]"
    >
      {/* Cool porcelain-sky ambient palette so white crests and sapphire troughs both pop */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 85% 60% at 52% -6%, rgba(186, 220, 254, 0.72), transparent 68%), radial-gradient(ellipse 65% 55% at 12% 84%, rgba(207, 232, 252, 0.62), transparent 66%), radial-gradient(ellipse 60% 50% at 88% 76%, rgba(219, 228, 244, 0.58), transparent 68%)',
        }}
      />

      {/* Subtle architectural hairline grid */}
      <div
        className="absolute inset-0 opacity-[0.36]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(15, 35, 75, 0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(15, 35, 75, 0.045) 1px, transparent 1px)',
          backgroundSize: '72px 72px',
          maskImage: 'radial-gradient(ellipse 80% 75% at 50% 42%, black 20%, transparent 100%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 80% 75% at 50% 42%, black 20%, transparent 100%)',
        }}
      />

      {/* Interactive 2D water ripple canvas */}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
    </div>
  );
};
