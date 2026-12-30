import { describe, expect, it } from 'vitest';
import {
  HOME_VIEW, buildGuide, guideKey, isGuideMap, readGuideState, shouldShowGuide, updateGuideState,
} from './guide';

describe('buildGuide', () => {
  it('lists each role’s steps with nothing done for a brand-new account', () => {
    expect(buildGuide('owner').steps.map((s) => s.id)).toEqual(['listing', 'agent', 'defaults', 'team']);
    expect(buildGuide('agent').steps.map((s) => s.id)).toEqual(['profile', 'listings', 'catalogue']);
    expect(buildGuide('client').steps.map((s) => s.id)).toEqual(['browse', 'request', 'save']);
    expect(buildGuide('field').steps.map((s) => s.id)).toEqual(['team', 'task', 'inbox']);
    expect(buildGuide('owner')).toMatchObject({ doneCount: 0, total: 4, complete: false });
    expect(buildGuide('nobody')).toMatchObject({ steps: [], total: 0, complete: false });
  });

  it('ticks steps from real data', () => {
    const owner = buildGuide('owner', { hasListing: true, hasDefaults: true });
    expect(owner.steps.filter((s) => s.done).map((s) => s.id)).toEqual(['listing', 'defaults']);
    expect(owner).toMatchObject({ doneCount: 2, total: 4, complete: false });

    const agent = buildGuide('agent', { hasProfile: true, hasListings: true, sharedCatalogue: true });
    expect(agent).toMatchObject({ doneCount: 3, complete: true });

    expect(buildGuide('client', { visitedExplore: true, hasRequest: true }).doneCount).toBe(2);
    expect(buildGuide('field', { hasTeam: true, completedTask: true, visitedInbox: true }).complete).toBe(true);
  });

  it('marks optional steps and gives every step something to do', () => {
    const owner = buildGuide('owner');
    expect(owner.steps.find((s) => s.id === 'team').optional).toBe(true);
    expect(owner.steps.find((s) => s.id === 'listing').optional).toBe(false);
    ['owner', 'agent', 'client', 'field'].forEach((role) => buildGuide(role).steps.forEach((step) => {
      expect(step.cta).toBeTruthy();
      expect(['go', 'add-listing']).toContain(step.action.type);
      if (step.action.type === 'go') expect(step.action.view).toBeTruthy();
    }));
  });
});

describe('remembered state', () => {
  it('starts empty and keys by role and person', () => {
    expect(guideKey('owner', 'O1')).toBe('owner:O1');
    expect(readGuideState({}, 'owner:O1')).toEqual({
      hidden: false, shown: false, visited: {}, marks: {},
    });
    expect(readGuideState(undefined, 'x').hidden).toBe(false);
    expect(readGuideState({ x: { hidden: true, visited: 'bad' } }, 'x')).toMatchObject({ hidden: true, visited: {} });
    expect(isGuideMap({})).toBe(true);
    expect(isGuideMap([])).toBe(false);
    expect(isGuideMap({ a: 'nope' })).toBe(false);
  });

  it('updates one person without touching others, and returns the same map when nothing changes', () => {
    const start = { 'agent:A1': { hidden: true, shown: false, visited: {}, marks: {} } };
    const next = updateGuideState(start, 'client:G1', { visited: { 'client-explore': true } });
    expect(next['agent:A1']).toBe(start['agent:A1']);
    expect(next['client:G1'].visited).toEqual({ 'client-explore': true });
    expect(updateGuideState(next, 'client:G1', { visited: { 'client-explore': true } })).toBe(next);
    expect(updateGuideState(next, 'client:G1', { hidden: false })).toBe(next);
    expect(updateGuideState(next, 'client:G1', { hidden: true })['client:G1'].hidden).toBe(true);
  });
});

describe('shouldShowGuide', () => {
  const fresh = readGuideState({}, 'k');
  it('shows real accounts the guide on their home screen only', () => {
    expect(shouldShowGuide({ demoMode: false, state: fresh, role: 'owner', view: HOME_VIEW.owner })).toBe(true);
    expect(shouldShowGuide({ demoMode: false, state: fresh, role: 'owner', view: 'owner-listings' })).toBe(false);
    expect(shouldShowGuide({ demoMode: false, state: fresh, role: 'agent', view: 'dashboard' })).toBe(true);
    expect(shouldShowGuide({ demoMode: false, state: fresh, role: 'client', view: 'client-booking' })).toBe(true);
    expect(shouldShowGuide({ demoMode: false, state: fresh, role: 'field', view: 'field-today' })).toBe(true);
    expect(shouldShowGuide({ demoMode: false, state: fresh, role: 'stranger', view: 'x' })).toBe(false);
  });
  it('respects hiding, and keeps the offline demo clear unless asked', () => {
    expect(shouldShowGuide({ demoMode: false, state: { ...fresh, hidden: true }, role: 'owner', view: HOME_VIEW.owner })).toBe(false);
    expect(shouldShowGuide({ demoMode: true, state: fresh, role: 'owner', view: HOME_VIEW.owner })).toBe(false);
    expect(shouldShowGuide({ demoMode: true, state: { ...fresh, shown: true }, role: 'owner', view: HOME_VIEW.owner })).toBe(true);
    expect(shouldShowGuide({ demoMode: true, state: { ...fresh, shown: true, hidden: true }, role: 'owner', view: HOME_VIEW.owner })).toBe(false);
  });
});
