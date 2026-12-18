"use client";
import { published, visibilitySwitch } from "@/lib/services/visibility";

import { useState } from "react";

type State = { paused: string[]; revision: string };
type Control = { key: string; label: string; routes: string[] };
export function SalesPanel({ initial, controls, disabled }: { initial: State | null; controls: Control[]; disabled: boolean }) {
  const [state, setState] = useState(initial);
  const [selected, setSelected] = useState<Control>();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const pauses = state?.paused ?? [];
  async function save(control: Control) {
    if (!state || pending || disabled) return;
    setPending(true);
    const pause = !pauses.includes(control.key);
    try {
      const response = await fetch("/api/admin/integrations/sales", { method: "POST", redirect: "error",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: control.key, pause, revision: state.revision }) });
      const data = await response.json();
      if (!response.ok) setNotice(data.error ?? "Unable to update. Reload to verify.");
      else {
        setState(data);
        setNotice(visibilitySwitch(control.key) ? `${control.label}: ${published(control.key, pause) ? "visible" : "hidden"}.` : `${control.label}: ${pause ? "pause applied" : "pause removed"}.`);
      }
    } catch { setNotice("Could not confirm the change. Reload before trying again."); }
    finally { setSelected(undefined); setPending(false); }
  }
  return <section className="card space-y-4 p-4 sm:p-5">
    <h2 className="text-lg font-semibold">Storefront visibility</h2>
    <p className="text-sm text-ink-2">Show or hide services. SMS verification also controls single-use offers in the number shop. Showing a service does not override purchase pauses or enable checkout. Existing orders remain accessible. Hiding scheduled orders stops new runs; showing them again allows due schedules to run.</p>
    <div className="grid gap-x-6 sm:grid-cols-2">{controls.filter(c => visibilitySwitch(c.key)).map(c => {
      const shown = published(c.key, pauses.includes(c.key));
      const verb = shown ? "Hide" : "Show";
      return <div className="border-t border-line py-3" key={c.key}>
        <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-medium">{c.label}</p><span className={shown ? "text-meta text-emerald-700" : "text-meta text-ink-3"}>{!state ? "Unknown" : shown ? "Visible" : "Hidden"}</span></div>
        <button type="button" className="btn btn-ghost" disabled={!state || disabled || pending} aria-label={`${verb} ${c.label}`} onClick={() => { setSelected(c); setNotice(""); }}>{verb}</button></div>
        {selected?.key === c.key && <div className="mt-2 flex gap-2"><button type="button" className="btn btn-primary" disabled={pending} onClick={() => save(c)}>Confirm {verb.toLowerCase()}</button><button type="button" disabled={pending} onClick={() => setSelected(undefined)}>Cancel</button></div>}
      </div>;
    })}</div>
    <p role="status" className="text-sm font-semibold">{notice}</p>
    <div id="emergency" className="scroll-mt-24 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <h2 className="font-semibold">Emergency controls</h2>
      Use the first two service switches below to pause new orders or registrations independently. Existing sign-ins, in-flight orders, wallet funding and refunds continue. Resuming does not clear individual pauses.
      {pauses.includes("emergency:orders") && <p className="font-semibold">All new service orders paused</p>}
      {pauses.includes("emergency:signup") && <p className="font-semibold">New registrations paused</p>}
    </div>
    <h2 className="text-lg font-semibold">New purchase controls</h2>
    <p className="text-sm text-ink-2">Pausing stops new purchases, including bulk and scheduled runs. Existing orders continue. Removing a pause does not override another switch, missing configuration or stock limits.</p>
    {!state || disabled ? <p role="status" className="text-sm text-amber-900">Read only. A live environment and migration 0049 are required.</p> : null}
    <div className="grid gap-5 lg:grid-cols-2">
      {[false, true].map(source => <div key={String(source)}>
        <h3 className="mb-2 text-sm font-semibold">{source ? "Sources" : "Services"}</h3>
        {controls.filter(item => !visibilitySwitch(item.key) && item.key.startsWith("source:") === source).map(control => {
          const paused = pauses.includes(control.key);
          const affected = control.routes.filter(key => pauses.includes(key)).length;
          const status = !state ? "Unknown" : !source && !control.key.startsWith("emergency:") && pauses.includes("emergency:orders") ? "Emergency pause" : paused ? "Paused" : affected ? affected === control.routes.length ? "All sources paused" : "Some sources paused" : "No pause";
          return <div key={control.key} className="border-t border-line py-3">
            <div className="flex items-center justify-between gap-3">
              <div><p className="text-sm font-medium">{control.label}</p><span className={`text-meta ${paused || affected ? "text-amber-800" : "text-ink-3"}`}>{status}</span></div>
              <button type="button" className="btn btn-ghost" disabled={disabled || !state || pending} aria-label={`${paused ? "Resume" : "Pause"} ${control.label}`} onClick={() => { setNotice(""); setSelected(control); }}>{paused ? "Resume" : "Pause"}</button>
            </div>
            {selected?.key === control.key && <div className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              {control.key === "emergency:signup" ? (paused ? "Resume registrations?" : "Pause new registrations? Existing customers can still sign in.") : paused ? "Remove this pause for new purchases?" : "Stop new purchases on this route? Existing purchases will still be fulfilled."}
              <div className="mt-2 flex gap-2"><button className="btn btn-primary" disabled={pending} onClick={() => save(control)}>{pending ? "Saving…" : paused ? "Confirm resume" : "Confirm pause"}</button>
                <button className="btn btn-ghost" disabled={pending} onClick={() => setSelected(undefined)}>Cancel</button></div>
            </div>}
          </div>;
        })}
      </div>)}
    </div>
  </section>;
}
