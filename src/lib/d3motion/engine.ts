/**
 * D3motion Updated — Canvas Scene Model & Render Engine
 * Reference Contract: 1440x1080 Grid / 1440x1440 Standalone, 60fps, 30s Loop
 * Window API: window.d3Motion = { width, height, duration, fps, ready, renderAt }
 */

export interface D3MotionConfig {
  width: number;
  height: number;
  fps: number;
  duration: number;
  standaloneWidth: number;
  standaloneHeight: number;
}

export const D3_CONFIG: D3MotionConfig = {
  width: 1440,
  height: 1080,
  fps: 60,
  duration: 30,
  standaloneWidth: 1440,
  standaloneHeight: 1440,
};

// Smooth cubic-bezier approximations & math helpers
export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function smoothStep(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

export function spring(t: number, damping = 12, frequency = 16): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.exp(-damping * x) * Math.cos(frequency * x * Math.PI);
}

// Rounded rectangle helper
export function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

// Local rolling text helper with boundary clipping
export function rollLabel(
  ctx: CanvasRenderingContext2D,
  box: { x: number; y: number; width: number; height: number },
  oldText: string,
  newText: string,
  progress: number,
  align: CanvasTextAlign = "center"
) {
  const { x, y, width, height } = box;
  const p = smoothStep(progress);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
  ctx.textAlign = align;
  ctx.textBaseline = "middle";

  const targetX = align === "center" ? x + width / 2 : align === "left" ? x : x + width;
  const base = y + height / 2;

  if (p < 0.999) {
    ctx.fillText(oldText, targetX, base - p * height);
  }
  if (p > 0.001) {
    ctx.fillText(newText, targetX, base + (1 - p) * height);
  }
  ctx.restore();
}

// Draw simulated smooth cursor
export function drawCursor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  pressed: boolean = false,
  badgeText?: string
) {
  ctx.save();
  ctx.translate(x, y);

  if (pressed) {
    ctx.scale(0.88, 0.88);
  }

  // Soft cursor shadow
  ctx.shadowColor = "rgba(18, 12, 30, 0.25)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = 2;
  ctx.shadowOffsetY = 4;

  // Modern crisp macOS style cursor path
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 19);
  ctx.lineTo(5, 14.5);
  ctx.lineTo(10.5, 23);
  ctx.lineTo(13.5, 21.5);
  ctx.lineTo(8, 13);
  ctx.lineTo(15.5, 13);
  ctx.closePath();

  ctx.fillStyle = "#120c1e";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();

  // Contact ripple if pressed
  if (pressed) {
    ctx.shadowColor = "transparent";
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(102, 60, 204, 0.25)";
    ctx.fill();
  }

  // Optional cursor action badge (e.g. "Click", "Copy", "Drag")
  if (badgeText) {
    ctx.shadowColor = "transparent";
    ctx.font = "bold 11px system-ui, -apple-system, sans-serif";
    const textWidth = ctx.measureText(badgeText).width;
    const badgeW = textWidth + 14;
    const badgeH = 20;
    const badgeX = 18;
    const badgeY = 16;

    ctx.fillStyle = "rgba(18, 12, 30, 0.85)";
    roundRect(ctx, badgeX, badgeY, badgeW, badgeH, 6);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(badgeText, badgeX + badgeW / 2, badgeY + badgeH / 2);
  }

  ctx.restore();
}

/**
 * Widget 1: Instant OTP Verification Card
 * Time range in loop: 0s - 5s
 */
