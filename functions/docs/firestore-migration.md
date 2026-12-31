# Firestore migration: inventory and design

Status: **proposed** (Stage 0). Nothing here is deployed. Each later stage updates this file as it lands.

## Why this is more than moving storage

Clariva keeps two kinds of data.

**Already in Firestore** (signed-in accounts): `users`, `listings`, `reservations` (written only by the
`createReservation`, `decideReservation` and `updateReservation` functions), `conversations` (guest and
agent chat), `ownerTasks` and `taskNotifications`, `ownerOnsiteThreads`, `subagents`, shared catalogues (the
`createSharedCatalogue` and `getSharedCatalogue` functions), and guest bookmarks (a field on `users`).

**Device-only** (browser storage, about 20 stores, no cloud copy). Most of them link two or three
different people, so they only work today because the offline demo plays every role in one browser. For
example an invite link opened on another device cannot find its invite, because the token is looked up in
that browser's own storage. Moving them is what makes those features real between separate people.

## Inventory of device-only stores

"Scope" is how a signed-in person's read is limited (every read must be scoped; see Principles).

| Store (local key) | Records | Who is involved | Proposed home | Scope for reads | Stage |
|---|---|---|---|---|---|
| `agentLinks` (`clariva.agent-links.v1`) | `{id, ownerId, agentId, status: pending/active/declined/ended, listingIds[]}` | owner and agent | `agentLinks/{id}` | `ownerId == me` or `agentId == me` | 1a (done) |
| `holdRequests` | `{id, listingId, ownerId, agentId, in, out, status}` | agent asks, owner decides | `holdRequests/{id}` | `ownerId == me` or `agentId == me` | 1a (done) |
| `invites` (`clariva.invites.v1`) | `{id, token, inviterRole, inviterId, status: pending/accepted/revoked, createdAt, expiresAt}` | inviter, then a field worker with their own account | `invites/{id}` plus the `getFieldInvite` function | inviter only; the opener gets a limited view from the function | 1b (done) |
| `fieldLinks` | `{id, principalRole, principalId, principalName, staffId, staffUid, staffName}` | owner or agent, and the field worker | `fieldLinks/{id}` (id `role_principal_staff`) | owner or agent: `principalRole` and `principalId`; worker: `staffId` | 1b (done) |
| `extraStaff` (`clariva.field-staff.v1`) | `{id, name, ...}` locally created staff | owner or agent | not used when signed in: every worker has an account and appears through `fieldLinks` | via `fieldLinks` | 1b (done) |
| `partnerOffers` | `{id, listingId, ownerId, agentId, status, maxMarkup, markupPercent}` | owner and partner agent | `partnerOffers/{id}` | `ownerId == me` or `agentId == me`; live offers readable by signed-in users so guests can browse partner listings; changed only by functions | 2b (done) |
| `dayRules` | `{id, listing, kind: rate/block/minstay, in, out, rate/minNights, season, yearly, note, source, uid}` | owner and agent set; guests need the prices | `dayRules/{id}`, **server-owned**: no client reads or writes; the `getListingCalendars` and `saveDayRules` functions handle it | managers get everything; everyone else gets prices, blocked nights and taken dates without notes | 2a (done) |
| `maintenanceBlocks` | `{id, listing, in, out, reason, actorRole, actorId}` | owner and agent | `maintenanceBlocks/{id}`, **server-owned** like `dayRules` (the old rule let any owner or agent write any block; now nobody can directly) | managers see them; guests see only the dates as taken | 2a (done) |
| `notices` | `{id, ownerId, agentId, text, date, read}` | owner and agent | `notices/{id}` (rules already exist) | `ownerId == me` or `agentId == me` | 3 |
| `notifications` | `{id, recipientRole, recipientId, category, title, createdAt, readAt}` | system to one person | `notifications/{id}` | `recipientId == me` | 3 |
| `clientNotifications` | guest notifications | system to a guest | merged into `notifications` if the shape fits, else its own collection | `recipientId == me` | 3 |
| `reviews`, `reviewResponses` | `{id, reservationId, guest, listing, rating, comment}` and replies | guest, then owner or agent | `reviews/{id}`, `reviewResponses/{id}` | by listing; readable by signed-in users for published listings | 3 |
| `agentReviews` | `{id, agentId, ownerId, rating, text, reply}` | owner reviews agent | `agentReviews/{id}` | `agentId == me` or `ownerId == me`; an agent's reviews are public to signed-in users | 3 |
| `auditHistory` | `{id, entityType, entityId, listingId, action, actorRole, actorId, details}` | everyone who edits a listing | `auditHistory/{id}`, append-only | by listing | 3 |
| `notifPrefsMap` | per-person preference objects | one person | `userSettings/{uid}` | own document | 4 |
| `agentSettings` | per-person listing defaults and professional profile | one person | `userSettings/{uid}` | own document | 4 |
| `guideMap` | per-person setup-guide progress | one person | `userSettings/{uid}` | own document | 4 |
| `profileRecords` | per-profile `{name, bio, location, photoURL, listingIds}` | one person, read by others | partly duplicated by `users`; decide in Stage 4 | own document, public fields readable | 4 |
| `catalogueShares` | share tokens the creator has made | creator | read their own from the existing shared-catalogue store | `profileId == me` | 4 |

