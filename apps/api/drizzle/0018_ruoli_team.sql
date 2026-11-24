CREATE TABLE "inviti_team" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"azienda_id" uuid NOT NULL,
	"email" text NOT NULL,
	"ruolo" text NOT NULL,
	"codice_hash" text NOT NULL,
	"scade_il" timestamp with time zone NOT NULL,
	CONSTRAINT "inviti_team_codice_hash_unique" UNIQUE("codice_hash"),
	CONSTRAINT "inviti_team_ruolo_valido" CHECK ("inviti_team"."ruolo" IN ('hr', 'sales', 'it', 'amministrazione'))
);
--> statement-breakpoint
ALTER TABLE "inviti_team" ADD CONSTRAINT "inviti_team_azienda_id_aziende_id_fk" FOREIGN KEY ("azienda_id") REFERENCES "public"."aziende"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "inviti_team_azienda_email_idx" ON "inviti_team" USING btree ("azienda_id","email");--> statement-breakpoint
ALTER TABLE "membri" ADD CONSTRAINT "membri_ruolo_valido" CHECK ("membri"."ruolo" IN ('titolare', 'admin', 'membro', 'hr', 'sales', 'it', 'amministrazione'));
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON inviti_team TO suite_app;
--> statement-breakpoint
ALTER TABLE inviti_team ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON inviti_team
  USING (azienda_id = NULLIF(current_setting('app.azienda_id', true), '')::uuid)
  WITH CHECK (azienda_id = NULLIF(current_setting('app.azienda_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY lettura_invito ON inviti_team FOR SELECT
  USING (codice_hash = NULLIF(current_setting('app.invito_hash', true), ''));
--> statement-breakpoint
CREATE POLICY riscatto_invito ON inviti_team FOR DELETE
  USING (codice_hash = NULLIF(current_setting('app.invito_hash', true), ''));
