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
 * under den. Används efter en sökning från den fastnaglade panelen: annars kan
 * listans början redan ha scrollat förbi bakom panelen, och det man ser efter
 * sökningen är mitten av träfflistan – eller ingenting.
 */
const RevealResultsContext = createContext<() => void>(() => {});

export const RevealResultsProvider = RevealResultsContext.Provider;
export const useRevealResults = () => useContext(RevealResultsContext);
