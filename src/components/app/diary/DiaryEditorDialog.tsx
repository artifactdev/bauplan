import type { Dispatch, RefObject, SetStateAction } from "react";
import { CloudSun, CheckCheck } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { tr } from "@/i18n";
import {
  DIARY_LINK_TABLES,
  diarySubtaskKey,
  diarySubtasks,
  refreshDiarySuggestions,
  type DiarySubtaskLink,
  type DiarySuggestions,
  type DiaryWeather,
} from "@/lib/diary";
import { MAX_DIARY_MEDIA_MB } from "@/lib/limits";
import type { DiaryMedia, Project, Workspace } from "@/lib/schema";
import { eur, fmtDate } from "@/lib/format";
import { normalizeLegacyExpense } from "@/lib/expenses";
import { cn } from "@/lib/utils";
import {
  DiaryMediaItem,
  RecordPicker,
  WeatherSummary,
  type RecordPickerGroup,
} from "./DiaryDisplay";

export type DiaryDraft = {
  entry_date: string;
  title: string;
  weather_snapshot: DiaryWeather | null;
  work_done: string;
  progress: string;
  issues: string;
  task_ids: string[];
  subtask_links: DiarySubtaskLink[];
  event_ids: string[];
  trade_ids: string[];
  offer_ids: string[];
  payment_ids: string[];
};

export type DiaryWizardStep = "report" | "media" | null;

type DiaryEditorState = {
  formOpen: boolean;
  busy: boolean;
  editingId: string | null;
  wizardStep: DiaryWizardStep;
  draft: DiaryDraft;
  weatherLoading: boolean;
  uploading: boolean;
  tooManyLinks: boolean;
};

type DiaryEditorData = {
  ws: Workspace;
  project: Project | undefined;
  projectId: string | null;
  suggestions: DiarySuggestions;
  suggestionCount: number;
  subtasks: ReturnType<typeof diarySubtasks>;
  subtaskGroups: RecordPickerGroup[];
};

type DiaryEditorActions = {
  setFormOpen: Dispatch<SetStateAction<boolean>>;
  setWizardStep: Dispatch<SetStateAction<DiaryWizardStep>>;
  setDraft: Dispatch<SetStateAction<DiaryDraft>>;
  save: () => Promise<void>;
  changeDate: (date: string) => void;
  loadWeather: () => Promise<void>;
  uploadMedia: (files: FileList | null) => Promise<void>;
  mediaForEntry: (entryId: string) => DiaryMedia[];
  openPhoto: (media: DiaryMedia, title: string) => void;
  requestMediaDelete: (media: DiaryMedia) => void;
  changeIds: (key: keyof typeof DIARY_LINK_TABLES, values: string[]) => void;
};

type DiaryEditorRefs = {
  editorHeading: RefObject<HTMLHeadingElement | null>;
  stepHeading: RefObject<HTMLHeadingElement | null>;
  editorTrigger: RefObject<HTMLButtonElement | null>;
};

