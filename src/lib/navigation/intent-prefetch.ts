export interface IntentPrefetchHandlers {
  onPointerEnter: () => void;
  onFocus: () => void;
  onPointerDown: () => void;
}

export function createIntentPrefetcher(
  prefetch: (href: string) => void,
  currentHref?: string
): (href: string) => void {
  const prefetchedHrefs = new Set<string>();

  return (href) => {
    if (currentHref && href === currentHref) return;
    if (prefetchedHrefs.has(href)) return;
    prefetchedHrefs.add(href);
    prefetch(href);
  };
}

export function createIntentPrefetchHandlers(
  href: string,
  prefetchOnIntent: (href: string) => void
): IntentPrefetchHandlers {
  const prefetch = () => prefetchOnIntent(href);

  return {
    onPointerEnter: prefetch,
    onFocus: prefetch,
    onPointerDown: prefetch,
  };
}
