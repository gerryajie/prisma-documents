'use client';

import { forwardRef, useId, useState } from 'react';
import { ChevronDown, Eye, EyeOff } from 'lucide-react';
import { useT } from '@/i18n/client';
import { cn } from '@/lib/utils';

const control = 'w-full rounded-md border bg-surface px-3 text-sm text-foreground shadow-sm transition-colors placeholder:text-muted/70 hover:border-muted/40 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-danger aria-[invalid=true]:ring-danger/15';

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => <input ref={ref} className={cn(control, 'h-9', className)} {...props} />,
);
Input.displayName = 'Input';

/** Password field with a show/hide button ("intip password"); the value is submitted with the form as usual. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>>(
  ({ className, ...props }, ref) => {
    const t = useT();
    const [show, setShow] = useState(false);
    return (
      <span className="relative block">
        <input ref={ref} type={show ? 'text' : 'password'} className={cn(control, 'h-9 pr-10', className)} {...props} />
        <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? t('Sembunyikan password') : t('Tampilkan password')} aria-pressed={show}
          title={show ? t('Sembunyikan password') : t('Tampilkan password')}
          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-md text-muted transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primary/15">
          {show ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
        </button>
      </span>
    );
  },
);
PasswordInput.displayName = 'PasswordInput';

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => <textarea ref={ref} className={cn(control, 'min-h-24 py-2 leading-relaxed', className)} {...props} />,
);
Textarea.displayName = 'Textarea';

/** Native select (CRM-D-004): accessible on every device, styled to match the design system. */
export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, children, ...props }, ref) => (
    <span className="relative block">
      <select ref={ref} className={cn(control, 'h-9 appearance-none pr-9', className)} {...props}>{children}</select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
    </span>
  ),
);
Select.displayName = 'Select';

/** Form-level error banner (domain errors from server actions). */
export function FormAlert({ message }: { message?: string }) {
  if (!message) return null;
  return <p role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">{message}</p>;
}

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn('text-[13px] font-medium text-foreground', className)} {...props} />;
}

/** Label + control + hint/error wiring with correct aria attributes. */
export function Field({ label, hint, error, required, children, className }: {
  label: string; hint?: string; error?: string; required?: boolean; className?: string;
  children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string; required?: boolean }) => React.ReactNode;
}) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={id}>{label}{required && <span className="ml-0.5 text-danger" aria-hidden="true">*</span>}</Label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy, required })}
      {error ? <p id={`${id}-error`} className="text-xs text-danger">{error}</p>
        : hint ? <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}
