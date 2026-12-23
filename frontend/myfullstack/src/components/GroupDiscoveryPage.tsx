import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Plus, Search, Users } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { withCommunityRequestDeadline } from "../api.ts";
import { apiClient } from "../services/apiClient.ts";
import { useAuth } from "../hooks/useAuth.ts";
import { StateNotice, StateSkeleton } from "./PageStates.tsx";

type PublicGroup = {
  id: string;
  name: string;
  description: string;
  category: string;
  targetAmount: number;
  currency: string;
  currentMemberCount: number;
  maxMembers: number;
  owner: { username: string } | null;
  status: string;
  createdAt: string;
};

type DiscoveryResponse = {
  data: PublicGroup[];
  pagination: { page: number; limit: number; total: number; pages: number };
};

export function GroupDiscoveryPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const view = user && searchParams.get("view") === "mine" ? "mine" : "discover";
  const [searchInput, setSearchInput] = useState("");
  const [categoryInput, setCategoryInput] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  const [loaded, setLoaded] = useState<{ key: string; result?: DiscoveryResponse; error?: string } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const pageHeading = useRef<HTMLHeadingElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const requestKey = JSON.stringify({ page, search, category, refreshKey, view });
  const loading = loaded?.key !== requestKey;
  const result = loaded?.key === requestKey ? loaded.result ?? null : null;
  const error = loaded?.key === requestKey ? loaded.error ?? "" : "";

  useEffect(() => {
    let isMounted = true;
    const params = new URLSearchParams({ page: String(page), limit: "12" });
    if (search) params.set("search", search);
    if (category) params.set("category", category);
    const endpoint = view === "mine" ? "/api/v1/groups/mine" : "/api/v1/groups";
    void withCommunityRequestDeadline((signal) =>
      apiClient.get(`${endpoint}?${params.toString()}`, { signal }),
    )
      .then((response) => {
        const result = response as Partial<DiscoveryResponse> | null;
        if (!Array.isArray(result?.data) || typeof result.pagination?.total !== "number"
          || typeof result.pagination.pages !== "number") {
          throw new Error("Unable to load groups. Please try again.");
        }
        if (isMounted) setLoaded({ key: requestKey, result: result as DiscoveryResponse });
      })
      .catch((requestError: unknown) => {
        if (isMounted) setLoaded({ key: requestKey, error: requestError instanceof Error ? requestError.message : "Unable to load groups." });
      });
    return () => { isMounted = false; };
  }, [page, search, category, refreshKey, requestKey, view]);

  const retry = () => {
    pageHeading.current?.focus();
    setRefreshKey((value) => value + 1);
  };

  const selectView = (nextView: "discover" | "mine") => {
    setPage(1);
    setSearchParams(nextView === "mine" ? { view: "mine" } : {}, { replace: false });
  };

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
    setCategory(categoryInput.trim());
  };

  const clearFilters = () => {
    setSearchInput("");
    setCategoryInput("");
    setSearch("");
    setCategory("");
    setPage(1);
    searchField.current?.focus();
  };

  return (
    <main className="group-page-shell">
      <div className="group-page-topbar">
        <Link className="group-back-link" to="/"><ArrowLeft size={16} /> Back to SNPL PORT</Link>
        <span className="group-page-brand">SNPL <span>GROUPS</span></span>
      </div>
      <section className="group-discovery-content" aria-labelledby="group-discovery-title">
        <div className="group-discovery-heading">
          <p className="group-form-eyebrow">Find your people</p>
          <h1 id="group-discovery-title" ref={pageHeading} tabIndex={-1}>{view === "mine" ? "My groups" : "Discover groups"}</h1>
          <p>{view === "mine" ? "See the groups where you are an approved member." : "Explore public groups and request to join one that fits your plans."}</p>
          {user ? (
            <div className="group-discovery-actions">
              <nav className="group-view-tabs" aria-label="Group views">
                <button type="button" aria-pressed={view === "discover"} onClick={() => selectView("discover")}>Discover groups</button>
                <button type="button" aria-pressed={view === "mine"} onClick={() => selectView("mine")}>My groups</button>
              </nav>
              <Link className="group-create-link" to="/groups/new"><Plus size={17} aria-hidden="true" /> Create group</Link>
            </div>
          ) : null}
        </div>

        <form className="group-filter-form" onSubmit={applyFilters} role="search">
          <label htmlFor="group-search">Search groups</label>
          <div className="group-filter-controls">
            <div className="group-search-input-wrap"><Search size={17} aria-hidden="true" /><input id="group-search" ref={searchField} value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search by group name" maxLength={80} /></div>
            <label className="sr-only" htmlFor="group-category">Filter by category</label>
            <input id="group-category" value={categoryInput} onChange={(event) => setCategoryInput(event.target.value)} placeholder="Category" maxLength={64} />
            <button className="group-filter-button" type="submit">Search</button>
          </div>
        </form>

        {error ? (
          <StateNotice variant="error" title="Groups unavailable" message={error}>
            <button className="group-filter-button" type="button" onClick={retry}>Try again</button>
          </StateNotice>
        ) : null}
        {loading ? <StateSkeleton label={view === "mine" ? "Loading your groups…" : "Loading groups…"} layout="groups" count={3} /> : null}
        {!loading && !error && result?.data.length === 0 ? (
          <StateNotice
            icon={Users}
            title={view === "mine" ? "You’re not in any groups yet" : "No groups found"}
            message={view === "mine" ? "Explore groups and request to join one, or create a group of your own." : "Try a different name or category."}
          >
            {view === "mine"
              ? <button className="group-filter-button" type="button" onClick={() => selectView("discover")}>Discover groups</button>
              : <button className="group-filter-button" type="button" onClick={clearFilters}>Clear filters</button>}
          </StateNotice>
        ) : null}

        {!loading && !error && result?.data.length ? <>
          <p className="group-result-count">{result.pagination.total} {result.pagination.total === 1 ? "group" : "groups"} {view === "mine" ? "you’re in" : "available"}</p>
          <div className="group-discovery-grid">
            {result.data.map((group) => (
              <article className="group-discovery-card" key={group.id}>
                <div className="group-card-topline"><span className="group-category-pill">{group.category}</span><span className="group-status-label">{group.status.toLowerCase()}</span></div>
                <h2>{group.name}</h2>
                <p className="group-card-description">{group.description || "No description provided."}</p>
                <p className="group-card-owner">Organised by <strong>{group.owner?.username ?? "SNPL member"}</strong></p>
                <div className="group-card-stats">
                  <span><Users size={16} aria-hidden="true" /> {group.currentMemberCount}/{group.maxMembers} members</span>
                  <span>{new Intl.NumberFormat("en-ZA", { style: "currency", currency: group.currency }).format(group.targetAmount)}</span>
                </div>
                <Link className="group-card-action" to={`/groups/${encodeURIComponent(group.id)}`}>View group <ArrowRight size={16} /></Link>
              </article>
            ))}
          </div>
          {result.pagination.pages > 1 ? <nav className="group-pagination" aria-label="Group pages">
            <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1 || loading}><ArrowLeft size={15} /> Previous</button>
            <span>Page {page} of {result.pagination.pages}</span>
            <button type="button" onClick={() => setPage((value) => Math.min(result.pagination.pages, value + 1))} disabled={page >= result.pagination.pages || loading}>Next <ArrowRight size={15} /></button>
          </nav> : null}
        </> : null}
      </section>
    </main>
  );
}
