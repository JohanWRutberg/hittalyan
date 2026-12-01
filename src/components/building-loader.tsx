/**
 * Laddningsindikator byggd på logotypens hus (Lucides `building-2`, samma
 * former som i logotypen, favicon och app-ikonerna). Huset ritas upp, porten och
 * fönstren tänds ett i taget, och sedan börjar det om. Animationen ligger i
 * globals.css (`bl-*`).
 *
 * Ren SVG och CSS, utan hookar, så att den fungerar både i server- och
 * klientkomponenter.
 */
export function BuildingLoader({ className = "size-5", strokeWidth = 2 }: { className?: string; strokeWidth?: number }) {
  const light = (i: number) => ({ "--i": i }) as React.CSSProperties;
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`shrink-0 overflow-visible ${className}`}
    >
      <path className="bl-outline" pathLength={1} d="M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" />
      <path
        className="bl-outline bl-wing"
        pathLength={1}
        d="M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2"
      />
      {/* Nerifrån och upp: porten först, sedan våning för våning. */}
      <path className="bl-light" style={light(0)} d="M14 21v-3a2 2 0 0 0-4 0v3" />
      <path className="bl-light" style={light(1)} d="M10 12h4" />
      <path className="bl-light" style={light(2)} d="M10 8h4" />
    </svg>
  );
}

/**
 * Laddningskortet mitt på skärmen: huset med ett mjukt sken bakom och en rad text.
 * Ligger `fixed`, så det syns var på sidan man än står. Ingen backdrop-blur: den
 * laggar på mobil (se CLAUDE.md), och listan under tonas redan ned.
 */
export function PageLoaderCard({ label }: { label: string }) {
  return (
    // Ingen egen role="status": den som visar kortet bestämmer hur det annonseras,
    // så att det inte blir två nästlade live-regioner (loading.tsx har redan en).
    <div className="pointer-events-none fixed inset-0 z-40 grid place-items-center p-6">
      <div className="bl-enter card flex flex-col items-center gap-3 px-8 py-6 shadow-lift">
        <span className="relative grid size-16 place-items-center">
          <span aria-hidden className="bl-halo absolute inset-0 rounded-full bg-accent-soft blur-md" />
          <BuildingLoader className="relative size-11 text-accent" strokeWidth={1.75} />
        </span>
        <span className="whitespace-nowrap text-sm font-medium text-muted">{label}</span>
      </div>
    </div>
  );
}
