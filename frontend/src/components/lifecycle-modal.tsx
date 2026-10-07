"use client";

import { FormEvent, useEffect, useState } from "react";

import OrgSelect from "@/components/org-select";
import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { StagePill } from "@/components/ui/stage-pill";
import { createOrganization, fetchOrganizations, OrganizationRecord } from "@/features/organizations/api";
import { transitionLifecycle, undoLifecycleTransition } from "@/features/people/api";
import { ALLOWED_TRANSITIONS, formatPeriodRange, LIFECYCLE_STAGES, localIsoDate } from "@/features/people/lifecycle";
import { LifecycleStage, PersonRecord } from "@/features/people/types";
import { useActingTeamMember } from "@/features/people/view-preferences";
import { cx } from "@/lib/cx";

import styles from "./lifecycle-modal.module.css";

type OrganizationType = "search_fund" | "operating_company";

/**
 * Shows a person's lifecycle history and moves them to their next stage. Every change is a
 * server-side transition, so the timeline here is exactly what the database recorded.
 */
export default function LifecycleModal({ person, onClose, onChanged }: { person: PersonRecord; onClose: () => void; onChanged: (person: PersonRecord) => void }) {
  const current = person.lifecycle.find((period) => period.is_current) ?? null;
  const options = current ? ALLOWED_TRANSITIONS[current.stage] : [];
  const previousPeriod = current ? person.lifecycle.find((period) => period.sequence === current.sequence - 1) : undefined;
  const [actingTeamMemberId] = useActingTeamMember();

  const [nextStage, setNextStage] = useState<LifecycleStage | "">(options[0] ?? "");
  const [organizationId, setOrganizationId] = useState(() => defaultOrganization(options[0]));
  const [prospectScore, setProspectScore] = useState<number | null>(null);
  const [effectiveOn, setEffectiveOn] = useState(localIsoDate());
  const [note, setNote] = useState("");
  const [organizations, setOrganizations] = useState<Record<OrganizationType, OrganizationRecord[]>>({ search_fund: [], operating_company: [] });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmingUndo, setConfirmingUndo] = useState(false);

  const organizationType = nextStage ? LIFECYCLE_STAGES[nextStage].organizationType : null;
  // Searcher -> Operator is a real business event (an acquisition), not just a status change.
  const isRecordAcquisition = current?.stage === "searcher" && nextStage === "operator";

  useEffect(() => {
    fetchOrganizations("search_fund").then((items) => setOrganizations((all) => ({ ...all, search_fund: items }))).catch(() => undefined);
    fetchOrganizations("operating_company").then((items) => setOrganizations((all) => ({ ...all, operating_company: items }))).catch(() => undefined);
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  /** An operator exits the company they run, so pre-select it; other moves start blank. */
  function defaultOrganization(stage: LifecycleStage | undefined): string {
    return stage === "exited_operator" && current?.stage === "operator" ? current.organization_id ?? "" : "";
  }

  function chooseStage(stage: LifecycleStage) {
    setNextStage(stage);
    setOrganizationId(defaultOrganization(stage));
    setProspectScore(null);
    setError("");
  }

  async function handleCreateOrg(type: OrganizationType, name: string) {
    const organization = await createOrganization(name, type);
    setOrganizations((all) => ({ ...all, [type]: [...all[type], organization] }));
    setOrganizationId(organization.id);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!nextStage) return;
    if (organizationType && !organizationId) {
      setError(`Select the ${organizationType === "search_fund" ? "search fund" : "operating company"}.`);
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const updated = await transitionLifecycle(person.id, {
        stage: nextStage,
        organization_id: organizationType ? organizationId : null,
        prospect_score: nextStage === "prospect" ? prospectScore : null,
        effective_on: effectiveOn || null,
        note: note.trim() || null,
        actor_id: actingTeamMemberId,
      });
      onChanged(updated);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not change the stage.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleUndo() {
    setSubmitting(true);
    setError("");
    try {
      onChanged(await undoLifecycleTransition(person.id, actingTeamMemberId));
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not undo the last change.");
    } finally {
      setSubmitting(false);
      setConfirmingUndo(false);
    }
  }

  const history = [...person.lifecycle].reverse();

  return (
    <Modal size="wide" labelledBy="lifecycle-title" onClose={onClose}>
      <ModalHeader id="lifecycle-title" title={<>{person.first_name} {person.last_name}</>} subtitle="Lifecycle history and stage changes" onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <div className={form.section}>
            <div className={form.sectionHead}><span>History</span><i /></div>
            <ol className={styles.timeline}>
              {history.map((period) => {
                const stage = LIFECYCLE_STAGES[period.stage];
                return (
                  <li key={period.id} className={period.is_current ? styles.current : undefined}>
                    <span className={cx(styles.dot, styles[stage.tone])} aria-hidden="true" />
                    <div className={styles.body}>
                      <div className={styles.head}>
                        <StagePill tone={stage.tone}>{stage.label}</StagePill>
                        {period.organization_name && <strong>{period.organization_name}</strong>}
                        {period.is_current && <small className={styles.currentTag}>Current</small>}
                      </div>
                      <p className={styles.meta}>
                        {formatPeriodRange(period.started_on, period.ended_on, period.is_current)}
                        {period.prospect_score !== null && <> · Score {period.prospect_score} / 5</>}
                        {period.created_by_name && <> · {period.created_by_name}</>}
                      </p>
                      {period.note && <p className={styles.note}>{period.note}</p>}
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>

          {current && options.length > 0 && (
            <div className={form.section}>
              <div className={form.sectionHead}><span>{isRecordAcquisition ? "Record Acquisition" : "Move to"}</span><i /></div>
              <div className={form.stageTabs} role="radiogroup" aria-label="Next stage" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
                {options.map((stage) => (
                  <button type="button" key={stage} role="radio" aria-checked={nextStage === stage} className={cx(form.stageTab, form[LIFECYCLE_STAGES[stage].tone], nextStage === stage && form.active)} onClick={() => chooseStage(stage)}>
                    <i />{LIFECYCLE_STAGES[stage].label}
                  </button>
                ))}
              </div>
              <div className={cx(form.grid, form.two)}>
                {organizationType && (
                  <div className={cx(form.field, form.span2)}>
                    <div className={form.fieldHead}>
                      <label htmlFor="lc-organization">{organizationType === "search_fund" ? "Search Fund" : "Operating Company"}<span className={form.requiredMark}>*</span></label>
                    </div>
                    {/* Keyed so switching stage resets the picker's typed text along with its value. */}
                    <OrgSelect key={nextStage} id="lc-organization" organizations={organizations[organizationType]} value={organizationId} onChange={setOrganizationId} onCreate={(name) => handleCreateOrg(organizationType, name)} placeholder={organizationType === "search_fund" ? "Select or search fund…" : "Select operating company…"} createLabel={organizationType === "search_fund" ? "Create Search Fund" : "Create Operating Company"} />
                  </div>
                )}
                {nextStage === "prospect" && (
                  <div className={cx(form.field, form.span2)}>
                    <label htmlFor="lc-score-1">Prospect Score</label>
                    <div className={form.scorePills}>
                      {[1, 2, 3, 4, 5].map((score) => (
                        <button type="button" id={`lc-score-${score}`} key={score} className={cx(form.scorePill, prospectScore === score && form.active)} onClick={() => setProspectScore((selected) => (selected === score ? null : score))}>{score}</button>
                      ))}
                    </div>
                  </div>
                )}
                <div className={form.field}>
                  <label htmlFor="lc-date">{isRecordAcquisition ? "Acquisition Date" : "Effective Date"}</label>
                  <input id="lc-date" type="date" value={effectiveOn} min={current.started_on ?? undefined} max={localIsoDate()} onChange={(event) => setEffectiveOn(event.target.value)} />
                </div>
                <div className={form.field}>
                  <label htmlFor="lc-note">Note</label>
                  <input id="lc-note" type="text" maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} placeholder="e.g. Closed acquisition of ABC Fire" />
                </div>
              </div>
            </div>
          )}
          {error && <p className={form.formError}>{error}</p>}
        </ModalBody>
        {confirmingUndo && previousPeriod && (
          <div className={styles.undoConfirm}>
            <strong>Undo lifecycle change?</strong>
            <p>
              This will reverse {person.first_name} {person.last_name}&rsquo;s most recent lifecycle change from{" "}
              {LIFECYCLE_STAGES[previousPeriod.stage].label} to {LIFECYCLE_STAGES[current!.stage].label} and restore the previous lifecycle state.
            </p>
          </div>
        )}
        <ModalFooter
          start={
            <div>
              {person.lifecycle.length > 1 && (
                confirmingUndo
                  ? <><button type="button" className="light-action" onClick={() => setConfirmingUndo(false)} disabled={submitting}>Cancel</button><button type="button" className="danger-action" onClick={handleUndo} disabled={submitting}>{submitting ? "Undoing…" : "Undo Change"}</button></>
                  : <button type="button" className="light-action" onClick={() => setConfirmingUndo(true)} disabled={submitting}>Undo last change</button>
              )}
            </div>
          }
        >
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          {options.length > 0 && <button type="submit" className="dark-action" disabled={submitting || !nextStage}>{submitting ? "Saving…" : isRecordAcquisition ? "Record Acquisition" : "Change stage"}</button>}
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
