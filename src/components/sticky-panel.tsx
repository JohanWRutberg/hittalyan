"use client";

import { createContext, useContext } from "react";

/**
 * Om den fastnaglade panelen (karta + filter + sortering) ligger uppe i toppen.
 *
 * Delarna renderas av olika komponenter men ska se ut som ett fält: raka hörn där
 * de möter varandra, och kompaktare höjd. Kartan äger tillståndet och delar det
 * här, i stället för att varje del mäter scrollen för sig.
 */
const StickyPanelContext = createContext(false);

export const StickyPanelProvider = StickyPanelContext.Provider;
export const useStickyPanel = () => useContext(StickyPanelContext);

/**
 * Scrollar tillbaka till panelens plats i flödet, så att träffarna hamnar direkt
 * under den. Används efter en sökning: man har ofta scrollat ned genom formuläret
 * till Sök-knappen, och när det fälls ihop hade listans början annars legat ovanför
 * skärmen – det man såg efter sökningen var mitten av träfflistan.
 */
const RevealResultsContext = createContext<() => void>(() => {});

export const RevealResultsProvider = RevealResultsContext.Provider;
export const useRevealResults = () => useContext(RevealResultsContext);

/**
 * Stänger av fastnaglingen så länge filtret är utfällt.
 *
 * Formuläret är ofta högre än skärmen. Fastnaglat fick det därför en maxhöjd med
 * egen scrollbar, och när panelen fastnade mitt i scrollen krympte formuläret
 * med ett ryck. Hela formuläret kan inte heller ligga i en fastnaglad panel: den
 * nedre delen, med Sök-knappen, hade hamnat utanför skärmen utan att gå att nå.
 * Utfällt scrollar man därför igenom filtret som en vanlig sida.
 */
const SuspendStickyContext = createContext<(suspended: boolean) => void>(() => {});

export const SuspendStickyProvider = SuspendStickyContext.Provider;
export const useSuspendSticky = () => useContext(SuspendStickyContext);
