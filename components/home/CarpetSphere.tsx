"use client";

import React, { useEffect, useRef } from "react";

interface CarpetSphereProps {
  code?: string;
  hex: string;
  name?: string;
  className?: string;
}

const RENDER_SIZE = 280;

// Shared in-memory image cache so all pom-poms reuse the same 2 decoded PNGs
let cachedAssetsPromise: Promise<{
  baseImg: HTMLImageElement;
  lumData: Uint8ClampedArray;
  w: number;
  h: number;
}> | null = null;

function loadPompomAssets() {
  if (cachedAssetsPromise) return cachedAssetsPromise;

  cachedAssetsPromise = new Promise((resolve, reject) => {
    const baseImg = new window.Image();
    const lumImg = new window.Image();
    let loaded = 0;

    const onDone = () => {
      loaded++;
      if (loaded < 2) return;
      try {
        const off = document.createElement("canvas");
        off.width = RENDER_SIZE;
        off.height = RENDER_SIZE;
        const octx = off.getContext("2d");
        if (!octx) {
          reject(new Error("Canvas context unavailable"));
          return;
        }
        octx.drawImage(lumImg, 0, 0, RENDER_SIZE, RENDER_SIZE);
        const lumData = octx.getImageData(0, 0, RENDER_SIZE, RENDER_SIZE).data;
        resolve({ baseImg, lumData, w: RENDER_SIZE, h: RENDER_SIZE });
      } catch (err) {
        reject(err);
      }
    };

    const onErr = (err: unknown) => {
      cachedAssetsPromise = null;
      reject(err);
    };

    baseImg.crossOrigin = "anonymous";
    lumImg.crossOrigin = "anonymous";
    baseImg.onload = onDone;
    lumImg.onload = onDone;
    baseImg.onerror = onErr;
    lumImg.onerror = onErr;
    baseImg.src = "/textures/pompom-base.png";
    lumImg.src = "/textures/pompom-lum.png";
  });

  return cachedAssetsPromise;
}

function parseHex(rawHex: string): [number, number, number] {
  let clean = String(rawHex || "").trim().replace("#", "");
  if (clean.length === 3) {
    clean = clean
      .split("")
      .map((c) => c + c)
      .join("");
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [193, 154, 107];
  }
  return [
    parseInt(clean.substring(0, 2), 16),
    parseInt(clean.substring(2, 4), 16),
    parseInt(clean.substring(4, 6), 16),
  ];
}

export default function CarpetSphere({ hex, name, className = "" }: CarpetSphereProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    loadPompomAssets()
      .then(({ baseImg, lumData, w, h }) => {
        if (cancelled) return;
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;

        const [tr, tg, tb] = parseHex(hex);

        // Draw tinted wool tuft onto an offscreen canvas so it composites cleanly over the clear stand
        const tintCanvas = document.createElement("canvas");
        tintCanvas.width = w;
        tintCanvas.height = h;
        const tctx = tintCanvas.getContext("2d");
        if (!tctx) return;

        const outImg = tctx.createImageData(w, h);
        const out = outImg.data;

        for (let i = 0; i < lumData.length; i += 4) {
          const a = lumData[i + 3];
          if (a === 0) continue;

          const lum = lumData[i] / 255;
          let rr: number;
          let gg: number;
          let bb: number;

          if (lum < 0.55) {
            const t = 0.22 + (lum / 0.55) * 0.78;
            rr = tr * t;
            gg = tg * t;
            bb = tb * t;
          } else {
            const t = (lum - 0.55) / 0.45;
            const lift = t * 0.52;
            rr = tr + (255 - tr) * lift;
            gg = tg + (255 - tg) * lift;
            bb = tb + (255 - tb) * lift;
          }

          out[i] = Math.round(Math.max(0, Math.min(255, rr)));
          out[i + 1] = Math.round(Math.max(0, Math.min(255, gg)));
          out[i + 2] = Math.round(Math.max(0, Math.min(255, bb)));
          out[i + 3] = a;
        }

        tctx.putImageData(outImg, 0, 0);

        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(baseImg, 0, 0, w, h);
        ctx.drawImage(tintCanvas, 0, 0, w, h);
      })
      .catch(() => {
        if (cancelled) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = hex || "#C19A6B";
        ctx.beginPath();
        ctx.arc(canvas.width / 2, canvas.height * 0.4, canvas.width * 0.34, 0, Math.PI * 2);
        ctx.fill();
      });

    return () => {
      cancelled = true;
    };
  }, [hex]);

  return (
    <div className={`relative w-full h-full flex items-center justify-center ${className}`}>
      <canvas
        ref={canvasRef}
        width={RENDER_SIZE}
        height={RENDER_SIZE}
        aria-label={name ? `${name} wool pom-pom swatch` : "Wool pom-pom swatch"}
        role="img"
        className="w-full h-full object-contain drop-shadow-[0_6px_12px_rgba(31,26,23,0.14)]"
      />
    </div>
  );
}
