import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIncidentsTables1794076026194 implements MigrationInterface {
  name = 'CreateIncidentsTables1794076026194';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."incident_category" AS ENUM('plomberie', 'électricité', 'chauffage', 'serrurerie', 'autre')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."incident_urgency" AS ENUM('faible', 'moyenne', 'haute', 'critique')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."incident_status" AS ENUM('nouveau', 'en_cours', 'résolu', 'annulé')`,
    );
    await queryRunner.query(
      `CREATE TABLE "incidents" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "owner_id" uuid NOT NULL, "lease_id" uuid NOT NULL, "property_id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "title" character varying(150) NOT NULL, "category" "public"."incident_category" NOT NULL, "urgency" "public"."incident_urgency" NOT NULL, "description" text NOT NULL, "status" "public"."incident_status" NOT NULL DEFAULT 'nouveau', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_ccb34c01719889017e2246469f9" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_incidents_tenant" ON "incidents"  ("tenant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_incidents_owner_created" ON "incidents"  ("owner_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TABLE "incident_events" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "incident_id" uuid NOT NULL, "status" "public"."incident_status" NOT NULL, "comment" character varying(1000) NOT NULL, "author_name" character varying(201) NOT NULL, "author_role" "public"."user_role" NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_1230e0a50df3503eed115634297" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_incident_events_incident" ON "incident_events"  ("incident_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "incidents" ADD CONSTRAINT "FK_incidents_owner" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "incidents" ADD CONSTRAINT "FK_incidents_lease" FOREIGN KEY ("lease_id") REFERENCES "leases"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "incidents" ADD CONSTRAINT "FK_incidents_property" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "incidents" ADD CONSTRAINT "FK_incidents_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "incident_events" ADD CONSTRAINT "FK_incident_events_incident" FOREIGN KEY ("incident_id") REFERENCES "incidents"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "incident_events" DROP CONSTRAINT "FK_incident_events_incident"`,
    );
    await queryRunner.query(
      `ALTER TABLE "incidents" DROP CONSTRAINT "FK_incidents_tenant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "incidents" DROP CONSTRAINT "FK_incidents_property"`,
    );
    await queryRunner.query(
      `ALTER TABLE "incidents" DROP CONSTRAINT "FK_incidents_lease"`,
    );
    await queryRunner.query(
      `ALTER TABLE "incidents" DROP CONSTRAINT "FK_incidents_owner"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_incident_events_incident"`,
    );
    await queryRunner.query(`DROP TABLE "incident_events"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_incidents_owner_created"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_incidents_tenant"`);
    await queryRunner.query(`DROP TABLE "incidents"`);
    await queryRunner.query(`DROP TYPE "public"."incident_status"`);
    await queryRunner.query(`DROP TYPE "public"."incident_urgency"`);
    await queryRunner.query(`DROP TYPE "public"."incident_category"`);
  }
}
