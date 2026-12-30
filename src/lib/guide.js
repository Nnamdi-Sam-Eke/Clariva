/**
 * First-run guidance. Each role gets a short "Getting started" checklist on its home screen.
 * Steps tick themselves from real data (a listing exists, a booking was requested, ...); only
 * "has this page been opened" and "was the share link made" need remembering. Pure functions only.
 */

export const GUIDE_ROLES = ['owner', 'agent', 'client', 'field'];

/** The screen each role lands on, which is where the card is shown. */
export const HOME_VIEW = {
  owner: 'owner-dashboard', agent: 'dashboard', client: 'client-booking', field: 'field-today',
};

/** Pages whose first visit counts toward a step. */
export const TRACKED_VIEWS = ['client-explore', 'field-messages'];

const STEPS = {
  owner: [
    {
      id: 'listing', title: 'Add your first listing', detail: 'Choose naira or US dollars, set a nightly rate and add a few photos.', done: (s) => s.hasListing, action: { type: 'add-listing' }, cta: 'Add a listing',
    },
    {
      id: 'agent', title: 'Connect an agent', detail: 'Ask an agent from the directory to manage your property and handle guests.', done: (s) => s.hasConnectedAgent, action: { type: 'go', view: 'owner-agent-directory' }, cta: 'Find an agent',
    },
    {
      id: 'defaults', title: 'Set your booking defaults', detail: 'Choose the currency, price, cleaning fee and cancellation terms new listings start with.', done: (s) => s.hasDefaults, action: { type: 'go', view: 'settings' }, cta: 'Open Settings',
    },
    {
      id: 'team', title: 'Invite on-site staff', detail: 'Cleaners and maintenance get their own simple view of the jobs you give them.', done: (s) => s.hasFieldTeam, action: { type: 'go', view: 'owner-field-team' }, cta: 'Invite staff', optional: true,
    },
  ],
  agent: [
    {
      id: 'profile', title: 'Complete your profile', detail: 'Owners choose agents by their headline, areas and experience.', done: (s) => s.hasProfile, action: { type: 'go', view: 'agent-settings' }, cta: 'Edit profile',
    },
    {
      id: 'listings', title: 'Add or import listings', detail: 'Import a spreadsheet, or connect to an owner in Owner Hub to manage theirs.', done: (s) => s.hasListings, action: { type: 'go', view: 'listing-import' }, cta: 'Import listings',
    },
    {
      id: 'catalogue', title: 'Share your catalogue link', detail: 'Send one link so guests can browse everything you manage.', done: (s) => s.sharedCatalogue, action: { type: 'go', view: 'listings' }, cta: 'Open Listings',
    },
  ],
  client: [
    {
      id: 'browse', title: 'Browse stays', detail: 'Filter by place, price and currency, and see what is open on your dates.', done: (s) => s.visitedExplore, action: { type: 'go', view: 'client-explore' }, cta: 'Explore stays',
    },
    {
      id: 'request', title: 'Pick dates and request a booking', detail: 'Choose check-in and check-out to see the full price, then send your request.', done: (s) => s.hasRequest, action: { type: 'go', view: 'client-explore' }, cta: 'Find a stay',
    },
    {
      id: 'save', title: 'Save a favourite', detail: 'Bookmark places you like so you can come back to them.', done: (s) => s.hasSaved, action: { type: 'go', view: 'client-explore' }, cta: 'Browse stays', optional: true,
    },
  ],
  field: [
    {
      id: 'team', title: 'Join a team', detail: 'Open the invite link an owner or agent sent you. Your teams appear under Homes.', done: (s) => s.hasTeam, action: { type: 'go', view: 'field-properties' }, cta: 'See your homes',
    },
    {
      id: 'task', title: 'Complete a job', detail: 'Open Today, do the job, and tick it off so the owner sees it is done.', done: (s) => s.completedTask, action: { type: 'go', view: 'field-today' }, cta: 'Open Today',
    },
    {
      id: 'inbox', title: 'Check your inbox', detail: 'Owners and agents send job questions and updates here.', done: (s) => s.visitedInbox, action: { type: 'go', view: 'field-messages' }, cta: 'Open Inbox',
    },
  ],
};

/** The checklist for a role: each step with whether it is done, plus counts. */
export function buildGuide(role, signals = {}) {
  const steps = (STEPS[role] || []).map((step) => ({
    id: step.id,
    title: step.title,
    detail: step.detail,
    cta: step.cta,
    action: step.action,
    optional: Boolean(step.optional),
    done: Boolean(step.done(signals)),
  }));
  const doneCount = steps.filter((step) => step.done).length;
  return {
    steps, doneCount, total: steps.length, complete: steps.length > 0 && doneCount === steps.length,
  };
}

export const guideKey = (role, id) => `${role}:${id || 'me'}`;

const EMPTY = { hidden: false, shown: false, visited: {}, marks: {} };

export const isGuideMap = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
  && Object.values(value).every((entry) => entry !== null && typeof entry === 'object' && !Array.isArray(entry));

/** What is remembered for one person in one role. */
export function readGuideState(map, key) {
  const entry = map?.[key];
  if (!entry) return EMPTY;
  return {
    hidden: entry.hidden === true,
    shown: entry.shown === true,
    visited: entry.visited && typeof entry.visited === 'object' ? entry.visited : {},
    marks: entry.marks && typeof entry.marks === 'object' ? entry.marks : {},
  };
}

/** Returns a new map with a change applied to one person's state. Unchanged input is returned as is. */
export function updateGuideState(map, key, change) {
  const current = readGuideState(map, key);
  const next = { ...current, ...change };
  const same = ['hidden', 'shown'].every((field) => next[field] === current[field])
    && JSON.stringify(next.visited) === JSON.stringify(current.visited)
    && JSON.stringify(next.marks) === JSON.stringify(current.marks);
  if (same) return map;
  return { ...(map || {}), [key]: next };
}

/** Real accounts see the guide until they hide it; the offline demo is already full of data, so it only shows when asked for. */
export function shouldShowGuide({ demoMode, state, role, view }) {
  if (!GUIDE_ROLES.includes(role) || view !== HOME_VIEW[role]) return false;
  if (state.hidden) return false;
  return demoMode ? state.shown : true;
}
