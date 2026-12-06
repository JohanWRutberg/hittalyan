"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Grunden för sajtens modaler (bekräftelsen i `confirm-dialog.tsx`, tacket efter
 * köp i `purchase-dialog.tsx`).
 *
 * Bygger på det inbyggda `<dialog>` med `showModal()`. Det ger gratis det som
 * en egen modal måste bygga för hand: fokus stängs in i dialogen, sidan bakom
 * blir inert, Escape stänger, och fokus går tillbaka till knappen som öppnade
 * den. Dialogen hamnar dessutom i webbläsarens översta lager, så den behöver
 * ingen portal trots att korten är `motion.div` med `transform` (jämför
 * `image-lightbox.tsx`).
 *
 * `showModal()` fokuserar första fokuserbara elementet. Lägg därför den knapp
 * som ska ha fokus först i DOM:en.
 *
 * Knapparna stänger dialogen genom att ligga i ett `<form method="dialog">`, som
 * webbläsaren stänger dialogen för vid submit. Då går stängningen samma väg som
 * Escape och klick utanför, och `onClose` anropas en gång oavsett hur den
 * stängdes.
 */
export function ModalDialog({
  open,
  onClose,
  labelledBy,
  className = "max-w-md",
  children,
}: {
  open: boolean;
  onClose: () => void;
  labelledBy: string;
  /** Bredd och annat som skiljer modalerna åt. */
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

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
      aria-labelledby={labelledBy}
      className={`modal-dialog m-auto w-[calc(100%-2rem)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-lift ${className}`}
    >
      {children}
    </dialog>
  );
}
