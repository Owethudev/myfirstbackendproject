import { useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { apiClient } from "../services/apiClient.ts";

type InvitationDecision = "ACCEPTED" | "REJECTED";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// A 200 response alone is not proof that this invitation was answered.
function confirmedInvitationGroup(value: unknown, invitationId: string, decision: InvitationDecision): string {
  if (!isRecord(value) || value.success !== true || !isRecord(value.data)
    || typeof value.data.id !== "string" || value.data.id.toLowerCase() !== invitationId.toLowerCase()
    || typeof value.data.groupId !== "string" || !/^[a-f0-9]{24}$/i.test(value.data.groupId)
    || value.data.status !== decision
    || value.data.membershipStatus !== (decision === "ACCEPTED" ? "APPROVED" : null)) {
    throw new Error("We couldn’t confirm your invitation response. Try the same confirmation again to check its status.");
  }
  return value.data.groupId;
}

export function GroupInvitationPage() {
  const { invitationId = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.hash.slice(1));
  const token = params.get("token") || "";
  const decision = params.get("decision") as InvitationDecision | null;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  const respond = async () => {
    if (!invitationId || !token || (decision !== "ACCEPTED" && decision !== "REJECTED") || inFlight.current || message) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await apiClient.post(`/api/v1/groups/invitations/${encodeURIComponent(invitationId)}/decision`, { decision, token });
      const groupId = confirmedInvitationGroup(result, invitationId, decision);
      const confirmation = decision === "ACCEPTED" ? "Invitation accepted. You’re now a member of the group." : "Invitation declined.";
      setMessage(confirmation);
      if (decision === "ACCEPTED") {
        navigate(`/groups/${encodeURIComponent(groupId)}`, { replace: true, state: { invitationMessage: confirmation } });
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to respond to this invitation.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  const validLink = Boolean(invitationId && token && ["ACCEPTED", "REJECTED"].includes(decision ?? ""));
  return <main className="group-page-shell">
    <section className="group-form-card group-invitation-card" aria-labelledby="group-invitation-title">
      <p className="group-form-eyebrow">SNPL PORT GROUP INVITATION</p>
      <h1 id="group-invitation-title">{decision === "REJECTED" ? "Decline this invitation?" : "You’re invited to a group"}</h1>
      {validLink ? <>
        <p>{decision === "ACCEPTED" ? "Confirming adds you to the group immediately. You only need to accept once." : "Confirming will decline this group invitation."}</p>
        {message ? <p className="group-membership-status" role="status">{message}</p> : null}
        {error ? <p className="group-inline-error" role="alert">{error}</p> : null}
        <div className="group-invitation-actions">
          {!message ? <button className="group-membership-action" type="button" disabled={busy} onClick={() => void respond()}>{busy ? "Saving response…" : decision === "ACCEPTED" ? "Confirm acceptance" : "Confirm rejection"}</button> : null}
          <Link className="group-secondary-link" to="/groups">Browse groups</Link>
        </div>
      </> : <p className="group-inline-error" role="alert">This invitation link is incomplete or invalid. Open the latest invitation email and use its action button.</p>}
      {!validLink ? <Link className="group-secondary-link" to="/groups">Browse groups</Link> : null}
    </section>
  </main>;
}
