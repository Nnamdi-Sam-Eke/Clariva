import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ClientSavedView } from './ClientViews';

describe('ClientSavedView', () => {
  it('shows saved listing details and starts booking directly from the saved card', () => {
    const startBookingRequest = vi.fn();
    render(
      <ClientSavedView
        context={{
          listings: [{
            id: 'L1',
            name: 'Palm House',
            type: 'Villa',
            location: 'Lekki',
            rate: 125,
          }],
          bookmarks: ['L1'],
          startBookingRequest,
          toggleBookmark: vi.fn(),
          openListing: vi.fn(),
          go: vi.fn(),
        }}
      />,
    );

    expect(screen.getByText('Villa · Lekki')).toBeTruthy();
    expect(screen.getByText('$125')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Book now' }));
    expect(startBookingRequest).toHaveBeenCalledWith('L1');
  });

  it('marks a removed listing unavailable and lets the prospect remove its bookmark', () => {
    const toggleBookmark = vi.fn();
    render(
      <ClientSavedView
        context={{
          listings: [],
          bookmarks: ['removed-listing'],
          startBookingRequest: vi.fn(),
          toggleBookmark,
          openListing: vi.fn(),
          go: vi.fn(),
        }}
      />,
    );

    expect(screen.getByText('Listing no longer available')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove saved listing' }));
    expect(toggleBookmark).toHaveBeenCalledWith('removed-listing');
  });

  it('shows when a saved listing conflicts with selected dates', () => {
    render(
      <ClientSavedView
        context={{
          listings: [{ id: 'L1', name: 'Palm House', type: 'Villa', rate: 125 }],
          bookmarks: ['L1'],
          RESERVATIONS: [{
            listing: 'L1',
            in: '2030-07-10',
            out: '2030-07-14',
            status: 'confirmed',
          }],
          startBookingRequest: vi.fn(),
          toggleBookmark: vi.fn(),
          openListing: vi.fn(),
          go: vi.fn(),
        }}
      />,
    );

    fireEvent.change(screen.getByLabelText('Saved listing check-in'), { target: { value: '2030-07-11' } });
    fireEvent.change(screen.getByLabelText('Saved listing check-out'), { target: { value: '2030-07-13' } });

    expect(screen.getByText('Unavailable for selected dates')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Book now' }).disabled).toBe(true);
  });
});
