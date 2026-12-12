"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { Trash2, type LucideIcon } from "lucide-react";
import { ModalDialog } from "@/components/modal-dialog";

/**
 * Bekräftelse innan något oåterkalleligt, i stället för webbläsarens `confirm()`.
 * Fokus, Escape och bakgrund sköts av `ModalDialog`.
 *
 * Fokus börjar på Avbryt: ett tryck på Enter av bara farten ska inte ta bort
 * något. Det sköts av `showModal()`, som fokuserar första knappen – Avbryt
 * står därför först i DOM:en, även där den visas sist (`flex-col-reverse`).
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
  tone = "danger",
  icon: Icon = Trash2,
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  /**
   * `danger` för det som inte går att ångra (ta bort). `neutral` för det som bara
   * nollställer något, som att rensa filtret: röd varningsfärg där hade skrämt i
   * onödan.
   */
  tone?: "danger" | "neutral";
  icon?: LucideIcon;
}) {
  const tc = useTranslations("common");
  // Ett id per dialog: bevakningssidan har en per kort.
  const titleId = useId();

  return (
    <ModalDialog open={open} onClose={onClose} labelledBy={titleId}>
      <div className="flex gap-4 p-6">
        <div
          className={`grid size-10 shrink-0 place-items-center rounded-full border ${
            tone === "danger" ? "border-danger-line bg-danger-soft text-danger" : "border-accent-line bg-accent-soft text-accent"
          }`}
        >
          <Icon className="size-5" />
        </div>
        <div className="min-w-0 pt-1">
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          {description && <p className="mt-1.5 text-sm text-muted">{description}</p>}
        </div>
      </div>
      {/* `method="dialog"`: båda knapparna stänger dialogen när formuläret skickas. */}
      <form method="dialog" className="flex flex-col-reverse gap-2 border-t border-line bg-subtle px-6 py-4 sm:flex-row sm:justify-end">
        <button className="btn-secondary">{tc("cancel")}</button>
        <button
          className={tone === "danger" ? "btn bg-danger text-surface hover:opacity-90 active:scale-[0.98]" : "btn-primary"}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </form>
    </ModalDialog>
  );
}