export function drawWidgetOTP(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number,
  interactiveState?: { country?: string; revealed?: boolean; copied?: boolean }
) {
  const localTime = (time % 5);
  const country = interactiveState?.country || (localTime > 2.5 ? "NG" : "US");
  const phone = country === "NG" ? "+234 801 234 5678" : "(212) 555-0198";
  const code = country === "NG" ? "849201" : "592814";

  const arrivalProgress = Math.max(0, Math.min(1, (localTime - 1.2) / 0.8));
  const isArrived = localTime >= 1.2 || interactiveState?.revealed;
  const isCopied = (localTime >= 3.6 && localTime <= 4.7) || interactiveState?.copied;

  // Background card surface
  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(18, 12, 30, 0.08)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, 20, 20, w - 40, h - 40, 24);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(102, 60, 204, 0.12)";
  ctx.stroke();

  // Header: Service Name & Status Badge
  ctx.fillStyle = "#5a3ea1";
  ctx.font = "bold 12px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("VIRTUAL NUMBER VERIFICATION", 44, 42);

  // Active status indicator
  ctx.beginPath();
  ctx.arc(w - 56, 48, 4, 0, Math.PI * 2);
  ctx.fillStyle = isArrived ? "#10b981" : "#f59e0b";
  ctx.fill();

  ctx.fillStyle = isArrived ? "#047857" : "#b45309";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(isArrived ? "CODE RECEIVED" : "LISTENING...", w - 66, 42);

  // Phone number block
  ctx.fillStyle = "#120c1e";
  ctx.font = "bold 26px ui-monospace, SFMono-Regular, monospace";
  ctx.textAlign = "left";
  ctx.fillText(phone, 44, 76);

  // National format badge
  ctx.fillStyle = "#663ccc";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.fillText("FORMAT: NATIONAL (COPY WITHOUT PREFIX)", 44, 114);

  // Copy button
  const copyBtnW = 120;
  const copyBtnH = 36;
  const copyBtnX = w - 44 - copyBtnW;
  const copyBtnY = 92;

  ctx.fillStyle = isCopied ? "#047857" : "#663ccc";
  roundRect(ctx, copyBtnX, copyBtnY, copyBtnW, copyBtnH, 10);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 13px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(isCopied ? "✓ COPIED" : "Copy local", copyBtnX + copyBtnW / 2, copyBtnY + copyBtnH / 2);

  // OTP Reveal container
  const boxY = 150;
  const boxH = h - 190;
  const boxW = w - 88;

  ctx.fillStyle = isArrived ? "rgba(16, 185, 129, 0.08)" : "rgba(102, 60, 204, 0.04)";
  roundRect(ctx, 44, boxY, boxW, boxH, 18);
  ctx.fill();
  ctx.strokeStyle = isArrived ? "#10b981" : "rgba(102, 60, 204, 0.15)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Digit boxes
  const digits = isArrived ? code.split("") : ["•", "•", "•", "•", "•", "•"];
  const digitCount = 6;
  const gap = 10;
  const totalGaps = gap * (digitCount - 1);
  const cardW = (boxW - 40 - totalGaps) / digitCount;
  const cardH = 68;
  const startX = 44 + 20;
  const cardY = boxY + (boxH - cardH) / 2;

  for (let i = 0; i < digitCount; i++) {
    const cardX = startX + i * (cardW + gap);
    const delay = i * 0.08;
    const progress = Math.max(0, Math.min(1, (localTime - 1.2 - delay) / 0.4));
    const bounce = isArrived ? spring(progress, 10, 14) : 1;

    ctx.save();
    ctx.translate(cardX + cardW / 2, cardY + cardH / 2);
    ctx.scale(bounce, bounce);

    ctx.fillStyle = "#ffffff";
    ctx.shadowColor = "rgba(18, 12, 30, 0.06)";
    ctx.shadowBlur = 10;
    roundRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 12);
    ctx.fill();
    ctx.strokeStyle = isArrived ? "rgba(16, 185, 129, 0.4)" : "rgba(102, 60, 204, 0.2)";
    ctx.stroke();

    ctx.fillStyle = isArrived ? "#120c1e" : "#8b7fa8";
    ctx.font = "bold 28px ui-monospace, SFMono-Regular, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(digits[i], 0, 2);

    ctx.restore();
  }

  // Footer explanation
  ctx.fillStyle = "#70648c";
  ctx.font = "12px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("Code arrived via Carrier Direct Routes in 1.4s", w / 2, boxY + boxH - 18);

  ctx.restore();
}

/**
 * Widget 2: eSIM Roaming Data Matrix
 * Time range in loop: 5s - 10s
 */
