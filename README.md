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
