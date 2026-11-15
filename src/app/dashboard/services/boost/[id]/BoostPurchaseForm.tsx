"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { formatNaira } from "@/lib/services/catalog";

/** Persist the attempt before sending. A reload or lost response must not
 * silently create a second supplier purchase. */
type Listing = {
  id: string;
  name: string;
  tag: string;
  perThousand: number;
  min: number;
  max: number | null;
};

type Receipt = { reference: string; amount: number; quantity: number; link: string; replayed: boolean };

// Linking arbitrary user-supplied URLs could send shoppers to a malicious site.
// Only offer a direct check for these exact, familiar platform hosts. This is
// not provider validation and it does not change which URLs checkout accepts.
const CHECKABLE_HOSTS = new Set([
  "instagram.com", "www.instagram.com", "m.instagram.com",
  "tiktok.com", "www.tiktok.com", "m.tiktok.com",
  "youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be",
  "facebook.com", "www.facebook.com", "m.facebook.com", "fb.watch",
  "x.com", "www.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com",
  "t.me", "telegram.me", "www.telegram.me",
  "open.spotify.com", "spotify.com", "www.spotify.com",
  "discord.com", "www.discord.com", "discord.gg",
  "linkedin.com", "www.linkedin.com", "snapchat.com", "www.snapchat.com",
  "reddit.com", "www.reddit.com", "old.reddit.com", "redd.it",
  "pinterest.com", "www.pinterest.com", "twitch.tv", "www.twitch.tv",
  "threads.net", "www.threads.net", "threads.com", "www.threads.com",
  "soundcloud.com", "www.soundcloud.com", "kick.com", "www.kick.com",
  "whatsapp.com", "www.whatsapp.com", "wa.me", "vk.com", "www.vk.com",
  "tumblr.com", "www.tumblr.com", "quora.com", "www.quora.com",
  "kuaishou.com", "www.kuaishou.com", "bilibili.com", "www.bilibili.com",
  "weibo.com", "www.weibo.com", "vimeo.com", "www.vimeo.com",
  "dailymotion.com", "www.dailymotion.com", "audiomack.com", "www.audiomack.com",
  "deezer.com", "www.deezer.com", "patreon.com", "www.patreon.com",
  "substack.com", "www.substack.com", "kwai.com", "www.kwai.com",
  "likee.video", "www.likee.video", "rumble.com", "www.rumble.com",
  "trovo.live", "www.trovo.live", "bigo.tv", "www.bigo.tv",
  "clubhouse.com", "www.clubhouse.com", "tidal.com", "www.tidal.com",
  "boomplay.com", "www.boomplay.com", "anghami.com", "www.anghami.com",
  "music.apple.com", "music.youtube.com", "nimo.tv", "www.nimo.tv",
  "odysee.com", "www.odysee.com", "tango.me", "www.tango.me",
  "mixcloud.com", "www.mixcloud.com", "shazam.com", "www.shazam.com",
]);

function checkableTarget(value: string): string | null {
  const raw = value.trim();
  if (!raw || raw.length > 500 || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== "https:" || url.username || url.password || url.port || !CHECKABLE_HOSTS.has(url.hostname.toLowerCase())) return null;
    return url.href;
  } catch { return null; }
}

