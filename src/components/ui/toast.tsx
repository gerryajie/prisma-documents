'use client';

import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { useT } from '@/i18n/client';
import { cn } from '@/lib/utils';

type Tone = 'success' | 'error' | 'info';
interface ToastItem { id: number; tone: Tone; title: string; description?: string }
interface ToastApi { toast: (t: Omit<ToastItem, 'id'>) => void }

const ToastContext = createContext<ToastApi | null>(null);

/** Lightweight accessible toasts (CRM-D-004): polite live region, auto-dismiss, manual close. */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const t = useT();
  const dismiss = useCallback((id: number) => setItems((all) => all.filter((t) => t.id !== id)), []);
  const toast = useCallback((t: Omit<ToastItem, 'id'>) => {
    const id = Date.now() + Math.random();
    setItems((all) => [...all.slice(-3), { ...t, id }]);
    setTimeout(() => dismiss(id), t.tone === 'error' ? 7000 : 4000);
  }, [dismiss]);
  const api = useMemo(() => ({ toast }), [toast]);
  const icon = { success: CheckCircle2, error: XCircle, info: Info } as const;
  const color = { success: 'text-success', error: 'text-danger', info: 'text-primary' } as const;
  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" role="status" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(24rem,calc(100%-2rem))] flex-col gap-2">
        {items.map((item) => {
          const Icon = icon[item.tone];
          return (
            <div key={item.id} className="pointer-events-auto flex gap-3 rounded-lg border bg-surface p-4 shadow-raised animate-fade-in">
              <Icon className={cn('mt-0.5 size-5 shrink-0', color[item.tone])} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{item.title}</p>
                {item.description && <p className="mt-0.5 text-[13px] text-muted">{item.description}</p>}
              </div>
              <button onClick={() => dismiss(item.id)} className="rounded p-0.5 text-muted hover:text-foreground" aria-label={t('Tutup notifikasi')}><X className="size-4" /></button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
