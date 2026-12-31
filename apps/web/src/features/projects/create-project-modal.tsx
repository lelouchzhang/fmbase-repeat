"use client";
import { z } from "zod";
import { createProjectSchema } from "./client.schema";
import { startTransition, useActionState, useState } from "react";
import { projectsAction, type ProjectsActionState } from "./action";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { PlusIcon } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PROJECTS_INTENT } from "@fmbase/constants";

interface CreateProjectModalProps {
  slug: string;
}

type CreateProjectValues = z.infer<typeof createProjectSchema>;

export function CreateProjectModal({ slug }: CreateProjectModalProps) {
  const [open, setOpen] = useState(false);
  const boundAction = projectsAction.bind(null, { slug });

  const form = useForm<CreateProjectValues>({
    resolver: zodResolver(createProjectSchema),
    defaultValues: { name: "" },
  });

  const [, formAction, isPending] = useActionState(
    async (prev: ProjectsActionState, formData: FormData) => {
      const result = await boundAction(prev, formData);
      if (result.success) {
        setOpen(false);
        form.reset();
      }
      return result;
    },
    {},
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button size="sm">
            <PlusIcon size={14} className="mr-1.5" />
            New project
          </Button>
        }
      />

      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create a new project</DialogTitle>
          <DialogDescription>
            Each project gets its own database schema, URL, and API keys.
          </DialogDescription>
        </DialogHeader>

        <form
          action={formAction}
          noValidate
          onSubmitCapture={async (e) => {
            // 同步调用 preventDefault()，校验成功后再通过 startTransition 派发 action
            e.preventDefault();

            const submitter = (e.nativeEvent as SubmitEvent).submitter;
            const formData = submitter
              ? new FormData(e.currentTarget, submitter)
              : new FormData(e.currentTarget);

            // 兜底逻辑，用来处理“没有明确点击某个按钮”的情况
            // 用 has 判断更健壮，不依赖 submitter 有无
            if (!formData.has("intent")) {
              formData.set("intent", PROJECTS_INTENT.CREATE);
            }
            const ok = await form.trigger(undefined, { shouldFocus: true });
            if (!ok) return;

            // client 运行时的妥协
            startTransition(() => {
              formAction(formData);
            });
          }}
          className="space-y-4"
        >
          <FieldGroup>
            <Controller
              name="name"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="project-name">Project name</FieldLabel>
                  <Input
                    {...field}
                    id="project-name"
                    placeholder="my-project"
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
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              name="intent"
              value={PROJECTS_INTENT.CREATE}
              disabled={isPending}
            >
              {isPending ? "Creating..." : "Create project"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
