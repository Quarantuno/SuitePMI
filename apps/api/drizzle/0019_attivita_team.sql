CREATE TABLE "attivita_team" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"azienda_id" uuid NOT NULL,
	"tipo" text NOT NULL,
	"attore_email" text NOT NULL,
	"destinatario_email" text NOT NULL,
	"ruolo_precedente" text,
	"ruolo_nuovo" text,
	"quando" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attivita_team" ADD CONSTRAINT "attivita_team_azienda_id_aziende_id_fk" FOREIGN KEY ("azienda_id") REFERENCES "public"."aziende"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attivita_team_azienda_quando_idx" ON "attivita_team" USING btree ("azienda_id","quando" DESC NULLS LAST,"id" DESC NULLS LAST);
--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON attivita_team FROM suite_app;
--> statement-breakpoint
GRANT SELECT, INSERT ON attivita_team TO suite_app;
--> statement-breakpoint
ALTER TABLE attivita_team ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY lettura_attivita_team ON attivita_team FOR SELECT
  USING (azienda_id = NULLIF(current_setting('app.azienda_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY scrittura_attivita_team ON attivita_team FOR INSERT
  WITH CHECK (azienda_id = NULLIF(current_setting('app.azienda_id', true), '')::uuid);
