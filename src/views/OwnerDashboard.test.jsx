import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { OwnerDashboardView } from './OwnerViews';

describe('Owner dashboard tasks summary', () => {
  it('keeps task details collapsed until the owner expands the summary', () => {
    render(
      <OwnerDashboardView
        context={{
          ownerById: () => ({ name: 'Ada Owner' }),
          currentOwner: 'O1',
          ownerListings: [],
          ownerReservations: [],
          pendingOwnerRequests: [],
          go: vi.fn(),
          ownerTasks: [{
            id: 'task-1',
            ownerId: 'O1',
            title: 'Inspect the water heater',
            listingName: 'Palm House',
            dueDate: '2030-07-12',
            status: 'open',
            done: false,
          }],
        }}
      />,
    );

    const summary = screen.getByText('1 open task').closest('summary');
    expect(summary).toBeTruthy();
    expect(summary.parentElement.open).toBe(false);

    fireEvent.click(summary);

    expect(summary.parentElement.open).toBe(true);
    expect(screen.getByText('Inspect the water heater')).toBeTruthy();
    expect(screen.getByText('Palm House · open · due 2030-07-12')).toBeTruthy();
  });
});
