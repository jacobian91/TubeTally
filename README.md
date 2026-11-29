# TubeTally

An offline-capable, mobile-first PWA for counting irrigation tube rows and marking them Good, Slow or Fast.

## Data and accounts

- Every saved field belongs to a single person's device or signed-in Tube Tally account.
- Signed-in personal fields sync to Netlify Database. Unsigned users can save locally.
- Field sharing offers **Link**, **Text report**, and **Both**; all formats can be sent via the native share sheet or copied.
- Shared URLs embed field data and open **read-only in view mode** without changing the recipient's active draft, account, or the sender's field. There is no live collaboration or access permission.
- The shared URL stays intact through Safari/PWA reloads until the recipient taps **Edit**. Editing creates an independent active field; if they have existing work, an in-app confirmation guards against overwriting it. Only then is the link payload removed from the address bar so refresh cannot replay the share.
- Text report and link combined sharing places both in a single text payload, which is more reliable across mobile messaging apps.
- Long embedded share tokens are separated with `.` every 180 base64url characters because Apple's Messages app has been observed to truncate clickable links containing uninterrupted long query segments. The receiver ignores these separators; previously generated unsegmented links still work. This improves link recognition but does **not** reduce the total URL length or replace server-backed short links.
- Invitations sent from the account panel only invite someone to create their own account; they do not share fields.
- Organizations, organization memberships, organization data scopes and roles are not supported.

## Development and verification

Run `npm ci`, `npm test`, `npm run typecheck:functions`, and `npm run build`.

The [Personal fields browser integration](.github/workflows/personal-ui.yml) workflow tests the actual mobile UI, including field save/refresh, independent share editing, account invitations, and toolbar layout at 320–1024 px. The same workflow also runs an iPhone-style **WebKit** regression suite, including first-time Safari launch, automatic version reloads, and safe confirmation before editing a shared field. Its `organization-integration` GitHub environment retains the existing test-account email/password secrets (`TUBETALLY_E2E_ADMIN_EMAIL`, `TUBETALLY_E2E_ADMIN_PASSWORD`); the workflow does **not** send live signup invitations.

## Beta migration

`20261126170000_personal-only` deletes **organization-owned** beta field records and membership tables. Personal scopes, fields, snapshots and authentication accounts are retained. Treat this migration as irreversible; approve the PR before merging.
