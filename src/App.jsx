import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { lazy, Suspense } from 'react';
import {
  AGENTS,
  BRAND_TAG,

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
import BottomNav from './components/BottomNav';
const DashboardView = lazy(() => import('./components/DashboardView'));
const CalendarView = lazy(() => import('./components/CalendarView'));
import Drawer from './components/Drawer';
import ConfirmDialog from './components/ConfirmDialog';
const AgentViews = lazy(() => import('./views/AgentViews'));
const OwnerViews = lazy(() => import('./views/OwnerViews'));
const ClientViews = lazy(() => import('./views/ClientViews'));
const FieldViews = lazy(() => import('./views/FieldViews'));
import ProfileView from './views/ProfileView';
import SharedCataloguePage from './components/SharedCataloguePage';
import ScheduledMessagesView from './components/ScheduledMessagesView';
import { createInitialConversations, isConversationArray } from './state/conversations';
import { isRecordArray, usePersistentState } from './state/persistence';
import {
  applyRuleAction, blockedRanges, checkStayRules, isRuleArray, validateRuleInput,
} from './lib/dayRules';
import { cancellationInfo, readBookingSettings } from './lib/policies';
import {
  NEW_LISTING_CURRENCY, NEW_LISTING_RATE, checkAmount, currencyOf, formatMoney, isCurrency, listingCurrency, readCurrency,
} from './lib/money';
import { applyImport } from './lib/icalImport';
import { buildShareSnapshot, ensureShare, isShareArray, resolveShare } from './lib/catalogueShare';
import {
  applyOffer, changeStatus, isLive, isOfferArray, partnerSnapshot, readPartnerSettings, requestOffer, respondToOffer, setMarkup,
} from './lib/partner';
import {
  addNotifications, clearRead, isNotificationArray, isPrefsMap, markRead, markReadForView, recipientKey, resolvePrefs, unreadCount,
} from './lib/notifications';
import {
  isAgentReviewArray, removeReview, saveReply, saveReview,
} from './lib/agentReviews';
import {
  isSettingsMap, newListingDefaults, readListingDefaults, readProfessionalFields,
} from './lib/agentSettings';
import {
  acceptInvite, createInvite, isFieldLinkArray, isInviteArray, isStaffArray, listingsForLink, releaseJobs,
} from './lib/invites';
import { useWorkspaceData } from './state/workspaceData';
import {
  MAX_AVATAR_DATA_URL_LENGTH,
  MAX_LISTING_PHOTO_DATA_URL_LENGTH,
  MAX_LISTING_PHOTOS_TOTAL_BYTES,
  estimateListingPhotosBytes,
  isSafeImageDataUrl,
  optimizeImage,
} from './lib/images';
import {
  HOME_VIEW, TRACKED_VIEWS, buildGuide, guideKey, isGuideMap, readGuideState, shouldShowGuide, updateGuideState,
} from './lib/guide';
import GettingStarted from './components/GettingStarted';
import LegalPage from './components/LegalPage';
import CloudInviteFlow from './components/CloudInviteFlow';
import { todayISO } from './lib/today';
import {
  AGENT_LINKS_KEY,
  AGENT_LISTING_SCOPE,
  HOLD_REQUESTS_KEY,
  agentsToNotify,
  buildHoldRequest,
  buildLinkRequest,
  connectedAgentIds,
  connectedOwnerIds,
  diffListing,
  findDateConflict,
  isHoldArray,
  isConnected,
  isLinkArray,
  summarizeChanges,
  visibleListingsForAgent,
} from './state/connections';
import { buildICalendar, downloadICalendar, guestStayEvent, icsFileName, propertyEvents } from './lib/ical';
import AuthScreen from './components/AuthScreen';
import InviteLanding from './components/InviteLanding';
import NotificationCenter from './views/NotificationCenter';
import RoleSettingsView from './views/RoleSettingsView';
import { routeSession, watchAuth, signOut } from './lib/auth';
import VerifyEmailScreen from './components/VerifyEmailScreen';
import {
  createSharedCatalogue,
  findUserByProfileId,
  getSharedCatalogue,
  getUserProfile,
  markConversationRead as markFirestoreConversationRead,
  saveGuestBookmarks,
  sendConversationMessage,
  upsertUserProfile,
  watchUserProfile,
  watchConversations,
  createTaskNotification,
  deleteOwnerTask as deleteCloudOwnerTask,
  createFieldInviteCloud,
  getListingCalendarsCloud,
  requestPartnershipCloud,
  answerPartnershipCloud,
  setPartnerMarkupCloud,
  changePartnershipCloud,
  saveDayRulesCloud,
  saveMaintenanceBlocksCloud,
  revokeFieldInviteCloud,
  removeFieldLinkCloud,
  markTaskNotificationRead as markCloudTaskNotificationRead,
  saveOwnerTask,
  sendOwnerOnsiteMessage as sendCloudOwnerOnsiteMessage,
  updateOwnerTask as updateCloudOwnerTask,
  watchOwnerOnsiteThreads,
  watchOwnerTasks,
  watchTaskNotifications,
  listAccountsByRole,
  syncPublicProfile,
  requestAgentManagementCloud,
  cancelAgentLinkCloud,
  respondToAgentLinkCloud,
  deleteMyAccountCloud,
  submitStayReviewCloud,
  submitReviewResponseCloud,
  saveAgentReviewCloud,
  deleteAgentReviewCloud,
  replyToAgentReviewCloud,
  saveScheduledMessage,
  deleteScheduledMessage,
  deliverScheduledMessage,
  watchScheduledMessages,
  createSubagentInviteCloud,
  acceptSubagentInviteCloud,
  listSubagentInvitesForOwnerCloud,
} from './lib/firestoreApi';
import { resolveCloudQueryScope, resolveOwnerSubagent } from './lib/cloudRoleScope';
import {
  findDueDeliveries,
  isScheduledArray,
  renderScheduledTemplate,
} from './lib/scheduledMessages';
import { createFirestoreAdapter } from './lib/cloudAdapter';
import { useSyncedCollection, useSyncedUserSetting } from './state/cloudStore';
import { useServerCalendars } from './state/serverCalendars';
import OfflineIndicator from './components/OfflineIndicator';
import {
  disableDevicePush as disableOneSignalPush,
  enableDevicePush as enableOneSignalPush,
  getOneSignalOptedIn,
  getStoredOptIn,
  listenForegroundPush,
  loginOneSignal,
  logoutOneSignal,
} from './lib/pushNotifications';

// One shared connection to Firestore for every synced store.
const cloudAdapter = createFirestoreAdapter();
const calendarApi = {
  getListingCalendars: getListingCalendarsCloud, saveDayRules: saveDayRulesCloud, saveMaintenanceBlocks: saveMaintenanceBlocksCloud,
};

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
  // ?page=terms or ?page=privacy opens a standalone legal page that needs no sign-in.
  const legalPage = useMemo(() => {
    const page = new URLSearchParams(window.location.search).get('page');
    return page === 'terms' || page === 'privacy' ? page : null;
  }, []);
  const [sharedCatalogueToken, setSharedCatalogueToken] = useState(
    () => new URLSearchParams(window.location.search).get('catalogue'),
  );
  const [authStartMode, setAuthStartMode] = useState('signin');
  const [authNotice, setAuthNotice] = useState('');
  const [showAuthFromCatalogue, setShowAuthFromCatalogue] = useState(false);
  const [pendingSubagentInvite, setPendingSubagentInvite] = useState(() => {
    try {
      const saved = window.sessionStorage.getItem('clariva.pending-subagent-invite.v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed.token === 'string' && parsed.ownerProfileId && parsed.ownerUid) return parsed;
      }
    } catch { /* ignore */ }
    return null;
  });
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
  const [bookmarkSyncUid, setBookmarkSyncUid] = useState('');
  const [sharedCatalogue, setSharedCatalogue] = useState(null);
  const [sharedCatalogueLoading, setSharedCatalogueLoading] = useState(false);
  const [sharedCatalogueError, setSharedCatalogueError] = useState('');
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState(null);
  const [deletingListing, setDeletingListing] = useState(false);
  const [scheduledMessages, setScheduledMessages] = usePersistentState('clariva.scheduled-messages.v1', [], isScheduledArray);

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
  const [taskAssignees, setTaskAssignees] = useState(FIELD_STAFF);
  const [taskNotifications, setTaskNotifications] = useState(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem('clariva.task-notifications.v1') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch (error) {
      return [];
    }
  });
  const [taskSyncError, setTaskSyncError] = useState('');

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
  // A signed-in person whose email is not confirmed yet: held on the verify screen, with no workspace sync.
  const [pendingVerification, setPendingVerification] = useState(null);
  const [demoMode, setDemoMode] = useState(isTestEnv);

  useEffect(() => {
    if (demoMode || isTestEnv) {
      try { window.localStorage.setItem('clariva.owner-tasks.v1', JSON.stringify(ownerTasks)); } catch (e) {}
    }
  }, [demoMode, ownerTasks]);
  useEffect(() => {
    if (demoMode || isTestEnv) {
      try { window.localStorage.setItem('clariva.task-notifications.v1', JSON.stringify(taskNotifications)); } catch (e) {}
    }
  }, [demoMode, taskNotifications]);

  const prevAuthUidRef = useRef(null);
  const enterWorkspaceRoles = (session, { redirectHome = false } = {}) => {
    const r = session?.profile?.role;
    const role = r === 'subagent' ? 'agent' : r;
    const validRole = ['agent', 'owner', 'client', 'field'].includes(role) ? role : '';
    if (validRole) {
      setCurrentRole(validRole);
      if (validRole === 'agent') setCurrentAgent(session.profile.agentProfileId || session.user.uid);
      if (validRole === 'owner') setCurrentOwner(session.profile.ownerProfileId || session.user.uid);
      if (validRole === 'client') setCurrentGuestClient(session.profile.guestProfileId || session.user.uid);
      if (validRole === 'field') setCurrentStaff(session.profile.fieldProfileId || session.user.uid);
    }
    if (redirectHome) {
      const targetRole = validRole || currentRole;
      setActiveView(HOME_VIEW[targetRole] || 'dashboard');
      setDrawerStack([]);
      setProfileTarget(null);
      setEditDraft(null);
    }
  };
  const acceptSession = (session) => {
    if (routeSession(session) === 'verify') {
      setPendingVerification({ ...session, verificationSent: Boolean(session.verificationSent) });
      setAuthSession(false);
      return;
    }
    setPendingVerification(null);
    prevAuthUidRef.current = session?.user?.uid || null;
    setAuthSession(session);
    enterWorkspaceRoles(session, { redirectHome: true });
  };

  useEffect(() => {
    if (isTestEnv || demoMode) {
      setAuthSession(false);
      return undefined;
    }
    let settled = false;
    const unsub = watchAuth((session) => {
      settled = true;
      if (routeSession(session) === 'verify') {
        setPendingVerification((previous) => ({ ...session, verificationSent: Boolean(previous?.verificationSent) }));
        setAuthSession(false);
        return;
      }
      setPendingVerification(null);
      const nextUid = session?.user?.uid || null;
      const isFreshSignIn = Boolean(nextUid && prevAuthUidRef.current !== nextUid);
      prevAuthUidRef.current = nextUid;
      // false = signed out (show login); object = signed in
      setAuthSession(session || false);
      if (session) enterWorkspaceRoles(session, { redirectHome: isFreshSignIn });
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
  const [settingsTab, setSettingsTab] = useState('general');
  const [profileTarget, setProfileTarget] = useState(null);
  const [drawerStack, setDrawerStack] = useState([]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    try { return window.localStorage.getItem('clariva.sidebar-collapsed') === 'true'; } catch { return false; }
  });
  const [theme, setTheme] = useState(() => {
    try {
      const saved = window.localStorage.getItem('clariva.theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch { /* ignore */ }
    return 'light';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    try { window.localStorage.setItem('clariva.theme', theme); } catch { /* ignore */ }
  }, [theme]);
  useEffect(() => {
    try { window.localStorage.setItem('clariva.sidebar-collapsed', String(isSidebarCollapsed)); } catch { /* ignore */ }
  }, [isSidebarCollapsed]);
  const signedInRoleForSave = authSession?.profile?.role === 'subagent' ? 'agent' : authSession?.profile?.role;
  const signedInOwnerProfileId = signedInRoleForSave === 'owner'
    ? (authSession?.profile?.ownerProfileId || authSession?.user?.uid || '')
    : '';
  const cloudWorkspaceEnabled = !demoMode && Boolean(authSession?.user?.uid);
  const cloudProfileId = currentRole === 'agent'
    ? authSession?.profile?.agentProfileId || authSession?.user?.uid
    : currentRole === 'owner'
      ? authSession?.profile?.ownerProfileId || authSession?.user?.uid
      : currentRole === 'client'
        ? authSession?.profile?.guestProfileId || authSession?.user?.uid
        : authSession?.profile?.fieldProfileId || authSession?.user?.uid;
  const {
    isOwnerSessionInSubagentMode,
    dataRole: cloudDataRole,
    dataProfileId: cloudDataProfileId,
  } = resolveCloudQueryScope({
    cloudWorkspaceEnabled,
    signedInRole: signedInRoleForSave,
    signedInOwnerProfileId,
    currentRole,
    cloudProfileId,
  });
  const bookmarkAccountUid = cloudWorkspaceEnabled
    && currentRole === 'client'
    && authSession?.profile?.role === 'client'
    ? authSession.user.uid
    : '';
  useEffect(() => {
    if (!bookmarkAccountUid) {
      setBookmarkSyncUid('');
      return undefined;
    }

    let active = true;
    setBookmarkSyncUid('');
    const accountStorageKey = `clariva.bookmarks.v1.${bookmarkAccountUid}`;
    let localBookmarks = [];
    try {
      const saved = window.localStorage.getItem(accountStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.every((id) => typeof id === 'string')) localBookmarks = parsed;
      }
    } catch (error) {
      console.error('Unable to load account bookmarks from this browser.', error);
      setStatusMessage('Saved listings could not be loaded from this browser.');
    }

    getUserProfile(bookmarkAccountUid).then((profile) => {
      if (!active) return;
      const cloudBookmarks = Array.isArray(profile?.savedListingIds)
        ? profile.savedListingIds.filter((id) => typeof id === 'string')
        : [];
      setBookmarks([...new Set([...cloudBookmarks, ...localBookmarks])]);
      setBookmarkSyncUid(bookmarkAccountUid);
    }).catch((error) => {
      if (!active) return;
      console.error('Saved listings could not be loaded from the account.', error);
      setStatusMessage(error.message || 'Saved listings could not be loaded from the account.');
      setBookmarks(localBookmarks);
      setBookmarkSyncUid(bookmarkAccountUid);
    });

    return () => { active = false; };
  }, [bookmarkAccountUid]);

  useEffect(() => {
    if (bookmarkAccountUid && bookmarkSyncUid !== bookmarkAccountUid) return;
    const key = bookmarkAccountUid
      ? `clariva.bookmarks.v1.${bookmarkAccountUid}`
      : 'clariva.bookmarks.v1';
    try {
      window.localStorage.setItem(key, JSON.stringify(bookmarks));
    } catch (error) {
      console.error('Saved listings could not be saved in this browser.', error);
      setStatusMessage('Saved listings could not be saved in this browser.');
    }
  }, [bookmarkAccountUid, bookmarkSyncUid, bookmarks]);

  useEffect(() => {
    if (!bookmarkAccountUid || bookmarkSyncUid !== bookmarkAccountUid) return;
    saveGuestBookmarks(bookmarkAccountUid, bookmarks).catch((error) => {
      console.error('Saved listings could not be synchronized with the account.', error);
      setStatusMessage(error.message || 'Saved listings could not be synchronized with the account.');
    });
  }, [bookmarkAccountUid, bookmarkSyncUid, bookmarks]);

  const [catalogueShares, setCatalogueShares] = usePersistentState('clariva.catalogue-shares.v1', [], isShareArray);
  const hasLocalShare = Boolean(sharedCatalogueToken) && catalogueShares.some((share) => share.token === sharedCatalogueToken);

  useEffect(() => {
    if (!sharedCatalogueToken || hasLocalShare) return undefined;
    let active = true;
    setSharedCatalogueLoading(true);
    setSharedCatalogueError('');
    getSharedCatalogue(sharedCatalogueToken).then((catalogue) => {
      if (active) setSharedCatalogue(catalogue);
    }).catch((error) => {
      if (!active) return;
      console.error('Shared catalogue could not be loaded.', error);
      setSharedCatalogueError(error.message || 'This catalogue could not be loaded.');
    }).finally(() => {
      if (active) setSharedCatalogueLoading(false);
    });
    return () => { active = false; };
  }, [hasLocalShare, sharedCatalogueToken]);
  const cloudTaskSyncEnabled = !demoMode
    && Boolean(authSession?.user?.uid)
    && authSession?.profile?.role === cloudDataRole
    && ['owner', 'field'].includes(cloudDataRole);
  const handleWorkspaceError = useCallback((error) => {
    setStatusMessage(error.message || 'Workspace changes could not be saved.');
  }, []);
  useEffect(() => {
    if (!cloudTaskSyncEnabled || !authSession?.user?.uid) {
      if (!demoMode) setTaskNotifications([]);
      setTaskSyncError('');
      setTaskAssignees(FIELD_STAFF);
      return undefined;
    }

    let active = true;
    setTaskSyncError('');
    setOwnerTasks([]);
    if (cloudDataRole === 'owner') setTaskAssignees([]);
    const stopTasks = watchOwnerTasks({
      role: cloudDataRole,
      uid: authSession.user.uid,
      profileId: cloudDataProfileId,
      onChange: setOwnerTasks,
      onError: (error) => {
        console.error('Owner task sync failed', error);
        setTaskSyncError(error.message || 'Owner task sync failed.');
        handleWorkspaceError(error);
      },
    });
    const stopNotifications = cloudDataRole === 'field'
      ? watchTaskNotifications({
        uid: authSession.user.uid,
        onChange: setTaskNotifications,
        onError: (error) => {
          console.error('Task notification sync failed', error);
          setTaskSyncError(error.message || 'Task notifications could not be loaded.');
          handleWorkspaceError(error);
        },
      })
      : () => {};
    return () => {
      active = false;
      stopTasks();
      stopNotifications();
    };
  }, [authSession?.user?.uid, cloudDataProfileId, cloudDataRole, cloudTaskSyncEnabled, demoMode, handleWorkspaceError]);
  const workspaceData = useWorkspaceData({
    cloudEnabled: cloudWorkspaceEnabled,
    role: cloudDataRole,
    profileId: cloudDataProfileId,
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
  // Owner-agent links, date holds and notices. Signed in they live in Firestore, and each person reads only their own.
  const partyScopes = cloudDataRole === 'owner'
    ? [[['ownerId', '==', cloudDataProfileId]]]
    : cloudDataRole === 'agent' ? [[['agentId', '==', cloudDataProfileId]]] : [];
  const noticeScopes = cloudDataRole === 'owner'
    ? [[['ownerId', '==', cloudDataProfileId]]]
    : cloudDataRole === 'agent'
      ? [[['agentId', '==', cloudDataProfileId]], [['fromAgentId', '==', cloudDataProfileId]]]
      : [];
  const [notices, setNotices, noticesStorageError] = useSyncedCollection('clariva.notices.v1', NOTICES, isNoticeArray, {
    enabled: cloudWorkspaceEnabled, adapter: cloudAdapter, collection: 'notices', scopes: noticeScopes,
  });
  const [agentLinks, setAgentLinks, agentLinksStorageError] = useSyncedCollection(AGENT_LINKS_KEY, [], isLinkArray, {
    enabled: cloudWorkspaceEnabled, adapter: cloudAdapter, collection: 'agentLinks', scopes: partyScopes,
  });
  const [holdRequests, setHoldRequests, holdRequestsStorageError] = useSyncedCollection(HOLD_REQUESTS_KEY, [], isHoldArray, {
    enabled: cloudWorkspaceEnabled, adapter: cloudAdapter, collection: 'holdRequests', scopes: partyScopes,
  });
  // Real agents and owners for the directories. Signed in, the demo people are hidden (they cannot be asked anything).
  // Accounts made before public profiles existed get theirs the first time they sign in again.
  const signedInUid = cloudWorkspaceEnabled ? authSession?.user?.uid : null;
  useEffect(() => {
    if (!signedInUid) return;
    syncPublicProfile(signedInUid).catch((error) => console.error('The public profile could not be updated', error));
  }, [signedInUid]);
  const [cloudAgents, setCloudAgents] = useState([]);
  const [cloudOwners, setCloudOwners] = useState([]);
  const directoryEnabled = cloudWorkspaceEnabled && (cloudDataRole === 'owner' || cloudDataRole === 'agent');
  useEffect(() => {
    if (!directoryEnabled) {
      setCloudAgents([]);
      setCloudOwners([]);
      return undefined;
    }
    let active = true;
    Promise.all([listAccountsByRole('agent'), listAccountsByRole('owner')]).then(([agents, owners]) => {
      if (!active) return;
      setCloudAgents(agents);
      setCloudOwners(owners);
    }).catch((error) => {
      if (active) console.error('The agent and owner directories could not be loaded', error);
    });
    return () => { active = false; };
  }, [directoryEnabled]);
  const isClientNotificationArray = (value) => isRecordArray(value) && value.every((notification) => (
    typeof notification.id === 'string'
    && typeof notification.guest === 'string'
    && typeof notification.reservationId === 'string'
    && typeof notification.listingId === 'string'
    && ['confirmed', 'rejected', 'cancelled', 'date-changed', 'cancellation-rejected', 'date-change-rejected'].includes(notification.status)
    && typeof notification.message === 'string'
    && typeof notification.createdAt === 'string'
    && typeof notification.read === 'boolean'
  ));
  const [clientNotifications, setClientNotifications, clientNotificationsStorageError] = useSyncedCollection(
    'clariva.client-notifications.v1',
    [],
    isClientNotificationArray,
    {
      enabled: cloudWorkspaceEnabled,
      adapter: cloudAdapter,
      collection: 'clientNotifications',
      scopes: currentRole === 'client' ? [[['guest', '==', cloudProfileId]]] : [],
    },
  );
  const reviewScopes = useMemo(() => {
    if (!cloudWorkspaceEnabled) return [];
    if (cloudDataRole === 'owner' && cloudDataProfileId) return [[['ownerId', '==', cloudDataProfileId]]];
    if (cloudDataRole === 'agent' && cloudDataProfileId) return [[['agentId', '==', cloudDataProfileId]]];
    if (cloudDataRole === 'client') {
      const scopes = [[['published', '==', true]]];
      if (cloudDataProfileId) scopes.push([['guest', '==', cloudDataProfileId]]);
      return scopes;
    }
    return [];
  }, [cloudDataProfileId, cloudDataRole, cloudWorkspaceEnabled]);
  const reviewResponseScopes = useMemo(() => {
    if (!cloudWorkspaceEnabled) return [];
    if (cloudDataRole === 'owner' && cloudDataProfileId) return [[['ownerId', '==', cloudDataProfileId]]];
    if (cloudDataRole === 'agent' && cloudDataProfileId) return [[['agentId', '==', cloudDataProfileId]]];
    if (cloudDataRole === 'client') return [[['published', '==', true]]];
    return [];
  }, [cloudDataProfileId, cloudDataRole, cloudWorkspaceEnabled]);
  const [reviews, setReviews, reviewsStorageError] = useSyncedCollection('clariva.reviews.v1', [], isReviewArray, {
    enabled: cloudWorkspaceEnabled, adapter: cloudAdapter, collection: 'reviews', scopes: reviewScopes,
  });
  const [reviewResponses, setReviewResponses, reviewResponsesStorageError] = useSyncedCollection('clariva.review-responses.v1', [], isReviewResponseArray, {
    enabled: cloudWorkspaceEnabled,
    adapter: cloudAdapter,
    collection: 'reviewResponses',
    scopes: reviewResponseScopes,
  });
  const [localMaintenanceBlocks, setLocalMaintenanceBlocks, localMaintenanceStorageError] = usePersistentState('clariva.maintenance-blocks.v1', MAINTENANCE_BLOCKS_SEED, isMaintenanceBlockArray);
  const [inviteToken, setInviteToken] = useState(() => new URLSearchParams(window.location.search).get('invite'));
  // Partner offers: an owner and agent read their own, and guests read the live ones so they can browse partner listings.
  const [partnerOffers, setPartnerOffers, partnerOffersStorageError] = useSyncedCollection('clariva.partner-offers.v1', [], isOfferArray, {
    enabled: cloudWorkspaceEnabled,
    adapter: cloudAdapter,
    collection: 'partnerOffers',
    scopes: cloudDataRole === 'owner' ? [[['ownerId', '==', cloudDataProfileId]]]
      : cloudDataRole === 'agent' ? [[['agentId', '==', cloudDataProfileId]]]
        : cloudDataRole === 'client' ? [[['status', '==', 'active']]] : [],
  });
  const [notifications, setNotifications, notificationsStorageError] = useSyncedCollection('clariva.notifications.v1', [], isNotificationArray, {
    enabled: cloudWorkspaceEnabled,
    adapter: cloudAdapter,
    collection: 'notifications',
    scopes: cloudDataProfileId ? [[['recipientRole', '==', cloudDataRole], ['recipientId', '==', cloudDataProfileId]]] : [],
  });
  const [notifPrefsMap, setNotifPrefsMap] = useSyncedUserSetting('clariva.notif-prefs.v2', {}, isPrefsMap, {
    enabled: cloudWorkspaceEnabled, adapter: cloudAdapter, uid: authSession?.user?.uid, field: 'notifPrefsMap',
  });
  const directoryAgentIds = useMemo(
    () => (cloudWorkspaceEnabled && (cloudDataRole === 'owner' || cloudDataRole === 'agent')
      ? [...new Set([...cloudAgents.map((agent) => agent.id), ...(cloudDataRole === 'agent' && cloudDataProfileId ? [cloudDataProfileId] : [])])].slice(0, 30)
      : []),
    [cloudAgents, cloudDataProfileId, cloudDataRole, cloudWorkspaceEnabled],
  );
  const agentReviewScopes = useMemo(() => {
    if (!cloudWorkspaceEnabled) return [];
    if (cloudDataRole === 'owner') {
      const scopes = [[['ownerId', '==', cloudDataProfileId]]];
      if (directoryAgentIds.length > 0) scopes.push([['agentId', 'in', directoryAgentIds]]);
      return scopes;
    }
    if (cloudDataRole === 'agent') return [[['agentId', '==', cloudDataProfileId]]];
    return [];
  }, [cloudDataProfileId, cloudDataRole, cloudWorkspaceEnabled, directoryAgentIds]);
  const [agentReviews, setAgentReviews, agentReviewsStorageError] = useSyncedCollection('clariva.agent-reviews.v1', [], isAgentReviewArray, {
    enabled: cloudWorkspaceEnabled, adapter: cloudAdapter, collection: 'agentReviews', scopes: agentReviewScopes,
  });
  const [agentSettings, setAgentSettings] = useSyncedUserSetting('clariva.agent-settings.v1', {}, isSettingsMap, {
    enabled: cloudWorkspaceEnabled, adapter: cloudAdapter, uid: authSession?.user?.uid, field: 'agentSettings',
  });
  // Field-worker invites and team links. Signed in they live in Firestore: an owner or agent reads the ones they
  // made, and a worker reads the links that put them on a team. (The role is part of the query so the rules can verify it.)
  const isPrincipal = cloudDataRole === 'owner' || cloudDataRole === 'agent';
  const [invites, setInvites, invitesStorageError] = useSyncedCollection('clariva.invites.v1', [], isInviteArray, {
    enabled: cloudWorkspaceEnabled,
    adapter: cloudAdapter,
    collection: 'invites',
    scopes: isPrincipal ? [[['inviterRole', '==', cloudDataRole], ['inviterId', '==', cloudDataProfileId]]] : [],
  });
  const [fieldLinks, setFieldLinks, fieldLinksStorageError] = useSyncedCollection('clariva.field-links.v1', [], isFieldLinkArray, {
    enabled: cloudWorkspaceEnabled,
    adapter: cloudAdapter,
    collection: 'fieldLinks',
    scopes: isPrincipal
      ? [[['principalRole', '==', cloudDataRole], ['principalId', '==', cloudDataProfileId]]]
      : cloudDataRole === 'field' ? [[['staffId', '==', cloudDataProfileId]]] : [],
  });
  // What the "Getting started" guide remembers for each person: hidden or not, pages opened, and the share link being made.
  const [guideMap, setGuideMap] = useSyncedUserSetting('clariva.guide.v1', {}, isGuideMap, {
    enabled: cloudWorkspaceEnabled, adapter: cloudAdapter, uid: authSession?.user?.uid, field: 'guideMap',
  });
  const guideStateKey = guideKey(
    currentRole,
    currentRole === 'owner' ? currentOwner : currentRole === 'agent' ? currentAgent : currentRole === 'client' ? currentGuestClient : currentStaff,
  );
  useEffect(() => {
    if (!TRACKED_VIEWS.includes(activeView)) return;
    setGuideMap((previous) => updateGuideState(previous, guideStateKey, {
      visited: { ...readGuideState(previous, guideStateKey).visited, [activeView]: true },
    }));
  }, [activeView, guideStateKey, setGuideMap]);
  const [extraStaff, setExtraStaff] = usePersistentState('clariva.field-staff.v1', [], isStaffArray);
  const [localDayRules, setLocalDayRules, localDayRulesStorageError] = usePersistentState('clariva.day-rules.v1', [], isRuleArray);
  // Signed in, prices, blocked nights and maintenance come from the server (which keeps private notes private and
  // judges every booking against them). The properties to load: yours if you run them, otherwise every listing you can browse.
  const calendarListingIds = useMemo(() => {
    if (!cloudWorkspaceEnabled) return [];
    if (cloudDataRole === 'owner') return listings.filter((listing) => listing.ownerId === cloudDataProfileId).map((listing) => listing.id);
    if (cloudDataRole === 'agent') return listings.filter((listing) => listing.agentId === cloudDataProfileId).map((listing) => listing.id);
    if (cloudDataRole === 'client') return listings.filter((listing) => listing.published !== false).map((listing) => listing.id).slice(0, 100);
    return [];
  }, [cloudDataProfileId, cloudDataRole, cloudWorkspaceEnabled, listings]);
  const serverCalendars = useServerCalendars({ enabled: cloudWorkspaceEnabled, api: calendarApi, listingIds: calendarListingIds });
  const dayRules = cloudWorkspaceEnabled ? serverCalendars.dayRules : localDayRules;
  const setDayRules = cloudWorkspaceEnabled ? serverCalendars.setDayRules : setLocalDayRules;
  const dayRulesStorageError = cloudWorkspaceEnabled ? serverCalendars.error : localDayRulesStorageError;
  const maintenanceBlocks = cloudWorkspaceEnabled ? serverCalendars.maintenanceBlocks : localMaintenanceBlocks;
  const setMaintenanceBlocks = cloudWorkspaceEnabled ? serverCalendars.setMaintenanceBlocks : setLocalMaintenanceBlocks;
  const maintenanceStorageError = cloudWorkspaceEnabled ? '' : localMaintenanceStorageError;
  const auditScopes = useMemo(() => {
    if (!cloudWorkspaceEnabled || !cloudDataProfileId) return [];
    const scopes = [[['actorRole', '==', cloudDataRole], ['actorId', '==', cloudDataProfileId]]];
    if (cloudDataRole === 'owner') scopes.push([['ownerId', '==', cloudDataProfileId]]);
    if (cloudDataRole === 'agent') scopes.push([['agentId', '==', cloudDataProfileId]]);
    return scopes;
  }, [cloudDataProfileId, cloudDataRole, cloudWorkspaceEnabled]);
  const [auditHistory, setAuditHistory, auditStorageError] = useSyncedCollection('clariva.audit-history.v1', [], isAuditArray, {
    enabled: cloudWorkspaceEnabled, adapter: cloudAdapter, collection: 'auditHistory', scopes: auditScopes,
  });
  // Subagents created by owners. Stored as agent-shaped records with isSubagent + linkedOwnerId.
  const isSubagentArray = (value) => Array.isArray(value) && value.every((s) => s && typeof s.id === 'string' && typeof s.name === 'string');
  const subagentScopes = useMemo(() => (
    cloudWorkspaceEnabled && cloudDataRole === 'owner' && cloudDataProfileId
      ? [[['linkedOwnerId', '==', cloudDataProfileId]]]
      : []
  ), [cloudDataProfileId, cloudDataRole, cloudWorkspaceEnabled]);
  const [subagents, setSubagents, _subagentsError] = useSyncedCollection(
    'clariva.subagents.v1',
    [],
    isSubagentArray,
    {
      enabled: cloudWorkspaceEnabled,
      adapter: cloudAdapter,
      collection: 'subagents',
      scopes: subagentScopes,
    },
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
  const [activeClientConversationId, setActiveClientConversationId] = useState('');
  const [activeClientMessageTarget, setActiveClientMessageTarget] = useState(null);
  const [ownerOnsiteThreads, setOwnerOnsiteThreads] = useState(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem('clariva.owner-onsite-threads.v1') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch (error) {
      console.error('Unable to load saved owner/on-site conversations.', error);
      return [];
    }
  });
  const [ownerOnsiteSyncError, setOwnerOnsiteSyncError] = useState('');
  const [ownerOnsiteSyncing, setOwnerOnsiteSyncing] = useState(false);
  const signedInRole = authSession?.profile?.role === 'subagent' ? 'agent' : authSession?.profile?.role;
  const cloudChatEnabled = !demoMode
    && Boolean(authSession?.user?.uid)
    && ['agent', 'client'].includes(currentRole)
    && signedInRole === currentRole;
  const chatProfileId = currentRole === 'agent'
    ? authSession?.profile?.agentProfileId || authSession?.user?.uid
    : authSession?.profile?.guestProfileId || authSession?.user?.uid;
  const cloudOnsiteChatEnabled = !demoMode
    && Boolean(authSession?.user?.uid)
    && ['owner', 'field'].includes(cloudDataRole)
    && signedInRole === cloudDataRole;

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

  useEffect(() => {
    if (!cloudOnsiteChatEnabled) {
      setOwnerOnsiteSyncing(false);
      setOwnerOnsiteSyncError('');
      return undefined;
    }
    setOwnerOnsiteThreads([]);
    setOwnerOnsiteSyncing(true);
    setOwnerOnsiteSyncError('');
    return watchOwnerOnsiteThreads({
      role: cloudDataRole,
      uid: authSession.user.uid,
      profileId: cloudDataProfileId,
      onChange: (threads) => {
        setOwnerOnsiteThreads(threads);
        setOwnerOnsiteSyncing(false);
      },
      onError: (error) => {
        console.error('Owner/on-site conversation sync failed', error);
        setOwnerOnsiteSyncError(error.message || 'On-site conversations could not be synced.');
        setOwnerOnsiteSyncing(false);
      },
    });
  }, [authSession, cloudDataProfileId, cloudDataRole, cloudOnsiteChatEnabled]);

  useEffect(() => {
    if (cloudOnsiteChatEnabled) return;
    try {
      window.localStorage.setItem('clariva.owner-onsite-threads.v1', JSON.stringify(ownerOnsiteThreads));
    } catch (error) {
      console.error('Unable to save owner/on-site conversations in this browser.', error);
      setOwnerOnsiteSyncError('On-site conversations could not be saved in this browser.');
    }
  }, [cloudOnsiteChatEnabled, ownerOnsiteThreads]);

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
  const [dismissedAlertKey, setDismissedAlertKey] = useState('');

  const listingById = useCallback((id) => listings.find((listing) => listing.id === id), [listings]);
  const resById = useCallback((id) => reservations.find((reservation) => reservation.id === id), [reservations]);
  const storageErrors = [
    listingsStorageError,
    reservationsSyncError,
    profileStorageError,
    noticesStorageError,
    agentLinksStorageError,
    holdRequestsStorageError,
    clientNotificationsStorageError,
    reviewsStorageError,
    reviewResponsesStorageError,
    maintenanceStorageError,
    dayRulesStorageError,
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
    ...listings.flatMap((listing) => blockedRanges(listing, dayRules).map((range) => ({
      id: `${range.rule.id}:${range.in}`,
      ruleId: range.rule.id,
      listing: listing.id,
      in: range.in,
      out: range.out,
      guest: '',
      channel: 'Blocked',
      reason: range.rule.season || range.rule.note || 'Blocked by host',
      status: 'confirmed',
      dayBlock: true,
      paid: 0,
      tasks: [],
    }))),
    // Dates other people's stays and maintenance have taken, as the server reports them (no names or reasons).
    ...(cloudWorkspaceEnabled ? serverCalendars.reserved : []),
  ], [cloudWorkspaceEnabled, maintenanceBlocks, reservations, listings, dayRules, serverCalendars.reserved]);

  const recordAudit = (entry) => {
    if (cloudWorkspaceEnabled) return;
    const createdAt = new Date().toISOString();
    const listing = entry.listingId ? listingById(entry.listingId) : null;
    const record = {
      ...entry,
      id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      actorRole: currentRole,
      actorId: currentRole === 'owner' ? currentOwner : currentRole === 'agent' ? currentAgent : currentRole === 'field' ? currentStaff : currentGuestClient,
      ...(listing?.ownerId ? { ownerId: listing.ownerId } : {}),
      ...(listing?.agentId ? { agentId: listing.agentId } : {}),
      createdAt,
    };
    setAuditHistory((previous) => [record, ...previous].slice(0, 1000));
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

  // Real (signed-in) people are not in the demo seed. This lets every lookup fall back to the
  // signed-in profile so names resolve for real accounts as well as for the demo.
  const signedInPerson = useCallback((role, id) => {
    const profile = authSession?.profile;
    if (!profile || !id) return null;
    const profileRole = profile.role === 'subagent' ? 'agent' : profile.role;
    if (profileRole !== role) return null;
    const ownId = role === 'agent'
      ? profile.agentProfileId || authSession.user?.uid
      : role === 'owner'
        ? profile.ownerProfileId || authSession.user?.uid
        : role === 'client'
          ? profile.guestProfileId || authSession.user?.uid
          : null;
    if (!ownId || ownId !== id) return null;
    return { id, name: profile.name || profile.displayName || authSession.user?.displayName || 'You' };
  }, [authSession]);

  const ownerByIdFull = useCallback((id) => {
    const owner = cloudOwners.find((entry) => entry.id === id) || ownerById(id) || signedInPerson('owner', id);
    return owner ? profileForPerson('owner', id, owner) : undefined;
  }, [cloudOwners, profileForPerson, signedInPerson]);
  const guestByIdFull = useCallback((id) => {
    const guest = guestById(id) || signedInPerson('client', id);
    return guest ? profileForPerson('client', id, guest) : undefined;
  }, [profileForPerson, signedInPerson]);
  // Signed in, a team is the field workers who joined through an invite, named as they signed up.
  const linkedStaff = useMemo(() => {
    if (!cloudWorkspaceEnabled) return [];
    const seen = new Map();
    fieldLinks.forEach((link) => {
      if (!seen.has(link.staffId)) seen.set(link.staffId, { id: link.staffId, uid: link.staffUid, name: link.staffName || 'Field worker', role: 'Field worker' });
    });
    return [...seen.values()];
  }, [cloudWorkspaceEnabled, fieldLinks]);
  const fieldStaffLookup = useCallback((id) => linkedStaff.find((staff) => staff.id === id) || fieldStaffById(id) || extraStaff.find((staff) => staff.id === id), [extraStaff, linkedStaff]);
  // When a newly created linked Agent account verifies its email and enters the workspace, mark its invite accepted.
  useEffect(() => {
    if (!cloudWorkspaceEnabled || !authSession?.user?.uid) return;
    const token = authSession?.profile?.subagentInviteToken;
    if (signedInRoleForSave !== 'agent' || !token) return;
    if (window.sessionStorage.getItem(`clariva.accepted-subagent-invite.${token}`) === '1') return;
    acceptSubagentInviteCloud(token)
      .then(() => {
        try {
          window.sessionStorage.setItem(`clariva.accepted-subagent-invite.${token}`, '1');
          window.sessionStorage.removeItem('clariva.pending-subagent-invite.v1');
        } catch { /* ignore */ }
        setPendingSubagentInvite(null);
        setStatusMessage(`Your Agent account is now linked to ${authSession.profile?.linkedOwnerName || 'the owner'}’s account.`);
      })
      .catch((err) => {
        console.warn('Sub-agent invite acceptance warning:', err?.code || err?.message);
      });
  }, [authSession, cloudWorkspaceEnabled, signedInRoleForSave]);

  // When a signed-in Owner opens their workspace, discover any accepted second Agent accounts and show them in subagents.
  useEffect(() => {
    if (!cloudWorkspaceEnabled || signedInRoleForSave !== 'owner' || !signedInOwnerProfileId || !authSession?.user?.uid) return undefined;
    let active = true;
    listSubagentInvitesForOwnerCloud(signedInOwnerProfileId)
      .then((items) => {
        if (!active || !Array.isArray(items)) return;
        const accepted = items.filter((item) => item && item.status === 'accepted' && item.acceptedByAgentId);
        if (!accepted.length) return;
        setSubagents((prev) => {
          const list = Array.isArray(prev) ? prev : [];
          let changed = false;
          const next = [...list];
          accepted.forEach((invite) => {
            if (!next.some((item) => item.id === invite.acceptedByAgentId)) {
              changed = true;
              next.push({
                id: invite.acceptedByAgentId,
                agentUid: invite.acceptedByUid || '',
                name: invite.acceptedByName || 'Linked Agent',
                role: 'agent',
                isSubagent: true,
                mode: 'linked-account',
                linkedOwnerId: signedInOwnerProfileId,
                linkedOwnerUid: authSession.user.uid,
                email: null,
                createdAt: invite.acceptedAt || invite.createdAt || new Date().toISOString(),
                updatedAt: invite.acceptedAt || invite.createdAt || new Date().toISOString(),
              });
            }
          });
          return changed ? next : prev;
        });
      })
      .catch((err) => {
        console.warn('Sub-agent invite sync warning:', err?.code || err?.message);
      });
    return () => { active = false; };
  }, [authSession?.user?.uid, cloudWorkspaceEnabled, setSubagents, signedInOwnerProfileId, signedInRoleForSave]);

  // Owners assign jobs to workers on their own team only.
  useEffect(() => {
    if (cloudWorkspaceEnabled && cloudDataRole === 'owner') {
      setTaskAssignees(linkedStaff.filter((staff) => fieldLinks.some((link) => link.staffId === staff.id && link.principalRole === 'owner')));
    }
  }, [cloudDataRole, cloudWorkspaceEnabled, fieldLinks, linkedStaff]);
  const fieldStaffByIdFull = useCallback((id) => {
    const staff = fieldStaffLookup(id);
    return staff ? profileForPerson('field', id, staff) : (
      currentRole === 'field' && currentStaff === id
        ? { ...authSession?.profile, id }
        : undefined
    );
  }, [authSession?.profile, currentRole, currentStaff, fieldStaffLookup, profileForPerson]);

  const ownerListings = useMemo(() => listings.filter((l) => l.ownerId === currentOwner), [currentOwner, listings]);
  const ownerReservations = useMemo(() => {
    const ids = ownerListings.map((l) => l.id);
    return reservations.filter((r) => ids.includes(r.listing));
  }, [ownerListings, reservations]);
  // All agents visible in the system = seed AGENTS + owner-created subagents.
  // Subagents appear as normal agents to clients, field staff and other agents.
  const allAgents = useMemo(() => {
    const base = (directoryEnabled ? cloudAgents : AGENTS).map((a) => ({ ...a, isSubagent: false, linkedOwnerId: null }));
    const extras = (subagents || []).map((s) => ({
      id: s.id,
      name: s.name,
      role: s.role || 'Sub-agent',
      isSubagent: true,
      linkedOwnerId: s.linkedOwnerId,
    }));
    const everyone = [...base, ...extras];
    const self = signedInPerson('agent', currentAgent);
    if (self && !everyone.some((agent) => agent.id === self.id)) {
      everyone.push({ ...self, role: 'Agent', isSubagent: false, linkedOwnerId: null });
    }
    return everyone.map((agent) => profileForPerson('agent', agent.id, agent));
  }, [cloudAgents, currentAgent, directoryEnabled, profileForPerson, signedInPerson, subagents]);

  const agentByIdFull = useCallback((id) => allAgents.find((a) => a.id === id) || agentById(id) || signedInPerson('agent', id) || undefined, [allAgents, signedInPerson]);
  const localSharedCatalogue = useMemo(
    () => (hasLocalShare
      ? resolveShare(
        catalogueShares,
        sharedCatalogueToken,
        listings,
        (share) => (share.creatorRole === 'owner' ? ownerByIdFull(share.profileId) : agentByIdFull(share.profileId)),
      ).catalogue || null
      : null),
    [agentByIdFull, catalogueShares, hasLocalShare, listings, ownerByIdFull, sharedCatalogueToken],
  );
  // Agents connected to the signed-in owner: an accepted request, or already managing a listing.
  const ownerAgents = useMemo(() => {
    const ids = connectedAgentIds(currentOwner, { links: agentLinks, listings });
    return ids.map(agentByIdFull).filter(Boolean);
  }, [agentByIdFull, agentLinks, currentOwner, listings]);
  const allOwners = useMemo(() => {
    const people = directoryEnabled ? [...cloudOwners] : [...OWNERS];
    const self = signedInPerson('owner', currentOwner);
    if (self && !people.some((owner) => owner.id === self.id)) people.push(self);
    return people.map((owner) => profileForPerson('owner', owner.id, owner));
  }, [cloudOwners, currentOwner, directoryEnabled, profileForPerson, signedInPerson]);
  const allGuests = useMemo(() => {
    const people = [...GUESTS];
    const self = signedInPerson('client', currentGuestClient);
    if (self && !people.some((guest) => guest.id === self.id)) people.push(self);
    return people.map((guest) => profileForPerson('client', guest.id, guest));
  }, [currentGuestClient, profileForPerson, signedInPerson]);
  const allFieldStaff = useMemo(
    () => [...(cloudWorkspaceEnabled ? linkedStaff : FIELD_STAFF), ...extraStaff].map((staff) => profileForPerson('field', staff.id, staff)),
    [cloudWorkspaceEnabled, extraStaff, linkedStaff, profileForPerson],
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
      agentReviews: role === 'agent'
        ? agentReviews
          .filter((review) => review.agentId === id)
          .map((review) => ({ ...review, ownerName: ownerByIdFull(review.ownerId)?.name || 'Owner' }))
        : [],
      canReviewAgent: role === 'agent' && currentRole === 'owner' && person.linkedOwnerId !== currentOwner
        && isConnected(currentOwner, id, { links: agentLinks, listings }),
      stays,
      returnTo: profileTarget.returnTo,
      isOwnProfile: currentRole === role && (
        (role === 'agent' && currentAgent === id)
        || (role === 'owner' && currentOwner === id)
        || (role === 'client' && currentGuestClient === id)
        || (role === 'field' && currentStaff === id)
      ),
    };
  }, [agentByIdFull, authSession, cloudProfileId, cloudUserProfile, cloudWorkspaceEnabled, currentAgent, currentGuestClient, currentOwner, currentRole, currentStaff, fieldStaffByIdFull, guestByIdFull, listings, ownerByIdFull, profileRecords, profileTarget, reservations, reviews, agentReviews, agentLinks]);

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
    const isCloudOwner = cloudWorkspaceEnabled && signedInRoleForSave === 'owner' && Boolean(signedInOwnerProfileId);
    const ownerId = isCloudOwner ? signedInOwnerProfileId : currentOwner;
    const owner = ownerByIdFull(ownerId)
      || ownerById(ownerId)
      || (isCloudOwner
        ? (cloudUserProfile || authSession?.profile || { id: ownerId, name: authSession?.user?.displayName || 'Owner' })
        : null);
    if (!owner) return null;

    const ownerDisplayName = owner.name || owner.displayName || authSession?.user?.displayName || 'Owner';
    const ownerEmail = isCloudOwner ? (authSession?.user?.email || owner.email || null) : (owner.email || null);
    const sameAccountList = isCloudOwner
      ? (subagents || []).filter((item) => item && item.mode !== 'linked-account')
      : subagents;
    const existing = resolveOwnerSubagent(sameAccountList, ownerId);
    const nowIso = new Date().toISOString();

    if (existing && useExistingDetails) {
      if (isCloudOwner) {
        const synced = {
          ...existing,
          name: existing.name || ownerDisplayName,
          email: existing.email || ownerEmail,
          role: 'agent',
          isSubagent: true,
          mode: 'same-account',
          linkedOwnerId: ownerId,
          linkedOwnerUid: authSession?.user?.uid || '',
          ...(owner.location ? { location: owner.location } : {}),
          ...(owner.bio ? { bio: owner.bio } : {}),
          ...(owner.photoURL ? { photoURL: owner.photoURL } : {}),
          updatedAt: nowIso,
        };
        setSubagents((prev) => {
          const list = Array.isArray(prev) ? prev : [];
          return list.map((item) => (item.id === synced.id ? synced : item));
        });
        if (authSession?.user?.uid) {
          upsertUserProfile(authSession.user.uid, { linkedSubagentId: synced.id }).catch(() => {});
        }
      }
      setCurrentAgent(existing.id);
      setCurrentRole('agent');
      setDrawerStack([]);
      setProfileTarget(null);
      setIsSidebarOpen(false);
      setActiveView('dashboard');
      setStatusMessage(`Now operating as Sub-agent (${existing.name}). You have full agent capabilities.`);
      return existing;
    }

    const displayName = (name && name.trim()) || ownerDisplayName;
    const record = existing
      ? {
        ...existing,
        name: displayName,
        role: isCloudOwner ? 'agent' : 'Sub-agent',
        isSubagent: true,
        ...(isCloudOwner ? { mode: 'same-account', linkedOwnerUid: authSession?.user?.uid || '' } : {}),
        linkedOwnerId: ownerId,
        email: email === undefined ? (existing.email || ownerEmail || null) : (email || null),
        ...(isCloudOwner && owner.location ? { location: owner.location } : {}),
        ...(isCloudOwner && owner.bio ? { bio: owner.bio } : {}),
        ...(isCloudOwner && owner.photoURL ? { photoURL: owner.photoURL } : {}),
        updatedAt: nowIso,
      }
      : {
        id: isCloudOwner ? `SA-${ownerId}` : `SA-${ownerId}-${Date.now().toString(36)}`,
        name: displayName,
        role: isCloudOwner ? 'agent' : 'Sub-agent',
        isSubagent: true,
        ...(isCloudOwner ? { mode: 'same-account', linkedOwnerUid: authSession?.user?.uid || '' } : {}),
        linkedOwnerId: ownerId,
        email: email === undefined ? (ownerEmail || null) : (email || null),
        ...(isCloudOwner && owner.location ? { location: owner.location } : {}),
        ...(isCloudOwner && owner.bio ? { bio: owner.bio } : {}),
        ...(isCloudOwner && owner.photoURL ? { photoURL: owner.photoURL } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    setSubagents((prev) => {
      const list = Array.isArray(prev) ? prev : [];
      if (list.some((item) => item.id === record.id)) {
        return list.map((item) => (item.id === record.id ? record : item));
      }
      return [...list, record];
    });
    if (isCloudOwner && authSession?.user?.uid) {
      upsertUserProfile(authSession.user.uid, { linkedSubagentId: record.id }).catch(() => {});
    }
    setCurrentAgent(record.id);
    setCurrentRole('agent');
    setDrawerStack([]);
    setProfileTarget(null);
    setIsSidebarOpen(false);
    setActiveView('dashboard');
    setStatusMessage(existing
      ? `Sub-agent details updated. Now operating as ${displayName} with full agent capabilities.`
      : `Sub-agent profile created. You are now operating as ${displayName} with full agent capabilities.`);
    return record;
  }, [authSession, cloudUserProfile, cloudWorkspaceEnabled, currentOwner, ownerByIdFull, setActiveView, setCurrentAgent, setCurrentRole, setDrawerStack, setIsSidebarOpen, setProfileTarget, setStatusMessage, setSubagents, signedInOwnerProfileId, signedInRoleForSave, subagents]);

  const startLinkedSubagentSignup = useCallback(async () => {
    if (!cloudWorkspaceEnabled || signedInRoleForSave !== 'owner' || !authSession?.user?.uid) return false;
    const ownerName = ownerByIdFull(signedInOwnerProfileId)?.name
      || cloudUserProfile?.name
      || authSession?.profile?.name
      || authSession?.user?.displayName
      || 'Owner';
    const invite = await createSubagentInviteCloud({ ownerName });
    const inviteMeta = {
      token: invite.token,
      ownerUid: invite.ownerUid,
      ownerProfileId: invite.ownerProfileId,
      ownerName: invite.ownerName,
    };
    try {
      window.sessionStorage.setItem('clariva.pending-subagent-invite.v1', JSON.stringify(inviteMeta));
    } catch { /* ignore */ }
    setPendingSubagentInvite(inviteMeta);
    setAuthStartMode('signup');
    setAuthNotice(`Create a linked Agent account for ${invite.ownerName}. Use a different email address — both accounts will be linked automatically.`);
    setDrawerStack([]);
    setProfileTarget(null);
    setEditDraft(null);
    prevAuthUidRef.current = null;
    setAuthSession(false);
    await signOut();
    return true;
  }, [authSession, cloudUserProfile, cloudWorkspaceEnabled, ownerByIdFull, signedInOwnerProfileId, signedInRoleForSave]);

  const returnToOwnerPortal = useCallback(() => {
    const linkedOwnerId = currentAgentRecord?.linkedOwnerId || signedInOwnerProfileId || currentOwner;
    if (linkedOwnerId) setCurrentOwner(linkedOwnerId);
    setCurrentRole('owner');
    setDrawerStack([]);
    setProfileTarget(null);
    setIsSidebarOpen(false);
    setActiveView('owner-dashboard');
    setStatusMessage('Returned to Owner portal.');
  }, [currentAgentRecord, currentOwner, setActiveView, setCurrentOwner, setCurrentRole, setDrawerStack, setIsSidebarOpen, setProfileTarget, setStatusMessage, signedInOwnerProfileId]);

  // Every agent (sub-agents included) MANAGES only the listings assigned to them. They can also
  // READ every listing of an owner they are connected to; that is what powers auto updates.
  // A sub-agent is always connected to the owner it belongs to.
  const effectiveLinks = useMemo(() => [
    ...agentLinks,
    ...(subagents || [])
      .filter((subagent) => subagent.linkedOwnerId)
      .map((subagent) => ({
        id: `self-${subagent.id}`, ownerId: subagent.linkedOwnerId, agentId: subagent.id, listingIds: [], status: 'active',
      })),
  ], [agentLinks, subagents]);
  const agentListings = useMemo(() => listings.filter((l) => l.agentId === currentAgent), [currentAgent, listings]);
  const agentVisibleListings = useMemo(
    () => visibleListingsForAgent(currentAgent, { listings, links: effectiveLinks, scope: AGENT_LISTING_SCOPE }),
    [currentAgent, effectiveLinks, listings],
  );
  const agentReservations = useMemo(() => {
    const ids = new Set(agentListings.map((listing) => listing.id));
    return reservations.filter((reservation) => ids.has(reservation.listing));
  }, [agentListings, reservations]);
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
  const guestClientNotifications = useMemo(() => {
    const legacy = clientNotifications.filter((notification) => notification.guest === currentGuestClient);
    if (!cloudWorkspaceEnabled) {
      return [...legacy].sort((first, second) => second.createdAt.localeCompare(first.createdAt));
    }
    const unified = notifications
      .filter((item) => item.recipientRole === 'client' && item.recipientId === currentGuestClient && item.category === 'bookings')
      .map((item) => ({
        id: item.id,
        guest: item.recipientId,
        message: item.body ? `${item.title} — ${item.body}` : item.title,
        createdAt: item.createdAt,
        read: Boolean(item.readAt),
      }));
    return [...unified, ...legacy].sort((first, second) => second.createdAt.localeCompare(first.createdAt));
  }, [clientNotifications, cloudWorkspaceEnabled, currentGuestClient, notifications]);
  const unreadClientNotifications = guestClientNotifications.filter((notification) => !notification.read);
  const agentOwners = useMemo(() => {
    const ids = connectedOwnerIds(currentAgent, { links: effectiveLinks, listings });
    return ids.map(ownerByIdFull).filter(Boolean);
  }, [currentAgent, effectiveLinks, listings, ownerByIdFull]);

  const receivedNoticesForAgent = useMemo(() => {
    const ownerIds = new Set(connectedOwnerIds(currentAgent, { links: effectiveLinks, listings }));
    return notices.filter((n) => (
      (ownerIds.has(n.ownerId) && (n.agentId === currentAgent || n.agentId === 'all'))
      || (n.kind === 'scheduled' && n.agentId === currentAgent)
    ));
  }, [currentAgent, effectiveLinks, listings, notices]);
  const unreadNoticeCount = receivedNoticesForAgent.filter((notice) => !notice.readByAgent).length;
  const pendingLinkCountForAgent = agentLinks.filter((link) => link.agentId === currentAgent && link.status === 'pending').length;
  const pendingHoldCountForOwner = holdRequests.filter((hold) => hold.ownerId === currentOwner && hold.status === 'pending').length;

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

    return conversations.map((conversation) => {
      const lastMessage = conversation.messages.at(-1);
      const lastMessageTime = lastMessage?.createdAt ? new Date(lastMessage.createdAt) : null;
      return {
        ...conversation,
        id: conversation.id || `${encodeURIComponent(conversation.guest)}__${encodeURIComponent(conversation.agentId || '')}`,
        time: lastMessageTime && !Number.isNaN(lastMessageTime.getTime())
          ? lastMessageTime.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
          : '',
        last: lastMessage?.text || '',
        unread: conversation.unreadAgent ?? conversation.unread ?? 0,
      };
    });
  }, [cloudChatEnabled, conversations, firestoreConversations]);

  useEffect(() => {
    if (!cloudChatEnabled || currentRole !== 'agent' || activeView !== 'inbox' || !firestoreConversations.length) return;
    const selected = firestoreConversations.find((conversation) => (
      conversation.id === activeThreadGuest || conversation.guest === activeThreadGuest
    ));
    if (activeThreadGuest && !selected) {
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

    const conversation = firestoreConversations.find((item) => (
      item.id === activeClientConversationId
      || (item.guest === currentGuestClient && item.agentId === activeClientMessageTarget?.agentId)
      || (!activeClientMessageTarget?.agentId && item.guest === currentGuestClient)
    ));
    if (!conversation?.id || !conversation.unreadGuest) return;
    markFirestoreConversationRead(conversation.id, 'guest').catch((error) => {
      console.error('Unable to mark conversation as read', error);
      setConversationSyncError(error.message || 'Unable to mark conversation as read.');
    });
  }, [activeClientConversationId, activeClientMessageTarget, activeView, cloudChatEnabled, currentGuestClient, currentRole, firestoreConversations, setConversations]);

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
    if (view === 'notif-settings') {
      setSettingsTab('notifications');
      setActiveView(currentRole === 'agent' ? 'agent-settings' : 'settings');
    } else {
      if (view === 'settings' || view === 'agent-settings') setSettingsTab('general');
      setActiveView(view);
    }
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
    setProfileTarget(null);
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
          if (!isSafeImageDataUrl(cloudUpdates.photoURL) || cloudUpdates.photoURL.length > MAX_AVATAR_DATA_URL_LENGTH) {
            setStatusMessage('Profile photo is too large for database storage. Please choose a smaller JPG, PNG, or WebP image.');
            return false;
          }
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

  const openListing = (id, offerId) => {
    setDrawerStack((stack) => [...stack, { type: 'listing', id, ...(offerId ? { offerId } : {}) }]);
  };

  const startListingConversation = (listingId, offerId) => {
    const listing = listingById(listingId);
    if (!listing?.agentId) {
      setStatusMessage('This listing does not have a managing agent assigned yet.');
      return;
    }
    // A guest who booked through a partner offer talks to the partner agent they see as the lister.
    const liveOffer = offerId ? partnerOffers.find((offer) => offer.id === offerId && offer.listingId === listingId && isLive(offer)) : null;
    const chatAgentId = liveOffer ? liveOffer.agentId : listing.agentId;
    const conversation = activeConversations.find((item) => (
      item.guest === currentGuestClient && item.agentId === chatAgentId
    ));
    const id = conversation?.id
      || `${encodeURIComponent(currentGuestClient)}__${encodeURIComponent(chatAgentId)}`;
    setActiveClientConversationId(id);
    setActiveClientMessageTarget({
      conversationId: id,
      listingId,
      agentId: chatAgentId,
      agentName: agentByIdFull(chatAgentId)?.name || 'Your agent',
    });
    closeDrawer();
    setActiveView('client-messages');
    setStatusMessage(`Message ${agentByIdFull(chatAgentId)?.name || 'your agent'} about ${listing.name}.`);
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
    if (!checkIn || !checkOut || checkIn >= checkOut || checkIn < todayISO()) {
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

  const respondToReview = async (event, review) => {
    event.preventDefault();
    const form = event.currentTarget;
    const text = String(new FormData(form).get('response') || '').trim();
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
    if (cloudWorkspaceEnabled) {
      try {
        await submitReviewResponseCloud({ reviewId: review.id, text });
        form.reset();
        setStatusMessage('Review response saved.');
        return true;
      } catch (error) {
        setStatusMessage(error.message || 'Your reply could not be saved.');
        return false;
      }
    }
    const existing = reviewResponses.find((item) => item.reviewId === review.id);
    const response = {
      id: existing?.id || `response-${review.id}`,
      reviewId: review.id,
      listingId: review.listing,
      ownerId: listing.ownerId || '',
      agentId: listing.agentId || '',
      published: listing.published !== false,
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
    form.reset();
    setStatusMessage('Review response saved.');
    return true;
  };

  const startBookingRequest = (listingId, offerId) => {
    setBookingError('');
    setDrawerStack((stack) => [...stack, { type: 'booking-form', id: listingId, ...(offerId ? { offerId } : {}) }]);
  };

  const openThread = (threadId) => {
    const selected = activeConversations.find((conversation) => (
      conversation.id === threadId || conversation.guest === threadId
    ));
    const guestId = selected?.guest || threadId;
    setActiveThreadGuest(selected?.id || guestId);
    if (cloudChatEnabled) {
      const conversation = firestoreConversations.find((item) => (
        item.id === threadId || item.guest === guestId
      ));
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

  const sendMessage = (guestId, rawText, target = {}) => {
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
      const desiredAgentId = sender === 'agent' ? currentAgent : target.agentId;
      const existing = firestoreConversations.find((conversation) => (
        (target.conversationId && conversation.id === target.conversationId)
        || (conversation.guest === guestId && (!desiredAgentId || conversation.agentId === desiredAgentId))
      ));
      const reservation = sender === 'guest'
        ? reservations.find((item) => item.guest === currentGuestClient)
        : null;
      const listing = target.listingId
        ? listingById(target.listingId)
        : reservation ? listingById(reservation.listing) : null;
      let recipientUid = sender === 'agent'
        ? existing?.guestUid
        : existing?.agentUid || target.agentUid || authSession.profile.assignedAgentUid || reservation?.agentUid || listing?.agentUid;
      const recipientProfileId = sender === 'agent'
        ? existing?.guestId || existing?.guest
        : existing?.agentId || target.agentId || authSession.profile.assignedAgentProfileId || reservation?.agentId || listing?.agentId;
      const senderProfileId = chatProfileId;

      const guestProfileId = sender === 'guest' ? senderProfileId : recipientProfileId;
      const agentProfileId = sender === 'agent' ? senderProfileId : recipientProfileId;
      const transmitMessage = async () => {
        if (!recipientProfileId) {
          throw new Error('This conversation has no assigned guest or agent profile. Ask an administrator to connect the profiles.');
        }
        if (!recipientUid) {
          const recipientRole = sender === 'agent' ? 'client' : 'agent';
          try {
            const recipient = await findUserByProfileId(recipientRole, recipientProfileId);
            recipientUid = recipient?.uid || '';
          } catch (error) {
            if (recipientRole !== 'agent' || !(listing?.agentUid || listing?.agentId === recipientProfileId)) {
              throw error;
            }
          }
          if (!recipientUid && recipientRole === 'agent') {
            recipientUid = listing?.agentUid || (
              listing?.agentId === recipientProfileId ? recipientProfileId : ''
            );
          }
        }
        if (!recipientUid) {
          throw new Error('The other participant is not linked to a signed-in account yet. Ask an administrator to connect the profiles.');
        }

        const conversationId = existing?.id || target.conversationId
          || `${encodeURIComponent(guestProfileId)}__${encodeURIComponent(agentProfileId)}`;
        const guest = sender === 'guest' ? guestById(currentGuestClient) : guestById(guestId);
        const agent = agentByIdFull(sender === 'agent' ? currentAgent : agentProfileId);
        await sendConversationMessage({
          conversationId,
          senderRole: sender,
          senderUid: authSession.user.uid,
          senderProfileId,
          recipientUid,
          recipientProfileId,
          listingId: existing?.listingId || target.listingId || listing?.id || '',
          guestName: guest?.name || (sender === 'guest' ? authSession.profile.name : existing?.guestName) || '',
          agentName: agent?.name || (sender === 'agent' ? authSession.profile.name : existing?.agentName) || '',
          text,
        });
      };

      return transmitMessage().then(() => {
        notify({
          category: 'messages',
          title: sender === 'agent'
            ? `New message from ${agentByIdFull(currentAgent)?.name || 'your agent'}`
            : `New message from ${guestById(currentGuestClient)?.name || 'a guest'}`,
          body: text.slice(0, 120),
          dedupeKey: `msg:${guestProfileId}:${sender}`,
          recipients: sender === 'agent'
            ? [{ role: 'client', id: recipientProfileId, view: 'client-messages' }]
            : [{ role: 'agent', id: recipientProfileId, view: 'inbox' }],
        });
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

    {
      const convoAgent = target.agentId || listingById(target.listingId)?.agentId
        || conversations.find((item) => item.guest === guestId)?.agentId || '';
      notify({
        category: 'messages',
        title: sender === 'agent'
          ? `New message from ${agentByIdFull(currentAgent)?.name || 'your agent'}`
          : `New message from ${guestById(currentGuestClient)?.name || 'a guest'}`,
        body: text.slice(0, 120),
        dedupeKey: `msg:${guestId}:${sender}`,
        recipients: sender === 'agent'
          ? [{ role: 'client', id: guestId, view: 'client-messages' }]
          : [{ role: 'agent', id: convoAgent, view: 'inbox' }],
      });
    }
    setConversations((previous) => {
      const agentId = sender === 'agent' ? currentAgent : target.agentId || '';
      const existing = previous.find((conversation) => (
        (target.conversationId && conversation.id === target.conversationId)
        || (conversation.guest === guestId && (!agentId || conversation.agentId === agentId))
      ));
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
            listingId: conversation.listingId || target.listingId || '',
            messages: [...conversation.messages, message],
          }
          : conversation);
      }
      return [...previous, {
        id: target.conversationId || `${encodeURIComponent(guestId)}__${encodeURIComponent(agentId)}`,
        guest: guestId,
        guestId: guestId,
        agentId,
        agentName: target.agentName || agentByIdFull(agentId)?.name || '',
        guestName: guestById(guestId)?.name || '',
        listingId: target.listingId || '',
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

  const requestBooking = async (event, listingId, offerId) => {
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
    const liveOffer = offerId ? partnerOffers.find((offer) => offer.id === offerId && offer.listingId === listingId && isLive(offer)) : null;
    if (offerId && !liveOffer) {
      setBookingError('This offer is no longer available.');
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

    const ruleProblem = checkStayRules(listing, checkIn, checkOut, dayRules);
    if (ruleProblem) {
      setBookingError(ruleProblem);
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
        currency: listingCurrency(listing),
        status: listing.instantBook ? 'confirmed' : 'pending',
        paid: 0,
        paidStatus: 'Pending',
        dateReserved: true,
        request: request || '—',
        guestCount,
        tasks: [],
        bookedAt: new Date().toISOString(),
        ...(liveOffer ? { partner: partnerSnapshot(listing, liveOffer, checkIn, checkOut, dayRules) } : {}),
        // Signed in, the server finds the offer by id and prices the markup itself, so only the id is sent.
        ...(liveOffer ? { partnerOfferId: liveOffer.id } : {}),
      });
      recordAudit({
        entityType: 'reservation',
        entityId: created.id,
        listingId,
        action: listing.instantBook ? 'booking-instant-confirmed' : 'booking-request-created',
        details: `Client ${listing.instantBook ? 'instantly booked' : 'requested'} ${fmtDate(checkIn)} to ${fmtDate(checkOut)}`,
      });
      notify({
        category: 'bookings',
        title: listing.instantBook ? 'New instant booking' : 'New booking request',
        body: `${guestById(currentGuestClient)?.name || 'A guest'} · ${listing.name} · ${fmtDate(checkIn)} to ${fmtDate(checkOut)}`,
        recipients: [
          { role: 'agent', id: listing.agentId, view: 'reservations' },
          { role: 'owner', id: listing.ownerId, view: 'owner-reservations' },
          ...(liveOffer ? [{ role: 'agent', id: liveOffer.agentId, view: 'partner-listings' }] : []),
        ],
      });
      setBookingError('');
      setDrawerStack([]);
      setActiveView('client-booking');
      setStatusMessage(listing.instantBook
        ? `Booked! ${created.id} is confirmed for ${listing.name}.`
        : `Dates reserved for ${created.id}. The booking request is pending confirmation.`);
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
      || (currentRole === 'agent' && listing.agentId === currentAgent && !listing.ownerId)
    );

    if (!canManage) {
      setBookingError(listing?.ownerId && currentRole === 'agent'
        ? 'Only the owner can reserve dates on this property. Send them a hold request instead.'
        : 'You can only reserve dates on listings you manage.');
      return;
    }
    if (!checkIn || !checkOut || checkIn >= checkOut || checkIn < todayISO()) {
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
        currency: listingCurrency(listing),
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
      const guestNotification = {
        id: `reservation-${updated.id}-${decision}`,
        guest: updated.guest,
        reservationId: updated.id,
        listingId: updated.listing,
        status: decision,
        message,
        createdAt: updated.updatedAt,
        read: false,
      };
      if (!cloudWorkspaceEnabled) {
        setClientNotifications((previous) => [
          ...previous.filter((notification) => notification.id !== guestNotification.id),
          guestNotification,
        ]);
      }
      recordAudit({
        entityType: 'reservation',
        entityId: updated.id,
        listingId: updated.listing,
        action: `booking-request-${decision}`,
        details: `Agent ${decision} booking request for ${fmtDate(updated.in)} to ${fmtDate(updated.out)}`,
      });
      notify({
        category: 'bookings',
        title: `Booking request ${action}`,
        body: `${listing?.name || 'The listing'} · ${fmtDate(updated.in)} to ${fmtDate(updated.out)}`,
        recipients: [
          { role: 'client', id: updated.guest, view: 'client-booking' },
          { role: 'owner', id: listing?.ownerId, view: 'owner-reservations' },
        ],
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
    if (reservation.status !== 'confirmed' || reservation.out <= todayISO()) {
      setStatusMessage('Only upcoming, confirmed stays can be changed or cancelled.');
      return false;
    }
    if (hasPendingClientAction(reservation)) {
      setStatusMessage('A request for this stay is already awaiting agent review.');
      return false;
    }
    if (action.type === 'date-change') {
      if (!action.in || !action.out || action.in >= action.out || action.in < todayISO()) {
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
    const stayListing = listingById(reservation.listing);
    setReservations((previous) => previous.map((item) => (
      item.id === reservationId
        ? {
          ...item,
          clientAction: {
            ...action,
            ...(action.type === 'cancellation'
              ? { policy: cancellationInfo(stayListing?.cancellationPolicy, reservation.in, { bookedAt: reservation.bookedAt }) }
              : {}),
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
    {
      const requested = listingById(reservation.listing);
      notify({
        category: 'bookings',
        title: action.type === 'cancellation' ? 'Cancellation requested' : 'Date change requested',
        body: `${guestById(currentGuestClient)?.name || 'A guest'} · ${requested?.name || 'a listing'}`,
        recipients: [
          { role: 'agent', id: requested?.agentId, view: 'reservations' },
          { role: 'owner', id: requested?.ownerId, view: 'owner-reservations' },
        ],
      });
    }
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
    const clientActionNotification = {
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
    };
    if (!cloudWorkspaceEnabled) {
      setClientNotifications((previous) => [
        ...previous.filter((notification) => notification.id !== id),
        clientActionNotification,
      ]);
    }
    recordAudit({
      entityType: 'reservation',
      entityId: reservationId,
      listingId: reservation.listing,
      action: `${action.type}-${decision}`,
      details: action.type === 'cancellation'
        ? `Agent ${decision} cancellation request`
        : `Agent ${decision} date change request: ${fmtDate(action.in)} to ${fmtDate(action.out)}`,
    });
    notify({
      category: 'bookings',
      title: action.type === 'cancellation' ? `Cancellation ${result}` : `Date change ${result}`,
      body: `${listing?.name || 'The listing'} · ${dates}`,
      recipients: [
        { role: 'client', id: reservation.guest, view: 'client-booking' },
        { role: 'owner', id: listing?.ownerId, view: 'owner-reservations' },
      ],
    });
    setStatusMessage(`Client request for ${reservation.id} ${decision}. The client has been notified.`);
    return true;
  };

  const markClientNotificationRead = (notificationId) => {
    if (cloudWorkspaceEnabled && notifications.some((item) => item.id === notificationId)) {
      setNotifications((previous) => markRead(previous, me, notificationId));
      return;
    }
    setClientNotifications((previous) => previous.map((notification) => (
      notification.id === notificationId ? { ...notification, read: true } : notification
    )));
  };

  const submitStayReview = async (reservationId, rating, comment) => {
    const reservation = reservations.find((item) => item.id === reservationId);
    if (!reservation || reservation.guest !== currentGuestClient || reservation.status !== 'confirmed'
      || reservation.out >= todayISO()) {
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
    if (cloudWorkspaceEnabled) {
      try {
        await submitStayReviewCloud({ reservationId, rating, comment: normalizedComment });
        setStatusMessage('Thanks for sharing your stay review.');
        return true;
      } catch (error) {
        setStatusMessage(error.message || 'Your review could not be submitted.');
        return false;
      }
    }
    const reviewedListing = listingById(reservation.listing);
    setReviews((previous) => [...previous, {
      id: `review-${reservationId}`,
      reservationId,
      guest: currentGuestClient,
      listing: reservation.listing,
      ownerId: reviewedListing?.ownerId || reservation.ownerId || '',
      agentId: reviewedListing?.agentId || reservation.agentId || '',
      published: reviewedListing ? reviewedListing.published !== false : true,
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

  // ——— Calendar: what each bar says, and who may open it, is decided here for every role ———
  const describeCalendarBar = (r, listing, mode) => {
    const isMine = mode === 'client' && r.guest === currentGuestClient;
    const isCancelled = r.status === 'cancelled';
    const isMaintenance = Boolean(r.maintenanceBlock);
    const isDayBlock = Boolean(r.dayBlock);
    // An agent who is only *connected* to an owner (not managing the listing) sees bookings, never guests.
    const viewOnly = mode === 'agent' && listing.agentId !== currentAgent;
    const offlineBy = r.offlineBooking
      ? r.bookedByRole === 'owner'
        ? ownerByIdFull(r.bookedById)?.name || 'owner'
        : agentByIdFull(r.bookedById)?.name || 'agent'
      : '';
    let label;
    if (isDayBlock) label = mode === 'client' ? 'Unavailable' : 'Blocked';
    else if (isMaintenance) label = 'Maintenance';
    else if (isCancelled) label = 'Cancelled';
    else if (mode === 'client') label = isMine ? (r.status === 'pending' ? 'Your request · pending' : 'Your stay') : 'Reserved';
    else if (viewOnly) label = 'Booked';
    else if (r.offlineBooking) label = `Offline hold · ${offlineBy}`;
    else label = guestByIdFull(r.guest)?.name || r.guestName || 'Guest';

    let background;
    if (isDayBlock) background = 'var(--ink-faint)';
    else if (isMaintenance) background = 'var(--danger)';
    else if (isCancelled) background = 'var(--ink-faint)';
    else if (mode === 'client') background = isMine ? 'var(--teal)' : '#6b7280';
    else if (r.offlineBooking) background = 'var(--warning)';
    else background = CHANNEL_COLOR[r.channel] || '#2C5F58';

    const sub = mode === 'client' || viewOnly
      ? ''
      : [isMaintenance || isDayBlock ? r.reason : r.channel, r.status === 'pending' ? 'Pending' : ''].filter(Boolean).join(' · ');
    const classes = [
      r.status === 'pending' ? 'pending' : '',
      isCancelled ? 'cancelled' : '',
      mode === 'client' && isMine ? 'client-stay-bar' : '',
      isMaintenance ? 'maintenance-bar' : '',
      isDayBlock ? 'day-block-bar' : '',
      r.offlineBooking ? 'offline-bar' : '',
    ].filter(Boolean).join(' ');
    return {
      label,
      sub,
      background,
      className: classes,
      clickable: mode !== 'client' && !viewOnly && !isDayBlock,
      // Starts with the text shown on the bar, so the spoken name contains what people see.
      aria: `${[label, sub].filter(Boolean).join(' · ')}, ${listing.name}, ${fmtDate(r.in)} to ${fmtDate(r.out)}, ${r.status}`,
      title: `${label} · ${r.status === 'pending' ? 'Reserved pending confirmation' : r.status}`,
    };
  };
  const openCalendarBar = (r) => {
    if (r.dayBlock) return null;
    return r.maintenanceBlock ? openMaintenanceBlock(r.id) : openReservation(r.id);
  };

  // ——— Day-level rules: block, price, minimum stay, seasons ———
  const canEditDays = (listing) => Boolean(listing) && (
    (currentRole === 'owner' && listing.ownerId === currentOwner)
    || (currentRole === 'agent' && listing.agentId === currentAgent)
  );

  const applyDayRule = (listingId, action, payload) => {
    const listing = listingById(listingId);
    if (!canEditDays(listing)) return 'Only the owner or managing agent can change these dates.';
    const today = todayISO();
    const kind = { block: 'block', unblock: 'block', price: 'rate', minstay: 'minstay', reset: 'block' }[action];
    const problem = validateRuleInput({ ...payload, kind, currency: listingCurrency(listing) });
    if (problem) return problem;
    if (payload.in < today) return 'Choose dates from today onwards.';
    if (action === 'block') {
      const clash = calendarReservations.some((item) => (
        item.listing === listingId && !item.dayBlock && ['pending', 'confirmed'].includes(item.status)
        && payload.in < item.out && payload.out > item.in
      ));
      if (clash) return 'Those dates already have a booking or hold. Choose dates that are free to block.';
    }
    setDayRules((previous) => applyRuleAction(previous, listingId, action, payload));
    const summary = {
      block: `Blocked ${fmtDate(payload.in)} to ${fmtDate(payload.out)}`,
      unblock: `Opened ${fmtDate(payload.in)} to ${fmtDate(payload.out)} for booking`,
      price: `Nightly price ${formatMoney(payload.rate, listingCurrency(listing))} for ${fmtDate(payload.in)} to ${fmtDate(payload.out)}${payload.season ? ` (${payload.season})` : ''}`,
      minstay: `${payload.minNights}-night minimum for check-ins ${fmtDate(payload.in)} to ${fmtDate(payload.out)}${payload.season ? ` (${payload.season})` : ''}`,
      reset: `Reset ${fmtDate(payload.in)} to ${fmtDate(payload.out)} to the standard rate and rules`,
    }[action];
    recordAudit({
      entityType: 'listing', entityId: listingId, listingId, action: 'day-rules-updated', details: summary,
    });
    notifyAgentsOfListingChange(listing, [{
      field: 'calendar', label: 'Calendar', from: null, to: null, summary,
    }]);
    return '';
  };

  const importIcalBlocks = (listingId, plan, fileName) => {
    const listing = listingById(listingId);
    if (!canEditDays(listing)) return 'Only the owner or managing agent can import dates for this property.';
    const count = plan.add.length + plan.update.length;
    if (!count) return 'Nothing new to import.';
    setDayRules((previous) => applyImport(previous, listingId, plan));
    const summary = `Imported ${count} blocked ${count === 1 ? 'stay' : 'stays'} from ${fileName || 'a calendar file'}`;
    recordAudit({
      entityType: 'listing', entityId: listingId, listingId, action: 'ical-imported', details: summary,
    });
    notifyAgentsOfListingChange(listing, [{
      field: 'calendar', label: 'Calendar', from: null, to: null, summary,
    }]);
    return `${summary}. Those dates are now blocked for guests.`;
  };

  const removeDayRule = (ruleId) => {
    const rule = dayRules.find((item) => item.id === ruleId);
    const listing = rule ? listingById(rule.listing) : null;
    if (!rule || !canEditDays(listing)) return;
    setDayRules((previous) => previous.filter((item) => item.id !== ruleId));
    recordAudit({
      entityType: 'listing', entityId: listing.id, listingId: listing.id, action: 'day-rule-removed', details: 'Removed a date rule',
    });
    notifyAgentsOfListingChange(listing, [{
      field: 'calendar', label: 'Calendar', from: null, to: null, summary: 'A date rule was removed',
    }]);
  };

  // ——— iCal export (works offline; guests add their stay to a phone calendar) ———
  const guestNameFor = (id) => guestByIdFull(id)?.name || 'Guest';
  const eventsForListing = (listing) => propertyEvents({
    listing,
    reservations,
    maintenanceBlocks,
    guestName: currentRole === 'agent' && listing.agentId !== currentAgent ? () => 'Booked' : guestNameFor,
  });
  const finishDownload = (events, label, calendarName) => {
    if (!events.length) {
      setStatusMessage('There is nothing to add to a calendar yet.');
      return false;
    }
    const ok = downloadICalendar(icsFileName(label), buildICalendar(events, { name: calendarName }));
    setStatusMessage(ok
      ? 'Calendar file downloaded. Open it to add the dates to your phone or computer calendar.'
      : 'Could not start the download in this browser.');
    return ok;
  };
  const downloadICal = (kind, id) => {
    const today = todayISO();
    if (kind === 'my-stays') {
      const events = reservations
        .filter((item) => item.guest === currentGuestClient && ['pending', 'confirmed'].includes(item.status) && item.out >= today)
        .map((item) => guestStayEvent(item, listingById(item.listing)));
      return finishDownload(events, 'my-stays', 'My Clariva stays');
    }
    if (kind === 'reservation') {
      const item = reservations.find((reservation) => reservation.id === id);
      const listing = item ? listingById(item.listing) : null;
      if (!item || !listing || (currentRole === 'client' && item.guest !== currentGuestClient)) {
        setStatusMessage('That booking is not available to add to a calendar.');
        return false;
      }
      const events = currentRole === 'client'
        ? [guestStayEvent(item, listing)]
        : propertyEvents({ listing, reservations: [item], maintenanceBlocks: [], guestName: guestNameFor });
      return finishDownload(events, `${listing.name}-${item.in}`, listing.name);
    }
    if (kind === 'listing') {
      const listing = listingById(id);
      if (!listing) return false;
      return finishDownload(eventsForListing(listing), `${listing.name}-calendar`, `${listing.name} · Clariva`);
    }
    return false;
  };
  const exportCalendar = (subset) => {
    if (currentRole === 'client') return downloadICal('my-stays');
    const events = subset.flatMap((listing) => eventsForListing(listing));
    const label = subset.length === 1 ? `${subset[0].name}-calendar` : 'clariva-calendar';
    return finishDownload(events, label, subset.length === 1 ? `${subset[0].name} · Clariva` : 'Clariva properties');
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
      currency: listingCurrency(src),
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
      cleaningFee: src.cleaningFee || 0,
      minNights: src.minNights || 1,
      cancellationPolicy: src.cancellationPolicy || 'flexible',
      instantBook: Boolean(src.instantBook),
      partnerOpen: Boolean(src.partnerOpen),
      partnerMaxMarkup: Number.isInteger(src.partnerMaxMarkup) ? src.partnerMaxMarkup : 20,
    } : {
      id: `L${Date.now().toString(36)}`,
      name: '',
      type: '',
      rate: NEW_LISTING_RATE,
      currency: NEW_LISTING_CURRENCY,
      occ: '0%',
      photos: [],
      amenities: [],
      guestGuide: { checkIn: '', checkOut: '', wifiName: '', wifiPassword: '', instructions: '', houseRules: '', localTips: '' },
      ownerId: currentRole === 'owner' ? currentOwner : null,
      ownerName: '',
      agentId: currentRole === 'agent' ? currentAgent : '',
      ...(currentRole === 'agent' ? newListingDefaults(agentSettings, currentAgent) : {}),
      ...(currentRole === 'owner' ? newListingDefaults(agentSettings, currentOwner) : {}),
    };
    setEditDraft(draft);
    setEditGalleryIndex(0);
    setDrawerStack((stack) => [...stack, { type: 'listing-edit', id: draft.id }]);
  };

  const setEditCoverPhoto = () => {
    if (!editDraft || editDraft.photos.length < 2) return;
    const safeIndex = ((editGalleryIndex % editDraft.photos.length) + editDraft.photos.length) % editDraft.photos.length;
    if (safeIndex === 0) return;
    setEditDraft((draft) => {
      if (!draft || draft.photos.length < 2) return draft;
      const idx = ((safeIndex % draft.photos.length) + draft.photos.length) % draft.photos.length;
      const chosen = draft.photos[idx];
      const rest = draft.photos.filter((_, i) => i !== idx);
      return { ...draft, photos: [chosen, ...rest] };
    });
    setEditGalleryIndex(0);
    setStatusMessage('Cover photo updated.');
  };

  const renderEditGallery = () => {
    if (!editDraft) return null;
    const realPhotos = editDraft.photos || [];
    const photos = realPhotos.length ? realPhotos : [{ type: 'placeholder', label: 'No photos yet' }];
    const safeIndex = ((editGalleryIndex % photos.length) + photos.length) % photos.length;
    const photo = photos[safeIndex];
    const usedBytes = estimateListingPhotosBytes(realPhotos);
    const usedPct = Math.min(100, Math.round((usedBytes / MAX_LISTING_PHOTOS_TOTAL_BYTES) * 100));
    const meterTone = usedPct >= 92 ? 'is-danger' : usedPct >= 75 ? 'is-warning' : '';
    const formatKB = (bytes) => `${Math.max(0, Math.round(bytes / 1024))} KB`;
    const slide = photo.type === 'image' ? <img src={photo.src} alt={editDraft.name} className="gallery-img" /> : <div className="gallery-placeholder" style={{ background: `linear-gradient(135deg, ${PHOTO_TINTS[safeIndex % PHOTO_TINTS.length]}, var(--paper))` }}><Icon name="home2" /><span>{photo.label || 'Photo'}</span></div>;

    return (
      <div className="drawer-section">
        <div className="gallery-head-row">
          <div className="drawer-label" style={{ margin: 0 }}>Photos</div>
          <span className="drawer-hint">{realPhotos.length ? `${realPhotos.length} uploaded` : 'Upload one or multiple photos'}</span>
        </div>
        <div className="gallery-frame">
          {slide}
          {realPhotos.length > 0 && safeIndex === 0 && <span className="gallery-cover-badge">Cover</span>}
          {photos.length > 1 && (
            <>
              <button className="gallery-arrow left" type="button" aria-label="Previous photo" onClick={() => setEditGalleryIndex((idx) => idx - 1)}>‹</button>
              <button className="gallery-arrow right" type="button" aria-label="Next photo" onClick={() => setEditGalleryIndex((idx) => idx + 1)}>›</button>
            </>
          )}
          <div className="gallery-count">{safeIndex + 1} / {photos.length}</div>
        </div>
        <div className="gallery-actions-row">
          <input id="edit-photo-upload" type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={handleEditPhotoUpload} />
          <button className="btn btn-ghost" style={{ flex: 1, justifyContent: 'center' }} type="button" onClick={() => document.getElementById('edit-photo-upload')?.click()}>+ Add photos</button>
          {realPhotos.length > 1 && safeIndex !== 0 && (
            <button className="btn btn-ghost" type="button" onClick={setEditCoverPhoto}>Set as cover</button>
          )}
          {realPhotos.length > 0 && (
            <button className="btn btn-ghost" type="button" onClick={removeEditPhoto}>Remove</button>
          )}
        </div>
        <div className="photo-capacity" aria-label={`Photo storage used: ${usedPct}%`}>
          <div className="photo-capacity-track">
            <div className={`photo-capacity-fill ${meterTone}`} style={{ width: `${usedPct}%` }} />
          </div>
          <div className="photo-capacity-meta">
            <span>{formatKB(usedBytes)} / {formatKB(MAX_LISTING_PHOTOS_TOTAL_BYTES)} used</span>
            <span>{usedPct}%</span>
          </div>
        </div>
      </div>
    );
  };

  const handleEditPhotoUpload = async (evt) => {
    const files = Array.from(evt.target.files || []);
    evt.target.value = '';
    if (!files.length) return;
    let working = Array.isArray(editDraft?.photos) ? [...editDraft.photos] : [];
    const startCount = working.length;
    let added = 0;
    let skippedLimit = 0;
    let lastError = '';
    for (const file of files) {
      try {
        const { dataUrl } = await optimizeImage(file, {
          maxDimension: 800,
          quality: 0.7,
          maxDataUrlLength: MAX_LISTING_PHOTO_DATA_URL_LENGTH,
        });
        const candidate = [...working, { type: 'image', src: dataUrl }];
        if (estimateListingPhotosBytes(candidate) > MAX_LISTING_PHOTOS_TOTAL_BYTES) {
          skippedLimit += 1;
          continue;
        }
        working = candidate;
        added += 1;
      } catch (error) {
        lastError = error.message || 'One photo could not be processed.';
      }
    }
    if (added > 0) {
      setEditDraft((draft) => (draft ? { ...draft, photos: working } : draft));
      setEditGalleryIndex(startCount);
    }
    if (skippedLimit > 0) {
      setStatusMessage(added > 0
        ? `Added ${added} photo${added === 1 ? '' : 's'}. ${skippedLimit} skipped because the listing photo size limit was reached.`
        : 'This listing has reached the database photo size limit. Remove a photo before adding another.');
    } else if (lastError) {
      setStatusMessage(lastError);
    } else if (added > 1) {
      setStatusMessage(`Added ${added} photos.`);
    }
  };

  const removeEditPhoto = () => {
    if (!editDraft || !editDraft.photos.length) return;
    const safeIndex = ((editGalleryIndex % editDraft.photos.length) + editDraft.photos.length) % editDraft.photos.length;
    setEditDraft((draft) => {
      if (!draft) return draft;
      const nextPhotos = draft.photos.filter((_, idx) => idx !== safeIndex);
      return { ...draft, photos: nextPhotos };
    });
    setEditGalleryIndex(Math.max(0, safeIndex - 1));
  };

  const saveListingEditor = async () => {
    if (!editDraft) return;
    const name = document.getElementById('edit-name')?.value?.trim();
    if (!name) {
      setStatusMessage('Please enter a name for the listing.');
      document.getElementById('edit-name')?.focus();
      return;
    }
    const hasBookings = reservations.some((item) => item.listing === editDraft.id);
    const savedListing = listingById(editDraft.id);
    const pickedCurrency = document.getElementById('edit-currency')?.value;
    const currency = hasBookings && savedListing
      ? listingCurrency(savedListing)
      : (isCurrency(pickedCurrency) ? pickedCurrency : currencyOf(editDraft.currency));
    const rateInput = document.getElementById('edit-rate');
    const rate = Number(rateInput?.value);
    const rateProblem = checkAmount(rateInput?.value, currency, { label: 'nightly rate' });
    if (rateProblem) {
      setStatusMessage(rateProblem);
      rateInput?.focus();
      return;
    }

    const settings = readBookingSettings({
      cleaningFee: document.getElementById('edit-cleaning-fee')?.value,
      minNights: document.getElementById('edit-min-nights')?.value,
      cancellationPolicy: document.getElementById('edit-cancellation')?.value,
      instantBook: document.getElementById('edit-instant-book')?.checked,
      currency,
    });
    if (settings.error) {
      setStatusMessage(settings.error);
      return;
    }
    const partner = currentRole === 'owner'
      ? readPartnerSettings({
        partnerOpen: document.getElementById('edit-partner-open')?.checked,
        partnerMaxMarkup: document.getElementById('edit-partner-max')?.value,
      })
      : { value: {} };
    if (partner.error) {
      setStatusMessage(partner.error);
      return;
    }

    let nextDraft = {
      ...editDraft,
      ...settings.value,
      ...partner.value,
      name,
      type: document.getElementById('edit-type')?.value?.trim() || 'Property',
      rate,
      currency,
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
      if (estimateListingPhotosBytes(nextDraft.photos) > MAX_LISTING_PHOTOS_TOTAL_BYTES) {
        setStatusMessage('These listing photos are too large to save in Firestore. Remove a photo and try again.');
        return;
      }
      const hasUnsafePhoto = (nextDraft.photos || []).some((photo) => (
        photo?.type === 'image' && typeof photo.src === 'string' && photo.src.startsWith('data:') && !isSafeImageDataUrl(photo.src)
      ));
      if (hasUnsafePhoto) {
        setStatusMessage('Only JPG, PNG, and WebP photos can be saved.');
        return;
      }
    }

    const existing = listings.find((l) => l.id === nextDraft.id);
    if (existing) {
      const merged = { ...existing, ...nextDraft };
      setListings((prev) => prev.map((l) => (l.id === nextDraft.id ? merged : l)));
      const changes = diffListing(existing, merged);
      if (changes.length) {
        recordAudit({
          entityType: 'listing', entityId: merged.id, listingId: merged.id, action: 'listing-updated', details: summarizeChanges(changes),
        });
        notifyAgentsOfListingChange(merged, changes);
      }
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

  const requestDeleteListing = (listingId) => {
    const target = listings.find((item) => item.id === listingId);
    if (!target) return;
    const canManage = (currentRole === 'owner' && target.ownerId === currentOwner)
      || (currentRole === 'agent' && target.agentId === currentAgent);
    if (!canManage) {
      setStatusMessage('You can only delete listings you manage.');
      return;
    }
    setDeleteConfirmTarget(target);
  };

  const confirmDeleteListing = async () => {
    const target = deleteConfirmTarget;
    if (!target || deletingListing) return;
    const canManage = (currentRole === 'owner' && target.ownerId === currentOwner)
      || (currentRole === 'agent' && target.agentId === currentAgent);
    if (!canManage) {
      setDeleteConfirmTarget(null);
      setStatusMessage('You can only delete listings you manage.');
      return;
    }
    setDeletingListing(true);
    try {
      const remainingListings = listings.filter((item) => item.id !== target.id);
      const actorName = currentRole === 'owner'
        ? (ownerByIdFull(currentOwner)?.name || 'The owner')
        : (agentByIdFull(currentAgent)?.name || 'The agent');
      const createdAt = new Date().toISOString();
      const ownSubagentIds = new Set(
        currentRole === 'owner'
          ? (subagents || []).filter((item) => item.linkedOwnerId === target.ownerId).map((item) => item.id)
          : [],
      );
      const linkedAgents = agentsToNotify({ listing: target, links: agentLinks, listings });
      const targetAgentIds = [...new Set([
        ...linkedAgents,
        ...(target.agentId ? [target.agentId] : []),
      ])].filter((agentId) => (
        agentId
        && !ownSubagentIds.has(agentId)
        && !(currentRole === 'agent' && agentId === currentAgent)
      ));

      setListings((prev) => prev.filter((item) => item.id !== target.id));
      setBookmarks((prev) => prev.filter((id) => id !== target.id));

      recordAudit({
        entityType: 'listing',
        entityId: target.id,
        listingId: target.id,
        action: 'listing-deleted',
        details: `${actorName} permanently deleted ${target.name}`,
      });

      if (targetAgentIds.length) {
        notify({
          category: 'calendar',
          title: `${target.name} was permanently deleted`,
          body: `${actorName} removed ${target.name} from the portfolio, agent catalogue, and Explore Stays.`,
          recipients: targetAgentIds.map((agentId) => ({ role: 'agent', id: agentId, view: 'agent-notices' })),
        });
        setNotices((prev) => [
          ...prev,
          ...targetAgentIds.map((agentId) => ({
            id: nextNoticeId(),
            ownerId: target.ownerId || null,
            agentId,
            date: createdAt.slice(0, 10),
            createdAt,
            text: `${actorName} permanently deleted ${target.name}. It has been removed from your catalogue and Explore Stays.`,
            requestType: 'general',
            listingId: target.id,
            fromRole: 'system',
            kind: 'listing-change',
            status: 'seen',
            readByAgent: false,
            urgent: false,
            replies: [],
            changes: [{
              field: 'listing',
              label: 'Listing deleted',
              summary: `${actorName} permanently deleted ${target.name}`,
            }],
          })),
        ]);
      }

      // Refresh any active published shared catalogue snapshot so the deleted listing disappears from shared links too.
      if (cloudWorkspaceEnabled && authSession?.user?.uid) {
        const profileId = currentRole === 'owner' ? currentOwner : currentAgent;
        const sharerProfile = currentRole === 'owner' ? ownerByIdFull(profileId) : agentByIdFull(profileId);
        const activeShares = catalogueShares.filter(
          (share) => share.creatorRole === currentRole && share.profileId === profileId && share.token,
        );
        if (activeShares.length) {
          const snapshot = buildShareSnapshot({
            creatorUid: authSession.user.uid,
            creatorRole: currentRole,
            profileId,
            listings: remainingListings,
            sharerProfile,
          });
          await Promise.allSettled(
            activeShares.map((share) => createSharedCatalogue({ token: share.token, ...snapshot })),
          );
        }
      }

      setEditDraft(null);
      setDrawerStack([]);
      setDeleteConfirmTarget(null);
      setStatusMessage(`${target.name} has been permanently deleted.`);
    } finally {
      setDeletingListing(false);
    }
  };

  // ——— Notices (owner ↔ agent) and auto updates ———
  const nextNoticeId = () => `N${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const sendOwnerNotice = (eventOrPayload) => {
    let target = 'all';
    let text = '';
    let requestType = 'general';
    let listingId = null;
    let urgent = false;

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
      urgent = Boolean(eventOrPayload.urgent);
    }

    if (!text) {
      setStatusMessage('Write a short note before sending.');
      return false;
    }
    if (text.length > 2000) {
      setStatusMessage('Notes must be 2,000 characters or fewer.');
      return false;
    }

    const createdAt = new Date().toISOString();
    const baseNotice = {
      ownerId: currentOwner,
      date: createdAt.slice(0, 10),
      createdAt,
      text,
      requestType,
      listingId,
      fromRole: 'owner',
      kind: 'note',
      status: 'open',
      readByAgent: false,
      urgent,
      replies: [],
    };
    if (cloudWorkspaceEnabled && target === 'all') {
      const connected = connectedAgentIds(currentOwner, { links: agentLinks, listings });
      if (connected.length === 0) {
        setStatusMessage('Connect with an agent before sending a notice to everyone.');
        return false;
      }
      setNotices((prev) => [
        ...prev,
        ...connected.map((agentId) => ({ ...baseNotice, id: nextNoticeId(), agentId })),
      ]);
    } else {
      setNotices((prev) => [
        ...prev,
        { ...baseNotice, id: nextNoticeId(), agentId: target },
      ]);
    }

    setStatusMessage(target === 'all' ? 'Notice sent to all agents.' : 'Notice sent to your agent.');
    return true;
  };

  const updateNotice = (id, patch) => setNotices((prev) => prev.map((notice) => (notice.id === id ? { ...notice, ...patch } : notice)));

  const markNoticesRead = (ids) => {
    const set = new Set(ids);
    setNotices((prev) => prev.map((notice) => (set.has(notice.id)
      ? { ...notice, readByAgent: true, status: notice.status === 'open' && notice.kind !== 'listing-change' ? 'seen' : notice.status }
      : notice)));
  };

  const replyNotice = (id, text) => {
    const body = String(text || '').trim().slice(0, 1000);
    if (!body) return;
    const fromRole = currentRole === 'agent' ? 'agent' : 'owner';
    const reply = {
      id: `R${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      fromRole,
      fromId: fromRole === 'agent' ? currentAgent : currentOwner,
      text: body,
      at: new Date().toISOString(),
    };
    setNotices((prev) => prev.map((notice) => {
      if (notice.id !== id) return notice;
      const replies = [...(notice.replies || []), reply];
      if (fromRole === 'agent') {
        return { ...notice, replies, readByAgent: true, status: notice.status === 'open' ? 'seen' : notice.status };
      }
      return { ...notice, replies, readByAgent: false, status: notice.status === 'done' ? 'open' : notice.status };
    }));
  };

  /**
   * Auto jobs: when an owner changes a listing, every agent connected to that owner (and the
   * managing agent) gets an automatic notice that says exactly what changed.
   */
  const notifyAgentsOfListingChange = (listing, changes) => {
    if (currentRole !== 'owner' || !listing?.ownerId || !changes.length) return;
    const ownSubagentIds = new Set((subagents || []).filter((item) => item.linkedOwnerId === listing.ownerId).map((item) => item.id));
    const targets = agentsToNotify({ listing, links: agentLinks, listings }).filter((agentId) => !ownSubagentIds.has(agentId));
    if (!targets.length) return;
    const ownerName = ownerByIdFull(listing.ownerId)?.name || 'The owner';
    const createdAt = new Date().toISOString();
    notify({
      category: 'calendar',
      title: `${listing.name} was updated`,
      body: changes[0]?.summary || `${ownerName} changed this property`,
      recipients: targets.map((agentId) => ({ role: 'agent', id: agentId, view: 'agent-notices' })),
    });
    setNotices((prev) => [
      ...prev,
      ...targets.map((agentId) => ({
        id: nextNoticeId(),
        ownerId: listing.ownerId,
        agentId,
        date: createdAt.slice(0, 10),
        createdAt,
        text: `${ownerName} updated ${listing.name}.`,
        requestType: 'general',
        listingId: listing.id,
        fromRole: 'system',
        kind: 'listing-change',
        status: 'seen',
        readByAgent: false,
        urgent: false,
        replies: [],
        changes,
      })),
    ]);
  };

  // ——— Agent directory: manage requests ———
  const ensureOwnSubagent = () => {
    const ownerId = (cloudWorkspaceEnabled && signedInRoleForSave === 'owner' && signedInOwnerProfileId)
      ? signedInOwnerProfileId
      : currentOwner;
    const existing = resolveOwnerSubagent(subagents, ownerId);
    if (existing) return existing;
    const nowIso = new Date().toISOString();
    const record = {
      id: `SA-${ownerId}-${Date.now().toString(36)}`,
      name: ownerByIdFull(ownerId)?.name || 'My sub-agent',
      role: 'Sub-agent',
      isSubagent: true,
      linkedOwnerId: ownerId,
      email: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setSubagents((prev) => [...(prev || []), record]);
    return record;
  };

  const requestAgentManagement = ({ agentId, listingIds, message }) => {
    if (currentRole !== 'owner') return false;
    const agent = agentByIdFull(agentId);
    const ids = (listingIds || []).filter((id) => ownerListings.some((listing) => listing.id === id));
    if (!agent || !ids.length) {
      setStatusMessage('Choose an agent and at least one of your properties.');
      return false;
    }
    if (cloudWorkspaceEnabled) {
      // Signed in, the server checks you own the properties and the agent exists, then creates the request.
      return requestAgentManagementCloud({ agentId, listingIds: ids, message })
        .then(() => {
          setStatusMessage(`Request sent to ${agent.name}. You will see their answer under Your requests.`);
          return true;
        })
        .catch((error) => {
          setStatusMessage(error.message || 'The request could not be sent. Try again.');
          return false;
        });
    }
    setAgentLinks((prev) => [...prev, buildLinkRequest({ ownerId: currentOwner, agentId, listingIds: ids, message })]);
    notify({
      category: 'team',
      title: 'New management request',
      body: `${ownerByIdFull(currentOwner)?.name || 'An owner'} asked you to manage ${ids.length} ${ids.length === 1 ? 'property' : 'properties'}`,
      recipients: [{ role: 'agent', id: agentId, view: 'agent-owner-hub' }],
    });
    setStatusMessage(`Request sent to ${agent.name}. You will see their answer under Your requests.`);
    return true;
  };

  const cancelAgentLink = (linkId) => {
    if (cloudWorkspaceEnabled) {
      return cancelAgentLinkCloud(linkId)
        .then(() => setStatusMessage('Request cancelled.'))
        .catch((error) => setStatusMessage(error.message || 'The request could not be cancelled.'));
    }
    setAgentLinks((prev) => prev.map((link) => (
      link.id === linkId && link.ownerId === currentOwner && link.status === 'pending'
        ? { ...link, status: 'ended', respondedAt: new Date().toISOString() }
        : link
    )));
    setStatusMessage('Request cancelled.');
  };

  const assignToOwnSubagent = (listingIds) => {
    const ids = (listingIds || []).filter((id) => ownerListings.some((listing) => listing.id === id));
    if (!ids.length) {
      setStatusMessage('Choose at least one of your properties.');
      return false;
    }
    const subagent = ensureOwnSubagent();
    setListings((prev) => prev.map((listing) => (ids.includes(listing.id) && listing.ownerId === currentOwner ? { ...listing, agentId: subagent.id } : listing)));
    const overlapping = (link) => link.ownerId === currentOwner && link.status === 'pending' && link.listingIds.some((id) => ids.includes(id));
    if (cloudWorkspaceEnabled) {
      agentLinks.filter(overlapping).forEach((link) => cancelAgentLinkCloud(link.id).catch(() => {}));
    } else {
      setAgentLinks((prev) => prev.map((link) => (
        overlapping(link) ? { ...link, status: 'ended', respondedAt: new Date().toISOString() } : link
      )));
    }
    ids.forEach((id) => recordAudit({
      entityType: 'listing', entityId: id, listingId: id, action: 'agent-assigned', details: `${subagent.name} (sub-agent) now manages this listing`,
    }));
    setStatusMessage(`Your sub-agent now manages ${ids.length} ${ids.length === 1 ? 'property' : 'properties'}. Use “Operate as Subagent” to run them.`);
    return true;
  };

  const respondToAgentLink = (linkId, accept) => {
    const link = agentLinks.find((item) => item.id === linkId);
    if (!link || link.agentId !== currentAgent || link.status !== 'pending') return false;
    const respondedAt = new Date().toISOString();
    const ownerName = ownerByIdFull(link.ownerId)?.name || 'the owner';
    if (cloudWorkspaceEnabled) {
      // Signed in, the server records the answer and, on accept, hands the owner's listings to this agent.
      return respondToAgentLinkCloud(linkId, accept)
        .then(() => {
          if (accept) {
            link.listingIds.forEach((id) => recordAudit({
              entityType: 'listing', entityId: id, listingId: id, action: 'agent-assigned', details: `${agentByIdFull(link.agentId)?.name || 'An agent'} now manages this listing`,
            }));
          }
          setStatusMessage(accept
            ? `You now manage ${link.listingIds.map((id) => listingById(id)?.name || id).join(', ')} for ${ownerName}.`
            : `Request from ${ownerName} declined.`);
          return true;
        })
        .catch((error) => {
          setStatusMessage(error.message || 'Your answer could not be saved. Try again.');
          return false;
        });
    }
    if (accept) {
      setListings((prev) => prev.map((listing) => (
        link.listingIds.includes(listing.id) && listing.ownerId === link.ownerId ? { ...listing, agentId: link.agentId } : listing
      )));
      link.listingIds.forEach((id) => recordAudit({
        entityType: 'listing', entityId: id, listingId: id, action: 'agent-assigned', details: `${agentByIdFull(link.agentId)?.name || 'An agent'} now manages this listing`,
      }));
    }
    setAgentLinks((prev) => prev.map((item) => {
      if (item.id === linkId) return { ...item, status: accept ? 'active' : 'declined', respondedAt };
      const overlaps = accept && item.status === 'pending' && item.ownerId === link.ownerId && item.listingIds.some((id) => link.listingIds.includes(id));
      return overlaps ? { ...item, status: 'ended', respondedAt } : item;
    }));
    notify({
      category: 'team',
      title: accept ? 'Agent accepted your request' : 'Agent declined your request',
      body: `${agentByIdFull(link.agentId)?.name || 'The agent'} · ${link.listingIds.map((id) => listingById(id)?.name || id).join(', ')}`,
      recipients: [{ role: 'owner', id: link.ownerId, view: 'owner-agent-hub' }],
    });
    setStatusMessage(accept
      ? `You now manage ${link.listingIds.map((id) => listingById(id)?.name || id).join(', ')} for ${ownerName}.`
      : `Request from ${ownerName} declined.`);
    return true;
  };

  // ——— Hold requests: an agent asks the owner to hold dates ———
  const openHoldRequest = (listingId) => {
    setBookingError('');
    setDrawerStack((stack) => [...stack, { type: 'hold-request', id: listingId }]);
  };

  const submitHoldRequest = (event, listingId) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const checkIn = String(formData.get('check-in') || '');
    const checkOut = String(formData.get('check-out') || '');
    const note = String(formData.get('hold-note') || '').trim();
    const listing = listingById(listingId);
    if (!listing || currentRole !== 'agent' || listing.agentId !== currentAgent || !listing.ownerId) {
      setBookingError('You can only request holds on owner properties you manage.');
      return null;
    }
    if (!checkIn || !checkOut || checkIn >= checkOut || checkIn < todayISO()) {
      setBookingError('Choose valid future check-in and check-out dates.');
      return null;
    }
    if (note.length > 500) {
      setBookingError('Notes must be 500 characters or fewer.');
      return null;
    }
    const conflict = findDateConflict({
      listingId, in: checkIn, out: checkOut, reservations: calendarReservations, holds: holdRequests,
    });
    if (conflict) {
      setBookingError(conflict.kind === 'hold'
        ? 'A hold request for those dates is already waiting for the owner.'
        : 'Those dates overlap an existing booking or blocked period. Choose another date range.');
      return null;
    }
    const hold = buildHoldRequest({ listing, agentId: currentAgent, in: checkIn, out: checkOut, note });
    setHoldRequests((prev) => [...prev, hold]);
    notify({
      category: 'calendar',
      title: 'Hold requested',
      body: `${listing.name} · ${fmtDate(checkIn)} to ${fmtDate(checkOut)}`,
      recipients: [{ role: 'owner', id: listing.ownerId, view: 'owner-holds' }],
    });
    recordAudit({
      entityType: 'listing', entityId: listing.id, listingId: listing.id, action: 'hold-requested',
      details: `Hold requested for ${fmtDate(checkIn)} to ${fmtDate(checkOut)}`,
    });
    setBookingError('');
    setDrawerStack((stack) => stack.slice(0, -1));
    setStatusMessage(`Hold request sent to ${ownerByIdFull(listing.ownerId)?.name || 'the owner'}. Nothing is blocked until they approve.`);
    return hold;
  };

  const cancelHoldRequest = (holdId) => {
    setHoldRequests((prev) => prev.map((hold) => (
      hold.id === holdId && hold.agentId === currentAgent && hold.status === 'pending'
        ? { ...hold, status: 'cancelled', respondedAt: new Date().toISOString() }
        : hold
    )));
  };

  const respondToHold = async (holdId, approve, responseNote = '') => {
    const hold = holdRequests.find((item) => item.id === holdId);
    if (!hold || hold.ownerId !== currentOwner || hold.status !== 'pending') return false;
    const listing = listingById(hold.listingId);
    if (!listing) return false;
    const respondedAt = new Date().toISOString();
    let reservationId = null;
    if (approve) {
      const conflict = findDateConflict({
        listingId: hold.listingId, in: hold.in, out: hold.out, reservations: calendarReservations, holds: [],
      });
      if (conflict) {
        setStatusMessage('Those dates are no longer free, so the hold could not be approved. Decline it or ask the agent for new dates.');
        return false;
      }
      try {
        const created = await createReservation({
          guest: 'offline',
          offlineGuestName: `Held for ${agentByIdFull(hold.agentId)?.name || 'agent'}`,
          offlineBooking: true,
          bookedByRole: 'owner',
          bookedById: currentOwner,
          listing: hold.listingId,
          in: hold.in,
          out: hold.out,
          channel: 'Offline',
          currency: listingCurrency(listing),
          status: 'confirmed',
          dateReserved: true,
          paid: 0,
          paidStatus: 'Offline',
          request: hold.note || 'Hold approved by owner',
          guestCount: 1,
          tasks: [],
        });
        reservationId = created?.id || null;
        recordAudit({
          entityType: 'reservation', entityId: created?.id, listingId: hold.listingId, action: 'offline-reservation-created',
          details: `Hold approved for ${fmtDate(hold.in)} to ${fmtDate(hold.out)}`,
        });
      } catch (error) {
        setStatusMessage(error.message || 'Could not approve the hold.');
        return false;
      }
    }
    setHoldRequests((prev) => prev.map((item) => (
      item.id === holdId
        ? { ...item, status: approve ? 'approved' : 'declined', respondedAt, responseNote: String(responseNote || '').trim().slice(0, 500), reservationId }
        : item
    )));
    const createdAt = respondedAt;
    setNotices((prev) => [...prev, {
      id: nextNoticeId(),
      ownerId: currentOwner,
      agentId: hold.agentId,
      date: createdAt.slice(0, 10),
      createdAt,
      text: `Hold ${approve ? 'approved' : 'declined'} for ${listing.name} (${fmtDate(hold.in)} to ${fmtDate(hold.out)})${responseNote ? `: ${String(responseNote).trim()}` : '.'}`,
      requestType: 'block_dates',
      listingId: listing.id,
      fromRole: 'owner',
      kind: 'hold-update',
      status: 'open',
      readByAgent: false,
      urgent: false,
      replies: [],
    }]);
    notify({
      category: 'calendar',
      title: approve ? 'Hold approved' : 'Hold declined',
      body: `${listing.name} · ${fmtDate(hold.in)} to ${fmtDate(hold.out)}`,
      recipients: [{ role: 'agent', id: hold.agentId, view: 'agent-notices' }],
    });
    setStatusMessage(approve ? `Hold approved. ${fmtDate(hold.in)} to ${fmtDate(hold.out)} is now blocked.` : 'Hold declined. The agent has been told.');
    return true;
  };
  const currentStaffMember = {
    ...(fieldStaffByIdFull(currentStaff) || {}),
    ...(authSession?.profile?.role === 'field' ? authSession.profile : {}),
    id: currentStaff,
    ...(authSession?.profile?.role === 'field' ? { uid: authSession.user.uid } : {}),
  };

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

  // Field staff only see the homes they actually work at: jobs, owner tasks or messages assigned to them.
  const fieldListings = useMemo(() => {
    const ids = new Set(fieldTasks.map((task) => task.listingId));
    ownerTasks
      .filter((task) => task.listingId && (task.assigneeId === currentStaff || (currentStaffMember?.uid && task.assigneeUid === currentStaffMember.uid)))
      .forEach((task) => ids.add(task.listingId));
    fieldMessagesForStaff.forEach((message) => { if (message.listingId && message.toStaffId === currentStaff) ids.add(message.listingId); });
    fieldLinks
      .filter((link) => link.staffId === currentStaff)
      .forEach((link) => listingsForLink(link, listings).forEach((listing) => ids.add(listing.id)));
    return listings.filter((listing) => ids.has(listing.id));
  }, [currentStaff, currentStaffMember, fieldLinks, fieldMessagesForStaff, fieldTasks, listings, ownerTasks]);

  const assignTask = (reservationId, taskIndex, staffId) => {
    const staff = fieldStaffLookup(staffId);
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
      notify({
        category: 'tasks',
        title: 'New job assigned',
        body: `${task.t}${listing ? ` · ${listing.name}` : ''}`,
        recipients: [{ role: 'field', id: staffId, view: 'field-today' }],
      });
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
    const staff = fieldStaffLookup(currentStaff);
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
    const staff = fieldStaffLookup(currentStaff);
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

  const sendOwnerOnsiteChatMessage = async ({ listingId, fieldId, threadId, text }) => {
    const body = String(text || '').trim();
    if (!body) {
      setStatusMessage('Write a message before sending.');
      return false;
    }
    const listing = listings.find((item) => item.id === listingId);
    const field = taskAssignees.find((person) => person.id === fieldId);
    const existingThread = ownerOnsiteThreads.find((thread) => thread.id === threadId)
      || ownerOnsiteThreads.find((thread) => (
        thread.listingId === listingId
        && thread.fieldId === fieldId
        && (currentRole !== 'owner' || thread.ownerId === currentOwner)
      ));
    if (currentRole === 'owner' && (!listing || listing.ownerId !== currentOwner || !field)) {
      setStatusMessage('Choose one of your properties and a valid on-site contact.');
      return false;
    }
    if (currentRole === 'field' && (!existingThread || existingThread.fieldId !== currentStaff)) {
      setStatusMessage('Open an owner conversation before replying.');
      return false;
    }
    if (currentRole === 'owner' && existingThread && (
      existingThread.ownerId !== currentOwner
      || existingThread.listingId !== listingId
      || existingThread.fieldId !== fieldId
    )) {
      setStatusMessage('That conversation belongs to another property or owner.');
      return false;
    }
    if (!['owner', 'field'].includes(currentRole)) {
      setStatusMessage('Only owners and on-site staff can use this chat.');
      return false;
    }

    const ownerId = existingThread?.ownerId || currentOwner;
    const selectedField = currentRole === 'field'
      ? {
        id: existingThread.fieldId,
        uid: existingThread.fieldUid,
        name: existingThread.fieldName,
      }
      : field;
    const owner = ownerByIdFull(ownerId);
    const fieldUid = selectedField?.uid
      || (cloudOnsiteChatEnabled ? '' : `demo-field-${selectedField?.id || fieldId}`);
    const ownerUid = existingThread?.ownerUid
      || (cloudOnsiteChatEnabled ? authSession?.user?.uid : `demo-owner-${ownerId}`);
    if (!fieldUid || !ownerUid) {
      setStatusMessage('That on-site contact is not linked to an account yet.');
      return false;
    }
    const resolvedListingId = existingThread?.listingId || listingId;
    const resolvedListing = listings.find((item) => item.id === resolvedListingId);
    const resolvedFieldId = selectedField?.id || fieldId;
    const resolvedFieldName = selectedField?.name || existingThread?.fieldName || 'On-site staff';
    const resolvedOwnerName = owner?.name || existingThread?.ownerName || 'Owner';
    const resolvedThreadId = existingThread?.id
      || `${encodeURIComponent(resolvedListingId)}__${encodeURIComponent(ownerUid)}__${encodeURIComponent(fieldUid)}`;
    const senderRole = currentRole;
    const senderUid = senderRole === 'owner'
      ? ownerUid
      : cloudOnsiteChatEnabled
        ? authSession?.user?.uid
        : `demo-field-${currentStaff}`;
    const senderId = senderRole === 'owner' ? ownerId : currentStaff;
    const senderName = senderRole === 'owner' ? resolvedOwnerName : currentStaffMember?.name || 'On-site staff';

    try {
      if (cloudOnsiteChatEnabled) {
        await sendCloudOwnerOnsiteMessage({
          threadId: resolvedThreadId,
          senderRole,
          senderUid,
          senderId,
          senderName,
          ownerUid,
          ownerId,
          ownerName: resolvedOwnerName,
          fieldUid,
          fieldId: resolvedFieldId,
          fieldName: resolvedFieldName,
          listingId: resolvedListingId,
          listingName: resolvedListing?.name || existingThread?.listingName || resolvedListingId,
          text: body,
        });
      } else {
        const createdAt = new Date().toISOString();
        const newMessage = {
          id: `${senderUid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          senderRole,
          senderUid,
          senderId,
          senderName,
          text: body,
          createdAt,
        };
        setOwnerOnsiteThreads((previous) => {
          const current = previous.find((thread) => thread.id === resolvedThreadId);
          const next = current
            ? {
              ...current,
              messages: [...current.messages, newMessage],
              unreadOwner: senderRole === 'owner' ? 0 : (current.unreadOwner || 0) + 1,
              unreadField: senderRole === 'field' ? 0 : (current.unreadField || 0) + 1,
              updatedAt: createdAt,
            }
            : {
              id: resolvedThreadId,
              ownerUid,
              ownerId,
              ownerName: resolvedOwnerName,
              fieldUid,
              fieldId: resolvedFieldId,
              fieldName: resolvedFieldName,
              listingId: resolvedListingId,
              listingName: resolvedListing?.name || resolvedListingId,
              messages: [newMessage],
              unreadOwner: 0,
              unreadField: 1,
              createdAt,
              updatedAt: createdAt,
            };
          return [next, ...previous.filter((thread) => thread.id !== resolvedThreadId)];
        });
      }
      setStatusMessage('Message sent. Replies will appear in this property conversation.');
      return true;
    } catch (error) {
      console.error('Owner/on-site message could not be sent', error);
      setOwnerOnsiteSyncError(error.message || 'Message could not be sent.');
      setStatusMessage(`Message could not be sent: ${error.message}`);
      return false;
    }
  };

  const dispatchFieldMessage = ({ toStaffId, listingId, text, fromRole, fromId, fromName }) => {
    const body = String(text || '').trim();
    if (!body) {
      setStatusMessage('Write a message before sending.');
      return false;
    }
    const agent = agentById(currentAgent);
    const staff = toStaffId && toStaffId !== 'all' ? fieldStaffLookup(toStaffId) : null;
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

  const taskId = () => `ot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const addOwnerTask = async ({ title, listingId, assigneeId, dueDate }) => {
    const listing = listingId ? listingById(listingId) : null;
    const assignee = taskAssignees.find((person) => person.id === assigneeId);
    const task = {
      id: taskId(),
      ownerId: currentOwner,
      ownerUid: cloudTaskSyncEnabled ? authSession.user.uid : null,
      title,
      listingId: listingId || null,
      listingName: listing?.name || null,
      assigneeId: assigneeId || null,
      assigneeUid: assignee?.uid || null,
      assigneeName: assignee?.name || null,
      dueDate: dueDate || null,
      status: 'open',
      done: false,
      createdAt: new Date().toISOString(),
    };
    try {
      if (cloudTaskSyncEnabled) {
        await saveOwnerTask(task);
        if (task.assigneeUid) {
          try {
            await createTaskNotification({
              taskId: task.id,
              recipientUid: task.assigneeUid,
              title: 'New task assigned',
              body: `${task.title}${task.listingName ? ` · ${task.listingName}` : ''}`,
            });
          } catch (error) {
            console.error('Task was saved but the assignee notification failed', error);
            setStatusMessage(`Task saved, but the assignee notification failed: ${error.message}`);
            return task;
          }
        }
      } else {
        setOwnerTasks((prev) => [task, ...prev]);
        if (task.assigneeId) {
          setTaskNotifications((previous) => [{
            id: `local-notification-${task.id}`,
            taskId: task.id,
            recipientUid: task.assigneeId,
            title: 'New task assigned',
            body: `${task.title}${task.listingName ? ` · ${task.listingName}` : ''}`,
            read: false,
            createdAt: task.createdAt,
          }, ...previous]);
        }
      }
      setStatusMessage(task.assigneeUid || (!cloudTaskSyncEnabled && task.assigneeId)
        ? `Task assigned to ${task.assigneeName}.`
        : 'Task created.');
      return task;
    } catch (error) {
      console.error('Owner task could not be created', error);
      setStatusMessage(`Task could not be created: ${error.message}`);
      return null;
    }
  };
  const updateOwnerTask = async (id, changes) => {
    const existing = ownerTasks.find((task) => task.id === id);
    if (!existing) return false;
    const nextTask = { ...existing, ...changes };
    const nextAssignee = taskAssignees.find((person) => person.id === nextTask.assigneeId);
    if (nextTask.assigneeId === existing.assigneeId) {
      nextTask.assigneeUid = existing.assigneeUid || null;
      nextTask.assigneeName = existing.assigneeName || null;
    } else {
      nextTask.assigneeUid = nextAssignee?.uid || null;
      nextTask.assigneeName = nextAssignee?.name || null;
    }
    nextTask.updatedAt = new Date().toISOString();
    try {
      if (cloudTaskSyncEnabled) {
        await updateCloudOwnerTask(id, {
          title: nextTask.title,
          listingId: nextTask.listingId || null,
          listingName: nextTask.listingName || null,
          assigneeId: nextTask.assigneeId || null,
          assigneeUid: nextTask.assigneeUid,
          assigneeName: nextTask.assigneeName,
          dueDate: nextTask.dueDate || null,
          status: nextTask.status,
          done: Boolean(nextTask.done),
        });
        if (nextTask.assigneeUid && nextTask.assigneeUid !== existing.assigneeUid) {
          try {
            await createTaskNotification({
              taskId: id,
              recipientUid: nextTask.assigneeUid,
              title: 'Task assigned to you',
              body: `${nextTask.title}${nextTask.listingName ? ` · ${nextTask.listingName}` : ''}`,
            });
          } catch (error) {
            console.error('Task was updated but the assignee notification failed', error);
            setStatusMessage(`Task updated, but the assignee notification failed: ${error.message}`);
            return true;
          }
        }
      } else {
        setOwnerTasks((previous) => previous.map((task) => task.id === id ? nextTask : task));
        if (nextTask.assigneeId && nextTask.assigneeId !== existing.assigneeId) {
          setTaskNotifications((previous) => [{
            id: `local-notification-${id}-${Date.now()}`,
            taskId: id,
            recipientUid: nextTask.assigneeId,
            title: 'Task assigned to you',
            body: `${nextTask.title}${nextTask.listingName ? ` · ${nextTask.listingName}` : ''}`,
            read: false,
            createdAt: nextTask.updatedAt,
          }, ...previous]);
        }
      }
      setStatusMessage('Task updated.');
      return true;
    } catch (error) {
      console.error('Owner task could not be updated', error);
      setStatusMessage(`Task could not be updated: ${error.message}`);
      return false;
    }
  };
  const completeOwnerTask = async (id) => {
    const task = ownerTasks.find((item) => item.id === id);
    if (!task) return false;
    try {
      if (cloudTaskSyncEnabled) {
        await updateCloudOwnerTask(id, { done: true, status: 'done' });
      } else {
        setOwnerTasks((prev) => prev.map((t) => t.id === id ? { ...t, done: true, status: 'done' } : t));
      }
      setStatusMessage('Task marked done.');
      return true;
    } catch (error) {
      console.error('Owner task could not be completed', error);
      setStatusMessage(`Task could not be completed: ${error.message}`);
      return false;
    }
  };
  const removeOwnerTask = async (id) => {
    try {
      if (cloudTaskSyncEnabled) await deleteCloudOwnerTask(id);
      else setOwnerTasks((prev) => prev.filter((task) => task.id !== id));
      setStatusMessage('Task deleted.');
      return true;
    } catch (error) {
      console.error('Owner task could not be deleted', error);
      setStatusMessage(`Task could not be deleted: ${error.message}`);
      return false;
    }
  };
  const markTaskNotificationRead = async (id) => {
    if (cloudTaskSyncEnabled) {
      try {
        await markCloudTaskNotificationRead(id);
      } catch (error) {
        console.error('Task notification could not be marked read', error);
        setStatusMessage(`Notification could not be updated: ${error.message}`);
      }
    } else {
      setTaskNotifications((previous) => previous.map((notification) => (
        notification.id === id ? { ...notification, read: true } : notification
      )));
    }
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
    if (myNotifPrefs.calendar !== false) {
      notifyPeople({ title: 'Calendar change', body: message });
    }
  };
  // ——— Notifications ———
  const me = {
    role: currentRole,
    id: currentRole === 'owner' ? currentOwner : currentRole === 'agent' ? currentAgent : currentRole === 'client' ? currentGuestClient : currentStaff,
  };
  const mePerson = (currentRole === 'owner' ? ownerByIdFull(currentOwner)
    : currentRole === 'client' ? guestByIdFull(currentGuestClient)
      : currentRole === 'field' ? fieldStaffByIdFull(currentStaff)
        : agentByIdFull(currentAgent)) || {};
  const prefsOf = (recipient) => resolvePrefs(notifPrefsMap, recipient, cloudWorkspaceEnabled ? {} : notifPrefs);
  const myNotifPrefs = prefsOf(me);
  const setMyNotifPref = (key, value) => {
    const k = recipientKey(me);
    setNotifPrefsMap((previous) => ({ ...previous, [k]: { ...(previous[k] || {}), [key]: value } }));
  };
  // Signed in, the server creates every notification in each person's inbox; locally, the demo handles it.
  const notify = (draft, actor = me) => {
    if (cloudWorkspaceEnabled) return;
    setNotifications((previous) => addNotifications(previous, draft, { actor, prefsOf }).list);
  };
  const openNotification = (item) => {
    setNotifications((previous) => markRead(previous, me, item.id));
    if (item.view) go(item.view);
  };
  const markAllNotificationsRead = () => setNotifications((previous) => markRead(previous, me));
  const clearReadNotifications = () => setNotifications((previous) => clearRead(previous, me));
  const unreadNotifications = unreadCount(notifications, me);

  // Opening a page automatically marks unread notifications pointing to that page as read across every role.
  useEffect(() => {
    if (!activeView || !me.role || !me.id) return;
    setNotifications((previous) => markReadForView(previous, me, activeView));
    if (activeView === 'client-notifications' && currentRole === 'client' && currentGuestClient) {
      setClientNotifications((previous) => {
        let changed = false;
        const next = previous.map((item) => {
          if (item.guest !== currentGuestClient || item.read) return item;
          changed = true;
          return { ...item, read: true };
        });
        return changed ? next : previous;
      });
    }
    if (activeView === 'agent-notices' && currentRole === 'agent' && currentAgent) {
      const unreadIds = new Set(receivedNoticesForAgent.filter((notice) => !notice.readByAgent).map((notice) => notice.id));
      if (unreadIds.size > 0) {
        setNotices((previous) => {
          let changed = false;
          const next = previous.map((notice) => {
            if (!unreadIds.has(notice.id) || notice.readByAgent) return notice;
            changed = true;
            return { ...notice, readByAgent: true };
          });
          return changed ? next : previous;
        });
      }
    }
  }, [activeView, me.role, me.id, currentRole, currentGuestClient, currentAgent, notifications, receivedNoticesForAgent]);

  // Browser alerts: only for new, unread notifications of the person using this tab, and only when the tab is in the background.
  const seenNotificationsRef = useRef(null);
  useEffect(() => {
    if (seenNotificationsRef.current === null) {
      seenNotificationsRef.current = new Set(notifications.map((item) => item.id));
      return;
    }
    notifications.forEach((item) => {
      if (seenNotificationsRef.current.has(item.id)) return;
      seenNotificationsRef.current.add(item.id);
      if (item.recipientRole !== me.role || item.recipientId !== me.id || item.readAt) return;
      if (myNotifPrefs.desktop === false || myNotifPrefs[item.category] === false) return;
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || document.visibilityState !== 'hidden') return;
      try { new Notification(item.title, { body: item.body }); } catch (error) { /* alerts are best-effort */ }
    });
  }, [notifications, me.role, me.id, myNotifPrefs]);

  // ——— OneSignal Web Push (per-device opt-in, user binding, foreground alerts & click deep-linking) ———
  const [pushDeviceState, setPushDeviceState] = useState({ registered: false, busy: false, message: '' });
  const pushUid = authSession?.user?.uid || '';
  const prevPushUidRef = useRef('');

  useEffect(() => {
    let active = true;
    const prevUid = prevPushUidRef.current;
    prevPushUidRef.current = pushUid;
    if (!cloudWorkspaceEnabled || !pushUid) {
      if (prevUid && !pushUid) logoutOneSignal();
      setPushDeviceState({ registered: false, busy: false, message: '' });
      return () => { active = false; };
    }
    setPushDeviceState({ registered: getStoredOptIn(pushUid), busy: false, message: '' });
    loginOneSignal(pushUid).then(() => getOneSignalOptedIn(pushUid)).then((optedIn) => {
      if (active) setPushDeviceState((prev) => ({ ...prev, registered: optedIn }));
    });
    return () => { active = false; };
  }, [cloudWorkspaceEnabled, pushUid]);

  useEffect(() => {
    if (!cloudWorkspaceEnabled || !pushUid) return undefined;
    let active = true;
    let unsub = () => {};
    listenForegroundPush((payload) => {
      if (!active) return;
      const title = payload?.title || 'New update';
      const body = payload?.body || '';
      setStatusMessage(body ? `${title} — ${body}` : title);
    }).then((fn) => {
      if (active) unsub = fn;
      else fn?.();
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, [cloudWorkspaceEnabled, pushUid]);

  useEffect(() => {
    if (!cloudWorkspaceEnabled || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const targetView = params.get('view');
    if (targetView) {
      go(targetView);
      params.delete('view');
      const next = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${next ? `?${next}` : ''}${window.location.hash}`);
    }
    // Run once when signed-in workspace mounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudWorkspaceEnabled]);

  const enableDevicePush = useCallback(async () => {
    setPushDeviceState((prev) => ({ ...prev, busy: true, message: '' }));
    try {
      const result = await enableOneSignalPush({ uid: pushUid });
      if (result.ok) {
        setPushDeviceState({
          registered: true,
          busy: false,
          message: `Push alerts enabled on ${result.deviceLabel}.`,
        });
        setStatusMessage(`Push alerts enabled on ${result.deviceLabel}.`);
      } else {
        setPushDeviceState({ registered: false, busy: false, message: result.message || 'Could not enable push alerts.' });
      }
    } catch (error) {
      setPushDeviceState({
        registered: false,
        busy: false,
        message: error?.message || 'Could not enable push alerts on this device.',
      });
    }
  }, [pushUid]);

  const disableDevicePush = useCallback(async () => {
    setPushDeviceState((prev) => ({ ...prev, busy: true, message: '' }));
    try {
      await disableOneSignalPush({ uid: pushUid });
      setPushDeviceState({ registered: false, busy: false, message: 'Push alerts turned off on this device.' });
      setStatusMessage('Push alerts turned off on this device.');
    } catch (error) {
      setPushDeviceState((prev) => ({
        ...prev,
        busy: false,
        message: error?.message || 'Could not turn off push alerts on this device.',
      }));
    }
  }, [pushUid]);

  // ——— Partner agents ———
  const partnerListings = useMemo(() => partnerOffers.filter(isLive).map((offer) => {
    const base = listings.find((item) => item.id === offer.listingId);
    if (!base || base.published === false || !base.agentId || base.ownerId !== offer.ownerId) return null;
    return { ...applyOffer(base, offer), listedBy: agentByIdFull(offer.agentId)?.name || 'Partner agent' };
  }).filter(Boolean), [partnerOffers, listings, agentByIdFull]);

  const requestPartnership = (listingId) => {
    if (currentRole !== 'agent') return 'Only agents can ask to offer a property.';
    const listing = listingById(listingId);
    if (cloudWorkspaceEnabled) {
      // Signed in, the server checks the property is open to partners and makes the request.
      return requestPartnershipCloud(listingId)
        .then(() => { setStatusMessage(`Request sent to the owner of ${listing?.name || 'the property'}.`); return ''; })
        .catch((error) => error.message || 'The request could not be sent. Try again.');
    }
    const result = requestOffer(partnerOffers, { listing, agentId: currentAgent });
    if (result.error) return result.error;
    setPartnerOffers(result.offers);
    notify({
      category: 'team',
      title: 'Partner request',
      body: `${agentByIdFull(currentAgent)?.name || 'An agent'} wants to offer ${listing.name}`,
      recipients: [{ role: 'owner', id: listing.ownerId, view: 'owner-partners' }],
    });
    setStatusMessage(`Request sent to the owner of ${listing.name}.`);
    return '';
  };
  const answerPartnership = (offerId, approve, maxMarkup) => {
    if (currentRole !== 'owner') return 'Only the owner can answer this request.';
    if (cloudWorkspaceEnabled) {
      return answerPartnershipCloud({ offerId, approve, maxMarkup })
        .then(() => { setStatusMessage(approve ? 'Partner approved.' : 'Request declined.'); return ''; })
        .catch((error) => error.message || 'Your answer could not be saved. Try again.');
    }
    const result = respondToOffer(partnerOffers, offerId, currentOwner, { approve, maxMarkup });
    if (result.error) return result.error;
    setPartnerOffers(result.offers);
    const listing = listingById(result.offer.listingId);
    recordAudit({
      entityType: 'listing',
      entityId: listing?.id || '',
      listingId: listing?.id || '',
      action: approve ? 'partner-approved' : 'partner-declined',
      details: `${agentByIdFull(result.offer.agentId)?.name || 'An agent'} ${approve ? `approved to offer ${listing?.name} (up to ${result.offer.maxMarkup}%)` : `declined for ${listing?.name}`}`,
    });
    notify({
      category: 'team',
      title: approve ? 'Partner request approved' : 'Partner request declined',
      body: approve ? `${listing?.name} · set your markup (up to ${result.offer.maxMarkup}%) to go live` : listing?.name || '',
      recipients: [{ role: 'agent', id: result.offer.agentId, view: 'partner-listings' }],
    });
    setStatusMessage(approve ? 'Partner approved.' : 'Request declined.');
    return '';
  };
  const savePartnerMarkup = (offerId, percent) => {
    if (currentRole !== 'agent') return 'Only the partner agent can set a markup.';
    if (cloudWorkspaceEnabled) {
      const listing = listingById(partnerOffers.find((item) => item.id === offerId)?.listingId);
      return setPartnerMarkupCloud({ offerId, percent })
        .then(() => { setStatusMessage(`Markup saved. Guests now see ${listing?.name || 'the property'} under your name.`); return ''; })
        .catch((error) => error.message || 'Your markup could not be saved. Try again.');
    }
    const result = setMarkup(partnerOffers, offerId, currentAgent, percent);
    if (result.error) return result.error;
    setPartnerOffers(result.offers);
    const listing = listingById(result.offer.listingId);
    notify({
      category: 'team',
      title: 'Partner set their markup',
      body: `${agentByIdFull(currentAgent)?.name || 'An agent'} · ${listing?.name} · ${result.offer.markupPercent}%`,
      recipients: [{ role: 'owner', id: result.offer.ownerId, view: 'owner-partners' }],
    });
    setStatusMessage(`Markup saved. Guests now see ${listing?.name} under your name.`);
    return '';
  };
  const changePartnership = (offerId, action) => {
    const actor = currentRole === 'agent' ? { role: 'agent', id: currentAgent } : currentRole === 'owner' ? { role: 'owner', id: currentOwner } : null;
    if (!actor) return 'You cannot change this partnership.';
    if (cloudWorkspaceEnabled) {
      return changePartnershipCloud({ offerId, action })
        .then(() => { setStatusMessage({ pause: 'Partnership paused.', resume: 'Partnership resumed.', end: 'Partnership ended.', revoke: 'Partnership ended.' }[action] || 'Partnership updated.'); return ''; })
        .catch((error) => error.message || 'That change could not be made. Try again.');
    }
    const result = changeStatus(partnerOffers, offerId, actor, action);
    if (result.error) return result.error;
    setPartnerOffers(result.offers);
    const listing = listingById(result.offer.listingId);
    const labels = {
      pause: 'paused', resume: 'resumed', end: 'ended', revoke: 'ended by the owner',
    };
    notify({
      category: 'team',
      title: `Partnership ${labels[action]}`,
      body: listing?.name || '',
      recipients: actor.role === 'agent'
        ? [{ role: 'owner', id: result.offer.ownerId, view: 'owner-partners' }]
        : [{ role: 'agent', id: result.offer.agentId, view: 'partner-listings' }],
    });
    if (action === 'revoke') {
      recordAudit({
        entityType: 'listing',
        entityId: listing?.id || '',
        listingId: listing?.id || '',
        action: 'partner-revoked',
        details: `Ended ${agentByIdFull(result.offer.agentId)?.name || 'an agent'}'s offer of ${listing?.name}`,
      });
    }
    setStatusMessage(`Partnership ${labels[action]}.`);
    return '';
  };

  // ——— Agent reviews and settings ———
  const canReviewAgent = (agentId) => currentRole === 'owner'
    && Boolean(agentId) && agentByIdFull(agentId)?.linkedOwnerId !== currentOwner
    && isConnected(currentOwner, agentId, { links: agentLinks, listings });

  const saveOwnerAgentReview = async (agentId, { rating, text }) => {
    if (!canReviewAgent(agentId)) return 'You can review an agent once they manage one of your properties.';
    if (cloudWorkspaceEnabled) {
      try {
        const res = await saveAgentReviewCloud({ agentId, rating, text });
        setStatusMessage(res.updated ? 'Your review was updated.' : 'Thanks — your review is now on their profile.');
        return '';
      } catch (error) {
        return error.message || 'Your review could not be saved.';
      }
    }
    const result = saveReview(agentReviews, {
      agentId, ownerId: currentOwner, rating, text,
    });
    if (result.error) return result.error;
    setAgentReviews(result.reviews);
    notify({
      category: 'reviews',
      title: result.updated ? 'A review of you was updated' : 'New review from an owner',
      body: `${ownerByIdFull(currentOwner)?.name || 'An owner'} · ${Number(rating)} out of 5 stars`,
      recipients: [{ role: 'agent', id: agentId, view: 'agent-settings' }],
    });
    setStatusMessage(result.updated ? 'Your review was updated.' : 'Thanks — your review is now on their profile.');
    return '';
  };
  const deleteOwnerAgentReview = async (reviewId) => {
    if (currentRole !== 'owner') return;
    if (cloudWorkspaceEnabled) {
      try {
        await deleteAgentReviewCloud(reviewId);
        setStatusMessage('Your review was removed.');
      } catch (error) {
        setStatusMessage(error.message || 'Your review could not be removed.');
      }
      return;
    }
    setAgentReviews((previous) => removeReview(previous, reviewId, currentOwner));
    setStatusMessage('Your review was removed.');
  };
  const replyToAgentReview = async (reviewId, text) => {
    if (currentRole !== 'agent') return 'Only the reviewed agent can reply.';
    if (cloudWorkspaceEnabled) {
      try {
        await replyToAgentReviewCloud({ reviewId, text });
        setStatusMessage('Reply posted.');
        return '';
      } catch (error) {
        return error.message || 'Your reply could not be posted.';
      }
    }
    const result = saveReply(agentReviews, reviewId, currentAgent, text);
    if (result.error) return result.error;
    setAgentReviews(result.reviews);
    const replied = agentReviews.find((item) => item.id === reviewId);
    if (replied) {
      notify({
        category: 'reviews',
        title: `${agentByIdFull(currentAgent)?.name || 'Your agent'} replied to your review`,
        body: String(text).trim().slice(0, 120),
        recipients: [{ role: 'owner', id: replied.ownerId, view: 'owner-agent-directory' }],
      });
    }
    setStatusMessage('Reply posted.');
    return '';
  };
  const saveAgentListingDefaults = (values) => {
    const key = currentRole === 'agent' ? currentAgent : currentRole === 'owner' ? currentOwner : '';
    if (!key) return 'Only owners and agents have listing defaults.';
    const result = readListingDefaults(values);
    if (result.error) return result.error;
    setAgentSettings((previous) => ({
      ...previous,
      [key]: { ...(previous[key] || {}), listingDefaults: result.value },
    }));
    return '';
  };
  const saveAgentProfessionalProfile = async (values) => {
    if (currentRole !== 'agent') return 'Only agents have a professional profile.';
    const result = readProfessionalFields(values);
    if (result.error) return result.error;
    setAgentSettings((previous) => ({
      ...previous,
      [currentAgent]: { ...(previous[currentAgent] || {}), profile: result.value },
    }));
    const saved = await saveProfile('agent', currentAgent, {
      ...result.value,
      ...(typeof values.name === 'string' && values.name.trim() ? { name: values.name.trim().slice(0, 100) } : {}),
      ...(typeof values.bio === 'string' ? { bio: values.bio.trim().slice(0, 1000) } : {}),
    });
    return saved ? '' : 'Your profile could not be saved.';
  };

  // ——— Field-worker invites ———
  const invitePrincipal = () => (currentRole === 'owner'
    ? { role: 'owner', id: currentOwner }
    : currentRole === 'agent' ? { role: 'agent', id: currentAgent } : null);

  const createFieldInvite = ({ label, roleTitle }) => {
    const principal = invitePrincipal();
    if (!principal) return null;
    if (cloudWorkspaceEnabled) {
      // Signed in, the server makes an unguessable single-use link and returns it.
      return createFieldInviteCloud({ label, roleTitle }).catch((error) => {
        setStatusMessage(error.message || 'The invite could not be created. Try again.');
        return null;
      });
    }
    const invite = createInvite({ inviterRole: principal.role, inviterId: principal.id, label, roleTitle });
    setInvites((previous) => [...previous, invite]);
    return invite;
  };
  const revokeFieldInvite = (inviteId) => {
    if (cloudWorkspaceEnabled) {
      return revokeFieldInviteCloud(inviteId)
        .then(() => setStatusMessage('Invite cancelled. Its link no longer works.'))
        .catch((error) => setStatusMessage(error.message || 'The invite could not be cancelled.'));
    }
    const principal = invitePrincipal();
    setInvites((previous) => previous.map((invite) => (
      invite.id === inviteId && principal && invite.inviterRole === principal.role && invite.inviterId === principal.id && invite.status === 'pending'
        ? { ...invite, status: 'revoked' }
        : invite
    )));
    setStatusMessage('Invite cancelled. Its link no longer works.');
  };
  // Jobs a team gave a worker go back to unassigned when the worker leaves or is removed.
  const releaseJobsFor = (link) => {
    const homes = listingsForLink(link, listings).map((item) => item.id);
    const result = releaseJobs({ reservations, ownerTasks }, link.staffId, homes);
    if (result.released) {
      setReservations(result.reservations);
      setOwnerTasks(result.ownerTasks);
    }
    return result.released;
  };
  const leaveFieldTeam = (linkId) => {
    if (currentRole !== 'field') return;
    const link = fieldLinks.find((item) => item.id === linkId && item.staffId === currentStaff);
    if (!link) return;
    if (cloudWorkspaceEnabled) {
      // The server returns this team's jobs to unassigned and removes the link in one step.
      return removeFieldLinkCloud(linkId)
        .then(() => setStatusMessage('You left the team.'))
        .catch((error) => setStatusMessage(error.message || 'You could not leave the team. Try again.'));
    }
    const released = releaseJobsFor(link);
    setFieldLinks((previous) => previous.filter((item) => item.id !== linkId));
    notify({
      category: 'team',
      title: 'A field worker left your team',
      body: `${fieldStaffLookup(currentStaff)?.name || 'A field worker'}${released ? ` · ${released} open ${released === 1 ? 'job' : 'jobs'} returned to you` : ''}`,
      recipients: [{ role: link.principalRole, id: link.principalId, view: link.principalRole === 'owner' ? 'owner-field-team' : 'agent-field-team' }],
    });
    setStatusMessage('You left the team.');
  };
  const removeFieldLink = (linkId) => {
    const principal = invitePrincipal();
    const target = fieldLinks.find((item) => item.id === linkId);
    if (cloudWorkspaceEnabled) {
      if (!target || !principal || target.principalRole !== principal.role || target.principalId !== principal.id) return undefined;
      return removeFieldLinkCloud(linkId)
        .then((result) => setStatusMessage(result.released
          ? `Removed from your team. ${result.released} open ${result.released === 1 ? 'job' : 'jobs'} returned to unassigned.`
          : 'Removed from your team.'))
        .catch((error) => setStatusMessage(error.message || 'The worker could not be removed. Try again.'));
    }
    if (target && principal && target.principalRole === principal.role && target.principalId === principal.id) {
      releaseJobsFor(target);
      notify({
        category: 'team',
        title: 'You were removed from a team',
        body: `${(principal.role === 'owner' ? ownerByIdFull(principal.id) : agentByIdFull(principal.id))?.name || 'Your host'}’s field team`,
        recipients: [{ role: 'field', id: target.staffId, view: 'field-today' }],
      });
    }
    setFieldLinks((previous) => previous.filter((link) => !(
      link.id === linkId && principal && link.principalRole === principal.role && link.principalId === principal.id
    )));
    setStatusMessage('Removed from your field team.');
  };
  const closeInviteLanding = () => {
    window.history.replaceState({}, '', window.location.pathname);
    setInviteToken(null);
  };
  const acceptFieldInvite = ({ mode, person, staffId }) => {
    const invite = invites.find((item) => item.token === inviteToken);
    if (!invite) return 'This invite link is not valid on this device.';
    const result = acceptInvite({
      invite, mode, person, staffId, allStaff: allFieldStaff, links: fieldLinks,
    });
    if (result.error) return result.error;
    if (result.staff) setExtraStaff((previous) => [...previous, result.staff]);
    if (result.isNewLink) setFieldLinks((previous) => [...previous, result.link]);
    setInvites((previous) => previous.map((item) => (item.id === invite.id ? result.invite : item)));
    setCurrentStaff(result.staffId);
    setRole('field');
    setDemoMode(true);
    setAuthSession(false);
    closeInviteLanding();
    notify({
      category: 'team',
      title: 'A field worker joined your team',
      body: result.staff?.name || fieldStaffLookup(result.staffId)?.name || 'A field worker',
      recipients: [{ role: invite.inviterRole, id: invite.inviterId, view: invite.inviterRole === 'owner' ? 'owner-field-team' : 'agent-field-team' }],
    }, null);
    setStatusMessage('You joined the team. Your homes are listed under Homes.');
    return '';
  };

  // Signed-in workspaces publish a public snapshot directly to Firestore (works on the free Spark plan);
  // local/demo workspaces get a link backed by this browser's storage.
  const canShareCatalogue = ['agent', 'owner'].includes(currentRole)
    && (!cloudWorkspaceEnabled || signedInRoleForSave === currentRole);
  const createCatalogueShareLink = async () => {
    if (!canShareCatalogue) {
      throw new Error('Sign in as an owner or agent to share your catalogue.');
    }
    const profileId = currentRole === 'owner' ? currentOwner : currentAgent;
    const sharerProfile = currentRole === 'owner' ? ownerByIdFull(profileId) : agentByIdFull(profileId);
    const result = ensureShare(
      catalogueShares,
      { creatorRole: currentRole, profileId },
      listings,
    );
    if (result.error) throw new Error(result.error);
    if (result.shares !== catalogueShares) setCatalogueShares(result.shares);

    const markShared = () => setGuideMap((previous) => updateGuideState(previous, guideStateKey, {
      marks: { ...readGuideState(previous, guideStateKey).marks, sharedCatalogue: true },
    }));

    if (cloudWorkspaceEnabled && authSession?.user?.uid) {
      const snapshot = buildShareSnapshot({
        creatorUid: authSession.user.uid,
        creatorRole: currentRole,
        profileId,
        listings,
        sharerProfile,
      });
      try {
        await createSharedCatalogue({ token: result.token, ...snapshot });
        markShared();
        return result.token;
      } catch (cloudError) {
        console.error('Could not publish shared catalogue snapshot to Firestore.', cloudError);
        markShared();
        const code = cloudError?.code || '';
        const needsRules = code === 'permission-denied' || /insufficient permissions/i.test(cloudError?.message || '');
        return {
          token: result.token,
          warning: needsRules
            ? 'Link saved for this browser. Publish the updated firestore.rules in Firebase Console so others can open this link on any device.'
            : 'Link saved for this browser. Cloud publishing failed — check your connection and try again.',
        };
      }
    }
    markShared();
    return result.token;
  };

  // ——— Getting-started guide ———
  const guideState = readGuideState(guideMap, guideStateKey);
  const agentProfile = agentByIdFull(currentAgent) || {};
  const guide = buildGuide(currentRole, {
    hasListing: listings.some((listing) => listing.ownerId === currentOwner),
    hasConnectedAgent: connectedAgentIds(currentOwner, { links: agentLinks, listings }).length > 0,
    hasDefaults: Boolean(agentSettings[currentOwner]?.listingDefaults),
    hasFieldTeam: fieldLinks.some((link) => link.principalRole === 'owner' && link.principalId === currentOwner)
      || invites.some((invite) => invite.inviterRole === 'owner' && invite.inviterId === currentOwner),
    hasProfile: [agentProfile.headline, agentProfile.bio, agentProfile.serviceAreas].some((text) => String(text || '').trim()),
    hasListings: listings.some((listing) => listing.agentId === currentAgent)
      || connectedOwnerIds(currentAgent, { links: agentLinks, listings }).length > 0,
    sharedCatalogue: guideState.marks.sharedCatalogue === true
      || catalogueShares.some((share) => share.creatorRole === 'agent' && share.profileId === currentAgent),
    visitedExplore: guideState.visited['client-explore'] === true,
    hasRequest: reservations.some((reservation) => reservation.guest === currentGuestClient),
    hasSaved: Array.isArray(bookmarks) && bookmarks.length > 0,
    hasTeam: fieldLinks.some((link) => link.staffId === currentStaff),
    completedTask: fieldTasks.some((task) => task.done),
    visitedInbox: guideState.visited['field-messages'] === true,
  });
  const showGuide = shouldShowGuide({
    demoMode, state: guideState, role: currentRole, view: activeView,
  }) && !(cloudWorkspaceEnabled && !workspaceReady);
  const hideGuide = () => setGuideMap((previous) => updateGuideState(previous, guideStateKey, { hidden: true }));
  const showSetupGuide = () => {
    setGuideMap((previous) => updateGuideState(previous, guideStateKey, { hidden: false, shown: true }));
    go(HOME_VIEW[currentRole]);
  };
  const runGuideAction = (step) => {
    if (step.action.type === 'add-listing') openListingEditor();
    else go(step.action.view);
  };

  const viewContext = {
    showSetupGuide,
    settingsTab, setSettingsTab,
    AGENTS: allAgents, CAL_START, GUESTS: allGuests, INBOX_THREADS: conversationThreads, RESERVATIONS: reservations,
    roleReservations: reservationsForRole, pendingAgentRequests, pendingOwnerRequests,
    clientNotifications: guestClientNotifications,
    unreadClientNotifications, markClientNotificationRead,
    reviews,
    activeThreadGuest, agentById: agentByIdFull, agentListings, agentOwners, currentAgent,
    currentGuestClient, currentOwner, currentRole, dayIndex, fmtDate, go,
    guestById: guestByIdFull, listingById, listings: currentRole === 'client' ? listings.filter((listing) => listing.agentId) : listings, notices, openGuest, openGuestThread,
    openListing, openListingEditor, openReservation, ownerAgents, ownerById: ownerByIdFull,
    ownerLabel, ownerListings, ownerReservations, receivedNoticesForAgent,
    sendOwnerNotice, setActiveThreadGuest, conversations: activeConversations, sendMessage, openThread, openProfile,
    conversationThreads, activeClientConversationId, setActiveClientConversationId,
    activeClientMessageTarget, setActiveClientMessageTarget, startListingConversation,
    conversationSyncError,
    conversationSyncing,
    chatSyncMode: cloudChatEnabled ? 'live' : 'local',
    toggleTask, startBookingRequest, requestBooking, bookingError, setStatusMessage,
    submitStayReview,
    handleReservationDecision, requestClientReservationAction, handleClientActionDecision, isBookingSubmitting,
    noticeTarget, setNoticeTarget,
    invites, fieldLinks, createFieldInvite, revokeFieldInvite, removeFieldLink,
    mePerson, saveProfile, leaveFieldTeam, saveListingDefaults: saveAgentListingDefaults,
    deleteMyAccount: async () => {
      if (cloudWorkspaceEnabled) {
        await deleteMyAccountCloud();
        await logoutOneSignal();
        await signOut();
        setAuthSession(false);
        return '';
      }
      return 'Account deletion is only available for signed-in accounts. In the offline demo, clear your browser storage to reset local data.';
    },
    isCloudAccount: cloudWorkspaceEnabled,
    partnerOffers, partnerListings, requestPartnership, answerPartnership, savePartnerMarkup, changePartnership,
    notifications, me, openNotification, markAllNotificationsRead, clearReadNotifications, myNotifPrefs, setMyNotifPref,
    pushDeviceState, enableDevicePush, disableDevicePush,
    agentReviews, saveOwnerAgentReview, deleteOwnerAgentReview, replyToAgentReview,
    agentSettings, saveAgentListingDefaults, saveAgentProfessionalProfile, dayRules,
    agentProfile: agentByIdFull(currentAgent),
    FIELD_STAFF: allFieldStaff, currentStaff, currentStaffMember, fieldTasks, fieldMessages: fieldMessagesForStaff,
    onsiteStaff: cloudOnsiteChatEnabled && currentRole === 'owner' ? taskAssignees : FIELD_STAFF,
    ownerOnsiteThreads,
    ownerOnsiteSyncError,
    ownerOnsiteSyncing,
    ownerOnsiteSyncMode: cloudOnsiteChatEnabled ? 'live' : 'local',
    sendOwnerOnsiteChatMessage,
    profileForPerson,
    updateProfileListings,
    completeFieldTask, assignTask, markFieldMessageRead, replyFieldMessage, dispatchFieldMessage, markAgentRepliesRead,
    fieldMessagesAll: fieldMessages, ownerJobUpdates, markOwnerJobRead, agentJobUpdates, markAgentJobRead, openWhatsAppLast, requestBrowserNotifyPermission,
    maintenanceBlocks, calendarStart, setCalendarStart,
    bookmarks, toggleBookmark, isBookmarked,
    ownerTasks, addOwnerTask, updateOwnerTask, completeOwnerTask, removeOwnerTask,
    taskAssignees, taskNotifications, markTaskNotificationRead, taskSyncError,
    taskSyncMode: cloudTaskSyncEnabled ? 'live' : 'local',
    notifPrefs, setNotifPrefs, shareCatalogueInChat, calendarAlerts, pushCalendarAlert,
    shareCatalogue: createCatalogueShareLink, canShareCatalogue,
    // Subagent
    isOperatingAsSubagent, activateSubagent, startLinkedSubagentSignup, returnToOwnerPortal, subagents, currentAgentRecord,
    // Agent directory, hold requests, notices, iCal
    agentLinks, holdRequests, agentVisibleListings, requestAgentManagement, respondToAgentLink, cancelAgentLink,
    assignToOwnSubagent, respondToHold, cancelHoldRequest, openHoldRequest,
    updateNotice, replyNotice, markNoticesRead, downloadICal, fieldListings,
  };

  // ——— Automatic & scheduled messages (Owners, Agents, Sub-agents) ———
  useEffect(() => {
    if (!cloudWorkspaceEnabled || !authSession?.user?.uid) return undefined;
    if (!['owner', 'agent', 'subagent'].includes(cloudDataRole)) return undefined;
    const profileId = cloudDataRole === 'owner' ? (cloudDataProfileId || currentOwner) : currentAgent;
    const unsub = watchScheduledMessages({
      role: cloudDataRole,
      uid: authSession.user.uid,
      profileId,
      onChange: (rows) => setScheduledMessages(rows),
      onError: (err) => console.warn('Scheduled messages sync warning:', err?.code || err?.message),
    });
    return unsub;
  }, [authSession?.user?.uid, cloudDataProfileId, cloudDataRole, cloudWorkspaceEnabled, currentAgent, currentOwner, setScheduledMessages]);

  const runningScheduledRef = useRef(false);

  const resolveScheduledTargets = (schedule, targetType, recipientId, listingId) => {
    if (recipientId) return [recipientId];
    if (targetType === 'guest') {
      const relevantStays = reservations.filter((stay) => {
        if (!stay || stay.status !== 'confirmed' || stay.offlineBooking || !stay.guest) return false;
        if (listingId && stay.listing !== listingId) return false;
        const stayListing = listingById(stay.listing);
        if (!stayListing) return false;
        if (currentRole === 'owner' && stayListing.ownerId !== currentOwner) return false;
        if (currentRole === 'agent' && stayListing.agentId !== currentAgent) return false;
        return true;
      });
      return [...new Set(relevantStays.map((stay) => stay.guest))];
    }
    if (targetType === 'agent') {
      return [...new Set(listings
        .filter((l) => (currentRole === 'owner' ? l.ownerId === (schedule.ownerId || currentOwner) : l.agentId !== currentAgent) && l.agentId)
        .map((l) => l.agentId))];
    }
    if (targetType === 'owner') {
      return [...new Set(listings
        .filter((l) => l.agentId === (schedule.agentId || currentAgent) && l.ownerId)
        .map((l) => l.ownerId))];
    }
    return [];
  };

  const deliverSingleScheduledItem = async (delivery) => {
    const createdAt = new Date().toISOString();
    const { schedule, deliveryKey, targetType, recipientId, listingId, renderedBody } = delivery;
    const listing = listingId ? listingById(listingId) : null;
    const senderRole = isOperatingAsSubagent ? 'subagent' : currentRole;
    const senderId = currentRole === 'owner' ? currentOwner : currentAgent;
    const senderName = currentRole === 'owner'
      ? (ownerByIdFull(currentOwner)?.name || 'Owner')
      : (currentAgentRecord?.name || agentByIdFull(currentAgent)?.name || 'Agent');
    const finalTargets = resolveScheduledTargets(schedule, targetType, recipientId, listingId);
    if (!finalTargets.length) return { ok: false, error: 'Choose a specific recipient or link an owner/agent/guest first.' };

    // Cloud mode: write directly to Firestore so recipients receive it live across devices.
    if (cloudWorkspaceEnabled && authSession?.user?.uid) {
      try {
        const guestPerson = targetType === 'guest' && finalTargets.length === 1
          ? guestByIdFull(finalTargets[0])
          : null;
        await deliverScheduledMessage({
          schedule,
          deliveryKey: deliveryKey || `manual:${schedule.id}:${Date.now()}`,
          targetType,
          recipientIds: finalTargets,
          listingId: listingId || '',
          listingAgentId: listing?.agentId || '',
          listingOwnerId: listing?.ownerId || '',
          guestName: guestPerson?.name || '',
          agentName: listing?.agentId ? (agentByIdFull(listing.agentId)?.name || senderName) : senderName,
          senderRole,
          senderId,
          senderName,
          renderedBody,
        });
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err?.message || 'Could not deliver scheduled message to Firestore.' };
      }
    }

    // Demo / offline mode: update local state directly.
    if (targetType === 'guest') {
      finalTargets.forEach((guestId) => {
        const convId = `${guestId}:${listing?.agentId || currentAgent || 'team'}`;
        setConversations((prev) => {
          const idx = prev.findIndex((c) => c.guest === guestId && (!listingId || c.listingId === listingId || !c.listingId));
          const msg = {
            id: `sched-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            sender: 'agent',
            senderRole,
            senderId,
            senderName,
            text: renderedBody,
            createdAt,
            status: 'sent',
            scheduledId: schedule.id,
            scheduledTitle: schedule.title,
          };
          if (idx >= 0) {
            return prev.map((c, i) => (i === idx
              ? { ...c, messages: [...(c.messages || []), msg], lastMessage: renderedBody, unreadGuest: (Number(c.unreadGuest) || 0) + 1, updatedAt: createdAt }
              : c));
          }
          return [
            ...prev,
            {
              id: convId,
              guest: guestId,
              agentId: listing?.agentId || currentAgent || '',
              listingId: listingId || '',
              messages: [msg],
              lastMessage: renderedBody,
              unreadAgent: 0,
              unreadGuest: 1,
              updatedAt: createdAt,
            },
          ];
        });
      });
      notify({
        category: 'messages',
        title: schedule.title || `Message from ${senderName}`,
        body: renderedBody.slice(0, 140),
        recipients: finalTargets.map((guestId) => ({ role: 'client', id: guestId, view: 'client-messages' })),
      });
      return { ok: true };
    }

    if (targetType === 'agent' || targetType === 'owner') {
      const fromAgentId = (senderRole === 'agent' || senderRole === 'subagent') ? senderId : '';
      setNotices((prev) => [
        ...prev,
        ...finalTargets.map((tid) => ({
          id: nextNoticeId(),
          ownerId: targetType === 'owner' ? tid : (schedule.ownerId || currentOwner),
          agentId: targetType === 'agent' ? tid : (schedule.agentId || currentAgent),
          date: createdAt.slice(0, 10),
          createdAt,
          text: renderedBody,
          requestType: 'general',
          listingId: listingId || null,
          fromRole: senderRole,
          fromAgentId,
          fromName: senderName,
          kind: 'scheduled',
          scheduledId: schedule.id,
          scheduledTitle: schedule.title,
          status: 'open',
          readByAgent: targetType !== 'agent',
          urgent: false,
          replies: [],
        })),
      ]);
      notify({
        category: 'messages',
        title: schedule.title || `Scheduled message from ${senderName}`,
        body: renderedBody.slice(0, 140),
        recipients: finalTargets.map((tid) => ({
          role: targetType,
          id: tid,
          view: targetType === 'owner' ? 'owner-notices' : 'agent-notices',
        })),
      });
      return { ok: true };
    }
    return { ok: false, error: 'Unsupported recipient type.' };
  };

  const runDueScheduledMessages = async ({ announce = false } = {}) => {
    if (runningScheduledRef.current) return 0;
    const due = findDueDeliveries({
      schedules: scheduledMessages,
      reservations,
      listings,
      guests: allGuests,
      owners: allOwners,
      agents: allAgents,
      now: new Date(),
    });
    if (!due.length) {
      if (announce) setStatusMessage('No scheduled messages are due right now.');
      return 0;
    }
    runningScheduledRef.current = true;
    try {
      const updatesById = new Map();
      let deliveredCount = 0;
      let firstError = '';
      for (const delivery of due) {
        const result = await deliverSingleScheduledItem(delivery);
        if (!result?.ok) {
          if (!firstError && result?.error) firstError = result.error;
          continue;
        }
        deliveredCount += 1;
        const entry = updatesById.get(delivery.schedule.id) || {
          sentKeys: new Set(delivery.schedule.sentKeys || []),
          sentDelta: 0,
          complete: false,
        };
        entry.sentKeys.add(delivery.deliveryKey);
        entry.sentDelta += 1;
        if (delivery.completeSchedule) entry.complete = true;
        updatesById.set(delivery.schedule.id, entry);
      }
      if (updatesById.size) {
        const nowIso = new Date().toISOString();
        setScheduledMessages((prev) => prev.map((item) => {
          const patch = updatesById.get(item.id);
          if (!patch) return item;
          const nextItem = {
            ...item,
            sentKeys: [...patch.sentKeys],
            sentCount: (Number(item.sentCount) || 0) + patch.sentDelta,
            lastSentAt: nowIso,
            status: patch.complete ? 'sent' : item.status,
            updatedAt: nowIso,
          };
          if (cloudWorkspaceEnabled && authSession?.user?.uid) {
            saveScheduledMessage(nextItem).catch(() => {});
          }
          return nextItem;
        }));
      }
      if (announce) {
        if (deliveredCount) {
          setStatusMessage(`Sent ${deliveredCount} due scheduled ${deliveredCount === 1 ? 'message' : 'messages'}.`);
        } else if (firstError) {
          setStatusMessage(firstError);
        }
      }
      return deliveredCount;
    } finally {
      runningScheduledRef.current = false;
    }
  };

  useEffect(() => {
    if (!['owner', 'agent', 'subagent'].includes(currentRole)) return undefined;
    const timer = window.setInterval(() => {
      runDueScheduledMessages({ announce: false });
    }, 60000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentRole, scheduledMessages, reservations, listings, cloudWorkspaceEnabled, authSession?.user?.uid]);

  const handleSaveScheduledMessage = (draft) => {
    const nowIso = new Date().toISOString();
    const isEditing = Boolean(draft.id);
    const existing = isEditing ? scheduledMessages.find((item) => item.id === draft.id) : null;
    const record = {
      ...(existing || {}),
      ...draft,
      id: draft.id || `SCH-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdByUid: existing?.createdByUid || authSession?.user?.uid || '',
      senderRole: existing?.senderRole || (isOperatingAsSubagent ? 'subagent' : currentRole),
      ownerId: (currentRole === 'owner' || isOwnerSessionInSubagentMode)
        ? (isOwnerSessionInSubagentMode ? signedInOwnerProfileId : currentOwner)
        : (existing?.ownerId || listingById(draft.listingId)?.ownerId || ''),
      agentId: currentRole === 'agent' ? currentAgent : (existing?.agentId || listingById(draft.listingId)?.agentId || ''),
      status: existing?.status === 'paused' ? 'paused' : 'active',
      sentKeys: existing?.sentKeys || [],
      sentCount: existing?.sentCount || 0,
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
    };
    setScheduledMessages((prev) => (isEditing ? prev.map((item) => (item.id === record.id ? record : item)) : [record, ...prev]));
    if (cloudWorkspaceEnabled && authSession?.user?.uid) {
      saveScheduledMessage(record).catch((err) => setStatusMessage(err?.message || 'Could not sync scheduled message.'));
    }
    setStatusMessage(isEditing ? `Updated “${record.title}”.` : `Scheduled “${record.title}”.`);
  };

  const toggleScheduledMessageStatus = (scheduleId) => {
    const target = scheduledMessages.find((item) => item.id === scheduleId);
    if (!target) return;
    const nextStatus = target.status === 'paused' ? 'active' : 'paused';
    const nextItem = { ...target, status: nextStatus, updatedAt: new Date().toISOString() };
    setScheduledMessages((prev) => prev.map((item) => (item.id === scheduleId ? nextItem : item)));
    if (cloudWorkspaceEnabled && authSession?.user?.uid) {
      saveScheduledMessage(nextItem).catch(() => {});
    }
    setStatusMessage(nextStatus === 'paused' ? `Paused “${target.title}”.` : `Resumed “${target.title}”.`);
  };

  const handleDeleteScheduledMessage = (scheduleId) => {
    setScheduledMessages((prev) => prev.filter((item) => item.id !== scheduleId));
    if (cloudWorkspaceEnabled && authSession?.user?.uid) {
      deleteScheduledMessage(scheduleId).catch(() => {});
    }
    setStatusMessage('Scheduled message deleted.');
  };

  const sendScheduledMessageNow = async (schedule) => {
    const listing = schedule.listingId ? listingById(schedule.listingId) : null;
    const recipient = schedule.audience === 'guest'
      ? allGuests.find((g) => g.id === schedule.recipientId)
      : schedule.audience === 'owner'
        ? allOwners.find((o) => o.id === schedule.recipientId)
        : allAgents.find((a) => a.id === schedule.recipientId);
    const renderedBody = renderScheduledTemplate(schedule.body, {
      guestName: recipient?.name || 'Guest',
      ownerName: recipient?.name || 'Owner',
      agentName: recipient?.name || 'Agent',
      listingName: listing?.name || 'your property',
      checkInTime: listing?.guestGuide?.checkIn || '14:00',
      checkOutTime: listing?.guestGuide?.checkOut || '11:00',
      wifiName: listing?.guestGuide?.wifiName || '',
      wifiPassword: listing?.guestGuide?.wifiPassword || '',
      instructions: listing?.guestGuide?.instructions || '',
    });
    const deliveryKey = schedule.trigger === 'one_time'
      ? `one_time:${schedule.id}`
      : `manual:${schedule.id}:${Date.now()}`;
    const result = await deliverSingleScheduledItem({
      schedule,
      deliveryKey,
      targetType: schedule.audience,
      recipientId: schedule.recipientId || '',
      listingId: schedule.listingId || '',
      renderedBody,
    });
    if (!result?.ok) {
      setStatusMessage(result?.error || 'Choose a specific recipient or link an owner/agent before sending.');
      return;
    }
    const nowIso = new Date().toISOString();
    const nextItem = {
      ...schedule,
      sentCount: (Number(schedule.sentCount) || 0) + 1,
      lastSentAt: nowIso,
      status: schedule.trigger === 'one_time' ? 'sent' : schedule.status,
      sentKeys: schedule.trigger === 'one_time' ? [...new Set([...(schedule.sentKeys || []), `one_time:${schedule.id}`])] : (schedule.sentKeys || []),
      updatedAt: nowIso,
    };
    setScheduledMessages((prev) => prev.map((item) => (item.id === schedule.id ? nextItem : item)));
    if (cloudWorkspaceEnabled && authSession?.user?.uid) {
      saveScheduledMessage(nextItem).catch(() => {});
    }
    setStatusMessage(`Sent “${schedule.title}” now.`);
  };

  const renderActivePage = () => {
    if (cloudWorkspaceEnabled && !workspaceReady) {
      return <div className="view active" role="status">Loading your workspace data from the cloud…</div>;
    }

    if (activeView === 'profile') return <ProfileView context={{
      profilePage, currentRole, go, openListing, openListingEditor, saveProfile, updateProfileListings, currentOwner, saveOwnerAgentReview, deleteOwnerAgentReview, replyToAgentReview,
    }} />;

    if (activeView === 'notifications') return <NotificationCenter context={viewContext} />;
    if (activeView === 'settings' && currentRole !== 'agent') return <RoleSettingsView context={viewContext} />;

    if (currentRole === 'agent') {
      if (activeView === 'dashboard') return <DashboardView openListingEditor={openListingEditor} go={go} openGuest={openGuest} openReservation={openReservation} pendingRequests={pendingAgentRequests} listings={agentListings} reservations={reservationsForRole} conversationThreads={conversationThreads} guestById={guestById} listingById={listingById} greetingName={currentAgentRecord?.name || agentByIdFull(currentAgent)?.name || 'there'} isOperatingAsSubagent={isOperatingAsSubagent} />;
      if (activeView === 'calendar') return <CalendarView mode="agent" listings={agentVisibleListings} reservations={calendarReservations} maintenanceBlocks={maintenanceBlocks} describeBar={describeCalendarBar} onOpenBar={openCalendarBar} startDate={calendarStart} onChangeStartDate={setCalendarStart} onOpenMaintenance={startMaintenanceBlock} ownerById={ownerByIdFull} agentById={agentByIdFull} onExportICal={exportCalendar} readOnlyListingIds={agentVisibleListings.filter((listing) => listing.agentId !== currentAgent).map((listing) => listing.id)} dayRules={dayRules} canEditDays={canEditDays} onDayRuleAction={applyDayRule} onRemoveDayRule={removeDayRule} onImportIcal={importIcalBlocks} />;
      if (activeView === 'agent-scheduled') {
        const mySchedules = scheduledMessages.filter((item) => item.agentId === currentAgent || item.senderRole === 'agent' || item.senderRole === 'subagent');
        return (
          <ScheduledMessagesView
            role="agent"
            isSubagent={isOperatingAsSubagent}
            listings={agentListings}
            guests={allGuests}
            owners={allOwners}
            agents={allAgents.filter((a) => a.id !== currentAgent)}
            schedules={mySchedules}
            onSaveSchedule={handleSaveScheduledMessage}
            onToggleStatus={toggleScheduledMessageStatus}
            onDeleteSchedule={handleDeleteScheduledMessage}
            onSendNow={sendScheduledMessageNow}
            onRunDue={() => runDueScheduledMessages({ announce: true })}
          />
        );
      }
      return <AgentViews view={activeView} context={viewContext} />;
    }


    if (currentRole === 'owner') {
      if (activeView === 'owner-calendar') return <CalendarView mode="owner" listings={ownerListings} reservations={calendarReservations} maintenanceBlocks={maintenanceBlocks} describeBar={describeCalendarBar} onOpenBar={openCalendarBar} startDate={calendarStart} onChangeStartDate={setCalendarStart} onOpenMaintenance={startMaintenanceBlock} ownerById={ownerByIdFull} agentById={agentByIdFull} onExportICal={exportCalendar} dayRules={dayRules} canEditDays={canEditDays} onDayRuleAction={applyDayRule} onRemoveDayRule={removeDayRule} onImportIcal={importIcalBlocks} />;
      if (activeView === 'owner-scheduled') {
        const mySchedules = scheduledMessages.filter((item) => item.ownerId === currentOwner || item.senderRole === 'owner');
        return (
          <ScheduledMessagesView
            role="owner"
            listings={ownerListings}
            guests={allGuests}
            owners={allOwners}
            agents={allAgents}
            schedules={mySchedules}
            onSaveSchedule={handleSaveScheduledMessage}
            onToggleStatus={toggleScheduledMessageStatus}
            onDeleteSchedule={handleDeleteScheduledMessage}
            onSendNow={sendScheduledMessageNow}
            onRunDue={() => runDueScheduledMessages({ announce: true })}
          />
        );
      }
      return <OwnerViews view={activeView} context={viewContext} />;
    }

    
    if (currentRole === 'field') {
      return <FieldViews view={activeView} context={viewContext} />;
    }

if (activeView === 'client-calendar') return <CalendarView mode="client" listings={listings.filter((listing) => listing.agentId)} reservations={calendarReservations} describeBar={describeCalendarBar} onOpenBar={openCalendarBar} startDate={calendarStart} onChangeStartDate={setCalendarStart} ownerById={ownerByIdFull} agentById={agentByIdFull} onExportICal={exportCalendar} exportLabel="Add my stays to calendar (.ics)" dayRules={dayRules} />;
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
      if (item.view === 'agent-notices') return { ...item, badge: unreadNoticeCount || undefined };
      if (item.view === 'agent-owner-hub') return { ...item, badge: pendingLinkCountForAgent || undefined };
      if (item.view === 'owner-holds') return { ...item, badge: pendingHoldCountForOwner || undefined };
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
  if (legalPage) return <LegalPage kind={legalPage} homeHref={window.location.pathname} />;
  const clearCatalogueFromUrl = () => {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.delete('catalogue');
    const cleanPath = `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`;
    window.history.replaceState({}, '', cleanPath || '/');
    setSharedCatalogueToken(null);
  };
  const openAuthFromCatalogue = (mode = 'signin') => {
    setAuthStartMode(mode === 'signup' ? 'signup' : 'signin');
    setAuthNotice('');
    setShowAuthFromCatalogue(true);
    clearCatalogueFromUrl();
    setDemoMode(false);
    if (authSession) {
      signOut();
    }
  };
  if (sharedCatalogueToken) {
    return (
      <SharedCataloguePage
        loading={localSharedCatalogue ? false : sharedCatalogueLoading}
        error={localSharedCatalogue ? '' : sharedCatalogueError}
        catalogue={localSharedCatalogue || sharedCatalogue}
        bookmarks={bookmarks}
        toggleBookmark={toggleBookmark}
        isBookmarked={isBookmarked}
        onSignIn={() => openAuthFromCatalogue('signin')}
        onSignUp={() => openAuthFromCatalogue('signup')}
      />
    );
  }
  if (inviteToken && (isTestEnv || demoMode)) {
    const invite = invites.find((item) => item.token === inviteToken) || null;
    const inviterName = invite
      ? (invite.inviterRole === 'owner' ? ownerByIdFull(invite.inviterId) : agentByIdFull(invite.inviterId))?.name || 'your host'
      : '';
    return (
      <InviteLanding
        invite={invite}
        inviterName={inviterName}
        staff={allFieldStaff}
        onAccept={acceptFieldInvite}
        onClose={closeInviteLanding}
      />
    );
  }
  if (!isTestEnv && !demoMode && authSession === null) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg, #f6f4ef)' }}>
        <div className="readonly-note">Connecting…</div>
      </div>
    );
  }
  if (!isTestEnv && !demoMode && !authSession && pendingVerification) {
    return (
      <VerifyEmailScreen
        email={pendingVerification.user?.email || ''}
        alreadySent={pendingVerification.verificationSent}
        onVerified={(session) => {
          setPendingVerification(null);
          prevAuthUidRef.current = session?.user?.uid || null;
          setAuthSession(session);
          enterWorkspaceRoles(session, { redirectHome: true });
        }}
        onSignOut={() => { setPendingVerification(null); signOut(); }}
        onContinueDemo={() => {
          setPendingVerification(null);
          setDemoMode(true);
          setAuthSession(false);
        }}
      />
    );
  }
  // An invite link opened while connected to the cloud: sign up or in as an on-site worker, then join the team.
  if (!isTestEnv && !demoMode && inviteToken) {
    return (
      <CloudInviteFlow
        token={inviteToken}
        session={authSession || null}
        renderAuth={(authProps) => <AuthScreen {...authProps} onAuthenticated={acceptSession} />}
        onJoined={closeInviteLanding}
        onSignOut={() => signOut()}
        onClose={closeInviteLanding}
      />
    );
  }
  if (showAuthFromCatalogue || (!isTestEnv && !demoMode && !authSession)) {
    return (
      <AuthScreen
        key={`${authStartMode}-${pendingSubagentInvite?.token || 'default'}`}
        startMode={pendingSubagentInvite ? 'signup' : authStartMode}
        notice={authNotice}
        subagentInvite={pendingSubagentInvite}
        onCancel={pendingSubagentInvite ? () => {
          try { window.sessionStorage.removeItem('clariva.pending-subagent-invite.v1'); } catch { /* ignore */ }
          setPendingSubagentInvite(null);
          setAuthStartMode('signin');
          setAuthNotice('');
        } : null}
        onAuthenticated={(session) => {
          setShowAuthFromCatalogue(false);
          setAuthNotice('');
          acceptSession(session);
        }}
        onContinueDemo={() => {
          try { window.sessionStorage.removeItem('clariva.pending-subagent-invite.v1'); } catch { /* ignore */ }
          setPendingSubagentInvite(null);
          setShowAuthFromCatalogue(false);
          setAuthNotice('');
          setDemoMode(true);
          setAuthSession(false);
        }}
      />
    );
  }

  return (
    <div className={`app ${currentRole}${isSidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <TopBar
        currentRole={currentRole}
        isDemoMode={demoMode || isTestEnv}
        currentOwner={currentOwner}
        currentGuestClient={currentGuestClient}
        currentAgent={currentAgent}
        currentStaff={currentStaff}
        unreadNotifications={unreadNotifications}
        onOpenNotifications={() => go('notifications')}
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
        profileEmail={authSession?.user?.email || ''}
        returnToOwnerPortal={returnToOwnerPortal}
        linkedOwnerName={cloudWorkspaceEnabled && signedInRoleForSave === 'agent' ? (cloudUserProfile?.linkedOwnerName || authSession?.profile?.linkedOwnerName || '') : ''}
        theme={theme}
        onToggleTheme={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
        onOpenProfile={() => {
          if (currentRole === 'agent') openProfile('agent', currentAgent, currentAgentRecord || authSession?.profile);
          if (currentRole === 'owner') openProfile('owner', currentOwner, ownerById(currentOwner) || authSession?.profile);
          if (currentRole === 'client') openProfile('client', currentGuestClient, guestById(currentGuestClient) || authSession?.profile);
          if (currentRole === 'field') openProfile('field', currentStaff, currentStaffMember || authSession?.profile);
        }}
        onOpenSettings={cloudWorkspaceEnabled ? () => go(currentRole === 'agent' ? 'agent-settings' : 'settings') : null}
        onSignOut={cloudWorkspaceEnabled ? async () => {
          setDrawerStack([]);
          setProfileTarget(null);
          setEditDraft(null);
          setPendingVerification(null);
          prevAuthUidRef.current = null;
          setAuthSession(false);
          await logoutOneSignal();
          await signOut();
        } : null}
      />

      <Sidebar
        currentNavItems={currentNavItems}
        activeView={activeView}
        go={go}
        isOpen={isSidebarOpen}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed((collapsed) => !collapsed)}
        onNavigate={() => setIsSidebarOpen(false)}
        onClose={() => setIsSidebarOpen(false)}
      />

      <div className="main" role="main" id="main-content" tabIndex={-1}>
        {(() => {
          const allErrors = [
            ...storageErrors,
            cloudSyncError ? (/insufficient permissions|permission-denied/i.test(cloudSyncError)
              ? 'Cloud sync paused: your account does not have permission to access one or more collections.'
              : `Cloud sync failed: ${cloudSyncError}`) : '',
            reservationError || '',
          ].filter(Boolean);
          const uniqueErrors = [...new Set(allErrors)];
          const alertKey = uniqueErrors.join('|');
          if (!uniqueErrors.length || alertKey === dismissedAlertKey) return null;
          return (
            <div className="app-alert app-alert--banner" role="alert">
              <div className="app-alert-copy">
                <span>{uniqueErrors[0]}</span>
                {uniqueErrors.length > 1 && (
                  <small className="app-alert-more">+{uniqueErrors.length - 1} more issue{uniqueErrors.length - 1 === 1 ? '' : 's'}</small>
                )}
              </div>
              <div className="app-alert-actions">
                <button type="button" className="app-alert-btn" onClick={() => window.location.reload()}>Retry</button>
                <button type="button" className="app-alert-dismiss" aria-label="Dismiss error banner" onClick={() => setDismissedAlertKey(alertKey)}>×</button>
              </div>
            </div>
          );
        })()}
        {cloudWorkspaceEnabled && !workspaceReady && <div className="app-status" role="status">Syncing your workspace data…</div>}
        {statusMessage && <div className="app-status" role="status">{statusMessage}</div>}
        {showGuide && <GettingStarted guide={guide} name={mePerson.name} onAction={runGuideAction} onHide={hideGuide} />}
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
        dayRules={dayRules}
        partnerOffers={partnerOffers}
        auditHistory={auditHistory}
        reviews={reviews}
        reviewResponses={reviewResponses}
        onStartBooking={startBookingRequest}
        onMessageListingAgent={startListingConversation}
        onStartOfflineReservation={startOfflineReservation}
        onStartMaintenanceBlock={startMaintenanceBlock}
        onOpenMaintenanceBlock={openMaintenanceBlock}
        onRequestBooking={requestBooking}
        onReserveOfflineDates={reserveOfflineDates}
        onSubmitHoldRequest={submitHoldRequest}
        onStartHoldRequest={openHoldRequest}
        onDownloadICal={downloadICal}
        onCreateMaintenanceBlock={createMaintenanceBlock}
        onRemoveMaintenanceBlock={removeMaintenanceBlock}
        onRespondToReview={respondToReview}
        onRequestDeleteListing={requestDeleteListing}
        bookingError={bookingError}
        isBookingSubmitting={isBookingSubmitting}
        toggleTask={toggleTask}
      />
      <ConfirmDialog
        open={Boolean(deleteConfirmTarget)}
        title={deleteConfirmTarget ? `Delete “${deleteConfirmTarget.name}” permanently?` : ''}
        description={deleteConfirmTarget
          ? `This permanently deletes “${deleteConfirmTarget.name}” from Firestore and immediately removes it from your portfolio, your agent’s catalogue, and the client Explore Stays page.`
          : ''}
        warning={(() => {
          if (!deleteConfirmTarget) return '';
          const activeBookings = reservations.filter(
            (item) => item.listing === deleteConfirmTarget.id
              && !['cancelled', 'declined'].includes(String(item.status || '').toLowerCase()),
          ).length;
          const bookingNote = activeBookings
            ? ` There ${activeBookings === 1 ? 'is 1 booking record' : `are ${activeBookings} booking records`} linked to this property.`
            : '';
          return `This action is permanent and irreversible. Your linked agent will be notified automatically.${bookingNote}`;
        })()}
        confirmLabel="Delete permanently"
        busy={deletingListing}
        onConfirm={confirmDeleteListing}
        onCancel={() => { if (!deletingListing) setDeleteConfirmTarget(null); }}
      />
      <BottomNav
        currentRole={currentRole}
        activeView={activeView}
        go={go}
        isSidebarOpen={isSidebarOpen}
        onOpenMore={() => setIsSidebarOpen((open) => !open)}
        unreadBadge={currentRole === 'agent'
          ? conversationThreads.reduce((count, thread) => count + (thread.unread || 0), 0)
          : unreadNotifications}
      />
      <OfflineIndicator />
    </div>
  );
}

export default App;
