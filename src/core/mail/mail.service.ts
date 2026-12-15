import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import type { Env } from '../config/env.config';

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter;
  private readonly from: string;
  private readonly frontendUrl: string;

  constructor(private readonly config: ConfigService<Env, true>) {
    const host = this.config.get('SMTP_HOST', { infer: true });
    const port = this.config.get('SMTP_PORT', { infer: true });
    const user = this.config.get('SMTP_USER', { infer: true });
    const pass = this.config.get('SMTP_PASSWORD', { infer: true });

    this.from = this.config.get('MAIL_FROM', { infer: true });
    this.frontendUrl = this.config.get('FRONTEND_URL', { infer: true });

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: user && pass ? { user, pass } : undefined,
    });
  }

  async sendVerificationEmail(
    to: string,
    firstName: string,
    token: string,
  ): Promise<boolean> {
    const verifyUrl = `${this.frontendUrl}/verify-email?token=${token}&email=${encodeURIComponent(to)}`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px;">
        <h2 style="color: #3b82f6; margin-top: 0;">Bienvenue sur PatrimoineOS !</h2>
        <p>Bonjour ${escapeHtml(firstName)},</p>
        <p>Merci pour votre inscription. Afin de confirmer votre compte et sécuriser vos accès, veuillez cliquer sur le bouton ci-dessous :</p>
        <div style="text-align: center; margin: 32px 0;">
          <a href="${verifyUrl}" style="background-color: #3b82f6; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
            Confirmer mon adresse e-mail
          </a>
        </div>
        <p style="color: #6b7280; font-size: 14px;">Ou copiez ce lien dans votre navigateur :<br /><a href="${verifyUrl}">${verifyUrl}</a></p>
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
        <p style="color: #9ca3af; font-size: 12px;">Ce lien expirera dans 24 heures. Si vous n'avez pas créé de compte, vous pouvez ignorer cet e-mail.</p>
      </div>
    `;

    try {
      await this.transporter.sendMail({
        from: this.from,
        to,
        subject: 'Vérifiez votre adresse e-mail — PatrimoineOS',
        html,
      });
      this.logger.log(`Verification email sent to ${to}`);
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to send verification email to ${to}: ${String(error)}`,
      );
      return false;
    }
  }

  async sendPasswordResetEmail(
    to: string,
    firstName: string,
    token: string,
  ): Promise<boolean> {
    const resetUrl = `${this.frontendUrl}/reset-password?token=${token}&email=${encodeURIComponent(to)}`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px;">
        <h2 style="color: #ef4444; margin-top: 0;">Réinitialisation de mot de passe</h2>
        <p>Bonjour ${escapeHtml(firstName)},</p>
        <p>Nous avons reçu une demande de réinitialisation de mot de passe pour votre compte PatrimoineOS.</p>
        <div style="text-align: center; margin: 32px 0;">
          <a href="${resetUrl}" style="background-color: #ef4444; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
            Réinitialiser mon mot de passe
          </a>
        </div>
        <p style="color: #6b7280; font-size: 14px;">Ou copiez ce lien dans votre navigateur :<br /><a href="${resetUrl}">${resetUrl}</a></p>
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
        <p style="color: #9ca3af; font-size: 12px;">Ce lien expirera dans 1 heure. Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet e-mail en toute sécurité.</p>
      </div>
    `;

    try {
      await this.transporter.sendMail({
        from: this.from,
        to,
        subject: 'Réinitialisation de votre mot de passe — PatrimoineOS',
        html,
      });
      this.logger.log(`Password reset email sent to ${to}`);
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to send password reset email to ${to}: ${String(error)}`,
      );
      return false;
    }
  }

  async sendMagicLinkEmail(
    to: string,
    firstName: string,
    token: string,
  ): Promise<boolean> {
    const magicUrl = `${this.frontendUrl}/magic-link?token=${token}&email=${encodeURIComponent(to)}`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px;">
        <h2 style="color: #6366f1; margin-top: 0;">Connexion instantanée par Lien Magique</h2>
        <p>Bonjour ${escapeHtml(firstName)},</p>
        <p>Vous avez demandé à vous connecter à <strong>PatrimoineOS</strong> sans saisir votre mot de passe.</p>
        <div style="text-align: center; margin: 32px 0;">
          <a href="${magicUrl}" style="background-color: #6366f1; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
            ✨ Me connecter à PatrimoineOS
          </a>
        </div>
        <p style="color: #6b7280; font-size: 14px;">Ou copiez ce lien dans votre navigateur :<br /><a href="${magicUrl}">${magicUrl}</a></p>
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
        <p style="color: #9ca3af; font-size: 12px;">Ce lien magique est valide pendant 15 minutes et ne peut être utilisé qu'une seule fois. Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet e-mail.</p>
      </div>
    `;

    try {
      await this.transporter.sendMail({
        from: this.from,
        to,
        subject: '✨ Votre lien magique de connexion — PatrimoineOS',
        html,
      });
      this.logger.log(`Magic link email sent to ${to}`);
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to send magic link email to ${to}: ${String(error)}`,
      );
      return false;
    }
  }

  async sendAccountDeletionEmail(
    to: string,
    firstName: string,
    token: string,
  ): Promise<boolean> {
    const url = `${this.frontendUrl}/delete-account?token=${encodeURIComponent(token)}`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px;">
        <h2 style="color: #dc2626; margin-top: 0;">Confirmer la suppression de votre compte</h2>
        <p>Bonjour ${escapeHtml(firstName)},</p>
        <p>Vous avez demandé la suppression définitive de votre compte <strong>PatrimoineOS</strong> et des données qui y sont rattachées (Article 17 du RGPD).</p>
        <p>Le lien ci-dessous ouvre une page de confirmation : rien n'est supprimé tant que vous ne confirmez pas.</p>
        <div style="text-align: center; margin: 32px 0;">
          <a href="${url}" style="background-color: #dc2626; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
            Confirmer la suppression
          </a>
        </div>
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
        <p style="color: #9ca3af; font-size: 12px;">Ce lien est valable 30 minutes. Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : votre compte reste actif.</p>
      </div>
    `;

    try {
      await this.transporter.sendMail({
        from: this.from,
        to,
        subject: 'Confirmer la suppression de votre compte — PatrimoineOS',
        html,
      });
      this.logger.log(`Account deletion email sent to ${to}`);
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to send account deletion email to ${to}: ${String(error)}`,
      );
      return false;
    }
  }

  async sendRentReminderEmail(
    to: string,
    reminder: {
      tenantFirstName: string;
      propertyName: string;
      period: string;
      amount: number;
      dueDate: string;
      formalNotice: boolean;
    },
  ): Promise<boolean> {
    const amount = new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: 'EUR',
    }).format(reminder.amount);
    const title = reminder.formalNotice
      ? 'Mise en demeure de payer'
      : 'Rappel de loyer impayé';
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px;">
        <h2 style="color: ${reminder.formalNotice ? '#dc2626' : '#f59e0b'}; margin-top: 0;">${title}</h2>
        <p>Bonjour ${escapeHtml(reminder.tenantFirstName)},</p>
        <p>Sauf erreur de notre part, le loyer de <strong>${escapeHtml(reminder.period)}</strong> pour le logement <strong>${escapeHtml(reminder.propertyName)}</strong>, d'un montant de <strong>${amount}</strong>, était exigible le ${escapeHtml(reminder.dueDate)} et n'a pas été réglé.</p>
        ${
          reminder.formalNotice
            ? '<p>Par la présente, nous vous mettons en demeure de régler cette somme sous huit jours. À défaut, nous nous réservons le droit d’engager les procédures prévues par le bail.</p>'
            : '<p>Merci de procéder au règlement dans les meilleurs délais. Si vous avez déjà effectué le paiement, vous pouvez ignorer ce message.</p>'
        }
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
        <p style="color: #9ca3af; font-size: 12px;">Message envoyé par votre bailleur via PatrimoineOS.</p>
      </div>
    `;

    try {
      await this.transporter.sendMail({
        from: this.from,
        to,
        subject: `${title} — ${reminder.period}`,
        html,
      });
      this.logger.log(`Rent reminder email sent to ${to}`);
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to send rent reminder email to ${to}: ${String(error)}`,
      );
      return false;
    }
  }

  async sendNewIncidentEmail(
    to: string,
    incident: {
      ownerFirstName: string;
      tenantName: string;
      propertyName: string;
      title: string;
      category: string;
      urgency: string;
      description: string;
    },
  ): Promise<boolean> {
    const urgent =
      incident.urgency === 'haute' || incident.urgency === 'critique';
    const incidentsUrl = `${this.frontendUrl}/incidents`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px;">
        <h2 style="color: ${urgent ? '#dc2626' : '#3b82f6'}; margin-top: 0;">Nouvel incident signalé</h2>
        <p>Bonjour ${escapeHtml(incident.ownerFirstName)},</p>
        <p><strong>${escapeHtml(incident.tenantName)}</strong> a signalé un incident sur le logement <strong>${escapeHtml(incident.propertyName)}</strong>.</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
          <tr><td style="padding: 4px 0; color: #6b7280;">Objet</td><td style="padding: 4px 0;"><strong>${escapeHtml(incident.title)}</strong></td></tr>
          <tr><td style="padding: 4px 0; color: #6b7280;">Catégorie</td><td style="padding: 4px 0;">${escapeHtml(incident.category)}</td></tr>
          <tr><td style="padding: 4px 0; color: #6b7280;">Urgence</td><td style="padding: 4px 0;">${escapeHtml(incident.urgency)}</td></tr>
        </table>
        <p style="white-space: pre-line; background: #f9fafb; padding: 12px; border-radius: 6px;">${escapeHtml(incident.description)}</p>
        <div style="text-align: center; margin: 32px 0;">
          <a href="${incidentsUrl}" style="background-color: #3b82f6; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
            Suivre l'incident
          </a>
        </div>
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
        <p style="color: #9ca3af; font-size: 12px;">Notification envoyée par PatrimoineOS.</p>
      </div>
    `;

    try {
      await this.transporter.sendMail({
        from: this.from,
        to,
        subject: `${urgent ? '[Urgent] ' : ''}Incident signalé — ${incident.propertyName}`,
        html,
      });
      this.logger.log(`New incident email sent to ${to}`);
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to send new incident email to ${to}: ${String(error)}`,
      );
      return false;
    }
  }

  async sendNewApplicationEmail(
    to: string,
    application: {
      ownerFirstName: string;
      applicantName: string;
      propertyName: string;
      occupation: string;
      monthlyIncome: number;
    },
  ): Promise<boolean> {
    const income = new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: 'EUR',
    }).format(application.monthlyIncome);
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px;">
        <h2 style="color: #3b82f6; margin-top: 0;">Nouvelle candidature</h2>
        <p>Bonjour ${escapeHtml(application.ownerFirstName)},</p>
        <p><strong>${escapeHtml(application.applicantName)}</strong> a déposé un dossier pour <strong>${escapeHtml(application.propertyName)}</strong>.</p>
        <p>Situation : ${escapeHtml(application.occupation)} — revenus déclarés : ${income} / mois.</p>
        <div style="text-align: center; margin: 32px 0;">
          <a href="${this.frontendUrl}/candidate" style="background-color: #3b82f6; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold; display: inline-block;">
            Étudier le dossier
          </a>
        </div>
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
        <p style="color: #9ca3af; font-size: 12px;">Notification envoyée par PatrimoineOS.</p>
      </div>
    `;
    return this.send(
      to,
      `Nouvelle candidature — ${application.propertyName}`,
      html,
      'new application',
    );
  }

  async sendApplicationDecisionEmail(
    to: string,
    decision: {
      applicantFirstName: string;
      propertyName: string;
      accepted: boolean;
    },
  ): Promise<boolean> {
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px;">
        <h2 style="color: ${decision.accepted ? '#16a34a' : '#6b7280'}; margin-top: 0;">
          ${decision.accepted ? 'Votre dossier a été retenu' : 'Votre dossier n’a pas été retenu'}
        </h2>
        <p>Bonjour ${escapeHtml(decision.applicantFirstName)},</p>
        ${
          decision.accepted
            ? `<p>Le bailleur a accepté votre candidature pour <strong>${escapeHtml(decision.propertyName)}</strong>. Il vous contactera pour la signature du bail ; vous retrouverez ensuite votre bail, vos loyers et vos quittances dans votre espace locataire.</p>`
            : `<p>Le bailleur n’a pas retenu votre candidature pour <strong>${escapeHtml(decision.propertyName)}</strong>. Conformément à la réglementation, vos justificatifs ont été supprimés.</p>`
        }
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
        <p style="color: #9ca3af; font-size: 12px;">Notification envoyée par PatrimoineOS.</p>
      </div>
    `;
    return this.send(
      to,
      `Votre candidature — ${decision.propertyName}`,
      html,
      'application decision',
    );
  }

  /** Message du formulaire de contact : « Répondre » écrit à son auteur. */
  async sendContactMessageEmail(
    to: string,
    contact: { name: string; email: string; subject: string; message: string },
  ): Promise<boolean> {
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e5e7eb; border-radius: 8px;">
        <h2 style="color: #3b82f6; margin-top: 0;">${escapeHtml(contact.subject)}</h2>
        <p><strong>${escapeHtml(contact.name)}</strong> (${escapeHtml(contact.email)}) a écrit :</p>
        <p style="white-space: pre-line; background: #f9fafb; padding: 12px; border-radius: 6px;">${escapeHtml(contact.message)}</p>
        <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;" />
        <p style="color: #9ca3af; font-size: 12px;">Message envoyé depuis le formulaire de contact de PatrimoineOS. L'adresse de l'expéditeur n'est pas vérifiée : contrôlez son identité avant de donner suite à une demande RGPD.</p>
      </div>
    `;
    return this.send(
      to,
      `Contact - ${contact.subject}`,
      html,
      'contact message',
      contact.email,
    );
  }

  private async send(
    to: string,
    subject: string,
    html: string,
    kind: string,
    replyTo?: string,
  ): Promise<boolean> {
    try {
      await this.transporter.sendMail({
        from: this.from,
        to,
        replyTo,
        subject,
        html,
      });
      this.logger.log(`${kind} email sent to ${to}`);
      return true;
    } catch (error) {
      this.logger.error(
        `Failed to send ${kind} email to ${to}: ${String(error)}`,
      );
      return false;
    }
  }
}

/** Les données saisies par les utilisateurs ne doivent pas injecter de HTML. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
