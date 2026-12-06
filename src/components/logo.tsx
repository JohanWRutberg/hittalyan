import Link from "next/link";
import { Building2 } from "lucide-react";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} aria-label="Hitta Lyan" className="flex shrink-0 items-center gap-2 text-ink">
      {/* Hyreshus, inte villa. Samma tunna kontur som platshållaren på annonser
          utan bild, men i accentfärg så att den syns även i ljust läge (där
          platshållarens ljusa ton hade försvunnit mot den vita menyn).
          Favicon och app-ikonerna har kvar sin fyllda platta – de ritas av
          scripts/generate-icons.mjs och ska läsas i 16 px. */}
      <Building2 className="size-9 text-accent" strokeWidth={1.5} aria-hidden />
      <span className="whitespace-nowrap text-base font-bold tracking-tight max-[379px]:hidden sm:text-lg">Hitta Lyan</span>
    </Link>
  );
}
