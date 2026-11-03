import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ListingImportView, { parseListingImport, previewListingImport } from './ListingImportView';

describe('listing import parsing and preview', () => {
  it('parses quoted CSV values and maps common headers', () => {
    expect(parseListingImport('title,nightly_rate,area\r\n"Harbour, Loft",180,"Victoria Island"')).toEqual([
      { name: 'Harbour, Loft', rate: '180', location: 'Victoria Island' },
    ]);
  });

  it('identifies existing duplicates and invalid rates before import', () => {
    const preview = previewListingImport([
      { name: 'Palm Court', rate: '95' },
      { name: 'palm court', rate: '120' },
      { name: 'Missing price', rate: '' },
    ], [{ name: 'Existing Home' }]);

    expect(preview.map(({ status }) => status)).toEqual(['ready', 'duplicate', 'error']);
  });

  it('lets the user review rows and imports only valid, non-duplicate listings', async () => {
    const user = userEvent.setup();
    const importListings = vi.fn(() => ({
      created: 1,
      skipped: 0,
      errors: 0,
      message: 'Import as new: 1 created, 0 duplicates skipped, 0 invalid rows.',
    }));
    render(
      <ListingImportView
        context={{
          importListings,
          currentRole: 'agent',
          currentAgent: 'A1',
          currentOwner: 'O1',
          listings: [{ name: 'Existing Home' }],
        }}
      />,
    );

    fireEvent.change(screen.getByRole('textbox', { name: 'Listing data' }), {
      target: {
        value: [
          'name,type,rate,location',
          'New Home,Studio,125,Lekki',
          'Existing Home,Apartment,90,Ikoyi',
          'Bad Rate,Apartment,0,Yaba',
        ].join('\n'),
      },
    });
    await user.click(screen.getByRole('button', { name: 'Review import' }));

    expect(screen.getByText('1 ready · 1 duplicate · 1 need fixing')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Import 1 listing as new' }).disabled).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Import 1 listing as new' }));
    expect(importListings).toHaveBeenCalledWith(
      [expect.objectContaining({ name: 'New Home', rate: 125 })],
      { mode: 'new', ownerId: null, agentId: 'A1' },
    );
    expect(screen.getByText(/Added 1 listing; skipped 0 duplicates and found 0 invalid rows/)).toBeTruthy();
  });
});
