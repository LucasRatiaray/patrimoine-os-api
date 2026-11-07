import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPropertyListedFlag1794089924439 implements MigrationInterface {
  name = 'AddPropertyListedFlag1794089924439';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "properties" ADD "is_listed" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "properties" DROP COLUMN "is_listed"`);
  }
}
