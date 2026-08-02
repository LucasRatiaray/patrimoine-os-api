import { Controller, Body, ConflictException, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SignupDto } from '../dto/signup.dto';
import { UserResponseDto } from '../dto/user-response.dto';
import { SignupUseCase } from '../use-cases/signup.use-case';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly signupUseCase: SignupUseCase) {}

  @Post('signup')
  @ApiOperation({ summary: 'Créer un compte propriétaire ou locataire' })
  @ApiResponse({ status: 201, type: UserResponseDto })
  @ApiResponse({ status: 409, description: 'Email déjà utilisé' })
  async signup(@Body() dto: SignupDto): Promise<UserResponseDto> {
    const result = await this.signupUseCase.execute(dto);

    if (!result.ok) {
      throw new ConflictException('Cet email est déjà utilisé.');
    }

    return UserResponseDto.fromEntity(result.value);
  }
}
