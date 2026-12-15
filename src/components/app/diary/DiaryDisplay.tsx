import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useFileUrl } from "@/components/app/doc-open";
import { tr } from "@/i18n";
import { MAX_DIARY_LINKS, diaryConditionKey, type DiaryWeather } from "@/lib/diary";
import type { DiaryMedia } from "@/lib/schema";

export function WeatherSummary({ weather }: { weather: DiaryWeather }) {
  return (
    <div className="rounded-lg bg-muted/60 p-3 text-sm">
      <p className="font-medium">{tr(diaryConditionKey(weather.code), { code: weather.code })}</p>
      {(weather.temperatureMin !== null || weather.temperatureMax !== null) && (
        <p className="text-muted-foreground">
          {tr("diary.temperature_range", {
            min: weather.temperatureMin ?? "–",
            max: weather.temperatureMax ?? "–",
          })}
        </p>
      )}
      {weather.precipitation !== null && (
        <p className="text-muted-foreground">
          {tr("diary.precipitation", { value: weather.precipitation })}
        </p>
      )}
      <p className="mt-2 flex flex-wrap gap-2 text-xs">
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline">
          {tr("diary.weather_attribution")}
        </a>
        <a
          href="https://creativecommons.org/licenses/by/4.0/"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          {tr("diary.weather_license")}
        </a>
      </p>
    </div>
  );
}

export function DiaryMediaItem({
  media,
  onOpen,
  onRemove,
  removing,
}: {
  media: DiaryMedia;
  onOpen: () => void;
  onRemove: () => void;
  removing: boolean;
}) {
  const src = useFileUrl(media.storage_path);
  const pending = media.storage_path?.startsWith("offline:") ?? false;
  const isImage = media.mime_type?.startsWith("image/") ?? false;
  const isVideo = media.mime_type?.startsWith("video/") ?? false;
  return (
    <li className="min-w-0 overflow-hidden rounded-lg border">
      {src && isImage && (
        <Button
          type="button"
          variant="ghost"
          className="block h-auto w-full cursor-zoom-in rounded-none p-0"
          aria-label={tr("diary.open_photo", { name: media.name })}
          onClick={onOpen}
        >
          <img
            src={src}
            alt={media.name}
            className="aspect-[4/3] w-full object-cover"
            loading="lazy"
          />
        </Button>
      )}
      {src && isVideo && (
        <video
          src={src}
          controls
          preload="metadata"
          className="aspect-[4/3] w-full bg-black object-contain"
        />
      )}
      <div className="flex items-center gap-2 p-2">
        {src && !isImage && !isVideo && (
          <a
            href={src}
            target="_blank"
            rel="noreferrer"
            className="min-w-0 flex-1 truncate underline"
          >
            {media.name}
          </a>
        )}
        {(!src || isImage || isVideo) && (
          <span className="min-w-0 flex-1 truncate text-sm">{media.name}</span>
        )}
        {pending && (
          <span className="text-xs text-muted-foreground">{tr("diary.media_pending")}</span>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={removing}
              aria-label={tr("diary.media_remove", { name: media.name })}
              onClick={onRemove}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{tr("diary.media_remove", { name: media.name })}</TooltipContent>
        </Tooltip>
      </div>
    </li>
  );
}

export type RecordPickerRow = { id: string; label: string; suggested?: boolean };
export type RecordPickerGroup = { id: string; label: string; rows: RecordPickerRow[] };

export function RecordPicker({
  id,
  label,
  description,
  values,
  rows = [],
  groups,
  onChange,
}: {
  id: string;
  label: string;
  description?: string;
  values: string[];
  rows?: RecordPickerRow[];
  groups?: RecordPickerGroup[];
  onChange: (values: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const sortSuggestions = (left: RecordPickerRow, right: RecordPickerRow) =>
    Number(!!right.suggested) - Number(!!left.suggested);
  const visibleRows = rows
    .filter((row) => row.label.toLocaleLowerCase().includes(normalizedQuery))
    .sort(sortSuggestions);
  const visibleGroups = groups?.flatMap((group) => {
    const groupRows = group.rows
      .filter((row) => `${group.label} ${row.label}`.toLocaleLowerCase().includes(normalizedQuery))
      .sort(sortSuggestions);
    return groupRows.length ? [{ ...group, rows: groupRows }] : [];
  });
  const hasRows = groups ? groups.some((group) => group.rows.length > 0) : rows.length > 0;
  const renderRow = (row: RecordPickerRow, groupLabel?: string) => (
    <label
      key={row.id}
      className="flex cursor-pointer items-start gap-2 rounded-md p-2 text-sm hover:bg-muted"
    >
      <Checkbox
        className="mt-0.5"
        aria-label={
          groupLabel ? tr("diary.subtask_label", { task: groupLabel, title: row.label }) : undefined
        }
        checked={values.includes(row.id)}
        disabled={!values.includes(row.id) && values.length >= MAX_DIARY_LINKS}
        onCheckedChange={(checked) =>
          onChange(checked ? [...values, row.id] : values.filter((value) => value !== row.id))
        }
      />
      <span className="min-w-0">
        {row.label}
        {row.suggested && (
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {tr("diary.matches_day")}
          </span>
        )}
      </span>
    </label>
  );
  return (
    <details className="min-w-0 rounded-lg border p-3">
      <summary className="cursor-pointer rounded-sm text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {label} <span className="ml-1 text-muted-foreground">({values.length})</span>
      </summary>
      {description && <p className="mt-2 text-xs text-muted-foreground">{description}</p>}
      {values.length >= MAX_DIARY_LINKS && (
        <p className="mt-2 text-xs text-muted-foreground">{tr("diary.too_many_links")}</p>
      )}
      <div className="mt-3 grid gap-2">
        <Label className="sr-only" htmlFor={`${id}-search`}>
          {tr("diary.search_links", { label })}
        </Label>
        <Input
          id={`${id}-search`}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={tr("diary.search")}
        />
        {groups ? (
          <div className="grid max-h-48 gap-3 overflow-y-auto">
            {visibleGroups?.map((group) => (
              <fieldset key={group.id} className="grid gap-1 border-l-2 border-border pl-3">
                <legend className="px-1 text-sm font-medium">{group.label}</legend>
                {group.rows.map((row) => renderRow(row, group.label))}
              </fieldset>
            ))}
            {!visibleGroups?.length && (
              <p className="py-2 text-xs text-muted-foreground">
                {hasRows ? tr("diary.no_links") : tr("diary.no_subtasks")}
              </p>
            )}
          </div>
        ) : (
          <fieldset className="grid max-h-48 gap-1 overflow-y-auto">
            <legend className="sr-only">{label}</legend>
            {visibleRows.map((row) => renderRow(row))}
            {!visibleRows.length && (
              <p className="py-2 text-xs text-muted-foreground">{tr("diary.no_links")}</p>
            )}
          </fieldset>
        )}
      </div>
    </details>
  );
}

export function EntryText({ label, text }: { label: string; text: string }) {
  return (
    <div>
      <h3 className="text-sm font-medium">{label}</h3>
      <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