export function drawWidgetESIM(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number
) {
  const localTime = ((time - 5) % 5 + 5) % 5;
  const sliderProgress = easeInOutCubic(Math.min(1, Math.max(0, (localTime - 1.0) / 1.8)));
  const dataGB = Math.round(1 + sliderProgress * 19);
  const costUSD = (dataGB * 1.85).toFixed(2);
  const costNGN = Math.round(dataGB * 2950).toLocaleString();

  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(18, 12, 30, 0.08)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, 20, 20, w - 40, h - 40, 24);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(102, 60, 204, 0.12)";
  ctx.stroke();

  // Header
  ctx.fillStyle = "#5a3ea1";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("GLOBAL ESIM DATA PLAN", 44, 42);

  // Region Badge
  ctx.fillStyle = "#f3f0fa";
  roundRect(ctx, w - 160, 36, 116, 26, 8);
  ctx.fill();
  ctx.fillStyle = "#482880";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("🌍 140+ COUNTRIES", w - 102, 49);

  // Selected Data Quantity
  ctx.fillStyle = "#120c1e";
  ctx.font = "bold 44px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(`${dataGB}`, 44, 112);

  ctx.font = "bold 20px system-ui, sans-serif";
  ctx.fillStyle = "#663ccc";
  ctx.fillText("GB High-Speed", 110, 112);

  // Price conversion
  ctx.textAlign = "right";
  ctx.font = "bold 22px ui-monospace, monospace";
  ctx.fillStyle = "#120c1e";
  ctx.fillText(`₦${costNGN}`, w - 44, 98);
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillStyle = "#8b7fa8";
  ctx.fillText(`($${costUSD} USD · 30 Days)`, w - 44, 116);

  // Interactive Data Slider Track
  const trackX = 44;
  const trackY = 142;
  const trackW = w - 88;
  const trackH = 10;

  ctx.fillStyle = "#ede9f7";
  roundRect(ctx, trackX, trackY, trackW, trackH, 5);
  ctx.fill();

  // Active track fill
  const fillW = trackW * sliderProgress;
  ctx.fillStyle = "#663ccc";
  roundRect(ctx, trackX, trackY, fillW, trackH, 5);
  ctx.fill();

  // Thumb
  const thumbX = trackX + fillW;
  const thumbY = trackY + trackH / 2;
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(18, 12, 30, 0.2)";
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(thumbX, thumbY, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = "#663ccc";
  ctx.lineWidth = 3;
  ctx.stroke();

  // QR Code & LPA Installation Mockup
  const qrBoxY = 176;
  const qrBoxH = h - 216;
  const qrBoxW = w - 88;

  ctx.fillStyle = "#fcfbfe";
  roundRect(ctx, 44, qrBoxY, qrBoxW, qrBoxH, 16);
  ctx.fill();
  ctx.strokeStyle = "rgba(102, 60, 204, 0.1)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Simulated QR Code glyphs
  const qrSize = 64;
  const qrX = 64;
  const qrY = qrBoxY + (qrBoxH - qrSize) / 2;

  ctx.fillStyle = "#120c1e";
  roundRect(ctx, qrX, qrY, qrSize, qrSize, 8);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  roundRect(ctx, qrX + 8, qrY + 8, 20, 20, 4);
  ctx.fill();
  roundRect(ctx, qrX + qrSize - 28, qrY + 8, 20, 20, 4);
  ctx.fill();
  roundRect(ctx, qrX + 8, qrY + qrSize - 28, 20, 20, 4);
  ctx.fill();
  ctx.fillStyle = "#120c1e";
  ctx.fillRect(qrX + 14, qrY + 14, 8, 8);
  ctx.fillRect(qrX + qrSize - 22, qrY + 14, 8, 8);
  ctx.fillRect(qrX + 14, qrY + qrSize - 22, 8, 8);

  // LPA string & Signal details
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#120c1e";
  ctx.font = "bold 14px system-ui, sans-serif";
  ctx.fillText("Instant QR Activation", 144, qrBoxY + 18);

  ctx.fillStyle = "#663ccc";
  ctx.font = "12px ui-monospace, monospace";
  ctx.fillText("LPA:1$esim.pryvalogs.com$PRY-DATA", 144, qrBoxY + 38);

  // 5G Signal bars
  const signalX = w - 100;
  const signalY = qrBoxY + 28;
  for (let b = 0; b < 4; b++) {
    ctx.fillStyle = b < 3 + Math.round(sliderProgress) ? "#10b981" : "#d1d5db";
    ctx.fillRect(signalX + b * 7, signalY + (16 - (b + 1) * 4), 4, (b + 1) * 4);
  }

  ctx.fillStyle = "#047857";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("5G Roaming Ready", w - 110, qrBoxY + 38);

  ctx.restore();
}

/**
 * Widget 3: Aged Social Account Provenance Deck
 * Time range in loop: 10s - 15s
 */
