import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { tr } from "@/i18n";
import { TaskChecklist } from "./TaskChecklist";
import { TaskPrerequisites } from "./TaskPrerequisites";
import { TagsInput } from "./TagsInput";
import type { Field } from "./EntityDialog";

const NONE = "__none";

export function EntityField({
  field,
  value,
  addPlaceholder,
  busy,
  added,
  adding,
  newName,
  shown,
  createPending,
  onChange,
  onStartAdding,
  onStopAdding,
  onNewNameChange,
  onAddNew,
  onShownChange,
}: {
  field: Field;
  value: unknown;
  addPlaceholder?: string | undefined;
  busy: boolean;
  added: { value: string; label: string }[];
  adding: boolean;
  newName: string;
  shown: boolean;
  createPending: boolean;
  onChange: (field: string, value: unknown) => void;
  onStartAdding: () => void;
  onStopAdding: () => void;
  onNewNameChange: (value: string) => void;
  onAddNew: () => void;
  onShownChange: (shown: boolean) => void;
}) {
  const id = `f-${field.name}`;
  const span = field.full || field.type === "textarea" ? "sm:col-span-2" : "";
  const set = (next: unknown) => onChange(field.name, next);

  if (field.type === "dependencies")
    return (
      <div className="sm:col-span-2">
        <TaskPrerequisites
          value={typeof value === "string" ? value : null}
          taskId={field.taskId}
          onChange={set}
          disabled={busy}
        />
      </div>
    );
  if (field.type === "checklist")
    return (
      <div className="sm:col-span-2">
        <TaskChecklist
          value={typeof value === "string" ? value : null}
          onChange={set}
          disabled={busy}
        />
      </div>
    );
  if (field.type === "checkbox")
    return (
      <label className={`flex items-center gap-2 text-sm ${span}`}>
        <Checkbox checked={!!value} onCheckedChange={(checked) => set(!!checked)} /> {field.label}
      </label>
    );

  return (
    <div className={`grid min-w-0 gap-1.5 ${span}`}>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={id}>{field.label}</Label>
        {addPlaceholder && !adding && (
          <button
            type="button"
            className="flex items-center gap-1 text-xs text-primary hover:underline"
            onClick={onStartAdding}
          >
            <Plus className="h-3 w-3" /> {tr("entity_dialog.new")}
          </button>
        )}
      </div>
      {adding && addPlaceholder && (
        <div className="flex gap-2">
          <Input
            autoFocus
            placeholder={addPlaceholder}
            value={newName}
            onChange={(event) => onNewNameChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                onAddNew();
              }
              if (event.key === "Escape") {
                event.preventDefault();
                onStopAdding();
              }
            }}
          />
          <Button
            type="button"
            size="sm"
            disabled={!newName.trim() || createPending}
            onClick={onAddNew}
          >
            {tr("shared.create")}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onStopAdding}>
            ×
          </Button>
        </div>
      )}
      {field.type === "tags" ? (
        <TagsInput
          id={id}
          value={value == null ? "" : String(value)}
          onChange={set}
          suggestions={field.suggestions ?? []}
        />
      ) : field.type === "textarea" ? (
        <Textarea
          id={id}
          value={String(value ?? "")}
          onChange={(event) => set(event.target.value)}
          rows={3}
        />
      ) : field.type === "select" ? (
        <Select
          value={value ? String(value) : field.required ? "" : NONE}
          {...(field.required ? { required: true, name: field.name } : {})}
          onValueChange={(selected) => {
            if (selected !== "") set(selected === NONE ? null : selected);
          }}
        >
          <SelectTrigger id={id}>
            <SelectValue placeholder="–" />
          </SelectTrigger>
          <SelectContent>
            {!field.required && <SelectItem value={NONE}>–</SelectItem>}
            {[
              ...(field.options ?? []),
              ...added.filter(
                (option) => !field.options?.some((item) => item.value === option.value),
              ),
            ].map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (field.type === "date" || field.type === "time") &&
        !field.required &&
        (value === null || value === undefined || value === "") &&
        !shown ? (
        <Button
          id={id}
          type="button"
          variant="outline"
          className="justify-start font-normal text-muted-foreground"
          onClick={() => onShownChange(true)}
        >
          <Plus data-icon="inline-start" />{" "}
          {field.type === "date" ? tr("entity_dialog.add_date") : tr("entity_dialog.add_time")}
        </Button>
      ) : (field.type === "date" || field.type === "time") && !field.required ? (
        <div className="flex gap-1">
          <Input
            id={id}
            type={field.type}
            autoFocus={shown && !value}
            value={value === null || value === undefined ? "" : String(value)}
            onChange={(event) => set(event.target.value)}
          />
          <Button
            type="button"
            size="icon"
            variant="ghost"
            aria-label={tr("entity_dialog.clear")}
            onClick={() => {
              set(null);
              onShownChange(false);
            }}
          >
            ×
          </Button>
        </div>
      ) : (
        <Input
          id={id}
          type={field.type ?? "text"}
          step={field.type === "number" ? "0.01" : undefined}
          required={field.required}
          value={value === null || value === undefined ? "" : String(value)}
          onChange={(event) => set(event.target.value)}
          list={field.suggestions ? `${id}-list` : undefined}
        />
      )}
    </div>
  );
}
