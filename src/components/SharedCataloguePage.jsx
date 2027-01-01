import ListingCatalogue from './ListingCatalogue';
import ProfileAvatar from './ProfileAvatar';

export default function SharedCataloguePage({
  loading,
  error,
  catalogue,
  bookmarks,
  toggleBookmark,
  isBookmarked,
  onSignIn,
  onSignUp,
}) {
  const sharer = catalogue?.sharer || null;
  const listingCount = Array.isArray(catalogue?.listings) ? catalogue.listings.length : 0;
  const roleLabel = sharer?.role === 'owner' ? 'Property Owner' : 'Property Agent';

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
        {(onSignIn || onSignUp) && (
          <div className="shared-catalogue-auth-actions">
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
          listings={catalogue.listings}
          title={catalogue.title || 'Shared stays'}
          subtitle={catalogue.subtitle || 'Browse these properties and save places for later.'}
          onBookmark={toggleBookmark}
          isBookmarked={isBookmarked}
          bookmarksEnabled
        />
      )}
      {!loading && !error && catalogue?.listings?.length === 0 && (
        <div className="card" style={{ padding: 20, textAlign: 'center' }}>
          This catalogue has no published listings right now.
        </div>
      )}
      {bookmarks.length > 0 && (
        <p className="readonly-note shared-catalogue-saved">
          {bookmarks.length} saved listing{bookmarks.length === 1 ? '' : 's'} on this device.
        </p>
      )}

      {(onSignIn || onSignUp) && !loading && (
        <section className="card shared-catalogue-cta" aria-label="Join Clariva">
          <div className="shared-catalogue-cta-copy">
            <strong>New to Clariva?</strong>
            <p>Create a free account to book stays, message hosts directly, or share your own property catalogue.</p>
          </div>
          <div className="shared-catalogue-auth-actions">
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
          </div>
        </section>
      )}
    </main>
  );
}
