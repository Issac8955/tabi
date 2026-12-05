export interface NavigationProgressDecisionInput {
  href: string;
  currentHref: string;
  target?: string | null;
  hasDownload?: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
}

/**
 * Determines whether clicking an anchor element should trigger the top
 * route-transition progress bar. Pure helper with zero `next/*` dependencies.
 */
export function shouldStartNavigationProgress({
  href,
  currentHref,
  target,
  hasDownload = false,
  button,
  metaKey,
  ctrlKey,
  shiftKey,
  altKey,
  defaultPrevented,
}: NavigationProgressDecisionInput): boolean {
  if (defaultPrevented) {
    return false;
  }

  if (button !== 0) {
    return false;
  }

  if (metaKey || ctrlKey || shiftKey || altKey) {
    return false;
  }

  if (hasDownload) {
    return false;
  }

  const normalizedTarget = target?.trim().toLowerCase() ?? "";
  if (normalizedTarget && normalizedTarget !== "_self") {
    return false;
  }

  const trimmedHref = href.trim();
  if (!trimmedHref || trimmedHref.startsWith("#")) {
    return false;
  }

  let currentUrl: URL;
  let targetUrl: URL;
  try {
    currentUrl = new URL(currentHref);
    targetUrl = new URL(trimmedHref, currentUrl);
  } catch {
    return false;
  }

  if (targetUrl.origin !== currentUrl.origin) {
    return false;
  }

  if (targetUrl.pathname.startsWith("/api/")) {
    return false;
  }

  if (
    targetUrl.pathname === currentUrl.pathname &&
    targetUrl.search === currentUrl.search
  ) {
    return false;
  }

  return true;
}
