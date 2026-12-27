import { useRef, useState, type FormEvent } from "react";
import { Search, UserPlus } from "lucide-react";
import { apiClient } from "../services/apiClient.ts";

type Candidate = { id: string; username: string };

const isCandidate = (value: unknown): value is Candidate => {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<Candidate>;
  return typeof candidate.id === "string" && Boolean(candidate.id.trim())
    && typeof candidate.username === "string" && Boolean(candidate.username.trim());
};

const UNCONFIRMED_INVITATION = "Your invitation could not be confirmed. Search again to check whether the member is still available before trying again.";

export function GroupInvitePanel({ groupId }: { groupId: string }) {
  const [search, setSearch] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [resultsFor, setResultsFor] = useState("");
  const [resultsConfirmed, setResultsConfirmed] = useState(false);
  const operation = useRef(false);
  const searchField = useRef<HTMLInputElement>(null);
  const shownCandidates = search.trim() === resultsFor ? candidates : [];
  const canInvite = resultsConfirmed && search.trim() === resultsFor && !searching && !busyId;

  const searchUsers = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (operation.current) return;
    const term = search.trim();
    if (term.length < 2 || term.length > 40) {
      setError("Enter at least 2 characters to search.");
      return;
    }
    operation.current = true;
    searchField.current?.focus({ preventScroll: true });
    setSearching(true);
    setResultsConfirmed(false);
    setError("");
    setMessage("");
    try {
      const response = await apiClient.get(`/api/v1/groups/${encodeURIComponent(groupId)}/invite-candidates?search=${encodeURIComponent(term)}`) as { success?: boolean; data?: unknown };
      if (response?.success !== true || !Array.isArray(response.data)
        || !response.data.every(isCandidate)
        || new Set(response.data.map((candidate) => candidate.id)).size !== response.data.length) {
        throw new Error("Unable to search SNPL users. Please try again.");
      }
      setCandidates(response.data);
      setResultsFor(term);
      setResultsConfirmed(true);
      if (response.data.length === 0) setMessage("No verified SNPL users found for that name.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to search SNPL users.");
    } finally {
      operation.current = false;
      setSearching(false);
    }
  };

  const invite = async (candidate: Candidate) => {
    if (operation.current || !canInvite || !shownCandidates.some((entry) => entry.id === candidate.id)) return;
    operation.current = true;
    searchField.current?.focus({ preventScroll: true });
    setBusyId(candidate.id);
    setError("");
    setMessage("");
    try {
      const response = await apiClient.post(`/api/v1/groups/${encodeURIComponent(groupId)}/invitations`, { userId: candidate.id }) as { success?: boolean; data?: { id?: unknown; status?: unknown; emailStatus?: unknown } };
      const receipt = response?.data;
      if (response?.success !== true || typeof receipt?.id !== "string" || !receipt.id.trim()
        || receipt.status !== "PENDING" || (receipt.emailStatus !== "SENT" && receipt.emailStatus !== "FAILED")) {
        throw new Error(UNCONFIRMED_INVITATION);
      }
      setCandidates((current) => current.filter((entry) => entry.id !== candidate.id));
      setMessage(receipt.emailStatus === "SENT" ? "Invitation sent by email and in-app notification."
        : "In-app invitation sent. Email delivery failed; the user can still respond in SNPL PORT.");
    } catch (requestError) {
      // The response may have been interrupted after creation; require an eligibility read first.
      setResultsConfirmed(false);
      setError(requestError instanceof Error && requestError.message === UNCONFIRMED_INVITATION
        ? UNCONFIRMED_INVITATION
        : `${requestError instanceof Error ? requestError.message : "Unable to send invitation."} Search again before retrying.`);
    } finally {
      operation.current = false;
      setBusyId("");
    }
  };

  return <section className="group-invite-panel" aria-labelledby="group-invite-title">
    <h2 id="group-invite-title">Invite an SNPL member</h2>
    <p>Search by username. Only verified, active SNPL accounts are listed.</p>
    <form className="group-invite-search" onSubmit={(event) => void searchUsers(event)} role="search">
      <label htmlFor="group-invite-search">Member username</label>
      <div><input id="group-invite-search" value={search} ref={searchField} readOnly={searching || Boolean(busyId)} maxLength={40} onChange={(event) => setSearch(event.target.value)} placeholder="Enter a name" /><button type="submit" disabled={searching || Boolean(busyId)}><Search size={15} />{searching ? "Searching…" : "Search"}</button></div>
    </form>
    {error ? <p className="group-inline-error" role="alert">{error}</p> : null}
    {message ? <p className="group-membership-status" role="status">{message}</p> : null}
    {shownCandidates.length ? <ul className="group-invite-candidates">
      {shownCandidates.map((candidate) => <li key={candidate.id}><span>@{candidate.username}</span><button type="button" disabled={!canInvite} onClick={() => void invite(candidate)}><UserPlus size={15} />{busyId === candidate.id ? "Inviting…" : "Invite"}</button></li>)}
    </ul> : null}
  </section>;
}
