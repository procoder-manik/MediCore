import { Inject, Injectable } from '@nestjs/common';
import { randomBytes, randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import type { Session } from '../access/context.js';
import { base32, decrypt, encrypt, hashPassword, matchTotp, randomToken, sha256, verifyPassword } from '../common/crypto.js';
import { Db, type Tx } from '../common/db.js';
import { AppError } from '../common/errors.js';
import { Mailer } from '../common/mailer.js';
import { RateLimit } from '../common/rate-limit.js';
import type { Env } from '../env.js';
import { normalizePhone } from '../patients/patients.input.js';

export const SESSION_HOURS = 12;

interface LoginRow {
  id: string;
  password_hash: string | null;
  status: string;
  mfa_secret_enc: Uint8Array | null;
  mfa_enabled_at: Date | null;
}

@Injectable()
export class AuthService {
  // Compared against when the account does not exist, so timing does not reveal it.
  private readonly dummyHash = hashPassword(randomToken());

  constructor(
    @Inject(Db) private readonly db: Db,
    @Inject(Redis) private readonly redis: Redis,
    @Inject(Mailer) private readonly mailer: Mailer,
    @Inject('ENV') private readonly env: Env,
    @Inject(RateLimit) private readonly rateLimit: RateLimit,
  ) {}

  private find(login: string) {
    // Patients sign in with a phone number, typed in whatever way they like.
    const key = login.includes('@') ? login : normalizePhone(login);
    return this.db.run({}, async (tx) => (await tx.$queryRaw<LoginRow[]>`SELECT * FROM auth_find_user(${key})`)[0]);
  }

  async login(login: string, password: string, code: string | undefined): Promise<string> {
    const key = `login:${login.toLowerCase()}`;
    await this.rateLimit.hit(key, 10);
    const user = await this.find(login);
    const ok = await verifyPassword(password, user?.password_hash ?? (await this.dummyHash));
    if (!ok || !user?.password_hash || user.status !== 'active') {
      throw new AppError(401, 'BAD_CREDENTIALS', 'Email or password is not correct');
    }
    if (user.mfa_enabled_at) {
      if (!code) throw new AppError(401, 'MFA_REQUIRED', 'Enter the code from your authenticator app');
      if (!(await this.checkSecondFactor(user, code))) throw new AppError(401, 'BAD_MFA_CODE', 'That code is not correct');
    }
    await this.rateLimit.clear(key);

    const token = randomToken();
    await this.db.run({ userId: user.id }, (tx) =>
      tx.user_sessions.create({
        data: { user_id: user.id, token_hash: sha256(token), expires_at: new Date(Date.now() + SESSION_HOURS * 3_600_000) },
      }),
    );
    return token;
  }

  /** A time step or recovery code works once. */
  private async checkSecondFactor(user: LoginRow, code: string): Promise<boolean> {
    if (/^\d{6}$/.test(code)) {
      const step = matchTotp(decrypt(Buffer.from(user.mfa_secret_enc!), this.env.APP_ENCRYPTION_KEY), code);
      return step !== null && (await this.redis.set(`totp:${user.id}:${step}`, '1', 'EX', 120, 'NX')) === 'OK';
    }
    const used = await this.db.run({ userId: user.id }, (tx) =>
      tx.user_recovery_codes.updateMany({
        where: { user_id: user.id, code_hash: sha256(code.toLowerCase()), used_at: null },
        data: { used_at: new Date() },
      }),
    );
    return used.count === 1;
  }

  me(session: Session) {
    return this.db.run({ userId: session.userId }, async (tx) => {
      const user = await tx.users.findUniqueOrThrow({
        where: { id: session.userId },
        select: { full_name: true, email: true, locale: true, mfa_enabled_at: true },
      });
      const memberships = await tx.memberships.findMany({
        where: { user_id: session.userId, status: 'active', tenants: { status: { in: ['trial', 'active'] } } },
        include: { tenants: { select: { id: true, name: true } } },
      });
      return {
        user: { fullName: user.full_name, email: user.email, locale: user.locale, mfaEnabled: Boolean(user.mfa_enabled_at) },
        tenants: memberships.map((m) => ({ id: m.tenants.id, name: m.tenants.name, isOwner: m.is_owner })),
      };
    });
  }

  private revokeAll(tx: Tx, userId: string, exceptSession?: string) {
    return tx.user_sessions.updateMany({
      where: { user_id: userId, revoked_at: null, ...(exceptSession ? { id: { not: exceptSession } } : {}) },
      data: { revoked_at: new Date() },
    });
  }

  async logout(session: Session, everywhere: boolean) {
    await this.db.run({ userId: session.userId }, async (tx) => {
      if (everywhere) await this.revokeAll(tx, session.userId);
      else await tx.user_sessions.updateMany({ where: { id: session.sessionId }, data: { revoked_at: new Date() } });
    });
  }

  /** Stores only the hash; the raw token goes to the account owner's mail. */
  async issuePasswordLink(userId: string, email: string, purpose: 'invite' | 'password_reset' | 'portal_claim') {
    const token = randomToken();
    const hours = purpose === 'password_reset' ? 1 : 72;
    await this.db.run({ userId }, (tx) =>
      tx.auth_tokens.createMany({
        data: [{ user_id: userId, purpose, token_hash: sha256(token), expires_at: new Date(Date.now() + hours * 3_600_000) }],
      }),
    );
    await this.mailer.sendPasswordLink(email, purpose, token);
  }

  /** Same answer whether or not the account exists. */
  async forgotPassword(email: string) {
    await this.rateLimit.hit(`forgot:${email.toLowerCase()}`, 3);
    const user = await this.find(email);
    if (user?.status === 'active') await this.issuePasswordLink(user.id, email, 'password_reset');
    else if (user?.status === 'invited') await this.issuePasswordLink(user.id, email, 'invite');
  }

  async setPassword(token: string, password: string) {
    const hash = await hashPassword(password);
    await this.db.run({}, async (tx) => {
      const [found] = await tx.$queryRaw<{ user_id: string }[]>`SELECT * FROM auth_consume_token(${sha256(token)})`;
      if (!found) throw new AppError(400, 'BAD_TOKEN', 'This link is invalid or has expired');
      await tx.$executeRaw`SELECT set_config('app.user_id', ${found.user_id}, true)`;
      const user = await tx.users.findUniqueOrThrow({ where: { id: found.user_id }, select: { status: true } });
      if (user.status !== 'active' && user.status !== 'invited') throw new AppError(400, 'BAD_TOKEN', 'This account is disabled');
      await tx.users.updateMany({ where: { id: found.user_id }, data: { password_hash: hash, status: 'active' } });
      await tx.memberships.updateMany({ where: { user_id: found.user_id, status: 'invited' }, data: { status: 'active' } });
      await this.revokeAll(tx, found.user_id);
    });
  }

  async mfaSetup(session: Session) {
    const secret = randomBytes(20);
    const email = await this.db.run({ userId: session.userId }, async (tx) => {
      const current = await tx.users.findUniqueOrThrow({ where: { id: session.userId }, select: { email: true, mfa_enabled_at: true } });
      if (current.mfa_enabled_at) throw new AppError(409, 'MFA_ALREADY_ON', 'Two-step verification is already on');
      await tx.users.updateMany({
        where: { id: session.userId },
        data: { mfa_secret_enc: new Uint8Array(encrypt(secret, this.env.APP_ENCRYPTION_KEY)) },
      });
      return current.email ?? 'user';
    });
    const encoded = base32(secret);
    return { secret: encoded, uri: `otpauth://totp/MediCore:${encodeURIComponent(email)}?secret=${encoded}&issuer=MediCore` };
  }

  async mfaEnable(session: Session, code: string) {
    await this.rateLimit.hit(`mfa:${session.userId}`, 10);
    const recoveryCodes = Array.from({ length: 8 }, () => `rc-${randomUUID().slice(0, 13)}`);
    await this.db.run({ userId: session.userId }, async (tx) => {
      const user = await tx.users.findUniqueOrThrow({ where: { id: session.userId } });
      if (user.mfa_enabled_at || !user.mfa_secret_enc) throw new AppError(409, 'MFA_STATE', 'Start the setup again');
      const secret = decrypt(Buffer.from(user.mfa_secret_enc), this.env.APP_ENCRYPTION_KEY);
      if (matchTotp(secret, code) === null) throw new AppError(400, 'BAD_MFA_CODE', 'That code is not correct');
      await tx.users.updateMany({ where: { id: session.userId }, data: { mfa_enabled_at: new Date() } });
      await tx.user_recovery_codes.createMany({ data: recoveryCodes.map((c) => ({ user_id: session.userId, code_hash: sha256(c) })) });
      // Sessions opened before the second factor existed are no longer trusted.
      await this.revokeAll(tx, session.userId, session.sessionId);
    });
    return { recoveryCodes };
  }
}
