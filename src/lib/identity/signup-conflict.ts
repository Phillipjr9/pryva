// Drizzle wraps the underlying PostgreSQL error. Do not expose database details.
export function gmailSignupConflict(error: unknown): boolean {
  for (let depth = 0; depth < 4 && error && typeof error === "object"; depth++) {
    const dbError = error as { code?: string; constraint?: string; constraint_name?: string; cause?: unknown };
    if (dbError.code === "23505" && (dbError.constraint ?? dbError.constraint_name) === "gmail_signup_conflict") return true;
    error = dbError.cause;
  }
  return false;
}
