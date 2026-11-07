import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePropertiesTable1786600000000 implements MigrationInterface {
  name = 'CreatePropertiesTable1786600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."property_status" AS ENUM('libre', 'occupé', 'travaux')`,
    );
    await queryRunner.query(
      `CREATE TABLE "properties" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "owner_id" uuid NOT NULL,
        "name" character varying(150) NOT NULL,
        "address" character varying(255) NOT NULL,
        "status" "public"."property_status" NOT NULL DEFAULT 'libre',
        "monthly_rent" numeric(10,2) NOT NULL,
        "charges" numeric(10,2) NOT NULL DEFAULT '0',
        "deposit" numeric(10,2) NOT NULL DEFAULT '0',
        "dpe" character varying(50) NOT NULL DEFAULT '',
        "description" text NOT NULL DEFAULT '',
        "image_url" character varying(2048),
        "photos" text array NOT NULL DEFAULT '{}',
        "latitude" numeric(9,6),
        "longitude" numeric(9,6),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "deleted_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_properties_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_properties_amounts_positive" CHECK ("monthly_rent" >= 0 AND "charges" >= 0 AND "deposit" >= 0)
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_properties_owner_created" ON "properties" ("owner_id", "created_at")`,
    );
    // Suppression du compte propriétaire (droit à l'effacement) : ses biens partent avec.
    await queryRunner.query(
      `ALTER TABLE "properties" ADD CONSTRAINT "FK_properties_owner" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" DROP CONSTRAINT "FK_properties_owner"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_properties_owner_created"`,
    );
    await queryRunner.query(`DROP TABLE "properties"`);
    await queryRunner.query(`DROP TYPE "public"."property_status"`);
  }
}
