import ListingCatalogue from './ListingCatalogue';

export default function SharedCataloguePage({
  loading,
  error,
  catalogue,
  bookmarks,
  toggleBookmark,
  isBookmarked,
}) {
  return (
    <main className="shared-catalogue-page">
      <header className="shared-catalogue-header">
        <strong>Clariva</strong>
        <span>Shared property catalogue</span>
      </header>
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
    </main>
  );
}
