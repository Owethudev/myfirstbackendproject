import {
  type FormEvent,
  type TouchEvent,
  Suspense,
  lazy,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ArrowUp, Plus } from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
  useNavigate,
} from "react-router-dom";
import "./App.css";
import "./design-system.css";
import { AppTour, type TourResult } from "./components/AppTour.tsx";
import { AuthView } from "./components/AuthView.tsx";
import { EventFeed } from "./components/EventFeed.tsx";
import { Feed } from "./components/Feed.tsx";
import { NotFoundPage, PageLoading } from "./components/PageStates.tsx";
import { RouteErrorBoundary } from "./components/RouteErrorBoundary.tsx";
import { Header } from "./components/Header.tsx";
import { SiteFooter } from "./components/SiteFooter.tsx";
import { CommunityNav } from "./components/CommunityNav.tsx";
import { buildApiUrl, getApiErrorMessage, parseJsonResponse } from "./api.ts";
import { authService } from "./services/authService.ts";
import { apiClient } from "./services/apiClient.ts";
import {
  clearAuthState,
  getSessionIdentity,
  getStoredToken,
  getStoredUser,
  persistAuthState,
} from "./services/sessionManager.ts";
import { usePaginatedFeed } from "./hooks/usePaginatedFeed.ts";
import { useAuth } from "./hooks/useAuth.ts";
import { useSessionTimeout } from "./hooks/useSessionTimeout.ts";
import { getTrackedPage, recordSiteVisit } from "./services/siteVisitTracker.ts";
import { dismissMobileKeyboard, isMobileViewportZoomed, resetMobilePagePosition } from "./services/mobileViewport.ts";
import { hasCompletedAppTour } from "./services/appTour.ts";
import type {
  AuthForm,
  AuthMode,
  EventForm,
  EventItem,
  PostForm,
  PostItem,
  UserProfile,
} from "./types.ts";

