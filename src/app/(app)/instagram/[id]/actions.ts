"use server";

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { proposeAnother, publishPost, skipPost, tokenMatches } from "@/lib/instagram/posts";

/** Instagram tar högst 2 200 tecken i en inläggstext. */
const MAX_CAPTION = 2200;

export interface PublishState {
  error?: string;
  permalink?: string | null;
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

export async function publishAction(_prev: PublishState | undefined, form: FormData): Promise<PublishState> {
  try {
    const post = await authorizedPost(form);
    const caption = String(form.get("caption") ?? "").trim();
    if (!caption) return { error: "Texten får inte vara tom." };
    if (caption.length > MAX_CAPTION) return { error: `Texten är ${caption.length} tecken. Instagram tar högst ${MAX_CAPTION}.` };
    const done = await publishPost(post, caption);
    return { permalink: done.permalink };
  } catch (err) {
    return { error: (err as Error).message };
  }
}

/** Stoppar förslaget: inget inlägg i dag, och inget publiceras automatiskt. */
export async function skipAction(form: FormData) {
  const post = await authorizedPost(form);
  await skipPost(post);
  redirect(`/instagram/${post.id}?t=${encodeURIComponent(post.token)}`);
}

/** Byter mot den valda annonsen, eller nästa i turordningen, och visar det nya förslaget. */
export async function swapAction(form: FormData) {
  const post = await authorizedPost(form);
  const listingId = String(form.get("listingId") ?? "") || undefined;
  const next = await proposeAnother(post, listingId);
  if (!next) redirect(`/instagram/${post.id}?t=${encodeURIComponent(post.token)}`);
  redirect(`/instagram/${next.id}?t=${encodeURIComponent(next.token)}`);
}
