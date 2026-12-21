"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import type { LucideIcon } from "lucide-react";
import { ModalDialog } from "@/components/modal-dialog";

/**
 * Fråga efter ett värde, i stället för webbläsarens `prompt()`. Samma utseende
 * som `ConfirmDialog`, med ett fält under rubriken.
 *
 * Fältet får fokus när dialogen öppnas (det är första fokuserbara elementet),
 * och Enter i fältet bekräftar. Det fungerar för att Avbryt är `type="button"`:
 * Enter trycker formulärets första skicka-knapp, och hade Avbryt varit en sådan
 * hade Enter avbrutit. Avbryt står ändå först i DOM:en och visas sist på mobil
 * (`flex-col-reverse`), som i `ConfirmDialog`.
 */
export function PromptDialog({
  open,
  title,
  description,
  label,
  defaultValue = "",
  type = "text",
  confirmLabel,
  onConfirm,
  onClose,
  tone = "neutral",
  icon: Icon,
}: {
  open: boolean;
  title: string;
  description?: string;
  label: string;
  defaultValue?: string;
  /** `number` tar bara heltal från 1; tomt är tillåtet. */
  type?: "text" | "number";
  confirmLabel: string;
  onConfirm: (value: string) => void;
  onClose: () => void;
  tone?: "danger" | "neutral";
  icon?: LucideIcon;
}) {
  const tc = useTranslations("common");
  const titleId = useId();
  const inputId = useId();

  return (
    <ModalDialog open={open} onClose={onClose} labelledBy={titleId}>
      {/* `key`: fältet börjar om från `defaultValue` varje gång dialogen öppnas. */}
      <form
        key={String(open)}
        method="dialog"
        onSubmit={(e) => onConfirm(String(new FormData(e.currentTarget).get("value") ?? "").trim())}
      >
        <div className="flex gap-4 p-6">
          {Icon && (
            <div
              className={`grid size-10 shrink-0 place-items-center rounded-full border ${
                tone === "danger" ? "border-danger-line bg-danger-soft text-danger" : "border-accent-line bg-accent-soft text-accent"
              }`}
            >
              <Icon className="size-5" />
            </div>
          )}
          <div className="min-w-0 flex-1 pt-1">
            <h2 id={titleId} className="text-base font-semibold">
              {title}
            </h2>
            {description && <p className="mt-1.5 text-sm text-muted">{description}</p>}
            <label htmlFor={inputId} className="mt-4 block text-sm font-medium">
              {label}
            </label>
            <input
              id={inputId}
              name="value"
              type={type}
              defaultValue={defaultValue}
              autoComplete="off"
              className="input mt-1.5"
              {...(type === "number" ? { min: 1, step: 1, inputMode: "numeric" as const } : {})}
            />
          </div>
        </div>
        <div className="flex flex-col-reverse gap-2 border-t border-line bg-subtle px-6 py-4 sm:flex-row sm:justify-end">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {tc("cancel")}
          </button>
          <button
            type="submit"
            className={tone === "danger" ? "btn bg-danger text-surface hover:opacity-90 active:scale-[0.98]" : "btn-primary"}
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
}
