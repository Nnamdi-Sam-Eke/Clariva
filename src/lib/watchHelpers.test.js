import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shareFor, startPolling, watchMany } from './watchHelpers';

const snapshot = (rows) => ({ docs: rows.map(([id, data]) => ({ id, data: () => data })) });

describe('watchMany', () => {
  it('waits for every query, then reports one merged list without duplicates', () => {
    const listeners = [];
    const stops = [vi.fn(), vi.fn()];
    const subscribe = vi.fn((query, onNext) => { listeners.push(onNext); return stops[listeners.length - 1]; });
    const onChange = vi.fn();
    const stop = watchMany(['mine', 'partner'], { subscribe, map: (entry) => ({ id: entry.id, ...entry.data }) }, onChange, vi.fn());

    listeners[1](snapshot([['B', { n: 'partner B' }], ['A', { n: 'partner A' }]]));
    expect(onChange).not.toHaveBeenCalled(); // the first query has not answered yet
    listeners[0](snapshot([['A', { n: 'mine A' }]]));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toEqual([{ id: 'A', n: 'partner A' }, { id: 'B', n: 'partner B' }]);

    listeners[0](snapshot([['A', { n: 'mine A changed' }], ['C', { n: 'mine C' }]]));
    expect(onChange.mock.calls[1][0].map((entry) => entry.id).sort()).toEqual(['A', 'B', 'C']);
    stop();
    expect(stops[0]).toHaveBeenCalled();
    expect(stops[1]).toHaveBeenCalled();
  });

  it('passes errors on and works with a single query', () => {
    const onError = vi.fn();
    let next;
    watchMany(['only'], { subscribe: (query, ok, fail) => { next = ok; fail(new Error('denied')); return () => {}; }, map: (entry) => entry.id }, vi.fn(), onError);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'denied' }));
    const onChange = vi.fn();
    watchMany(['only'], { subscribe: (query, ok) => { ok(snapshot([['X', {}]])); return () => {}; }, map: (entry) => entry.id }, onChange, vi.fn());
    expect(onChange).toHaveBeenCalledWith(['X']);
    expect(next).toBeTypeOf('function');
  });
});

describe('shareFor', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('makes one call for several asks close together, and asks again later or after a failure', async () => {
    const fetcher = vi.fn().mockResolvedValue('answer');
    const shared = shareFor(fetcher, 3000);
    await Promise.all([shared(), shared(), shared()]);
    expect(fetcher).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3500);
    await shared();
    expect(fetcher).toHaveBeenCalledTimes(2);

    const flaky = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('fine');
    const retry = shareFor(flaky, 3000);
    await expect(retry()).rejects.toThrow('offline');
    await expect(retry()).resolves.toBe('fine');
  });
});

describe('startPolling', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const settle = async () => { await vi.advanceTimersByTimeAsync(0); };

  it('asks at once, then every interval and whenever the page comes back into view', async () => {
    const target = new EventTarget();
    const fetcher = vi.fn().mockResolvedValue({ n: 1 });
    const onResult = vi.fn();
    const stop = startPolling(fetcher, onResult, vi.fn(), { intervalMs: 1000, target });
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith({ n: 1 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    target.dispatchEvent(new Event('focus'));
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(3);
    stop();
    await vi.advanceTimersByTimeAsync(5000);
    target.dispatchEvent(new Event('focus'));
    await settle();
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('does not start a second call while one is still running', async () => {
    let release;
    const fetcher = vi.fn(() => new Promise((resolve) => { release = resolve; }));
    const stop = startPolling(fetcher, vi.fn(), vi.fn(), { intervalMs: 1000, target: null });
    await vi.advanceTimersByTimeAsync(3500);
    expect(fetcher).toHaveBeenCalledTimes(1);
    release('done');
    await settle();
    await vi.advanceTimersByTimeAsync(1000);
    expect(fetcher).toHaveBeenCalledTimes(2);
    stop();
  });

  it('reports a failure, keeps going, and stays quiet after being stopped', async () => {
    const onError = vi.fn();
    const onResult = vi.fn();
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('ok');
    const stop = startPolling(fetcher, onResult, onError, { intervalMs: 1000, target: null });
    await settle();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'offline' }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(onResult).toHaveBeenCalledWith('ok');
    stop();
    onResult.mockClear();
    await vi.advanceTimersByTimeAsync(5000);
    expect(onResult).not.toHaveBeenCalled();
  });
});
