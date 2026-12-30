import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OwnerPartnersView, PartnerListingsView } from './PartnerViews';

const listings = [
  {
    id: 'LN1', name: 'Lekki Studio', ownerId: 'O1', agentId: 'A1', rate: 50000, currency: 'NGN', partnerOpen: true, partnerMaxMarkup: 30, published: true,
  },
  {
    id: 'LU1', name: 'Old Villa', ownerId: 'O1', agentId: 'A1', rate: 220, partnerOpen: true, partnerMaxMarkup: 30, published: true,
  },
];
const offers = [
  {
    id: 'PO1', listingId: 'LN1', ownerId: 'O1', agentId: 'A2', status: 'active', maxMarkup: 30, markupPercent: 20, createdAt: '2030-01-01T00:00:00.000Z',
  },
  {
    id: 'PO2', listingId: 'LU1', ownerId: 'O1', agentId: 'A2', status: 'active', maxMarkup: 30, markupPercent: 10, createdAt: '2030-01-01T00:00:00.000Z',
  },
];
const reservations = [
  {
    id: 'RES-1', guest: 'G1', listing: 'LN1', in: '2030-02-01', out: '2030-02-03', status: 'confirmed', paid: 0, tasks: [],
    partner: { offerId: 'PO1', agentId: 'A2', markupPercent: 20, ownerTotal: 100000, markupTotal: 20000, guestTotal: 120000 },
  },
  {
    id: 'RES-2', guest: 'G1', listing: 'LU1', in: '2030-03-01', out: '2030-03-03', status: 'confirmed', paid: 0, tasks: [],
    partner: { offerId: 'PO2', agentId: 'A2', markupPercent: 10, ownerTotal: 440, markupTotal: 44, guestTotal: 484 },
  },
];
const base = {
  listings, partnerOffers: offers, RESERVATIONS: reservations, fmtDate: (value) => value,
  ownerById: () => ({ name: 'Adaeze' }), guestById: () => ({ name: 'Guest' }), agentById: () => ({ name: 'Tolu' }),
};

describe('Partner screens in two currencies', () => {
  it('shows the agent’s markup per currency and every split in the booking’s own currency', () => {
    render(<PartnerListingsView context={{
      ...base, currentAgent: 'A2', requestPartnership: () => '', savePartnerMarkup: () => '', changePartnership: () => '',
    }} />);
    expect(screen.getByText('₦20,000 + $44')).toBeTruthy();
    const bookings = screen.getByText('Bookings through my offers').closest('.partner-card');
    const [nairaRow, dollarRow] = within(bookings).getAllByRole('listitem');
    expect(within(nairaRow).getByText('₦120,000')).toBeTruthy();
    expect(within(nairaRow).getByText('₦100,000')).toBeTruthy();
    expect(within(dollarRow).getByText('$484')).toBeTruthy();
    expect(screen.getByText('Guests pay ₦60,000 on a ₦50,000 night.', { exact: false })).toBeTruthy();
  });

  it('shows the owner each partner split in the booking’s currency', () => {
    render(<OwnerPartnersView context={{
      ...base, currentOwner: 'O1', answerPartnership: () => '', changePartnership: () => '', agentById: () => ({ name: 'Tolu' }),
    }} />);
    expect(screen.getByText(/guests pay ₦60,000 on a ₦50,000 night/)).toBeTruthy();
    expect(screen.getByText(/guests pay \$242 on a \$220 night/)).toBeTruthy();
    expect(screen.getAllByText('₦20,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('$44').length).toBeGreaterThan(0);
  });
});