const SupportPage = lazy(() => import("./components/HelpCenter.tsx").then((module) => ({ default: module.SupportPage })));
const BlogPage = lazy(() => import("./components/HelpCenter.tsx").then((module) => ({ default: module.BlogPage })));
const FaqPage = lazy(() => import("./components/HelpCenter.tsx").then((module) => ({ default: module.FaqPage })));
const SavedProjectsPage = lazy(() => import("./components/SavedProjectsPage.tsx").then((module) => ({ default: module.SavedProjectsPage })));
const ForgotPasswordPage = lazy(() => import("./components/ForgotPasswordPage.tsx").then((module) => ({ default: module.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import("./components/ResetPasswordPage.tsx").then((module) => ({ default: module.ResetPasswordPage })));
const GroupCreationPage = lazy(() => import("./components/GroupCreationPage.tsx").then((module) => ({ default: module.GroupCreationPage })));
const GroupDetailsPage = lazy(() => import("./components/GroupDetailsPage.tsx").then((module) => ({ default: module.GroupDetailsPage })));
const TechJobsPage = lazy(() => import("./components/TechJobsPage.tsx").then((module) => ({ default: module.TechJobsPage })));
const ProjectDetailsPage = lazy(() => import("./components/ProjectDetailsPage.tsx").then((module) => ({ default: module.ProjectDetailsPage })));
const GroupInvitationPage = lazy(() => import("./components/GroupInvitationPage.tsx").then((module) => ({ default: module.GroupInvitationPage })));
const GroupDiscoveryPage = lazy(() => import("./components/GroupDiscoveryPage.tsx").then((module) => ({ default: module.GroupDiscoveryPage })));
const NotificationsPage = lazy(() => import("./components/NotificationsPage.tsx").then((module) => ({ default: module.NotificationsPage })));
const AdminDashboard = lazy(() => import("./components/AdminDashboard.tsx").then((module) => ({ default: module.AdminDashboard })));
const ProfileDrawer = lazy(() => import("./components/ProfileDrawer.tsx").then((module) => ({ default: module.ProfileDrawer })));

const EMPTY_AUTH_FORM: AuthForm = {
  username: "",
  email: "",
  password: "",
};

const EMPTY_POST_FORM: PostForm = {
  name: "",
  description: "",
  portfolio: "",
};

const EMPTY_EVENT_FORM: EventForm = {
  name: "",
  location: "",
  theme: "",
  time: "",
};

type FeedLayout = "current" | "grid";
const FEED_LAYOUT_KEY = "snpl:feed-layout";

const getSavedFeedLayout = (): FeedLayout => {
  try {
    return window.localStorage.getItem(FEED_LAYOUT_KEY) === "current" ? "current" : "grid";
  } catch {
    return "grid";
  }
};

function AppShell({
  isGuest,
  setIsGuest,
  initialFeed = "projects",
}: {
  isGuest: boolean;
  setIsGuest: (value: boolean) => void;
  initialFeed?: "projects" | "events";
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [mode, setMode] = useState<AuthMode>("login");
  const [form, setForm] = useState<AuthForm>(EMPTY_AUTH_FORM);
  const { user, hasSession, message, signOut, setMessage } = useAuth();
  const wasSignedIn = useRef(Boolean(user));
  useLayoutEffect(() => {
    if (user && !wasSignedIn.current) resetMobilePagePosition();
    wasSignedIn.current = Boolean(user);
  }, [user]);
  const [localMessage, setLocalMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const pendingAuthSubmission = useRef(false);
  const [postForm, setPostForm] = useState<PostForm>(EMPTY_POST_FORM);
  const [eventForm, setEventForm] = useState<EventForm>(EMPTY_EVENT_FORM);
  const [composerMessage, setComposerMessage] = useState("");
  // Per-composer locks are session scoped so an obsolete completion cannot
  // unlock a newer member's publishing request.
  const pendingPost = useRef<string | null>(null);
  const pendingEvent = useRef<string | null>(null);
  const [publishingPostFor, setPublishingPostFor] = useState<string | null>(null);
  const [publishingEventFor, setPublishingEventFor] = useState<string | null>(null);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [hasOpenedProfile, setHasOpenedProfile] = useState(false);
  const composerIdentity = getSessionIdentity();
  const [draftOwner, setDraftOwner] = useState(composerIdentity);
  // Clear private drafts before rendering a different session; updating a
  // member's profile or migrating their legacy credentials preserves the draft.
  if (draftOwner !== composerIdentity) {
    setDraftOwner(composerIdentity);
    setPostForm(EMPTY_POST_FORM);
    setEventForm(EMPTY_EVENT_FORM);
    setComposerMessage("");
    setIsProfileMenuOpen(false);
    setHasOpenedProfile(false);
  }
  const [isPaused, setIsPaused] = useState(false);
  const pullGesture = useRef<{ origin: number; distance: number } | null>(null);
  const [activeFeed, setActiveFeed] = useState<"projects" | "events">(initialFeed);
  const [feedLayout, setFeedLayout] = useState(getSavedFeedLayout);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchScope, setSearchScope] = useState<"projects" | "events">(
    "projects",
  );
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);
  const appliedSearch = isSearchOpen ? debouncedSearch : "";
  const projectQuery = activeFeed === "projects" ? appliedSearch : "";
  const eventQuery = activeFeed === "events" ? appliedSearch : "";
  const postFeed = usePaginatedFeed<PostItem>("/api/v1/posts/getPosts", 6, projectQuery, user?.id);
  const eventFeed = usePaginatedFeed<EventItem>("/api/v1/events/getEvents", 12, eventQuery, user?.id);
  const loadPostPage = postFeed.loadPage;
  const loadEventPage = eventFeed.loadPage;
  const loadActivePage = activeFeed === "projects" ? loadPostPage : loadEventPage;
  const canBrowse = Boolean(user || isGuest);
  const { items: posts } = postFeed;
  const { items: events } = eventFeed;
  const [dismissedTourFor, setDismissedTourFor] = useState<string | null>(null);
  const tourIdentity = user ? `user:${user.id || user.username}` : "guest";
  const replayTour = new URLSearchParams(location.search).get("tour") === "1";
  const isTourActive = (user ? hasSession : isGuest)
    && (replayTour || (dismissedTourFor !== tourIdentity && !hasCompletedAppTour(user)));

  useSessionTimeout(Boolean(user && hasSession), () => {
    signOut();
  });

  const selectFeedLayout = (layout: FeedLayout) => {
    setFeedLayout(layout);
    try {
      window.localStorage.setItem(FEED_LAYOUT_KEY, layout);
    } catch {
      // The layout still changes for this visit when storage is blocked.
    }
  };

  const finishTour = (result?: TourResult) => {
    setDismissedTourFor(tourIdentity);
    if (result) selectFeedLayout(result.layout);

    const target = result?.destination;
    if (target && target !== location.pathname) {
      const labels = { "/": "Feed", "/events": "Events", "/tech-jobs": "Tech Jobs", "/groups": "Groups" };
      document.querySelector<HTMLButtonElement>(`[data-tour='community-nav'] button[aria-label="${labels[target]}"]`)
        ?.focus({ preventScroll: true });
      navigate(target, { replace: replayTour });
    } else {
      if (replayTour) {
        const query = new URLSearchParams(location.search);
        query.delete("tour");
        const search = query.toString();
        navigate({ pathname: location.pathname, search: search ? `?${search}` : "", hash: location.hash }, { replace: true });
      }
      document.querySelector<HTMLButtonElement>("[data-tour='header-tools'] .header-search-toggle")
        ?.focus({ preventScroll: true });
    }
  };

  const selectFeed = (feed: "projects" | "events") => {
    setActiveFeed(feed);
  };

  const openProfileMenu = () => {
    setHasOpenedProfile(true);
    setIsProfileMenuOpen(true);
  };

  const clearSearch = () => {
    setSearchTerm("");
    setDebouncedSearch("");
    setIsSearchOpen(false);
  };

  const resetAuthState = (nextMessage = "", shouldResetForm = true) => {
    clearSearch();
    setIsGuest(false);
    setMode("login");
    if (shouldResetForm) {
      setForm(EMPTY_AUTH_FORM);
    }
    setIsProfileMenuOpen(false);
    setLocalMessage(nextMessage);
    setMessage(nextMessage);
    if (!nextMessage) {
      clearAuthState();
    }
  };

  useEffect(() => {
    if (getStoredToken()) {
      void authService.fetchJson("/api/v1/users/session").catch(() => undefined);
    }
  }, [user?.id]);

  const browsingAsGuest = isGuest && !user && !hasSession;
  useEffect(() => {
    if (!canBrowse) return;
    const controller = new AbortController();
    void loadActivePage(1, false, { initialGuest: browsingAsGuest, signal: controller.signal });
    return () => controller.abort();
  }, [browsingAsGuest, canBrowse, loadActivePage]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // A second submit can arrive before React disables the button.
    if (pendingAuthSubmission.current) return;
    pendingAuthSubmission.current = true;
    const authForm = event.currentTarget;
    setLoading(true);
    setMessage("");

    try {
      let data: {
        message?: string;
        user?: unknown;
      };

      if (mode === "login") {
        data = await authService.login({ email: form.email, password: form.password });
      } else {
        const response = await fetch(buildApiUrl("/api/v1/users/register"), {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            username: form.username,
            email: form.email,
            password: form.password,
          }),
        });
        data = await parseJsonResponse<{ message?: string; user?: unknown }>(response);
        if (!response.ok) {
          throw new Error(getApiErrorMessage(data, "Request failed"));
        }
      }

      if (mode === "signup") {
        resetAuthState(
          data.message ||
            "Account created. Please verify your email before logging in.",
        );
        return;
      }

      if (data.user) {
        dismissMobileKeyboard(authForm);
        setIsGuest(false);
        setLocalMessage(data.message || "");
        setMessage(data.message || "");
        persistAuthState(data.user as UserProfile);
        window.dispatchEvent(new Event("auth:state-changed"));
      }
    } catch (error) {
      setLocalMessage(
        error instanceof Error ? error.message : "Something went wrong",
      );
      setMessage(
        error instanceof Error ? error.message : "Something went wrong",
      );
    } finally {
      pendingAuthSubmission.current = false;
      setLoading(false);
    }
  };

  const handlePostSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const sessionIsCurrent = () => getSessionIdentity() === composerIdentity;
    if (!user || !sessionIsCurrent() || pendingPost.current === composerIdentity) return;
    pendingPost.current = composerIdentity;
    setPublishingPostFor(composerIdentity);
    setComposerMessage("");
    setMessage("");

    try {
      const data = await apiClient.post("/api/v1/posts/create", {
          name: postForm.name,
          description: postForm.description,
          portfolio: postForm.portfolio,
          author: user.username,
      });

      if (!sessionIsCurrent()) return;
      setPostForm(EMPTY_POST_FORM);
      await postFeed.loadPage();
      if (!sessionIsCurrent()) return;
      setComposerMessage(data.message || "Post created successfully");
      setMessage(data.message || "Post created successfully");
    } catch (error) {
      if (!sessionIsCurrent()) return;
      console.error("handlePostSubmit error:", error);
      const feedback = error instanceof Error ? error.message : "Unable to create post";
      setComposerMessage(feedback);
      setMessage(feedback);
    } finally {
      if (pendingPost.current === composerIdentity) {
        pendingPost.current = null;
        setPublishingPostFor(null);
      }
    }
  };

  const handleEventSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const sessionIsCurrent = () => getSessionIdentity() === composerIdentity;
    if (!user || !sessionIsCurrent() || pendingEvent.current === composerIdentity) return;
    pendingEvent.current = composerIdentity;
    setPublishingEventFor(composerIdentity);
    setComposerMessage("");
    setMessage("");

    try {
      const data = await apiClient.post("/api/v1/events/create", {
          name: eventForm.name,
          location: eventForm.location,
          theme: eventForm.theme,
          time: eventForm.time,
          eventAt: new Date(eventForm.time).toISOString(),
          author: user.username,
      });

      if (!sessionIsCurrent()) return;
      setEventForm(EMPTY_EVENT_FORM);
      await eventFeed.loadPage();
      if (!sessionIsCurrent()) return;
      setComposerMessage(data.message || "Event created successfully");
      setMessage(data.message || "Event created successfully");
    } catch (error) {
      if (!sessionIsCurrent()) return;
      const feedback = error instanceof Error ? error.message : "Unable to create event";
      setComposerMessage(feedback);
      setMessage(feedback);
    } finally {
      if (pendingEvent.current === composerIdentity) {
        pendingEvent.current = null;
        setPublishingEventFor(null);
      }
    }
  };

  const handleLogout = async () => {
    if (!user) {
      resetAuthState();
      return;
    }

    try {
      await authService.logout();
      resetAuthState("You have been logged out.");
    } catch (error) {
      resetAuthState(error instanceof Error ? error.message : "Logout failed");
    }
  };

  const handleLogoutEverywhere = async () => {
    if (!user) {
      resetAuthState();
      return;
    }

    const confirmed = window.confirm(
      "This will sign you out from all devices and sessions. Continue?",
    );
    if (!confirmed) {
      return;
    }

    try {
      await authService.logout({ logoutAll: true });
      resetAuthState("You have been logged out from all sessions.");
    } catch (error) {
      resetAuthState(
        error instanceof Error ? error.message : "Logout everywhere failed",
      );
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (!user) return;
    const confirmed = window.confirm(
      "Delete this post? This action cannot be undone.",
    );
    if (!confirmed) return;

    try {
      const data = await apiClient.del(
        `/api/v1/posts/delete/${postId}`,
        {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: user.username }),
        },
      );
      // This removes the deleted post right away from the screen.
      postFeed.removeItem(postId);
      setMessage(data.message || "Post deleted");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Delete failed");
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (!user) return;
    const confirmed = window.confirm(
      "Delete this event? This action cannot be undone.",
    );
    if (!confirmed) return;

    try {
      const data = await apiClient.del(
        `/api/v1/events/delete/${eventId}`,
        {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: user.username }),
        },
      );
      eventFeed.removeItem(eventId);
      setMessage(data.message || "Event deleted");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Delete failed");
    }
  };

  const handleTouchStart = (event: TouchEvent<HTMLElement>) => {
    const origin = event.touches[0]?.clientY;
    pullGesture.current = canBrowse && event.touches.length === 1 && window.scrollY === 0 &&
      !isMobileViewportZoomed() && typeof origin === "number"
      ? { origin, distance: 0 }
      : null;
  };

  const handleTouchMove = (event: TouchEvent<HTMLElement>) => {
    const gesture = pullGesture.current;
    const currentY = event.touches[0]?.clientY;
    if (event.touches.length !== 1 || window.scrollY !== 0 || isMobileViewportZoomed()) pullGesture.current = null;
    else if (gesture && typeof currentY === "number") gesture.distance = Math.max(0, currentY - gesture.origin);
  };

  const handleTouchEnd = () => {
    const gesture = pullGesture.current;
    pullGesture.current = null;
    if (canBrowse && gesture && gesture.distance > 90 && !isMobileViewportZoomed()) void loadActivePage(1);
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <div className="app-shell">
      <Header
        user={user}
        isGuest={isGuest}
        searchScope={searchScope}
        searchTerm={searchTerm}
        isSearchOpen={isSearchOpen}
        onSearchScopeChange={(scope) => {
          setSearchScope(scope);
          setActiveFeed(scope);
          setIsSearchOpen(true);
          selectFeed(scope);
        }}
        onSearchTermChange={setSearchTerm}
        onToggleSearch={() => {
          if (isSearchOpen) {
            clearSearch();
          } else {
            setSearchScope(activeFeed);
            setIsSearchOpen(true);
          }
        }}
        onOpenProfile={openProfileMenu}
        onLeaveGuest={() => {
          setIsGuest(false);
          clearSearch();
          setLocalMessage("");
        }}
      />

      <main
        className="app-main"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => { pullGesture.current = null; }}
      >
        <AnimatePresence mode="wait" initial={false}>
          {!user && !isGuest ? (
            <motion.div
              key="auth"
              className="state-transition"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24 }}
            >
              <AuthView
                mode={mode}
                form={form}
                message={message || localMessage}
                loading={loading}
                isPaused={isPaused}
                onModeChange={(nextMode) => {
                  if (!pendingAuthSubmission.current) setMode(nextMode);
                }}
                onFormChange={(nextForm) => {
                  if (!pendingAuthSubmission.current) setForm(nextForm);
                }}
                onSubmit={handleSubmit}
                onPauseChange={setIsPaused}
                onContinueAsGuest={() => {
                  setIsGuest(true);
                  setLocalMessage("");
                  setMessage("");
                }}
              />
            </motion.div>
          ) : (
            <motion.div
              key="community"
              className="state-transition"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24 }}
            >
            {user && hasOpenedProfile ? (
              <Suspense fallback={null}>
                <ProfileDrawer
                  user={user}
                  isOpen={isProfileMenuOpen}
                  activeFeed={activeFeed}
                  postForm={postForm}
                  eventForm={eventForm}
                  message={message || composerMessage || localMessage}
                  onClose={() => setIsProfileMenuOpen(false)}
                  publishingPost={publishingPostFor === composerIdentity}
                  publishingEvent={publishingEventFor === composerIdentity}
                  onPostFormChange={(next) => {
                    if (getSessionIdentity() === composerIdentity && pendingPost.current !== composerIdentity) setPostForm(next);
                  }}
                  onEventFormChange={(next) => {
                    if (getSessionIdentity() === composerIdentity && pendingEvent.current !== composerIdentity) setEventForm(next);
                  }}
                  onPostSubmit={handlePostSubmit}
                  onEventSubmit={handleEventSubmit}
                  onLogout={handleLogout}
                  onLogoutEverywhere={handleLogoutEverywhere}
                />
              </Suspense>
            ) : null}
            <AnimatePresence mode="wait" initial={false}>
              {activeFeed === "projects" ? (
                <motion.div
                  key="projects"
                  className="feed-state-transition"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                >
                <Feed
                  key={user?.id ?? "guest"}
                  posts={posts}
                  isSearching={Boolean(projectQuery)}
                  user={user}
                  viewMode={feedLayout}
                  requestState={postFeed.requestState}
                  onRetry={() => void postFeed.loadPage()}
                  onViewModeChange={selectFeedLayout}
                  onDeletePost={handleDeletePost}
                  onCommentCountChange={(postId, count) =>
                    postFeed.updateItem(postId, { commentCount: count })
                  }
                />
                {postFeed.hasNextPage ? (
                  <div className="load-more-wrap">
                    {postFeed.loadMoreError ? (
                      <p className="load-more-error" role="alert">{postFeed.loadMoreError}</p>
                    ) : null}
                    <button
                      type="button"
                      disabled={
                        postFeed.loadingMore ||
                        postFeed.requestState.status !== "ready"
                      }
                      onClick={() =>
                        void postFeed.loadPage(postFeed.currentPage + 1, true)
                      }
                      className="load-more-button"
                    >
                      {postFeed.loadingMore ? "Loading..." : postFeed.loadMoreError ? "Retry loading more" : "Load more"}
                    </button>
                  </div>
                ) : null}
                </motion.div>
              ) : (
                <motion.div
                  key="events"
                  className="feed-state-transition"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                >
                <EventFeed
                  events={events}
                  isSearching={Boolean(eventQuery)}
                  user={user}
                  viewMode={feedLayout}
                  requestState={eventFeed.requestState}
                  onRetry={() => void eventFeed.loadPage()}
                  onViewModeChange={selectFeedLayout}
                  onDeleteEvent={handleDeleteEvent}
                />
                {eventFeed.hasNextPage ? (
                  <div className="load-more-wrap">
                    {eventFeed.loadMoreError ? (
                      <p className="load-more-error" role="alert">{eventFeed.loadMoreError}</p>
                    ) : null}
                    <button
                      type="button"
                      disabled={
                        eventFeed.loadingMore ||
                        eventFeed.requestState.status !== "ready"
                      }
                      onClick={() =>
                        void eventFeed.loadPage(eventFeed.currentPage + 1, true)
                      }
                      className="load-more-button"
                    >
                      {eventFeed.loadingMore ? "Loading..." : eventFeed.loadMoreError ? "Retry loading more" : "Load more"}
                    </button>
                  </div>
                ) : null}
                </motion.div>
              )}
            </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {user || isGuest ? (
        <div className="floating-action-stack">
          {user ? (
            <button
              type="button"
              onClick={openProfileMenu}
              className="quick-create-action"
              aria-label={activeFeed === "events" ? "Create event" : "Create project"}
              title={activeFeed === "events" ? "Create event" : "Create project"}
            >
              <Plus size={19} aria-hidden="true" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={scrollToTop}
            className="return-top"
            aria-label="Return to top"
          >
            <ArrowUp size={18} />
          </button>
        </div>
      ) : null}

      {isTourActive ? (
        // First entry must not depend on a second download for the optional tour.
        <RouteErrorBoundary key={tourIdentity} fallback={null}>
          <AppTour user={user} initialLayout={feedLayout} initialDestination={initialFeed} onFinish={finishTour} />
        </RouteErrorBoundary>
      ) : null}

    </div>
  );
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const storedUser = getStoredUser();
  const isAdmin = storedUser?.role === "admin";

  if (!storedUser) {
    return <Navigate to="/" replace />;
  }

  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}

