-- Morgonmailet med dagens Instagramförslag, ett per dag.
CREATE TABLE "InstagramPlanMail" (
    "day" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InstagramPlanMail_pkey" PRIMARY KEY ("day")
);
