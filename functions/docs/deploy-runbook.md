# Clariva Firebase Deploy Runbook

Applies to Firebase project **`clariva-35369`** (recommended: test on a separate staging project before production).

## 1. Pre-flight checks

Run locally before every deployment:

```bash
# Syntax check Cloud Functions and shared planners
node --check functions/index.js
node --check functions/lib/records.js
node --check functions/lib/invites.js
node --check functions/lib/links.js
node --check functions/lib/partners.js
node --check functions/lib/pricing.js

# Unit and component tests (includes rulesGuard.test.js)
npm test

# Firebase rules & functions emulator suite (requires Java 17+)
npm run test:emulators

# Production web build
npm run build
```

Verify:
- `src/legal/content.js` has all `[bracketed]` placeholders filled in before setting `LEGAL_IS_DRAFT = false`.
- `functions/package.json` dependencies are installed (`npm --prefix functions ci` if changed).
- Active Firebase project matches target: `firebase use` (`clariva-35369` or your staging alias).
- **For live OneSignal Web Push:**
  1. Create a free app in [OneSignal](https://onesignal.com/) → choose **Web** platform (**Typical Site** or **Custom Code**), enter your live Clariva HTTPS URL, and confirm `OneSignalSDKWorker.js` is served at `/OneSignalSDKWorker.js`.
  2. Copy your **App ID** and set `VITE_ONESIGNAL_APP_ID=<app-id>` in your web build environment.
  3. Store your **REST API Key** as a Firebase secret (never in client code):
     ```bash
     firebase functions:secrets:set ONESIGNAL_REST_API_KEY
     ```
  4. Set `ONESIGNAL_APP_ID=<app-id>` (and optional `APP_URL=https://your-clariva-domain.com` for click-to-open links) in `functions/.env` before running `firebase deploy --only functions`.
  5. On iPhone/iPad, users must tap **Share → Add to Home Screen** before enabling push alerts.

## 2. Deploy order

Always deploy in this order so new clients never hit missing rules, indexes, or functions:

1. **Firestore indexes** (wait until index build completes in Console if adding new composite indexes):
   ```bash
   firebase deploy --only firestore:indexes
   ```
2. **Firestore & Storage security rules**:
   ```bash
   firebase deploy --only firestore:rules,storage
   ```
3. **Cloud Functions** (includes v2 callables, triggers, and `maxInstances: 20`):
   ```bash
   firebase deploy --only functions
   ```
4. **Web app** (via Firebase Hosting or your configured host):
   ```bash
   firebase deploy --only hosting
   ```

> **First deploy note for Stage 3 + 5b:** Deploying `firestore:rules` and `functions` back-to-back is important because clients stop writing directly to `notifications`, `reviews`, `reviewResponses`, `agentReviews`, and `auditHistory`, and unverified emails are blocked from workspace reads/writes.

## 3. Post-deploy 4-role smoke test (two browsers / incognito)

Use separate accounts for each role and **verify every email** before testing workspace access:

1. **Email verification gate (Stage 5b)**
   - Sign up a new test user **without** clicking the verification link.
   - Confirm they land on the verify-email screen and cannot read `listings`, `reservations`, or write `userSettings` directly.
2. **Owner**
   - Create a listing; confirm invalid rate (`<= 0` or above currency cap `50,000,000 NGN` / `100,000 USD`) is rejected.
   - Request agent management (`requestAgentManagement`); confirm the agent receives an in-app bell notification (`team`).
   - Edit listing price/name; confirm `auditHistory` logs `listing-updated` and the connected agent receives a `calendar` bell notification.
   - Open **Settings**, update notification switches and listing defaults, refresh on a second device/browser, confirm settings persist via `userSettings/{uid}`.
   - Open **Field team**, create an invite link.
3. **Agent**
   - Accept the owner's management request; confirm owner receives a bell notification and `auditHistory` logs `agent-assigned`.
   - Save day rules / maintenance blocks; confirm `auditHistory` logs the change and owner receives a bell notification.
   - Update professional profile (headline, areas, languages, years); confirm it persists across devices.
   - Request a date hold; owner approves/declines; confirm both `auditHistory` and bell notification record it.
   - Test partner flow: request partnership -> owner approves -> set markup -> check notifications and `auditHistory`.
   - Reply once to a guest review and once to an owner review of the agent; confirm a second reply is refused.
4. **Guest (`client`)**
   - Submit a booking request; agent accepts or declines.
   - Confirm the guest sees the update in **both** the Bell inbox (`notifications`) and **Booking updates** (`clientNotifications` unified view), and marking it read clears the badge.
   - Attempt to submit a review on a future or unconfirmed stay; confirm the server rejects it.
   - Submit a review on a completed confirmed stay; confirm a duplicate review is rejected and owner/agent receive a `reviews` bell notification.
   - Send a chat message; confirm the agent receives a `messages` bell notification (deduplicated while unread).
5. **Field worker (`field`)**
   - Accept the owner's invite link after verifying email; confirm owner receives a `team` bell notification.
   - Confirm direct Firestore reads to `listings` and `reservations` are denied; workspace loads via `getFieldWorkspace`.
   - Complete an assigned stay task and send an on-site message; confirm owner receives notifications.
6. **Hardening checks**
   - Confirm direct client writes to `notifications` (create), `reviews`, `reviewResponses`, `agentReviews`, and `auditHistory` fail with `permission-denied`.
   - Confirm `Storage` rejects unverified users and files over size/type limits.

## 4. Rollback

- **Web app**: Roll back to the previous release in Firebase Hosting console (or redeploy previous git tag).
- **Security rules**: Restore the previous `firestore.rules` / `storage.rules` from git and redeploy:
  ```bash
  firebase deploy --only firestore:rules,storage
  ```
- **Cloud Functions**: Redeploy from the previous known-good commit:
  ```bash
  firebase deploy --only functions
  ```
  If a single trigger causes runaway loops or errors, temporarily pause or delete it via:
  ```bash
  firebase functions:delete <functionName>
  ```
- **Data**: `auditHistory` is append-only; do not delete records during normal rollback. Restore Firestore only via scheduled GCP/Firestore export backups if a destructive data issue occurred.

## 5. Monitoring after deploy

- Check **Cloud Functions logs** (`firebase functions:log --only onListingWrite,submitStayReview,createReservation`) for permission, validation, or trigger errors.
- Check **Firestore Usage** tab for unexpected read spikes (especially `onListingWrite` metadata syncs when a listing changes `ownerId`, `agentId`, or `published`).
- Check **Cloud Functions metrics** to verify `maxInstances: 20` is protecting cost and latency.