export function AppRoutes() {
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const routeContent = useRef<HTMLDivElement>(null);
  const trackedPage = getTrackedPage(location.pathname);
  const isHelpRoute = /^\/(support(?:\/blog)?|faq)\/?$/.test(location.pathname);
  const [isGuest, setIsGuest] = useState(false);
  const { user } = useAuth();
  const isPublicGroupsRoute = location.pathname.startsWith("/groups");
  const isTechJobsRoute = /^\/tech-jobs\/?$/.test(location.pathname);
  const isPublicProjectRoute = location.pathname.startsWith("/projects/");
  const isPublicCommunityRoute = isPublicGroupsRoute || isPublicProjectRoute || isTechJobsRoute;
  const hasEnteredApp = Boolean(user || isGuest || isPublicCommunityRoute || location.pathname === "/admin");

  const showCommunityNav = hasEnteredApp && !isHelpRoute;

  useEffect(() => {
    // Public help and jobs work even after a request from the previous page expires.
    if (isHelpRoute || isTechJobsRoute) return;
    const redirectToLogin = () => navigate("/", { replace: true });
    window.addEventListener("auth:session-expired", redirectToLogin);
    return () => window.removeEventListener("auth:session-expired", redirectToLogin);
  }, [isHelpRoute, isTechJobsRoute, navigate]);

  useEffect(() => {
    if (trackedPage) void recordSiteVisit(trackedPage);
  }, [trackedPage]);

  useLayoutEffect(() => {
    const previousPage = routeContent.current;
    return () => { if (previousPage) dismissMobileKeyboard(previousPage); };
  }, [location.pathname]);

  useEffect(() => {
    if (navigationType !== "POP" && !location.hash) resetMobilePagePosition();
  }, [location.pathname, location.hash, navigationType]);

  return (
    <>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={location.pathname}
          className={isHelpRoute ? "route-transition route-transition--help" : "route-transition"}
          ref={routeContent}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        >
          <RouteErrorBoundary>
            <Suspense fallback={<PageLoading />}>
              <Routes location={location}>
                <Route path="/" element={<AppShell isGuest={isGuest} setIsGuest={setIsGuest} />} />
                <Route path="/events" element={<AppShell isGuest={isGuest} setIsGuest={setIsGuest} initialFeed="events" />} />
                <Route path="/tech-jobs" element={<TechJobsPage />} />
                <Route path="/support" element={<SupportPage />} />
                <Route path="/support/blog" element={<BlogPage />} />
                <Route path="/faq" element={<FaqPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
                <Route path="/saved-projects" element={user ? <SavedProjectsPage key={user.id} /> : <Navigate to="/" replace />} />
                <Route path="/notifications" element={user ? <NotificationsPage user={user} /> : <Navigate to="/" replace />} />
                <Route path="/groups" element={<GroupDiscoveryPage />} />
                <Route path="/groups/invitations/:invitationId" element={<GroupInvitationPage />} />
                <Route
                  path="/groups/new"
                  element={user ? <GroupCreationPage key={user.id} /> : <Navigate to="/" replace />}
                />
                <Route path="/groups/:groupId" element={<GroupDetailsPage />} />
                <Route path="/projects/:projectId" element={<ProjectDetailsPage user={user} onBrowseFeed={() => setIsGuest(true)} />} />
                <Route
                  path="/admin"
                  element={
                    <AdminRoute>
                      <AdminDashboard />
                    </AdminRoute>
                  }
                />
                <Route path="*" element={<NotFoundPage onBrowseFeed={() => setIsGuest(true)} />} />
              </Routes>
            </Suspense>
          </RouteErrorBoundary>
        </motion.div>
      </AnimatePresence>
      <SiteFooter hasBottomNavigation={showCommunityNav} />
      {showCommunityNav ? <CommunityNav user={user} onBrowseFeeds={!user && !isGuest && isPublicCommunityRoute ? () => setIsGuest(true) : undefined} /> : null}
    </>
  );
}

function App() {
  // Routing stays here so the smaller page parts do not need to know about routes.
  return (
    <MotionConfig reducedMotion="user">
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </MotionConfig>
  );
}

export default App;
