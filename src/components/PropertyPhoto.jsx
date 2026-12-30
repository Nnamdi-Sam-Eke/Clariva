import Icon from './Icon';

/** First real photo of a listing (Airbnb-style card image). Falls back to the soft tinted tile. */
export function firstListingPhoto(listing) {
  return (listing?.photos || []).find((photo) => photo?.type === 'image' && photo.src) || null;
}

export default function PropertyPhoto({ listing, className = 'property-photo', children = null }) {
  const photo = firstListingPhoto(listing);
  const count = (listing?.photos || []).filter((item) => item?.type === 'image' && item.src).length;
  return (
    <span className={`${className} ${photo ? 'has-photo' : 'no-photo'}`}>
      {photo ? (
        <img src={photo.src} alt={`${listing.name} — ${photo.label || 'photo'}`} loading="lazy" decoding="async" />
      ) : (
        <span className="property-photo-empty" aria-hidden="true">
          <Icon name="home2" />
          <small data-text={listing?.photos?.[0]?.label || 'Photos coming soon'} />
        </span>
      )}
      {count > 1 && <span className="property-photo-count" aria-hidden="true" data-text={`${count} photos`} />}
      {children}
    </span>
  );
}