export function DiaryEditorDialog({
  state,
  data,
  actions,
  refs,
}: {
  state: DiaryEditorState;
  data: DiaryEditorData;
  actions: DiaryEditorActions;
  refs: DiaryEditorRefs;
}) {
  const { formOpen, busy, editingId, wizardStep, draft, weatherLoading, uploading, tooManyLinks } =
    state;
  const { ws, project, projectId, suggestions, suggestionCount, subtasks, subtaskGroups } = data;
  const {
    setFormOpen,
    setWizardStep,
    setDraft,
    save,
    changeDate,
    loadWeather,
    uploadMedia,
    mediaForEntry,
    openPhoto,
    requestMediaDelete,
    changeIds,
  } = actions;
  const { editorHeading, stepHeading, editorTrigger } = refs;
  const mediaInputId = "diary-media-upload";
  return (
    <Dialog
      open={formOpen}
      onOpenChange={(open) => {
        if (!busy) setFormOpen(open);
      }}
    >
      <DialogContent
        className="flex max-h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
        closeLabel={tr("diary.close_form")}
        closeDisabled={busy}
        onInteractOutside={(event) => event.preventDefault()}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (wizardStep) stepHeading.current?.focus();
          else editorHeading.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          editorTrigger.current?.focus();
        }}
      >
        <DialogHeader className="shrink-0 border-b px-5 py-5 pr-12 text-left">
          <DialogTitle ref={editorHeading} tabIndex={-1}>
            {wizardStep ? tr("diary.new_entry") : tr("diary.edit_entry")}
          </DialogTitle>
          <DialogDescription>{tr("diary.editor_help")}</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 overflow-y-auto p-5">
          {wizardStep && (
            <ol className="mb-4 flex flex-wrap gap-2 text-sm">
              {(["report", "media"] as const).map((step, index) => (
                <li
                  key={step}
                  aria-current={wizardStep === step ? "step" : undefined}
                  className={cn(
                    "rounded-md px-3 py-2",
                    wizardStep === step ? "bg-muted font-medium" : "text-muted-foreground",
                  )}
                >
                  {index + 1}. {tr(`diary.step_${step}`)}
                </li>
              ))}
            </ol>
          )}
          {wizardStep && (
            <h3 ref={stepHeading} tabIndex={-1} className="mb-3 font-medium">
              {tr(`diary.step_${wizardStep}`)}
            </h3>
          )}
          <form
            id="diary-entry-form"
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (wizardStep !== "media") void save();
            }}
          >
            {wizardStep !== "media" && (
              <>
                <div className="grid w-full max-w-48 gap-1.5">
                  <Label htmlFor="diary-entry-date">{tr("diary.entry_date")}</Label>
                  <Input
                    id="diary-entry-date"
                    type="date"
                    required
                    value={draft.entry_date}
                    onChange={(event) => changeDate(event.target.value)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="diary-entry-title">{tr("diary.entry_title")}</Label>
                  <Input
                    id="diary-entry-title"
                    maxLength={160}
                    required
                    value={draft.title}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, title: event.target.value }))
                    }
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="diary-work-done">{tr("diary.work_done")}</Label>
                  <Textarea
                    id="diary-work-done"
                    rows={3}
                    maxLength={10_000}
                    value={draft.work_done}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, work_done: event.target.value }))
                    }
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="diary-progress">{tr("diary.progress")}</Label>
                  <Textarea
                    id="diary-progress"
                    rows={2}
                    maxLength={10_000}
                    value={draft.progress}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, progress: event.target.value }))
                    }
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="diary-issues">{tr("diary.issues")}</Label>
                  <Textarea
                    id="diary-issues"
                    rows={2}
                    maxLength={10_000}
                    value={draft.issues}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, issues: event.target.value }))
                    }
                  />
                </div>
                <Alert role="status">
                  <CheckCheck className="size-4" />
                  <AlertDescription>
                    <p>
                      {tr("diary.day_suggestions", {
                        tasks: suggestions.task_ids.length,
                        subtasks: suggestions.subtask_links.length,
                        offers: suggestions.offer_ids.length,
                        payments: suggestions.payment_ids.length,
                      })}
                    </p>
                    <p className="mt-1 text-muted-foreground">{tr("diary.day_suggestions_help")}</p>
                    {editingId && suggestionCount > 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        onClick={() =>
                          setDraft((current) => ({
                            ...current,
                            task_ids: [...new Set([...current.task_ids, ...suggestions.task_ids])],
                            subtask_links: refreshDiarySuggestions(
                              current.subtask_links,
                              [],
                              suggestions.subtask_links,
                            ),
                            offer_ids: [
                              ...new Set([...current.offer_ids, ...suggestions.offer_ids]),
                            ],
                            payment_ids: [
                              ...new Set([...current.payment_ids, ...suggestions.payment_ids]),
                            ],
                          }))
                        }
                      >
                        {tr("diary.apply_day_suggestions")}
                      </Button>
                    )}
                  </AlertDescription>
                </Alert>
                {tooManyLinks && (
                  <Alert variant="destructive">
                    <AlertDescription>{tr("diary.too_many_links")}</AlertDescription>
                  </Alert>
                )}
                <section className="grid items-start gap-3 md:grid-cols-3">
                  <RecordPicker
                    id="diary-task-links"
                    label={tr("diary.tasks")}
                    values={draft.task_ids}
                    rows={ws.tasks.map((item) => ({
                      id: item.id,
                      label: item.title,
                      suggested: suggestions.task_ids.includes(item.id),
                    }))}
                    onChange={(values) => changeIds("task_ids", values)}
                  />
                  <RecordPicker
                    id="diary-subtask-links"
                    label={tr("diary.subtasks")}
                    description={tr("diary.subtasks_help")}
                    values={draft.subtask_links.map(diarySubtaskKey)}
                    groups={subtaskGroups}
                    onChange={(values) =>
                      setDraft((current) => ({
                        ...current,
                        subtask_links: subtasks
                          .filter((item) => values.includes(item.id))
                          .map((item) => item.link),
                      }))
                    }
                  />
                  <RecordPicker
                    id="diary-offer-links"
                    label={tr("diary.offers")}
                    values={draft.offer_ids}
                    rows={ws.offers.map((item) => ({
                      id: item.id,
                      label: `${item.title || item.contractor} · ${fmtDate(item.offer_date)} · ${eur(item.amount, true)}`,
                      suggested: suggestions.offer_ids.includes(item.id),
                    }))}
                    onChange={(values) => changeIds("offer_ids", values)}
                  />
                  <RecordPicker
                    id="diary-payment-links"
                    label={tr("diary.payments")}
                    values={draft.payment_ids}
                    rows={ws.expenses
                      .filter(
                        (item) =>
                          normalizeLegacyExpense(item).status === "bezahlt" ||
                          draft.payment_ids.includes(item.id),
                      )
                      .map((item) => ({
                        id: item.id,
                        label: `${item.title} · ${fmtDate(item.payment_date)} · ${eur(item.amount, true)}`,
                        suggested: suggestions.payment_ids.includes(item.id),
                      }))}
                    onChange={(values) => changeIds("payment_ids", values)}
                  />
                  <RecordPicker
                    id="diary-event-links"
                    label={tr("diary.events")}
                    values={draft.event_ids}
                    rows={ws.events.map((item) => ({
                      id: item.id,
                      label: `${item.event_date} · ${item.title}`,
                    }))}
                    onChange={(values) => changeIds("event_ids", values)}
                  />
                  <RecordPicker
                    id="diary-trade-links"
                    label={tr("diary.trades")}
                    values={draft.trade_ids}
                    rows={ws.trades.map((item) => ({ id: item.id, label: item.name }))}
                    onChange={(values) => changeIds("trade_ids", values)}
                  />
                </section>
                <section className="grid gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label>{tr("diary.weather")}</Label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={weatherLoading || !projectId}
                      onClick={() => void loadWeather()}
                    >
                      <CloudSun data-icon="inline-start" />
                      {weatherLoading ? tr("diary.weather_fetching") : tr("diary.weather_load")}
                    </Button>
                  </div>
                  {draft.weather_snapshot && <WeatherSummary weather={draft.weather_snapshot} />}
                  {!draft.weather_snapshot &&
                    (project?.weather_latitude == null || project.weather_longitude == null ? (
                      <Link to="/einstellungen" className="text-xs text-muted-foreground underline">
                        {tr("diary.weather_location_required")}
                      </Link>
                    ) : (
                      <p className="text-xs text-muted-foreground">{tr("diary.weather_no_data")}</p>
                    ))}
                </section>
              </>
            )}
            {wizardStep === "media" && (
              <Alert role="status">
                <AlertDescription>{tr("diary.report_saved")}</AlertDescription>
              </Alert>
            )}
            {editingId && (wizardStep === null || wizardStep === "media") && (
              <section className="grid gap-3">
                <div>
                  <Label htmlFor={mediaInputId}>{tr("diary.media")}</Label>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {tr("diary.media_help", { max: MAX_DIARY_MEDIA_MB })}
                  </p>
                </div>
                <Input
                  id={mediaInputId}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/heic,image/heif,video/mp4,video/webm,video/quicktime"
                  disabled={busy}
                  onChange={(event) => {
                    void uploadMedia(event.currentTarget.files);
                    event.currentTarget.value = "";
                  }}
                />
                {uploading && (
                  <p role="status" className="text-sm text-muted-foreground">
                    {tr("diary.media_uploading")}
                  </p>
                )}
                {mediaForEntry(editingId).length > 0 && (
                  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {mediaForEntry(editingId).map((media) => (
                      <DiaryMediaItem
                        key={media.id}
                        media={media}
                        onOpen={() => openPhoto(media, draft.title)}
                        removing={busy}
                        onRemove={() => requestMediaDelete(media)}
                      />
                    ))}
                  </ul>
                )}
              </section>
            )}
          </form>
        </div>
        <DialogFooter className="shrink-0 justify-end border-t px-5 py-4">
          {wizardStep === "media" ? (
            <>
              <Button
                key="back-to-report"
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setWizardStep("report")}
              >
                {tr("diary.back_to_report")}
              </Button>
              <Button type="button" disabled={busy} onClick={() => setFormOpen(false)}>
                {tr(
                  editingId && mediaForEntry(editingId).length === 0
                    ? "diary.finish_without_media"
                    : "diary.finish",
                )}
              </Button>
            </>
          ) : (
            <Button
              key="save-report"
              type="submit"
              form="diary-entry-form"
              disabled={busy || tooManyLinks}
            >
              {wizardStep ? tr("diary.save_and_continue") : tr("diary.update_entry")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
