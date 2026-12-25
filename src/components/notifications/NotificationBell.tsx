"use client";

import { useEffect, useLayoutEffect, useState, useCallback, useId, useRef } from "react";
import { notificationDestination } from "@/lib/notifications/destination";
import Link from "next/link";

import { Bell } from "@/components/icons";

type Notification = {
  id: string;
  type: string;
  targetId?: string | null;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
};

type Props = {
  initialUnread?: number;
  /** How often to poll for new notifications, in ms. Default 30 seconds. */
  pollInterval?: number;
  /** Additional CSS classes for the bell button. */
  className?: string;
  /**
   * Render the bell alone, with no "Notifications" label.
   *
   * The dashboard header places this beside the balance and the search control,
   * where a wide button does not fit. It used to pass `h-9 w-9 p-0` and hope the
   * label went away; it did not. The button kept its own `px-3 py-2`, so a 36px
   * square ended up holding 24px of horizontal padding plus a 14px icon plus a
   * "Notifications" label — which, because the shared `.btn` rule sets
   * `white-space: normal; overflow-wrap: anywhere`, broke onto one line per
   * character and ran out of the button and over its neighbours.
   *
   * Hiding the label is therefore a decision the component has to make, not
   * something a class on the outside can do: the label and the padding have to
   * go together, and only the owner of both can remove them consistently.
   */
  iconOnly?: boolean;
  /** A compact, text-labelled control and panel for the customer dashboard. */
  textOnly?: boolean;
  /** Show an icon on phones and the text label on desktop. */
  compactOnMobile?: boolean;
  /** Anchor the phone-width popover to the positioned dashboard header. */
  alignToHeader?: boolean;
  /** A history page for this surface, if one exists. */
  viewAllHref?: string;
};

const POLL_DEFAULT = 30_000;

/**
 * A bell icon that polls for unread notifications and shows them in a pop-up.
 *
 * Works for both dashboard customers (via /api/notifications, scoped by session)
 * and admin console operators (same endpoint, scoped to their admin session).
 * Clicking a notification marks it read and dismisses the pop-up item.
 */
