"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { choose, publishPost, reroll, reviewPath, saveCaption, skipPost, tokenMatches } from "@/lib/instagram/posts";
import { INSTAGRAM_FEED_TAG } from "@/lib/public-cache";

/** Instagram tar högst 2 200 tecken i en inläggstext. */
const MAX_CAPTION = 2200;

export interface PublishState {
  error?: string;
  permalink?: string | null;
  saved?: boolean;
}

/**
 * Granskningssidan når man via länken i förhandsmailet, utan inloggning. Den
 * hemliga nyckeln i länken är behörigheten, så den prövas i varje åtgärd.
 */
async function authorizedPost(form: FormData) {
  const id = String(form.get("id") ?? "");
  const post = id ? await prisma.instagramPost.findUnique({ where: { id } }) : null;
  if (!post || !tokenMatches(post, String(form.get("t") ?? ""))) throw new Error("Länken gäller inte.");
  return post;
}

function checkCaption(caption: string): string | undefined {
  if (!caption) return "Texten får inte vara tom.";
  if (caption.length > MAX_CAPTION) return `Texten är ${caption.length} tecken. Instagram tar högst ${MAX_CAPTION}.`;
}

/** Publicerar direkt, eller sparar bara texten om knappen "Spara texten" användes. */
export async function publishAction(_prev: PublishState | undefined, form: FormData): Promise<PublishState> {
  try {
    const post = await authorizedPost(form);
    const caption = String(form.get("caption") ?? "").trim();
    const invalid = checkCaption(caption);
    if (invalid) return { error: invalid };
    if (form.get("intent") === "save") {
      if (!(await saveCaption(post, caption))) return { error: "Förslaget är redan publicerat eller bortvalt." };
      return { saved: true };
    }
    const done = await publishPost(post, caption);
    updateTag(INSTAGRAM_FEED_TAG);
    return { permalink: done.permalink };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

/** Stoppar inlägget: inget publiceras på den här platsen. */
export async function skipAction(form: FormData) {
  const post = await authorizedPost(form);
  await skipPost(post);
  redirect(reviewPath(post));
}

/** Väljer ett av inläggets alternativ. Det är det som publiceras på utsatt tid. */
export async function chooseAction(form: FormData) {
  const post = await authorizedPost(form);
  await choose(post, String(form.get("listingId") ?? ""));
  redirect(reviewPath(post));
}

/** Fem nya alternativ, slumpade inom varje nivå från innerstaden och utåt. */
export async function rerollAction(form: FormData) {
  const post = await authorizedPost(form);
  const next = await reroll(post);
  redirect(`${reviewPath(post)}${next ? "" : "&slut=1"}`);
}
