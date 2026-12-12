"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { cameFromList } from "@/lib/list-view";

/**
 * "Alla lägenheter" på annonsens sida. Kom man hit från listan går den bakåt i
 * historiken, precis som webbläsarens bakåtknapp, så att listan står kvar där man
 * lämnade den. Kom man från ett mail, en push eller en delad länk finns ingen
 * lista att gå tillbaka till, och då är det en vanlig länk till /lagenheter.
 */
export function BackToList({ label }: { label: string }) {
  const router = useRouter();
  return (
    <Link
      href="/lagenheter"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        if (!cameFromList(window.location.pathname)) return;
        e.preventDefault();
        router.back();
      }}
      className="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-accent"
    >
      <ArrowLeft className="size-4" /> {label}
    </Link>
  );
}
