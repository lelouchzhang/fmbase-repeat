"use client";

import { useState, useTransition } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DATA_TYPE, TABLE_EDITOR_INTENT } from "@fmbase/constants";
import type { DataType } from "@fmbase/types";
import { addColumnSchema } from "@/features/table-editor/client.schema";
import { tableEditorAction } from "@/features/table-editor/action";
import { cn } from "cn";

type AddColumnValues = z.infer<typeof addColumnSchema>;

interface AddColumnDialogProps {
  orgSlug: string;
  projectSlug: string;
  tableName: string;
  onAdded: () => void;
  className?: string;
}

const DEFAULT_VALUES: Omit<AddColumnValues, "tableName"> = {
  name: "",
  type: "text",
  defaultValue: "",
};

export function AddColumnDialog({
  orgSlug,
  projectSlug,
  tableName,
  onAdded,
  className,
}: AddColumnDialogProps) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const form = useForm<AddColumnValues>({
    resolver: zodResolver(addColumnSchema),
    defaultValues: { tableName, ...DEFAULT_VALUES },
  });

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setError(null);
      form.reset({ tableName, ...DEFAULT_VALUES });
    }
    setOpen(next);
  };

  const onSubmit = form.handleSubmit((values) => {
    setError(null);

    const formData = new FormData();
    formData.set("intent", TABLE_EDITOR_INTENT.ADD_COLUMN);
    formData.set("tableName", tableName);
    formData.set("name", values.name);
    formData.set("type", values.type);
    formData.set("defaultValue", values.defaultValue ?? "");

    startTransition(async () => {
      const result = await tableEditorAction(
        { oSlug: orgSlug, pSlug: projectSlug },
        {},
        formData,
      );

      if (result.error) {
        setError(result.error);
        return;
      }

      handleOpenChange(false);
      onAdded();
    });
  });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            className={cn("h-7 w-7", className)}
            aria-label={`Add column to ${tableName}`}
          />
        }
      >
        <Plus size={12} />
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a column</DialogTitle>
          <DialogDescription>
            Add a new column to <span className="font-mono">{tableName}</span>.
          </DialogDescription>
        </DialogHeader>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <FieldGroup>
            <Controller
              name="name"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="add-column-name">Name</FieldLabel>
                  <Input
                    {...field}
                    id="add-column-name"
                    placeholder="column_name"
                    className="font-mono"
                    aria-invalid={fieldState.invalid}
                  />
                  {fieldState.invalid && (
                    <FieldError errors={[fieldState.error]} />
                  )}
                </Field>
              )}
            />

            <Controller
              name="type"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="add-column-type">Type</FieldLabel>
                  <Select
                    value={field.value}
                    onValueChange={(v) => field.onChange(v as DataType)}
                  >
                    <SelectTrigger
                      id="add-column-type"
                      className="w-full"
                      aria-invalid={fieldState.invalid}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {DATA_TYPE.map((t) => (
                        <SelectItem
                          key={t}
                          value={t}
                          className="font-mono text-xs"
                        >
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {fieldState.invalid && (
                    <FieldError errors={[fieldState.error]} />
                  )}
                </Field>
              )}
            />

            <Controller
              name="defaultValue"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="add-column-default">
                    Default
                  </FieldLabel>
                  <Input
                    {...field}
                    id="add-column-default"
                    value={field.value ?? ""}
                    placeholder="NULL"
                    className="font-mono"
                    aria-invalid={fieldState.invalid}
                  />
                  {fieldState.invalid && (
                    <FieldError errors={[fieldState.error]} />
                  )}
                </Field>
              )}
            />
          </FieldGroup>

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? "Adding..." : "Add column"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
