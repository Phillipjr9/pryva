"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import { D3_CONFIG, drawScene } from "@/lib/d3motion/engine";
import {
  ArrowRight,
  Check,
  Clock,
  Copy,
  Download,
  Eye,
  Lock,
  Pause,
  Play,
  Refresh,
  Sparkle,
} from "@/components/icons";

declare global {
  interface Window {
    d3Motion?: {
      width: number;
      height: number;
      duration: number;
      fps: number;
      ready: Promise<void>;
      renderAt: (seconds: number, target?: HTMLCanvasElement | null) => HTMLCanvasElement;
    };
  }
}

export function D3MotionShowcase() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);
  const [viewMode, setViewMode] = useState<"grid" | 1 | 2 | 3 | 4 | 5 | 6>("grid");
  const [bgMode, setBgMode] = useState<"checker" | "light" | "dark">("checker");
  const [exportedStatus, setExportedStatus] = useState<string | null>(null);

  const isPlayingRef = useRef(isPlaying);
  const speedRef = useRef(playbackSpeed);
  const viewModeRef = useRef(viewMode);
  const currentTimeRef = useRef(currentTime);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
    speedRef.current = playbackSpeed;
    viewModeRef.current = viewMode;
    currentTimeRef.current = currentTime;
  }, [isPlaying, playbackSpeed, viewMode, currentTime]);

  // Render function at explicit second timestamp
  const renderFrameAt = useCallback((seconds: number, targetCanvas?: HTMLCanvasElement | null) => {
    const canvas = targetCanvas || canvasRef.current;
    if (!canvas) return canvas!;

    const width = D3_CONFIG.width;
    const height = D3_CONFIG.height;

    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) return canvas;

    ctx.save();
    try {
      ctx.resetTransform();
      ctx.clearRect(0, 0, width, height);
      drawScene(ctx, seconds, viewModeRef.current);
    } finally {
      ctx.restore();
    }
    return canvas;
  }, []);

  // Set up window.d3Motion contract for deterministic rendering & export tools
  useEffect(() => {
    const readyPromise = Promise.resolve();

    window.d3Motion = {
      width: D3_CONFIG.width,
      height: D3_CONFIG.height,
      duration: D3_CONFIG.duration,
      fps: D3_CONFIG.fps,
      ready: readyPromise,
      renderAt: (seconds: number, target?: HTMLCanvasElement | null) => {
        return renderFrameAt(seconds, target || canvasRef.current);
      },
    };

    return () => {
      delete window.d3Motion;
    };
  }, [renderFrameAt]);

  // Animation Loop with precise clock
  useEffect(() => {
    let animId: number;
    let lastTimestamp: number | null = null;

    const loop = (timestamp: number) => {
      if (lastTimestamp === null) lastTimestamp = timestamp;
      const deltaSec = (timestamp - lastTimestamp) / 1000;
      lastTimestamp = timestamp;

      if (isPlayingRef.current) {
        const nextTime = (currentTimeRef.current + deltaSec * speedRef.current) % D3_CONFIG.duration;
        currentTimeRef.current = nextTime;
        setCurrentTime(nextTime);
        renderFrameAt(nextTime);
      }

      animId = requestAnimationFrame(loop);
    };

    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [renderFrameAt]);

  // Handle Scrubbing
  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const time = parseFloat(e.target.value);
    setCurrentTime(time);
    currentTimeRef.current = time;
    renderFrameAt(time);
  };

  // Export current frame as PNG
  const handleExportPNG = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    renderFrameAt(currentTimeRef.current, canvas);
    const dataUrl = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `d3motion-frame-${Math.round(currentTimeRef.current * D3_CONFIG.fps)}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);

    setExportedStatus(`Exported Frame ${Math.round(currentTimeRef.current * D3_CONFIG.fps)} (1440×1080)`);
    setTimeout(() => setExportedStatus(null), 3000);
  };

  const frameNumber = Math.round(currentTime * D3_CONFIG.fps);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-lav-100 dark:bg-lav-800/60 px-3 py-1 text-xs font-bold text-lav-900 dark:text-lav-200">
              <Sparkle className="h-3.5 w-3.5" /> D3motion Updated Engine
            </span>
            <span className="text-micro font-semibold uppercase tracking-widest text-ink-3">
              60 FPS · 1440×1080 · Vector Alpha
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Interactive Interface & Motion Grid
          </h1>
          <p className="mt-1 text-sm text-ink-2">
            Deterministic frame-by-frame canvas model with direct direct-manipulation and synchronous{" "}
            <code className="rounded bg-cream px-1.5 py-0.5 font-mono text-xs font-bold">
              window.d3Motion.renderAt()
            </code>{" "}
            support.
          </p>
        </div>

        {/* View Mode Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode("grid")}
            className={`min-h-9 rounded-xl border px-3 text-xs font-bold transition-all shadow-xs ${
              viewMode === "grid"
                ? "border-lav-700 bg-lav-700 text-white"
                : "border-line bg-white dark:bg-lav-900/40 text-ink-2 hover:border-lav-300"
            }`}
          >
            3×2 Motion Grid
          </button>
          {[
            { id: 1 as const, name: "1. OTP Reveal" },
            { id: 2 as const, name: "2. eSIM Matrix" },
            { id: 3 as const, name: "3. Account TOTP" },
            { id: 4 as const, name: "4. Proxy Uplink" },
            { id: 5 as const, name: "5. Recharge Dial" },
            { id: 6 as const, name: "6. Paystack Refill" },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setViewMode(item.id)}
              className={`min-h-9 rounded-xl border px-2.5 text-xs font-bold transition-all shadow-xs ${
                viewMode === item.id
                  ? "border-lav-700 bg-lav-700 text-white"
                  : "border-line bg-white dark:bg-lav-900/40 text-ink-2 hover:border-lav-300"
              }`}
            >
              {item.name}
            </button>
          ))}
        </div>
      </div>

      {/* Main Canvas Viewport Container */}
      <div className="mt-6">
        <div
          ref={containerRef}
          className={`relative overflow-hidden rounded-2xl border-2 border-line shadow-lg transition-colors ${
            bgMode === "checker"
              ? "bg-[linear-gradient(45deg,#f0f0f0_25%,transparent_25%),linear-gradient(-45deg,#f0f0f0_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#f0f0f0_75%),linear-gradient(-45deg,transparent_75%,#f0f0f0_75%)] bg-[size:24px_24px] bg-[position:0_0,0_12px,12px_-12px,-12px_0] bg-white dark:bg-[#181228]"
              : bgMode === "light"
              ? "bg-[#f8f6f1]"
              : "bg-[#120c1e]"
          }`}
          style={{ aspectRatio: "1440 / 1080" }}
        >
          <canvas
            id="scene"
            ref={canvasRef}
            width={D3_CONFIG.width}
            height={D3_CONFIG.height}
            className="h-full w-full object-contain"
          />

          {/* Canvas Floating Overlay Controls */}
          <div className="absolute top-4 right-4 flex items-center gap-2 rounded-xl bg-white/90 dark:bg-lav-900/90 p-1.5 backdrop-blur-md shadow-sm border border-line">
            <span className="text-micro font-bold uppercase tracking-wider text-ink-3 px-2">Alpha Backdrop:</span>
            <button
              type="button"
              onClick={() => setBgMode("checker")}
              className={`rounded-lg px-2 py-1 text-xs font-bold transition-colors ${
                bgMode === "checker" ? "bg-lav-700 text-white" : "text-ink-2 hover:bg-cream"
              }`}
            >
              Checker
            </button>
            <button
              type="button"
              onClick={() => setBgMode("light")}
              className={`rounded-lg px-2 py-1 text-xs font-bold transition-colors ${
                bgMode === "light" ? "bg-lav-700 text-white" : "text-ink-2 hover:bg-cream"
              }`}
            >
              Light
            </button>
            <button
              type="button"
              onClick={() => setBgMode("dark")}
              className={`rounded-lg px-2 py-1 text-xs font-bold transition-colors ${
                bgMode === "dark" ? "bg-lav-700 text-white" : "text-ink-2 hover:bg-cream"
              }`}
            >
              Dark
            </button>
          </div>
        </div>
      </div>

      {/* Scrub Bar & Playback Timeline Toolbar */}
      <div className="mt-4 rounded-2xl border border-line bg-white dark:bg-lav-900/20 p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Play/Pause & Reset */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsPlaying(!isPlaying)}
              className="tap flex h-10 w-10 items-center justify-center rounded-xl bg-lav-700 text-white shadow-xs hover:bg-lav-800 transition-colors"
              aria-label={isPlaying ? "Pause" : "Play"}
            >
              {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setCurrentTime(0);
                currentTimeRef.current = 0;
                renderFrameAt(0);
              }}
              className="tap flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-cream/40 text-ink-2 hover:bg-cream transition-colors"
              aria-label="Restart Timeline"
            >
              <Refresh className="h-4 w-4" />
            </button>

            {/* Time / Frame Counter */}
            <div className="ml-2 font-mono text-sm font-bold text-ink">
              <span>{currentTime.toFixed(2)}s</span>
              <span className="text-ink-3 text-xs ml-2 font-normal">
                Frame {frameNumber} / {D3_CONFIG.duration * D3_CONFIG.fps}
              </span>
            </div>
          </div>

          {/* Timeline Range Scrubber */}
          <div className="min-w-[200px] flex-1">
            <input
              type="range"
              min={0}
              max={D3_CONFIG.duration}
              step={1 / D3_CONFIG.fps}
              value={currentTime}
              onChange={handleScrub}
              className="w-full accent-lav-700 cursor-pointer"
              aria-label="Timeline Scrubber"
            />
          </div>

          {/* Speed Selector & PNG Export */}
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-xl border border-line bg-cream/40 p-0.5">
              {[0.5, 1, 2].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setPlaybackSpeed(s)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition-colors ${
                    playbackSpeed === s ? "bg-lav-700 text-white" : "text-ink-2 hover:bg-cream"
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportPNG}
              className="tap inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-lav-200 bg-lav-50 dark:bg-lav-800/40 px-3.5 text-xs font-bold text-lav-800 dark:text-lav-200 hover:bg-lav-100 transition-colors shadow-2xs"
            >
              <Download className="h-4 w-4" />
              <span>Export PNG</span>
            </button>
          </div>
        </div>

        {exportedStatus && (
          <p className="mt-2 text-xs font-bold text-emerald-700 dark:text-emerald-400">
            ✓ {exportedStatus}
          </p>
        )}
      </div>

      {/* Six D3motion Signature Cards Breakdown */}
      <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-2xl border border-line bg-white dark:bg-lav-900/20 p-5 space-y-2">
          <p className="text-micro font-bold uppercase tracking-wider text-lav-700">01 · Verification</p>
          <h3 className="text-base font-bold text-ink">Instant Number OTP Receiver</h3>
          <p className="text-sm text-ink-2 leading-relaxed">
            Separate national formatting with <code>(123) 345-6789</code> one-tap copy and spring bounce digit arrival.
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-white dark:bg-lav-900/20 p-5 space-y-2">
          <p className="text-micro font-bold uppercase tracking-wider text-lav-700">02 · Roaming</p>
          <h3 className="text-base font-bold text-ink">eSIM Regional Data Matrix</h3>
          <p className="text-sm text-ink-2 leading-relaxed">
            Continuous data slider, live currency conversion (USD/NGN), QR code installation preview, and 5G signal bars.
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-white dark:bg-lav-900/20 p-5 space-y-2">
          <p className="text-micro font-bold uppercase tracking-wider text-lav-700">03 · Accounts</p>
          <h3 className="text-base font-bold text-ink">Aged Account Provenance</h3>
          <p className="text-sm text-ink-2 leading-relaxed">
            Interactive 2FA authenticator with live 30-second circular timer ring and full session credentials format.
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-white dark:bg-lav-900/20 p-5 space-y-2">
          <p className="text-micro font-bold uppercase tracking-wider text-lav-700">04 · Infrastructure</p>
          <h3 className="text-base font-bold text-ink">Residential Proxy Dispatcher</h3>
          <p className="text-sm text-ink-2 leading-relaxed">
            SOCKS5/HTTP protocol toggle, 10Gbps dedicated pool monitoring, and live ping latency sparkline waveform.
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-white dark:bg-lav-900/20 p-5 space-y-2">
          <p className="text-micro font-bold uppercase tracking-wider text-lav-700">05 · Top-Up</p>
          <h3 className="text-base font-bold text-ink">Digital Codes & Recharge Dial</h3>
          <p className="text-sm text-ink-2 leading-relaxed">
            Tactile denomination pills, automated PIN generation, and anti-reuse warranty guarantees.
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-white dark:bg-lav-900/20 p-5 space-y-2">
          <p className="text-micro font-bold uppercase tracking-wider text-lav-700">06 · Payments</p>
          <h3 className="text-base font-bold text-ink">Instant Naira Wallet Refill</h3>
          <p className="text-sm text-ink-2 leading-relaxed">
            Direct Paystack integration, instant balance animation, and real-time transaction confirmation receipt.
          </p>
        </div>
      </div>
    </div>
  );
}