Notes for later stages:

- The `notices`, `maintenanceBlocks` and `fieldTasks` rules exist, but the app does not use these collections
  yet (confirm in each stage; `fieldTasks` may be legacy).
- Settings live in `userSettings/{uid}`, a new collection, so they never touch the `users` update rule, which
  restricts which fields can change.

## Principles

1. **One document per record**, with the record's `id` as the document id. Existing ids are kept.
2. **Scoped reads only.** Every query carries a `where` on a field the security rules can check against the
   caller (`ownerId`, `agentId`, `recipientId`, ...). Whole-collection reads are refused in code and by rules.
   Records therefore carry the ids of everyone who may read them.
3. **Who writes what.** A change that needs both people to agree (accepting an invite, accepting a link,
   deciding a hold) or that has side effects for others (notify someone, record history) goes through a
   Cloud Function. A change only one person owns (their own settings, their own notice) is a direct write
   that the rules limit to that person.
4. **The offline demo stays local.** Signed out, or in the demo, every store is plain browser storage
   exactly as today. Signed in, data never touches browser storage, so one account's data cannot show up
   in another's.
5. **Timestamps** stay ISO strings written by the client, as today, except where a function writes them.
6. **Existing browser data is not migrated.** Signed-in accounts start fresh in the cloud. (Confirm before
   Stage 1 if any real data needs to be kept.)
7. **Server-owned data.** Where a record mixes public and private fields, or where a booking must be judged against it
   (day rules, maintenance blocks), clients get no direct access. A function returns each kind of person the view they
   may see, and every write goes through a function that validates it.
8. **Secure by default.** Each stage ships rules for the collections it adds, denying everything not
   explicitly allowed. Stage 5 narrows the old collections, which needs the connection data from Stage 1.

## The synced-store hook (Stage 0)

`src/state/cloudStore.js` provides `useSyncedCollection(key, initial, validate, cloud)`, with the same
`[value, setValue, error]` return as `usePersistentState` plus a fourth `ready` value.

```js
const [links, setLinks, error, ready] = useSyncedCollection('clariva.agent-links.v1', [], isLinkArray, {
  enabled: cloudWorkspaceEnabled,          // false in the demo and when signed out
  adapter,                                  // createFirestoreAdapter() in the app
  collection: 'agentLinks',
  scopes: [[['ownerId', '==', ownerId]], [['agentId', '==', agentId]]],  // results are merged
});
```

- Screens keep calling `setLinks((previous) => [...previous, link])`. The hook compares old and new lists by
  `id` and writes only the added or changed records and deletes the removed ones.
- Writes show immediately. If one fails, the list goes back and `error` says so.
- Records that fail `validate` are skipped and `error` says some were skipped.
- Adapters: `createFirestoreAdapter` (`src/lib/cloudAdapter.js`) in the app and `createMemoryAdapter`
  (`src/state/memoryAdapter.js`) in tests. The memory adapter lets several simulated people share one
  store, which is how two-person flows are tested without an emulator.
