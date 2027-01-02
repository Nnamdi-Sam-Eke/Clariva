import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { reservedAsStays, useServerCalendars } from './serverCalendars';

const rule = (id, listing, extra = {}) => ({
  id, listing, kind: 'block', in: '2030-03-10', out: '2030-03-12', ...extra,
});
const manager = (listing, rules = [], maintenance = []) => ({
  manage: true, rules, maintenance, reserved: [],
});
const guest = (reserved = [], rules = []) => ({
  manage: false, rules, maintenance: [], reserved,
});

function fakeApi(calendars) {
  const store = { ...calendars };
  return {
    store,
    getListingCalendars: vi.fn(async (ids) => Object.fromEntries(ids.filter((id) => store[id]).map((id) => [id, store[id]]))),
    saveDayRules: vi.fn(async ({ listingId, set, remove }) => {
      const current = store[listingId].rules.filter((entry) => !remove.includes(entry.id));
      set.forEach((entry) => { const at = current.findIndex((c) => c.id === entry.id); if (at >= 0) current[at] = entry; else current.push(entry); });
      store[listingId] = { ...store[listingId], rules: current };
    }),
    saveMaintenanceBlocks: vi.fn(async () => {}),
  };
}
const render = (props) => renderHook((current) => useServerCalendars({ enabled: true, listingIds: ['L1'], ...current }), { initialProps: props });

describe('reservedAsStays', () => {
  it('turns taken dates on other people’s properties into stays, and ignores properties you run', () => {
    const stays = reservedAsStays({ L1: guest([{ in: '2030-01-01', out: '2030-01-03' }]), L2: manager('L2') });
    expect(stays).toEqual([expect.objectContaining({
      id: 'RESERVED-L1-0', listing: 'L1', in: '2030-01-01', out: '2030-01-03', status: 'confirmed', guest: '', channel: 'Reserved', reservedRange: true,
    })]);
    expect(reservedAsStays({})).toEqual([]);
  });
});

