import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Users } from "lucide-react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { apiClient } from "../services/apiClient.ts";
import { redirectToPaystackCheckout } from "../services/paystackCheckout.ts";
import { getStoredUser } from "../services/sessionManager.ts";
import { GroupInvitePanel } from "./GroupInvitePanel.tsx";
import { StateNotice, StateSkeleton } from "./PageStates.tsx";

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
type DeletionRequest = {
  id: string; status: string; totalAmount: number; currency: string;
  members: Array<{ userId: string; username: string; contributionAmount: number; status: string; canResend?: boolean }>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonemptyText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function isAmount(value: unknown, minimum: number): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= minimum;
}

function isGroupDetails(value: unknown, groupId: string): value is GroupDetails {
  if (!isRecord(value) || typeof value.id !== "string" || value.id.toLowerCase() !== groupId.toLowerCase()
    || !isNonemptyText(value.name) || typeof value.description !== "string" || !isNonemptyText(value.category)
    || !isAmount(value.targetAmount, 0.01) || value.currency !== "ZAR"
    || typeof value.currentMemberCount !== "number" || !Number.isSafeInteger(value.currentMemberCount) || value.currentMemberCount < 0
    || typeof value.maxMembers !== "number" || !Number.isSafeInteger(value.maxMembers) || value.maxMembers < 1
    || !(value.owner === null || (isRecord(value.owner) && isNonemptyText(value.owner.username)))
    || !["ACTIVE", "CLOSING", "SUSPENDED", "ARCHIVED"].some((status) => status === value.status)
    || !(value.membership === null || (isRecord(value.membership)
      && (value.membership.status === "PENDING" || value.membership.status === "APPROVED" || value.membership.status === "REJECTED")
      && isValidDate(value.membership.createdAt)))
    || !isRecord(value.permissions) || typeof value.permissions.isOwner !== "boolean"
    || typeof value.permissions.isMember !== "boolean" || typeof value.permissions.canViewMembers !== "boolean") {
    return false;
  }
  if (value.virtualAccount !== undefined && (!isRecord(value.virtualAccount)
    || !isAmount(value.virtualAccount.balance, 0) || value.virtualAccount.currency !== "ZAR"
    || typeof value.virtualAccount.status !== "string"
    || !["PROVISIONING", "ACTIVE", "SUSPENDED", "CLOSED"].includes(value.virtualAccount.status))) {
    return false;
  }
  if ((value.permissions.canViewMembers || value.members !== undefined)
    && (!Array.isArray(value.members) || !value.members.every((member: unknown) => isRecord(member)
      && (member.username === null || isNonemptyText(member.username)) && isValidDate(member.joinedAt)))) {
    return false;
  }
  return true;
}

function parseGroupDetails(value: unknown, groupId: string): GroupDetails {
  if (!isRecord(value) || value.success !== true || !isGroupDetails(value.data, groupId)) {
    throw new Error("The group details couldn’t load correctly. Please try again.");
  }
  return value.data;
}

function isPendingJoinRequest(value: unknown): value is JoinRequest {
  return isRecord(value) && isNonemptyText(value.id) && value.status === "PENDING" && isValidDate(value.createdAt)
    && (value.user === null || (isRecord(value.user) && isNonemptyText(value.user.username)));
}

function parseJoinRequests(value: unknown): JoinRequest[] {
  if (!isRecord(value) || value.success !== true || !Array.isArray(value.data) || !value.data.every(isPendingJoinRequest)
    || new Set(value.data.map((request) => request.id)).size !== value.data.length) {
    throw new Error("The join requests couldn’t load correctly. Please try again.");
  }
  return value.data;
}

function requireMembershipReceipt(value: unknown, action: "join" | { requestId: string; decision: "APPROVED" | "REJECTED" }) {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data) || !isNonemptyText(value.data.id)
    || (action === "join" ? value.data.status !== "PENDING" || !isValidDate(value.data.createdAt)
      : value.data.id !== action.requestId || value.data.status !== action.decision)) {
    throw new Error("We couldn’t confirm your membership response. Check the refreshed membership status before trying again.");
  }
}

const makeIdempotencyKey = () => typeof globalThis.crypto?.randomUUID === "function"
  ? globalThis.crypto.randomUUID()
  : `paystack-test-${Date.now()}-${Math.random().toString(36).slice(2)}`;

