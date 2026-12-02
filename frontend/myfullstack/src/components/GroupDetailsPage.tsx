import { useEffect, useState } from "react";
import { ArrowLeft, Users } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { apiClient } from "../services/apiClient.ts";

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
};

export function GroupDetailsPage() {
  const { groupId } = useParams();
  const [result, setResult] = useState<{ groupId: string; group?: GroupDetails; error?: string } | null>(null);
  const loading = Boolean(groupId && result?.groupId !== groupId);
  const error = !groupId ? "Group not found." : result?.groupId === groupId ? result.error ?? "" : "";
  const group = result && result.groupId === groupId ? result.group ?? null : null;

  useEffect(() => {
    let isMounted = true;
    if (!groupId) return () => { isMounted = false; };
    void apiClient.get(`/api/v1/groups/${encodeURIComponent(groupId)}`)
      .then((response) => {
        if (isMounted) setResult({ groupId, group: (response as { data: GroupDetails }).data });
      })
      .catch((requestError: unknown) => {
        if (isMounted) setResult({ groupId, error: requestError instanceof Error ? requestError.message : "Unable to load this group." });
      })

    return () => { isMounted = false; };
  }, [groupId]);

  return (
    <main className="group-page-shell">
      <div className="group-page-topbar">
        <Link className="group-back-link" to="/"><ArrowLeft size={16} /> Back to SNPL PORT</Link>
        <span className="group-page-brand">SNPL <span>GROUPS</span></span>
      </div>
      <section className="group-form-card group-details-card" aria-live="polite">
        {loading ? <p className="group-loading-state">Loading group…</p> : null}
        {!loading && error ? <><h1>We couldn’t open this group</h1><p className="group-form-error" role="alert">{error}</p><Link className="group-secondary-link" to="/">Return to SNPL PORT</Link></> : null}
        {!loading && group ? <>
          <p className="group-form-eyebrow">{group.category} · {group.status.toLowerCase()}</p>
          <h1>{group.name}</h1>
          <p className="group-details-description">{group.description || "A new SNPL group."}</p>
          <div className="group-details-stats">
            <span><Users size={17} /> {group.currentMemberCount} of {group.maxMembers} members</span>
            <span>Target <strong>{new Intl.NumberFormat("en-ZA", { style: "currency", currency: group.currency }).format(group.targetAmount)}</strong></span>
          </div>
          <p className="group-details-owner">Created by <strong>{group.owner?.username ?? "SNPL member"}</strong></p>
          <Link className="group-secondary-link" to="/">Back to community</Link>
        </> : null}
      </section>
    </main>
  );
}
