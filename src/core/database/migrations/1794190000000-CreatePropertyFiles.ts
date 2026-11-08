import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePropertyFiles1794190000000 implements MigrationInterface {
  name = 'CreatePropertyFiles1794190000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."property_file_kind" AS ENUM('photo', 'document')`,
    );
    await queryRunner.query(
      `CREATE TABLE "property_files" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "property_id" uuid NOT NULL, "kind" "public"."property_file_kind" NOT NULL, "storage_key" character varying(255) NOT NULL, "original_name" character varying(200) NOT NULL, "mime_type" character varying(100) NOT NULL, "size_bytes" integer NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_19694f0e7ee124fab15a3176d8e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_property_files_property" ON "property_files"  ("property_id", "kind", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "property_files" ADD CONSTRAINT "FK_property_files_property" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "property_files" DROP CONSTRAINT "FK_property_files_property"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_property_files_property"`,
    );
    await queryRunner.query(`DROP TABLE "property_files"`);
    await queryRunner.query(`DROP TYPE "public"."property_file_kind"`);
  }
}
