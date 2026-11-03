import { useCallback, useEffect, useMemo, useState } from 'react';
import { lazy, Suspense } from 'react';
import {
  AGENTS,
  BRAND_TAG,
  CAL_DAYS,
  CAL_START,
  CHANNEL_COLOR,
  FIELD_MESSAGES_SEED,
  FIELD_STAFF,
  GUESTS,
  INBOX_THREADS,
  LISTINGS,
  MAINTENANCE_BLOCKS_SEED,
  NAV_CONFIG,
  NOTICES,
  OWNERS,
  PHOTO_TINTS,
  SEARCH_LABEL,
} from './data';
import Icon from './components/Icon';
import Sidebar from './components/Sidebar';
import TopBar from './components/TopBar';
const DashboardView = lazy(() => import('./components/DashboardView'));
const CalendarView = lazy(() => import('./components/CalendarView'));
import Drawer from './components/Drawer';
const AgentViews = lazy(() => import('./views/AgentViews'));
const OwnerViews = lazy(() => import('./views/OwnerViews'));
const ClientViews = lazy(() => import('./views/ClientViews'));
const FieldViews = lazy(() => import('./views/FieldViews'));
import ProfileView from './views/ProfileView';
const ListingImportView = lazy(() => import('./components/ListingImportView'));
const NotifSettingsView = lazy(() => import('./components/NotifSettingsView'));
import { createInitialConversations, isConversationArray } from './state/conversations';
import { isRecordArray, usePersistentState } from './state/persistence';
import { useWorkspaceData } from './state/workspaceData';
import { optimizeImage } from './lib/images';
import AuthScreen from './components/AuthScreen';
import { watchAuth, signOut } from './lib/auth';
import {
  findUserByProfileId,
  markConversationRead as markFirestoreConversationRead,
  sendConversationMessage,
  uploadDataUrl,
  upsertUserProfile,
  watchUserProfile,
  watchConversations,
} from './lib/firestoreApi';

const INITIAL_ROLE = 'agent';
const isTestEnv = typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test';

