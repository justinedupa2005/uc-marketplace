# UC Marketplace

UC Marketplace is a private marketplace for verified University of Cebu
students. It uses Next.js App Router, React, TypeScript, Supabase, and Tailwind
CSS.

## Local development

Install dependencies and start the development server:

```powershell
npm.cmd install
npm.cmd run dev
```

With Docker running, `npm.cmd run env:local -- --start` starts the local-only
Supabase development stack and configures ignored `.env.local` from its status.
It preserves the local recovery secret on repeat runs and retains a private
backup before replacing an existing configuration. Run `npm.cmd run env:check`
before building or starting the app. This checks production-mode dotenv precedence,
including for a local-target build; it does not select `APP_ENV=production`.
Never use the protected hosted student project locally.
See [deployment environment configuration](docs/deployment-environment.md) for
the full local/staging/production variable inventory and recovery-secret rotation.

## Release status

Reviewed 23 December 2026. The
[pre-launch plan](docs/prelaunch-readiness.md) is the current source for release
status and open decisions. The step documents linked below include dated
checkpoints, and several still say production is disabled. Those statements
describe the time they were written.

| Area | Status |
| --- | --- |
| Production | Protected release `68d4b5d`. It is not open to the public. |
| Staging | Deployed at [uc-online-shop-staging.vercel.app](https://uc-online-shop-staging.vercel.app). Vercel sign-in required. |
| Account email | Confirmation and reset emails passed in Gmail on staging. One production reset email arrived in Spam, so inbox placement is unverified. |
| Backups | Production is backed up daily to an encrypted vault on the operator's laptop. There is no second copy yet. |
| Monitoring | Production is sampled every 15 minutes from the same laptop, with desktop alerts. |

`production.deploymentEnabled` is `true` in
[`config/environments.json`](config/environments.json). This permits a release
only on the registered Vercel production project, and only when
`UC_APPROVED_RELEASE_SHA` matches the full commit being deployed. It does not make
the site public. See
[production release approval](docs/deployment-environment.md#production-release-approval).
Vercel protection covers the web app and does not disable the Supabase API.

Do not accept real school IDs or real listings yet. These gates are open:

- Confirm that the hosting plan is eligible for a real marketplace.
- Approve the privacy policy and terms at `/policies`.
- Approve a retention period and deletion process for school IDs.
- Apply and test on staging the server-enforced limits for registration, uploads, chat and reports.
- Keep a second, separately secured backup copy.
- Verify production email delivery, including spam placement.
- Finish the physical Android, iOS and screen-reader checks.

Opening public access requires explicit owner approval.

## Operations guides

- [Free public launch](docs/free-launch.md): the ordered steps to apply, rehearse and
  open the site on free plans.
- [Deployment environment](docs/deployment-environment.md): variables, release
  approval and recovery-secret rotation.
- [Production authentication](docs/production-authentication.md): password and
  email policy, managed Supabase templates and the guarded `auth:plan` and
  `auth:configure` tools. Editing a template here does not change hosted emails
  until the settings are applied to that environment.
- [Staging deployment](docs/staging-deployment.md): exact-commit CI, hosting and
  database guards. Automatic Git deployments are off.
- [Deployed end-to-end tests](docs/deployed-e2e-testing.md): `npm run staging:e2e`
  and the manual sign-off checklist. An automated pass does not complete the
  manual checks.
- [Backups and recovery](docs/backup-and-recovery.md): the staging backup tools,
  approved for synthetic data only. `ops:verify` checks access. `ops:cycle`
  captures the staging bundle and restores it in an isolated container. Hosted
  jobs require the owner's review. Retention deletion is not authorized. The
  production laptop backup is described in the
  [pre-launch plan](docs/prelaunch-readiness.md#5-maintain-recoverability).
- [Monitoring and incidents](docs/monitoring-and-incidents.md): staging monitoring
  and email alerts, which remain off in `config/operations.json`.

## Configuration names

The app uses the existing `NEXT_PUBLIC_APP_URL` and
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` names; do not add URL/key aliases.
Database setup, migration, and security-check instructions live in
[`supabase/README.md`](supabase/README.md).

## Quality checks

```powershell
npm.cmd run check
npm.cmd run build
```

`check` runs the TypeScript compiler, ESLint, and the unit-test suite.
The test runner uses one worker so clean-checkout compiler and in-memory database
fixtures do not compete for memory or exceed their unchanged time limits.

Step 15 adds database authorization/workflow checks, browser tests, security
boundary scans and an isolated authenticated QA runner. See
[`docs/security-workflow-testing.md`](docs/security-workflow-testing.md) for
commands, environment safety guards and release gates, and the
[execution record](docs/security-workflow-results.md) for completed versus
unverified checks. The QA runner must never target the linked production project.

With local Docker running, `npm.cmd run qa:local` creates and cleans up its own
disposable stack for Auth, SMTP, Storage, Realtime, transaction-race and browser
acceptance. Password recovery requires the server-only `AUTH_RECOVERY_SECRET`
described in [the QA guide](docs/security-workflow-testing.md#required-password-recovery-signing-configuration)
before using the feature or deploying; the disposable runner generates its own.

## Source organization

```text
src/
  app/          routes, layouts, loading/error UI, and route-private workflows
  features/     domain UI, actions, client helpers, DTOs, validation, and queries
  components/   application-wide layout and reusable UI primitives
  lib/          cross-cutting auth and Supabase infrastructure
  types/        generated database types and schema composition
```

Feature server modules import `server-only`. Client-safe DTOs and utilities
live outside `server/`, so Client Components never need to import a data-access
module. Route-specific implementation details can remain colocated under
Next.js private folders such as `_components` and `_hooks`.

ESLint enforces the most important dependency boundaries:

- feature and shared modules cannot import route-layer implementation details;
- feature server modules cannot depend on UI components;
- client-capable components and hooks cannot import feature server modules.

## Supabase types

The application clients are parameterized with the public database schema.
After applying repository migrations to the linked project, regenerate the
committed output with:

```powershell
npm.cmd run db:types
```

Do not edit `src/types/database.generated.ts` by hand. The adjacent
`src/types/database.ts` composes generated types with any RPC signatures from
committed migrations that have not yet reached the linked project. Remove a
temporary overlay after regenerating against a database that includes that
migration.
