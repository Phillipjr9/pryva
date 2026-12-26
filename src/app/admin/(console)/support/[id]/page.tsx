import Link from "next/link";
import { notFound } from "next/navigation";

import { requireAdmin } from "@/lib/identity/auth";
import { SupportStatusPill } from "@/components/support/SupportStatusPill";
import { formatCurrency } from "@/lib/platform/format";
import { getSupportContext } from "@/lib/support/support-context";
import { getThread, getTicket } from "@/lib/support/support-tickets";
import { ArrowLeft, Sparkle, Star, User } from "@/components/icons";

import { AdminTicketControls } from "./AdminTicketControls";

export const dynamic = "force-dynamic";

type TraceStep = { kind: string; title: string; detail: string };
type TraceRecord = {
  playbook?: string;
  confidence?: number;
  outcome?: string;
  actions?: Array<{ remedy: string; status: string; note: string }>;
  steps?: TraceStep[];
};

function parseTrace(raw: string | null): TraceRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as TraceRecord;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    // A trace that cannot be parsed is still evidence that one was written; say
    // so rather than pretending the assistant never explained itself.
    return null;
  }
}

/**
 * One ticket, for the operator.
 *
 * The point of this page is the `<details>` block under every assistant reply.
 * An escalated ticket opened cold is twenty minutes of reading; opened with the
 * evidence it used, the options it rejected and the reason it stopped, it is a
 * decision. Nothing here is hidden from the person taking over.
 */
