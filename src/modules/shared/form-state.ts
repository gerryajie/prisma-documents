import 'server-only';
import type { z } from 'zod';
import { getT } from '@/i18n/server';
import type { Translator } from '@/i18n/translate';
import { AppError } from './policy';

export interface FormState { ok?: boolean; error?: string; fieldErrors?: Record<string, string>; values?: Record<string, string> }

/** Non-sensitive submitted values, echoed back because React 19 resets forms after an action (CRM-D-006). */
export function formValues(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === 'string' && !k.startsWith('$ACTION') && !/password/i.test(k)) out[k] = v;
  return out;
}

/** First message per field, translated to the user's language (messages are `msg()` source strings, CRM-D-020). */
export async function issuesToFieldErrors(error: z.ZodError): Promise<Record<string, string>> {
  const t = await getT();
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    // Nested paths (document lines) keep their full key, e.g. `lines.2.quantity`; the parent also gets the first message.
    const key = issue.path.length > 1 ? issue.path.join('.') : String(issue.path[0] ?? 'form');
    fieldErrors[key] ??= t(issue.message);
    if (issue.path.length > 1) fieldErrors[String(issue.path[0])] ??= t(issue.message);
  }
  return fieldErrors;
}

export async function invalid(error: z.ZodError, form?: FormData): Promise<FormState> {
  return { fieldErrors: await issuesToFieldErrors(error), values: form ? formValues(form) : undefined };
}

/** Translates an expected domain error (source text + vars; string vars such as entity names are translated too). */
export function translateError(t: Translator, err: AppError): string {
  const vars = err.vars && Object.fromEntries(Object.entries(err.vars).map(([k, v]) => [k, typeof v === 'string' ? t(v) : v]));
  return t(err.source, vars);
}

/** Maps expected domain errors to a translated user-facing message; anything else is re-thrown (500 + error boundary). */
export async function domainFailure(err: unknown, form?: FormData): Promise<FormState> {
  if (err instanceof AppError) return { error: translateError(await getT(), err), values: form ? formValues(form) : undefined };
  throw err;
}
