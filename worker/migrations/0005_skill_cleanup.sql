ALTER TABLE settings ADD COLUMN cleanupFrequency TEXT NOT NULL DEFAULT 'monthly' CHECK(cleanupFrequency IN ('off','weekly','monthly'));
-- statement-breakpoint
ALTER TABLE settings ADD COLUMN cleanupDoneAt INTEGER;
-- statement-breakpoint
ALTER TABLE settings ADD COLUMN cleanupOfferedAt INTEGER;
