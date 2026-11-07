import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIncidentAttachmentsTable1794078712192 implements MigrationInterface {
  name = 'CreateIncidentAttachmentsTable1794078712192';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "incident_attachments" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "incident_id" uuid NOT NULL, "storage_key" character varying(255) NOT NULL, "original_name" character varying(200) NOT NULL, "mime_type" character varying(100) NOT NULL, "size_bytes" integer NOT NULL, "uploaded_by_name" character varying(200) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_c4cdf0dc167f160d5a997fbbbd6" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_incident_attachments_incident" ON "incident_attachments"  ("incident_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "incident_attachments" ADD CONSTRAINT "FK_incident_attachments_incident" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "incident_attachments" DROP CONSTRAINT "FK_incident_attachments_incident"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_incident_attachments_incident"`,
    );
    await queryRunner.query(`DROP TABLE "incident_attachments"`);
  }
}
