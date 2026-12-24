/* Sends email through the SMTP server named in the environment. Without one, Slate works as before: links are passed on by hand. */
import nodemailer from 'nodemailer';

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/* { on, problem, error, send(member, mail), close() }. `problem` says why email is off although it was asked for;
   `error` is what went wrong the last time, until a message goes through. */
export function createMailer({ url = '', from = '', appUrl = '' } = {}) {
  const at = URL.canParse(url) ? new URL(url) : null;
  const problem = !url
    ? null
    : !at || !['smtp:', 'smtps:'].includes(at.protocol) || !at.hostname
      ? 'SMTP_URL must look like smtp://user:password@smtp.example.com:587, with special characters in the password URL-encoded'
      : !/^[^<>]*<[^\s<>@]+@[^\s<>@]+>$|^[^\s<>@]+@[^\s<>@]+$/.test(from)
        ? 'Set SMTP_FROM to the address to send from, such as Slate <slate@example.com>'
        : !appUrl
          ? 'Set APP_URL to the address of Slate: the links in the messages need it'
          : null;
  const mailer = { on: !!url && !problem, problem, error: null, close() {} };
  if (!mailer.on) return mailer;
  const smtp = nodemailer.createTransport(
    {
      url,
      pool: true,
      maxConnections: 2,
      requireTLS: at.protocol === 'smtp:' && !!at.username, // never a password over an unencrypted line
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      disableFileAccess: true,
      disableUrlAccess: true,
    },
    { from },
  );
  /* `lines` are paragraphs: text, or { text, url, note } for something to open. */
  mailer.send = async (to, { subject, lines, button, foot }) => {
    const items = lines.map(l => (typeof l === 'string' ? { text: l } : l));
    const text = [...items.map(l => [l.text, l.note, l.url].filter(Boolean).join('\n')), button && `${button.text}:\n${button.url}`, `--\n${foot}`];
    const html = items.map(
      l =>
        `<p style="margin:0 0 14px">${l.url ? `<a href="${esc(l.url)}" style="color:#4b5bd6;text-decoration:none">${esc(l.text)}</a>` : esc(l.text)}${l.note ? `<br><span style="color:#6b6963">${esc(l.note)}</span>` : ''}</p>`,
    );
    if (button)
      html.push(
        `<p style="margin:20px 0"><a href="${esc(button.url)}" style="background:#4b5bd6;color:#ffffff;padding:10px 16px;border-radius:7px;text-decoration:none;display:inline-block">${esc(button.text)}</a></p>`,
      );
    html.push(`<p style="margin:24px 0 0;font-size:12px;color:#6b6963">${esc(foot)}</p>`);
    try {
      await smtp.sendMail({
        to: { name: to.name, address: to.email },
        subject: subject.replace(/\s+/g, ' ').slice(0, 200),
        text: text.filter(Boolean).join('\n\n'),
        html: `<div style="font:14px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif;color:#1d1c1a;max-width:560px">${html.join('')}</div>`,
        headers: { 'Auto-Submitted': 'auto-generated' },
      });
      mailer.error = null;
    } catch (e) {
      mailer.error = e.message;
      throw e;
    }
  };
  mailer.close = () => smtp.close();
  return mailer;
}
