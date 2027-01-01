import { useState } from 'react';
import { CANCELLATION_POLICIES } from '../lib/policies';
import {
  CURRENCIES, CURRENCY_CODES, LEGACY_CURRENCY, NEW_LISTING_CURRENCY, NEW_LISTING_RATE, isCurrency,
} from '../lib/money';
import { listingsForLink } from '../lib/invites';
import { buildFieldExport, buildGuestExport, buildOwnerExport } from '../lib/exports';
import { todayISO } from '../lib/today';
import NotifSettingsView from '../components/NotifSettingsView';

function downloadJson(filename, data) {
  if (typeof URL === 'undefined' || !URL.createObjectURL) return false;
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  return true;
}

function Notice({ state }) {
  if (!state.text) return null;
  return <div className={state.type === 'error' ? 'booking-error' : 'readonly-note day-controls-ok'} role={state.type === 'error' ? 'alert' : 'status'}>{state.text}</div>;
}

const TITLES = {
  owner: 'How you appear to agents and how new listings start out.',
  client: 'Your profile, notifications and a copy of your data.',
  field: 'Your profile, your teams and a copy of your data.',
};

/** Settings for owners, guests and field workers. Agents have their own page. */
export default function RoleSettingsView({ context }) {
  const {
    currentRole, me, mePerson = {}, saveProfile, openProfile, setStatusMessage, agentSettings = {}, saveListingDefaults,
    listings, RESERVATIONS: reservations, dayRules, partnerOffers, fieldLinks, agentReviews, notifications,
    leaveFieldTeam, ownerById, agentById,
    showSetupGuide, deleteMyAccount, isCloudAccount, settingsTab = 'general', setSettingsTab,
  } = context;
  const activeTab = settingsTab === 'notifications' ? 'notifications' : 'general';
  const selectTab = (tab) => setSettingsTab?.(tab);

  const [profile, setProfile] = useState({ name: mePerson.name || '', location: mePerson.location || '', bio: mePerson.bio || '' });
  const [profileMsg, setProfileMsg] = useState({ type: '', text: '' });
  const defaults = agentSettings[me.id]?.listingDefaults || {};
  const [form, setForm] = useState({
    currency: isCurrency(defaults.currency) ? defaults.currency : (defaults.rate === undefined ? NEW_LISTING_CURRENCY : LEGACY_CURRENCY),
    rate: String(defaults.rate ?? NEW_LISTING_RATE),
    cleaningFee: String(defaults.cleaningFee ?? 0),
    minNights: String(defaults.minNights ?? 1),
    cancellationPolicy: defaults.cancellationPolicy || 'flexible',
    instantBook: Boolean(defaults.instantBook),
  });
  const [defaultsMsg, setDefaultsMsg] = useState({ type: '', text: '' });
  const [confirmLeave, setConfirmLeave] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState({ type: '', text: '' });

  const handleDeleteAccount = async () => {
    if (!deleteMyAccount) return;
    setDeleteBusy(true);
    setDeleteMsg({ type: '', text: '' });
    try {
      const error = await deleteMyAccount();
      if (error) {
        setDeleteMsg({ type: 'error', text: error });
        setConfirmDelete(false);
      }
    } catch (error) {
      setDeleteMsg({ type: 'error', text: error.message || 'Your account could not be deleted. Sign in again and try once more.' });
      setConfirmDelete(false);
    } finally {
      setDeleteBusy(false);
    }
  };

  const on = (setter) => (key) => (event) => setter((current) => ({ ...current, [key]: event.target.value }));
  const onProfile = on(setProfile);
  const onForm = on(setForm);

  const submitProfile = async (event) => {
    event.preventDefault();
    const name = profile.name.trim();
    if (name.length < 2) { setProfileMsg({ type: 'error', text: 'Enter your name.' }); return; }
    const saved = await saveProfile(currentRole, me.id, { name, location: profile.location.trim(), bio: profile.bio.trim() });
    setProfileMsg(saved ? { type: 'ok', text: 'Profile saved.' } : { type: 'error', text: 'Your profile could not be saved.' });
  };
  const submitDefaults = (event) => {
    event.preventDefault();
    const error = saveListingDefaults(form);
    setDefaultsMsg(error ? { type: 'error', text: error } : { type: 'ok', text: 'Saved. New listings you create will start with these.' });
  };

  const exportData = () => {
    const stamp = todayISO();
    let data;
    if (currentRole === 'owner') {
      data = buildOwnerExport({
        owner: { id: me.id, name: profile.name || mePerson.name || me.id }, listings, reservations, dayRules, partnerOffers, fieldLinks, agentReviews,
      });
    } else if (currentRole === 'client') {
      data = buildGuestExport({ guest: { id: me.id, name: profile.name || mePerson.name || me.id }, reservations, notifications });
    } else {
      data = buildFieldExport({ staff: { ...mePerson, id: me.id, name: profile.name || mePerson.name || me.id }, fieldLinks, notifications });
    }
    const ok = downloadJson(`clariva-export-${stamp}.json`, data);
    setStatusMessage(ok ? 'Your data was downloaded.' : 'Downloads are not available in this browser.');
  };

  const teams = currentRole === 'field' ? fieldLinks.filter((link) => link.staffId === me.id) : [];

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Settings</h1>
          <div className="page-sub">{TITLES[currentRole]}</div>
        </div>
      </div>

      <div className="settings-tabs" role="tablist" aria-label="Settings sections">
        <button
          type="button"
          role="tab"
          id="settings-tab-general"
          aria-controls="settings-panel-general"
          aria-selected={activeTab === 'general'}
          className={`settings-tab${activeTab === 'general' ? ' active' : ''}`}
          onClick={() => selectTab('general')}
        >
          General
        </button>
        <button
          type="button"
          role="tab"
          id="settings-tab-notifications"
          aria-controls="settings-panel-notifications"
          aria-selected={activeTab === 'notifications'}
          className={`settings-tab${activeTab === 'notifications' ? ' active' : ''}`}
          onClick={() => selectTab('notifications')}
        >
          Notifications
        </button>
      </div>

      {activeTab === 'notifications' ? (
        <div role="tabpanel" id="settings-panel-notifications" aria-labelledby="settings-tab-notifications">
          <NotifSettingsView context={context} embedded />
        </div>
      ) : (
      <div className="settings-grid" role="tabpanel" id="settings-panel-general" aria-labelledby="settings-tab-general">
        <form className="card settings-card" onSubmit={submitProfile} aria-label="Your profile" noValidate>
          <h2>Your profile</h2>
          <div className="settings-form">
            <label className="day-controls-field">Display name
              <input className="drawer-input" value={profile.name} maxLength={100} onChange={onProfile('name')} />
            </label>
            <label className="day-controls-field">Location
              <input className="drawer-input" value={profile.location} maxLength={100} onChange={onProfile('location')} />
            </label>
            <label className="day-controls-field wide">About you
              <textarea className="drawer-input" rows={3} value={profile.bio} maxLength={1000} onChange={onProfile('bio')} />
            </label>
          </div>
          <div className="day-controls-buttons">
            <button className="btn btn-primary" type="submit">Save profile</button>
            <button className="btn btn-ghost" type="button" onClick={() => openProfile(currentRole, me.id, mePerson)}>View my profile</button>
          </div>
          <Notice state={profileMsg} />
        </form>

        {currentRole === 'owner' && (
          <form className="card settings-card" onSubmit={submitDefaults} aria-label="New listing defaults" noValidate>
            <h2>Defaults for new listings</h2>
            <p className="readonly-note">Every property you add starts with these. You can still change each one in its listing.</p>
            <div className="settings-form">
              <label className="day-controls-field">Default currency
                <select className="drawer-input" value={form.currency} onChange={onForm('currency')}>
                  {CURRENCY_CODES.map((code) => <option key={code} value={code}>{CURRENCIES[code].label}</option>)}
                </select>
              </label>
              <label className="day-controls-field">Nightly price
                <input className="drawer-input" type="number" min="1" value={form.rate} onChange={onForm('rate')} />
              </label>
              <label className="day-controls-field">Cleaning fee
                <input className="drawer-input" type="number" min="0" value={form.cleaningFee} onChange={onForm('cleaningFee')} />
              </label>
              <label className="day-controls-field">Minimum stay (nights)
                <input className="drawer-input" type="number" min="1" max="90" value={form.minNights} onChange={onForm('minNights')} />
              </label>
              <label className="day-controls-field">Cancellation policy
                <select className="drawer-input" value={form.cancellationPolicy} onChange={onForm('cancellationPolicy')}>
                  {Object.entries(CANCELLATION_POLICIES).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}
                </select>
              </label>
              <label className="day-controls-check wide">
                <input type="checkbox" checked={form.instantBook} onChange={(event) => setForm((current) => ({ ...current, instantBook: event.target.checked }))} />
                Instant book — guests are confirmed without waiting for the agent
              </label>
            </div>
            <div className="day-controls-buttons"><button className="btn btn-primary" type="submit">Save defaults</button></div>
            <Notice state={defaultsMsg} />
          </form>
        )}

        {currentRole === 'field' && (
          <section className="card settings-card" aria-label="My teams">
            <h2>My teams</h2>
            {teams.length === 0 ? <p className="readonly-note">You haven’t joined a team through an invite link yet.</p> : (
              <ul className="field-team-list">
                {teams.map((link) => {
                  const name = link.principalName || (link.principalRole === 'owner' ? ownerById(link.principalId) : agentById(link.principalId))?.name || 'Your host';
                  const homes = listingsForLink(link, listings).length;
                  return (
                    <li key={link.id}>
                      <div>
                        <strong>{name}’s team</strong>
                        <div className="readonly-note">{homes} {homes === 1 ? 'home' : 'homes'}</div>
                      </div>
                      {confirmLeave === link.id ? (
                        <div className="day-controls-buttons">
                          <span className="readonly-note">Leave? Open jobs from this team go back to them.</span>
                          <button type="button" className="btn btn-primary" onClick={() => { leaveFieldTeam(link.id); setConfirmLeave(''); }} aria-label={`Confirm leaving ${name}’s team`}>Leave team</button>
                          <button type="button" className="btn btn-ghost" onClick={() => setConfirmLeave('')}>Stay</button>
                        </div>
                      ) : (
                        <button type="button" className="chip-link" onClick={() => setConfirmLeave(link.id)} aria-label={`Leave ${name}’s team`}>Leave team</button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        <section className="card settings-card" aria-label="Setup guide">
          <h2>Setup guide</h2>
          <p className="readonly-note">A short checklist on your home screen that ticks itself off as you set things up.</p>
          <button type="button" className="btn btn-ghost" onClick={showSetupGuide}>Show setup guide</button>
        </section>

        <section className="card settings-card" aria-label="Legal">
          <h2>Legal</h2>
          <p className="readonly-note">
            <a href="?page=terms" target="_blank" rel="noopener noreferrer">Terms of Service<span className="sr-only"> (opens in a new tab)</span></a>
            {' · '}
            <a href="?page=privacy" target="_blank" rel="noopener noreferrer">Privacy Policy<span className="sr-only"> (opens in a new tab)</span></a>
          </p>
        </section>

        <section className="card settings-card" aria-label="Your data">
          <h2>Your data</h2>
          <p className="readonly-note">Download your own information as a JSON file{currentRole === 'owner' ? '. Guest-guide details such as wifi passwords are left out' : ''}.</p>
          <div><button className="btn btn-ghost" type="button" onClick={exportData}>Download my data</button></div>
        </section>

        <section className="card settings-card" aria-label="Delete account">
          <h2>Delete account</h2>
          <p className="readonly-note">
            {isCloudAccount
              ? 'Permanently delete your account, public profile and settings. Open invites and partnerships will be closed; past booking records stay for the other parties involved.'
              : 'Available when signed in to a real account. In the offline demo, clear your browser storage to reset.'}
          </p>
          {confirmDelete ? (
            <div className="day-controls-buttons">
              <span className="readonly-note">This cannot be undone. Delete your account now?</span>
              <button className="btn btn-primary" type="button" disabled={deleteBusy} onClick={handleDeleteAccount}>
                {deleteBusy ? 'Deleting…' : 'Confirm delete'}
              </button>
              <button className="btn btn-ghost" type="button" disabled={deleteBusy} onClick={() => setConfirmDelete(false)}>Cancel</button>
            </div>
          ) : (
            <div>
              <button className="btn btn-ghost" type="button" disabled={!isCloudAccount} onClick={() => setConfirmDelete(true)}>
                Delete my account
              </button>
            </div>
          )}
          <Notice state={deleteMsg} />
        </section>
      </div>
      )}
    </div>
  );
}
