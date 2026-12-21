-- Bots saved before paper mode existed were all trading live. Keep them live; only new bots start in paper.
UPDATE "bot_runtime" SET "mode" = 'live';
