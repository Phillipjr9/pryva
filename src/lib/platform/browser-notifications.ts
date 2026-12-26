/**
 * Client-side browser and audio notification utilities for live deliveries.
 * Synthesizes soft, clean Web Audio tones so no external audio files are needed.
 */

/** Play a subtle, pleasant chime when an OTP code arrives or an order completes */
export function playDeliveryChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    
    // Play a dual-tone ascending chime (C5 -> E5 -> G5)
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, index) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime + index * 0.1);
      
      gain.gain.setValueAtTime(0.01, ctx.currentTime + index * 0.1);
      gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + index * 0.1 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + index * 0.1 + 0.25);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      
      osc.start(ctx.currentTime + index * 0.1);
      osc.stop(ctx.currentTime + index * 0.1 + 0.3);
    });
  } catch {
    // AudioContext blocked or not supported; silent fallback
  }
}

/** Request browser notification permission */
export async function requestNotificationPermission(): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  try {
    const result = await Notification.requestPermission();
    return result === "granted";
  } catch {
    return false;
  }
}

/** Send a system notification if the page is hidden or in the background */
export function notifyOrderDelivery(options: {
  title: string;
  body: string;
  tag?: string;
}) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;

  try {
    const notification = new Notification(options.title, {
      body: options.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: options.tag ?? "pryva-delivery",
      silent: false,
    });

    notification.onclick = () => {
      window.focus();
      notification.close();
    };
  } catch {
    // Notification creation failed; ignore
  }
}
