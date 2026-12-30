import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ListingCatalogue from './ListingCatalogue';

const listings = [
  {
    id: 'available',
    name: 'Garden Flat',
    type: 'Apartment',
    location: 'Lagos',
    rate: 100,
    occ: '2 guests',
    amenities: ['Wi-Fi', 'Kitchen'],
    photos: [
      { type: 'image', src: 'first.jpg' },
      { type: 'image', src: 'second.jpg' },
    ],
  },
  {
    id: 'booked',
    name: 'City Villa',
    type: 'Villa',
    location: 'Abuja',
    rate: 250,
  },
];

describe('ListingCatalogue', () => {
  it('filters listings by location, property type, and maximum price', () => {
    render(<ListingCatalogue listings={listings} />);

    fireEvent.change(screen.getByLabelText('Location'), { target: { value: 'lagos' } });
    fireEvent.change(screen.getByLabelText('Property type'), { target: { value: 'Apartment' } });
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'USD' } });
    fireEvent.change(screen.getByLabelText('Max price / night'), { target: { value: '120' } });

    expect(screen.getByText('Garden Flat')).toBeTruthy();
    expect(screen.queryByText('City Villa')).toBeNull();
    expect(screen.getByText('$100')).toBeTruthy();
    expect(screen.getByText('Apartment · Lagos')).toBeTruthy();
    expect(screen.getByText('2 guests occupancy · Wi-Fi · Kitchen')).toBeTruthy();
  });

  it('loads images lazily and advances the photo carousel', () => {
    render(<ListingCatalogue listings={listings} />);

    const card = screen.getByText('Garden Flat').closest('.listing-card');
    const image = within(card).getByRole('img');
    expect(image.getAttribute('loading')).toBe('lazy');
    expect(image.getAttribute('decoding')).toBe('async');
    expect(image.getAttribute('alt')).toBe('Garden Flat photo 1 of 2');

    fireEvent.click(within(card).getByRole('button', { name: 'Next photo' }));
    expect(within(card).getByRole('img').getAttribute('alt')).toBe('Garden Flat photo 2 of 2');
  });

  it('filters out booked listings when availability is requested for selected dates', () => {
    render(
      <ListingCatalogue
        listings={listings}
        reservations={[{ listing: 'booked', in: '2030-07-10', out: '2030-07-14', status: 'confirmed' }]}
      />,
    );

    fireEvent.change(screen.getByLabelText('Check-in'), { target: { value: '2030-07-11' } });
    fireEvent.change(screen.getByLabelText('Check-out'), { target: { value: '2030-07-13' } });
    fireEvent.click(screen.getByLabelText('Available only'));

    expect(screen.getByText('Garden Flat')).toBeTruthy();
    expect(screen.queryByText('City Villa')).toBeNull();
  });
});
