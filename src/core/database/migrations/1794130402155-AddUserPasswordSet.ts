import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserPasswordSet1794130402155 implements MigrationInterface {
  name = 'AddUserPasswordSet1794130402155';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "password_set" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "password_set"`);
  }
}