- Not covered by this hook: per-person map stores (`agentSettings`, `notifPrefsMap`, `guideMap`) and
  anything that needs a transaction or a function. Stage 4 adds a single-document hook for the maps; Stage 1
  and 2 use functions for the multi-party actions.

## Security rules: gaps the lockdown (Stage 5) closes

Found by reading `firestore.rules`:

- Any agent can read every listing, reservation and notice. Any field worker can read every listing and
  reservation. Reads should follow relationships (`agentLinks`, `fieldLinks`, task assignment).
- Listing writes do not validate the nightly rate, the currency (`NGN` or `USD`) or the field set.
  Per-currency caps are in `src/lib/money.js` (`MAX_AMOUNT`).
- A verified email is not required (`request.auth.token.email_verified`). The token carries the flag once
  a person has verified.
- The `notices` owner check compares an account id where it should compare the profile id.
- Rules exist for collections the app does not use.
- `reservations` are written only by functions, which is right. The functions should also enforce blocked
  nights, minimum stays, currency and partner markup once `dayRules` and `partnerOffers` are in Firestore.

## Testing and deploying each stage

- Unit and component tests run anywhere: `npm test`.
- Rules and function tests need the Firebase emulators: `npm run test:emulators` (needs Java). Run it after
  every stage that changes `firestore.rules`, `storage.rules` or `functions/`, and report any failure.
- Every stage that involves two people ships a short **two-device test script** in its README section.
- Deploy order for a stage: indexes, then rules, then functions, then the web app. Use a separate Firebase
  project from production for the whole migration.

## Open decisions

1. A separate staging Firebase project (recommended: yes).
2. Whether any real data held only in browsers must be kept (default: no).
3. Whether `clientNotifications` merges into `notifications` (decide in Stage 3, once both shapes are compared).
4. How account-deletion requests are handled (the Privacy Policy points people to email support).

## Stage log

### Stage 1a: owner-agent links and date holds (this stage)

What changed:

- `agentLinks` and `holdRequests` are now read from Firestore when signed in (`useSyncedCollection`, scoped by
  `ownerId` for owners and `agentId` for agents). In the offline demo they are still local.
- Links are **read-only for clients**. `requestAgentManagement`, `cancelAgentLink` and `respondToAgentLink`
  (Cloud Functions) create, cancel and answer them, because accepting also hands the owner's listings to the
  agent and ends overlapping waiting requests, which an agent may not write directly. The decisions live in
  `functions/lib/links.js` as plain functions, unit tested in `src/functionsLinks.test.js`.
- Holds are written directly by the people involved, and the rules limit exactly what each may change: an agent
  creates a pending hold on a listing they manage, the owner answers it (status and answer fields only), the
  agent cancels their own pending one. Approving still creates the reservation through `createReservation`.
- **People directory (found while building this):** before, the owner's "Agent directory" and an agent's view
  of owners were the demo seed plus the signed-in person, so real agents and owners never appeared to each
  other. Signed-in owners and agents now load real agent and owner accounts (`listAccountsByRole`, name, place
  and photo only, never email) and the demo people are hidden. Stage 5 replaces the broad `users` read this
  uses with a public-profile collection.
- Known gap until Stage 3: the other person is not notified by a bell notification (notifications are still
  device-only); they see the change as soon as they open the page.
- Known gap until Stage 2/3: change history (`auditHistory`) is still device-only.

Not changed on purpose: `listings` and `users` read rules are still broad (Stage 5).

#### Two-device test script (staging project)

1. Deploy: `firebase deploy --only firestore:rules,functions`, then the web app.
2. Make two accounts in two different browsers (or one normal and one private window): an owner and an agent.
   Verify both emails.
3. Owner: add a listing. Open **Agent directory**: the real agent is listed (and no demo agents).
   Choose **Request management**, send. The agent's **Owner Hub** shows the request with the owner's name.
4. Agent: **Accept**. Check: the owner's **Agent Hub** shows the agent connected, the listing now shows the
   agent on both accounts, and the request is no longer waiting.
