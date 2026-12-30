import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import GettingStarted from './GettingStarted';
import { buildGuide } from '../lib/guide';

const setup = (guide, props = {}) => {
  const onAction = vi.fn();
  const onHide = vi.fn();
  render(<GettingStarted guide={guide} name="Ada Okafor" onAction={onAction} onHide={onHide} {...props} />);
  return { onAction, onHide };
};

describe('GettingStarted', () => {
  it('welcomes a new person by first name and shows progress', () => {
    setup(buildGuide('owner'));
    expect(screen.getByRole('heading', { name: 'Welcome, Ada — let’s get you set up' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('0 of 4 done');
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('(optional)')).toBeTruthy();
  });

  it('works without a name', () => {
    setup(buildGuide('client'), { name: '' });
    expect(screen.getByRole('heading', { name: 'Welcome — let’s get you set up' })).toBeTruthy();
  });

  it('switches to a plain title once something is done, and says which steps are done', () => {
    setup(buildGuide('owner', { hasListing: true }));
    expect(screen.getByRole('heading', { name: 'Getting started' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('1 of 4 done');
    const [first, second] = screen.getAllByRole('listitem');
    expect(first.textContent).toContain('Add your first listing — done');
    expect(within(first).queryByRole('button')).toBeNull();
    expect(second.textContent).toContain('not done yet');
    expect(within(second).getByRole('button', { name: 'Find an agent: Connect an agent' })).toBeTruthy();
  });

  it('runs a step’s action and can be hidden', async () => {
    const user = userEvent.setup();
    const { onAction, onHide } = setup(buildGuide('agent'));
    await user.click(screen.getByRole('button', { name: 'Edit profile: Complete your profile' }));
    expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ id: 'profile', action: { type: 'go', view: 'agent-settings' } }));
    await user.click(screen.getByRole('button', { name: 'Hide guide' }));
    expect(onHide).toHaveBeenCalled();
  });

  it('says so when everything is done', () => {
    setup(buildGuide('agent', { hasProfile: true, hasListings: true, sharedCatalogue: true }));
    expect(screen.getByRole('heading', { name: 'You’re all set' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toMatch(/stays in Settings/);
    expect(screen.queryAllByRole('button', { name: /:/ })).toHaveLength(0);
  });
});
