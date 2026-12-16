"use client";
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
        setNotice(`${control.label}: ${pause ? "pause applied" : "pause removed"}.`);
      }
    } catch { setNotice("Could not confirm the change. Reload before trying again."); }
    finally { setSelected(undefined); setPending(false); }
  }
  return <section className="card space-y-4 p-4 sm:p-5">
    <h2 className="text-lg font-semibold">New purchase controls</h2>
    <p className="text-sm text-ink-2">Pausing stops new purchases, including bulk and scheduled runs. Existing orders continue. Removing a pause does not override another switch, missing configuration or stock limits.</p>
    {!state || disabled ? <p role="status" className="text-sm text-amber-900">Read only. A live environment and migration 0049 are required.</p> : null}
    <div className="grid gap-5 lg:grid-cols-2">
      {[false, true].map(source => <div key={String(source)}>
        <h3 className="mb-2 text-sm font-semibold">{source ? "Sources" : "Services"}</h3>
        {controls.filter(item => item.key.startsWith("source:") === source).map(control => {
          const paused = pauses.includes(control.key);
          const affected = control.routes.filter(key => pauses.includes(key)).length;
          const status = !state ? "Unknown" : paused ? "Paused" : affected ? affected === control.routes.length ? "All sources paused" : "Some sources paused" : "No pause";
          return <div key={control.key} className="border-t border-line py-3">
            <div className="flex items-center justify-between gap-3">
              <div><p className="text-sm font-medium">{control.label}</p><span className={`text-meta ${paused || affected ? "text-amber-800" : "text-ink-3"}`}>{status}</span></div>
              <button type="button" className="btn btn-ghost" disabled={disabled || !state || pending} aria-label={`${paused ? "Resume" : "Pause"} ${control.label}`} onClick={() => { setNotice(""); setSelected(control); }}>{paused ? "Resume" : "Pause"}</button>
            </div>
            {selected?.key === control.key && <div className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              {paused ? "Remove this pause for new purchases?" : "Stop new purchases on this route? Existing purchases will still be fulfilled."}
              <div className="mt-2 flex gap-2"><button className="btn btn-primary" disabled={pending} onClick={() => save(control)}>{pending ? "Saving…" : paused ? "Confirm resume" : "Confirm pause"}</button>
                <button className="btn btn-ghost" disabled={pending} onClick={() => setSelected(undefined)}>Cancel</button></div>
            </div>}
          </div>;
        })}
      </div>)}
    </div>
    <p role="status" className="text-sm font-semibold">{notice}</p>
  </section>;
}
