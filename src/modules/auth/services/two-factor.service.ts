import { Injectable } from '@nestjs/common';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';

export interface GeneratedTwoFactorSecret {
  secret: string;
  otpauthUrl: string;
  qrCodeDataUrl: string;
}

@Injectable()
export class TwoFactorService {
  async generate(email: string): Promise<GeneratedTwoFactorSecret> {
    const secret = authenticator.generateSecret();
    const otpauthUrl = authenticator.keyuri(email, 'PatrimoineOS', secret);
    const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl);

    return {
      secret,
      otpauthUrl,
      qrCodeDataUrl,
    };
  }

  verify(token: string, secret: string): boolean {
    if (!token || !secret) {
      return false;
    }
    return authenticator.verify({ token: token.trim(), secret });
  }
}
