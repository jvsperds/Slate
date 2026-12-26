# Slate

A personal, self-hosted fork of **[Gr8r Studio](https://github.com/gr8rstudio/gr8r-studio)**.

**Gr8r Studio's authors built the original application, interface, and project-management
foundation.** Slate builds on their work. Please visit the original project and give its
creators the credit they deserve. This fork is maintained independently and is not an
official Gr8r Studio release or endorsed by its authors.

## Why this fork exists

I adapted it to my workflow, self-hosting setup, and layout preferences, and share it in
case those choices help someone else. I do not have the capacity to maintain this as a
supported project. Fixes, updates, issue responses, and PR reviews are not guaranteed.
Changes here are heavily AI-generated — “AI slop maxed,” if you will. Expect rough edges.

## What this fork adds

The original workspace and its board, list, table, calendar, timeline, and files views come
from Gr8r Studio. The merged changes in this fork include:

- A Node.js server with SQLite persistence, stored uploads, shared-workspace sync, and Docker deployment.
- Server-backed sign-in, invitations, password resets, authenticator-based two-factor sign-in,
  session handling, API key controls, and sign-in logs.
- REST and MCP access, including OAuth for MCP clients, plus GitHub pull-request linking.
- Kaneo import, custom labels, time entries, and CSV export.
- Task following, due reminders, email and webhook notifications, calendar feeds, and daily database backups.
- Automatic scheduling from blockers, with lag and holidays, and baselines to compare a project's plan with.
- A timeline with collapsible groups, a one-page view of the whole plan, printing, and the critical path.
- Estimates that add up, and planned hours per person per week.
- Installable as an app on a phone or computer (over HTTPS; it needs a connection to work).
- Board columns and custom fields per project.
- Task relations, project phases with their tasks nested below them, project pages, and a time report.
- A file repository with folders, storage limits, and PDF and Word viewing.
- Markdown descriptions and comments, attachment previews, and layout and branding changes.

These are fork changes, not a claim that the original project lacked every related UI feature.

## Docker Compose

For **Dockge with Nginx Proxy Manager on the same Docker host**, use:

```yaml
services:
  slate:
    image: ghcr.io/jvsperds/slate:1.8.1
    restart: unless-stopped
    environment:
      HOST: '0.0.0.0'
      PORT: '3000'
      DATA_DIR: '/data'
      APP_URL: 'https://slate.example.com'
      TRUST_PROXY: '1'
    volumes:
      - slate-data:/data
    networks:
      - proxy

volumes:
  slate-data:

networks:
  proxy:
    external: true
    name: proxy
```

1. Replace the domain with yours. Replace `proxy` with an existing Docker network shared
   with Nginx Proxy Manager.
2. In Nginx Proxy Manager, forward your domain to **`http://slate:3000`**. Configure an SSL
   certificate and Force SSL. Point the domain's DNS at your server.
3. Deploy the stack. Open the one-time owner setup link in the container logs.

If the pull is **denied**, the container package is still private. Its visibility is separate from
the repository's: change it in GitHub's package settings, or log in with an account that has access.
Merges do not publish images, so an image may lag behind `main`. See
[publishing an image](docs/operations.md#publish-an-image).

The volume holds the database and uploads. **Do not delete it when updating.**
Back up before changing versions. `docker compose down -v` deletes named-volume data.

### Build locally instead

Clone this repository and use its root `compose.yaml`:

```bash
docker compose up -d --build
docker compose logs slate
```

This source-build configuration serves `http://localhost:3000` on the Docker host.
It differs from the shared-proxy example above.

### YAML and environment notes

- Use spaces for indentation and quote port mappings and environment strings. No `version` key is needed.
- `APP_URL` is the public address. Use `TRUST_PROXY: '1'` only behind a trusted reverse proxy.
- Keep container `HOST=0.0.0.0` and `DATA_DIR=/data` for these examples.
- A Compose `.env` supplies `${VARIABLE}` substitutions; it does not automatically pass all values into containers.
- Check edits with `docker compose config --quiet`. Update images with `docker compose pull`
  followed by `docker compose up -d`; source builds use `docker compose up -d --build`.

See [operations and API reference](docs/operations.md) for backups, accounts, integrations,
local development, and the site walkthrough. See [CI and branch protection](docs/ci.md)
for repository safeguards and the current protection limitation.

## Credit and license

**Original project: [Gr8r Studio](https://github.com/gr8rstudio/gr8r-studio), © 2026 Gr8r Studio.**
The original authors' copyright and [MIT license](LICENSE) are preserved. Their work is the
foundation of this fork; the maintenance limitations and AI-generated changes described above
refer to this fork.