export default async function AdminSupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin("/admin/support");
  const { id } = await params;

  const ticket = await getTicket(id);
  if (!ticket) notFound();

  const messages = await getThread(ticket.id);
  const context = await getSupportContext(ticket.userId, ticket.orderId, messages.filter(message => message.authorRole === "customer").map(message => message.body));
  const stamp = (date: Date) => new Date(date).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });

  return (
    <div>
      <Link href="/admin/support" className="inline-flex items-center gap-1.5 text-meta text-ink-3 hover:text-lav-700">
        <ArrowLeft className="h-3.5 w-3.5" /> Support queue
      </Link>

      {ticket.orderId && <p className="mt-4 text-sm"><Link className="font-semibold text-lav-700 underline" href={`/admin/orders/${ticket.orderId}`}>Review linked order</Link> · Resolving this ticket does not issue a refund or replacement.</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <h1 className="min-w-0 text-[1.4rem] font-semibold text-ink">{ticket.subject}</h1>
        <SupportStatusPill status={ticket.status} />
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-micro font-semibold text-slate-700">
          {ticket.priority}
        </span>
      </div>
      <p className="mt-1 text-meta text-ink-3">
        {ticket.category} · opened{" "}
        {new Date(ticket.createdAt).toLocaleString("en-NG", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
        {ticket.handledBy ? ` · handled by ${ticket.handledBy}` : ""}
        {ticket.assistantConfidence !== null ? ` · assistant ${ticket.assistantConfidence}% confident` : ""}
      </p>

      {ticket.rating ? (
        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-ink">Customer satisfaction review:</span>
            <div className="flex items-center gap-0.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  className={`h-4 w-4 ${star <= (ticket.rating ?? 0) ? "text-amber-500" : "text-zinc-300"}`}
                />
              ))}
            </div>
            <span className="text-xs font-bold text-amber-900">{ticket.rating} / 5 stars</span>
            {ticket.transcriptSentAt ? (
              <span className="text-micro text-ink-3">
                · Transcript sent {new Date(ticket.transcriptSentAt).toLocaleDateString()}
              </span>
            ) : null}
          </div>
          {ticket.feedback ? (
            <p className="mt-2 text-sm italic text-ink-2 bg-white/90 p-2.5 rounded-xl border border-amber-200/60">
              “{ticket.feedback}”
            </p>
          ) : null}
        </div>
      ) : ticket.transcriptSentAt ? (
        <div className="mt-4 rounded-2xl border border-line bg-white p-3 text-micro text-ink-3">
          Chat transcript emailed to customer on {new Date(ticket.transcriptSentAt).toLocaleString()}
        </div>
      ) : null}

      <section aria-label="Customer and recent activity" className="mt-4 rounded-2xl border border-line bg-white p-4">
        <h2 className="text-sm font-semibold text-ink">Customer and recent activity</h2>
        {context.account ? <p className="mt-1 break-words text-sm text-ink-2">{context.account.name} · {context.account.email} · <Link className="font-semibold text-lav-700 underline" href={`/admin/users/${context.account.id}`}>View customer</Link></p> : <p className="mt-1 text-sm text-ink-2">Customer details unavailable.</p>}
        <p className="mt-2 text-meta text-ink-3">Live recent records, not a confirmed match. Check the conversation before acting. Times are Lagos time; older records are available on the customer page.</p>
        {context.linkedOrder && <div className="mt-3 rounded-xl bg-lav-50 p-3 text-sm"><strong>Order linked to this ticket: </strong><Link className="font-semibold text-lav-700 underline" href={`/admin/orders/${context.linkedOrder.id}`}>{context.linkedOrder.reference}</Link> · {context.linkedOrder.productName} · {context.linkedOrder.status} · {formatCurrency(context.linkedOrder.amount)} · {stamp(context.linkedOrder.createdAt)}</div>}
        {context.mentionedOrders.length > 0 && <div className="mt-3 rounded-xl bg-cream p-3 text-sm"><p className="font-semibold">Orders mentioned by the customer</p>{context.mentionedOrders.map(order => <p key={order.id} className="mt-1 break-words"><Link className="font-semibold text-lav-700 underline" href={`/admin/orders/${order.id}`}>{order.reference}</Link> · {order.productName} · {order.status} · {formatCurrency(order.amount)} · {stamp(order.createdAt)}</p>)}</div>}
        <div className="mt-3 grid gap-4 lg:grid-cols-3">
          <div><h3 className="text-sm font-semibold text-ink">Recent orders</h3>{context.recentOrders.length ? <ul className="mt-1 space-y-2">{context.recentOrders.map(order => <li key={order.id} className="break-words text-meta text-ink-2"><Link className="font-semibold text-lav-700 underline" href={`/admin/orders/${order.id}`}>{order.reference}</Link> · {order.productName} ({order.service}) · {order.status} · {formatCurrency(order.amount)} · {stamp(order.createdAt)}</li>)}</ul> : <p className="text-meta text-ink-3">No recent orders.</p>}</div>
          <div><h3 className="text-sm font-semibold text-ink">Recent deposits</h3>{context.topUps.length ? <ul className="mt-1 space-y-2">{context.topUps.map(row => <li key={row.reference} className="break-words text-meta text-ink-2">{row.reference} · {row.status} · {formatCurrency(row.amount)} · {stamp(row.createdAt)}</li>)}</ul> : <p className="text-meta text-ink-3">No recent deposits.</p>}</div>
          <div><h3 className="text-sm font-semibold text-ink">Recent withdrawals</h3>{context.withdrawals.length ? <ul className="mt-1 space-y-2">{context.withdrawals.map(row => <li key={row.reference} className="break-words text-meta text-ink-2">{row.reference} · {row.status} · {formatCurrency(row.amount)} · {stamp(row.createdAt)}</li>)}</ul> : <p className="text-meta text-ink-3">No recent withdrawals.</p>}</div>
        </div>
      </section>

      <div className="mt-4 grid gap-2.5">
        {messages.map((message) => {
          const trace = message.authorRole === "assistant" ? parseTrace(message.trace) : null;
          return (
            <div
              key={message.id}
              className={
                message.authorRole === "customer"
                  ? "rounded-2xl border border-line bg-white px-4 py-3"
                  : message.authorRole === "assistant"
                    ? "rounded-2xl border border-lav-200 bg-lav-50/50 px-4 py-3"
                    : "rounded-2xl border border-line bg-[#fffdfa] px-4 py-3"
              }
            >
              <div className="flex flex-wrap items-center gap-1.5">
                {message.authorRole === "assistant" ? (
                  <>
                    <Sparkle className="h-3.5 w-3.5 text-lav-700" />
                    <span className="text-micro font-semibold text-lav-800">PryvaLogs assistant</span>
                  </>
                ) : message.authorRole === "admin" ? (
                  <>
                    <User className="h-3.5 w-3.5 text-ink-2" />
                    <span className="text-micro font-semibold text-ink">Support team</span>
                  </>
                ) : (
                  <span className="text-micro font-semibold text-ink-2">Customer</span>
                )}
                <span className="text-micro text-ink-3">
                  {new Date(message.createdAt).toLocaleString("en-NG", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>

              <div className="mt-1.5 whitespace-pre-line text-[0.875rem] leading-relaxed text-ink-2">{message.body}</div>

              {message.authorRole === "assistant" ? (
                <details className="mt-2.5 rounded-xl border border-lav-200 bg-white/70 px-3 py-2">
                  <summary className="cursor-pointer text-micro font-semibold text-lav-800">
                    How it decided this
                    {trace?.confidence !== undefined ? ` · ${trace.confidence}% · ${trace.playbook ?? "unknown"}` : ""}
                  </summary>
                  {trace ? (
                    <div className="mt-2 grid gap-2">
                      {(trace.steps ?? []).map((step, index) => (
                        <div key={`${step.kind}-${index}`}>
                          <p className="text-micro font-semibold uppercase tracking-wide text-ink-3">
                            {step.kind} · {step.title}
                          </p>
                          <p className="whitespace-pre-line text-meta leading-relaxed text-ink-2">{step.detail}</p>
                        </div>
                      ))}
                      {trace.actions && trace.actions.length > 0 ? (
                        <div>
                          <p className="text-micro font-semibold uppercase tracking-wide text-ink-3">Actions</p>
                          {trace.actions.map((action, index) => (
                            <p key={`${action.remedy}-${index}`} className="text-meta text-ink-2">
                              {action.remedy} — {action.status}: {action.note}
                            </p>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <p className="mt-2 text-meta text-ink-3">No readable trace was stored for this reply.</p>
                  )}
                </details>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="mt-4">
        <AdminTicketControls ticketId={ticket.id} status={ticket.status} priority={ticket.priority} />
      </div>
    </div>
  );
}
