"use client";

import { useState } from "react";
import { UsageGuide } from "@/components/purchase/UsageGuide";
import { guides, type GuideKey } from "@/lib/services/default-instructions";
import { helpLinks, layouts, type Format, type Instructions } from "@/lib/services/instructions";

type Target = { kind: GuideKey; channel: string; product: string };
export type Rule = Target & { revision: string; content: Instructions };
const empty: Target = { kind: "accounts", channel: "", product: "" };
const same = (a: Target, b: Target) => a.kind === b.kind && a.product === b.product && a.channel === b.channel;
const field = "field mt-1 block w-full font-normal";

export function InstructionEditor({ initial, channels, disabled, products = [] }: { products?: Target[]; initial: Rule[]; channels: string[]; disabled: boolean }) {
  const [rules, setRules] = useState(initial);
  const [target, setTarget] = useState(empty);
  const [product, setProduct] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const saved = rules.find(rule => same(rule, target));
  function select({ kind, channel, product }: Target) {
    setTarget({ kind, channel, product }); setProduct(product); setMessage("");
  }
  async function save(content: Instructions | null) {
    if (!content && !window.confirm("Remove this override and use the next matching guide?")) return;
    setBusy(true);
    try {
      const response = await fetch("/api/admin/instructions", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...target, content, action: content ? "publish" : "remove", revision: saved?.revision ?? null }) });
      const data = await response.json();
      setMessage(data.message ?? data.error ?? "Could not save instructions.");
      if (response.ok) {
        const rest = rules.filter(rule => !same(rule, target));
        setRules(content ? [{ ...target, content, revision: data.revision }, ...rest] : rest);
      }
    } catch { setMessage("Could not confirm the change. Reload to check before retrying."); }
    finally { setBusy(false); }
  }
  return <fieldset disabled={busy} className="min-w-0 space-y-4 text-sm">
    <div className="grid gap-4 rounded-2xl border border-line bg-white p-5 sm:grid-cols-2">
      {products.length > 0 && <label className="sm:col-span-2">Recent purchases · product shortcuts
        <select className={field} value="" onChange={e => { if (e.target.value) select(products[Number(e.target.value)]); }}>
          <option value="">Choose a recently ordered product</option>
          {products.map((item, index) => <option key={index} value={index}>{item.kind} · {item.product}</option>)}
        </select>
      </label>}
      <label>Published overrides ({rules.length})<select className={field} value={saved?.revision ?? ""} onChange={e => select(rules.find(rule => rule.revision === e.target.value) ?? empty)}>
        <option value="">Select a saved rule</option>
        {rules.map(rule => <option key={rule.revision} value={rule.revision}>{rule.kind} · {rule.channel || "All sources"} · {rule.product || "All products"}</option>)}
      </select></label>
      <label>Service<select className={field} value={target.kind} onChange={e => select({ ...empty, kind: e.target.value as GuideKey })}>
        {Object.entries(guides).map(([key, guide]) => <option key={key} value={key}>{guide.title}</option>)}
      </select></label>
      {target.kind !== "wallet" && <>
        <label>Source<select className={field} value={target.channel} onChange={e => select({ ...target, channel: e.target.value })}>
          <option value="">All sources</option>
          {channels.filter(key => target.kind === "accounts" ? ["accounts", "manual", "p1", "p2", "p3"].includes(key) : !/^p\d$/.test(key)).map(key => <option key={key}>{key}</option>)}
        </select></label>
        <label>Product slug or digital quote product ID (optional)<div className="flex gap-2"><input className={field} maxLength={80} value={product} placeholder="All products" onChange={e => setProduct(e.target.value)} />
          <button type="button" className="btn btn-ghost" onClick={() => select({ ...target, product: product.trim() })}>Load</button></div></label>
        <p className="text-meta text-ink-3 sm:col-span-2">Load an exact product ID before editing. Account sources p1, p2 and p3 match the listing prefix. Changing the selection resets unsaved edits.</p>
      </>}
    </div>
    <p role="status" className="font-semibold">{message}</p>
    {product !== target.product ? <p>Choose Load to edit this product.</p> : <Draft key={JSON.stringify([target, saved?.revision])} target={target} saved={saved} disabled={disabled} save={save} />}
  </fieldset>;
}

function Draft({ target, saved, disabled, save }: { target: Target; saved?: Rule; disabled: boolean; save: (content: Instructions | null) => void }) {
  const base = saved?.content ?? guides[target.kind];
  const [title, setTitle] = useState<string>(base.title);
  const [text, setText] = useState(base.steps.join("\n"));
  const [link, setLink] = useState(saved?.content.link ?? "");
  const [layout, setLayout] = useState(saved?.content.format?.layout ?? "");
  const [separator, setSeparator] = useState<Format["separator"]>(saved?.content.format?.separator ?? ":");
  const steps = text.split("\n").map(step => step.trim()).filter(Boolean);
  const content: Instructions = { title, steps, link: link as Instructions["link"] || undefined,
    format: layout ? { layout: layout as Format["layout"], separator } : undefined };
  return <div className="grid items-start gap-5 xl:grid-cols-2">
    <div className="space-y-4 rounded-2xl border border-line bg-white p-5">
      <h2 className="font-semibold">{saved ? "Editing override" : "New override"} · {target.product || target.channel || "Service default"}</h2>
      <label className="block">Heading<input className={field} maxLength={90} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label className="block">Instructions · one step per line<textarea className={field} rows={10} value={text} onChange={e => setText(e.target.value)} /></label>
      <p className="text-meta text-ink-3">1–10 steps, up to 420 characters each. Never include personal details, credentials, source names or URLs.</p>
      <label className="block">Approved help link<select className={field} value={link} onChange={e => setLink(e.target.value)}><option value="">None</option>{Object.entries(helpLinks).map(([key, [name]]) => <option key={key} value={key}>{name}</option>)}</select></label>
      {target.kind === "accounts" && <>
        <label className="block">Verified field order<select className={field} value={layout} onChange={e => setLayout(e.target.value)}><option value="">Keep original lines</option>{Object.entries(layouts).map(([key, labels]) => <option key={key} value={key}>{labels.join(" → ")}</option>)}</select></label>
        {layout && <label className="block">Separator<select className={field} value={separator} onChange={e => setSeparator(e.target.value as Format["separator"])}>{[":", "|", ";"].map(value => <option key={value}>{value}</option>)}</select></label>}
      </>}
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-primary" disabled={disabled || !title.trim() || !steps.length || steps.length > 10 || steps.some(step => step.length > 420)} onClick={() => save(content)}>Publish instructions</button>
        {saved && <button className="btn btn-ghost" disabled={disabled} onClick={() => save(null)}>Remove override</button>}
      </div>
    </div>
    <div className="space-y-3"><h2 className="font-semibold">Customer preview</h2>
      {content.format && <p>Example format: {layouts[content.format.layout].join(separator)}</p>}
      <UsageGuide kind={target.kind} custom={content} />
    </div>
  </div>;
}