export function drawWidgetAccounts(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number
) {
  const localTime = ((time - 10) % 5 + 5) % 5;
  const totpCountdown = (1 - (localTime % 2.5) / 2.5);
  const totpCode = localTime < 2.5 ? "491 820" : "738 104";

  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(18, 12, 30, 0.08)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, 20, 20, w - 40, h - 40, 24);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(102, 60, 204, 0.12)";
  ctx.stroke();

  // Header
  ctx.fillStyle = "#5a3ea1";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("AGED ACCOUNT PROVENANCE", 44, 42);

  // Platform pill (Telegram / X)
  ctx.fillStyle = "#0088cc";
  roundRect(ctx, w - 144, 36, 100, 26, 8);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("TELEGRAM 2021", w - 94, 49);

  // Account identity
  ctx.fillStyle = "#120c1e";
  ctx.font = "bold 22px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("AlphaTrader_Prime", 44, 74);

  ctx.fillStyle = "#047857";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.fillText("✓ 3+ Years Aged · Clean IP History · Session Included", 44, 104);

  // 2FA TOTP Card Box
  const totpY = 138;
  const totpH = h - 178;
  const totpW = w - 88;

  ctx.fillStyle = "#fcfbfe";
  roundRect(ctx, 44, totpY, totpW, totpH, 16);
  ctx.fill();
  ctx.strokeStyle = "rgba(102, 60, 204, 0.12)";
  ctx.stroke();

  // 2FA Authenticator Live Code
  ctx.fillStyle = "#5a3ea1";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.fillText("LIVE 2FA AUTHENTICATOR (TOTP)", 64, totpY + 18);

  ctx.fillStyle = "#120c1e";
  ctx.font = "bold 32px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText(totpCode, 64, totpY + 38);

  // Circular timer ring
  const ringX = w - 90;
  const ringY = totpY + 52;
  const ringR = 20;

  ctx.beginPath();
  ctx.arc(ringX, ringY, ringR, 0, Math.PI * 2);
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#e5e7eb";
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(ringX, ringY, ringR, -Math.PI / 2, -Math.PI / 2 + totpCountdown * Math.PI * 2, false);
  ctx.strokeStyle = totpCountdown > 0.25 ? "#663ccc" : "#ef4444";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = "#120c1e";
  ctx.font = "bold 12px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`${Math.ceil(totpCountdown * 30)}s`, ringX, ringY);

  // Footer cookie & credentials string
  ctx.textAlign = "left";
  ctx.fillStyle = "#70648c";
  ctx.font = "12px ui-monospace, monospace";
  ctx.fillText("Format: login:password:2fakey:json_cookies", 64, totpY + totpH - 22);

  ctx.restore();
}

/**
 * Widget 4: Residential Proxy Slot Dispatcher
 * Time range in loop: 15s - 20s
 */
export function drawWidgetProxies(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number
) {
  const localTime = ((time - 15) % 5 + 5) % 5;
  const ping = Math.round(28 + Math.sin(localTime * 4) * 8);

  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(18, 12, 30, 0.08)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, 20, 20, w - 40, h - 40, 24);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(102, 60, 204, 0.12)";
  ctx.stroke();

  // Header
  ctx.fillStyle = "#5a3ea1";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("RESIDENTIAL PROXY DISPATCHER", 44, 42);

  // SOCKS5 / HTTP Badge
  ctx.fillStyle = "#ede9f7";
  roundRect(ctx, w - 140, 36, 96, 26, 8);
  ctx.fill();
  ctx.fillStyle = "#482880";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("SOCKS5 / HTTP", w - 92, 49);

  // Location & IP Pool
  ctx.fillStyle = "#120c1e";
  ctx.font = "bold 22px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("London, UK · Residential Pool", 44, 74);

  // Latency & Speed
  ctx.fillStyle = "#047857";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.fillText(`● 10Gbps Dedicated Uplink · ${ping}ms Latency`, 44, 104);

  // Connection String Box
  const boxY = 138;
  const boxH = h - 178;
  const boxW = w - 88;

  ctx.fillStyle = "#fcfbfe";
  roundRect(ctx, 44, boxY, boxW, boxH, 16);
  ctx.fill();
  ctx.strokeStyle = "rgba(102, 60, 204, 0.12)";
  ctx.stroke();

  ctx.fillStyle = "#5a3ea1";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.fillText("HOST : PORT : USER : PASS", 64, boxY + 18);

  ctx.fillStyle = "#120c1e";
  ctx.font = "bold 16px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText("uk-res.pryvalogs.net:9080:pryva_92:xK82mQ", 64, boxY + 42);

  // Ping Sparkline Waveform
  const sparkX = 64;
  const sparkY = boxY + 84;
  const sparkW = boxW - 40;
  const sparkH = 26;

  ctx.beginPath();
  for (let i = 0; i <= 20; i++) {
    const px = sparkX + (i / 20) * sparkW;
    const py = sparkY + Math.sin(localTime * 3 + i * 0.8) * 8 + 12;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();
}

