"use client";

import { addComplaintComment, addComplaintPhoto, assignComplaint, setComplaintCost, setComplaintStatus } from "@/features/complaints/actions";
import { NEXT_STATUS } from "@/features/complaints/constants";
import { COMPLAINT_STATUS_LABEL as STATUS_LABEL } from "@/lib/status";
import { FileField } from "@/components/file-input";
import { ActionForm, Field, Select, SubmitButton } from "@/components/ui";

export function StatusForm({ slug, complaintId, status }: { slug: string; complaintId: string; status: string }) {
  const options = NEXT_STATUS[status] ?? [];
  const reopening = status === "resolved" || status === "closed";
  return (
    <ActionForm action={setComplaintStatus} hidden={{ slug, complaintId }} className="space-y-3">
      <Select label="Change status to" name="status" defaultValue={options[0]}>
        {options.map((s) => <option key={s} value={s}>{reopening && s !== "closed" || status === "closed" ? `Reopen (${STATUS_LABEL[s]})` : STATUS_LABEL[s]}</option>)}
      </Select>
      <Field label={reopening ? "Reason" : "Note"} optional={!reopening} hint={reopening ? "Needed to reopen." : undefined} name="note" maxLength={500} />
      <SubmitButton pendingText="Saving…">Save status</SubmitButton>
    </ActionForm>
  );
}

export function AssignForm({ slug, complaintId, staff, current }: { slug: string; complaintId: string; staff: { id: string; full_name: string; job_title: string }[]; current: string | null }) {
  return (
    <ActionForm action={assignComplaint} hidden={{ slug, complaintId }} className="space-y-3">
      <Select label="Assign to" name="staffId" defaultValue={current ?? ""}>
        <option value="">Nobody</option>
        {staff.map((s) => <option key={s.id} value={s.id}>{s.full_name} ({s.job_title})</option>)}
      </Select>
      <SubmitButton pendingText="Saving…">Save assignment</SubmitButton>
    </ActionForm>
  );
}

export function CostForm({ slug, complaintId, current }: { slug: string; complaintId: string; current: number | null }) {
  return (
    <ActionForm action={setComplaintCost} hidden={{ slug, complaintId }} className="space-y-3">
      <Field label="Repair cost" name="amount" inputMode="decimal" defaultValue={current ?? ""} placeholder="e.g. 450" required />
      <Field label="What was it for?" optional name="note" maxLength={300} />
      <SubmitButton pendingText="Saving…">Save cost</SubmitButton>
    </ActionForm>
  );
}

export function CommentForm({ slug, complaintId }: { slug: string; complaintId: string }) {
  return (
    <ActionForm action={addComplaintComment} hidden={{ slug, complaintId }} className="space-y-3">
      <label className="block text-sm">
        <span className="mb-2 block font-medium text-zinc-700">Add a note to the timeline</span>
        <textarea name="note" rows={2} maxLength={1000} required className="w-full border px-3.5 py-3 text-base sm:text-sm" />
      </label>
      <SubmitButton pendingText="Saving…">Add note</SubmitButton>
    </ActionForm>
  );
}

export function PhotoForm({ slug, complaintId }: { slug: string; complaintId: string }) {
  return (
    <ActionForm action={addComplaintPhoto} hidden={{ slug, complaintId }} className="space-y-3">
      <FileField label="Add a photo" name="photo" required />
      <SubmitButton pendingText="Uploading…">Upload</SubmitButton>
    </ActionForm>
  );
}
