import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '@/i18n/translate';
import { emailConfigured, renderEmail, sendEmail } from '@/lib/email';
import { APP_NAME, emailTempPassword, tempPasswordEmail } from '@/modules/users/email';

/** Temporary passwords by email (Resend); off without RESEND_API_KEY and EMAIL_FROM. */
const t = createTranslator('id', {});
const fetchMock = vi.fn();
const mail = (kind: 'created' | 'reset' = 'created') => ({ to: 'rina@example.test', name: 'Rina <QA>', password: 'Abc234xyzKLM', kind, origin: 'https://app.example.test/' });

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockResolvedValue(new Response('{"id":"email_1"}', { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.RESEND_API_KEY; delete process.env.EMAIL_FROM; delete process.env.POLPO_API_TOKEN; });

describe('temporary password email', () => {
  it('is off without the key and sender', async () => {
    expect(emailConfigured()).toBe(false);
    expect(await emailTempPassword(t, mail())).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the password and a sign-in link through Resend', async () => {
    process.env.RESEND_API_KEY = 're_test'; process.env.EMAIL_FROM = 'App <no-reply@example.test>';
    expect(await emailTempPassword(t, mail())).toBe('rina@example.test');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.headers.authorization).toBe('Bearer re_test');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ from: 'App <no-reply@example.test>', to: ['rina@example.test'], subject: `Akun ${APP_NAME} Anda` });
    expect(body.text).toContain('Password sementara: Abc234xyzKLM');
    expect(body.text).toContain('https://app.example.test/login');
    expect(body.html).toContain('Rina &lt;QA&gt;');
    expect(body.html).not.toContain('Rina <QA>');
  });

  it('a refused send returns null so the screen keeps the password', async () => {
    process.env.RESEND_API_KEY = 're_test'; process.env.EMAIL_FROM = 'App <no-reply@example.test>';
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(new Response('{"message":"domain not verified"}', { status: 403 }));
    expect(await emailTempPassword(t, mail('reset'))).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error('network down'));
    expect(await sendEmail(tempPasswordEmail(t, mail()))).toBe(false);
    quiet.mockRestore();
  });

  it('Polpo Mail: token as bearer, not kept in Sent; status partial counts as failed', async () => {
    process.env.POLPO_API_TOKEN = 'pm_test';
    fetchMock.mockResolvedValueOnce(new Response('{"message_id":"<1@x>","status":"sent","recipients":1}', { status: 202 }));
    expect(await emailTempPassword(t, mail())).toBe('rina@example.test');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://polpomail.com/api/v1/messages/send');
    expect(init.headers.authorization).toBe('Bearer pm_test');
    expect(JSON.parse(init.body)).toMatchObject({ to: ['rina@example.test'], save_sent: false });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(new Response('{"message_id":"<2@x>","status":"partial","errors":["rina@example.test"]}', { status: 202 }));
    expect(await emailTempPassword(t, mail())).toBeNull();
    quiet.mockRestore();
  });

  it('reset wording differs from a new account', () => {
    expect(tempPasswordEmail(t, mail('reset')).subject).toBe(`Password sementara ${APP_NAME} Anda`);
    expect(renderEmail(tempPasswordEmail(t, mail('reset'))).text).toContain('Admin telah mereset password');
  });
});