5. Agent: **Request hold** for dates on that listing. Owner: **Hold requests** shows it. Approve one (a
   reservation appears), decline another, and as the agent cancel a third.
6. A third account (another agent) never sees any of it. Asking the same agent again for a listing they
   already manage is refused.
7. Run `npm run test:emulators` and send me any failures.

### Stage 1b: field-worker invites and team links (this stage)

Decision: **every field worker has their own account.** Staff added by name only (the local `extraStaff`
store) do not exist when signed in.

How it works:

1. An owner or agent opens **Field team** and makes an invite (`createFieldInvite`). The server generates an
   unguessable single-use token (24 characters, 14 day expiry), so the old client-made token is not used.
2. The worker opens the link. `getFieldInvite` (works signed out) returns only who invited them, the job
   title and whether the invite is still waiting, never an id or an account.
3. Signed out, they see the sign-up screen fixed to the on-site role, with the inviter's name. After they
   verify their email, the link takes them to a **Join the team** screen. Signed in with another kind of
   account they are asked to use an on-site account instead.
4. `acceptFieldInvite` checks (in one transaction) that the invite is waiting, the account is an on-site
   worker and the email is verified, then creates the team link and uses up the invite. The link stores the
   worker's and the inviter's names, because a worker cannot read other people's accounts.
5. `removeFieldLink` is used by the owner or agent to remove someone, and by the worker to leave. It also
   returns that team's jobs for the worker to unassigned (owner tasks and per-stay tasks on that team's homes).
   `revokeFieldInvite` cancels a waiting invite.

Other changes:

- Invites and team links are read-only for clients; the five functions above change them. Reads must include
  the role (for example `inviterRole` and `inviterId`) so the rules can prove who may see them.
- Owners assign jobs only to workers on their own team (before, every field account was listed to every
  owner).
- Signed-in team lists, assignee names and the field-team screen come from the links, not from the demo staff.
- The decisions live in `functions/lib/invites.js` (unit tested in `src/functionsInvites.test.js`).

Not done on purpose: the other person is not notified (Stage 3); job lists a worker sees are still limited by
the broad listing and task rules until Stage 5.

#### Two-device test script (staging project)

1. Deploy: `firebase deploy --only firestore:rules,functions`, then the web app.
2. Owner (browser 1): **Field team**, give the invite a name, **Create invite link**, copy the link.
   Check the link ends in a long random token and the invite appears under **Waiting to join**.
3. Worker (browser 2, signed out): open the link. You should see the sign-up screen with the owner's name and
   no role choice. Sign up, verify the email, then open the link again. Choose **Join the team**.
4. Check: the worker lands in their workspace; the owner's **Field team** now lists them (and the invite is
   gone from Waiting); the worker's **Settings** shows the owner's team.
5. Open the same link again (any browser): it says the invite has already been used.
6. Owner: assign a job to the worker, then **Remove** them. The job returns to unassigned and the worker's
   team list is empty. Repeat with the worker using **Leave team**.
7. Open a worker invite while signed in as an owner or agent: it asks for an on-site account instead.
8. Run `npm run test:emulators` and send me any failures.

### Stage 2a: prices, blocked nights and maintenance (this stage)

Stage 2 is split in two. 2a (this) is day rules, maintenance blocks and the booking checks; 2b is partner offers.

What changed:

- **The server now judges every booking.** `createReservation` loads the property's day rules and maintenance blocks
  and refuses a stay that lands on a blocked night or maintenance, and (for guests) one shorter than the minimum
  stay. It computes the price itself and saves `currency` and `quote` (`count`, `subtotal`, `cleaningFee`, `total`) on
  the reservation. Before, the server checked none of this. Hosts booking offline are exempt from the minimum stay
  only, as in the app.
- `functions/lib/pricing.js` is the same pricing and availability logic as `src/lib/dayRules.js`, written for Node.
  `src/functionsPricing.test.js` runs both on 400 random scenarios (and in several time zones) and fails if they
  disagree, so change them together.
- **Reading:** `getListingCalendars` (up to 20 properties per call). The people who run a property get its rules
  with notes and its maintenance blocks. Everyone else gets prices, blocked nights, and the dates already taken by
  stays and maintenance, with no names, notes or reasons. Guests no longer see only their own bookings' dates: they see
  what is taken.
