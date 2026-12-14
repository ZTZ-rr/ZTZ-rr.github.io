import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { ChannelType } from 'discord.js';
import { config } from '../config.js';
import { consumeLoginCode, getGuild, listGuilds, updateSettings } from '../db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COOKIE_NAME = 'dash_session';
const SNOWFLAKE = /^\d{17,20}$/;
const DEFAULT_JOIN_MESSAGE = 'Welcome {user} to **{server}**! You are member #{memberCount}.';

export function createDashboard(client) {
  const app = express();
  const limiter = createRateLimiter();

  app.disable('x-powered-by');
  if (config.isProd) app.set('trust proxy', 1);
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use(express.urlencoded({ extended: false }));
  app.use('/static', express.static(path.join(__dirname, 'public'), { maxAge: config.isProd ? '7d' : 0 }));

  function requireSession(req, res, next) {
    const session = readSession(req);
    if (!session) return res.redirect('/');
    req.session = session;
    return next();
  }

  function resolveGuildId(req) {
    const requested = req.query.guild ?? req.body.guildId;
    if (
      config.ownerIds.includes(req.session.userId)
      && typeof requested === 'string'
      && getGuild(requested)
    ) {
      return requested;
    }
    return req.session.guildId;
  }

  app.get('/healthz', (req, res) => {
    res.json({ ok: true, bot: Boolean(client?.isReady()), uptime: Math.round(process.uptime()) });
  });

  app.get('/', (req, res) => {
    if (readSession(req)) return res.redirect('/dashboard');
    return res.render('login', { error: null, code: '' });
  });

  app.post('/login', (req, res) => {
    const ip = req.ip ?? 'unknown';
    if (limiter.limited(ip)) {
      return res.status(429).render('login', {
        error: 'Too many attempts. Wait a few minutes and try again.',
        code: '',
      });
    }

    const record = consumeLoginCode(req.body.code ?? '');
    if (!record) {
      limiter.fail(ip);
      return res.status(401).render('login', {
        error: 'Invalid or expired code. Generate a new one with /login in Discord.',
        code: req.body.code ?? '',
      });
    }

    limiter.reset(ip);
    res.setHeader(
      'Set-Cookie',
      sessionCookie(createSessionToken(record.guildId, record.userId), Math.floor(config.sessionTtlMs / 1000)),
    );
    return res.redirect('/dashboard');
  });

  app.post('/logout', (req, res) => {
    res.setHeader('Set-Cookie', sessionCookie('', 0));
    res.redirect('/');
  });

  app.get('/dashboard', requireSession, (req, res) => {
    const guildId = resolveGuildId(req);
    const guild = getGuild(guildId);
    if (!guild) return res.redirect('/');

    const discordGuild = client?.guilds.cache.get(guildId) ?? null;
    const isOwner = config.ownerIds.includes(req.session.userId);

    return res.render('dashboard', {
      guild,
      discordGuild,
      channels: discordGuild ? listTextChannels(discordGuild) : [],
      roles: discordGuild ? listRoles(discordGuild) : [],
      codeChannel: discordGuild?.channels.cache.get(guild.codeChannelId) ?? null,
      botOnline: Boolean(client?.isReady()),
      isOwner,
      allGuilds: isOwner ? listGuilds() : [],
      saved: req.query.saved === '1',
    });
  });

  app.post('/settings', requireSession, (req, res) => {
    const guildId = resolveGuildId(req);
    if (!getGuild(guildId)) return res.redirect('/');

    const joinChannelId = validId(req.body.joinPingChannelId);
    const words = String(req.body.automodWords ?? '')
      .split(/[\n,]+/)
      .map((word) => word.trim().toLowerCase())
      .filter(Boolean)
      .filter((word, index, all) => all.indexOf(word) === index)
      .slice(0, 200);

    updateSettings(guildId, {
      joinPingEnabled: req.body.joinPingEnabled === 'on' && Boolean(joinChannelId),
      joinPingChannelId: joinChannelId,
      joinPingMessage: String(req.body.joinPingMessage ?? '').trim().slice(0, 500) || DEFAULT_JOIN_MESSAGE,
      modOriginalEnabled: req.body.modOriginalEnabled === 'on',
      modAutomodEnabled: req.body.modAutomodEnabled === 'on',
      modRoleId: validId(req.body.modRoleId),
      modLogChannelId: validId(req.body.modLogChannelId),
      automodWords: words,
      automodAction: req.body.automodAction === 'timeout' ? 'timeout' : 'delete',
    });

    const params = new URLSearchParams({ saved: '1' });
    if (guildId !== req.session.guildId) params.set('guild', guildId);
    return res.redirect(`/dashboard?${params.toString()}`);
  });

  app.use((req, res) => res.status(404).send('Not found'));

  app.use((error, req, res, next) => {
    console.error('[dashboard] Request error:', error);
    res.status(500).send('Something went wrong. Check the server logs.');
  });

  return app;
}

function validId(value) {
  return typeof value === 'string' && SNOWFLAKE.test(value) ? value : null;
}

function listTextChannels(guild) {
  return [...guild.channels.cache.values()]
    .filter((channel) => channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement)
    .sort((a, b) => a.position - b.position)
    .map((channel) => ({ id: channel.id, name: channel.name }));
}

function listRoles(guild) {
  return [...guild.roles.cache.values()]
    .filter((role) => role.id !== guild.id && !role.managed)
    .sort((a, b) => b.position - a.position)
    .map((role) => ({ id: role.id, name: role.name }));
}

function parseCookies(header) {
  const cookies = {};
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    const raw = part.slice(index + 1).trim();
    try {
      cookies[name] = decodeURIComponent(raw);
    } catch {
      cookies[name] = raw;
    }
  }
  return cookies;
}

function sign(payload) {
  return crypto.createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
}

function safeEqual(a, b) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function createSessionToken(guildId, userId) {
  const payload = Buffer.from(
    JSON.stringify({ guildId, userId, exp: Date.now() + config.sessionTtlMs }),
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readSession(req) {
  const token = parseCookies(req.headers.cookie ?? '')[COOKIE_NAME];
  if (!token) return null;

  const [payload, signature] = token.split('.');
  if (!payload || !signature || !safeEqual(signature, sign(payload))) return null;

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.guildId || !data.exp || data.exp < Date.now()) return null;
    if (!getGuild(data.guildId)) return null;
    return data;
  } catch {
    return null;
  }
}

function sessionCookie(value, maxAgeSeconds) {
  const parts = [`${COOKIE_NAME}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`];
  if (config.isProd) parts.push('Secure');
  return parts.join('; ');
}

function createRateLimiter() {
  const attempts = new Map();
  return {
    limited(ip) {
      const entry = attempts.get(ip);
      return Boolean(entry && entry.resetAt > Date.now() && entry.count >= config.loginMaxAttempts);
    },
    fail(ip) {
      const now = Date.now();
      const entry = attempts.get(ip);
      if (!entry || entry.resetAt <= now) attempts.set(ip, { count: 1, resetAt: now + config.loginWindowMs });
      else entry.count += 1;
    },
    reset(ip) {
      attempts.delete(ip);
    },
  };
}