function dayIndex(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`);
  const diff = d.getTime() - CAL_START.getTime();
  return Math.round(diff / (1000 * 60 * 60 * 24));
}

function fmtDate(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function ownerById(id) {
  return OWNERS.find((o) => o.id === id);
}

function agentById(id) {
  return AGENTS.find((a) => a.id === id);
}

function fieldStaffById(id) {
  return FIELD_STAFF.find((f) => f.id === id);
}

function guestById(id) {
  return GUESTS.find((g) => g.id === id);
}

function listingById(id) {
  return LISTINGS.find((l) => l.id === id);
}

function ownerLabel(listing) {
  if (listing.ownerId) {
    const owner = ownerById(listing.ownerId);
    if (owner) return owner.name;
  }

  return listing.ownerName ? `${listing.ownerName} (no Clariva account)` : 'No owner account — managed directly by agent';
}

function isReviewArray(value) {
  return isRecordArray(value) && value.every((review) => (
    typeof review.id === 'string'
    && typeof review.reservationId === 'string'
    && typeof review.guest === 'string'
    && typeof review.listing === 'string'
    && Number.isInteger(review.rating)
    && review.rating >= 1
    && review.rating <= 5
    && typeof review.comment === 'string'
    && typeof review.createdAt === 'string'
  ));
}

function isMaintenanceBlockArray(value) {
  return isRecordArray(value) && value.every((block) => (
    typeof block.id === 'string'
    && typeof block.listing === 'string'
    && typeof block.in === 'string'
    && typeof block.out === 'string'
    && typeof block.reason === 'string'
    && typeof block.createdAt === 'string'
    && typeof block.actorRole === 'string'
    && typeof block.actorId === 'string'
  ));
}

function isAuditArray(value) {
  return isRecordArray(value) && value.every((entry) => (
    typeof entry.id === 'string'
    && typeof entry.entityType === 'string'
    && typeof entry.entityId === 'string'
    && typeof entry.listingId === 'string'
    && typeof entry.action === 'string'
    && typeof entry.actorRole === 'string'
    && typeof entry.actorId === 'string'
    && typeof entry.details === 'string'
    && typeof entry.createdAt === 'string'
  ));
}

function isReviewResponseArray(value) {
  return isRecordArray(value) && value.every((response) => (
    typeof response.id === 'string'
    && typeof response.reviewId === 'string'
    && typeof response.listingId === 'string'
    && typeof response.actorRole === 'string'
    && typeof response.actorId === 'string'
    && typeof response.text === 'string'
    && typeof response.createdAt === 'string'
  ));
}

function isNoticeArray(value) {
  return isRecordArray(value) && value.every((notice) => (
    typeof notice.id === 'string'
    && typeof notice.ownerId === 'string'
    && typeof notice.agentId === 'string'
    && typeof notice.text === 'string'
    && typeof notice.date === 'string'
  ));
}

function isProfileRecordMap(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.values(value).every((profile) => (
      profile !== null
      && typeof profile === 'object'
      && (profile.name === undefined || typeof profile.name === 'string')
      && (profile.bio === undefined || typeof profile.bio === 'string')
      && (profile.location === undefined || typeof profile.location === 'string')
      && (profile.photoURL === undefined || typeof profile.photoURL === 'string')
      && (profile.listingIds === undefined || (
        Array.isArray(profile.listingIds) && profile.listingIds.every((id) => typeof id === 'string')
      ))
    ));
}

function App() {
  const [currentRole, setCurrentRole] = useState(INITIAL_ROLE);
  const [currentOwner, setCurrentOwner] = useState('O1');
  const [currentGuestClient, setCurrentGuestClient] = useState('G1');
  const [currentAgent, setCurrentAgent] = useState('A1');
  const [currentStaff, setCurrentStaff] = useState('F1');

  const [bookmarks, setBookmarks] = useState(() => {
    try {
      const raw = window.localStorage.getItem('clariva.bookmarks.v1');
      if (raw) {
        const p = JSON.parse(raw);
        if (Array.isArray(p)) return p;
      }
    } catch (e) {}
    return [];
  });
  useEffect(() => {
    try { window.localStorage.setItem('clariva.bookmarks.v1', JSON.stringify(bookmarks)); } catch (e) {}
  }, [bookmarks]);

  const [ownerTasks, setOwnerTasks] = useState(() => {
    try {
      const raw = window.localStorage.getItem('clariva.owner-tasks.v1');
      if (raw) {
        const p = JSON.parse(raw);
        if (Array.isArray(p)) return p;
      }
    } catch (e) {}
    return [];
  });
  useEffect(() => {
    try { window.localStorage.setItem('clariva.owner-tasks.v1', JSON.stringify(ownerTasks)); } catch (e) {}
  }, [ownerTasks]);

  const [notifPrefs, setNotifPrefs] = useState(() => {
    try {
      const raw = window.localStorage.getItem('clariva.notif-prefs.v1');
      if (raw) return { messages: true, tasks: true, calendar: true, desktop: true, mobile: true, ...JSON.parse(raw) };
    } catch (e) {}
    return { messages: true, tasks: true, calendar: true, desktop: true, mobile: true };
  });
  useEffect(() => {
    try { window.localStorage.setItem('clariva.notif-prefs.v1', JSON.stringify(notifPrefs)); } catch (e) {}
  }, [notifPrefs]);

  const [calendarAlerts, setCalendarAlerts] = useState([]);


  // Firebase auth session (null while loading, false = demo/offline, object = signed in)
  const [authSession, setAuthSession] = useState(isTestEnv ? false : null);
  const [demoMode, setDemoMode] = useState(isTestEnv);

  useEffect(() => {
    if (isTestEnv || demoMode) {
      setAuthSession(false);
      return undefined;
    }
    let settled = false;
    const unsub = watchAuth((session) => {
      settled = true;
      // false = signed out (show login); object = signed in
      setAuthSession(session || false);
      if (session?.profile?.role) {
        const r = session.profile.role;
        const role = r === 'subagent' ? 'agent' : r;
        if (['agent', 'owner', 'client', 'field'].includes(role)) setCurrentRole(role);
        if (role === 'agent') setCurrentAgent(session.profile.agentProfileId || session.user.uid);
        if (role === 'owner') setCurrentOwner(session.profile.ownerProfileId || session.user.uid);
        if (role === 'client') setCurrentGuestClient(session.profile.guestProfileId || session.user.uid);
      }
    });
    // Never stay stuck on "Connecting…" if Firebase is slow/blocked
    const t = window.setTimeout(() => {
      if (!settled) setAuthSession(false);
    }, 2500);
    return () => {
      unsub();
      window.clearTimeout(t);
    };
  }, [demoMode]);
  const [fieldMessages, setFieldMessages] = useState(() => {
    try {
      const raw = window.localStorage.getItem('clariva.field-messages.v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) { /* ignore */ }
    return FIELD_MESSAGES_SEED;
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('clariva.field-messages.v1', JSON.stringify(fieldMessages));
    } catch (e) { /* ignore */ }
  }, [fieldMessages]);
  const [ownerJobUpdates, setOwnerJobUpdates] = useState(() => {
    try {
      const raw = window.localStorage.getItem('clariva.owner-job-updates.v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) { /* ignore */ }
    return [];
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('clariva.owner-job-updates.v1', JSON.stringify(ownerJobUpdates));
    } catch (e) { /* ignore */ }
  }, [ownerJobUpdates]);

  const [agentJobUpdates, setAgentJobUpdates] = useState(() => {
    try {
      const raw = window.localStorage.getItem('clariva.agent-job-updates.v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) { /* ignore */ }
    return [];
  });
  useEffect(() => {
    try {
      window.localStorage.setItem('clariva.agent-job-updates.v1', JSON.stringify(agentJobUpdates));
    } catch (e) { /* ignore */ }
  }, [agentJobUpdates]);

  const notifyPeople = ({ title, body, whatsappText, phone }) => {
    // Browser notification (if allowed)
    try {
      if (typeof Notification !== 'undefined') {
        if (Notification.permission === 'granted') {
          new Notification(title, { body, silent: false });
        } else if (Notification.permission !== 'denied') {
          Notification.requestPermission().then((perm) => {
            if (perm === 'granted') new Notification(title, { body });
          });
        }
      }
    } catch (e) { /* ignore */ }
    // WhatsApp deep link (opens chat with prefilled text — user sends)
    if (whatsappText) {
      try {
        const digits = String(phone || '').replace(/\D/g, '') || '';
        const url = digits
          ? `https://wa.me/${digits}?text=${encodeURIComponent(whatsappText)}`
          : `https://wa.me/?text=${encodeURIComponent(whatsappText)}`;
        window.__clarivaLastWhatsApp = url;
      } catch (e) { /* ignore */ }
    }
  };


  const [calendarStart, setCalendarStart] = useState(CAL_START);
  const [activeView, setActiveView] = useState('dashboard');
  const [profileTarget, setProfileTarget] = useState(null);
  const [drawerStack, setDrawerStack] = useState([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const signedInRoleForSave = authSession?.profile?.role === 'subagent' ? 'agent' : authSession?.profile?.role;
  const cloudWorkspaceEnabled = !demoMode && Boolean(authSession?.user?.uid);
  const cloudProfileId = currentRole === 'agent'
    ? authSession?.profile?.agentProfileId || authSession?.user?.uid
    : currentRole === 'owner'
      ? authSession?.profile?.ownerProfileId || authSession?.user?.uid
      : currentRole === 'client'
        ? authSession?.profile?.guestProfileId || authSession?.user?.uid
        : authSession?.user?.uid;
  const handleWorkspaceError = useCallback((error) => {
    setStatusMessage(error.message || 'Workspace changes could not be saved.');
  }, []);
  const workspaceData = useWorkspaceData({
    cloudEnabled: cloudWorkspaceEnabled,
    role: currentRole,
    profileId: cloudProfileId,
    uid: authSession?.user?.uid,
    onCloudError: handleWorkspaceError,
  });
  const {
    listings,
    setListings,
    listingsStorageError,
    reservations,
    setReservations,
    createReservation,
    decideReservation,
    reservationsStorageError: reservationsSyncError,
    cloudReady: workspaceReady,
    cloudSyncError,
  } = workspaceData;
  const [cloudUserProfile, setCloudUserProfile] = useState(null);
  useEffect(() => {
    if (!cloudWorkspaceEnabled || !authSession?.user?.uid) {
      setCloudUserProfile(null);
      return undefined;
    }
    return watchUserProfile(
      authSession.user.uid,
      setCloudUserProfile,
      (error) => {
        console.error('Profile sync failed', error);
        handleWorkspaceError(error);
      },
    );
  }, [authSession?.user?.uid, cloudWorkspaceEnabled, handleWorkspaceError]);
  const [profileRecords, setProfileRecords, profileStorageError] = usePersistentState(
    'clariva.profiles.v1',
    {},
    isProfileRecordMap,
  );
  const [notices, setNotices, noticesStorageError] = usePersistentState('clariva.notices.v1', NOTICES, isNoticeArray);
  const [clientNotifications, setClientNotifications, clientNotificationsStorageError] = usePersistentState(
    'clariva.client-notifications.v1',
    [],
    (value) => isRecordArray(value) && value.every((notification) => (
      typeof notification.id === 'string'
      && typeof notification.guest === 'string'
      && typeof notification.reservationId === 'string'
      && typeof notification.listingId === 'string'
      && ['confirmed', 'rejected', 'cancelled', 'date-changed', 'cancellation-rejected', 'date-change-rejected'].includes(notification.status)
      && typeof notification.message === 'string'
      && typeof notification.createdAt === 'string'
      && typeof notification.read === 'boolean'
    )),
  );
  const [reviews, setReviews, reviewsStorageError] = usePersistentState('clariva.reviews.v1', [], isReviewArray);
  const [reviewResponses, setReviewResponses, reviewResponsesStorageError] = usePersistentState('clariva.review-responses.v1', [], isReviewResponseArray);
  const [maintenanceBlocks, setMaintenanceBlocks, maintenanceStorageError] = usePersistentState('clariva.maintenance-blocks.v1', MAINTENANCE_BLOCKS_SEED, isMaintenanceBlockArray);
  const [auditHistory, setAuditHistory, auditStorageError] = usePersistentState('clariva.audit-history.v1', [], isAuditArray);
  // Subagents created by owners. Stored as agent-shaped records with isSubagent + linkedOwnerId.
  const [subagents, setSubagents, _subagentsError] = usePersistentState(
    'clariva.subagents.v1',
    [],
    (value) => Array.isArray(value) && value.every((s) => s && typeof s.id === 'string' && typeof s.name === 'string'),
  );
  const [conversations, setConversations, conversationsStorageError] = usePersistentState(
    'clariva.conversations.v1',
    createInitialConversations(INBOX_THREADS, reservations, listings),
    isConversationArray,
  );
  const [firestoreConversations, setFirestoreConversations] = useState([]);
  const [conversationSyncError, setConversationSyncError] = useState('');
  const [conversationSyncing, setConversationSyncing] = useState(false);
  const [activeThreadGuest, setActiveThreadGuest] = useState('G1');
  const cloudChatEnabled = !demoMode
    && Boolean(authSession?.user?.uid)
    && ['agent', 'client'].includes(currentRole)
    && signedInRole === currentRole;
  const chatProfileId = currentRole === 'agent'
    ? authSession?.profile?.agentProfileId || authSession?.user?.uid
    : authSession?.profile?.guestProfileId || authSession?.user?.uid;

  useEffect(() => {
    if (!cloudChatEnabled) {
      setFirestoreConversations([]);
      setConversationSyncError('');
      setConversationSyncing(false);
      return undefined;
    }

    setConversationSyncError('');
    setConversationSyncing(true);
    return watchConversations({
      role: currentRole,
      uid: authSession.user.uid,
      profileId: chatProfileId,
      onChange: (threads) => {
        setFirestoreConversations(threads);
        setConversationSyncing(false);
      },
      onError: (error) => {
        console.error('Conversation sync failed', error);
        setConversationSyncError(error.message || 'Conversation sync failed.');
        setConversationSyncing(false);
      },
    });
  }, [authSession, chatProfileId, cloudChatEnabled, currentRole]);

  const [editDraft, setEditDraft] = useState(null);
  const [editGalleryIndex, setEditGalleryIndex] = useState(0);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [bookingError, setBookingError] = useState('');
  const [isBookingSubmitting, setIsBookingSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  useEffect(() => {
    if (!statusMessage) return undefined;
    const t = window.setTimeout(() => setStatusMessage(''), 8000);
    return () => window.clearTimeout(t);
  }, [statusMessage]);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [noticeTarget, setNoticeTarget] = useState('all');

  const listingById = useCallback((id) => listings.find((listing) => listing.id === id), [listings]);
  const resById = useCallback((id) => reservations.find((reservation) => reservation.id === id), [reservations]);
  const storageErrors = [
    listingsStorageError,
    reservationsSyncError,
    profileStorageError,
    noticesStorageError,
    clientNotificationsStorageError,
    reviewsStorageError,
    reviewResponsesStorageError,
    maintenanceStorageError,
    auditStorageError,
    conversationsStorageError,
  ].filter(Boolean);
  const reservationError = reservationsSyncError;
  const calendarReservations = useMemo(() => [
    ...reservations,
    ...maintenanceBlocks.map((block) => ({
      ...block,
      guest: '',
      channel: 'Maintenance',
      status: 'confirmed',
      maintenanceBlock: true,
      paid: 0,
      tasks: [],
    })),
  ], [maintenanceBlocks, reservations]);

  const recordAudit = (entry) => {
    const createdAt = new Date().toISOString();
    setAuditHistory((previous) => [{
      ...entry,
      id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      actorRole: currentRole,
      actorId: currentRole === 'owner' ? currentOwner : currentRole === 'agent' ? currentAgent : currentGuestClient,
      createdAt,
    }, ...previous].slice(0, 1000));
  };

  const profileForPerson = useCallback((role, id, person = {}) => {
    const savedProfile = profileRecords[`${role}:${id}`] || {};
    const cloudRole = authSession?.profile?.role === 'subagent' ? 'agent' : authSession?.profile?.role;
    const profileId = role === 'agent'
      ? authSession?.profile?.agentProfileId || authSession?.user?.uid
      : role === 'owner'
        ? authSession?.profile?.ownerProfileId || authSession?.user?.uid
        : role === 'client'
          ? authSession?.profile?.guestProfileId || authSession?.user?.uid
          : null;
    const cloudProfile = cloudWorkspaceEnabled && cloudRole === role && profileId === id
      ? cloudUserProfile || authSession?.profile || {}
      : {};
    return { ...person, ...cloudProfile, ...savedProfile, id };
  }, [authSession, cloudProfileId, cloudUserProfile, cloudWorkspaceEnabled, profileRecords]);

  const ownerByIdFull = useCallback((id) => {
    const owner = ownerById(id);
    return owner ? profileForPerson('owner', id, owner) : undefined;
  }, [profileForPerson]);
  const guestByIdFull = useCallback((id) => {
    const guest = guestById(id);
    return guest ? profileForPerson('client', id, guest) : undefined;
  }, [profileForPerson]);
  const fieldStaffByIdFull = useCallback((id) => {
    const staff = fieldStaffById(id);
    return staff ? profileForPerson('field', id, staff) : undefined;
  }, [profileForPerson]);

  const ownerListings = useMemo(() => listings.filter((l) => l.ownerId === currentOwner), [currentOwner, listings]);
  const ownerReservations = useMemo(() => {
    const ids = ownerListings.map((l) => l.id);
    return reservations.filter((r) => ids.includes(r.listing));
  }, [ownerListings, reservations]);
  // All agents visible in the system = seed AGENTS + owner-created subagents.
  // Subagents appear as normal agents to clients, field staff and other agents.
  const allAgents = useMemo(() => {
    const base = AGENTS.map((a) => ({ ...a, isSubagent: false, linkedOwnerId: null }));
    const extras = (subagents || []).map((s) => ({
      id: s.id,
      name: s.name,
      role: s.role || 'Sub-agent',
      isSubagent: true,
      linkedOwnerId: s.linkedOwnerId,
    }));
    return [...base, ...extras].map((agent) => profileForPerson('agent', agent.id, agent));
  }, [profileForPerson, subagents]);

  const agentByIdFull = useCallback((id) => allAgents.find((a) => a.id === id) || agentById(id), [allAgents]);
  const ownerAgents = useMemo(() => {
    const ids = [...new Set(ownerListings.map((l) => l.agentId))];
    return ids.map(agentByIdFull).filter(Boolean);
  }, [agentByIdFull, ownerListings]);
  const allOwners = useMemo(
    () => OWNERS.map((owner) => profileForPerson('owner', owner.id, owner)),
    [profileForPerson],
  );
  const allGuests = useMemo(
    () => GUESTS.map((guest) => profileForPerson('client', guest.id, guest)),
    [profileForPerson],
  );
  const allFieldStaff = useMemo(
    () => FIELD_STAFF.map((staff) => profileForPerson('field', staff.id, staff)),
    [profileForPerson],
  );

  const profilePage = useMemo(() => {
    if (!profileTarget) return null;
    const { role, id } = profileTarget;
    const ownAccountProfile = authSession?.user?.uid === id ? authSession.profile : null;
    const savedProfile = cloudWorkspaceEnabled && id === cloudProfileId
      ? cloudUserProfile || {}
      : profileRecords[`${role}:${id}`] || {};
    let person;
    let profileListings = [];
    let stays = [];

    if (role === 'agent') {
      person = agentByIdFull(id) || ownAccountProfile || {};
      profileListings = listings.filter((listing) => listing.agentId === id && listing.published !== false);
      if (!profileListings.length && person.linkedOwnerId) {
        profileListings = listings.filter((listing) => listing.ownerId === person.linkedOwnerId && listing.published !== false);
      }
    } else if (role === 'owner') {
      person = ownerByIdFull(id) || ownAccountProfile || {};
      profileListings = listings.filter((listing) => listing.ownerId === id && listing.published !== false);
    } else if (role === 'field') {
      person = fieldStaffByIdFull(id) || ownAccountProfile || {};
    } else {
      person = guestByIdFull(id) || ownAccountProfile || {};
      stays = reservations.filter((reservation) => reservation.guest === id);
    }

    const listingIds = savedProfile.listingIds;
    if ((role === 'agent' || role === 'owner') && listingIds) {
      const listingMap = new Map(listings.map((listing) => [listing.id, listing]));
      profileListings = listingIds
        .map((listingId) => listingMap.get(listingId))
        .filter((listing) => listing && listing.published !== false);
    }

    return {
      role,
      id,
      person: { ...person, ...(profileTarget.person || {}), ...ownAccountProfile, ...savedProfile, id },
      listings: profileListings,
      availableListings: role === 'agent'
        ? listings.filter((listing) => (listing.agentId === id || (person.linkedOwnerId && listing.ownerId === person.linkedOwnerId)) && listing.published !== false)
        : role === 'owner'
          ? listings.filter((listing) => listing.ownerId === id && listing.published !== false)
          : [],
      reviews,
      stays,
      returnTo: profileTarget.returnTo,
      isOwnProfile: currentRole === role && (
        (role === 'agent' && currentAgent === id)
        || (role === 'owner' && currentOwner === id)
        || (role === 'client' && currentGuestClient === id)
        || (role === 'field' && currentStaff === id)
      ),
    };
  }, [agentByIdFull, authSession, cloudProfileId, cloudUserProfile, cloudWorkspaceEnabled, currentAgent, currentGuestClient, currentOwner, currentRole, currentStaff, fieldStaffByIdFull, guestByIdFull, listings, ownerByIdFull, profileRecords, profileTarget, reservations, reviews]);

  const currentAgentRecord = useMemo(() => agentByIdFull(currentAgent), [agentByIdFull, currentAgent]);
  const topbarProfileId = currentRole === 'agent'
    ? currentAgent
    : currentRole === 'owner'
      ? currentOwner
      : currentRole === 'client'
        ? currentGuestClient
        : currentStaff;
  const topbarSavedProfile = profileRecords[`${currentRole}:${topbarProfileId}`] || {};
  const authProfileRole = authSession?.profile?.role === 'subagent' ? 'agent' : authSession?.profile?.role;
  const authProfileId = currentRole === 'agent'
    ? authSession?.profile?.agentProfileId || authSession?.user?.uid
    : currentRole === 'owner'
      ? authSession?.profile?.ownerProfileId || authSession?.user?.uid
      : currentRole === 'client'
        ? authSession?.profile?.guestProfileId || authSession?.user?.uid
        : null;
  const topbarAuthProfile = authProfileRole === currentRole && authProfileId === topbarProfileId
    ? (cloudWorkspaceEnabled ? cloudUserProfile : authSession?.profile)
    : null;
  // Only treat as Subagent mode when actively in the agent role with a subagent persona.
  const isOperatingAsSubagent = currentRole === 'agent' && Boolean(currentAgentRecord?.isSubagent);

  const activateSubagent = useCallback(({ useExistingDetails = true, name, email } = {}) => {
    const owner = ownerById(currentOwner);
    if (!owner) return null;

    // Reuse an existing subagent linked to this owner when possible
    const existing = (subagents || []).find((s) => s.linkedOwnerId === currentOwner);
    if (existing && useExistingDetails) {
      setCurrentAgent(existing.id);
      setCurrentRole('agent');
      setActiveView('dashboard');
      setStatusMessage(`Now operating as Sub-agent (${existing.name}). You have full agent capabilities.`);
      return existing;
    }

    const displayName = (name && name.trim()) || owner.name;
    const newId = `SA-${currentOwner}-${Date.now().toString(36)}`;
    const record = {
      id: newId,
      name: displayName,
      role: 'Sub-agent',
      isSubagent: true,
      linkedOwnerId: currentOwner,
      email: email || null,
      createdAt: new Date().toISOString(),
    };
    setSubagents((prev) => [...(prev || []), record]);
    setCurrentAgent(newId);
    setCurrentRole('agent');
    setActiveView('dashboard');
    setStatusMessage(`Sub-agent profile created. You are now operating as ${displayName} with full agent capabilities.`);
    return record;
  }, [currentOwner, subagents, setSubagents, setCurrentAgent, setCurrentRole, setActiveView, setStatusMessage]);

  const returnToOwnerPortal = useCallback(() => {
    const linkedOwnerId = currentAgentRecord?.linkedOwnerId || currentOwner;
    if (linkedOwnerId) setCurrentOwner(linkedOwnerId);
    setCurrentRole('owner');
    setActiveView('owner-dashboard');
    setStatusMessage('Returned to Owner portal.');
  }, [currentAgentRecord, currentOwner, setCurrentOwner, setCurrentRole, setActiveView, setStatusMessage]);

  // Subagents get full portfolio visibility (all listings). Normal agents only see assigned ones.
  const agentListings = useMemo(() => {
    if (isOperatingAsSubagent) return listings;
    return listings.filter((l) => l.agentId === currentAgent);
  }, [currentAgent, listings, isOperatingAsSubagent]);
  const agentReservations = useMemo(() => {
    if (isOperatingAsSubagent) return reservations;
    const ids = new Set(agentListings.map((listing) => listing.id));
    return reservations.filter((reservation) => ids.has(reservation.listing));
  }, [agentListings, reservations, isOperatingAsSubagent]);
  const reservationsForRole = currentRole === 'owner'
    ? ownerReservations
    : currentRole === 'agent'
      ? agentReservations
      : reservations.filter((reservation) => reservation.guest === currentGuestClient);
  const hasPendingClientAction = (reservation) => reservation.clientAction?.status === 'pending';
  const pendingAgentRequests = agentReservations.filter((reservation) => (
    (reservation.dateReserved && reservation.status === 'pending') || hasPendingClientAction(reservation)
  ));
  const pendingOwnerRequests = ownerReservations.filter((reservation) => (
    (reservation.dateReserved && reservation.status === 'pending') || hasPendingClientAction(reservation)
  ));
  const unreadClientNotifications = clientNotifications.filter((notification) => (
    notification.guest === currentGuestClient && !notification.read
  ));
  const agentOwners = useMemo(() => {
    const ids = [...new Set(agentListings.map((l) => l.ownerId).filter(Boolean))];
    return ids.map(ownerByIdFull).filter(Boolean);
  }, [agentListings, ownerByIdFull]);

  const receivedNoticesForAgent = useMemo(() => {
    const ownerIds = new Set(agentListings.map((l) => l.ownerId));
    return notices.filter((n) => ownerIds.has(n.ownerId) && (n.agentId === currentAgent || n.agentId === 'all'));
  }, [agentListings, notices, currentAgent]);

  const activeConversations = cloudChatEnabled ? firestoreConversations : conversations;
  const conversationThreads = useMemo(() => {
    if (cloudChatEnabled) {
      return firestoreConversations.map((conversation) => {
        const lastMessage = conversation.messages.at(-1);
        const lastMessageTime = lastMessage?.createdAt ? new Date(lastMessage.createdAt) : null;
        return {
          ...conversation,
          guest: conversation.guest,
          time: lastMessageTime && !Number.isNaN(lastMessageTime.getTime())
            ? lastMessageTime.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
            : '',
          last: lastMessage?.text || '',
          unread: conversation.unreadAgent || 0,
        };
      });
    }

    return INBOX_THREADS.map((thread) => {
      const conversation = conversations.find((item) => item.guest === thread.guest);
      const lastMessage = conversation?.messages.at(-1);
      return {
        ...thread,
        last: lastMessage?.text || thread.last,
        unread: conversation?.unreadAgent ?? conversation?.unread ?? thread.unread,
      };
    });
  }, [cloudChatEnabled, conversations, firestoreConversations]);

  useEffect(() => {
    if (!cloudChatEnabled || currentRole !== 'agent' || activeView !== 'inbox' || !firestoreConversations.length) return;
    const selected = firestoreConversations.find((conversation) => conversation.guest === activeThreadGuest);
    if (!selected) {
      setActiveThreadGuest(firestoreConversations[0].guest);
      return;
    }
    if (selected.unreadAgent > 0) {
      markFirestoreConversationRead(selected.id, 'agent').catch((error) => {
        console.error('Unable to mark conversation as read', error);
        setConversationSyncError(error.message || 'Unable to mark conversation as read.');
      });
    }
  }, [activeThreadGuest, activeView, cloudChatEnabled, currentRole, firestoreConversations]);

  useEffect(() => {
    if (currentRole !== 'client' || activeView !== 'client-messages') return;
    if (!cloudChatEnabled) {
      setConversations((previous) => previous.map((conversation) => (
        conversation.guest === currentGuestClient && conversation.unreadGuest
          ? { ...conversation, unreadGuest: 0 }
          : conversation
      )));
      return;
    }

    const conversation = firestoreConversations.find((item) => item.guest === currentGuestClient);
    if (!conversation?.id || !conversation.unreadGuest) return;
    markFirestoreConversationRead(conversation.id, 'guest').catch((error) => {
      console.error('Unable to mark conversation as read', error);
      setConversationSyncError(error.message || 'Unable to mark conversation as read.');
    });
  }, [activeView, cloudChatEnabled, currentGuestClient, currentRole, firestoreConversations, setConversations]);

  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    if (query.length < 2) return [];

    const results = [];
    const visibleListings = currentRole === 'owner' ? ownerListings : listings;
    const visibleReservations = currentRole === 'agent'
      ? reservations
      : currentRole === 'owner'
        ? ownerReservations
        : reservations.filter((reservation) => reservation.guest === currentGuestClient);

    visibleListings.forEach((listing) => {
      if (`${listing.name} ${listing.type}`.toLocaleLowerCase().includes(query)) {
        results.push({ type: 'listing', id: listing.id, label: listing.name, detail: `Listing · ${listing.type}` });
      }
    });

    if (currentRole === 'agent') {
      GUESTS.forEach((guest) => {
        if (`${guest.name} ${guest.contact}`.toLocaleLowerCase().includes(query)) {
          results.push({ type: 'guest', id: guest.id, label: guest.name, detail: 'Guest' });
        }
      });
    }

    visibleReservations.forEach((reservation) => {
      const guest = guestById(reservation.guest);
      const listing = listingById(reservation.listing);
      if (`${reservation.id} ${guest?.name || ''} ${listing?.name || ''}`.toLocaleLowerCase().includes(query)) {
        results.push({ type: 'reservation', id: reservation.id, label: reservation.id, detail: `${guest?.name || 'Guest'} · ${listing?.name || 'Listing'}` });
      }
    });

    return results.slice(0, 8);
  }, [currentGuestClient, currentRole, listingById, listings, ownerListings, ownerReservations, reservations, searchQuery]);

  const go = (view) => {
    setActiveView(view);
    setDrawerStack([]);
    setIsSidebarOpen(false);
  };

  const openProfile = (role, id, person = null) => {
    if (!['agent', 'owner', 'client', 'field'].includes(role) || !id) return;
    setProfileTarget({ role, id, person, returnTo: activeView === 'profile' ? 'dashboard' : activeView });
    setActiveView('profile');
    setDrawerStack([]);
    setIsSidebarOpen(false);
  };

  const selectProfilePersona = (role, id, setPersona) => {
    setPersona(id);
    if (activeView !== 'profile' || profileTarget?.role !== role) return;
    setProfileTarget((target) => target && target.role === role
      ? { ...target, id, person: null }
      : target);
  };

  const setRole = (role) => {
    setCurrentRole(role);
    setDrawerStack([]);
    setIsSidebarOpen(false);
    const nextView = role === 'agent'
      ? 'dashboard'
      : role === 'owner'
        ? 'owner-dashboard'
        : role === 'field'
          ? 'field-today'
          : 'client-booking';
    setActiveView(nextView);
  };

  const saveProfile = async (role, id, updates) => {
    const key = `${role}:${id}`;
    const signedInRole = authSession?.profile?.role === 'subagent' ? 'agent' : authSession?.profile?.role;
    const activeProfileId = role === 'agent'
      ? authSession?.profile?.agentProfileId || authSession?.user?.uid
      : role === 'owner'
        ? authSession?.profile?.ownerProfileId || authSession?.user?.uid
        : role === 'client'
          ? authSession?.profile?.guestProfileId || authSession?.user?.uid
          : null;
    if (authSession?.user?.uid && signedInRoleForSave === role && activeProfileId === id) {
      try {
        const cloudUpdates = { ...updates };
        if (typeof cloudUpdates.photoURL === 'string' && cloudUpdates.photoURL.startsWith('data:')) {
          cloudUpdates.photoURL = await uploadDataUrl(
            `users/${authSession.user.uid}/profile/avatar.jpg`,
            cloudUpdates.photoURL,
          );
        }
        await upsertUserProfile(authSession.user.uid, cloudUpdates);
        setProfileRecords((previous) => ({
          ...previous,
          [key]: { ...(previous[key] || {}), ...cloudUpdates },
        }));
      } catch (error) {
        console.error('Profile cloud save failed', error);
        setStatusMessage(`Profile could not be synced to your account: ${error.message}`);
        return false;
      }
    } else {
      setProfileRecords((previous) => ({
        ...previous,
        [key]: { ...(previous[key] || {}), ...updates },
      }));
    }

    setStatusMessage('Profile updated.');
    return true;
  };

  const updateProfileListings = (listingIds) => {
    if (!profileTarget || !['agent', 'owner'].includes(profileTarget.role)) return;
    saveProfile(profileTarget.role, profileTarget.id, { listingIds });
  };

  const closeDrawer = useCallback(() => {
    setDrawerStack([]);
    setBookingError('');
  }, []);

  const openGuestThread = (guestId) => {
    closeDrawer();
    setActiveView('inbox');
    setActiveThreadGuest(guestId);
  };

  const openReservation = (id) => {
    setDrawerStack((stack) => [...stack, { type: 'reservation', id }]);
  };

  const openGuest = (id) => {
    setDrawerStack((stack) => [...stack, { type: 'guest', id }]);
  };

  const openListing = (id) => {
    setDrawerStack((stack) => [...stack, { type: 'listing', id }]);
  };

  const startOfflineReservation = (listingId) => {
    setBookingError('');
    setDrawerStack((stack) => [...stack, { type: 'offline-reservation', id: listingId }]);
  };

  const startMaintenanceBlock = (listingId = '') => {
    setBookingError('');
    setDrawerStack((stack) => [...stack, { type: 'maintenance-block', id: listingId || 'all' }]);
  };

  const createMaintenanceBlock = (event, selectedListingId) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const listingId = selectedListingId || String(formData.get('maintenance-listing-id') || '');
    const checkIn = String(formData.get('check-in') || '');
    const checkOut = String(formData.get('check-out') || '');
    const reason = String(formData.get('maintenance-reason') || '').trim();
    const listing = listingById(listingId);
    const canManage = listing && (
      (currentRole === 'owner' && listing.ownerId === currentOwner)
      || (currentRole === 'agent' && listing.agentId === currentAgent)
    );
    if (!canManage) {
      setBookingError('You can only block dates on listings you manage.');
      return false;
    }
    if (!checkIn || !checkOut || checkIn >= checkOut || checkIn < new Date().toISOString().slice(0, 10)) {
      setBookingError('Choose valid future check-in and check-out dates.');
      return false;
    }
    const conflict = calendarReservations.some((item) => (
      item.listing === listingId
      && ['pending', 'confirmed'].includes(item.status)
      && checkIn < item.out
      && checkOut > item.in
    ));
    if (conflict) {
      setBookingError('Those dates overlap a booking or maintenance block. Choose another date range.');
      return false;
    }
    const createdAt = new Date().toISOString();
    const block = {
      id: `MAINT-${Date.now()}`,
      listing: listingId,
      in: checkIn,
      out: checkOut,
      reason: reason || 'Maintenance',
      actorRole: currentRole,
      actorId: currentRole === 'owner' ? currentOwner : currentAgent,
      createdAt,
    };
    setMaintenanceBlocks((previous) => [...previous, block]);
    recordAudit({
      entityType: 'maintenance',
      entityId: block.id,
      listingId,
      action: 'maintenance-block-created',
      details: `Blocked ${fmtDate(checkIn)} to ${fmtDate(checkOut)}: ${block.reason}`,
    });
    // Notify field staff immediately — maintenance calendar + messages
    const listingName = listing?.name || listingId;
    const actorName = currentRole === 'owner'
      ? (ownerById(currentOwner)?.name || 'Owner')
      : (agentById(currentAgent)?.name || 'Agent');
    setFieldMessages((previous) => [
      {
        id: `fm-maint-${block.id}`,
        toStaffId: 'F2',
        fromRole: currentRole === 'owner' ? 'owner' : 'agent',
        fromId: currentRole === 'owner' ? currentOwner : currentAgent,
        fromName: actorName,
        listingId,
        text: `Maintenance blocked on ${listingName}: ${fmtDate(checkIn)} → ${fmtDate(checkOut)}. ${block.reason}. Open Maintenance calendar for the full schedule.`,
        at: createdAt,
        read: false,
        type: 'maintenance-alert',
      },
      {
        id: `fm-maint-all-${block.id}`,
        toStaffId: 'all',
        fromRole: currentRole === 'owner' ? 'owner' : 'agent',
        fromId: currentRole === 'owner' ? currentOwner : currentAgent,
        fromName: actorName,
        listingId,
        text: `New maintenance window: ${listingName} (${fmtDate(checkIn)} → ${fmtDate(checkOut)}).`,
        at: createdAt,
        read: false,
        type: 'maintenance-alert',
      },
      ...previous,
    ]);
    setBookingError('');
    setDrawerStack((stack) => stack.slice(0, -1));
    setStatusMessage(`Dates blocked for work at ${listing.name}. On-site team notified.`);
    return true;
  };

  const removeMaintenanceBlock = (blockId) => {
    const block = maintenanceBlocks.find((item) => item.id === blockId);
    if (!block) return false;
    const listing = listingById(block.listing);
    const canManage = listing && (
      (currentRole === 'owner' && listing.ownerId === currentOwner)
      || (currentRole === 'agent' && listing.agentId === currentAgent)
    );
    if (!canManage) {
      setStatusMessage('You can only remove maintenance blocks from listings you manage.');
      return false;
    }
    setMaintenanceBlocks((previous) => previous.filter((item) => item.id !== blockId));
    recordAudit({
      entityType: 'maintenance',
      entityId: block.id,
      listingId: block.listing,
      action: 'maintenance-block-removed',
      details: `Removed maintenance block for ${fmtDate(block.in)} to ${fmtDate(block.out)} on ${listing?.name || 'listing'}`,
    });
    setDrawerStack([]);
    setStatusMessage('Maintenance block removed.');
    return true;
  };

  const respondToReview = (event, review) => {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get('response') || '').trim();
    if (!text || text.length > 1000) {
      setStatusMessage('Enter a response of up to 1,000 characters.');
      return false;
    }
    const listing = listingById(review.listing);
    const canManage = listing && (
      (currentRole === 'owner' && listing.ownerId === currentOwner)
      || (currentRole === 'agent' && listing.agentId === currentAgent)
    );
    if (!canManage) {
      setStatusMessage('You can only respond to reviews for listings you manage.');
      return false;
    }
    const existing = reviewResponses.find((item) => item.reviewId === review.id);
    const response = {
      id: existing?.id || `response-${review.id}`,
      reviewId: review.id,
      listingId: review.listing,
      actorRole: currentRole,
      actorId: currentRole === 'owner' ? currentOwner : currentAgent,
      text,
      createdAt: new Date().toISOString(),
    };
    setReviewResponses((previous) => existing
      ? previous.map((item) => item.reviewId === review.id ? response : item)
      : [...previous, response]);
    recordAudit({
      entityType: 'review',
      entityId: review.id,
      listingId: review.listing,
      action: existing ? 'review-response-updated' : 'review-response-created',
      details: `${existing ? 'Updated' : 'Replied to'} guest review`,
    });
    event.currentTarget.reset();
    setStatusMessage('Review response saved.');
    return true;
  };

  const startBookingRequest = (listingId) => {
    setBookingError('');
    setDrawerStack((stack) => [...stack, { type: 'booking-form', id: listingId }]);
  };

  const openThread = (guestId) => {
    setActiveThreadGuest(guestId);
    if (cloudChatEnabled) {
      const conversation = firestoreConversations.find((item) => item.guest === guestId);
      if (conversation?.id) {
        markFirestoreConversationRead(conversation.id, 'agent').catch((error) => {
          console.error('Unable to mark conversation as read', error);
          setConversationSyncError(error.message || 'Unable to mark conversation as read.');
        });
      }
      return;
    }

    setConversations((previous) => previous.map((conversation) => (
      conversation.guest === guestId && (conversation.unreadAgent || conversation.unread)
        ? { ...conversation, unread: 0, unreadAgent: 0 }
        : conversation
    )));
  };

  const sendMessage = (guestId, rawText) => {
    const text = rawText.trim();
    if (!text) {
      setStatusMessage('Enter a message before sending.');
      return false;
    }
    if (text.length > 2000) {
      setStatusMessage('Messages must be 2,000 characters or fewer.');
      return false;
    }

    const sender = currentRole === 'agent' ? 'agent' : 'guest';
    if (cloudChatEnabled) {
      const existing = firestoreConversations.find((conversation) => conversation.guest === guestId);
      const reservation = reservations.find((item) => item.guest === currentGuestClient);
      const listing = reservation ? listingById(reservation.listing) : null;
      let recipientUid = sender === 'agent'
        ? existing?.guestUid
        : existing?.agentUid || authSession.profile.assignedAgentUid || reservation?.agentUid || listing?.agentUid;
      const recipientProfileId = sender === 'agent'
        ? existing?.guestId || existing?.guest
        : existing?.agentId || authSession.profile.assignedAgentProfileId || reservation?.agentId || listing?.agentId;
      const senderProfileId = chatProfileId;

      const guestProfileId = sender === 'guest' ? senderProfileId : recipientProfileId;
      const agentProfileId = sender === 'agent' ? senderProfileId : recipientProfileId;
      const transmitMessage = async () => {
        if (!recipientProfileId) {
          throw new Error('This conversation has no assigned guest or agent profile. Ask an administrator to connect the profiles.');
        }
        if (!recipientUid) {
          const recipientRole = sender === 'agent' ? 'client' : 'agent';
          const recipient = await findUserByProfileId(recipientRole, recipientProfileId);
          recipientUid = recipient?.uid || '';
        }
        if (!recipientUid) {
          throw new Error('The other participant is not linked to a signed-in account yet. Ask an administrator to connect the profiles.');
        }

        const conversationId = existing?.id || `${encodeURIComponent(guestProfileId)}__${encodeURIComponent(agentProfileId)}`;
        const guest = sender === 'guest' ? guestById(currentGuestClient) : guestById(guestId);
        const agent = agentByIdFull(sender === 'agent' ? currentAgent : agentProfileId);
        await sendConversationMessage({
          conversationId,
          senderRole: sender,
          senderUid: authSession.user.uid,
          senderProfileId,
          recipientUid,
          recipientProfileId,
          listingId: existing?.listingId || listing?.id || '',
          guestName: guest?.name || (sender === 'guest' ? authSession.profile.name : existing?.guestName) || '',
          agentName: agent?.name || (sender === 'agent' ? authSession.profile.name : existing?.agentName) || '',
          text,
        });
      };

      return transmitMessage().then(() => {
        setConversationSyncError('');
        setStatusMessage('Message sent.');
        return true;
      }).catch((error) => {
        console.error('Message send failed', error);
        setConversationSyncError(error.message || 'Message could not be sent.');
        setStatusMessage(error.message || 'Message could not be sent.');
        return false;
      });
    }

    setConversations((previous) => {
      const existing = previous.find((conversation) => conversation.guest === guestId);
      const message = {
        id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        sender,
        text,
        createdAt: new Date().toISOString(),
      };
      if (existing) {
        return previous.map((conversation) => conversation.guest === guestId
          ? {
            ...conversation,
            unread: sender === 'guest' ? (conversation.unreadAgent ?? conversation.unread ?? 0) + 1 : 0,
            unreadAgent: sender === 'guest' ? (conversation.unreadAgent ?? conversation.unread ?? 0) + 1 : 0,
            unreadGuest: sender === 'agent' ? (conversation.unreadGuest || 0) + 1 : 0,
            messages: [...conversation.messages, message],
          }
          : conversation);
      }
      return [...previous, {
        guest: guestId,
        guestId: guestId,
        agentId: sender === 'agent' ? currentAgent : '',
        unread: sender === 'guest' ? 1 : 0,
        unreadAgent: sender === 'guest' ? 1 : 0,
        unreadGuest: sender === 'agent' ? 1 : 0,
        messages: [message],
      }];
    });
    setStatusMessage('Message sent.');
    return true;
  };

  const toggleTask = (reservationId, taskIndex) => {
    setReservations((previous) => previous.map((reservation) => (
      reservation.id === reservationId
        ? {
          ...reservation,
          tasks: reservation.tasks.map((task, index) => index === taskIndex ? { ...task, done: !task.done } : task),
        }
        : reservation
    )));
  };

  const selectSearchResult = (result) => {
    setSearchQuery('');
    setIsSearchOpen(false);
    if (result.type === 'listing') {
      openListing(result.id);
      return;
    }
    if (result.type === 'guest') {
      go('guests');
      openGuest(result.id);
      return;
    }
    if (result.type === 'reservation') {
      if (currentRole === 'client') {
        openReservation(result.id);
      } else {
        go(currentRole === 'owner' ? 'owner-financials' : 'reservations');
        openReservation(result.id);
      }
    }
  };

  const requestBooking = async (event, listingId) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const checkIn = formData.get('check-in');
    const checkOut = formData.get('check-out');
    const guestCount = Number(formData.get('guest-count'));
    const request = String(formData.get('request') || '').trim();
    const listing = listingById(listingId);

    if (!listing) {
      setBookingError('This listing is no longer available.');
      return;
    }
    if (!checkIn || !checkOut || checkIn >= checkOut) {
      setBookingError('Choose a check-out date after your check-in date.');
      return;
    }
    if (!Number.isInteger(guestCount) || guestCount < 1 || guestCount > 20) {
      setBookingError('Guest count must be between 1 and 20.');
      return;
    }
    if (request.length > 500) {
      setBookingError('Requests must be 500 characters or fewer.');
      return;
    }

    const conflicts = calendarReservations.some((reservation) => (
      reservation.listing === listingId
      && ['pending', 'confirmed'].includes(reservation.status)
      && checkIn < reservation.out
      && checkOut > reservation.in
    ));
    if (conflicts) {
      setBookingError('Those dates overlap an existing booking. Choose another date range.');
      return;
    }

    setIsBookingSubmitting(true);
    try {
      const created = await createReservation({
        guest: currentGuestClient,
        listing: listingId,
        in: checkIn,
        out: checkOut,
        channel: 'Direct',
        status: 'pending',
        paid: 0,
        paidStatus: 'Pending',
        dateReserved: true,
        request: request || '—',
        guestCount,
        tasks: [],
      });
      recordAudit({
        entityType: 'reservation',
        entityId: created.id,
        listingId,
        action: 'booking-request-created',
        details: `Client requested ${fmtDate(checkIn)} to ${fmtDate(checkOut)}`,
      });
      setBookingError('');
      setDrawerStack([]);
      setActiveView('client-booking');
      setStatusMessage(`Dates reserved for ${created.id}. The booking request is pending confirmation.`);
    } catch (error) {
      setBookingError(error.message);
    } finally {
      setIsBookingSubmitting(false);
    }
  };

  const reserveOfflineDates = async (event, listingId) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const checkIn = String(formData.get('check-in') || '');
    const checkOut = String(formData.get('check-out') || '');
    const guestName = String(formData.get('offline-guest') || '').trim();
    const request = String(formData.get('request') || '').trim();
    const listing = listingById(listingId);
    const canManage = listing && (
      (currentRole === 'owner' && listing.ownerId === currentOwner)
      || (currentRole === 'agent' && listing.agentId === currentAgent)
    );

    if (!canManage) {
      setBookingError('You can only reserve dates on listings you manage.');
      return;
    }
    if (!checkIn || !checkOut || checkIn >= checkOut || checkIn < new Date().toISOString().slice(0, 10)) {
      setBookingError('Choose valid future check-in and check-out dates.');
      return;
    }
    if (guestName.length > 100 || request.length > 500) {
      setBookingError('Guest name must be 100 characters or fewer and notes 500 characters or fewer.');
      return;
    }
    const conflicts = calendarReservations.some((reservation) => (
      reservation.listing === listingId
      && ['pending', 'confirmed'].includes(reservation.status)
      && checkIn < reservation.out
      && checkOut > reservation.in
    ));
    if (conflicts) {
      setBookingError('Those dates overlap an existing booking. Choose another date range.');
      return;
    }

    try {
      const created = await createReservation({
        guest: 'offline',
        offlineGuestName: guestName || 'Offline guest',
        offlineBooking: true,
        bookedByRole: currentRole,
        bookedById: currentRole === 'owner' ? currentOwner : currentAgent,
        listing: listingId,
        in: checkIn,
        out: checkOut,
        channel: 'Offline',
        status: 'confirmed',
        dateReserved: true,
        paid: 0,
        paidStatus: 'Offline',
        request: request || 'Offline reservation',
        guestCount: 1,
        tasks: [],
      });
      recordAudit({
        entityType: 'reservation',
        entityId: created.id,
        listingId,
        action: 'offline-reservation-created',
        details: `Offline reservation created for ${guestName || 'Offline guest'} from ${fmtDate(checkIn)} to ${fmtDate(checkOut)}`,
      });
      setBookingError('');
      setDrawerStack((stack) => stack.slice(0, -1));
      setStatusMessage(`Dates reserved for an offline client on ${listing.name} (${fmtDate(checkIn)} to ${fmtDate(checkOut)}).`);
      return created;
    } catch (error) {
      setBookingError(error.message);
      return null;
    }
  };

  const handleReservationDecision = async (reservationId, decision) => {
    try {
      const updated = await decideReservation(reservationId, decision);
      if (updated) { setCalendarAlerts((prev) => [{ id: `cal-${Date.now()}`, message: `Reservation ${reservationId} ${decision}.`, at: new Date().toISOString() }, ...prev].slice(0, 50)); }
      const listing = listingById(updated.listing);
      const action = decision === 'confirmed' ? 'accepted' : 'rejected';
      const message = `Your booking request for ${listing?.name || 'the listing'} (${fmtDate(updated.in)} to ${fmtDate(updated.out)}) was ${action}.`;
      setClientNotifications((previous) => [
        ...previous.filter((notification) => notification.id !== `reservation-${updated.id}-${decision}`),
        {
          id: `reservation-${updated.id}-${decision}`,
          guest: updated.guest,
          reservationId: updated.id,
          listingId: updated.listing,
          status: decision,
          message,
          createdAt: updated.updatedAt,
          read: false,
        },
      ]);
      recordAudit({
        entityType: 'reservation',
        entityId: updated.id,
        listingId: updated.listing,
        action: `booking-request-${decision}`,
        details: `Agent ${decision} booking request for ${fmtDate(updated.in)} to ${fmtDate(updated.out)}`,
      });
      setStatusMessage(`Request ${updated.id} ${action}. The client has been notified.`);
      return updated;
    } catch (error) {
      setStatusMessage(error.message);
      return null;
    }
  };

  const requestClientReservationAction = (reservationId, action) => {
    const reservation = reservations.find((item) => item.id === reservationId);
    if (!reservation || reservation.guest !== currentGuestClient) {
      setStatusMessage('This stay is not available in the selected client account.');
      return false;
    }
    if (reservation.status !== 'confirmed' || reservation.out <= new Date().toISOString().slice(0, 10)) {
      setStatusMessage('Only upcoming, confirmed stays can be changed or cancelled.');
      return false;
    }
    if (hasPendingClientAction(reservation)) {
      setStatusMessage('A request for this stay is already awaiting agent review.');
      return false;
    }
    if (action.type === 'date-change') {
      if (!action.in || !action.out || action.in >= action.out || action.in < new Date().toISOString().slice(0, 10)) {
        setStatusMessage('Choose valid future check-in and check-out dates.');
        return false;
      }
      const conflict = calendarReservations.some((other) => (
        other.id !== reservation.id
        && other.listing === reservation.listing
        && ['pending', 'confirmed'].includes(other.status)
        && action.in < other.out
        && action.out > other.in
      ));
      if (conflict) {
        setStatusMessage('Those dates are unavailable for this listing. Choose another range.');
        return false;
      }
    }

    const requestedAt = new Date().toISOString();
    setReservations((previous) => previous.map((item) => (
      item.id === reservationId
        ? {
          ...item,
          clientAction: {
            ...action,
            status: 'pending',
            requestedAt,
            originalIn: item.in,
            originalOut: item.out,
          },
          updatedAt: requestedAt,
        }
        : item
    )));
    setStatusMessage(action.type === 'cancellation'
      ? 'Cancellation request sent to your agent.'
      : 'Date change request sent to your agent.');
    recordAudit({
      entityType: 'reservation',
      entityId: reservationId,
      listingId: reservation.listing,
      action: action.type === 'cancellation' ? 'cancellation-request-created' : 'date-change-request-created',
      details: action.type === 'cancellation'
        ? `Client requested cancellation of ${fmtDate(reservation.in)} to ${fmtDate(reservation.out)}`
        : `Client requested date change to ${fmtDate(action.in)} to ${fmtDate(action.out)}`,
    });
    return true;
  };

  const handleClientActionDecision = (reservationId, decision) => {
    const reservation = reservations.find((item) => item.id === reservationId);
    const action = reservation?.clientAction;
    if (!reservation || action?.status !== 'pending' || !['approved', 'rejected'].includes(decision)) {
      setStatusMessage('This change request has already been handled.');
      return false;
    }
    if (decision === 'approved' && action.type === 'date-change') {
      const conflict = calendarReservations.some((other) => (
        other.id !== reservationId
        && other.listing === reservation.listing
        && ['pending', 'confirmed'].includes(other.status)
        && action.in < other.out
        && action.out > other.in
      ));
      if (conflict) {
        setStatusMessage('Those dates are no longer available. Reject this request and ask the client to choose another range.');
        return false;
      }
    }

    const now = new Date().toISOString();
    const nextAction = { ...action, status: decision, reviewedAt: now };
    const updated = {
      ...reservation,
      ...(decision === 'approved' && action.type === 'cancellation' ? { status: 'cancelled' } : {}),
      ...(decision === 'approved' && action.type === 'date-change' ? { in: action.in, out: action.out } : {}),
      clientAction: nextAction,
      updatedAt: now,
    };
    setReservations((previous) => previous.map((item) => item.id === reservationId ? updated : item));

    const listing = listingById(reservation.listing);
    const dates = action.type === 'date-change'
      ? `${fmtDate(action.in)} to ${fmtDate(action.out)}`
      : `${fmtDate(reservation.in)} to ${fmtDate(reservation.out)}`;
    const result = action.type === 'cancellation'
      ? decision === 'approved' ? 'cancelled' : 'not approved'
      : decision === 'approved' ? 'changed' : 'not approved';
    const id = `client-action-${reservationId}-${action.requestedAt}`;
    setClientNotifications((previous) => [
      ...previous.filter((notification) => notification.id !== id),
      {
        id,
        guest: reservation.guest,
        reservationId,
        listingId: reservation.listing,
        status: action.type === 'cancellation'
          ? decision === 'approved' ? 'cancelled' : 'cancellation-rejected'
          : decision === 'approved' ? 'date-changed' : 'date-change-rejected',
        message: action.type === 'cancellation'
          ? `Your cancellation request for ${listing?.name || 'the listing'} (${dates}) was ${result}.`
          : `Your date change request for ${listing?.name || 'the listing'} (${dates}) was ${result}.`,
        createdAt: now,
        read: false,
      },
    ]);
    recordAudit({
      entityType: 'reservation',
      entityId: reservationId,
      listingId: reservation.listing,
      action: `${action.type}-${decision}`,
      details: action.type === 'cancellation'
        ? `Agent ${decision} cancellation request`
        : `Agent ${decision} date change request: ${fmtDate(action.in)} to ${fmtDate(action.out)}`,
    });
    setStatusMessage(`Client request for ${reservation.id} ${decision}. The client has been notified.`);
    return true;
  };

  const markClientNotificationRead = (notificationId) => {
    setClientNotifications((previous) => previous.map((notification) => (
      notification.id === notificationId ? { ...notification, read: true } : notification
    )));
  };

  const submitStayReview = (reservationId, rating, comment) => {
    const reservation = reservations.find((item) => item.id === reservationId);
    if (!reservation || reservation.guest !== currentGuestClient || reservation.status !== 'confirmed'
      || reservation.out >= new Date().toISOString().slice(0, 10)) {
      setStatusMessage('Reviews are available only for your completed confirmed stays.');
      return false;
    }
    if (reviews.some((review) => review.reservationId === reservationId)) {
      setStatusMessage('A review has already been submitted for this stay.');
      return false;
    }
    const normalizedComment = comment.trim();
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !normalizedComment || normalizedComment.length > 1000) {
      setStatusMessage('Choose a 1–5 star rating and enter a review of up to 1,000 characters.');
      return false;
    }
    setReviews((previous) => [...previous, {
      id: `review-${reservationId}`,
      reservationId,
      guest: currentGuestClient,
      listing: reservation.listing,
      rating,
      comment: normalizedComment,
      createdAt: new Date().toISOString(),
    }]);
    recordAudit({
      entityType: 'review',
      entityId: `review-${reservationId}`,
      listingId: reservation.listing,
      action: 'guest-review-created',
      details: `Guest submitted a ${rating}-star review for reservation ${reservationId}`,
    });
    setStatusMessage('Thanks for sharing your stay review.');
    return true;
  };

  const drawerBack = () => {
    setDrawerStack((stack) => stack.slice(0, -1));
  };

  useEffect(() => {
    document.body.setAttribute('data-role', currentRole);
  }, [currentRole]);

  const renderCalendarGrid = (gridElId, listingsSubset, opts = {}) => {
    const mode = opts.mode || 'agent';
    const calendarStartDate = opts.startDate || calendarStart;
    const calendarDays = Array.from({ length: CAL_DAYS }, (_, i) => {
      const d = new Date(calendarStartDate);
      d.setDate(d.getDate() + i);
      const isToday = d.toDateString() === new Date().toDateString();
      return { date: d, isToday };
    });

    const cells = [];
    cells.push(<div key="corner" className="cal-corner" />);
    calendarDays.forEach((day, idx) => {
      cells.push(
      <div
        key={`head-${idx}`}
        className={`cal-day-head${day.isToday ? ' today' : ''}${day.date.getDate() === 1 || idx === 0 ? ' month-start' : ''}`}
        title={day.date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
      >
        <span className="dow">{day.date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
        <span className="cal-day-number">{day.date.getDate()}</span>
        {(day.date.getDate() === 1 || idx === 0) && <span className="cal-month-label">{day.date.toLocaleDateString('en-US', { month: 'short' })}</span>}
      </div>
      );
    });

    listingsSubset.forEach((listing) => {
      cells.push(
        <div key={`label-${listing.id}`} className="cal-row-label">
          <span>{listing.name}</span>
          <small>{listing.type}</small>
        </div>,
      );
      const trackCells = [];
      for (let i = 0; i < CAL_DAYS; i += 1) trackCells.push(<div key={`${listing.id}-cell-${i}`} className="cal-cell" />);
      cells.push(
        <div key={`track-${listing.id}`} className="cal-track">
          {trackCells}
          {calendarReservations.filter((r) => {
            if (r.listing !== listing.id) return false;
            if (opts.status === 'rejected') return r.status === 'rejected';
            if (r.status === 'rejected') return false;
            if (opts.status === 'pending') return r.status === 'pending';
            if (opts.status === 'confirmed') return r.status === 'confirmed' && !r.offlineBooking && !r.maintenanceBlock;
            if (opts.status === 'offline') return r.offlineBooking;
            if (opts.status === 'maintenance') return r.maintenanceBlock;
            if (opts.status === 'cancelled') return r.status === 'cancelled';
            return true;
          }).map((r) => {
            const s = Math.round((new Date(`${r.in}T00:00:00`).getTime() - calendarStartDate.getTime()) / (1000 * 60 * 60 * 24));
            const e = Math.round((new Date(`${r.out}T00:00:00`).getTime() - calendarStartDate.getTime()) / (1000 * 60 * 60 * 24));
            const startCol = Math.max(1, s + 1);
            const endCol = Math.min(CAL_DAYS + 1, e + 1);
            if (endCol <= 1 || startCol > CAL_DAYS) return null;
            const isMine = mode === 'client' && r.guest === currentGuestClient;
            const isCancelled = r.status === 'cancelled';
            const isMaintenance = Boolean(r.maintenanceBlock);
            const offlineBy = r.offlineBooking
              ? r.bookedByRole === 'owner'
                ? ownerById(r.bookedById)?.name || 'owner'
                : agentById(r.bookedById)?.name || 'agent'
              : '';
            const label = isMaintenance
              ? 'Maintenance'
              : isCancelled
              ? 'Cancelled'
              : mode === 'client'
                ? (isMine ? (r.status === 'pending' ? 'Your request · pending' : 'Your stay') : 'Reserved')
                : r.offlineBooking
                  ? `Offline hold · ${offlineBy}`
                  : guestById(r.guest)?.name || 'Guest';
            const bg = isMaintenance
              ? 'var(--danger)'
              : isCancelled
              ? 'var(--ink-faint)'
              : mode === 'client'
                ? (isMine ? 'var(--teal)' : '#9ca3af')
                : r.offlineBooking
                  ? 'var(--warning)'
                  : CHANNEL_COLOR[r.channel] || '#2C5F58';
            const clickable = mode !== 'client';
            return (
              <button
                key={`${listing.id}-${r.id}`}
                className={`cal-bar${r.status === 'pending' ? ' pending' : ''}${isCancelled ? ' cancelled' : ''}${mode === 'client' && isMine ? ' client-stay-bar' : ''}${isMaintenance ? ' maintenance-bar' : ''}${r.offlineBooking ? ' offline-bar' : ''}`}
                style={{ gridColumn: `${startCol}/${endCol}`, background: bg, cursor: clickable ? 'pointer' : 'default' }}
                onClick={clickable ? () => (isMaintenance ? openMaintenanceBlock(r.id) : openReservation(r.id)) : undefined}
                type="button"
                aria-label={`${label}, ${listing.name}, ${fmtDate(r.in)} to ${fmtDate(r.out)}, ${r.status}`}
                title={`${label} · ${r.status === 'pending' ? 'Reserved pending confirmation' : r.status}`}
              >
                {label}
                {mode !== 'client' && <span className="ch">· {isMaintenance ? r.reason : r.channel}</span>}
                {r.status === 'pending' && !(mode === 'client' && isMine) && <span className="ch">· Pending</span>}
              </button>
            );
          })}
        </div>
      );
    });

    return (
      <div id={gridElId} className="cal-grid" style={{ gridTemplateRows: `44px repeat(${listingsSubset.length}, 70px)`, '--days': CAL_DAYS }}>
        {cells}
      </div>
    );
  };

  const openMaintenanceBlock = (id) => {
    setDrawerStack((stack) => [...stack, { type: 'maintenance-detail', id }]);
  };

  const renderGallery = (listing) => {
    const photos = listing.photos && listing.photos.length ? listing.photos : [{ type: 'placeholder', label: 'No photos yet' }];
    const safeIndex = ((galleryIndex % photos.length) + photos.length) % photos.length;
    const photo = photos[safeIndex];
    const isImage = photo.type === 'image';
    const slide = isImage ? <img src={photo.src} alt={listing.name} className="gallery-img" /> : <div className="gallery-placeholder" style={{ background: `linear-gradient(135deg, ${PHOTO_TINTS[safeIndex % PHOTO_TINTS.length]}, var(--paper))` }}><Icon name="home2" /><span>{photo.label || 'Photo'}</span></div>;
    const canEdit = (currentRole === 'owner' && listing.ownerId === currentOwner) || (currentRole === 'agent' && !listing.ownerId && listing.agentId === currentAgent);

    return (
      <>
        <div className="gallery-frame">
          {slide}
          {photos.length > 1 && (
            <>
              <button className="gallery-arrow left" type="button" aria-label="Previous photo" onClick={() => setGalleryIndex((idx) => idx - 1)}>‹</button>
              <button className="gallery-arrow right" type="button" aria-label="Next photo" onClick={() => setGalleryIndex((idx) => idx + 1)}>›</button>
            </>
          )}
          <div className="gallery-count">{safeIndex + 1} / {photos.length}</div>
        </div>
        {canEdit && (
          <button className="btn btn-ghost" style={{ width: '100%', justifyContent: 'center', marginTop: '8px' }} onClick={() => openListingEditor(listing.id)} type="button">
            Edit listing
          </button>
        )}
      </>
    );
  };

  const openListingEditor = (existingId) => {
    const src = existingId ? listingById(existingId) : null;
    const draft = src ? {
      id: src.id,
      name: src.name,
      type: src.type,
      rate: src.rate,
      occ: src.occ,
      photos: (src.photos || []).map((p) => ({ ...p })),
      amenities: [...(src.amenities || [])],
      guestGuide: {
        checkIn: src.guestGuide?.checkIn || '',
        checkOut: src.guestGuide?.checkOut || '',
        wifiName: src.guestGuide?.wifiName || '',
        wifiPassword: src.guestGuide?.wifiPassword || '',
        instructions: src.guestGuide?.instructions || '',
        houseRules: src.guestGuide?.houseRules || '',
        localTips: src.guestGuide?.localTips || '',
      },
      ownerId: src.ownerId || null,
      ownerName: src.ownerName || '',
      agentId: src.agentId,
    } : {
      id: `L${Date.now().toString(36)}`,
      name: '',
      type: '',
      rate: 100,
      occ: '0%',
      photos: [],
      amenities: [],
      guestGuide: { checkIn: '', checkOut: '', wifiName: '', wifiPassword: '', instructions: '', houseRules: '', localTips: '' },
      ownerId: currentRole === 'owner' ? currentOwner : null,
      ownerName: '',
      agentId: currentRole === 'agent' ? currentAgent : (ownerAgents[0]?.id || AGENTS[0].id),
    };
    setEditDraft(draft);
    setEditGalleryIndex(0);
    setDrawerStack((stack) => [...stack, { type: 'listing-edit', id: draft.id }]);
  };

  const renderEditGallery = () => {
    if (!editDraft) return null;
    const photos = editDraft.photos.length ? editDraft.photos : [{ type: 'placeholder', label: 'No photos yet' }];
    const safeIndex = ((editGalleryIndex % photos.length) + photos.length) % photos.length;
    const photo = photos[safeIndex];
    const slide = photo.type === 'image' ? <img src={photo.src} alt={editDraft.name} className="gallery-img" /> : <div className="gallery-placeholder" style={{ background: `linear-gradient(135deg, ${PHOTO_TINTS[safeIndex % PHOTO_TINTS.length]}, var(--paper))` }}><Icon name="home2" /><span>{photo.label || 'Photo'}</span></div>;

    return (
      <div className="drawer-section">
        <div className="drawer-label">Photos</div>
        <div className="gallery-frame">
          {slide}
          {photos.length > 1 && (
            <>
              <button className="gallery-arrow left" type="button" aria-label="Previous photo" onClick={() => setEditGalleryIndex((idx) => idx - 1)}>‹</button>
              <button className="gallery-arrow right" type="button" aria-label="Next photo" onClick={() => setEditGalleryIndex((idx) => idx + 1)}>›</button>
            </>
          )}
          <div className="gallery-count">{safeIndex + 1} / {photos.length}</div>
        </div>
        <div style={{ display: 'flex', gap: '8px', marginTop: '8px' }}>
          <input id="edit-photo-upload" type="file" accept="image/*" style={{ display: 'none' }} onChange={handleEditPhotoUpload} />
          <button className="btn btn-ghost" style={{ flex: 1, justifyContent: 'center' }} type="button" onClick={() => document.getElementById('edit-photo-upload')?.click()}>+ Add photo</button>
          {editDraft.photos.length > 0 && (
            <button className="btn btn-ghost" type="button" onClick={removeEditPhoto}>Remove this photo</button>
          )}
        </div>
      </div>
    );
  };

  const handleEditPhotoUpload = (evt) => {
    const file = evt.target.files?.[0];
    if (!file) return;
    optimizeImage(file).then(({ dataUrl }) => {
      setEditDraft((draft) => {
        if (!draft) return draft;
        const nextPhotos = [...draft.photos, { type: 'image', src: dataUrl }];
        return { ...draft, photos: nextPhotos };
      });
      setEditGalleryIndex((prev) => prev + 1);
    }).catch((error) => setStatusMessage(error.message));
  };

  const removeEditPhoto = () => {
    if (!editDraft || !editDraft.photos.length) return;
    setEditDraft((draft) => {
      if (!draft) return draft;
      const nextPhotos = draft.photos.filter((_, idx) => idx !== editGalleryIndex);
      const nextIndex = Math.max(0, editGalleryIndex - 1);
      setEditGalleryIndex(nextIndex);
      return { ...draft, photos: nextPhotos };
    });
  };

  const saveListingEditor = async () => {
    if (!editDraft) return;
    const name = document.getElementById('edit-name')?.value?.trim();
    if (!name) {
      setStatusMessage('Please enter a name for the listing.');
      document.getElementById('edit-name')?.focus();
      return;
    }
    const rateInput = document.getElementById('edit-rate');
    const rate = Number(rateInput?.value);
    if (!Number.isFinite(rate) || rate <= 0) {
      setStatusMessage('Enter a nightly rate greater than zero.');
      rateInput?.focus();
      return;
    }

    let nextDraft = {
      ...editDraft,
      name,
      type: document.getElementById('edit-type')?.value?.trim() || 'Property',
      rate,
      amenities: (document.getElementById('edit-amenities')?.value || '')
        .split('\n')
        .map((amenity) => amenity.trim())
        .filter(Boolean)
        .slice(0, 40),
      guestGuide: {
        checkIn: (document.getElementById('edit-guide-checkin')?.value || '').trim(),
        checkOut: (document.getElementById('edit-guide-checkout')?.value || '').trim(),
        wifiName: (document.getElementById('edit-guide-wifi-name')?.value || '').trim(),
        wifiPassword: (document.getElementById('edit-guide-wifi-password')?.value || '').trim(),
        instructions: (document.getElementById('edit-guide-instructions')?.value || '').trim(),
        houseRules: (document.getElementById('edit-guide-rules')?.value || '').trim(),
        localTips: (document.getElementById('edit-guide-tips')?.value || '').trim(),
      },
    };

    if (currentRole === 'agent') {
      const ownerInput = (document.getElementById('edit-owner')?.value || '').trim();
      const matched = ownerInput ? OWNERS.find((o) => o.name.toLowerCase() === ownerInput.toLowerCase()) : null;
      nextDraft.ownerId = matched ? matched.id : null;
      nextDraft.ownerName = matched ? '' : (ownerInput || '');
    }

    if (cloudWorkspaceEnabled) {
      try {
        nextDraft = {
          ...nextDraft,
          photos: await Promise.all(nextDraft.photos.map(async (photo, index) => {
            if (photo.type !== 'image' || !photo.src?.startsWith('data:')) return photo;
            const src = await uploadDataUrl(
              `users/${authSession.user.uid}/listing-uploads/${nextDraft.id}-${Date.now()}-${index}.jpg`,
              photo.src,
            );
            return { ...photo, src };
          })),
        };
      } catch (error) {
        console.error('Listing photo upload failed', error);
        setStatusMessage(`Listing photo upload failed: ${error.message}`);
        return;
      }
    }

    const existing = listings.find((l) => l.id === nextDraft.id);
    if (existing) {
      setListings((prev) => prev.map((l) => (l.id === nextDraft.id ? { ...l, ...nextDraft } : l)));
    } else {
      setListings((prev) => [...prev, { ...nextDraft }]);
      if (activeView === 'profile' && profileTarget && ['agent', 'owner'].includes(profileTarget.role)) {
        const currentIds = profilePage?.person?.listingIds || profilePage?.listings.map((listing) => listing.id) || [];
        await saveProfile(profileTarget.role, profileTarget.id, {
          listingIds: [...new Set([...currentIds, nextDraft.id])],
        });
      }
    }

    setEditDraft(null);
    setDrawerStack([]);
  };

  const sendOwnerNotice = (eventOrPayload) => {
    let target = 'all';
    let text = '';
    let requestType = 'general';
    let listingId = null;

    if (eventOrPayload && typeof eventOrPayload.preventDefault === 'function') {
      eventOrPayload.preventDefault();
      const formData = new FormData(eventOrPayload.currentTarget);
      target = String(formData.get('notice-target') || noticeTarget || 'all');
      text = String(formData.get('notice-text') || '').trim();
      requestType = String(formData.get('notice-type') || 'general');
      listingId = String(formData.get('notice-listing') || '') || null;
    } else if (eventOrPayload && typeof eventOrPayload === 'object') {
      target = String(eventOrPayload.target || noticeTarget || 'all');
      text = String(eventOrPayload.text || '').trim();
      requestType = String(eventOrPayload.requestType || 'general');
      listingId = eventOrPayload.listingId || null;
    }

    if (!text) {
      setStatusMessage('Write a short note before sending.');
      return false;
    }
    if (text.length > 2000) {
      setStatusMessage('Notes must be 2,000 characters or fewer.');
      return false;
    }

    const noticeId = `N${Date.now()}`;
    const typePrefix = requestType !== 'general' ? `[${requestType.replace('_', ' ')}] ` : '';

    setNotices((prev) => [
      ...prev,
      {
        id: noticeId,
        ownerId: currentOwner,
        agentId: target,
        date: new Date().toISOString().slice(0, 10),
        text: `${typePrefix}${text}`,
        requestType,
        listingId,
      },
    ]);

    setStatusMessage(target === 'all' ? 'Notice sent to all agents.' : 'Notice sent to your agent.');
    return true;
  };

  const currentStaffMember = fieldStaffByIdFull(currentStaff);

  const fieldTasks = useMemo(() => {
    const rows = [];
    reservations.forEach((r) => {
      (r.tasks || []).forEach((task, taskIndex) => {
        if (task.assignee === currentStaff) {
          rows.push({
            ...task,
            resId: r.id,
            taskIndex,
            listingId: r.listing,
            guestId: r.guest,
          });
        }
      });
    });
    return rows;
  }, [reservations, currentStaff]);

  const fieldMessagesForStaff = useMemo(
    () => fieldMessages.filter((m) => m.toStaffId === currentStaff || m.toStaffId === 'all'),
    [fieldMessages, currentStaff],
  );

  const fieldUnreadCount = fieldMessagesForStaff.filter((m) => !m.read).length;

  const assignTask = (reservationId, taskIndex, staffId) => {
    const staff = fieldStaffById(staffId);
    setReservations((previous) => previous.map((reservation) => {
      if (reservation.id !== reservationId) return reservation;
      return {
        ...reservation,
        tasks: (reservation.tasks || []).map((task, index) => (
          index === taskIndex
            ? { ...task, assignee: staffId || undefined, kind: task.kind || 'cleaning' }
            : task
        )),
      };
    }));
    const res = reservations.find((r) => r.id === reservationId);
    const task = res?.tasks?.[taskIndex];
    const listing = res ? listingById(res.listing) : null;
    if (staffId && task) {
      setFieldMessages((prev) => [
        {
          id: `fm-assign-${Date.now()}`,
          toStaffId: staffId,
          fromRole: 'agent',
          fromId: currentAgent,
          fromName: agentById(currentAgent)?.name || 'Office',
          listingId: res?.listing || null,
          text: `New job assigned: “${task.t}”${listing ? ` at ${listing.name}` : ''}. Open Today to see it.`,
          at: new Date().toISOString(),
          read: false,
          type: 'dispatch',
        },
        ...prev,
      ]);
      notifyPeople({
        title: 'New job assigned',
        body: `${task.t}${listing ? ` · ${listing.name}` : ''}`,
        whatsappText: `Clariva job for ${staff?.name || 'you'}: ${task.t}${listing ? ` at ${listing.name}` : ''}`,
        phone: staff?.phone,
      });
    }
    setStatusMessage(staff
      ? `Assigned to ${staff.name.split(' ')[0]}. They will see it under Today.`
      : 'Assignee cleared.');
    return true;
  };

  const completeFieldTask = (reservationId, taskIndex, note = '', proofPhotos = []) => {
    const staff = fieldStaffById(currentStaff);
    const photos = Array.isArray(proofPhotos) ? proofPhotos.slice(0, 5) : [];
    setReservations((previous) => previous.map((reservation) => {
      if (reservation.id !== reservationId) return reservation;
      return {
        ...reservation,
        tasks: (reservation.tasks || []).map((task, index) => (
          index === taskIndex
            ? {
              ...task,
              done: true,
              overdue: false,
              completionNote: note || undefined,
              completedAt: new Date().toISOString(),
              completedBy: currentStaff,
              proofPhotos: photos.length ? photos : undefined,
            }
            : task
        )),
      };
    }));
    const res = reservations.find((r) => r.id === reservationId);
    const task = res?.tasks?.[taskIndex];
    if (typeof recordAudit === 'function') {
      recordAudit({
        entityType: 'task',
        entityId: `${reservationId}-${taskIndex}`,
        listingId: res?.listing || '',
        action: 'field-task-completed',
        details: `${staff?.name || 'Field staff'} completed “${task?.t || 'task'}”${note ? `: ${note}` : ''}${photos.length ? ` (${photos.length} photo${photos.length === 1 ? '' : 's'})` : ''}`,
      });
    }
    const listing = res?.listing ? listingById(res.listing) : null;
    const baseUpdate = {
      listingId: listing?.id || res?.listing || '',
      listingName: listing?.name || 'Property',
      taskTitle: task?.t || 'Job',
      note: note || '',
      staffId: currentStaff,
      staffName: staff?.name || 'On-site',
      reservationId,
      at: new Date().toISOString(),
      read: false,
      proofPhotos: photos,
    };
    // Notify owner
    if (listing?.ownerId) {
      const update = { ...baseUpdate, id: `job-${Date.now()}-o`, ownerId: listing.ownerId };
      setOwnerJobUpdates((prev) => [update, ...prev]);
      notifyPeople({
        title: 'Job done on your home',
        body: `${update.taskTitle} · ${listing.name} · ${update.staffName}`,
        whatsappText: `Clariva: ${update.staffName} finished “${update.taskTitle}” at ${listing.name}.${note ? ` Note: ${note}` : ''}`,
      });
    }
    // Notify managing agent
    if (listing?.agentId) {
      const update = { ...baseUpdate, id: `job-${Date.now()}-a`, agentId: listing.agentId };
      setAgentJobUpdates((prev) => [update, ...prev]);
      notifyPeople({
        title: 'On-site job completed',
        body: `${update.taskTitle} · ${listing.name} · ${update.staffName}`,
        whatsappText: `Clariva: ${update.staffName} finished “${update.taskTitle}” at ${listing.name}.${note ? ` Note: ${note}` : ''}`,
      });
    }
    setStatusMessage(
      listing?.agentId
        ? 'Marked done — agent and owner can see this now.'
        : 'Marked done — office and owner can see this now.',
    );
    return true;
  };

  const markFieldMessageRead = (msgId) => {
    setFieldMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, read: true } : m)));
  };

  const markAgentRepliesRead = (agentId) => {
    if (!agentId) return;
    setFieldMessages((previous) => {
      let changed = false;
      const next = previous.map((message) => {
        if (message.fromRole !== 'agent' || message.fromId !== agentId) return message;
        const replies = message.replies || [];
        if (!replies.some((reply) => !reply.readByAgent)) return message;
        changed = true;
        return { ...message, replies: replies.map((reply) => ({ ...reply, readByAgent: true })) };
      });
      return changed ? next : previous;
    });
  };

  const replyFieldMessage = (msgId, text) => {
    const staff = fieldStaffById(currentStaff);
    setFieldMessages((prev) => prev.map((m) => {
      if (m.id !== msgId) return m;
      const replies = [...(m.replies || []), {
        id: `fmr-${Date.now()}`,
        fromName: staff?.name || 'Field staff',
        fromStaffId: currentStaff,
        text,
        at: new Date().toISOString(),
        readByAgent: false,
      }];
      return { ...m, replies, read: true };
    }));
    notifyPeople({
      title: 'On-site reply',
      body: `${staff?.name || 'On-site'}: ${text.slice(0, 80)}`,
      whatsappText: `Clariva reply from ${staff?.name || 'on-site'}: ${text}`,
    });
    setStatusMessage('Reply sent — office can see it under On-site replies.');
    return true;
  };

  const dispatchFieldMessage = ({ toStaffId, listingId, text, fromRole, fromId, fromName }) => {
    const body = String(text || '').trim();
    if (!body) {
      setStatusMessage('Write a message before sending.');
      return false;
    }
    const agent = agentById(currentAgent);
    const staff = toStaffId && toStaffId !== 'all' ? fieldStaffById(toStaffId) : null;
    const who = staff ? staff.name.split(' ')[0] : 'everyone on-site';
    const role = fromRole || (currentRole === 'owner' ? 'owner' : 'agent');
    const msg = {
      id: `fm-dispatch-${Date.now()}`,
      toStaffId: toStaffId || 'all',
      fromRole: role,
      fromId: fromId || (role === 'owner' ? currentOwner : currentAgent),
      fromName: fromName || (role === 'owner' ? (ownerById(currentOwner)?.name || 'Owner') : (agent?.name || 'Office')),
      listingId: listingId || null,
      text: body,
      at: new Date().toISOString(),
      read: false,
      type: role === 'owner' ? 'owner-request' : 'dispatch',
    };
    setFieldMessages((prev) => [msg, ...prev]);
    try { window.__clarivaLastFieldMsg = msg; } catch (e) { /* ignore */ }
    const staffPhone = staff?.phone;
    notifyPeople({
      title: 'Message to on-site',
      body: `${who}: ${body.slice(0, 80)}`,
      whatsappText: `Clariva: ${body}`,
      phone: staffPhone,
    });
    setStatusMessage(role === 'owner'
      ? `Message sent to ${who}. Replies will appear here in On-site chat.`
      : `Sent to ${who}: “${body.slice(0, 60)}${body.length > 60 ? '…' : ''}” — replies will appear in On-site replies.`);
    return true;
  };

  const markOwnerJobRead = (id) => {
    setOwnerJobUpdates((prev) => prev.map((u) => (u.id === id ? { ...u, read: true } : u)));
  };
  const markAgentJobRead = (id) => {
    setAgentJobUpdates((prev) => prev.map((u) => (u.id === id ? { ...u, read: true } : u)));
  };

  const openWhatsAppLast = () => {
    const url = window.__clarivaLastWhatsApp;
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else setStatusMessage('Send a message or complete a job first, then try WhatsApp again.');
  };

  const requestBrowserNotifyPermission = () => {
    try {
      if (typeof Notification === 'undefined') {
        setStatusMessage('This browser does not support desktop notifications.');
        return;
      }
      Notification.requestPermission().then((perm) => {
        setStatusMessage(perm === 'granted'
          ? 'Desktop alerts on. You will get a popup when jobs are assigned or finished.'
          : 'Notifications blocked. You can enable them in browser settings.');
      });
    } catch (e) {
      setStatusMessage('Could not enable desktop alerts.');
    }
  };


  const toggleBookmark = (listingId) => {
    setBookmarks((prev) => prev.includes(listingId) ? prev.filter((id) => id !== listingId) : [...prev, listingId]);
  };
  const isBookmarked = (listingId) => bookmarks.includes(listingId);

  const addOwnerTask = ({ title, listingId, assigneeId, dueDate }) => {
    const listing = listingId ? listingById(listingId) : null;
    const staff = assigneeId && assigneeId !== 'agent' ? fieldStaffById(assigneeId) : null;
    const task = {
      id: `ot-${Date.now()}`,
      ownerId: currentOwner,
      title,
      listingId: listingId || null,
      listingName: listing?.name || null,
      assigneeId: assigneeId || null,
      assigneeName: assigneeId === 'agent' ? 'Agent' : (staff?.name || null),
      dueDate: dueDate || null,
      status: 'open',
      done: false,
      createdAt: new Date().toISOString(),
    };
    setOwnerTasks((prev) => [task, ...prev]);
    setStatusMessage('Task created.');
    if (notifPrefs?.tasks) {
      notifyPeople({ title: 'New owner task', body: title });
    }
  };
  const completeOwnerTask = (id) => {
    setOwnerTasks((prev) => prev.map((t) => t.id === id ? { ...t, done: true, status: 'done' } : t));
    setStatusMessage('Task marked done.');
  };

  const importListings = (rows, { mode = 'new', ownerId = null, agentId = null } = {}) => {
    let created = 0, skipped = 0, errors = 0;
    const existingNames = new Set(listings.map((l) => (l.name || '').trim().toLowerCase()));
    const next = [];
    if (mode !== 'new') {
      return {
        created: 0,
        skipped: 0,
        errors: 1,
        mode,
        message: 'Live-synced imports are not available until a source integration is configured.',
      };
    }
    if (!Array.isArray(rows)) {
      return { created: 0, skipped: 0, errors: 1, mode, message: 'Import data must be a list of listings.' };
    }

    rows.forEach((row, i) => {
      if (!row || typeof row !== 'object' || Array.isArray(row)) { errors += 1; return; }
      const name = String(row.name || '').trim();
      const rate = Number(row.rate);
      if (!name || !Number.isFinite(rate) || rate <= 0) { errors += 1; return; }
      if (existingNames.has(name.toLowerCase())) { skipped += 1; return; }
      existingNames.add(name.toLowerCase());
      const listingOwnerId = ownerId || row.ownerId || (currentRole === 'owner' ? currentOwner : undefined);
      const listingAgentId = agentId || row.agentId || (currentRole === 'agent' ? currentAgent : undefined);
      next.push({
        id: `L-imp-${Date.now()}-${i}`,
        name,
        type: String(row.type || 'Apartment').trim() || 'Apartment',
        rate,
        occ: row.occ || '0%',
        ownerId: listingOwnerId,
        agentId: listingAgentId,
        location: String(row.location || row.area || '').trim(),
        photos: Array.isArray(row.photos) ? row.photos : [],
        importMode: 'new',
        published: true,
      });
      created += 1;
    });
    if (next.length) setListings((prev) => [...prev, ...next]);
    return {
      created,
      skipped,
      errors,
      mode: 'new',
      message: `Import as new: ${created} created, ${skipped} duplicates skipped, ${errors} invalid rows.`,
    };
  };

  const shareCatalogueInChat = (guestId, listingIds = []) => {
    const ids = listingIds.length ? listingIds : listings.slice(0, 5).map((l) => l.id);
    const names = ids.map((id) => listingById(id)?.name || id).filter(Boolean);
    const payload = `📋 Shared catalogue (${ids.length}): ${names.join(', ')}. Open Explore Stays or ask for details on any home.`;
    const result = sendMessage(guestId, payload);
    if (result && typeof result.then === 'function') {
      return result.then((sent) => {
        if (sent) setStatusMessage('Catalogue shared in chat.');
        return sent;
      });
    }
    if (result) setStatusMessage('Catalogue shared in chat.');
    return result;
  };

  const pushCalendarAlert = (message) => {
    const alert = { id: `cal-${Date.now()}`, message, at: new Date().toISOString() };
    setCalendarAlerts((prev) => [alert, ...prev].slice(0, 50));
    if (notifPrefs?.calendar) {
      notifyPeople({ title: 'Calendar change', body: message });
    }
  };

  const viewContext = {
    AGENTS: allAgents, CAL_START, GUESTS: allGuests, INBOX_THREADS: conversationThreads, RESERVATIONS: reservations,
    roleReservations: reservationsForRole, pendingAgentRequests, pendingOwnerRequests,
    clientNotifications: clientNotifications
      .filter((notification) => notification.guest === currentGuestClient)
      .sort((first, second) => second.createdAt.localeCompare(first.createdAt)),
    unreadClientNotifications, markClientNotificationRead,
    reviews,
    activeThreadGuest, agentById: agentByIdFull, agentListings, agentOwners, currentAgent,
    currentGuestClient, currentOwner, currentRole, dayIndex, fmtDate, go,
    guestById: guestByIdFull, listingById, listings, notices, openGuest, openGuestThread,
    openListing, openListingEditor, openReservation, ownerAgents, ownerById: ownerByIdFull,
    ownerLabel, ownerListings, ownerReservations, receivedNoticesForAgent,
    sendOwnerNotice, setActiveThreadGuest, conversations: activeConversations, sendMessage, openThread, openProfile,
    conversationSyncError,
    conversationSyncing,
    chatSyncMode: cloudChatEnabled ? 'live' : 'local',
    toggleTask, startBookingRequest, requestBooking, bookingError, setStatusMessage,
    submitStayReview,
    handleReservationDecision, requestClientReservationAction, handleClientActionDecision, isBookingSubmitting,
    noticeTarget, setNoticeTarget,
    FIELD_STAFF: allFieldStaff, currentStaff, currentStaffMember, fieldTasks, fieldMessages: fieldMessagesForStaff,
    profileForPerson,
    saveProfile, updateProfileListings,
    completeFieldTask, assignTask, markFieldMessageRead, replyFieldMessage, dispatchFieldMessage, markAgentRepliesRead,
    fieldMessagesAll: fieldMessages, ownerJobUpdates, markOwnerJobRead, agentJobUpdates, markAgentJobRead, openWhatsAppLast, requestBrowserNotifyPermission,
    maintenanceBlocks, calendarStart, setCalendarStart,
    bookmarks, toggleBookmark, isBookmarked,
    ownerTasks, addOwnerTask, completeOwnerTask,
    notifPrefs, setNotifPrefs, importListings, shareCatalogueInChat, calendarAlerts, pushCalendarAlert,
    // Subagent
    isOperatingAsSubagent, activateSubagent, returnToOwnerPortal, subagents, currentAgentRecord,
  };

  const renderActivePage = () => {
    if (cloudWorkspaceEnabled && !workspaceReady) {
      return <div className="view active" role="status">Loading your workspace data from the cloud…</div>;
    }

    if (activeView === 'profile') return <ProfileView context={{ profilePage, currentRole, go, openListing, openListingEditor, saveProfile, updateProfileListings }} />;

    if (currentRole === 'agent') {
      if (activeView === 'dashboard') return <DashboardView openListingEditor={openListingEditor} go={go} openGuest={openGuest} openReservation={openReservation} pendingRequests={pendingAgentRequests} listings={agentListings} reservations={reservationsForRole} conversationThreads={conversationThreads} guestById={guestById} listingById={listingById} greetingName={currentAgentRecord?.name || agentByIdFull(currentAgent)?.name || 'there'} isOperatingAsSubagent={isOperatingAsSubagent} />;
      if (activeView === 'calendar') return <CalendarView mode="agent" listings={listings} renderCalendarGrid={renderCalendarGrid} startDate={calendarStart} onChangeStartDate={setCalendarStart} onOpenMaintenance={startMaintenanceBlock} />;
      if (activeView === 'listing-import') return <ListingImportView context={viewContext} />;
      if (activeView === 'notif-settings') return <NotifSettingsView context={viewContext} />;
      return <AgentViews view={activeView} context={viewContext} />;
    }


    if (currentRole === 'owner') {
      if (activeView === 'owner-calendar') return <CalendarView mode="owner" listings={ownerListings} renderCalendarGrid={renderCalendarGrid} startDate={calendarStart} onChangeStartDate={setCalendarStart} onOpenMaintenance={startMaintenanceBlock} />;
      if (activeView === 'listing-import') return <ListingImportView context={viewContext} />;
      if (activeView === 'notif-settings') return <NotifSettingsView context={viewContext} />;
      return <OwnerViews view={activeView} context={viewContext} />;
    }

    
    if (currentRole === 'field') {
      return <FieldViews view={activeView} context={viewContext} />;
    }

if (activeView === 'client-calendar') return <CalendarView mode="client" listings={listings} renderCalendarGrid={renderCalendarGrid} startDate={calendarStart} onChangeStartDate={setCalendarStart} />;
    if (activeView === 'notif-settings') return <NotifSettingsView context={viewContext} />;
    return <ClientViews view={activeView} context={viewContext} />;
  };

  // Sidebar: numeric badges only (no "notifications" / "reservations" text beside the number)
  const reservationBadgeCount = currentRole === 'agent'
    ? pendingAgentRequests.length
    : currentRole === 'owner'
      ? pendingOwnerRequests.length
      : 0;
  const clientNotificationBadgeCount = unreadClientNotifications.length;
  const currentNavItems = NAV_CONFIG[currentRole].map((group) => ({
    ...group,
    items: group.items.map((item) => {
      if (item.view === 'reservations' || item.view === 'owner-reservations') {
        return { ...item, badge: reservationBadgeCount || undefined };
      }
      if (item.view === 'client-notifications') {
        return { ...item, badge: clientNotificationBadgeCount || undefined };
      }
      if (item.view === 'inbox') {
        const unread = (conversationThreads || []).reduce((n, t) => n + (t.unread || 0), 0);
        return { ...item, badge: unread || undefined };
      }
      if (item.view === 'client-messages') {
        const unread = activeConversations
          .filter((conversation) => conversation.guest === currentGuestClient)
          .reduce((count, conversation) => count + (conversation.unreadGuest || 0), 0);
        return { ...item, badge: unread || undefined };
      }
      if (item.view === 'tasks') {
        const open = (reservations || []).reduce(
          (n, r) => n + (r.tasks || []).filter((t) => !t.done).length,
          0,
        );
        return { ...item, badge: open || undefined };
      }
      if (item.view === 'field-messages') {
        return { ...item, badge: fieldUnreadCount || undefined };
      }
      if (item.view === 'field-today') {
        const open = fieldTasks.filter((t) => !t.done).length;
        return { ...item, badge: open || undefined };
      }
      if (item.view === 'field-calendar') {
        return { ...item, badge: (maintenanceBlocks?.length) || undefined };
      }
      if (item.view === 'agent-field-replies') {
        const n = (fieldMessages || []).filter(
          (m) => m.fromRole === 'agent'
            && m.fromId === currentAgent
            && (m.replies || []).some((reply) => !reply.readByAgent),
        ).length;
        return { ...item, badge: n || undefined };
      }
      if (item.view === 'owner-job-updates') {
        const n = (ownerJobUpdates || []).filter((u) => u.ownerId === currentOwner && !u.read).length;
        return { ...item, badge: n || undefined };
      }
      // Never put explanatory text in badge — numbers only
      if (item.badge != null && typeof item.badge !== 'number') {
        const n = parseInt(String(item.badge).replace(/\D/g, ''), 10);
        return { ...item, badge: Number.isFinite(n) && n > 0 ? n : undefined };
      }
      return item;
    }),
  }));

  // Auth gate — show login until signed in or user chooses demo/offline
  if (!isTestEnv && !demoMode && authSession === null) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg, #f6f4ef)' }}>
        <div className="readonly-note">Connecting…</div>
      </div>
    );
  }
  if (!isTestEnv && !demoMode && !authSession) {
    return (
      <AuthScreen
        onAuthenticated={(session) => setAuthSession(session)}
        onContinueDemo={() => {
          setDemoMode(true);
          setAuthSession(false);
        }}
      />
    );
  }

  return (
    <div className={`app ${currentRole}`}>
      <TopBar
        currentRole={currentRole}
        isDemoMode={demoMode || isTestEnv}
        currentOwner={currentOwner}
        currentGuestClient={currentGuestClient}
        currentAgent={currentAgent}
        currentStaff={currentStaff}
        setRole={setRole}
        ownerById={ownerByIdFull}
        guestById={guestByIdFull}
        fieldStaffById={fieldStaffByIdFull}
        BRAND_TAG={BRAND_TAG}
        SEARCH_LABEL={SEARCH_LABEL}
        AGENTS={allAgents}
        GUESTS={allGuests}
        OWNERS={allOwners}
        FIELD_STAFF={allFieldStaff}
        setCurrentOwner={(id) => selectProfilePersona('owner', id, setCurrentOwner)}
        setCurrentGuestClient={(id) => selectProfilePersona('client', id, setCurrentGuestClient)}
        setCurrentAgent={(id) => selectProfilePersona('agent', id, setCurrentAgent)}
        setCurrentStaff={(id) => selectProfilePersona('field', id, setCurrentStaff)}
        isSidebarOpen={isSidebarOpen}
        onToggleSidebar={() => setIsSidebarOpen((isOpen) => !isOpen)}
        searchQuery={searchQuery}
        searchResults={searchResults}
        isSearchOpen={isSearchOpen}
        onSearchQueryChange={(query) => {
          setSearchQuery(query);
          setIsSearchOpen(true);
        }}
        onSearchFocus={() => setIsSearchOpen(true)}
        onSearchBlur={() => window.setTimeout(() => setIsSearchOpen(false), 150)}
        onSearchSelect={selectSearchResult}
        onCloseSearch={() => setIsSearchOpen(false)}
        isOperatingAsSubagent={isOperatingAsSubagent}
        currentAgentRecord={currentAgentRecord}
        profileNameOverride={topbarAuthProfile?.name || topbarSavedProfile.name}
        profilePhotoURL={topbarAuthProfile?.photoURL || topbarSavedProfile.photoURL}
        returnToOwnerPortal={returnToOwnerPortal}
        onOpenProfile={() => {
          if (currentRole === 'agent') openProfile('agent', currentAgent, currentAgentRecord || authSession?.profile);
          if (currentRole === 'owner') openProfile('owner', currentOwner, ownerById(currentOwner) || authSession?.profile);
          if (currentRole === 'client') openProfile('client', currentGuestClient, guestById(currentGuestClient) || authSession?.profile);
          if (currentRole === 'field') openProfile('field', currentStaff, currentStaffMember || authSession?.profile);
        }}
      />

      <Sidebar
        currentNavItems={currentNavItems}
        activeView={activeView}
        go={go}
        isOpen={isSidebarOpen}
        onNavigate={() => setIsSidebarOpen(false)}
        onClose={() => setIsSidebarOpen(false)}
      />

      <div className="main">
        {storageErrors.map((error) => <div key={error} className="app-alert" role="alert">{error}</div>)}
        {cloudSyncError && <div className="app-alert" role="alert">Cloud sync failed: {cloudSyncError}</div>}
        {cloudWorkspaceEnabled && !workspaceReady && <div className="app-status" role="status">Syncing your workspace data…</div>}
        {reservationError && <div className="app-alert" role="alert">{reservationError}</div>}
        {statusMessage && <div className="app-status" role="status">{statusMessage}</div>}
        <Suspense fallback={<div className="view active" role="status">Loading view…</div>}>
          {renderActivePage()}
        </Suspense>
      </div>

      <Drawer
        drawerStack={drawerStack}
        closeDrawer={closeDrawer}
        drawerBack={drawerBack}
        openGuest={openGuest}
        openReservation={openReservation}
        openGuestThread={openGuestThread}
        go={go}
        currentRole={currentRole}
        currentOwner={currentOwner}
        currentAgent={currentAgent}
        renderGallery={renderGallery}
        editDraft={editDraft}
        listings={listings}
        saveListingEditor={saveListingEditor}
        ownerLabel={ownerLabel}
        ownerById={ownerById}
        agentById={agentById}
        guestById={guestById}
        listingById={listingById}
        resById={resById}
        fmtDate={fmtDate}
        dayIndex={dayIndex}
        INBOX_THREADS={INBOX_THREADS}
        CAL_START={CAL_START}
        renderEditGallery={renderEditGallery}
        RESERVATIONS={calendarReservations}
        maintenanceBlocks={maintenanceBlocks}
        auditHistory={auditHistory}
        reviews={reviews}
        reviewResponses={reviewResponses}
        onStartBooking={startBookingRequest}
        onStartOfflineReservation={startOfflineReservation}
        onStartMaintenanceBlock={startMaintenanceBlock}
        onOpenMaintenanceBlock={openMaintenanceBlock}
        onRequestBooking={requestBooking}
        onReserveOfflineDates={reserveOfflineDates}
        onCreateMaintenanceBlock={createMaintenanceBlock}
        onRemoveMaintenanceBlock={removeMaintenanceBlock}
        onRespondToReview={respondToReview}
        bookingError={bookingError}
        isBookingSubmitting={isBookingSubmitting}
        toggleTask={toggleTask}
      />
    </div>
  );
}

export default App;
