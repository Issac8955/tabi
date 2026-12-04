function normalizeOrigin(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }

  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed.replace(/\/+$/, "");
  }

  return `https://${trimmed.replace(/\/+$/, "")}`;
}

export function resolveAuthBaseURL(
  env: Record<string, string | undefined> = process.env,
): string {
  if (env.VERCEL_ENV === "preview" && env.VERCEL_URL) {
    const previewOrigin = normalizeOrigin(env.VERCEL_URL);
    if (previewOrigin) {
      return previewOrigin;
    }
  }

  return (
    normalizeOrigin(env.BETTER_AUTH_URL) ??
    normalizeOrigin(env.NEXT_PUBLIC_APP_URL) ??
    normalizeOrigin(env.VERCEL_URL) ??
    "http://localhost:3000"
  );
}

export function resolveTrustedOrigins(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const origins = new Set<string>();

  const candidates = [
    resolveAuthBaseURL(env),
    normalizeOrigin(env.BETTER_AUTH_URL),
    normalizeOrigin(env.NEXT_PUBLIC_APP_URL),
    normalizeOrigin(env.VERCEL_URL),
    normalizeOrigin(env.VERCEL_BRANCH_URL),
  ];

  for (const origin of candidates) {
    if (origin) {
      origins.add(origin);
    }
  }

  return Array.from(origins);
}
