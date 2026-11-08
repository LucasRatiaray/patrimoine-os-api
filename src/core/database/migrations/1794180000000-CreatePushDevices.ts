import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePushDevices1794180000000 implements MigrationInterface {
  name = 'CreatePushDevices1794180000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "push_devices" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "user_id" uuid NOT NULL, "token" character varying(255) NOT NULL, "platform" character varying(10) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_push_devices" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_push_devices_user" ON "push_devices" ("user_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_push_devices_token" ON "push_devices" ("token") `,
    );
    await queryRunner.query(
      `ALTER TABLE "push_devices" ADD CONSTRAINT "FK_push_devices_user" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "push_devices" DROP CONSTRAINT "FK_push_devices_user"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_push_devices_token"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_push_devices_user"`);
    await queryRunner.query(`DROP TABLE "push_devices"`);
  }
}
