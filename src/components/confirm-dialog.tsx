"use client";

import { useEffect, useId, useRef } from "react";
import { useTranslations } from "next-intl";
import { Trash2 } from "lucide-react";

/**
 * Bekräftelse innan något oåterkalleligt, i stället för webbläsarens `confirm()`.
 *
 * Bygger på det inbyggda `<dialog>` med `showModal()`. Det ger gratis det som
 * en egen modal måste bygga för hand: fokus stängs in i dialogen, sidan bakom
 * blir inert, Escape stänger, och fokus går tillbaka till knappen som öppnade
 * den. Dialogen hamnar dessutom i webbläsarens översta lager, så den behöver
 * ingen portal trots att korten är `motion.div` med `transform` (jämför
 * `image-lightbox.tsx`).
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
}: {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const tc = useTranslations("common");
  const ref = useRef<HTMLDialogElement>(null);
  // Ett id per dialog: bevakningssidan har en per kort.
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  // En modal dialog hindrar inte sidan bakom från att scrolla.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      // `close` skickas hur dialogen än stängs: knapparna, Escape eller klick utanför.
      onClose={onClose}
      onClick={(e) => {
        // Innehållet fyller hela dialogen, så ett klick på själva elementet
        // kan bara ha träffat bakgrunden.
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
      aria-labelledby={titleId}
      className="confirm-dialog m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-line bg-surface p-0 text-ink shadow-lift"
    >
      <div className="flex gap-4 p-6">
        <div className="grid size-10 shrink-0 place-items-center rounded-full border border-danger-line bg-danger-soft text-danger">
          <Trash2 className="size-5" />
        </div>
        <div className="min-w-0 pt-1">
          <h2 id={titleId} className="text-base font-semibold">
            {title}
          </h2>
          {description && <p className="mt-1.5 text-sm text-muted">{description}</p>}
        </div>
      </div>
      <div className="flex flex-col-reverse gap-2 border-t border-line bg-subtle px-6 py-4 sm:flex-row sm:justify-end">
        <button type="button" className="btn-secondary" onClick={() => ref.current?.close()}>
          {tc("cancel")}
        </button>
        <button
          type="button"
          className="btn bg-danger text-surface hover:opacity-90 active:scale-[0.98]"
          onClick={() => {
            onConfirm();
            ref.current?.close();
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
