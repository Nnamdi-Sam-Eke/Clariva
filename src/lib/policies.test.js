
import { describe, expect, it } from 'vitest';
import { cancellationInfo, describeCancellation } from './policies';

describe('cancellation policies', () => {
  it('flexible is free until the day before check-in', () => {
    expect(cancellationInfo('flexible', '2027-03-10', { now: '2027-03-01T10:00:00Z' })).toEqual({ status: 'free', freeUntil: '2027-03-09', policy: 'flexible' });
    expect(cancellationInfo('flexible', '2027-03-10', { now: '2027-03-09T23:00:00Z' }).status).toBe('free');
    expect(cancellationInfo('flexible', '2027-03-10', { now: '2027-03-10T08:00:00Z' }).status).toBe('expired');
  });

  it('moderate is free until five days before check-in', () => {
    expect(cancellationInfo('moderate', '2027-03-10', { now: '2027-03-01T00:00:00Z' }).freeUntil).toBe('2027-03-05');
    expect(cancellationInfo('moderate', '2027-03-10', { now: '2027-03-06T00:00:00Z' }).status).toBe('expired');
  });

  it('strict is free for 48 hours after booking, only when check-in is 14 or more days away', () => {
    expect(cancellationInfo('strict', '2027-03-20', { bookedAt: '2027-03-01T09:00:00Z', now: '2027-03-02T09:00:00Z' })).toEqual({ status: 'free', freeUntil: '2027-03-03', policy: 'strict' });
    expect(cancellationInfo('strict', '2027-03-20', { bookedAt: '2027-03-01T09:00:00Z', now: '2027-03-05T09:00:00Z' }).status).toBe('expired');
    expect(cancellationInfo('strict', '2027-03-10', { bookedAt: '2027-03-01T09:00:00Z', now: '2027-03-01T10:00:00Z' }).status).toBe('none');
    expect(cancellationInfo('strict', '2027-03-20', { now: '2027-03-01T10:00:00Z' }).status).toBe('none');
  });

  it('falls back to flexible for unknown policies and describes each state in plain words', () => {
    expect(cancellationInfo('nope', '2027-03-10', { now: '2027-03-01T00:00:00Z' }).policy).toBe('flexible');
    expect(describeCancellation({ status: 'free', freeUntil: '2027-03-09' })).toBe('Free cancellation until 2027-03-09');
    expect(describeCancellation({ status: 'expired', freeUntil: '2027-03-09' })).toBe('Free cancellation ended on 2027-03-09');
    expect(describeCancellation({ status: 'none' })).toBe('No free cancellation for this stay');
  });
});
