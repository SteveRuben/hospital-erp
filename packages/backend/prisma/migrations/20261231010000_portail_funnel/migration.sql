-- Online booking funnel: one counter per day and step. No visitor, patient,
-- address or device is recorded: only how many times each step was reached.
CREATE TABLE IF NOT EXISTS "portail_funnel" (
  "jour"  DATE        NOT NULL,
  "etape" VARCHAR(32) NOT NULL,
  "total" INTEGER     NOT NULL DEFAULT 0,
  CONSTRAINT "portail_funnel_pkey" PRIMARY KEY ("jour", "etape")
);