/**
 * Widget 5: Digital Voucher & Airtime Top-Up Dial
 * Time range in loop: 20s - 25s
 */
export function drawWidgetDigitalCodes(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number
) {
  const localTime = ((time - 20) % 5 + 5) % 5;
  const amounts = [1000, 2500, 5000, 10000];
  const activeIndex = Math.floor(localTime * 0.8) % amounts.length;
  const activeAmount = amounts[activeIndex];

  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(18, 12, 30, 0.08)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, 20, 20, w - 40, h - 40, 24);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(102, 60, 204, 0.12)";
  ctx.stroke();

  // Header
  ctx.fillStyle = "#5a3ea1";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("DIGITAL CODES & RECHARGE", 44, 42);

  // Network badge
  ctx.fillStyle = "#ede9f7";
  roundRect(ctx, w - 130, 36, 86, 26, 8);
  ctx.fill();
  ctx.fillStyle = "#482880";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("INSTANT", w - 87, 49);

  // Amount selector pills
  const pillW = 76;
  const pillH = 34;
  const pillY = 76;

  for (let i = 0; i < amounts.length; i++) {
    const pillX = 44 + i * (pillW + 10);
    const isSelected = i === activeIndex;

    ctx.fillStyle = isSelected ? "#663ccc" : "#f3f0fa";
    roundRect(ctx, pillX, pillY, pillW, pillH, 10);
    ctx.fill();

    ctx.fillStyle = isSelected ? "#ffffff" : "#120c1e";
    ctx.font = "bold 13px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`₦${amounts[i].toLocaleString()}`, pillX + pillW / 2, pillY + pillH / 2);
  }

  // Scratch / Reveal voucher card
  const cardY = 138;
  const cardH = h - 178;
  const cardW = w - 88;

  ctx.fillStyle = "#fcfbfe";
  roundRect(ctx, 44, cardY, cardW, cardH, 16);
  ctx.fill();
  ctx.strokeStyle = "rgba(102, 60, 204, 0.12)";
  ctx.stroke();

  ctx.fillStyle = "#5a3ea1";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("DIGITAL PIN / ACTIVATION CODE", 64, cardY + 18);

  ctx.fillStyle = "#120c1e";
  ctx.font = "bold 22px ui-monospace, SFMono-Regular, monospace";
  ctx.fillText(`PRYV-${activeAmount}-8829-XQ`, 64, cardY + 44);

  ctx.fillStyle = "#047857";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.fillText("✓ Auto-Generated · Never Reused · Instant Delivery", 64, cardY + cardH - 24);

  ctx.restore();
}

/**
 * Widget 6: Instant Wallet & Paystack Refill
 * Time range in loop: 25s - 30s
 */
export function drawWidgetWallet(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  time: number
) {
  const localTime = ((time - 25) % 5 + 5) % 5;
  const isPaid = localTime > 2.0;
  const balance = isPaid ? "₦85,400" : "₦35,400";

  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "rgba(18, 12, 30, 0.08)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, 20, 20, w - 40, h - 40, 24);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(102, 60, 204, 0.12)";
  ctx.stroke();

  // Header
  ctx.fillStyle = "#5a3ea1";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("NAIRA WALLET BALANCE", 44, 42);

  // Paystack Verified Pill
  ctx.fillStyle = "#0ba4db";
  roundRect(ctx, w - 150, 36, 106, 26, 8);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("PAYSTACK DIRECT", w - 97, 49);

  // Balance display
  ctx.fillStyle = "#120c1e";
  ctx.font = "bold 36px ui-monospace, SFMono-Regular, monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(balance, 44, 110);

  // Top-Up card box
  const boxY = 138;
  const boxH = h - 178;
  const boxW = w - 88;

  ctx.fillStyle = isPaid ? "rgba(16, 185, 129, 0.08)" : "#fcfbfe";
  roundRect(ctx, 44, boxY, boxW, boxH, 16);
  ctx.fill();
  ctx.strokeStyle = isPaid ? "#10b981" : "rgba(102, 60, 204, 0.12)";
  ctx.stroke();

  ctx.fillStyle = isPaid ? "#047857" : "#5a3ea1";
  ctx.font = "bold 12px system-ui, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(isPaid ? "✓ TOP-UP COMPLETED · REF: PRY-84920" : "AUTO TOP-UP TRIGGERED (+₦50,000)", 64, boxY + 18);

  ctx.fillStyle = "#120c1e";
  ctx.font = "bold 18px system-ui, sans-serif";
  ctx.fillText(isPaid ? "Funds Available for All Services" : "Processing Card / USSD Payment...", 64, boxY + 44);

  ctx.fillStyle = "#70648c";
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillText("0% Fee via Paystack & Monnify Virtual Accounts", 64, boxY + boxH - 24);

  ctx.restore();
}

