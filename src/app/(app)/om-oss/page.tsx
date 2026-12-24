import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { ProsePage } from "@/components/prose-page";
import { Snowfall } from "@/components/snowfall";
import { publicMetadata } from "@/lib/seo";

const SECTIONS = ["what", "why", "how", "independent", "money"] as const;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return publicMetadata({ title: t("pages.about"), description: t("descriptions.about"), path: "/om-oss" });
}

export default async function AboutPage() {
  const t = await getTranslations("about");
  return (
    <>
      <ProsePage
        title={t("title")}
        lead={t("lead")}
        sections={SECTIONS.map((k) => ({ title: t(`sections.${k}.title`), body: t(`sections.${k}.body`) }))}
      />
      <Snowfall />
    </>
  );
}
