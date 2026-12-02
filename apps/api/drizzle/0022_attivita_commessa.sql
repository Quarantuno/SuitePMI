CREATE TABLE "attivita_commessa" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"azienda_id" uuid NOT NULL,
	"commessa_id" uuid NOT NULL,
	"titolo" text NOT NULL,
	"descrizione" text,
	"scadenza" date,
	"stato" text NOT NULL,
	CONSTRAINT "attivita_commessa_stato_valido" CHECK ("attivita_commessa"."stato" IN ('da_fare', 'in_corso', 'completata')),
	CONSTRAINT "attivita_commessa_titolo_valido" CHECK (char_length("attivita_commessa"."titolo") BETWEEN 1 AND 160),
	CONSTRAINT "attivita_commessa_descrizione_valida" CHECK (char_length("attivita_commessa"."descrizione") BETWEEN 1 AND 2000)
);
--> statement-breakpoint
ALTER TABLE "attivita_commessa" ADD CONSTRAINT "attivita_commessa_azienda_id_aziende_id_fk" FOREIGN KEY ("azienda_id") REFERENCES "public"."aziende"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attivita_commessa" ADD CONSTRAINT "attivita_commessa_commessa_id_commesse_id_fk" FOREIGN KEY ("commessa_id") REFERENCES "public"."commesse"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attivita_commessa_azienda_commessa_idx" ON "attivita_commessa" USING btree ("azienda_id","commessa_id");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON attivita_commessa TO suite_app;
--> statement-breakpoint
ALTER TABLE attivita_commessa ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON attivita_commessa
  USING (azienda_id = NULLIF(current_setting('app.azienda_id', true), '')::uuid)
  WITH CHECK (azienda_id = NULLIF(current_setting('app.azienda_id', true), '')::uuid);
