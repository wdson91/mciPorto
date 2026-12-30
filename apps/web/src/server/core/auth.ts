import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import jwt from 'jsonwebtoken';
import { requireThat, text, email, RuleError } from './domain';
import { all, lookup, audit } from './sheets';
import type { State } from '../db/mongo';

export { RuleError };

const roles = ['admin', 'secretary', 'pastor', 'assistant'];
export const ttl = 8 * 60 * 60 * 1000;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('base64url');
const safeDigest = (value: any) => typeof value === 'string' && value.length < 200 ? digest(value) : '';
const publicUser = ({ id, name, email: mail, role, active, mustChangePassword }: any) => ({
  id, name, email: mail, role, active, mustChangePassword: Boolean(mustChangePassword),
});
const passwordOptions = { memoryCost: 65536, timeCost: 3, parallelism: 1 };
let dummyHash: string | undefined;
const issuer = 'mci-porto-api';
const audience = 'mci-porto-web';

export function secretKey() {
  const key = Buffer.from(process.env.JWT_SECRET || '', 'base64');
  if (key.length !== 32) throw new Error('JWT_SECRET deve conter 32 bytes em base64.');
  return key;
}

export function throttle(state: State, key: string, now: Date, max: number, window = 15 * 60 * 1000) {
  const id = digest(key);
  const old = state.limits[id];
  const entry = old?.expires > +now ? old : { count: 0, expires: +now + window };
  requireThat(entry.count < max, 'Demasiadas tentativas. Tente novamente mais tarde.', 429);
  entry.count++;
  state.limits[id] = entry;
}

function revoke(state: State, userId: string) {
  for (const [id, sess] of Object.entries(state.sessions)) if (sess.userId === userId) delete state.sessions[id];
}

export function invite(state: State, body: any, actor: any, now: Date) {
  const mail = email(body.email);
  const name = text(body.name, 'name');
  requireThat(roles.includes(body.role), 'Escolha um perfil válido.');
  requireThat(!all(state.users).some(row => row.email === mail), 'Já existe uma conta para este e-mail.', 409);
  for (const [id, row] of Object.entries(state.invitations)) if (row.email === mail) delete state.invitations[id];
  const code = token();
  state.invitations[digest(code)] = { email: mail, name, role: body.role, expires: +now + 72 * 3600000 };
  audit(state, actor, 'users.invite', null, now);
  return { code, expires: new Date(+now + 72 * 3600000).toISOString() };
}

export function recoveryInvite(state: State, user: any, actor: any, now: Date) {
  requireThat(user.active, 'Ative a conta antes de recuperar o acesso.', 409);
  for (const [id, row] of Object.entries(state.invitations)) if (row.email === user.email) delete state.invitations[id];
  const code = token();
  const expires = +now + 24 * 3600000;
  state.invitations[digest(code)] = { email: user.email, name: user.name, role: user.role, resetUserId: user.id, expires };
  user.recoveryPending = true;
  revoke(state, user.id);
  audit(state, actor, 'users.recovery-invite', user.id, now);
  return { code, expires: new Date(expires).toISOString() };
}

function canEnroll(state: State, invitation: any, now: Date) {
  if (!(invitation?.expires > +now)) return false;
  const existing = all(state.users).find(row => row.email === invitation.email);
  return invitation.resetUserId
    ? existing?.id === invitation.resetUserId && existing.active && existing.recoveryPending
    : !existing;
}

function claims(cookie: any, now: Date): any {
  if (typeof cookie !== 'string' || cookie.length > 1024) return null;
  try {
    return jwt.verify(cookie, secretKey(), { algorithms: ['HS256'], issuer, audience, clockTimestamp: Math.floor(+now / 1000) });
  } catch {
    return null;
  }
}

export function session(state: State, cookie: any, now: Date) {
  const payload = claims(cookie, now);
  const found = payload && state.sessions[payload.jti];
  const user = found && found.expires > +now && found.userId === payload.sub && state.users[found.userId];
  requireThat(user?.active && !user.recoveryPending, 'Inicie sessão para continuar.', 401);
  return user;
}

export async function reauthenticate(user: any, password: any) {
  requireThat(typeof password === 'string' && password.length <= 256 && await verify(user.password, password), 'A palavra-passe está incorreta.', 403);
}

export async function acceptInvitation(state: State, input: any, now: Date) {
  const code = safeDigest(input.code);
  const invitation = state.invitations[code];
  requireThat(canEnroll(state, invitation, now), 'Convite inválido ou expirado.', 401);
  requireThat(typeof input.password === 'string' && input.password.length >= 12 && input.password.length <= 256, 'Use entre 12 e 256 caracteres.', 422, ['password']);
  const password = await hash(input.password, passwordOptions);
  const id = invitation.resetUserId ?? randomUUID();
  const existing = state.users[id];
  const user = {
    id, name: invitation.name, email: invitation.email, role: existing?.role ?? invitation.role,
    active: true, recoveryPending: false, password,
    createdAt: existing?.createdAt ?? now.toISOString(), authUpdatedAt: now.toISOString(),
  };
  state.users[id] = user;
  delete state.invitations[code];
  audit(state, user, 'auth.enroll', id, now);
  return user;
}

