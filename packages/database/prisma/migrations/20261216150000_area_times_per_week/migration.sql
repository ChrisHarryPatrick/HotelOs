ALTER TABLE "areas" ADD COLUMN "timesPerWeek" INTEGER;

UPDATE "areas" SET "timesPerWeek" = CASE
  WHEN "cleaningFrequencyMinutes" IS NULL THEN NULL
  WHEN "cleaningFrequencyMinutes" < 1440 THEN 7
  ELSE LEAST(21, GREATEST(1, ROUND(10080.0 / "cleaningFrequencyMinutes")::INT))
END;
