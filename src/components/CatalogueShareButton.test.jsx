import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CatalogueShareButton from './CatalogueShareButton';

describe('CatalogueShareButton', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it('creates a catalogue URL and copies it to the clipboard', async () => {
    const createLink = vi.fn().mockResolvedValue('share-token-123456');
    render(<CatalogueShareButton createLink={createLink} listings={[{ id: 'L1' }]} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy catalogue link' }));

    const link = await screen.findByRole('textbox', { name: 'Shared catalogue link' });
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(link.value));
    expect(link.value).toContain('?catalogue=share-token-123456');
    expect((await screen.findByRole('status')).textContent).toContain('Catalogue link copied.');
  });

  it('shows an explicit message when link creation fails', async () => {
    render(
      <CatalogueShareButton
        createLink={vi.fn().mockRejectedValue(new Error('Sign in to share.'))}
        listings={[{ id: 'L1' }]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Copy catalogue link' }));

    expect((await screen.findByRole('alert')).textContent).toContain('Sign in to share.');
  });
});
