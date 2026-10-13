"use client";

import { FormEvent, useEffect, useState } from "react";

import form from "@/components/ui/form.module.css";
import { Modal, ModalBody, ModalFooter, ModalForm, ModalHeader } from "@/components/ui/modal";
import { bulkSetSector, fetchSectors } from "@/features/operating-companies/api";

/** Sets the same sector on every selected company, or clears it. All of them change or none do. */
export default function SetSectorModal({
  companyIds,
  onClose,
  onSaved,
}: {
  companyIds: string[];
  onClose: () => void;
  onSaved: (count: number) => void;
}) {
  const [sectors, setSectors] = useState<string[]>([]);
  const [sector, setSector] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchSectors().then(setSectors).catch(() => setSectors([]));
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError("");
    try {
      onSaved(await bulkSetSector(companyIds, sector || null));
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not set the sector.");
      setSubmitting(false);
    }
  }

  return (
    <Modal size="compact" labelledBy="set-sector-title" onClose={onClose}>
      <ModalHeader id="set-sector-title" title="Set Sector" subtitle={`${companyIds.length} selected ${companyIds.length === 1 ? "company" : "companies"}`} onClose={onClose} />
      <ModalForm onSubmit={handleSubmit}>
        <ModalBody>
          <div className={form.field}>
            <label htmlFor="ss-sector">Sector</label>
            <select id="ss-sector" value={sector} onChange={(event) => setSector(event.target.value)}>
              <option value="">Clear the sector</option>
              {sectors.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </div>
          {error && <p className={form.formError}>{error}</p>}
        </ModalBody>
        <ModalFooter>
          <button type="button" className="light-action" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-action" disabled={submitting}>{submitting ? "Saving…" : "Apply"}</button>
        </ModalFooter>
      </ModalForm>
    </Modal>
  );
}
