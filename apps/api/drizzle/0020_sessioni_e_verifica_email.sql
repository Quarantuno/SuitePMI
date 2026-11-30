CREATE TABLE "codici_email" (
	"email" text PRIMARY KEY NOT NULL,
	"codice_hash" text NOT NULL,
	"scade_il" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessioni" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"utente_id" uuid NOT NULL,
	"scade_il" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "utenti" ADD COLUMN "email_verificata_il" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessioni" ADD CONSTRAINT "sessioni_utente_id_utenti_id_fk" FOREIGN KEY ("utente_id") REFERENCES "public"."utenti"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "codici_email_scade_il_idx" ON "codici_email" USING btree ("scade_il");--> statement-breakpoint
CREATE INDEX "sessioni_scade_il_idx" ON "sessioni" USING btree ("scade_il");--> statement-breakpoint
CREATE INDEX "sessioni_utente_idx" ON "sessioni" USING btree ("utente_id");