export function BoostPurchaseForm({ listing, walletBalance, userId }: { listing: Listing; walletBalance: number; userId: string }) {
  const router = useRouter();
  const [link, setLink] = useState("");
  const [quantity, setQuantity] = useState<number>(listing.min);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const attempt = useRef<string | null>(null);
  const sending = useRef(false);
  const [review, setReview] = useState<{ reference: string; message: string } | null>(null);
  const storageKey = `pryva.boost.pending.v1.${userId}.${listing.id}`;

  const total = Number.isFinite(quantity) && quantity > 0 ? Math.ceil((listing.perThousand * quantity) / 1_000) : 0;
  const shortfall = Math.max(0, total - walletBalance);
  const checkableLink = checkableTarget(link);
  const quantityValid =
    Number.isSafeInteger(quantity) &&
    quantity >= listing.min &&
    (listing.max === null || quantity <= listing.max);

  async function buy() {
    if (sending.current) return;
    setError(null);
    if (!quantityValid) {
      setError(
        listing.max === null
          ? `Enter at least ${listing.min.toLocaleString("en-NG")} units.`
          : `Enter between ${listing.min.toLocaleString("en-NG")} and ${listing.max.toLocaleString("en-NG")} units.`,
      );
      return;
    }
    if (!link.trim()) {
      setError("Paste the public profile or post link you want boosted.");
      return;
    }
    try {
      const stored = window.localStorage.getItem(storageKey);
      const id = stored || crypto.randomUUID();
      window.localStorage.setItem(storageKey, id);
      if (window.localStorage.getItem(storageKey) !== id) throw new Error("Could not save request");
      attempt.current = id;
    } catch {
      setError("Could not save purchase recovery information. No order was sent.");
      return;
    }
    sending.current = true;
    setPending(true);
    try {
      const response = await fetch("/api/boosts/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemId: listing.id, link, quantity, expectedPriceNgn: total, requestId: attempt.current }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        error?: string;
        replayed?: boolean;
        pending?: boolean;
        message?: string;
        balance?: number;
        order?: { reference: string; amount: number; quantity: number; targetLink: string };
      };
      if (response.ok && data.ok && data.pending && data.order) {
        setReview({ reference: data.order.reference, message: data.message || "This order needs review. Check your wallet and orders before trying again." });
        router.refresh();
        return;
      }
      if (!response.ok || !data.ok || !data.order) throw new Error(data.error || "Could not confirm this order. Check your orders before trying again.");
      try { window.localStorage.removeItem(storageKey); } catch { /* replay remains safer */ }
      attempt.current = null;
      setReceipt({
        reference: data.order.reference,
        amount: data.order.amount,
        quantity: data.order.quantity,
        link: data.order.targetLink,
        replayed: Boolean(data.replayed),
      });
      router.refresh();
    } catch (caught) {
      // The key is kept on failure: if the request did reach the server, the
      // retry replays that order instead of charging a second time.
      setError(caught instanceof Error && caught.message !== "Failed to fetch" && caught.message !== "NetworkError when attempting to fetch resource."
        ? caught.message : "Could not confirm this order. Check your wallet and orders before trying again.");
    } finally {
      setPending(false);
      sending.current = false;
    }
  }

  if (review) return (
    <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-900">
      <p className="font-semibold">Boost order needs review</p>
      <p className="mt-2 text-sm">{review.message} Reference: <strong>{review.reference}</strong>.</p>
      <Link href="/dashboard/orders" className="mt-3 inline-block font-semibold underline">View orders</Link>
    </div>
  );

  if (receipt) {
    return (
      <div className="rounded-[1.5rem] border border-emerald-200 bg-emerald-50/60 p-5">
        <p className="flex items-center gap-2 text-[0.9375rem] font-semibold text-emerald-900">
           Boost started
        </p>
        <p className="mt-1 text-meta text-emerald-900">
          {receipt.quantity.toLocaleString("en-NG")} {listing.tag.toLowerCase()} for{" "}
          <span className="break-all">{receipt.link}</span>. Reference <strong>{receipt.reference}</strong> ·{" "}
          {formatNaira(receipt.amount)}.
        </p>
        {receipt.replayed && (
          <p className="mt-1 text-micro text-emerald-800">That was already placed — this is the same order, not a second charge.</p>
        )}
        <div className="mt-3 flex flex-wrap gap-3">
          <Link href="/dashboard/orders" className="btn btn-primary !px-4 !py-2.5 !text-[0.8125rem]">
            View orders
          </Link>
          <button
            type="button"
            onClick={() => { setReceipt(null); setLink(""); setQuantity(listing.min); }}
            className="btn border border-line bg-white !px-4 !py-2.5 !text-[0.8125rem] text-ink"
          >
            Buy another
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4 rounded-[1.5rem] border border-line bg-[#fffdfa] p-5">
      <div>
        <label htmlFor="boost-link" className="field-label">
          Profile or post link
        </label>
        <input
          id="boost-link"
          type="url"
          inputMode="url"
          value={link}
          onChange={(event) => setLink(event.target.value)}
          placeholder="https://instagram.com/yourprofile"
          className="field"
          autoComplete="off"
        />
        <p className="mt-1 text-meta text-ink-3">Must be public while the boost runs, and https.</p>
        {link.trim() && <div className="mt-3 rounded-xl border border-line bg-white p-3 text-meta text-ink-2">
          <p className="font-semibold text-ink">Check your destination before paying</p>
          <p className="mt-1 break-all">{checkableLink ?? link.trim()}</p>
          {checkableLink ? <p className="mt-2"><a href={checkableLink} target="_blank" rel="noopener noreferrer" className="font-semibold text-lav-700 underline">Open profile or post</a> to check it is the right destination.</p> : <p className="mt-2">A direct check link is not available for this address. Check the destination in the relevant app before paying.</p>}
          <p className="mt-2">Pryva cannot automatically verify the account, post or profile picture. Make sure this is the correct public link for the selected service.</p>
        </div>}
      </div>

      <div>
        <label htmlFor="boost-quantity" className="field-label">
          How many
        </label>
        <input
          id="boost-quantity"
          type="number"
          min={listing.min}
          max={listing.max ?? undefined}
          step={1}
          value={Number.isFinite(quantity) ? quantity : ""}
          onChange={(event) => setQuantity(Number(event.target.value))}
          className="field"
        />
        <p className="mt-1 text-meta text-ink-3">
          {listing.min.toLocaleString("en-NG")}
          {listing.max === null ? "+" : `–${listing.max.toLocaleString("en-NG")}`} units ·{" "}
          {formatNaira(listing.perThousand)} per 1,000
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white px-3.5 py-3">
        <span className="text-meta text-ink-2">Total</span>
        <span className="text-[1rem] font-semibold text-ink">{formatNaira(total)}</span>
      </div>

      {shortfall > 0 && (
        <p className="text-meta text-amber-800">
          You need {formatNaira(shortfall)} more in your wallet.{" "}
          <Link href="/dashboard/wallet" className="font-semibold underline">Top up</Link>
        </p>
      )}

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-meta font-medium text-rose-700">{error}</p>}

      <button
        type="button"
        onClick={buy}
        disabled={pending || !quantityValid || total <= 0 || shortfall > 0}
        className="btn btn-primary w-fit !px-5 !py-2.5 !text-[0.8125rem] disabled:opacity-50"
      >
        {pending ? "Placing order…" : <>Pay {formatNaira(total)} from wallet</>}
      </button>
      <p className="flex items-center gap-1.5 text-micro text-ink-3">
         Charged from your Pryva wallet. If the order outcome is uncertain,
        the order and charge are held for review rather than automatically retried or refunded.
      </p>
    </div>
  );
}
