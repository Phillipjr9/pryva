import { fieldsFor, type Format } from "@/lib/services/instructions";

/** An explicit order-specific format is required. Preserve the original copy action. */
export function AccountFields({ line, format }: { line: string; format?: Format }) {
  const fields = fieldsFor(line, format);
  if (!fields) return <>{line}</>;
  return <>{fields.map(({ label, value }) => <span key={label} className="block py-1">
    <span className="block font-sans text-micro font-semibold text-ink-3 select-none">{label}</span>
    <span className="whitespace-pre-wrap select-all">{value}</span>
  </span>)}</>;
}
