import { useState } from 'react';
import { CANCELLATION_POLICIES } from '../lib/policies';
import {
  CURRENCIES, CURRENCY_CODES, LEGACY_CURRENCY, NEW_LISTING_CURRENCY, NEW_LISTING_RATE, isCurrency,
} from '../lib/money';
import { buildAgentExport } from '../lib/agentSettings';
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

/** Agent Settings: public profile, defaults for new listings, notifications and a data download. */
export default function AgentSettingsView({ context }) {
  const {
    currentAgent, agentProfile = {}, agentSettings = {}, saveAgentProfessionalProfile, saveAgentListingDefaults,
    openProfile, listings, reservations, dayRules, agentReviews, setStatusMessage,
    showSetupGuide, deleteMyAccount, isCloudAccount, settingsTab = 'general', setSettingsTab,
  } = context;
  const activeTab = settingsTab === 'notifications' ? 'notifications' : 'general';
  const selectTab = (tab) => setSettingsTab?.(tab);
  const defaults = agentSettings[currentAgent]?.listingDefaults || {};

  const [profile, setProfile] = useState({
    name: agentProfile.name || '',
    headline: agentProfile.headline || '',
    serviceAreas: agentProfile.serviceAreas || '',
    languages: agentProfile.languages || '',
    yearsExperience: Number.isInteger(agentProfile.yearsExperience) ? String(agentProfile.yearsExperience) : '',
    bio: agentProfile.bio || '',
  });
  const [profileMsg, setProfileMsg] = useState({ type: '', text: '' });
  const [form, setForm] = useState({
    currency: isCurrency(defaults.currency) ? defaults.currency : (defaults.rate === undefined ? NEW_LISTING_CURRENCY : LEGACY_CURRENCY),
    rate: String(defaults.rate ?? NEW_LISTING_RATE),
    cleaningFee: String(defaults.cleaningFee ?? 0),
    minNights: String(defaults.minNights ?? 1),
    cancellationPolicy: defaults.cancellationPolicy || 'flexible',
    instantBook: Boolean(defaults.instantBook),
  });
  const [defaultsMsg, setDefaultsMsg] = useState({ type: '', text: '' });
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

  const setField = (setter) => (key) => (event) => setter((current) => ({ ...current, [key]: event.target.value }));
  const onProfile = setField(setProfile);
  const onForm = setField(setForm);

  const saveProfile = async (event) => {
    event.preventDefault();
    const error = await saveAgentProfessionalProfile(profile);
    setProfileMsg(error ? { type: 'error', text: error } : { type: 'ok', text: 'Profile saved.' });
  };
  const saveDefaults = (event) => {
    event.preventDefault();
    const error = saveAgentListingDefaults(form);
    setDefaultsMsg(error ? { type: 'error', text: error } : { type: 'ok', text: 'Saved. New listings you create will start with these.' });
  };
  const exportData = () => {
    const data = buildAgentExport({
      agent: { id: currentAgent, name: profile.name || agentProfile.name || currentAgent },
      listings, reservations, dayRules, reviews: agentReviews,
    });
    const stamp = todayISO();
    const ok = downloadJson(`clariva-export-${stamp}.json`, data);
    setStatusMessage(ok ? 'Your data was downloaded.' : 'Downloads are not available in this browser.');
  };

  return (
    <div className="view active">
      <div className="page-head">
        <div>
          <h1 className="page-title">Settings</h1>
          <div className="page-sub">How you appear to owners and guests, new listing defaults, and notification preferences.</div>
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
        <form className="card settings-card" onSubmit={saveProfile} aria-label="Public profile" noValidate>
          <h2>Public profile</h2>
          <div className="settings-form">
            <label className="day-controls-field">Display name
              <input className="drawer-input" value={profile.name} maxLength={100} onChange={onProfile('name')} required />
            </label>
            <label className="day-controls-field">Years of experience
              <input className="drawer-input" type="number" min="0" max="60" value={profile.yearsExperience} onChange={onProfile('yearsExperience')} />
            </label>
            <label className="day-controls-field wide">Headline
              <input className="drawer-input" value={profile.headline} maxLength={100} onChange={onProfile('headline')} placeholder="e.g. Short-let specialist in Lekki and Victoria Island" />
            </label>
            <label className="day-controls-field">Areas you cover
              <input className="drawer-input" value={profile.serviceAreas} maxLength={200} onChange={onProfile('serviceAreas')} />
            </label>
            <label className="day-controls-field">Languages
              <input className="drawer-input" value={profile.languages} maxLength={100} onChange={onProfile('languages')} />
            </label>
            <label className="day-controls-field wide">About you
              <textarea className="drawer-input" rows={4} value={profile.bio} maxLength={1000} onChange={onProfile('bio')} />
            </label>
          </div>
          <div className="day-controls-buttons">
            <button className="btn btn-primary" type="submit">Save profile</button>
            <button className="btn btn-ghost" type="button" onClick={() => openProfile('agent', currentAgent, agentProfile)}>View my public profile</button>
          </div>
          <Notice state={profileMsg} />
        </form>

        <form className="card settings-card" onSubmit={saveDefaults} aria-label="New listing defaults" noValidate>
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
              Instant book — guests are confirmed without waiting for you
            </label>
          </div>
          <div className="day-controls-buttons"><button className="btn btn-primary" type="submit">Save defaults</button></div>
          <Notice state={defaultsMsg} />
        </form>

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
          <p className="readonly-note">Download the properties you manage, their reservations, date rules and owner reviews as a JSON file. Guest-guide details such as wifi passwords are left out.</p>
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
