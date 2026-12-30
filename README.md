# Clariva

A property and booking management system.

## Data and image storage

Demo mode stores listings and reservations in browser local storage. Signed-in accounts use Firestore for listings and reservations; demo records are not automatically copied into a Firebase project. Booking creation, decisions, and updates are handled by callable Cloud Functions so date-overlap checks run transactionally. Profile and listing images for signed-in accounts are uploaded to Firebase Storage.

Owners and agents can create a public, read-only catalogue link from their Listings page. The shared page shows currently published listings; creating and opening links requires the deployed `createSharedCatalogue` and `getSharedCatalogue` Cloud Functions. Signed-in client bookmarks sync through the client's `savedListingIds` profile field, while guest bookmarks remain local to the browser.

## Local development

Install the root app dependencies and the Cloud Functions dependencies:

```sh
npm install
npm --prefix functions install
npm run dev
```

Run the app tests and production build with `npm test` and `npm run build`.

## Currencies

Each listing is priced in naira (NGN) or US dollars (USD). Listings saved before currencies existed count as USD, so nothing saved changes; new listings start in NGN at 50,000. All formatting and totals go through `src/lib/money.js`: amounts are never converted, and totals are summed per currency (for example "₦125,000 + $50"). The currency is locked in the listing editor once the property has any booking, and bookings store their currency. The demo seed stays in dollars.

## Moving data to Firestore (in progress)

Most of the device-only data (links, holds, invites, offers, day rules, notices, reviews, settings) has no cloud copy yet, so the features that connect two people only work between separate devices once it moves. The inventory, the data model and the stage plan are in `docs/firestore-migration.md`. Stage 0 adds `useSyncedCollection` (`src/state/cloudStore.js`), a drop-in for `usePersistentState` that syncs to Firestore when signed in and stays plain browser storage in the demo, plus a Firestore adapter and an in-memory adapter that lets tests put several people on one shared store. Stage 1a moves owner-agent links and date holds to Firestore (three new Cloud Functions, new rules, and a real agent/owner directory); see the stage log in `docs/firestore-migration.md`, which also has the two-device test script. Stage 1b does the same for field-worker invites and team links, where every worker has their own account (five more Cloud Functions; the invite link now opens a sign-up or join screen). Stage 2a moves day rules and maintenance blocks behind the server: the booking function now judges blocked nights, minimum stays and price itself, and guests get a calendar view without private notes. Stage 2b moves partner agents the same way: four functions change offers, and the booking function prices a partner booking itself from the offer's id. Stage 5a narrows who can read what: accounts are private (a separate public profile has no email), agents and owners see only their own properties and stays, field workers get their team's homes from a server function, and `src/rulesGuard.test.js` fails if a sensitive rule is widened. All the two-device test scripts are in the migration doc.

## Testing on awkward dates and time zones

The app decides "today" with `todayISO()` in `src/lib/today.js`, which is the date in the viewer's own time zone. Do not use `new Date().toISOString().slice(0, 10)` for "today": it gives the UTC date, which is a day off for part of every day outside UTC (in Lagos, 00:00 to 01:00). To check the tests on any day, run `CLARIVA_TEST_NOW=2027-01-31T12:00:00Z TZ=Africa/Lagos npx vitest run`; only the clock is frozen, and `src/test/setup.js` pins it before the app loads. `npm run test:dates` runs the date-sensitive test files through 19 scenarios (month ends, leap day, new year, the hour after midnight in Lagos, UTC+14 and UTC-11, daylight-saving changeovers); add `--all` for the whole suite, or `--skip N --limit M` for a slice. On Windows, if the time-zone scenarios behave oddly, run it from WSL or Git Bash.

## Terms of Service and Privacy Policy

The text lives in `src/legal/content.js` and is shown at `?page=terms` and `?page=privacy` (no sign-in needed). Both are linked from the sign-in and sign-up screens and from every role's Settings. Sign-up requires ticking an agreement box, and the account stores `termsVersion` and `termsAcceptedAt`; bump `LEGAL_VERSION` when the meaning of either document changes. **The text is a draft and has not been reviewed by a lawyer.** Before launch: fill in every `[placeholder]` (company name, support email, governing law, data region, liability limit, retention periods, transfer safeguards, account-closure terms, deletion handling), have counsel review it, then set `LEGAL_IS_DRAFT` to `false`. A test stops `LEGAL_IS_DRAFT` being turned off while any placeholder remains. There is no in-app account deletion yet; the Privacy Policy tells people to email support, so decide how those requests are handled. Existing accounts created before this have no recorded acceptance.

## First-run guidance

Each role's home screen (owner dashboard, agent dashboard, My Stays, Today) shows a "Getting started" card with a short checklist. Steps tick themselves from real data (a listing exists, an agent is connected, a booking was requested, ...); only "opened this page" and "made the share link" are remembered, in `clariva.guide.v1` per person and role. The steps live in `src/lib/guide.js`, so adding or rewording one is a one-place change. The card is hidden for good once dismissed and can be brought back from Settings > Setup guide. It stays out of the offline demo (which is already full of data) until someone asks for it there. When data moves to Firestore, the per-person guide state becomes a small user setting.

## Accessibility and mobile

The app has one main landmark, a header, and a skip link. Colours are defined as tokens in `src/index.css`; `src/a11yTokens.test.js` fails if any text/background pair drops below WCAG AA (4.5:1), so change tokens with that test open. `src/a11y.test.jsx` runs axe-core over the main screens for every role, the listing drawer and the booking form (names, roles, landmarks and ARIA; contrast and layout need a real browser, so check those by hand or with Playwright). On screens up to 980px wide, buttons, selects and the menu, bell and role controls are at least 44px and text fields use 16px type so iOS Safari does not zoom; small links and checkboxes are at least 24px. Initials, photo captions and a few subtitles are drawn from `data-*` attributes by CSS (`::before`) so they are not read out twice or counted as a button's visible text; keep that pattern when adding avatars. A button's accessible name should contain the text it shows (WCAG 2.5.3).

## Email verification and password reset

New accounts are sent a verification email (Firebase Auth's built-in email) and are held on a "Verify your email" screen until they confirm it; nothing syncs to the workspace before that. The screen can resend the email (60 second wait), re-checks when the person comes back to the tab, and offers "Use a different account". Accounts created before this feature are held the same way until they verify. To switch the requirement off, set `REQUIRE_VERIFIED_EMAIL` to `false` in `src/lib/auth.js`. "Forgot password?" on the sign-in screen emails a reset link and always shows the same confirmation, whether or not the address has an account. The wording of both emails is edited in the Firebase console (Authentication > Templates).

## Firebase emulator tests

Install a Java runtime supported by Firebase Emulator Suite and make `java` available on `PATH`. Then run:

```sh
npm run test:emulators
```

The command starts Auth, Firestore, Functions, and Storage emulators and runs the Firestore/Storage rules tests and booking-function integration tests. The emulator suite downloads its required emulator binaries on first run.

## Deployment

The Firebase project is selected in `.firebaserc`. After reviewing the target project and installing Functions dependencies, deploy the server-side booking functions and access rules with:

```sh
firebase deploy --only functions,firestore:rules,storage
```

No deployment or migration of existing local demo data is performed by these commands.
