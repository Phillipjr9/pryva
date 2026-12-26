import { Mail, MessageCircle, Shield } from "@/components/icons";

export function LiveHumanSupportCard({
  ticketSubject,
  compact = false,
}: {
  ticketSubject?: string;
  compact?: boolean;
}) {
  const whatsappMessage = encodeURIComponent(
    ticketSubject
      ? `Hello Pryva Support, I need live human assistance with my ticket: "${ticketSubject}".`
      : "Hello Pryva Support, I need live human assistance with my account."
  );
  const whatsappUrl = `https://wa.me/2348000000000?text=${whatsappMessage}`;
  const mailtoUrl = `mailto:support@pryvalogs.com?subject=${encodeURIComponent(
    ticketSubject ? `Support Ticket: ${ticketSubject}` : "Human Support Request"
  )}`;

  return (
    <div
      className={`glass-panel rounded-2xl p-4 shadow-[0_8px_30px_-8px_rgba(16,185,129,0.12)] sm:p-5 ${
        compact ? "p-3.5" : ""
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800 shadow-xs">
            <MessageCircle className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-ink">Direct Live Human Support</h3>
            <p className="text-micro text-ink-3">
              Mon–Sat 8:00 AM – 10:00 PM WAT · Real-time human agents
            </p>
          </div>
        </div>
        <span className="glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-micro font-bold text-emerald-800">
          <span className="h-2 w-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.6)] animate-pulse" />
          Live on WhatsApp
        </span>
      </div>

      <p className="mt-2.5 text-meta text-ink-2 leading-relaxed">
        If you prefer not to wait in the automated queue or need immediate real-time help, you can chat directly with a live human support specialist on WhatsApp or reach our priority support email.
      </p>

      <div className="mt-3.5 flex flex-wrap items-center gap-2.5">
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-xl bg-[#25D366] px-4 py-2.5 text-xs font-bold text-white shadow-xs transition-transform hover:opacity-95 active:scale-95"
        >
          <MessageCircle className="h-4 w-4" />
          <span>Chat on WhatsApp</span>
        </a>

        <a
          href={mailtoUrl}
          className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-3.5 py-2.5 text-xs font-bold text-ink hover:border-lav-300 hover:bg-cream/40"
        >
          <Mail className="h-4 w-4 text-ink-2" />
          <span>Email: support@pryvalogs.com</span>
        </a>
      </div>

      <div className="mt-3 flex items-center gap-1.5 text-micro text-ink-3">
        <Shield className="h-3 w-3 text-lav-600 shrink-0" />
        <span>Never share your passwords, OTP verification codes, or bank PINs with anyone.</span>
      </div>
    </div>
  );
}
