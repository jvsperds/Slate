# CI and branch protection

CI runs on pull requests into `main`, pushes to `main`, and manual dispatch.
`Quality` installs the lockfile dependencies and checks lint, formatting, tests, and the production build.
`Docker` validates Compose, builds the image, checks the upstream license is present, and starts
it to check the authentication-status endpoint. It does not publish a package or deploy the app;
the separate, manually run `Publish image` workflow [publishes the image](operations.md#publish-an-image).
Actions use pinned commit SHAs, read-only repository permissions, and time limits.

## Main branch policy

Apply these settings once the repository plan supports branch protection:

- Require a pull request before merging into `main`.
- Require `Quality` and `Docker` checks, with the branch up to date before merging.
- Require all review conversations to be resolved.
- Apply protections to administrators too; block force pushes and branch deletion.
- Do not require another person's approval for this solo-maintained fork.

GitHub rejected protection and ruleset requests on December 23, 2026 with HTTP 403:
“Upgrade to GitHub Pro or make this repository public to enable this feature.”
Therefore CI alone does **not** prevent direct pushes or unchecked merges under the current plan.
Making the container package public does not change repository protection eligibility.
Repository visibility and package visibility are separate settings.

The proposed branch-protection configuration is in `main-protection.json`. After the checks
have run and the plan supports protection, an administrator can apply it from the repository root:

```bash
gh api --method PUT repos/jvsperds/slate/branches/main/protection --input docs/main-protection.json
```

Confirm the live settings afterward. Do not report protection as enabled until GitHub accepts it.
