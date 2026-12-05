'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useToast } from './toast';

/**
 * Shows a toast for a `?flag=1` set by a server-action redirect, then removes the flag from the URL with
 * `history.replaceState` (Next.js keeps `useSearchParams` in sync). Unlike `router.replace` this does not re-render
 * the page through the loading boundary, so a form the user already started filling keeps its state, and the hash
 * (e.g. `#penerimaan`) is kept.
 */
export function Flash({ messages }: { messages: Record<string, string> }) {
  const params = useSearchParams();
  const { toast } = useToast();
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) return;
    const key = Object.keys(messages).find((k) => params.get(k));
    if (!key) return;
    shown.current = true;
    toast({ tone: 'success', title: messages[key]! });
    const url = new URL(window.location.href); url.searchParams.delete(key);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [params, messages, toast]);
  return null;
}
