import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePropertyComparisons1794200000000 implements MigrationInterface {
  name = 'CreatePropertyComparisons1794200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "property_comparisons" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "property_id" uuid NOT NULL, "title" character varying(120) NOT NULL, "category" character varying(60) NOT NULL, "done_on" date, "before_storage_key" character varying(255) NOT NULL, "before_mime_type" character varying(100) NOT NULL, "before_size_bytes" integer NOT NULL, "after_storage_key" character varying(255) NOT NULL, "after_mime_type" character varying(100) NOT NULL, "after_size_bytes" integer NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_92412d3e3fa60cf5998b1684965" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_property_comparisons_property" ON "property_comparisons"  ("property_id", "created_at") `,
    );
    await queryRunner.query(
      `ALTER TABLE "property_comparisons" ADD CONSTRAINT "FK_property_comparisons_property" FOREIGN KEY ("property_id") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "property_comparisons" DROP CONSTRAINT "FK_property_comparisons_property"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_property_comparisons_property"`,
    );
    await queryRunner.query(`DROP TABLE "property_comparisons"`);
  }
}
