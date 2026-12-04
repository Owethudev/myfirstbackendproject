import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { apiClient } from "../services/apiClient.ts";

type InvitationDecision = "ACCEPTED" | "REJECTED";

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

  const respond = async () => {
    if (!invitationId || !token || !["ACCEPTED", "REJECTED"].includes(decision ?? "") || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await apiClient.post(`/api/v1/groups/invitations/${encodeURIComponent(invitationId)}/decision`, { decision, token }) as { message?: string; data?: { groupId?: string } };
      setMessage(result.message || "Your invitation response has been recorded.");
      if (decision === "ACCEPTED" && result.data?.groupId) {
        navigate(`/groups/${encodeURIComponent(result.data.groupId)}`, { replace: true, state: { invitationMessage: result.message } });
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to respond to this invitation.");
    } finally {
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
