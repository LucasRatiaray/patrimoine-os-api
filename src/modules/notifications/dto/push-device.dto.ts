import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsString, Matches, MaxLength } from 'class-validator';
import { PushPlatform } from '../entities/push-device.entity';

/** Format des jetons du service Expo : `ExponentPushToken[…]` ou `ExpoPushToken[…]`. */
export const EXPO_PUSH_TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/;

export class UnregisterPushDeviceDto {
  @ApiProperty({ example: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]' })
  @IsString()
  @MaxLength(255)
  @Matches(EXPO_PUSH_TOKEN, { message: 'Jeton de notification invalide.' })
  token!: string;
}

export class RegisterPushDeviceDto extends UnregisterPushDeviceDto {
  @ApiProperty({ enum: PushPlatform })
  @IsEnum(PushPlatform)
  platform!: PushPlatform;
}