/**
 * Composite Grid Scene: 3 Columns x 2 Rows (1440x1080)
 */
export function drawSceneGrid(
  ctx: CanvasRenderingContext2D,
  time: number
) {
  const colW = 1440 / 3;
  const rowH = 1080 / 2;

  // Widget 1: OTP
  ctx.save();
  ctx.translate(0, 0);
  drawWidgetOTP(ctx, colW, rowH, time);
  ctx.restore();

  // Widget 2: eSIM
  ctx.save();
  ctx.translate(colW, 0);
  drawWidgetESIM(ctx, colW, rowH, time);
  ctx.restore();

  // Widget 3: Accounts
  ctx.save();
  ctx.translate(colW * 2, 0);
  drawWidgetAccounts(ctx, colW, rowH, time);
  ctx.restore();

  // Widget 4: Proxies
  ctx.save();
  ctx.translate(0, rowH);
  drawWidgetProxies(ctx, colW, rowH, time);
  ctx.restore();

  // Widget 5: Digital Codes
  ctx.save();
  ctx.translate(colW, rowH);
  drawWidgetDigitalCodes(ctx, colW, rowH, time);
  ctx.restore();

  // Widget 6: Wallet
  ctx.save();
  ctx.translate(colW * 2, rowH);
  drawWidgetWallet(ctx, colW, rowH, time);
  ctx.restore();

  // Simulated scripted cursor demonstrating widget actions
  const loopT = time % 30;
  if (loopT < 5) {
    // Demonstrating Widget 1 copy action
    const cx = 380 + Math.sin(loopT * 1.5) * 20;
    const cy = 110 + Math.cos(loopT * 1.5) * 10;
    const isClick = loopT > 3.6 && loopT < 4.4;
    drawCursor(ctx, cx, cy, isClick, isClick ? "Copy Local" : undefined);
  } else if (loopT < 10) {
    // Demonstrating Widget 2 eSIM data slider
    const sliderT = (loopT - 5) / 5;
    const cx = colW + 44 + (colW - 88) * Math.min(1, Math.max(0, (sliderT - 0.2) / 0.6));
    const cy = 147;
    const isDrag = sliderT > 0.2 && sliderT < 0.8;
    drawCursor(ctx, cx, cy, isDrag, isDrag ? "Slide" : undefined);
  } else if (loopT < 15) {
    // Demonstrating Widget 3 Account TOTP
    const cx = colW * 2 + 180;
    const cy = 200;
    drawCursor(ctx, cx, cy, false);
  }
}

/**
 * Main drawScene dispatcher for D3Motion renderAt contract
 */
export function drawScene(
  ctx: CanvasRenderingContext2D,
  seconds: number,
  viewMode: "grid" | 1 | 2 | 3 | 4 | 5 | 6 = "grid"
) {
  if (viewMode === "grid") {
    drawSceneGrid(ctx, seconds);
  } else if (viewMode === 1) {
    drawWidgetOTP(ctx, 1440, 1080, seconds);
  } else if (viewMode === 2) {
    drawWidgetESIM(ctx, 1440, 1080, seconds);
  } else if (viewMode === 3) {
    drawWidgetAccounts(ctx, 1440, 1080, seconds);
  } else if (viewMode === 4) {
    drawWidgetProxies(ctx, 1440, 1080, seconds);
  } else if (viewMode === 5) {
    drawWidgetDigitalCodes(ctx, 1440, 1080, seconds);
  } else if (viewMode === 6) {
    drawWidgetWallet(ctx, 1440, 1080, seconds);
  }
}
