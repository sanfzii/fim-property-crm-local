import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createIntentPrefetchHandlers,
  createIntentPrefetcher,
} from './intent-prefetch';

test('prefetches each route only once across repeated intent events', () => {
  const prefetchedRoutes: string[] = [];
  const prefetchOnIntent = createIntentPrefetcher((href) => {
    prefetchedRoutes.push(href);
  });

  prefetchOnIntent('/leads');
  prefetchOnIntent('/leads');
  prefetchOnIntent('/catalog');

  assert.deepEqual(prefetchedRoutes, ['/leads', '/catalog']);
});

test('does not prefetch the route that is already active', () => {
  const prefetchedRoutes: string[] = [];
  const prefetchOnIntent = createIntentPrefetcher(
    (href) => {
      prefetchedRoutes.push(href);
    },
    '/leads'
  );

  prefetchOnIntent('/leads');
  prefetchOnIntent('/catalog');

  assert.deepEqual(prefetchedRoutes, ['/catalog']);
});

test('deduplicates intent handlers from multiple shell navigation surfaces', () => {
  const prefetchedRoutes: string[] = [];
  const sharedPrefetcher = createIntentPrefetcher((href) => {
    prefetchedRoutes.push(href);
  });
  const sidebarHandlers = createIntentPrefetchHandlers(
    '/notifications',
    sharedPrefetcher
  );
  const topbarHandlers = createIntentPrefetchHandlers(
    '/notifications',
    sharedPrefetcher
  );

  sidebarHandlers.onPointerEnter();
  topbarHandlers.onFocus();

  assert.deepEqual(prefetchedRoutes, ['/notifications']);
});

test('exposes prefetch handlers for hover, focus, and pointer down intents', () => {
  const prefetchedRoutes: string[] = [];
  const handlers = createIntentPrefetchHandlers('/leads', (href) => {
    prefetchedRoutes.push(href);
  });

  handlers.onPointerEnter();
  handlers.onFocus();
  handlers.onPointerDown();

  assert.deepEqual(prefetchedRoutes, ['/leads', '/leads', '/leads']);
});
