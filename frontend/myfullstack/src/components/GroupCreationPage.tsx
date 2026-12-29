import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useIsPresent } from "framer-motion";
import { ArrowLeft, LoaderCircle, Users } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { apiClient } from "../services/apiClient.ts";

type GroupForm = {
  name: string;
  description: string;
  category: string;
  targetAmount: string;
  maxMembers: string;
};

type GroupField = keyof GroupForm;
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireCreationReceipt(value: unknown): string {
  if (!isRecord(value) || value.success !== true || !isRecord(value.group)
    || typeof value.group.id !== "string" || !/^[a-f0-9]{24}$/i.test(value.group.id)) {
    throw new Error("We couldn’t confirm group creation. Retry with the same details or check My groups.");
  }
  return value.group.id;
}

const initialForm: GroupForm = {
  name: "",
  description: "",
  category: "",
  targetAmount: "",
  maxMembers: "",
};

const validate = (form: GroupForm): Partial<Record<GroupField, string>> => {
  const errors: Partial<Record<GroupField, string>> = {};
  const name = form.name.trim();
  const category = form.category.trim();
  const target = Number(form.targetAmount);
  const members = Number(form.maxMembers);

  if (name.length < 2 || name.length > 80) errors.name = "Enter a group name between 2 and 80 characters.";
  if (form.description.length > 2000) errors.description = "Description must be 2,000 characters or fewer.";
  if (category.length < 2 || category.length > 64) errors.category = "Enter a category between 2 and 64 characters.";
  if (!Number.isFinite(target) || target <= 0 || !/^\d+(?:\.\d{1,2})?$/.test(form.targetAmount)) {
    errors.targetAmount = "Enter a positive ZAR amount with up to two decimal places.";
  }
  if (!Number.isSafeInteger(members) || members < 1) errors.maxMembers = "Enter a whole number of at least 1.";
  return errors;
};

