import { describe, expect, it } from 'vitest';
import {
  addNotifications, clearRead, forRecipient, isNotificationArray, markRead, MAX_NOTIFICATIONS, resolvePrefs, unreadCount,
} from './notifications';

const NOW = '2026-11-25T10:00:00.000Z';
const agent = { role: 'agent', id: 'A1' };
const owner = { role: 'owner', id: 'O1' };
const guest = { role: 'client', id: 'G1' };

describe('notifications', () => {
  it('notifies each recipient once, never the person who caused it', () => {
    const { list, created } = addNotifications([], {
      recipients: [agent, { ...owner, view: 'owner-reservations' }, agent, guest], category: 'bookings', title: 'New request', body: 'Villa', view: 'reservations',
    }, { actor: guest, now: NOW });
    expect(created.map((n) => `${n.recipientRole}:${n.recipientId}`)).toEqual(['agent:A1', 'owner:O1']);
    expect(created[0]).toMatchObject({ view: 'reservations', readAt: null, deliver: { email: true, push: true } });
    expect(created[1].view).toBe('owner-reservations');
    expect(isNotificationArray(list)).toBe(true);
  });

  it('respects each person’s category and channel settings', () => {
    const prefsOf = (r) => (r.role === 'agent' ? { bookings: false, email: true, mobile: true } : { bookings: true, email: false, mobile: true });
    const { created } = addNotifications([], { recipients: [agent, owner], category: 'bookings', title: 'x' }, { prefsOf, now: NOW });
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ recipientRole: 'owner', deliver: { email: false, push: true } });
  });

  it('skips repeats of an unread notification but allows one after it is read', () => {
    const first = addNotifications([], { recipients: [agent], category: 'messages', title: 'm', dedupeKey: 'thread-1' }, { now: NOW });
    const again = addNotifications(first.list, { recipients: [agent], category: 'messages', title: 'm', dedupeKey: 'thread-1' }, { now: NOW });
    expect(again.created).toHaveLength(0);
    const read = markRead(first.list, agent, null, NOW);
    expect(addNotifications(read, { recipients: [agent], category: 'messages', title: 'm', dedupeKey: 'thread-1' }, { now: NOW }).created).toHaveLength(1);
  });

  it('counts, sorts and marks read per person only', () => {
    let list = addNotifications([], { recipients: [agent, owner], category: 'tasks', title: 'a' }, { now: '2026-11-25T09:00:00.000Z' }).list;
    list = addNotifications(list, { recipients: [agent], category: 'tasks', title: 'b' }, { now: '2026-11-25T10:00:00.000Z' }).list;
    expect(unreadCount(list, agent)).toBe(2);
    expect(forRecipient(list, agent).map((n) => n.title)).toEqual(['b', 'a']);
    const id = forRecipient(list, agent)[0].id;
    list = markRead(list, agent, id, NOW);
    expect(unreadCount(list, agent)).toBe(1);
    expect(unreadCount(list, owner)).toBe(1);
    list = markRead(list, agent, null, NOW);
    expect(unreadCount(list, agent)).toBe(0);
    expect(clearRead(list, agent).filter((n) => n.recipientId === 'A1')).toHaveLength(0);
    expect(clearRead(list, agent).filter((n) => n.recipientId === 'O1')).toHaveLength(1);
  });

  it('merges settings in order: defaults, old settings, own choices', () => {
    expect(resolvePrefs({}, agent).bookings).toBe(true);
    expect(resolvePrefs({}, agent, { calendar: false }).calendar).toBe(false);
    expect(resolvePrefs({ 'agent:A1': { calendar: true } }, agent, { calendar: false }).calendar).toBe(true);
  });

  it('ignores unknown categories and caps the feed, dropping read items first', () => {
    expect(addNotifications([], { recipients: [agent], category: 'nope', title: 'x' }).created).toHaveLength(0);
    let list = [];
    for (let i = 0; i < MAX_NOTIFICATIONS; i += 1) {
      list = addNotifications(list, { recipients: [agent], category: 'tasks', title: `n${i}` }, { now: new Date(1700000000000 + i * 1000).toISOString() }).list;
    }
    list = markRead(list, agent, list[0].id, NOW);
    const next = addNotifications(list, { recipients: [agent], category: 'tasks', title: 'newest' }, { now: NOW });
    expect(next.list).toHaveLength(MAX_NOTIFICATIONS);
    expect(next.list.some((n) => n.title === 'n0')).toBe(false);
    expect(next.list.some((n) => n.title === 'newest')).toBe(true);
  });
});
