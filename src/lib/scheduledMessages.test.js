import { describe, expect, it } from 'vitest';
import {
  computeTriggerDateTime,
  findDueDeliveries,
  renderScheduledTemplate,
  validateScheduledDraft,
} from './scheduledMessages';

describe('scheduledMessages', () => {
  it('renders template placeholders cleanly', () => {
    const out = renderScheduledTemplate(
      'Hi {{guestName}}, welcome to {{listingName}}! Wi-Fi: {{wifiName}} ({{wifiPassword}})',
      { guestName: 'Amara', listingName: 'Villa Lagos', wifiName: 'Villa5G', wifiPassword: 'secret' },
    );
    expect(out).toBe('Hi Amara, welcome to Villa Lagos! Wi-Fi: Villa5G (secret)');
  });

  it('validates drafts accurately', () => {
    expect(validateScheduledDraft({ title: '', body: 'Hi', audience: 'guest', trigger: 'one_time', sendAt: '2027-02-01T10:00' })).toMatch(/label/i);
    expect(validateScheduledDraft({ title: 'Note', body: 'Hi', audience: 'owner', trigger: 'before_check_in' })).toMatch(/one-time/i);
    expect(validateScheduledDraft({ title: 'Note', body: 'Hi', audience: 'agent', trigger: 'one_time', sendAt: '2027-02-01T10:00' })).toBe('');
  });

  it('computes stay-triggered send dates and times', () => {
    const stay = { id: 'R1', in: '2027-05-10', out: '2027-05-14' };
    expect(computeTriggerDateTime({ trigger: 'before_check_in', offsetDays: 2, sendTime: '12:00' }, stay).getDate()).toBe(8);
    expect(computeTriggerDateTime({ trigger: 'on_check_in', offsetDays: 0, sendTime: '15:00' }, stay).getDate()).toBe(10);
    expect(computeTriggerDateTime({ trigger: 'after_check_out', offsetDays: 1, sendTime: '11:00' }, stay).getDate()).toBe(15);
  });

  it('finds due one-time and stay-triggered messages and deduplicates sentKeys', () => {
    const listings = [{ id: 'L1', name: 'Villa Lagos', ownerId: 'O1', agentId: 'A1', guestGuide: { checkIn: '14:00', checkOut: '11:00' } }];
    const guests = [{ id: 'G1', name: 'Sarah' }];
    const agents = [{ id: 'A1', name: 'Sam' }];
    const reservations = [{ id: 'R1', listing: 'L1', guest: 'G1', in: '2027-05-10', out: '2027-05-12', status: 'confirmed' }];
    const schedules = [
      {
        id: 'S1',
        title: 'Pre-arrival',
        audience: 'guest',
        trigger: 'before_check_in',
        offsetDays: 1,
        sendTime: '12:00',
        body: 'Hi {{guestName}}, see you at {{listingName}} at {{checkInTime}}',
        ownerId: 'O1',
        status: 'active',
        sentKeys: [],
      },
      {
        id: 'S2',
        title: 'Agent ping',
        audience: 'agent',
        recipientId: 'A1',
        trigger: 'one_time',
        sendAt: '2027-05-09T10:00',
        body: 'Ping {{agentName}} about {{listingName}}',
        listingId: 'L1',
        ownerId: 'O1',
        status: 'active',
        sentKeys: [],
      },
      {
        id: 'S3',
        title: 'Paused',
        audience: 'agent',
        recipientId: 'A1',
        trigger: 'one_time',
        sendAt: '2027-05-09T10:00',
        body: 'Should not fire',
        status: 'paused',
        sentKeys: [],
      },
    ];

    const due = findDueDeliveries({
      schedules, reservations, listings, guests, owners: [], agents, now: new Date('2027-05-09T13:00:00'),
    });
    expect(due).toHaveLength(2);
    expect(due[0].renderedBody).toContain('Hi Sarah, see you at Villa Lagos at 14:00');
    expect(due[1].renderedBody).toContain('Ping Sam about Villa Lagos');

    const deduped = findDueDeliveries({
      schedules: schedules.map((s) => (s.id === 'S1' ? { ...s, sentKeys: [due[0].deliveryKey] } : s)),
      reservations, listings, guests, owners: [], agents, now: new Date('2027-05-09T13:00:00'),
    });
    expect(deduped).toHaveLength(1);
    expect(deduped[0].schedule.id).toBe('S2');
  });
});
