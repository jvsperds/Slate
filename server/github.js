/* Pull request events from a GitHub webhook. */
import crypto from 'node:crypto';

export function signed(secret, body, header) {
  const want = Buffer.from('sha256=' + crypto.createHmac('sha256', secret).update(body).digest('hex'));
  const got = Buffer.from(String(header));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}
const KEY = '[a-z][a-z0-9]{0,9}-\\d+';
/* A pull request belongs to the tasks named in its title or branch, and to those its text says it closes. */
export function taskKeys({ title, head, body }) {
  const found = [
    ...`${title} ${head.ref}`.matchAll(new RegExp(`(?<![a-z0-9])(${KEY})(?![a-z0-9])`, 'gi')),
    ...(body || '').matchAll(new RegExp(`\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\\s+(${KEY})(?![a-z0-9])`, 'gi')),
  ];
  return [...new Set(found.map(m => m[1].toUpperCase()))];
}
/* What Slate keeps of an event. As on GitHub, only a merge into the default branch closes anything. */
export function pullRequest({ pull_request: pr, repository }) {
  return {
    url: pr.html_url,
    title: String(pr.title).slice(0, 300),
    name: `${repository.full_name}#${pr.number}`,
    state: pr.merged ? 'merged' : pr.state === 'closed' ? 'closed' : 'open',
    closes: !!pr.merged && pr.base.ref === repository.default_branch,
  };
}
