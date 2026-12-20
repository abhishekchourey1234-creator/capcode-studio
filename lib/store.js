'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_PATH = path.join(__dirname, '..', 'workspace', 'db.json');
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function emptyDb() {
  return { users: [], sessions: [], projects: [] };
}

function loadDb() {
  try {
    if (!fs.existsSync(DB_PATH)) return emptyDb();
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
    };
  } catch {
    return emptyDb();
  }
}

function saveDb(db) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, expectedHex] = String(stored || '').split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function sha256(str) {
  return crypto.createHash('sha256').update(String(str)).digest('hex');
}

function publicUser(u) {
  return { id: u.id, name: u.name, email: u.email, createdAt: u.createdAt };
}

function createUser({ name, email, password }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim().slice(0, 60) || cleanEmail.split('@')[0];
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Please enter a valid email address.');
  }
  if (String(password || '').length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const db = loadDb();
  if (db.users.some((u) => u.email === cleanEmail)) {
    const err = new Error('An account with that email already exists.');
    err.status = 409;
    throw err;
  }

  const user = {
    id: `usr_${crypto.randomBytes(8).toString('hex')}`,
    name: cleanName,
    email: cleanEmail,
    passwordHash: hashPassword(password),
    createdAt: new Date().toISOString(),
  };
  db.users.push(user);
  saveDb(db);
  return publicUser(user);
}

function authenticateUser(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const db = loadDb();
  const user = db.users.find((u) => u.email === cleanEmail);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    const err = new Error('Invalid email or password.');
    err.status = 401;
    throw err;
  }
  return publicUser(user);
}

function createSession(userId) {
  const db = loadDb();
  const now = Date.now();
  // Prune expired sessions
  db.sessions = db.sessions.filter((s) => s.expiresAt > now);
  const rawToken = crypto.randomBytes(32).toString('hex');
  db.sessions.push({
    tokenHash: sha256(rawToken),
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  saveDb(db);
  return rawToken;
}

function getUserByToken(rawToken) {
  if (!rawToken) return null;
  const db = loadDb();
  const now = Date.now();
  const hash = sha256(rawToken);
  const sess = db.sessions.find((s) => s.tokenHash === hash && s.expiresAt > now);
  if (!sess) return null;
  const user = db.users.find((u) => u.id === sess.userId);
  return user ? publicUser(user) : null;
}

function deleteSession(rawToken) {
  if (!rawToken) return;
  const db = loadDb();
  const hash = sha256(rawToken);
  db.sessions = db.sessions.filter((s) => s.tokenHash !== hash);
  saveDb(db);
}

function listProjects(userId) {
  const db = loadDb();
  return db.projects
    .filter((p) => p.userId === userId)
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
    .map((p) => ({
      id: p.id,
      name: p.name,
      aspect: p.state?.aspect || '9:16',
      templateId: p.state?.templateId || 'creator-bold',
      language: p.state?.language || 'hinglish',
      duration: p.state?.duration || 16,
      clipCount: Array.isArray(p.state?.clips) ? p.state.clips.length : 0,
      hasMedia: Boolean(p.state?.media?.fileId),
      updatedAt: p.updatedAt,
      createdAt: p.createdAt,
    }));
}

function getProject(userId, projectId) {
  const db = loadDb();
  const proj = db.projects.find((p) => p.id === projectId && p.userId === userId);
  return proj || null;
}

function saveProject(userId, { id, name, state }) {
  const cleanName = String(name || state?.projectName || 'Untitled Reel').trim().slice(0, 80) || 'Untitled Reel';
  if (!state || typeof state !== 'object') {
    throw new Error('Project state snapshot is required.');
  }

  const db = loadDb();
  const now = new Date().toISOString();

  if (id) {
    const existing = db.projects.find((p) => p.id === id && p.userId === userId);
    if (existing) {
      existing.name = cleanName;
      existing.state = state;
      existing.updatedAt = now;
      saveDb(db);
      return existing;
    }
  }

  const proj = {
    id: `prj_${crypto.randomBytes(6).toString('hex')}`,
    userId,
    name: cleanName,
    state,
    createdAt: now,
    updatedAt: now,
  };
  db.projects.push(proj);
  saveDb(db);
  return proj;
}

function deleteProject(userId, projectId) {
  const db = loadDb();
  const before = db.projects.length;
  db.projects = db.projects.filter((p) => !(p.id === projectId && p.userId === userId));
  if (db.projects.length === before) return false;
  saveDb(db);
  return true;
}

module.exports = {
  createUser,
  authenticateUser,
  createSession,
  getUserByToken,
  deleteSession,
  listProjects,
  getProject,
  saveProject,
  deleteProject,
};