describe('useServerCalendars', () => {
  it('loads the calendars and flattens rules, blocks and taken dates', async () => {
    const api = fakeApi({
      L1: manager('L1', [rule('R1', 'L1', { note: 'mine' })], [{ id: 'M1', listing: 'L1', in: '2030-05-01', out: '2030-05-02' }]),
      L2: guest([{ in: '2030-06-01', out: '2030-06-02' }], [rule('R2', 'L2')]),
    });
    const { result } = render({ api, listingIds: ['L2', 'L1'] });
    expect(result.current.ready).toBe(false);
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.dayRules.map((entry) => entry.id).sort()).toEqual(['R1', 'R2']);
    expect(result.current.dayRules.find((entry) => entry.id === 'R1').note).toBe('mine');
    expect(result.current.maintenanceBlocks.map((entry) => entry.id)).toEqual(['M1']);
    expect(result.current.reserved).toHaveLength(1);
    expect(result.current.error).toBe('');
  });

  it('asks for at most 20 properties at a time and drops ones the server does not return', async () => {
    const ids = Array.from({ length: 45 }, (_, index) => `L${index}`);
    const calendars = Object.fromEntries(ids.filter((id) => id !== 'L7').map((id) => [id, manager(id, [rule(`R-${id}`, id)])]));
    const api = fakeApi(calendars);
    const { result } = render({ api, listingIds: ids });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(api.getListingCalendars.mock.calls.map(([group]) => group.length).sort((a, b) => a - b)).toEqual([5, 20, 20]);
    expect(result.current.dayRules).toHaveLength(44);
  });

  it('shows a change at once and saves it, grouped by property', async () => {
    const api = fakeApi({ L1: manager('L1', [rule('R1', 'L1')]), L2: manager('L2', [rule('R2', 'L2')]) });
    const { result } = render({ api, listingIds: ['L1', 'L2'] });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setDayRules((previous) => [
      ...previous.filter((entry) => entry.id !== 'R2'),
      rule('R3', 'L1', { kind: 'rate', rate: 90000 }),
    ]));
    expect(result.current.dayRules.map((entry) => entry.id).sort()).toEqual(['R1', 'R3']);
    await waitFor(() => expect(api.saveDayRules).toHaveBeenCalledTimes(2));
    const calls = Object.fromEntries(api.saveDayRules.mock.calls.map(([payload]) => [payload.listingId, payload]));
    expect(calls.L1.set.map((entry) => entry.id)).toEqual(['R3']);
    expect(calls.L1.remove).toEqual([]);
    expect(calls.L2.set).toEqual([]);
    expect(calls.L2.remove).toEqual(['R2']);
    await waitFor(() => expect(api.store.L2.rules).toEqual([]));
  });

  it('splits a big change into several saves', async () => {
    const api = fakeApi({ L1: manager('L1') });
    const { result } = render({ api });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setDayRules(Array.from({ length: 120 }, (_, index) => rule(`R${index}`, 'L1'))));
    await waitFor(() => expect(api.saveDayRules).toHaveBeenCalledTimes(3));
    expect(api.saveDayRules.mock.calls.map(([payload]) => payload.set.length)).toEqual([50, 50, 20]);
  });

  it('saves maintenance blocks through their own function', async () => {
    const api = fakeApi({ L1: manager('L1') });
    const { result } = render({ api });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setMaintenanceBlocks([{ id: 'M1', listing: 'L1', in: '2030-05-01', out: '2030-05-02', reason: 'Paint' }]));
    await waitFor(() => expect(api.saveMaintenanceBlocks).toHaveBeenCalledWith({
      listingId: 'L1', set: [expect.objectContaining({ id: 'M1' })], remove: [],
    }));
    expect(api.saveDayRules).not.toHaveBeenCalled();
  });

  it('puts the calendar back and says so when the server refuses a change', async () => {
    const api = fakeApi({ L1: manager('L1', [rule('R1', 'L1')]) });
    api.saveDayRules.mockRejectedValueOnce(new Error('Enter a nightly price between 1 and 50,000,000.'));
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { result } = render({ api });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setDayRules((previous) => [...previous, rule('R2', 'L1', { kind: 'rate', rate: 999999999 })]));
    expect(result.current.dayRules).toHaveLength(2);
    await waitFor(() => expect(result.current.error).toBe('Enter a nightly price between 1 and 50,000,000.'));
    await waitFor(() => expect(result.current.dayRules.map((entry) => entry.id)).toEqual(['R1']));
    quiet.mockRestore();
  });

  it('does nothing when nothing changed, and nothing at all when switched off', async () => {
    const api = fakeApi({ L1: manager('L1', [rule('R1', 'L1')]) });
    const { result } = render({ api });
    await waitFor(() => expect(result.current.ready).toBe(true));
    act(() => result.current.setDayRules((previous) => [...previous]));
    expect(api.saveDayRules).not.toHaveBeenCalled();

    const off = render({ api, enabled: false });
    expect(off.result.current.ready).toBe(true);
    expect(off.result.current.dayRules).toEqual([]);
    act(() => off.result.current.setDayRules([rule('R9', 'L1')]));
    expect(api.saveDayRules).not.toHaveBeenCalled();
  });

  it('reports a failed load, and looks again when the page comes back into view', async () => {
    const api = fakeApi({ L1: manager('L1', [rule('R1', 'L1')]) });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    api.getListingCalendars.mockRejectedValueOnce(new Error('offline'));
    const { result } = render({ api });
    await waitFor(() => expect(result.current.error).toMatch(/could not be loaded/));
    expect(result.current.ready).toBe(true);
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(result.current.dayRules.map((entry) => entry.id)).toEqual(['R1']));
    api.store.L1 = manager('L1', [rule('R1', 'L1'), rule('R5', 'L1')]);
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(result.current.dayRules).toHaveLength(2));
    quiet.mockRestore();
  });

  it('follows a change in the list of properties', async () => {
    const api = fakeApi({ L1: manager('L1', [rule('R1', 'L1')]), L2: manager('L2', [rule('R2', 'L2')]) });
    const { result, rerender } = render({ api, listingIds: ['L1'] });
    await waitFor(() => expect(result.current.dayRules.map((entry) => entry.id)).toEqual(['R1']));
    rerender({ api, listingIds: ['L2'] });
    await waitFor(() => expect(result.current.dayRules.map((entry) => entry.id)).toEqual(['R2']));
  });

  it('degrades cleanly without an error banner when Cloud Functions are unavailable', async () => {
    const api = fakeApi({});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const internalErr = Object.assign(new Error('internal'), { code: 'functions/internal' });
    api.getListingCalendars.mockRejectedValueOnce(internalErr);
    const { result } = render({ api });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.error).toBe('');
    expect(result.current.dayRules).toEqual([]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

