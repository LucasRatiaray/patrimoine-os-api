import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRentalApplicationsTables1794089924440 implements MigrationInterface {
  name = 'CreateRentalApplicationsTables1794089924440';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."application_status" AS ENUM('pending', 'accepted', 'rejected', 'withdrawn')`,
    );
    await queryRunner.query(
      `CREATE TABLE "rental_applications" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "owner_id" uuid NOT NULL, "property_id" uuid NOT NULL, "applicant_id" uuid NOT NULL, "applicant_first_name" character varying(100) NOT NULL, "applicant_last_name" character varying(100) NOT NULL, "applicant_email" character varying(255) NOT NULL, "occupation" character varying(100) NOT NULL, "monthly_income" numeric(10,2) NOT NULL, "comment" character varying(1000) NOT NULL DEFAULT '', "status" "public"."application_status" NOT NULL DEFAULT 'pending', "decided_at" TIMESTAMP WITH TIME ZONE, "tenant_id" uuid, "documents_purged_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_e308ef4efcab21981ea61c964b4" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_rental_applications_pending" ON "rental_applications"  ("property_id", "applicant_id") WHERE "status" = 'pending'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_rental_applications_applicant" ON "rental_applications"  ("applicant_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_rental_applications_owner_created" ON "rental_applications"  ("owner_id", "created_at") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."application_document_category" AS ENUM('identity', 'residence', 'professional', 'tax')`,
    );
    await queryRunner.query(
      `CREATE TABLE "application_documents" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "application_id" uuid NOT NULL, "category" "public"."application_document_category" NOT NULL, "storage_key" character varying(255) NOT NULL, "original_name" character varying(200) NOT NULL, "mime_type" character varying(100) NOT NULL, "size_bytes" integer NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_592142aa992e003beadf1409e9e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_application_documents_category" ON "application_documents"  ("application_id", "category") `,
    );
    await queryRunner.query(
      `ALTER TABLE "rental_applications" ADD CONSTRAINT "FK_rental_applications_owner" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "rental_applications" ADD CONSTRAINT "FK_rental_applications_property" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "rental_applications" ADD CONSTRAINT "FK_rental_applications_applicant" FOREIGN KEY ("applicant_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "rental_applications" ADD CONSTRAINT "FK_rental_applications_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "application_documents" ADD CONSTRAINT "FK_application_documents_application" FOREIGN KEY ("application_id") REFERENCES "rental_applications"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "application_documents" DROP CONSTRAINT "FK_application_documents_application"`,
    );
    await queryRunner.query(
      `ALTER TABLE "rental_applications" DROP CONSTRAINT "FK_rental_applications_tenant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "rental_applications" DROP CONSTRAINT "FK_rental_applications_applicant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "rental_applications" DROP CONSTRAINT "FK_rental_applications_property"`,
    );
    await queryRunner.query(
      `ALTER TABLE "rental_applications" DROP CONSTRAINT "FK_rental_applications_owner"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_application_documents_category"`,
    );
    await queryRunner.query(`DROP TABLE "application_documents"`);
    await queryRunner.query(
      `DROP TYPE "public"."application_document_category"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_rental_applications_owner_created"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_rental_applications_applicant"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_rental_applications_pending"`,
    );
    await queryRunner.query(`DROP TABLE "rental_applications"`);
    await queryRunner.query(`DROP TYPE "public"."application_status"`);
  }
}
