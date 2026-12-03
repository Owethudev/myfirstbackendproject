import { useState, type FormEvent } from "react";
import { Search, UserPlus } from "lucide-react";
import { apiClient } from "../services/apiClient.ts";

type Candidate = { id: string; username: string };

export function GroupInvitePanel({ groupId }: { groupId: string }) {
  const [search, setSearch] = useState("");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const searchUsers = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const term = search.trim();
    if (term.length < 2 || term.length > 40) {
      setError("Enter at least 2 characters to search.");
      return;
    }
    setSearching(true);
    setError("");
    setMessage("");
    try {
      const response = await apiClient.get(`/api/v1/groups/${encodeURIComponent(groupId)}/invite-candidates?search=${encodeURIComponent(term)}`) as { data: Candidate[] };
      setCandidates(response.data);
      if (response.data.length === 0) setMessage("No verified SNPL users found for that name.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to search SNPL users.");
    } finally {
      setSearching(false);
    }
  };

  const invite = async (candidate: Candidate) => {
    if (busyId) return;
    setBusyId(candidate.id);
    setError("");
    setMessage("");
    try {
      const response = await apiClient.post(`/api/v1/groups/${encodeURIComponent(groupId)}/invitations`, { userId: candidate.id }) as { message?: string };
      setCandidates((current) => current.filter((entry) => entry.id !== candidate.id));
      setMessage(response.message || `Invitation sent to @${candidate.username}.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to send invitation.");
    } finally {
      setBusyId("");
    }
  };

  return <section className="group-invite-panel" aria-labelledby="group-invite-title">
    <h2 id="group-invite-title">Invite an SNPL member</h2>
    <p>Search by username. Only verified, active SNPL accounts are listed.</p>
    <form className="group-invite-search" onSubmit={(event) => void searchUsers(event)} role="search">
      <label htmlFor="group-invite-search">Member username</label>
      <div><input id="group-invite-search" value={search} maxLength={40} onChange={(event) => setSearch(event.target.value)} placeholder="Enter a name" /><button type="submit" disabled={searching}><Search size={15} />{searching ? "Searching…" : "Search"}</button></div>
    </form>
    {error ? <p className="group-inline-error" role="alert">{error}</p> : null}
    {message ? <p className="group-membership-status" role="status">{message}</p> : null}
    {candidates.length ? <ul className="group-invite-candidates">
      {candidates.map((candidate) => <li key={candidate.id}><span>@{candidate.username}</span><button type="button" disabled={Boolean(busyId)} onClick={() => void invite(candidate)}><UserPlus size={15} />{busyId === candidate.id ? "Inviting…" : "Invite"}</button></li>)}
    </ul> : null}
  </section>;
}
