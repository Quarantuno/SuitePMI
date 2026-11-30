ALTER TABLE "preventivi" ADD COLUMN "ricontatta_il" date;--> statement-breakpoint
ALTER TABLE "preventivi" ADD COLUMN "nota_ricontatto" text;--> statement-breakpoint
ALTER TABLE "preventivi" ADD CONSTRAINT "preventivi_ricontatto_coerente" CHECK ("preventivi"."ricontatta_il" >= "preventivi"."data");--> statement-breakpoint
ALTER TABLE "preventivi" ADD CONSTRAINT "preventivi_nota_ricontatto_lunghezza" CHECK (char_length("preventivi"."nota_ricontatto") BETWEEN 1 AND 1000);