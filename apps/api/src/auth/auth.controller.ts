import { Body, Controller, Get, HttpCode, Inject, Post, Res } from '@nestjs/common';
import type { CookieOptions, Response } from 'express';
import { z } from 'zod';
import { CurrentSession, Public, type Session, SESSION_COOKIE } from '../access/context.js';
import { parse } from '../common/errors.js';
import type { Env } from '../env.js';
import { AuthService, SESSION_HOURS } from './auth.service.js';

const loginBody = z.object({
  login: z.string().trim().min(3).max(200),
  password: z.string().min(1).max(200),
  code: z.string().trim().max(40).optional(),
});

@Controller()
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject('ENV') private readonly env: Env,
  ) {}

  private cookie(): CookieOptions {
    return { httpOnly: true, sameSite: 'lax', secure: this.env.APP_ORIGIN.startsWith('https:'), path: '/' };
  }

  @Public()
  @Post('auth/login')
  @HttpCode(204)
  async login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const input = parse(loginBody, body);
    const token = await this.auth.login(input.login, input.password, input.code || undefined);
    res.cookie(SESSION_COOKIE, token, { ...this.cookie(), maxAge: SESSION_HOURS * 3_600_000 });
  }

  @Post('auth/logout')
  @HttpCode(204)
  async logout(@Body() body: unknown, @CurrentSession() session: Session, @Res({ passthrough: true }) res: Response) {
    const { everywhere } = parse(z.object({ everywhere: z.boolean().default(false) }), body ?? {});
    await this.auth.logout(session, everywhere);
    res.clearCookie(SESSION_COOKIE, this.cookie());
  }

  @Get('me')
  me(@CurrentSession() session: Session) {
    return this.auth.me(session);
  }

  @Public()
  @Post('auth/password/forgot')
  @HttpCode(204)
  async forgot(@Body() body: unknown) {
    await this.auth.forgotPassword(parse(z.object({ email: z.email() }), body).email);
  }

  @Public()
  @Post('auth/password/set')
  @HttpCode(204)
  async setPassword(@Body() body: unknown) {
    const input = parse(z.object({ token: z.string().min(20).max(100), password: z.string().min(10).max(200) }), body);
    await this.auth.setPassword(input.token, input.password);
  }

  @Post('auth/mfa/setup')
  setup(@CurrentSession() session: Session) {
    return this.auth.mfaSetup(session);
  }

  @Post('auth/mfa/enable')
  enable(@Body() body: unknown, @CurrentSession() session: Session) {
    return this.auth.mfaEnable(session, parse(z.object({ code: z.string().regex(/^\d{6}$/) }), body).code);
  }
}