- **Writing:** `saveDayRules` and `saveMaintenanceBlocks` validate every rule (known fields only, dates, price cap
  for the property's currency, minimum stay 1 to 90, at most 400 rules and 200 blocks per property) and check the
  person runs the property. A new maintenance block may not land on a booked stay.
- **Client:** `useServerCalendars` (`src/state/serverCalendars.js`) loads the calendars and turns the existing
  `setDayRules(previous => ...)` calls into server saves, with the same optimistic update and rollback as the other
  synced stores. It reloads when the page comes back into view.
- **Rules:** `dayRules` and `maintenanceBlocks` are closed to every client (`allow read, write: if false`).

Known gaps:

- A host moving a stay's dates through `updateReservation` is not re-checked against blocks yet.
- Partner bookings still do not work between devices in the cloud (offers are device-only until 2b).
- Calendars refresh when a page regains focus, not live, so a rule one person saves appears for others the next time
  they look.

#### Two-device test script (staging project)

1. Deploy: `firebase deploy --only firestore:rules,functions`, then the web app.
2. Owner (browser 1) with a property that has an agent: **Calendar**, choose the property, set a nightly price for a
   few nights, block two other nights (add a note such as "family visit") and set a minimum stay.
3. Guest (browser 2): open the property and **Book now**. The blocked nights cannot be picked, the priced nights show
   the owner's price in the breakdown, and the minimum stay is enforced. The note is not visible anywhere.
4. Guest: try to book across a blocked night by any route. The server refuses with a message.
5. Owner: book the guest's chosen nights offline, then check in the guest browser (switch tabs and back) that those
   dates now show as unavailable.
6. Check a reservation's data in the Firebase console: it should have `currency` and `quote`.
7. In the console try to read `dayRules` as a signed-in user from the app's SDK: it must be refused.
8. Run `npm run test:emulators` and send me any failures.

### Stage 2b: partner agents (this stage)

What changed:

- `partnerOffers` is now in Firestore. An owner reads offers on their properties, a partner agent reads their own, and
  guests read the **live** ones (so they can browse partner listings). Nobody writes them directly.
- Four functions change offers: `requestPartnership` (an agent asks, if the owner has opened the property to partners
  and the agent does not already manage it), `answerPartnership` (the owner approves, optionally lowering the cap, or
  declines), `setPartnerMarkup` (the agent chooses a markup, never above the cap) and `changePartnership` (the agent
  pauses, resumes or ends it; the owner can end it). The decisions live in `functions/lib/partners.js`, and
  `src/functionsPartners.test.js` runs them next to the app's own `src/lib/partner.js` on every combination of
  status, person and input, so the two cannot drift apart.
- **The server prices partner bookings.** The browser sends only the offer's id. `createReservation` looks the offer up,
  checks it is live and belongs to the property, prices the stay from the owner's real rates (day rules included)
  plus the agreed markup (never on the cleaning fee) and saves the guest-facing `quote` and a `partner` record
  (`offerId`, `agentId`, `markupPercent`, `ownerTotal`, `markupTotal`, `guestTotal`). A host booking offline cannot use
  an offer. Before, partner bookings in the cloud lost their markup entirely.
- The partner screens now wait for the server's answer before showing "Saved" or an error.

Known gaps:

- Live offers (including the owner's markup cap) are readable by any signed-in person. Stage 5 can replace that with a
  public view that omits the cap.
- Nobody is notified when an offer changes (Stage 3); they see it when they open the page.
- The agent's name on a partner listing is "Partner agent" for guests, who cannot read other accounts yet (Stage 5 adds
  a public profile).

#### Two-device test script (staging project)

1. Deploy: `firebase deploy --only firestore:rules,functions`, then the web app.
2. Owner: edit a property, open it to partner agents and set a maximum markup (say 25%).
3. Partner agent (a second account): **Partner listings**, **Request to offer** that property.
4. Owner: **Partner agents**, lower the cap to 15% and **Approve**.
5. Partner agent: try a 20% markup. It is refused with "The owner allows up to 15%." Save 10%.
6. Guest (a third account, with the property assigned to an agent so it shows): the partner listing appears at the
   marked-up price. Book two nights. Check in the Firebase console that the reservation has a `partner` record
   with the right totals and a `quote`.
7. Owner: end the partnership. The listing disappears for guests; the booking already made keeps its price.
8. Run `npm run test:emulators` and send me any failures.

### Stage 3: notifications, reviews and audit history

What changed:

- **In-app notifications (`notifications`):** Server-only creation via `emitNotifications` in Cloud Functions and Firestore triggers (`onListingWrite`, `onNoticeCreated`, `onNoticeUpdated`, `onHoldRequestWritten`, `onConversationWritten`, `onOwnerOnsiteThreadWritten`, plus booking, link, invite, calendar rule, maintenance block, partner, and review callables). Respects each recipient's `userSettings/{uid}.notifPrefsMap`, skips the actor, and deduplicates unread items with the same `dedupeKey`. Delivery is **in-app only** (browser alerts when tab is open in background; no email or phone push yet).
- **Guest notifications unified:** Server booking decisions write directly to `notifications` (`recipientRole: 'client'`). The client merges unified `notifications` into the guest **Booking updates** feed and stops writing to `clientNotifications` (kept read-only as a legacy archive so existing unread records can still be marked read).
- **Server-verified reviews (`reviews`, `reviewResponses`, `agentReviews`):** Five callables (`submitStayReview`, `submitReviewResponse`, `saveAgentReview`, `deleteAgentReview`, `replyToAgentReview`) enforce completed confirmed stays, one review per stay, rating `1–5`, text caps, owner-agent connection checks, and single reply per review. Pure planning logic lives in `functions/lib/records.js` (unit tested in `src/functionsRecords.test.js`). Direct client writes are blocked.
- **Immutable change history (`auditHistory`):** Written strictly by Cloud Functions and `onListingWrite` / `onHoldRequestWritten` triggers. Readable only by the listing's owner and agent; client create/update/delete are denied. `onListingWrite` also keeps denormalized `ownerId`, `agentId`, and `published` fields on `reviews` and `reviewResponses` synchronized.

### Stage 4: personal settings (`userSettings/{uid}`)

What changed:

- Each signed-in user stores one private settings document (`userSettings/{uid}`) synced across devices via `useSyncedUserSetting`:
  - `notifPrefsMap`: per-category alert choices and browser-alert toggle (no longer falls back to legacy `localStorage` when signed in).
  - `agentSettings`: listing defaults (`currency`, `rate`, `cleaningFee`, `cancellationPolicy`) and agent professional profile (`headline`, `serviceAreas`, `languages`, `yearsExperience`, mirrored alongside `users/{uid}`).
  - `guideMap`: setup-guide hidden flag and visited views.
- Read/write rules require `verified() && userId == uid()`.

### Stage 5b: verified-email enforcement, listing validation, hardening & runbook

What changed:

- **Verified email:** `verified()` (`request.auth != null && request.auth.token.email_verified == true`) is enforced across workspace rules in `firestore.rules`, all rules in `storage.rules`, and `requireAuth` in `functions/index.js` (public `getSharedCatalogue` and `getFieldInvite` remain open; `users` read/create and `publicProfiles` stay `signedIn()` so new signups can verify their email).
- **Listing validation:** `validListingData()` in `firestore.rules` enforces name/type lengths, allowed currencies (`NGN` / `USD`), rate and cleaning-fee caps matching `src/lib/money.js`, `minNights` (`1–90`), boolean flags, `partnerMaxMarkup` (`0–100`), and list caps (`photos <= 20`, `amenities <= 40`).
- **Function hardening:** `setGlobalOptions({ maxInstances: 20 })` is configured globally; `updateReservation` re-checks `dayRules` and `maintenanceBlocks` when a host changes stay dates.
- **Deploy runbook:** Added `functions/docs/deploy-runbook.md` covering pre-flight checks, deploy order, 4-role smoke test, rollback steps, and monitoring.

Not yet run in this environment: `npm run test:emulators` (Java is not installed) and live deploy to `clariva-35369`.

