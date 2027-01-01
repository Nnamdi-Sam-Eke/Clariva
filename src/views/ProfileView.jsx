import { useEffect, useState } from 'react';
import { formatRate } from '../lib/money';
import { MAX_AVATAR_DATA_URL_LENGTH, optimizeImage } from '../lib/images';
import AgentReviews from '../components/AgentReviews';
import { summarizeReviews } from '../lib/agentReviews';
import { readProfessionalFields } from '../lib/agentSettings';

function initials(name = '') {
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'C';
}

function profileSince(createdAt) {
  const date = createdAt ? new Date(createdAt) : null;
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : '';
}

export default function ProfileView({ context }) {
  const {
    profilePage,
    currentRole,
    go,
    openListing,
    openListingEditor,
    saveProfile,
    updateProfileListings,
    currentOwner,
    saveOwnerAgentReview,
    deleteOwnerAgentReview,
    replyToAgentReview,
  } = context;
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [bioDraft, setBioDraft] = useState('');
  const [locationDraft, setLocationDraft] = useState('');
  const [photoDraft, setPhotoDraft] = useState('');
  const [headlineDraft, setHeadlineDraft] = useState('');
  const [areasDraft, setAreasDraft] = useState('');
  const [languagesDraft, setLanguagesDraft] = useState('');
  const [yearsDraft, setYearsDraft] = useState('');
  const [formError, setFormError] = useState('');
  const [photoError, setPhotoError] = useState('');

  useEffect(() => {
    setNameDraft(profilePage?.person?.name || '');
    setBioDraft(profilePage?.person?.bio || '');
    setLocationDraft(profilePage?.person?.location || profilePage?.person?.city || '');
    setPhotoDraft(profilePage?.person?.photoURL || '');
    setHeadlineDraft(profilePage?.person?.headline || '');
    setAreasDraft(profilePage?.person?.serviceAreas || '');
    setLanguagesDraft(profilePage?.person?.languages || '');
    setYearsDraft(Number.isInteger(profilePage?.person?.yearsExperience) ? String(profilePage.person.yearsExperience) : '');
    setFormError('');
    setIsEditing(false);
  }, [profilePage?.person, profilePage?.role]);

  if (!profilePage?.person) {
    return (
      <div className="view active">
        <div className="page-head"><div><h1 className="page-title">Profile unavailable</h1></div></div>
        <div className="card profile-empty">This profile is no longer available.</div>
        <button className="btn btn-ghost" type="button" onClick={() => go(profilePage?.returnTo || 'dashboard')}>Go back</button>
      </div>
    );
  }

  const {
    person,
    role,
    listings = [],
    availableListings = [],
    reviews = [],
    stays = [],
    returnTo,
    isOwnProfile,
  } = profilePage;
  const isHost = role === 'agent' || role === 'owner';
  const ownerSummary = summarizeReviews(profilePage.agentReviews || [], profilePage.id);
  const name = person.name || 'Clariva member';
  const listingIds = new Set(listings.map((listing) => listing.id));
  const listingReviews = reviews.filter((review) => listingIds.has(review.listing));
  const averageRating = listingReviews.length
    ? (listingReviews.reduce((total, review) => total + review.rating, 0) / listingReviews.length).toFixed(1)
    : null;
  const location = person.location || person.city || listings.find((listing) => listing.location || listing.area)?.location || listings.find((listing) => listing.area)?.area;
  const since = profileSince(person.createdAt);
  const roleLabel = role === 'agent'
    ? (person.isSubagent ? 'Co-host' : 'Host')
    : role === 'owner'
      ? 'Host'
      : role === 'field'
        ? 'On-site team'
        : 'Guest';

  const handlePhotoChange = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhotoError('Choose a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setPhotoError('Choose an image smaller than 5 MB.');
      return;
    }
    optimizeImage(file, {
      maxDimension: 256,
      quality: 0.78,
      maxDataUrlLength: MAX_AVATAR_DATA_URL_LENGTH,
    }).then(({ dataUrl }) => {
      setPhotoDraft(dataUrl);
      setPhotoError('');
    }).catch((error) => setPhotoError(error.message));
  };

  const handleProfileSave = async (event) => {
    event.preventDefault();
    const pro = role === 'agent'
      ? readProfessionalFields({
        headline: headlineDraft, serviceAreas: areasDraft, languages: languagesDraft, yearsExperience: yearsDraft,
      })
      : { value: {} };
    if (pro.error) { setFormError(pro.error); return; }
    setFormError('');
    setIsSaving(true);
    try {
      const saved = await saveProfile(role, profilePage.id, {
        name: nameDraft.trim() || name,
        bio: bioDraft.trim(),
        location: locationDraft.trim(),
        photoURL: photoDraft,
        ...pro.value,
      });
      if (saved) setIsEditing(false);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className={`view active profile-page ${isHost ? 'is-host-profile' : 'is-guest-profile'}`}>
      <div className="profile-back-row">
        <button className="profile-back" type="button" onClick={() => go(returnTo || (currentRole === 'client' ? 'client-messages' : currentRole === 'owner' ? 'owner-dashboard' : 'dashboard'))}>
          <span aria-hidden="true">←</span> Back
        </button>
      </div>

      <section className="profile-hero card">
        <div className="profile-identity">
          <div className="profile-avatar" aria-hidden="true">
            {person.photoURL
              ? <img src={person.photoURL} alt="" />
              : initials(name)}
          </div>
          <div>
            <div className="profile-kicker">{isHost ? 'Clariva host' : 'Clariva profile'}</div>
            <h1 className="profile-name">{name}</h1>
            <div className="profile-role">{roleLabel}{location ? ` · ${location}` : ''}</div>
            {role === 'agent' && person.headline && <div className="profile-headline">{person.headline}</div>}
          </div>
        </div>
        {isHost ? (
          <div className="profile-trust">
            {averageRating
              ? <div className="profile-trust-stat"><b>★ {averageRating}</b><span>{listingReviews.length} guest review{listingReviews.length === 1 ? '' : 's'}</span></div>
              : <div className="profile-trust-stat"><b>Trusted host</b><span>Welcoming guests on Clariva</span></div>}
            {role === 'agent' && ownerSummary.count > 0 && <div className="profile-trust-stat"><b>★ {ownerSummary.average}</b><span>{ownerSummary.count} owner review{ownerSummary.count === 1 ? '' : 's'}</span></div>}
            {role === 'agent' && Number.isInteger(person.yearsExperience) && <div className="profile-trust-stat"><b>{person.yearsExperience} yr{person.yearsExperience === 1 ? '' : 's'}</b><span>experience</span></div>}
            <div className="profile-trust-stat"><b>{listings.length}</b><span>listed stay{listings.length === 1 ? '' : 's'}</span></div>
            {since && <div className="profile-trust-stat"><b>Since {since}</b><span>On Clariva</span></div>}
          </div>
        ) : (
          <div className="profile-trust">
            {role === 'client' && <div className="profile-trust-stat"><b>{stays.length}</b><span>stay{stays.length === 1 ? '' : 's'} on Clariva</span></div>}
            {since && <div className="profile-trust-stat"><b>Since {since}</b><span>Member</span></div>}
          </div>
        )}
      </section>

      {isOwnProfile && (
        <section className="profile-editor card">
          <div className="profile-section-title">
            <div>
              <h2>Your profile</h2>
              <span>Update how you appear to people you work with.</span>
            </div>
            {!isEditing && <button className="btn btn-ghost" type="button" onClick={() => setIsEditing(true)}>Edit profile</button>}
          </div>
          {isEditing && (
            <form className="profile-edit-form" onSubmit={handleProfileSave}>
              <label>
                Display name
                <input value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} maxLength={100} required />
              </label>
              <label>
                Location
                <input value={locationDraft} onChange={(event) => setLocationDraft(event.target.value)} maxLength={120} />
              </label>
              {role === 'agent' && (
                <>
                  <label className="profile-edit-wide">
                    Headline
                    <input value={headlineDraft} onChange={(event) => setHeadlineDraft(event.target.value)} maxLength={100} placeholder="e.g. Short-let specialist in Lekki and Victoria Island" />
                  </label>
                  <label>
                    Areas you cover
                    <input value={areasDraft} onChange={(event) => setAreasDraft(event.target.value)} maxLength={200} placeholder="Lekki, Ikoyi, Victoria Island" />
                  </label>
                  <label>
                    Languages
                    <input value={languagesDraft} onChange={(event) => setLanguagesDraft(event.target.value)} maxLength={100} placeholder="English, Yoruba" />
                  </label>
                  <label>
                    Years of experience
                    <input type="number" min="0" max="60" value={yearsDraft} onChange={(event) => setYearsDraft(event.target.value)} />
                  </label>
                </>
              )}
              <label className="profile-edit-wide">
                About
                <textarea value={bioDraft} onChange={(event) => setBioDraft(event.target.value)} rows={4} maxLength={1000} placeholder="Share a little about yourself." />
              </label>
              <label className="profile-edit-wide">
                Profile photo <span className="profile-hint">JPG, PNG, or another image up to 450 KB.</span>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoChange} />
                {photoError && <span className="profile-photo-error" role="alert">{photoError}</span>}
              </label>
              {formError && <div className="booking-error profile-edit-wide" role="alert">{formError}</div>}
              <div className="profile-edit-actions profile-edit-wide">
                {photoDraft && <button className="btn btn-ghost" type="button" onClick={() => { setPhotoDraft(''); setPhotoError(''); }}>Remove photo</button>}
                <button className="btn btn-ghost" type="button" onClick={() => setIsEditing(false)}>Cancel</button>
                <button className="btn btn-primary" type="submit" disabled={isSaving}>{isSaving ? 'Saving…' : 'Save profile'}</button>
              </div>
            </form>
          )}
        </section>
      )}

      <section className="profile-about">
        <div className="profile-section-title">
          <h2>{isHost ? `About ${name.split(' ')[0]}` : 'About'}</h2>
        </div>
        <div className="profile-about-copy">
          {person.bio || (isHost
            ? `I’m ${name.split(' ')[0]}, your local ${roleLabel.toLowerCase()}. I help make every stay feel comfortable and easy.`
            : role === 'field'
              ? `${name} is part of the on-site team.`
              : `${name} is a Clariva guest.`)}
        </div>
      </section>

      {role === 'agent' && (person.serviceAreas || person.languages) && (
        <section className="profile-about">
          <div className="profile-section-title"><h2>At a glance</h2></div>
          <dl className="profile-glance">
            {person.serviceAreas && <div><dt>Areas covered</dt><dd>{person.serviceAreas}</dd></div>}
            {person.languages && <div><dt>Languages</dt><dd>{person.languages}</dd></div>}
          </dl>
        </section>
      )}

      {role === 'agent' && (
        <AgentReviews
          agentName={name}
          reviews={profilePage.agentReviews || []}
          summary={ownerSummary}
          canReview={Boolean(profilePage.canReviewAgent)}
          isOwnProfile={Boolean(isOwnProfile)}
          myOwnerId={currentRole === 'owner' ? currentOwner : null}
          onSave={(values) => saveOwnerAgentReview(profilePage.id, values)}
          onDelete={deleteOwnerAgentReview}
          onReply={replyToAgentReview}
        />
      )}

      {isHost ? (
        <section className="profile-listings">
          <div className="profile-section-title">
            <div><h2>{name.split(' ')[0]}’s places</h2><span>{listings.length} listing{listings.length === 1 ? '' : 's'}</span></div>
            {isOwnProfile && <button className="btn btn-ghost" type="button" onClick={() => openListingEditor()}>Add a listing</button>}
          </div>
          {listings.length ? (
            <div className="profile-listing-grid">
              {listings.map((listing) => {
                const photo = listing.photos?.[0];
                return (
                  <div className="profile-listing-wrap" key={listing.id}>
                    <button className="profile-listing-card" type="button" onClick={() => openListing(listing.id)}>
                      <span className="profile-listing-photo">
                        {photo?.type === 'image' && photo.src
                          ? <img src={photo.src} alt="" />
                          : <span aria-hidden="true">⌂</span>}
                      </span>
                      <span className="profile-listing-copy">
                        <b>{listing.name}</b>
                        <span>{listing.location || listing.area || listing.type}</span>
                        <span><strong>{formatRate(listing)}</strong> night</span>
                      </span>
                    </button>
                    {isOwnProfile && <button className="profile-listing-remove" type="button" onClick={() => updateProfileListings(listings.filter((item) => item.id !== listing.id).map((item) => item.id))}>Remove from profile</button>}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="card profile-empty">No published stays are listed on this profile yet.</div>
          )}
          {isOwnProfile && availableListings.some((listing) => !listingIds.has(listing.id)) && (
            <div className="profile-available-listings">
              <h3>Add one of your existing listings</h3>
              {availableListings.filter((listing) => !listingIds.has(listing.id)).map((listing) => (
                <button
                  type="button"
                  className="profile-available-listing"
                  key={listing.id}
                  onClick={() => updateProfileListings([...listings.map((item) => item.id), listing.id])}
                >
                  <span>{listing.name}</span><b>Add</b>
                </button>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section className="profile-private-note card">
          Your profile details are only shown to you. Your personal contact information is not displayed here.
        </section>
      )}
    </div>
  );
}
