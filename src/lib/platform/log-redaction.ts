/** Keep console and outbound alert policies identical. Never serialize a raw
 * exception, request, response, or an object's custom toJSON implementation. */
const privateField = /pass(word)?|secret|token|authoriz|api[-_]?key|cookie|account[-_]?number|card|otp|activation|iccid|bvn|nin|credentials?|accounts$|referenceCode|phone|mobileNumber|email|session|privateKey|pin$|headers|payload|^body$|connectionString|databaseUrl|^query$|^params$|^stack$|^error$/i;

export function logText(text: string) {
  const clean = text.slice(0, 2048).replace(/[\r\n\u0000]/g, " ")
    .replace(/\b(?:https?|postgres(?:ql)?):\/\/\S+|\bBearer\s+\S+|\bLPA:\S+|\b[^\s@]+@[^\s@]+\b/gi, "[redacted]")
    .replace(/\b(password|token|secret|api[-_]?key|otp|authorization)\s*[:=]\s*\S+/gi, "$1=[redacted]");
  return clean.length > 500 ? `${clean.slice(0, 500)}…` : clean;
}

export function redactContext(context?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!context) return undefined;
  let remaining = 100;
  const seen = new WeakSet<object>();
  function visit(value: unknown, depth: number): unknown {
    if (typeof value === "string") return logText(value);
    if (typeof value === "bigint") return value.toString();
    if (typeof value === "function" || value instanceof Error) return "[redacted]";
    if (!value || typeof value !== "object") return value;
    if (value instanceof Date) return value.toISOString();
    if (depth >= 5 || seen.has(value)) return "[omitted]";
    seen.add(value);
    const safe: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(value)) {
      if (--remaining < 0) break;
      const field = Object.getOwnPropertyDescriptor(value, key);
      safe[logText(key)] = privateField.test(key) || !field || !("value" in field) ? "[redacted]" : visit(field.value, depth + 1);
    }
    return Array.isArray(value) ? Object.values(safe) : safe;
  }
  try { return visit(context, 0) as Record<string, unknown>; }
  catch { return { context: "[omitted]" }; }
}
