import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRentsTables1794073864551 implements MigrationInterface {
  name = 'CreateRentsTables1794073864551';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "rent_payments" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "owner_id" uuid NOT NULL, "lease_id" uuid NOT NULL, "period_start" date NOT NULL, "due_date" date NOT NULL, "amount" numeric(10,2) NOT NULL, "amount_paid" numeric(10,2), "payment_date" date, "payment_method" character varying(50), "comment" character varying(500), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "CHK_rent_payments_amounts_positive" CHECK ("amount" >= 0 AND ("amount_paid" IS NULL OR "amount_paid" >= 0)), CONSTRAINT "PK_deca3deaaf83de65c31d5efe8a3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_rent_payments_owner_due" ON "rent_payments"  ("owner_id", "due_date") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_rent_payments_lease_period" ON "rent_payments"  ("lease_id", "period_start") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."rent_reminder_type" AS ENUM('simple', 'mise_en_demeure')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."rent_reminder_status" AS ENUM('envoyé', 'reçu', 'payé')`,
    );
    await queryRunner.query(
      `CREATE TABLE "rent_reminders" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "owner_id" uuid NOT NULL, "rent_id" uuid NOT NULL, "type" "public"."rent_reminder_type" NOT NULL, "sent_on" date NOT NULL, "status" "public"."rent_reminder_status" NOT NULL DEFAULT 'envoyé', "email_delivered" boolean NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_042d7348f52bf7018a623f02066" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_rent_reminders_rent" ON "rent_reminders"  ("rent_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "rent_payments" ADD CONSTRAINT "FK_rent_payments_owner" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "rent_payments" ADD CONSTRAINT "FK_rent_payments_lease" FOREIGN KEY ("lease_id") REFERENCES "leases"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "rent_reminders" ADD CONSTRAINT "FK_rent_reminders_owner" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "rent_reminders" ADD CONSTRAINT "FK_rent_reminders_rent" FOREIGN KEY ("rent_id") REFERENCES "rent_payments"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "rent_reminders" DROP CONSTRAINT "FK_rent_reminders_rent"`,
    );
    await queryRunner.query(
      `ALTER TABLE "rent_reminders" DROP CONSTRAINT "FK_rent_reminders_owner"`,
    );
    await queryRunner.query(
      `ALTER TABLE "rent_payments" DROP CONSTRAINT "FK_rent_payments_lease"`,
    );
    await queryRunner.query(
      `ALTER TABLE "rent_payments" DROP CONSTRAINT "FK_rent_payments_owner"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_rent_reminders_rent"`);
    await queryRunner.query(`DROP TABLE "rent_reminders"`);
    await queryRunner.query(`DROP TYPE "public"."rent_reminder_status"`);
    await queryRunner.query(`DROP TYPE "public"."rent_reminder_type"`);
    await queryRunner.query(
      `DROP INDEX "public"."UQ_rent_payments_lease_period"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_rent_payments_owner_due"`,
    );
    await queryRunner.query(`DROP TABLE "rent_payments"`);
  }
}