const money = (amount: number, currency: string) => new Intl.NumberFormat("en-ZA", { style: "currency", currency }).format(amount);

export function GroupDetailsPage() {
  const { groupId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const viewer = getStoredUser();
  const [refreshKey, setRefreshKey] = useState(0);
  const [groupResult, setGroupResult] = useState<{ key: string; group?: GroupDetails; error?: string } | null>(null);
  const [requestsResult, setRequestsResult] = useState<{ key: string; requests?: JoinRequest[]; error?: string } | null>(null);
  const [deletionResult, setDeletionResult] = useState<{ key: string; request?: DeletionRequest; error?: string } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const actionLock = useRef(false);
  const [actionError, setActionError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [contributionOpen, setContributionOpen] = useState(false);
  const [contributionStep, setContributionStep] = useState<"amount" | "checkout" | "redirecting">("amount");
  const [contributionAmount, setContributionAmount] = useState("");
  const [contributionError, setContributionError] = useState("");
  const [contributionNotice, setContributionNotice] = useState("");
  const [contributionBusy, setContributionBusy] = useState(false);
  const [contributionKey, setContributionKey] = useState("");
  const [verificationAttempt, setVerificationAttempt] = useState(0);

  useEffect(() => {
    if (searchParams.get("paystack") !== "test-return" || !groupId) return;
    let isMounted = true;
    const reference = searchParams.get("reference") || searchParams.get("trxref");
    const clearCallback = () => {
      const next = new URLSearchParams(searchParams);
      next.delete("paystack");
      next.delete("reference");
      next.delete("trxref");
      setSearchParams(next, { replace: true });
    };
    if (!reference) {
      void Promise.resolve().then(() => {
        if (!isMounted) return;
        setContributionError("Paystack returned without a transaction reference. The group balance was not changed.");
        clearCallback();
      });
      return () => { isMounted = false; };
    }
    void apiClient.post(`/api/v1/groups/${encodeURIComponent(groupId)}/contributions/verify`, { reference })
      .then((response) => {
        if (!isMounted) return;
        setContributionError("");
        const payment = (response as { data: { status: string; amount: number; currency: string } }).data;
        if (payment.status === "COMPLETED") {
          setContributionNotice(`Paystack TEST payment verified: ${money(payment.amount, payment.currency)} added to the group balance. No real money was collected.`);
          setRefreshKey((value) => value + 1);
          clearCallback();
        } else if (payment.status === "PENDING") {
          setContributionNotice("Paystack TEST payment is still processing. No group balance has changed yet.");
        } else {
          setContributionNotice("Paystack TEST payment was not completed. The group balance was not changed.");
          clearCallback();
        }
      })
      .catch((requestError: unknown) => {
        if (isMounted) setContributionError(requestError instanceof Error ? requestError.message : "Unable to verify the Paystack test payment.");
      })
    return () => { isMounted = false; };
  }, [groupId, searchParams, setSearchParams, verificationAttempt]);

  const key = `${groupId ?? "missing"}:${refreshKey}`;
  const loading = Boolean(groupId && groupResult?.key !== key);
  const error = !groupId ? "Group not found." : groupResult?.key === key ? groupResult.error ?? "" : "";
  const group = groupResult?.key === key ? groupResult.group ?? null : null;
  const requests = requestsResult?.key === key ? requestsResult.requests ?? [] : [];
  const requestsLoading = Boolean(group?.permissions.isOwner && requestsResult?.key !== key);
  const requestsError = requestsResult?.key === key ? requestsResult.error ?? "" : "";
  const deletionRequest = deletionResult?.key === key ? deletionResult.request ?? null : null;
  const deletionError = deletionResult?.key === key ? deletionResult.error ?? "" : "";
  const deletionLoading = Boolean(group?.permissions.isOwner && group.status === "CLOSING" && deletionResult?.key !== key);

  useEffect(() => {
    let isMounted = true;
    if (!groupId) return () => { isMounted = false; };
    const requestKey = `${groupId}:${refreshKey}`;
    void apiClient.get(`/api/v1/groups/${encodeURIComponent(groupId)}`)
      .then(async (response) => {
        if (!isMounted) return;
        const details = parseGroupDetails(response, groupId);
        setGroupResult({ key: requestKey, group: details });
        if (details.permissions?.isOwner) {
          try {
            const requestResponse = await apiClient.get(`/api/v1/groups/${encodeURIComponent(groupId)}/membership-requests`);
            const pendingRequests = parseJoinRequests(requestResponse);
            if (isMounted) setRequestsResult({ key: requestKey, requests: pendingRequests });
          } catch (requestError) {
            if (isMounted) setRequestsResult({ key: requestKey, error: requestError instanceof Error ? requestError.message : "Unable to load join requests." });
          }
          if (details.status === "CLOSING") {
            try {
              const deletionResponse = await apiClient.get(`/api/v1/groups/${encodeURIComponent(groupId)}/deletion-requests`);
              if (isMounted) setDeletionResult({ key: requestKey, request: (deletionResponse as { data: DeletionRequest }).data });
            } catch (requestError) {
              if (isMounted) setDeletionResult({ key: requestKey, error: requestError instanceof Error ? requestError.message : "Unable to load deletion status." });
            }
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
        const receipt = await apiClient.post(base, {});
        requireMembershipReceipt(receipt, action);
        setActionMessage("Your request has been sent to the group owner.");
      } else {
        const receipt = await apiClient.patch(`${base}/${encodeURIComponent(action.requestId)}`, { decision: action.decision });
        requireMembershipReceipt(receipt, action);
        setActionMessage(action.decision === "APPROVED" ? "Member approved." : "Request declined.");
      }
      setRefreshKey((value) => value + 1);
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : "Unable to update group membership.");
      // A response may have been lost after the write committed. Re-read before enabling another decision.
      setRefreshKey((value) => value + 1);
    } finally {
      actionLock.current = false;
      setActionBusy(false);
    }
  };

  const performDeletionAction = async (action: "start" | { requestId: string; memberId?: string; retry?: boolean }) => {
    if (!groupId || actionLock.current) return;
    actionLock.current = true;
    setActionBusy(true);
    setActionError("");
    setActionMessage("");
    try {
      if (action === "start") {
        const response = await apiClient.post(`/api/v1/groups/${encodeURIComponent(groupId)}/deletion-requests`, {}) as { data?: { status?: string }; message?: string };
        if (response.data?.status === "COMPLETED") { navigate("/groups", { replace: true }); return; }
        setActionMessage(response.message || "Deletion request sent to group members.");
      } else if (action.retry) {
        const response = await apiClient.post(`/api/v1/groups/${encodeURIComponent(groupId)}/deletion-requests/${encodeURIComponent(action.requestId)}/retry-refunds`, {}) as { message?: string };
        setActionMessage(response.message || "Refunds are being retried.");
      } else {
        const response = await apiClient.post(`/api/v1/groups/${encodeURIComponent(groupId)}/deletion-requests/${encodeURIComponent(action.requestId)}/resend`, { memberId: action.memberId }) as { message?: string };
        setActionMessage(response.message || "Deletion request sent again.");
      }
      setRefreshKey((value) => value + 1);
    } catch (requestError) {
      setActionError(requestError instanceof Error ? requestError.message : "Unable to update group deletion.");
    } finally {
      actionLock.current = false;
      setActionBusy(false);
    }
  };

  const beginPaystackCheckout = () => {
    const amount = Number(contributionAmount);
    const balance = group?.virtualAccount?.balance ?? 0;
    const remaining = (group?.targetAmount ?? 0) - balance;
    if (!Number.isFinite(amount) || amount <= 0 || !/^\d+(?:\.\d{1,2})?$/.test(contributionAmount)) {
      setContributionError("Enter a positive ZAR amount with up to two decimal places.");
      return;
    }
    if (amount > remaining) {
      setContributionError(`The remaining target is ${money(Math.max(0, remaining), group?.currency ?? "ZAR")}.`);
      return;
    }
    setContributionError("");
    setContributionKey(makeIdempotencyKey());
    setContributionStep("checkout");
  };

  const startPaystackTestCheckout = async () => {
    if (!groupId || !contributionKey || contributionBusy) return;
    setContributionBusy(true);
    setContributionError("");
    try {
      const response = await apiClient.post(`/api/v1/groups/${encodeURIComponent(groupId)}/contributions`, { amount: Number(contributionAmount) }, {
        headers: { "Idempotency-Key": contributionKey },
      }) as { data: { authorizationUrl: string; mode: string; status: string } };
      if (response.data.mode !== "PAYSTACK_TEST" || response.data.status !== "PENDING" || !response.data.authorizationUrl.startsWith("https://checkout.paystack.com/")) {
        throw new Error("The server did not return a valid Paystack test checkout.");
      }
      setContributionStep("redirecting");
      redirectToPaystackCheckout(response.data.authorizationUrl);
    } catch (requestError) {
      setContributionKey("");
      setContributionStep("amount");
      setContributionError(requestError instanceof Error ? requestError.message : "Unable to start Paystack TEST checkout.");
    } finally {
      setContributionBusy(false);
    }
  };

  return (
    <main className="group-page-shell">
      <div className="group-page-topbar">
        <Link className="group-back-link" to="/groups"><ArrowLeft size={16} /> Back to groups</Link>
        <span className="group-page-brand">SNPL <span>GROUPS</span></span>
      </div>
      <section className="group-form-card group-details-card" aria-live="polite">
        {loading ? <StateSkeleton label="Loading group…" /> : null}
        {!loading && error ? (
          <StateNotice title="We couldn’t open this group" message={error} variant={groupId ? "error" : "missing"} heading="h1">
            {groupId ? <button className="group-filter-button" type="button" onClick={() => setRefreshKey((value) => value + 1)}>Try again</button> : null}
            <Link className="group-secondary-link" to="/groups">Return to groups</Link>
          </StateNotice>
        ) : null}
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
            <span>Virtual group balance <strong>{money(group.virtualAccount.balance, group.virtualAccount.currency)}</strong></span>
            <span>Target <strong>{money(group.targetAmount, group.currency)}</strong></span>
          </div> : null}
          {group.permissions.isMember && group.virtualAccount ? <div className="group-contribution-panel">
            <div className="group-contribution-progress-label"><span>Target progress</span><strong>{Math.min(100, Math.round((group.virtualAccount.balance / group.targetAmount) * 100))}%</strong></div>
            <progress aria-label="Group target progress" max={group.targetAmount} value={Math.min(group.targetAmount, group.virtualAccount.balance)} />
            {contributionNotice ? <p className="group-membership-status" role="status">{contributionNotice}</p> : null}
            {group.status === "CLOSING" ? <p className="group-membership-status">Group deletion is in progress. Contributions are paused.</p> : group.virtualAccount.balance < group.targetAmount ? <button className="group-membership-action" type="button" onClick={() => { setContributionOpen(true); setContributionStep("amount"); setContributionError(""); setContributionNotice(""); }}>Contribute to group</button> : <p className="group-membership-status">The group target has been reached.</p>}
            <p className="group-mock-disclaimer">Paystack TEST mode only. A real Paystack test checkout opens, but test transactions never debit a real account. Live keys are rejected by the server.</p>
            {contributionError && !contributionOpen ? <p className="group-inline-error" role="alert">{contributionError}</p> : null}
            {searchParams.get("paystack") === "test-return" && (contributionError || contributionNotice) && !contributionOpen ? <button className="group-secondary-link" type="button" onClick={() => setVerificationAttempt((value) => value + 1)}>Check Paystack TEST payment again</button> : null}
          </div> : null}
          {group.permissions.isMember && group.status === "ACTIVE" ? <GroupInvitePanel groupId={group.id} /> : null}

          {group.permissions.isOwner && group.status === "ACTIVE" ? <section className="group-deletion-panel" aria-labelledby="group-delete-title">
            <h2 id="group-delete-title">Delete group</h2>
            <p>If no contributions have been made, the group is deleted immediately. Otherwise, every other approved member must accept, and Paystack TEST refunds must finish before the group is removed. Refund receipts are emailed.</p>
            <button className="group-membership-action group-delete-action" type="button" disabled={actionBusy} onClick={() => void performDeletionAction("start")}>{actionBusy ? "Starting deletion…" : "Request group deletion"}</button>
          </section> : null}

          {group.permissions.isOwner && group.status === "CLOSING" ? <section className="group-deletion-panel" aria-labelledby="group-deletion-status-title">
            <h2 id="group-deletion-status-title">Deletion and reimbursements</h2>
            {deletionLoading ? <p className="group-membership-status" role="status">Loading deletion status…</p> : null}
            {deletionError ? <p className="group-inline-error" role="alert">{deletionError}</p> : null}
            {deletionRequest ? <>
              <p className="group-membership-status" role="status">{deletionRequest.status === "CONSENT_DECLINED" ? "Deletion is paused because a member declined." : deletionRequest.status === "CONSENT_PENDING" ? "Waiting for member responses." : deletionRequest.status === "REFUND_FAILED" ? "A Paystack TEST refund failed. The group remains while you retry." : "Members accepted. Waiting for all Paystack TEST refunds and emailed receipts."}</p>
              <ul className="group-request-list">
                {deletionRequest.members.map((member) => <li key={member.userId}>
                  <span>@{member.username} · {money(member.contributionAmount, deletionRequest.currency)} · {member.status.toLowerCase()}</span>
                  {member.canResend ? <button type="button" disabled={actionBusy} onClick={() => void performDeletionAction({ requestId: deletionRequest.id, memberId: member.userId })}>Send again</button> : null}
                </li>)}
              </ul>
              {deletionRequest.status === "REFUND_FAILED" ? <button className="group-membership-action" type="button" disabled={actionBusy} onClick={() => void performDeletionAction({ requestId: deletionRequest.id, retry: true })}>Retry failed refunds</button> : null}
            </> : null}
          </section> : null}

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
              {requestsError ? <>
                <p className="group-inline-error" role="alert">{requestsError}</p>
                <button className="group-filter-button" type="button" disabled={actionBusy} onClick={() => setRefreshKey((value) => value + 1)}>Retry requests</button>
              </> : null}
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
      {!loading && group ? (
        <div className="group-done-action-wrap">
          <Link className="group-done-button" to="/groups">Done</Link>
        </div>
      ) : null}
      {contributionOpen ? <div className="group-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !contributionBusy) setContributionOpen(false); }}>
        <section className="group-mock-payment-modal" role="dialog" aria-modal="true" aria-labelledby="mock-payment-title">
          <button type="button" className="group-modal-close" aria-label="Close payment" disabled={contributionBusy} onClick={() => setContributionOpen(false)}>×</button>
          <p className="group-form-eyebrow">PAYSTACK TEST CHECKOUT</p>
          <h2 id="mock-payment-title">Contribute to {group?.name}</h2>
          <p className="group-mock-disclaimer">Sandbox practice with Paystack’s hosted TEST checkout. No real money is collected. Use Paystack test payment details only; this server rejects live Paystack keys.</p>
          {contributionStep === "amount" ? <>
            <label className="group-field" htmlFor="mock-contribution-amount">Contribution amount (ZAR)
              <div className="group-currency-input"><span aria-hidden="true">R</span><input id="mock-contribution-amount" type="number" min="0.01" max={Math.max(0, group!.targetAmount - (group!.virtualAccount?.balance ?? 0))} step="0.01" inputMode="decimal" value={contributionAmount} onChange={(event) => { setContributionAmount(event.target.value); setContributionKey(""); setContributionError(""); }} /></div>
            </label>
            <p className="group-membership-status">Remaining to target: {money(Math.max(0, group!.targetAmount - (group!.virtualAccount?.balance ?? 0)), group!.currency)}</p>
            <button className="group-membership-action" type="button" onClick={beginPaystackCheckout}>Continue to Paystack TEST checkout</button>
          </> : contributionStep === "checkout" ? <>
            <div className="group-mock-receipt"><span>Paystack TEST transaction</span><strong>{money(Number(contributionAmount), group!.currency)}</strong><span>This opens Paystack’s hosted test checkout. No real charge will be made.</span></div>
            <button className="group-membership-action" type="button" disabled={contributionBusy} onClick={() => void startPaystackTestCheckout()}>{contributionBusy ? "Opening Paystack TEST checkout…" : "Open Paystack TEST checkout"}</button>
            <button className="group-secondary-link" type="button" disabled={contributionBusy} onClick={() => setContributionStep("amount")}>Back</button>
          </> : <p className="group-membership-status" role="status">Connecting to Paystack TEST checkout…</p>}
          {contributionError ? <p className="group-inline-error" role="alert">{contributionError}</p> : null}
        </section>
      </div> : null}
    </main>
  );
}
