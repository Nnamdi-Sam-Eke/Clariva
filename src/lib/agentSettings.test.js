import { describe, expect, it } from 'vitest';
import {
  isSettingsMap, newListingDefaults, readListingDefaults, readProfessionalFields,
} from './agentSettings';

describe('agent settings', () => {
  it('validates listing defaults', () => {
    expect(readListingDefaults({
      rate: '150', cleaningFee: '25', minNights: '2', cancellationPolicy: 'strict', instantBook: true, currency: 'USD',
    }).value).toEqual({
      rate: 150, currency: 'USD', cleaningFee: 25, minNights: 2, cancellationPolicy: 'strict', instantBook: true,
    });
    expect(readListingDefaults({ rate: '', cleaningFee: '', minNights: '', cancellationPolicy: 'nope', instantBook: false }).value)
      .toEqual({ rate: 50000, currency: 'NGN', cleaningFee: 0, minNights: 1, cancellationPolicy: 'flexible', instantBook: false });
    expect(readListingDefaults({ rate: '0' }).error).toMatch(/between ₦1 and ₦50,000,000/);
    expect(readListingDefaults({ rate: '150000', currency: 'USD' }).error).toMatch(/between \$1 and \$100,000/);
    expect(readListingDefaults({ rate: '150000', currency: 'NGN' }).error).toBe(undefined);
    expect(readListingDefaults({ rate: '100', currency: 'EUR' }).error).toMatch(/naira or US dollars/);
    expect(readListingDefaults({ rate: '100', minNights: '0' }).error).toMatch(/Minimum stay/);
    expect(readListingDefaults({ rate: '100', cleaningFee: '-5' }).error).toMatch(/Cleaning fee/);
  });

  it('reads a settings map and picks one agent’s defaults', () => {
    expect(isSettingsMap({ A1: { listingDefaults: { rate: 90 } } })).toBe(true);
    expect(isSettingsMap([])).toBe(false);
    expect(isSettingsMap({ A1: 3 })).toBe(false);
    // Defaults saved before currencies existed were dollar prices.
    expect(newListingDefaults({ A1: { listingDefaults: { rate: 90 } } }, 'A1')).toEqual({ rate: 90, currency: 'USD' });
    expect(newListingDefaults({ A1: { listingDefaults: { rate: 90000, currency: 'NGN' } } }, 'A1')).toEqual({ rate: 90000, currency: 'NGN' });
    expect(newListingDefaults({}, 'A1')).toEqual({});
  });

  it('validates professional profile fields', () => {
    expect(readProfessionalFields({ headline: ' Lekki specialist ', yearsExperience: '6' }).value)
      .toMatchObject({ headline: 'Lekki specialist', yearsExperience: 6 });
    expect(readProfessionalFields({ yearsExperience: '' }).value.yearsExperience).toBeNull();
    expect(readProfessionalFields({ yearsExperience: '-1' }).error).toMatch(/0 to 60/);
    expect(readProfessionalFields({ headline: 'x'.repeat(300) }).value.headline).toHaveLength(100);
  });
});

import { buildAgentExport } from './agentSettings';

describe('agent data export', () => {
  it('includes only what this agent manages and leaves out guest-guide secrets', () => {
    const data = buildAgentExport({
      agent: { id: 'A1', name: 'Sam' },
      listings: [
        { id: 'L1', agentId: 'A1', name: 'Villa', guestGuide: { wifiPassword: 'secret' } },
        { id: 'L2', agentId: 'A2', name: 'Other' },
      ],
      reservations: [{ id: 'R1', listing: 'L1' }, { id: 'R2', listing: 'L2' }],
      dayRules: [{ id: 'D1', listing: 'L1' }, { id: 'D2', listing: 'L2' }],
      reviews: [{ id: 'V1', agentId: 'A1' }, { id: 'V2', agentId: 'A2' }],
      now: '2026-11-23T10:00:00.000Z',
    });
    expect(data.listings).toEqual([{ id: 'L1', agentId: 'A1', name: 'Villa' }]);
    expect(data.reservations.map((r) => r.id)).toEqual(['R1']);
    expect(data.dayRules.map((r) => r.id)).toEqual(['D1']);
    expect(data.ownerReviews.map((r) => r.id)).toEqual(['V1']);
    expect(JSON.stringify(data)).not.toContain('secret');
  });
});
