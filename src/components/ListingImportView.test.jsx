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

  it('applies a default currency, honours a currency column and rejects unknown ones', () => {
    const rows = [
      { name: 'Lekki Studio', rate: '45000' },
      { name: 'Harbour Loft', rate: '180', currency: 'usd' },
      { name: 'Mystery', rate: '100', currency: 'euro' },
      { name: 'Too Pricey', rate: '150000', currency: 'USD' },
      { name: 'Penthouse', rate: '90000000' },
    ];
    const preview = previewListingImport(rows, [], { defaultCurrency: 'NGN' });
    expect(preview.map(({ currency }) => currency)).toEqual(['NGN', 'USD', 'NGN', 'USD', 'NGN']);
    expect(preview.map(({ status }) => status)).toEqual(['ready', 'ready', 'error', 'error', 'error']);
    expect(preview[2].issue).toMatch(/NGN \(naira\) or USD/);
    expect(preview[3].issue).toMatch(/\$1 and \$100,000/);
    expect(preview[4].issue).toMatch(/₦1 and ₦50,000,000/);
    expect(previewListingImport([{ name: 'Old', rate: '95' }], [])[0].currency).toBe('NGN');
    expect(parseListingImport('name,rate,currency\r\nA,100,USD')).toEqual([{ name: 'A', rate: '100', currency: 'USD' }]);
  });

  it('imports with the chosen default currency', async () => {
    const user = userEvent.setup();
    const importListings = vi.fn(() => ({
      created: 1, skipped: 0, errors: 0, message: 'Import as new: 1 created, 0 duplicates skipped, 0 invalid rows.',
    }));
    render(<ListingImportView context={{
      importListings, currentRole: 'agent', currentAgent: 'A1', currentOwner: 'O1', listings: [],
    }} />);
    expect(screen.getByLabelText('Default currency').value).toBe('NGN');
    await user.selectOptions(screen.getByLabelText('Default currency'), 'USD');
    fireEvent.change(screen.getByRole('textbox', { name: 'Listing data' }), { target: { value: 'name,rate\nNew Home,125' } });
    await user.click(screen.getByRole('button', { name: 'Review import' }));
    expect(screen.getByText('$125')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Import 1 listing as new' }));
    expect(importListings).toHaveBeenCalledWith(
      [expect.objectContaining({ name: 'New Home', rate: 125, currency: 'USD' })],
      { mode: 'new', ownerId: null, agentId: 'A1' },
    );
  });
});
