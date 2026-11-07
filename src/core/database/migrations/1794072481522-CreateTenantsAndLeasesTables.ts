import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateTenantsAndLeasesTables1794072481522 implements MigrationInterface {
  name = 'CreateTenantsAndLeasesTables1794072481522';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "tenants" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "owner_id" uuid NOT NULL, "first_name" character varying(100) NOT NULL, "last_name" character varying(100) NOT NULL, "email" character varying(255) NOT NULL, "phone" character varying(30) NOT NULL DEFAULT '', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_53be67a04681c66b87ee27c9321" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_tenants_owner_last_name" ON "tenants"  ("owner_id", "last_name") `,
    );
    await queryRunner.query(
      `CREATE TABLE "leases" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "owner_id" uuid NOT NULL, "property_id" uuid NOT NULL, "tenant_id" uuid NOT NULL, "monthly_rent" numeric(10,2) NOT NULL, "charges" numeric(10,2) NOT NULL, "deposit" numeric(10,2) NOT NULL, "start_date" date NOT NULL, "end_date" date, "duration_label" character varying(50) NOT NULL, "terminated_at" date, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_leases_dates_ordered" CHECK ("end_date" IS NULL OR "end_date" >= "start_date"), CONSTRAINT "CHK_leases_amounts_positive" CHECK ("monthly_rent" >= 0 AND "charges" >= 0 AND "deposit" >= 0), CONSTRAINT "PK_2668e338ab2d27079170ea55ea2" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_leases_owner" ON "leases"  ("owner_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_leases_active_tenant" ON "leases"  ("tenant_id") WHERE "terminated_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_leases_active_property" ON "leases"  ("property_id") WHERE "terminated_at" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" ADD CONSTRAINT "FK_tenants_owner" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leases" ADD CONSTRAINT "FK_leases_owner" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leases" ADD CONSTRAINT "FK_leases_property" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "leases" ADD CONSTRAINT "FK_leases_tenant" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "leases" DROP CONSTRAINT "FK_leases_tenant"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leases" DROP CONSTRAINT "FK_leases_property"`,
    );
    await queryRunner.query(
      `ALTER TABLE "leases" DROP CONSTRAINT "FK_leases_owner"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tenants" DROP CONSTRAINT "FK_tenants_owner"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_leases_active_property"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_leases_active_tenant"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_leases_owner"`);
    await queryRunner.query(`DROP TABLE "leases"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_tenants_owner_last_name"`,
    );
    await queryRunner.query(`DROP TABLE "tenants"`);
  }
}