export function NotificationBell({ initialUnread, pollInterval = POLL_DEFAULT, className, iconOnly = false, textOnly = false, compactOnMobile = false, alignToHeader = false, viewAllHref }: Props) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(initialUnread ?? 0);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();

  const fetching = useRef(false);
  const badgeRequest = useRef<AbortController | null>(null);
  const fetchNotifications = useCallback(async () => {
    if (fetching.current) return;
    badgeRequest.current?.abort();
    fetching.current = true;
    setLoading(true);
    try {
      const response = await fetch("/api/notifications?limit=20", {
        headers: { "Cache-Control": "no-store" },
      });
      if (!response.ok) return;
      const data = (await response.json()) as {
        notifications?: Notification[];
        unreadCount?: number;
      };
      setNotifications(data.notifications ?? []);
      setUnreadCount(Number(data.unreadCount ?? 0));
    } catch {
      // Silent: the bell stays empty until the next poll.
    } finally {
      fetching.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Polling for external data is a legitimate effect: the server is the
    // source of truth and this component re-syncs on a timer.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (initialUnread === undefined) void fetchNotifications();
    const poll = async () => {
      if (document.hidden || fetching.current || badgeRequest.current) return;
      if (initialUnread === undefined || popoverRef.current) return fetchNotifications();
      const controller = new AbortController();
      badgeRequest.current = controller;
      try {
        const response = await fetch("/api/notifications?view=badge", { signal: controller.signal, cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        if (!controller.signal.aborted && Number.isSafeInteger(data.unreadCount)) setUnreadCount(data.unreadCount);
      } catch {
        // Keep the last known count until the next poll.
      } finally {
        if (badgeRequest.current === controller) badgeRequest.current = null;
      }
    };
    document.addEventListener("visibilitychange", poll);
    pollRef.current = setInterval(poll, pollInterval);
    return () => {
      badgeRequest.current?.abort();
      document.removeEventListener("visibilitychange", poll);
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [fetchNotifications, pollInterval, initialUnread]);

  useLayoutEffect(() => {
    if (!open || !popoverRef.current) return;
    const panel = popoverRef.current;

    function fitPopover() {
      // The header can wrap when the balance is long, so a fixed subtraction
      // from 100vh is not enough. Keep the entire panel above the visible tab
      // bar, while retaining a scrollable list on short landscape screens.
      panel.style.transform = "";
      const top = panel.getBoundingClientRect().top;
      const tabs = alignToHeader ? document.querySelector<HTMLElement>("[data-dashboard-bottom-nav]") : null;
      const tabRect = tabs?.getBoundingClientRect();
      const bottom = tabRect && tabRect.height > 0 ? Math.min(window.innerHeight, tabRect.top) : window.innerHeight;
      const minimum = Math.min(150, Math.max(0, bottom - 16));
      let shift = Math.max(0, top + minimum + 8 - bottom);
      const triggerBottom = triggerRef.current?.getBoundingClientRect().bottom ?? top;
      // If there is room for the header and footer below the bell, do not
      // cover the trigger: it must remain tappable to close the popover.
      if (bottom - triggerBottom - 16 >= 112) {
        shift = Math.min(shift, Math.max(0, top - triggerBottom - 8));
      }
      if (shift) panel.style.transform = `translateY(-${shift}px)`;
      panel.style.maxHeight = `${Math.max(0, Math.min(544, bottom - top + shift - 8))}px`;
    }

    fitPopover();
    window.addEventListener("resize", fitPopover);
    window.addEventListener("scroll", fitPopover, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fitPopover);
    const header = triggerRef.current?.closest<HTMLElement>("[data-dashboard-header]");
    if (header) observer?.observe(header);
    return () => {
      window.removeEventListener("resize", fitPopover);
      window.removeEventListener("scroll", fitPopover);
      observer?.disconnect();
    };
  }, [open, alignToHeader]);

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    }
    function dismissWithEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissWithEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissWithEscape);
    };
  }, [open]);

  const markRead = useCallback(async (id: string) => {
    try {
      const response = await fetch("/api/notifications/mark-read", {
        keepalive: true,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationIds: [id] }),
      });
      if (!response.ok) return;
      setNotifications((current) => current.map((n) => (n.id === id ? { ...n, read: true } : n)));
      setUnreadCount((current) => Math.max(0, current - 1));
    } catch {
      // Silent on failure.
    }
  }, []);

  const markAllRead = useCallback(async () => {
    try {
      await fetch("/api/notifications/mark-read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markAll: true }),
      });
      setNotifications((current) => current.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
      setOpen(false);
    } catch {
      // Silent on failure.
    }
  }, []);

  const toggle = () => {
    if (!open && initialUnread !== undefined) void fetchNotifications();
    setOpen(current => !current);
  };

  return (
    <div ref={rootRef} className={`inline-block ${alignToHeader ? "static sm:relative" : "relative"}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-label={unreadCount > 0 ? `${unreadCount} unread notifications` : "Notifications"}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        className={`inline-flex items-center gap-1.5 rounded-xl border border-line bg-white text-[0.8125rem] font-semibold text-ink-2 hover:border-lav-300 focus:outline-none focus:ring-2 focus:ring-lav-400 ${
          compactOnMobile ? "relative h-10 w-10 shrink-0 justify-center rounded-full !p-0 lg:h-auto lg:min-h-9 lg:w-auto lg:rounded-xl lg:!px-3 lg:!py-1.5"
            : textOnly ? "min-h-9 shrink-0 justify-center px-3 py-1.5"
            : iconOnly ? "h-9 w-9 shrink-0 justify-center !p-0"
            : "px-3 py-2"
        } ${className ?? ""} disabled:opacity-50`}
        disabled={loading}
      >
        {compactOnMobile ? <><Bell className="h-5 w-5 shrink-0 lg:hidden" /><span className="hidden lg:inline">Alerts</span></> : textOnly ? <span>Alerts</span> : <Bell className="h-3.5 w-3.5 shrink-0" />}
        {unreadCount > 0 && (
          /*
           * The count, when it actually fits.
           *
           * This used to be a fixed `h-2 w-2` dot holding "9+" in 10px type, so
           * any count overflowed a 8px circle. It is now sized by its content —
           * a pill — and the whole badge is replaced by a plain dot when there is
           * no room for digits, which is the icon-only case on a phone.
           */
          <span
            className={
              compactOnMobile
                ? "absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-600 lg:static lg:grid lg:h-4 lg:min-w-4 lg:place-items-center lg:px-1 lg:text-[10px] lg:font-bold lg:leading-none lg:text-white"
                : iconOnly && !textOnly
                ? "h-2 w-2 shrink-0 rounded-full bg-rose-600"
                : "grid h-4 min-w-4 shrink-0 place-items-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-none text-white"
            }
            aria-hidden="true"
          >
            {compactOnMobile ? <span className="hidden lg:inline">{unreadCount > 9 ? "9+" : unreadCount}</span> : iconOnly && !textOnly ? null : unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
        {iconOnly || textOnly ? null : <span className="hidden whitespace-nowrap sm:block">Notifications</span>}
      </button>

      {open && (
        <div
          id={popoverId}
          ref={popoverRef}
          role="region"
          aria-label="Notifications"
          className={`dash-fade absolute z-50 mt-2 flex max-h-[min(34rem,calc(100dvh-8rem))] flex-col overflow-hidden rounded-xl border border-line bg-white shadow-xl ${
            alignToHeader
              ? "right-3 top-full w-[min(20rem,calc(100%-1.5rem))] sm:right-0 sm:top-auto sm:w-80"
              : "right-0 w-80 max-w-[calc(100vw-2rem)]"
          }`}
        >
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 border-b border-line px-4 py-1">
            <p className="text-micro font-semibold text-ink">Notifications</p>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="inline-flex min-h-11 items-center text-[0.8125rem] font-medium text-lav-700 underline hover:text-lav-800"
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="min-h-0 max-h-[28rem] overflow-y-auto">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-micro text-ink-3">
                No notifications yet
              </div>
            ) : (
              <div className="divide-y divide-line/50">
                {notifications.map((notification) => (
                  <button
                    key={notification.id}
                    type="button"
                    onClick={() => {
                      const path = notificationDestination(notification);
                      if (!notification.read) void markRead(notification.id);
                      if (path) window.location.assign(path);
                    }}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      notification.read ? "bg-white text-ink-2" : "bg-lav-50/50 text-ink hover:bg-lav-100"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      {!textOnly && <div
                        className={`mt-1 shrink-0 grid h-6 w-6 place-items-center rounded-full ${
                          notification.type === "chat_reply"
                            ? "bg-lav-100 text-lav-600"
                            : notification.type === "new_message"
                              ? "bg-emerald-100 text-emerald-600"
                              : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        <Bell className="h-3 w-3" />
                      </div>}
                      <div className="min-w-0 flex-1">
                        <p className="text-[0.8125rem] font-semibold leading-tight">
                          {notification.title}
                          {!notification.read && (
                            textOnly ? <span className="ml-1.5 text-micro font-semibold text-lav-700">Unread</span>
                              : <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-lav-500" />
                          )}
                        </p>
                        <p className="mt-0.5 text-[0.8125rem] leading-relaxed text-ink-3 line-clamp-2">
                          {notification.message}
                          {notificationDestination(notification) && <span className="ml-1 font-semibold text-lav-700">View →</span>}
                        </p>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {viewAllHref && (
            <div className="shrink-0 border-t border-line/50 px-4 py-1">
              <Link
                href={viewAllHref}
                onClick={() => setOpen(false)}
                className="flex min-h-11 w-full items-center justify-center rounded-lg border border-line bg-white px-3 py-1.5 text-center text-[0.8125rem] font-medium text-ink-2 hover:bg-lav-50"
              >
                View all notifications
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
