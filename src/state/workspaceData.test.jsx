import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LISTINGS } from '../data';

const firestoreApi = vi.hoisted(() => ({
  createCloudReservation: vi.fn(),
  decideCloudReservation: vi.fn(),
  deleteListing: vi.fn(),
  saveListing: vi.fn(),
  updateCloudReservation: vi.fn(),
  watchWorkspaceListings: vi.fn(),
  watchWorkspaceReservations: vi.fn(),
}));

vi.mock('../lib/firestoreApi', () => firestoreApi);

import { useWorkspaceData } from './workspaceData';

describe('useWorkspaceData', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    firestoreApi.watchWorkspaceListings.mockImplementation(({ onChange }) => {
      onChange([LISTINGS[0]]);
      return vi.fn();
    });
    firestoreApi.watchWorkspaceReservations.mockImplementation(({ onChange }) => {
      onChange([]);
      return vi.fn();
    });
    firestoreApi.saveListing.mockResolvedValue(undefined);
  });

  it('restores a listing when its cloud deletion fails', async () => {
    firestoreApi.deleteListing.mockRejectedValue(new Error('Delete failed'));
    const onCloudError = vi.fn();
    const { result } = renderHook(() => useWorkspaceData({
      cloudEnabled: true,
      role: 'agent',
      profileId: LISTINGS[0].agentId,
      uid: 'user-1',
      onCloudError,
    }));

    await waitFor(() => expect(result.current.cloudReady).toBe(true));
    act(() => {
      result.current.setListings((listings) => listings.filter(({ id }) => id !== LISTINGS[0].id));
    });

    await waitFor(() => expect(result.current.listings).toEqual([LISTINGS[0]]));
    expect(result.current.cloudSyncError).toBe('Delete failed');
    expect(onCloudError).toHaveBeenCalledWith(expect.objectContaining({ message: 'Delete failed' }));
  });
});
