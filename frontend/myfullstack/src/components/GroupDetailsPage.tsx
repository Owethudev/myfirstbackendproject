import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Users } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { apiClient } from "../services/apiClient.ts";
import { getStoredUser } from "../services/sessionManager.ts";

type MembershipStatus = "PENDING" | "APPROVED" | "REJECTED";
type GroupDetails = {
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
  membership: { status: MembershipStatus; createdAt: string } | null;
  permissions: { isOwner: boolean; isMember: boolean; canViewMembers: boolean };
  virtualAccount?: { balance: number; currency: string; status: string };
  members?: Array<{ username: string | null; joinedAt: string }>;
};
type JoinRequest = { id: string; status: "PENDING"; createdAt: string; user: { username: string } | null };

const money = (amount: number, currency: string) => new Intl.NumberFormat("en-ZA", { style: "currency", currency }).format(amount);

export function GroupDetailsPage() {
  const { groupId } = useParams();
  const viewer = getStoredUser();
  const [refreshKey, setRefreshKey] = useState(0);
  const [groupResult, setGroupResult] = useState<{ key: string; group?: GroupDetails; error?: string } | null>(null);
  const [requestsResult, setRequestsResult] = useState<{ key: string; requests?: JoinRequest[]; error?: string } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const actionLock = useRef(false);
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");

  const key = `${groupId ?? "missing"}:${refreshKey}`;
  const loading = Boolean(groupId && groupResult?.key !== key);
  const error = !groupId ? "Group not found." : groupResult?.key === key ? groupResult.error ?? "" : "";
  const group = groupResult?.key === key ? groupResult.group ?? null : null;
  const requests = requestsResult?.key === key ? requestsResult.requests ?? [] : [];
  const requestsLoading = Boolean(group?.permissions.isOwner && requestsResult?.key !== key);
  const requestsError = requestsResult?.key === key ? requestsResult.error ?? "" : "";

  useEffect(() => {
    let isMounted = true;
    if (!groupId) return () => { isMounted = false; };
    const requestKey = `${groupId}:${refreshKey}`;
    void apiClient.get(`/api/v1/groups/${encodeURIComponent(groupId)}`)
      .then(async (response) => {
        const details = (response as { data: GroupDetails }).data;
        if (isMounted) setGroupResult({ key: requestKey, group: details });
        if (details.permissions?.isOwner) {
          try {
            const requestResponse = await apiClient.get(`/api/v1/groups/${encodeURIComponent(groupId)}/membership-requests`);
            if (isMounted) setRequestsResult({ key: requestKey, requests: (requestResponse as { data: JoinRequest[] }).data });
          } catch (requestError) {
            if (isMounted) setRequestsResult({ key: requestKey, error: requestError instanceof Error ? requestError.message : "Unable to load join requests." });
          }
        }
      })
      .catch((requestError: unknown) => {
        if (isMounted) setGroupResult({ key: requestKey, error: requestError instanceof Error ? requestError.message : "Unable to load this group." });
      });
    return () => { isMounted = false; };
  }, [groupId, refreshKey]);

  const performMembershipAction = async (action: "join" | { requestId: string; decision: "APPROVED" | "REJECTED" }) => {
    if (!groupId || actionLock.current) return;
    actionLock.current = true;
    setActionBusy(true);
    setActionError("");
    setActionMessage("");
    try {
      const base = `/api/v1/groups/${encodeURIComponent(groupId)}/membership-requests`;
      if (action === "join") {
        await apiClient.post(base, {});
        setActionMessage("Your request has been sent to the group owner.");
      } else {
        await apiClient.patch(`${base}/${encodeURIComponent(action.requestId)}`, { decision: action.decision });
        setActionMessage(action.decision === "APPROVED" ? "Member approved." : "Request declined.");
      }
      setRefreshKey((value) => value + 1);
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : "Unable to update group membership.");
    } finally {
      actionLock.current = false;
      setActionBusy(false);
    }
  };

  return (
    <main className="group-page-shell">
      <div className="group-page-topbar">
        <Link className="group-back-link" to="/groups"><ArrowLeft size={16} /> Back to groups</Link>
        <span className="group-page-brand">SNPL <span>GROUPS</span></span>
      </div>
      <section className="group-form-card group-details-card" aria-live="polite">
        {loading ? <p className="group-loading-state" role="status">Loading group…</p> : null}
        {!loading && error ? <><h1>We couldn’t open this group</h1><p className="group-form-error" role="alert">{error}</p><Link className="group-secondary-link" to="/groups">Return to groups</Link></> : null}
        {!loading && group ? <>
          <p className="group-form-eyebrow">{group.category} · {group.status.toLowerCase()}</p>
          <h1>{group.name}</h1>
          <p className="group-details-description">{group.description || "A public SNPL group."}</p>
          <div className="group-details-stats">
            <span>Organised by <strong>{group.owner?.username ?? "SNPL member"}</strong></span>
            <span><Users size={17} /> {group.currentMemberCount} of {group.maxMembers} members</span>
            <span>Target <strong>{money(group.targetAmount, group.currency)}</strong></span>
          </div>

          {group.virtualAccount ? <div className="group-account-summary" aria-label="Virtual group account">
            <span>Virtual account <strong>{group.virtualAccount.status.toLowerCase()}</strong></span>
            <span>Balance <strong>{money(group.virtualAccount.balance, group.virtualAccount.currency)}</strong></span>
          </div> : null}

          <div className="group-membership-panel">
            <h2>Membership</h2>
            {group.membership?.status === "PENDING" ? <p className="group-membership-status" role="status">Your request is waiting for the owner’s decision.</p> : null}
            {group.membership?.status === "REJECTED" ? <p className="group-membership-status" role="status">Your previous request was declined. You can submit a new request.</p> : null}
            {group.membership?.status === "APPROVED" ? <p className="group-membership-status" role="status">You’re an approved member of this group.</p> : null}
            {!viewer ? <p className="group-membership-status">Sign in to request to join this group.</p> : null}
            {viewer && !group.permissions.isOwner && (!group.membership || group.membership.status === "REJECTED") ? <button className="group-membership-action" type="button" disabled={actionBusy || group.status !== "ACTIVE"} onClick={() => void performMembershipAction("join")}>
              {actionBusy ? "Sending request…" : group.membership?.status === "REJECTED" ? "Request to join again" : "Request to join"}
            </button> : null}
            {actionMessage ? <p className="group-membership-status" role="status">{actionMessage}</p> : null}
            {actionError ? <p className="group-inline-error" role="alert">{actionError}</p> : null}

            {group.permissions.isOwner ? <>
              <h2 className="group-review-heading">Pending join requests</h2>
              {requestsLoading ? <p className="group-membership-status" role="status">Loading requests…</p> : null}
              {requestsError ? <p className="group-inline-error" role="alert">{requestsError}</p> : null}
              {!requestsLoading && !requestsError && requests.length === 0 ? <p className="group-membership-status">No pending requests.</p> : null}
              <ul className="group-request-list">
                {requests.map((request) => <li key={request.id}>
                  <span>{request.user?.username ?? "SNPL member"}</span>
                  <span className="group-member-actions">
                    <button type="button" disabled={actionBusy} onClick={() => void performMembershipAction({ requestId: request.id, decision: "APPROVED" })}>Approve</button>
                    <button type="button" disabled={actionBusy} onClick={() => void performMembershipAction({ requestId: request.id, decision: "REJECTED" })}>Decline</button>
                  </span>
                </li>)}
              </ul>
            </> : null}

            {group.permissions.canViewMembers ? <>
              <h2 className="group-review-heading">Approved members</h2>
              <ul className="group-member-list">
                {(group.members ?? []).map((member, index) => <li key={`${member.username ?? "member"}-${index}`}>
                  <span>{member.username ?? "SNPL member"}</span>
                  <time dateTime={member.joinedAt}>Member</time>
                </li>)}
              </ul>
            </> : null}
          </div>
        </> : null}
      </section>
    </main>
  );
}