function issue(state: State, user: any, now: Date) {
  const jti = randomUUID();
  const expires = +now + ttl;
  const cookie = jwt.sign(
    { iat: Math.floor(+now / 1000), exp: Math.floor(expires / 1000) },
    secretKey(),
    { algorithm: 'HS256', issuer, audience, subject: user.id, jwtid: jti },
  );
  state.sessions[jti] = { userId: user.id, expires, type: 'jwt' };
  return { user: publicUser(user), cookie };
}

export async function auth(state: State, action: string, body: any, { now, ip, cookie, params }: { now: Date; ip?: string; cookie?: string; params?: any }): Promise<any> {
  if (action === 'auth.enroll') {
    throttle(state, 'enroll:' + ip, now, 10);
    return issue(state, await acceptInvitation(state, body, now), now);
  }
  if (action === 'auth.login') {
    throttle(state, 'login:' + ip, now, 25);
    const mail = typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
    throttle(state, 'login-email:' + mail, now, 10);
    const user = all(state.users).find(item => item.email === mail && item.active && !item.recoveryPending);
    dummyHash ??= await hash(token(), passwordOptions);
    const valid = typeof body.password === 'string' && body.password.length <= 256 && await verify(user?.password ?? dummyHash, body.password);
    requireThat(valid && user, 'Credenciais inválidas.', 401);
    return issue(state, user, now);
  }
  const user = session(state, cookie, now);
  if (action === 'me') return publicUser(user);
  if (action === 'auth.logout' || action === 'auth.logout-all') {
    if (action === 'auth.logout-all') revoke(state, user.id);
    else delete state.sessions[claims(cookie, now).jti];
    return { signedOut: true };
  }
  if (action === 'auth.password') {
    throttle(state, 'change-password:' + user.id, now, 10);
    await reauthenticate(user, body.currentPassword);
    requireThat(
      typeof body.newPassword === 'string' && body.newPassword.length >= 8 && body.newPassword.length <= 256,
      'Use entre 8 e 256 caracteres.',
      422,
      ['newPassword'],
    );
    requireThat(body.newPassword !== body.currentPassword, 'A nova palavra-passe deve ser diferente da atual.', 422, ['newPassword']);
    user.password = await hash(body.newPassword, passwordOptions);
    user.mustChangePassword = false;
    user.authUpdatedAt = now.toISOString();
    audit(state, user, 'auth.password', user.id, now);
    return { user: publicUser(user) };
  }
  requireThat(user.role === 'admin', 'Não tem permissão para esta ação.', 403);
  if (action === 'users.list') return all(state.users).map(publicUser);
  if (action === 'users.create') {
    const mail = email(body.email);
    const name = text(body.name, 'name');
    requireThat(roles.includes(body.role), 'Escolha um perfil válido.');
    requireThat(!all(state.users).some(row => row.email === mail), 'Já existe uma conta para este e-mail.', 409);
    requireThat(
      typeof body.password === 'string' && body.password.length >= 8 && body.password.length <= 256,
      'Use entre 8 e 256 caracteres.',
      422,
      ['password'],
    );
    for (const [id, row] of Object.entries(state.invitations)) if (row.email === mail) delete state.invitations[id];
    const id = randomUUID();
    const created = {
      id, name, email: mail, role: body.role, active: true, recoveryPending: false, mustChangePassword: true,
      password: await hash(body.password, passwordOptions),
      createdAt: now.toISOString(), authUpdatedAt: now.toISOString(),
    };
    state.users[id] = created;
    audit(state, user, 'users.create', id, now);
    return publicUser(created);
  }
  if (action === 'users.invite') return invite(state, body, user, now);
  const target = lookup(state.users, params.id);
  if (action === 'users.reset-password') {
    throttle(state, 'reset-password:' + user.id, now, 10);
    await reauthenticate(user, body.password);
    requireThat(
      typeof body.temporaryPassword === 'string' && body.temporaryPassword.length >= 8 && body.temporaryPassword.length <= 256,
      'Use entre 8 e 256 caracteres.',
      422,
      ['temporaryPassword'],
    );
    target.password = await hash(body.temporaryPassword, passwordOptions);
    target.mustChangePassword = true;
    target.recoveryPending = false;
    target.authUpdatedAt = now.toISOString();
    revoke(state, target.id);
    audit(state, user, 'users.reset-password', target.id, now);
    return publicUser(target);
  }
  if (action === 'users.recover') {
    throttle(state, 'recovery-invite:' + user.id, now, 10);
    await reauthenticate(user, body.password);
    requireThat(body.confirm === true, 'Confirme a recuperação de acesso.');
    return recoveryInvite(state, target, user, now);
  }
  const role = body.role ?? target.role;
  const active = body.active ?? target.active;
  requireThat(roles.includes(role) && typeof active === 'boolean', 'Perfil ou estado inválido.');
  requireThat(
    !(target.active && target.role === 'admin' && (!active || role !== 'admin'))
      || all(state.users).some(item => item.id !== target.id && item.active && item.role === 'admin'),
    'Mantenha pelo menos um administrador ativo.',
    409,
  );
  if (role !== target.role || active !== target.active) revoke(state, target.id);
  Object.assign(target, { role, active });
  audit(state, user, 'users.update', target.id, now);
  return publicUser(target);
}