const makeIdempotencyKey = () => {
  if (typeof globalThis.crypto?.randomUUID === "function") return globalThis.crypto.randomUUID();
  return `group-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

export function GroupCreationPage() {
  const navigate = useNavigate();
  const isPresent = useIsPresent();
  const activeRef = useRef(false);
  const mountedRef = useRef(false);
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  // A route can remain mounted while its exit animation runs. Only the current
  // creation screen should navigate or display feedback for an async receipt.
  useLayoutEffect(() => {
    activeRef.current = isPresent;
    return () => { activeRef.current = false; };
  }, [isPresent]);
  const [form, setForm] = useState(initialForm);
  const [errors, setErrors] = useState<Partial<Record<GroupField, string>>>({});
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const requestKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);

  const update = (field: GroupField, value: string) => {
    // Keep the displayed draft aligned with the in-flight idempotent payload.
    if (submittingRef.current) return;
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setErrorMessage("");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeRef.current || submittingRef.current) return;

    const nextErrors = validate(form);
    setErrors(nextErrors);
    setErrorMessage("");
    if (Object.keys(nextErrors).length) {
      document.getElementById(Object.keys(nextErrors)[0])?.focus();
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    const payload = {
      name: form.name.trim(),
      description: form.description.trim(),
      category: form.category.trim(),
      targetAmount: Number(form.targetAmount),
      currency: "ZAR",
      maxMembers: Number(form.maxMembers),
    };
    const fingerprint = JSON.stringify(payload);
    if (requestKeyRef.current?.fingerprint !== fingerprint) {
      requestKeyRef.current = { fingerprint, key: makeIdempotencyKey() };
    }

    try {
      const response = await apiClient.post("/api/v1/groups", payload, {
        headers: { "Idempotency-Key": requestKeyRef.current.key },
      });
      if (!activeRef.current) return;
      const groupId = requireCreationReceipt(response);
      navigate(`/groups/${encodeURIComponent(groupId)}`, { replace: true });
    } catch (error) {
      if (!activeRef.current) return;
      setErrorMessage(error instanceof Error ? error.message : "Unable to create your group. Please try again.");
    } finally {
      submittingRef.current = false;
      // The exit can be interrupted by a quick return to this same page.
      if (mountedRef.current) setIsSubmitting(false);
    }
  };

  const fieldError = (field: GroupField) => errors[field];

  return (
    <main className="group-page-shell">
      <div className="group-page-topbar">
        <Link className="group-back-link" to="/"><ArrowLeft size={16} /> Back to SNPL PORT</Link>
        <span className="group-page-brand">SNPL <span>GROUPS</span></span>
      </div>
      <section className="group-form-card" aria-labelledby="group-create-title">
        <div className="group-form-heading">
          <span className="group-form-icon" aria-hidden="true"><Users size={20} /></span>
          <p className="group-form-eyebrow">Build something together</p>
          <h1 id="group-create-title">Create a group</h1>
          <p>Set up a public group. People can discover it and request to join.</p>
        </div>

        <form className="group-create-form" onSubmit={submit} noValidate>
          <label className="group-field" htmlFor="name">
            <span>Group name <span aria-hidden="true">*</span></span>
            <input id="name" name="name" autoComplete="off" maxLength={80} required value={form.name} readOnly={isSubmitting} onChange={(event) => update("name", event.target.value)} aria-invalid={Boolean(fieldError("name"))} aria-describedby={fieldError("name") ? "name-error" : "name-hint"} />
            {fieldError("name") ? <small id="name-error" className="group-field-error">{fieldError("name")}</small> : <small id="name-hint">2 to 80 characters</small>}
          </label>

          <label className="group-field" htmlFor="description">
            <span>Description</span>
            <textarea id="description" name="description" maxLength={2000} rows={4} value={form.description} readOnly={isSubmitting} onChange={(event) => update("description", event.target.value)} aria-invalid={Boolean(fieldError("description"))} aria-describedby={fieldError("description") ? "description-error" : "description-hint"} />
            {fieldError("description") ? <small id="description-error" className="group-field-error">{fieldError("description")}</small> : <small id="description-hint">Tell people what this group is for. Up to 2,000 characters.</small>}
          </label>

          <label className="group-field" htmlFor="category">
            <span>Category <span aria-hidden="true">*</span></span>
            <input id="category" name="category" maxLength={64} required value={form.category} readOnly={isSubmitting} onChange={(event) => update("category", event.target.value)} aria-invalid={Boolean(fieldError("category"))} aria-describedby={fieldError("category") ? "category-error" : undefined} />
            {fieldError("category") ? <small id="category-error" className="group-field-error">{fieldError("category")}</small> : null}
          </label>

          <div className="group-form-row">
            <label className="group-field" htmlFor="targetAmount">
              <span>Target amount (ZAR) <span aria-hidden="true">*</span></span>
              <div className="group-currency-input"><span aria-hidden="true">R</span><input id="targetAmount" name="targetAmount" type="number" inputMode="decimal" min="0.01" step="0.01" required value={form.targetAmount} readOnly={isSubmitting} onChange={(event) => update("targetAmount", event.target.value)} aria-invalid={Boolean(fieldError("targetAmount"))} aria-describedby={fieldError("targetAmount") ? "targetAmount-error" : undefined} /></div>
              {fieldError("targetAmount") ? <small id="targetAmount-error" className="group-field-error">{fieldError("targetAmount")}</small> : null}
            </label>
            <label className="group-field" htmlFor="maxMembers">
              <span>Maximum members <span aria-hidden="true">*</span></span>
              <input id="maxMembers" name="maxMembers" type="number" inputMode="numeric" min="1" step="1" required value={form.maxMembers} readOnly={isSubmitting} onChange={(event) => update("maxMembers", event.target.value)} aria-invalid={Boolean(fieldError("maxMembers"))} aria-describedby={fieldError("maxMembers") ? "maxMembers-error" : undefined} />
              {fieldError("maxMembers") ? <small id="maxMembers-error" className="group-field-error">{fieldError("maxMembers")}</small> : null}
            </label>
          </div>

          <p className="group-public-note">Public group <span>·</span> Discoverable by SNPL users</p>
          {errorMessage ? <p className="group-form-error" role="alert">{errorMessage}</p> : null}
          <button className="group-submit-button" type="submit" disabled={isSubmitting} aria-busy={isSubmitting}>
            {isSubmitting ? <><LoaderCircle size={17} className="group-spinner" /> Creating group…</> : "Create group"}
          </button>
        </form>
      </section>
    </main>
  );
}
