import { useEffect, useState } from 'react';
import ListingCatalogue from './ListingCatalogue';
import ProfileAvatar from './ProfileAvatar';
import Icon from './Icon';
import { formatRate } from '../lib/money';

function PublicListingModal({
  listing,
  sharer,
  isBookmarked,
  onToggleBookmark,
  onClose,
  onSignIn,
  onSignUp,
  isSignedIn,
  onOpenApp,
}) {
  const [photoIdx, setPhotoIdx] = useState(0);

  useEffect(() => {
    setPhotoIdx(0);
  }, [listing?.id]);

  useEffect(() => {
    if (!listing) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [listing, onClose]);

  if (!listing) return null;
  const photos = listing.photos?.length
    ? listing.photos
    : [{ type: 'placeholder', label: listing.name }];
  const currentPhoto = photos[photoIdx % photos.length];
  const saved = Boolean(isBookmarked?.(listing.id));
  const roleLabel = sharer?.role === 'owner' ? 'Property Owner' : 'Property Agent';

  return (
    <div
      className="shared-listing-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="card shared-listing-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shared-listing-modal-title"
      >
        <div className="shared-listing-modal-head">
          <div>
            <div className="shared-catalogue-sharer-meta" style={{ marginBottom: 2 }}>
              <span>{listing.type || 'Property'}</span>
              {listing.location && (
                <>
                  <span className="shared-catalogue-dot" aria-hidden="true">·</span>
                  <span>{listing.location}</span>
                </>
              )}
            </div>
            <h2 id="shared-listing-modal-title" className="shared-listing-modal-title">{listing.name}</h2>
          </div>
          <button type="button" className="drawer-close" aria-label="Close listing details" onClick={onClose}>✕</button>
        </div>

        <div className="shared-listing-modal-body">
          <div className="shared-listing-gallery">
            {currentPhoto?.type === 'image' && currentPhoto.src ? (
              <img src={currentPhoto.src} alt={`${listing.name} photo ${photoIdx + 1} of ${photos.length}`} />
            ) : (
              <div className="shared-listing-placeholder"><Icon name="home2" /></div>
            )}
            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  className="btn btn-ghost shared-listing-nav prev"
                  aria-label="Previous photo"
                  onClick={() => setPhotoIdx((i) => (i - 1 + photos.length) % photos.length)}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="btn btn-ghost shared-listing-nav next"
                  aria-label="Next photo"
                  onClick={() => setPhotoIdx((i) => (i + 1) % photos.length)}
                >
                  ›
                </button>
                <span className="shared-listing-counter">{photoIdx + 1}/{photos.length}</span>
              </>
            )}
          </div>

          <div className="shared-listing-summary-row">
            <div>
              <div className="shared-listing-rate mono">{formatRate(listing)} <span>/ night</span></div>
              <div className="listing-meta">
                {listing.occ ? `${listing.occ} occupancy` : 'Flexible occupancy'}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              aria-pressed={saved}
              onClick={() => onToggleBookmark?.(listing.id)}
            >
              {saved ? '★ Saved' : '☆ Save stay'}
            </button>
          </div>

          <div className="shared-listing-section">
            <div className="drawer-label">Features &amp; perks</div>
            {listing.amenities?.length ? (
              <ul className="listing-amenities">
                {listing.amenities.map((amenity) => <li key={amenity}>{amenity}</li>)}
              </ul>
            ) : (
              <div className="readonly-note">No features listed yet.</div>
            )}
          </div>

          {sharer?.name && (
            <div className="shared-listing-host">
              <ProfileAvatar person={sharer} name={sharer.name} className="profile-mini-avatar" />
              <div>
                <strong>{sharer.name}</strong>
                <div className="readonly-note">{roleLabel}{sharer.location ? ` · ${sharer.location}` : ''}</div>
              </div>
            </div>
          )}

          <div className="shared-listing-cta-row">
            {isSignedIn && onOpenApp ? (
              <button type="button" className="btn btn-primary" onClick={onOpenApp}>
                Open in Clariva
              </button>
            ) : (
              <>
                {onSignUp && (
                  <button type="button" className="btn btn-primary" onClick={onSignUp}>
                    Sign up to book
                  </button>
                )}
                {onSignIn && (
                  <button type="button" className="btn btn-ghost" onClick={onSignIn}>
                    Sign in
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SharedCataloguePage({
  loading,
  error,
  catalogue,
  bookmarks,
  toggleBookmark,
  isBookmarked,
  onSignIn,
  onSignUp,
  isSignedIn = false,
  onOpenApp,
}) {
  const [selectedId, setSelectedId] = useState(null);
  const sharer = catalogue?.sharer || null;
  const listings = Array.isArray(catalogue?.listings) ? catalogue.listings : [];
  const listingCount = listings.length;
  const roleLabel = sharer?.role === 'owner' ? 'Property Owner' : 'Property Agent';
  const selectedListing = selectedId ? listings.find((item) => item.id === selectedId) || null : null;

  return (
    <main className="shared-catalogue-page">
      <header className="shared-catalogue-header">
        <div className="shared-catalogue-brand">
          <span className="brand-mark" aria-hidden="true" />
          <div className="shared-catalogue-brand-text">
            <strong>Clariva</strong>
            <span>Shared property catalogue</span>
          </div>
        </div>
        {(isSignedIn ? onOpenApp : (onSignIn || onSignUp)) && (
          <div className="shared-catalogue-auth-actions">
            {isSignedIn && onOpenApp ? (
              <button type="button" className="btn btn-primary" onClick={onOpenApp}>
                Back to Clariva
              </button>
            ) : (
              <>
                {onSignIn && (
                  <button type="button" className="btn btn-ghost" onClick={onSignIn}>
                    Sign in
                  </button>
                )}
                {onSignUp && (
                  <button type="button" className="btn btn-primary" onClick={onSignUp}>
                    Sign up
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </header>

      {sharer && !loading && !error && (
        <section className="card shared-catalogue-sharer" aria-label={`Shared by ${sharer.name}`}>
          <ProfileAvatar person={sharer} name={sharer.name} className="profile-mini-avatar shared-catalogue-sharer-avatar" />
          <div className="shared-catalogue-sharer-body">
            <div className="shared-catalogue-sharer-meta">
              <span className="shared-catalogue-role-tag">{roleLabel}</span>
              <span className="shared-catalogue-dot" aria-hidden="true">·</span>
              <span>{listingCount} published {listingCount === 1 ? 'stay' : 'stays'}</span>
              {sharer.location && (
                <>
                  <span className="shared-catalogue-dot" aria-hidden="true">·</span>
                  <span>{sharer.location}</span>
                </>
              )}
            </div>
            <h1 className="shared-catalogue-sharer-name">{sharer.name}</h1>
            {sharer.headline && (
              <p className="shared-catalogue-sharer-headline">{sharer.headline}</p>
            )}
            {sharer.bio && (
              <p className="shared-catalogue-sharer-bio">{sharer.bio}</p>
            )}
          </div>
        </section>
      )}

      {loading && <div className="card" role="status">Loading this catalogue…</div>}
      {error && <div className="card" role="alert">{error}</div>}
      {catalogue && (
        <ListingCatalogue
          listings={listings}
          title={catalogue.title || 'Shared stays'}
          subtitle={catalogue.subtitle || 'Browse these properties and save places for later.'}
          onOpenListing={(listingId) => setSelectedId(listingId)}
          onBookmark={toggleBookmark}
          isBookmarked={isBookmarked}
          bookmarksEnabled
        />
      )}
      {!loading && !error && listings.length === 0 && (
        <div className="card" style={{ padding: 20, textAlign: 'center' }}>
          This catalogue has no published listings right now.
        </div>
      )}
      {bookmarks.length > 0 && (
        <p className="readonly-note shared-catalogue-saved">
          {bookmarks.length} saved listing{bookmarks.length === 1 ? '' : 's'} on this device.
        </p>
      )}

      {(isSignedIn ? onOpenApp : (onSignIn || onSignUp)) && !loading && (
        <section className="card shared-catalogue-cta" aria-label="Join Clariva">
          <div className="shared-catalogue-cta-copy">
            <strong>{isSignedIn ? 'Manage your portfolio in Clariva' : 'New to Clariva?'}</strong>
            <p>
              {isSignedIn
                ? 'Return to your workspace to manage bookings, listings, and messages.'
                : 'Create a free account to book stays, message hosts directly, or share your own property catalogue.'}
            </p>
          </div>
          <div className="shared-catalogue-auth-actions">
            {isSignedIn && onOpenApp ? (
              <button type="button" className="btn btn-primary" onClick={onOpenApp}>
                Back to Clariva
              </button>
            ) : (
              <>
                {onSignUp && (
                  <button type="button" className="btn btn-primary" onClick={onSignUp}>
                    Create free account
                  </button>
                )}
                {onSignIn && (
                  <button type="button" className="btn btn-ghost" onClick={onSignIn}>
                    Sign in
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      )}

      <PublicListingModal
        listing={selectedListing}
        sharer={sharer}
        isBookmarked={isBookmarked}
        onToggleBookmark={toggleBookmark}
        onClose={() => setSelectedId(null)}
        onSignIn={onSignIn}
        onSignUp={onSignUp}
        isSignedIn={isSignedIn}
        onOpenApp={onOpenApp}
      />
    </main>
  );
}
