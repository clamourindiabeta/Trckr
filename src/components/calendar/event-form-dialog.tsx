"use client";

import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PriorityIndicator } from "@/components/ui/priority-indicator";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Toggle } from "@/components/ui/toggle";
import {
  formatInstantTime,
  eventToLocalDate,
} from "@/lib/calendar/helpers";
import {
  createCalendarEventAction,
  updateCalendarEventAction,
} from "@/lib/data/calendar-actions";
import { PRIORITY_META, PRIORITY_ORDER, type PriorityLevel } from "@/lib/priority";
import {
  CALENDAR_EVENT_KINDS,
  CALENDAR_EVENT_STATUSES,
  CALENDAR_KIND_LABELS,
  validateCalendarEventInput,
  type CalendarEventFieldErrors,
} from "@/lib/validations/calendar";
import type {
  CalendarEvent,
  CalendarEventFormInput,
  CalendarEventKind,
  CalendarEventStatus,
} from "@/types/calendar";
import type { CalendarDate } from "@/types/date";

export interface EventFormDialogProps {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  onDelete?: (event: CalendarEvent) => void;
  defaultDate: CalendarDate;
  defaultTimeZone: string;
  defaultPriority: PriorityLevel;
  editingEvent?: CalendarEvent | null;
}

export function EventFormDialog({
  open,
  onClose,
  onSaved,
  onDelete,
  defaultDate,
  defaultTimeZone,
  defaultPriority,
  editingEvent,
}: EventFormDialogProps) {
  const inFlightRef = useRef(false);
  const initialZone = editingEvent?.timezone ?? defaultTimeZone;
  const initialStartDate = editingEvent
    ? (eventToLocalDate(editingEvent, defaultTimeZone) ?? defaultDate)
    : defaultDate;
  const initialEndDate =
    editingEvent?.ends_at
      ? (eventToLocalDate(
          {
            starts_at: editingEvent.ends_at,
            all_day: editingEvent.all_day,
            timezone: initialZone,
          },
          defaultTimeZone,
        ) ?? initialStartDate)
      : initialStartDate;

  const [title, setTitle] = useState(editingEvent?.title ?? "");
  const [description, setDescription] = useState(editingEvent?.description ?? "");
  const [location, setLocation] = useState(editingEvent?.location ?? "");
  const [kind, setKind] = useState<CalendarEventKind>(editingEvent?.kind ?? "event");
  const [allDay, setAllDay] = useState(editingEvent?.all_day ?? false);
  const [startDate, setStartDate] = useState<string>(initialStartDate);
  const [startTime, setStartTime] = useState(
    editingEvent && !editingEvent.all_day
      ? formatInstantTime(editingEvent.starts_at, initialZone)
      : "09:00",
  );
  const [endDate, setEndDate] = useState<string>(initialEndDate);
  const [endTime, setEndTime] = useState(
    editingEvent && !editingEvent.all_day && editingEvent.ends_at
      ? formatInstantTime(editingEvent.ends_at, initialZone)
      : "10:00",
  );
  const [timezone, setTimezone] = useState(initialZone);
  const [priority, setPriority] = useState<PriorityLevel>(
    editingEvent?.priority ?? defaultPriority,
  );
  const [status, setStatus] = useState<CalendarEventStatus>(
    editingEvent?.status ?? "planned",
  );

  const [fieldErrors, setFieldErrors] = useState<CalendarEventFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlightRef.current || submitting) return;

    const payload: CalendarEventFormInput = {
      title,
      description,
      location,
      kind,
      start_date: startDate,
      start_time: startTime,
      end_date: endDate,
      end_time: endTime,
      all_day: allDay,
      timezone,
      priority,
      status,
    };

    const { errors, normalized } = validateCalendarEventInput(payload);
    setFieldErrors(errors);
    setFormError(null);
    if (!normalized) return;

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      const result = editingEvent
        ? await updateCalendarEventAction(editingEvent.id, payload)
        : await createCalendarEventAction(payload);

      if (!result.ok) {
        setFormError(result.error);
        if (result.fieldErrors) setFieldErrors(result.fieldErrors);
        return;
      }

      onSaved(
        editingEvent
          ? `Updated "${result.event.title}".`
          : `Added "${result.event.title}".`,
      );
      onClose();
    } catch {
      setFormError(
        "No connection right now. Your text is still here — please try again.",
      );
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      variant="sheet"
      title={editingEvent ? "Edit event" : "Add event"}
      description="Timed events require an end time after the start time."
    >
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
        {formError ? (
          <div
            role="alert"
            className="rounded-[var(--radius-input)] border border-danger/30 bg-danger-bg px-3.5 py-2.5 text-sm text-danger"
          >
            {formError}
          </div>
        ) : null}

        <Input
          id="event-title"
          label="Title"
          placeholder="e.g. Dentist appointment"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            if (fieldErrors.title) {
              setFieldErrors((prev) => ({ ...prev, title: undefined }));
            }
          }}
          error={fieldErrors.title}
          disabled={submitting}
          required
        />

        <div className="grid gap-3 tablet:grid-cols-2">
          <Select
            id="event-kind"
            label="Type"
            value={kind}
            onChange={(e) => setKind(e.target.value as CalendarEventKind)}
            options={CALENDAR_EVENT_KINDS.map((k) => ({
              value: k,
              label: CALENDAR_KIND_LABELS[k],
            }))}
            error={fieldErrors.kind}
            disabled={submitting}
          />

          <Select
            id="event-status"
            label="Status"
            value={status}
            onChange={(e) => setStatus(e.target.value as CalendarEventStatus)}
            options={CALENDAR_EVENT_STATUSES.map((s) => ({
              value: s,
              label: s.charAt(0).toUpperCase() + s.slice(1),
            }))}
            error={fieldErrors.status}
            disabled={submitting}
          />
        </div>

        <Toggle
          id="event-all-day"
          label="All-day"
          description="Keeps this date across time zones."
          checked={allDay}
          onChange={setAllDay}
          disabled={submitting}
        />

        <div className="grid gap-3 tablet:grid-cols-2">
          <DateInput
            id="event-start-date"
            label="Start date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              if (!endDate || endDate < e.target.value) {
                setEndDate(e.target.value);
              }
            }}
            error={fieldErrors.start_date}
            disabled={submitting}
            required
          />
          {!allDay ? (
            <Input
              id="event-start-time"
              type="time"
              label="Start time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              error={fieldErrors.start_time}
              disabled={submitting}
              required
            />
          ) : (
            <DateInput
              id="event-end-date-allday"
              label="End date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              error={fieldErrors.end_date}
              disabled={submitting}
            />
          )}
        </div>

        {!allDay ? (
          <div className="grid gap-3 tablet:grid-cols-2">
            <DateInput
              id="event-end-date"
              label="End date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              error={fieldErrors.end_date}
              disabled={submitting}
            />
            <Input
              id="event-end-time"
              type="time"
              label="End time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              error={fieldErrors.end_time}
              disabled={submitting}
              required={kind === "event"}
            />
          </div>
        ) : null}

        <div className="grid gap-3 tablet:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Select
              id="event-priority"
              label="Priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as PriorityLevel)}
              options={PRIORITY_ORDER.map((level) => ({
                value: level,
                label: PRIORITY_META[level].label,
              }))}
              error={fieldErrors.priority}
              disabled={submitting}
            />
            <div>
              <PriorityIndicator level={priority} />
            </div>
          </div>

          <Input
            id="event-timezone"
            label="Time zone"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
            error={fieldErrors.timezone}
            disabled={submitting}
            required
          />
        </div>

        <Input
          id="event-location"
          label="Location (optional)"
          placeholder="Place or link"
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          error={fieldErrors.location}
          disabled={submitting}
        />

        <Textarea
          id="event-description"
          label="Notes (optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          error={fieldErrors.description}
          disabled={submitting}
        />

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-divider pt-4">
          {editingEvent && onDelete ? (
            <Button
              variant="destructive"
              size="sm"
              disabled={submitting}
              onClick={() => onDelete(editingEvent)}
            >
              Delete
            </Button>
          ) : (
            <span />
          )}

          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              {submitting
                ? "Saving…"
                : editingEvent
                  ? "Save changes"
                  : "Add event"}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
}
