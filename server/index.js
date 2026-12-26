import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { Server as SocketServer } from "socket.io";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runtimeRequire = createRequire(path.join(ROOT, ".runtime", "entry.cjs"));
const webPush = runtimeRequire("web-push");
const QRCode = runtimeRequire("qrcode");
const DATA = process.env.MORROW_DATA_DIR ? path.resolve(process.env.MORROW_DATA_DIR) : path.join(ROOT, "data");
const UPLOADS = path.join(DATA, "uploads");
const DIST = path.join(ROOT, "dist");
// WebRTC connectivity: public STUN by default; set MORROW_TURN_URL (+ optional
// MORROW_TURN_USERNAME / MORROW_TURN_CREDENTIAL) to also provide a TURN relay.
const iceServers = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302", "stun:stun2.l.google.com:19302", "stun:stun3.l.google.com:19302", "stun:stun4.l.google.com:19302"] }];
if (process.env.MORROW_TURN_URL) {
  const turn = { urls: String(process.env.MORROW_TURN_URL).split(",").map(value => value.trim()).filter(Boolean) };
  if (process.env.MORROW_TURN_USERNAME) turn.username = process.env.MORROW_TURN_USERNAME;
  if (process.env.MORROW_TURN_CREDENTIAL) turn.credential = process.env.MORROW_TURN_CREDENTIAL;
  iceServers.push(turn);
}
// CORS is open on purpose: the API answers any origin by echoing it back with
// credentials enabled, so the hosted website, the Android shell, other devices
// and third-party clients all reach Morrow without origin restrictions.
function crossSiteOrigin(req) {
  const origin = String(req?.headers?.origin || "");
  if (!origin) return false;
  try { return new URL(origin).host !== String(req?.headers?.host || ""); }
  catch { return true; }
}
fs.mkdirSync(UPLOADS, { recursive: true, mode: 0o700 });
const DB = new DatabaseSync(path.join(DATA, "morrow.sqlite"));
DB.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");

const schema = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
  salt TEXT NOT NULL, password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Around today', bio TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0, avatar_id TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL DEFAULT 0,
  last_seen_at INTEGER NOT NULL DEFAULT 0, user_agent TEXT NOT NULL DEFAULT 'Unknown device'
);
CREATE TABLE IF NOT EXISTS contacts (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, PRIMARY KEY(user_id, contact_id)
);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, type TEXT NOT NULL CHECK(type IN ('direct','group')),
  name TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL REFERENCES users(id), accent TEXT NOT NULL DEFAULT 'sage',
  wallpaper TEXT NOT NULL DEFAULT 'plain', notifications INTEGER NOT NULL DEFAULT 1,
  muted INTEGER NOT NULL DEFAULT 0, expiry_seconds INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS members (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member', joined_at INTEGER NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0,
  muted INTEGER NOT NULL DEFAULT 0, notifications INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(conversation_id, user_id)
);
CREATE TABLE IF NOT EXISTS conversation_reads (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at INTEGER NOT NULL, PRIMARY KEY(conversation_id, user_id)
);
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  uploaded_by TEXT NOT NULL REFERENCES users(id), filename TEXT NOT NULL,
  mime TEXT NOT NULL, size INTEGER NOT NULL, disk_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id), content TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'text', attachment_id TEXT REFERENCES attachments(id),
  reply_to_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  edited_at INTEGER, created_at INTEGER NOT NULL, expires_at INTEGER,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS messages_conversation_time ON messages(conversation_id, created_at);
CREATE TABLE IF NOT EXISTS reactions (
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  emoji TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY(message_id, user_id, emoji)
);
CREATE TABLE IF NOT EXISTS bookmarks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, PRIMARY KEY(user_id, message_id)
);
CREATE TABLE IF NOT EXISTS polls (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  question TEXT NOT NULL, multiple INTEGER NOT NULL DEFAULT 0,
  ends_at INTEGER, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS poll_options (
  id TEXT PRIMARY KEY, poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  label TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS poll_votes (
  poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
  option_id TEXT NOT NULL REFERENCES poll_options(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, PRIMARY KEY(poll_id, option_id, user_id)
);
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '',
  starts_at TEXT NOT NULL, creator_id TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS event_responses (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  response TEXT NOT NULL CHECK(response IN ('yes','maybe','no')),
  PRIMARY KEY(event_id, user_id)
);
CREATE TABLE IF NOT EXISTS space_tasks (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0,
  created_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS memories (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  caption TEXT NOT NULL DEFAULT '', attachment_id TEXT REFERENCES attachments(id),
  created_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS profile_media (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  mime TEXT NOT NULL, size INTEGER NOT NULL, disk_name TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS daily_notes (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS daily_notes_expiry ON daily_notes(expires_at);
CREATE TABLE IF NOT EXISTS scheduled_messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, content TEXT NOT NULL,
  send_at INTEGER NOT NULL, created_at INTEGER NOT NULL, sent_at INTEGER, status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS scheduled_due ON scheduled_messages(status,send_at);
CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  remind_at INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, fired_at INTEGER
);
CREATE INDEX IF NOT EXISTS reminders_due ON reminders(fired_at,remind_at);
CREATE TABLE IF NOT EXISTS noticeboard (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL, content TEXT NOT NULL,
  message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
  pinned INTEGER NOT NULL DEFAULT 1, is_announcement INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS conversation_pins (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  pinned_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL,
  PRIMARY KEY(conversation_id,message_id)
);
CREATE TABLE IF NOT EXISTS availability_slots (
  id TEXT PRIMARY KEY, event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  label TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT, created_by TEXT NOT NULL REFERENCES users(id),
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS availability_votes (
  slot_id TEXT NOT NULL REFERENCES availability_slots(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  response TEXT NOT NULL CHECK(response IN ('yes','maybe','no')),
  updated_at INTEGER NOT NULL, PRIMARY KEY(slot_id,user_id)
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS recovery_codes (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER
);
CREATE INDEX IF NOT EXISTS recovery_user_expiry ON recovery_codes(user_id,expires_at);
`;
DB.exec(schema);
function ensureColumn(table, column, definition) {
  const columns = DB.prepare("PRAGMA table_info(" + table + ")").all();
  if (!columns.some((entry) => entry.name === column)) DB.exec("ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition);
}
ensureColumn("noticeboard", "is_announcement", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("users", "is_admin", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("users", "avatar_id", "TEXT");
ensureColumn("sessions", "created_at", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("sessions", "last_seen_at", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("sessions", "user_agent", "TEXT NOT NULL DEFAULT 'Unknown device'");
DB.prepare("UPDATE users SET is_admin=1 WHERE id=(SELECT id FROM users ORDER BY created_at ASC LIMIT 1) AND NOT EXISTS(SELECT 1 FROM users WHERE is_admin=1)").run();
DB.prepare("DELETE FROM contacts WHERE user_id=contact_id").run();
fs.mkdirSync(path.join(DATA, "backups"), { recursive: true, mode: 0o700 });
const vapidPath = path.join(DATA, ".vapid-keys.json");
let vapidKeys;
if (fs.existsSync(vapidPath)) vapidKeys = JSON.parse(fs.readFileSync(vapidPath, "utf8"));
else {
  vapidKeys = webPush.generateVAPIDKeys();
  fs.writeFileSync(vapidPath, JSON.stringify(vapidKeys), { mode: 0o600, flag: "wx" });
}
webPush.setVapidDetails("mailto:morrow@localhost", vapidKeys.publicKey, vapidKeys.privateKey);

const now = () => Date.now();
const id = () => crypto.randomUUID();
const onlineCounts = new Map();
const typingTimers = new Map();
const authAttempts = new Map();
function allowAuthAttempt(req,res,key,limit) {
  const forwarded=String(req.headers["x-forwarded-for"]||"").split(",")[0].trim();
  const address=forwarded || req.socket.remoteAddress || "unknown";
  const bucket=address+":"+key;
  const current=now();
  let entry=authAttempts.get(bucket);
  if(!entry || current-entry.startedAt>15*60*1000) entry={startedAt:current,count:0};
  entry.count++;
  authAttempts.set(bucket,entry);
  if(authAttempts.size>5000) for(const [k,v] of authAttempts) if(current-v.startedAt>15*60*1000) authAttempts.delete(k);
  if(entry.count>limit) {
    json(res,429,{error:"Too many attempts. Please wait 15 minutes and try again."},{ "Retry-After":"900" });
    return false;
  }
  return true;
}
const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
const safeUser = (u) => u && ({ id: u.id, username: u.username, email: u.email, name: u.name, status: u.status, bio: u.bio, isAdmin: Boolean(u.is_admin), avatarUrl: u.avatar_id ? "/api/avatars/" + u.id + "?v=" + u.avatar_id : null });
const selectUser = DB.prepare("SELECT * FROM users WHERE id = ?");
const selectConversationMember = DB.prepare("SELECT 1 FROM members WHERE conversation_id = ? AND user_id = ?");
const selectMessage = DB.prepare("SELECT * FROM messages WHERE id = ?");
const insertMessage = DB.prepare("INSERT INTO messages(id,conversation_id,sender_id,content,kind,attachment_id,reply_to_id,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?,?)");

let masterKey;
const keyPath = path.join(DATA, ".message-key");
if (process.env.MORROW_MESSAGE_KEY) masterKey = crypto.createHash("sha256").update(process.env.MORROW_MESSAGE_KEY).digest();
else {
  if (!fs.existsSync(keyPath)) fs.writeFileSync(keyPath, crypto.randomBytes(32), { mode: 0o600, flag: "wx" });
  masterKey = fs.readFileSync(keyPath);
}
function encryptText(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", masterKey, iv);
  const encrypted = Buffer.concat([cipher.update(String(value), "utf8"), cipher.final()]);
  return "m1:" + iv.toString("base64url") + ":" + cipher.getAuthTag().toString("base64url") + ":" + encrypted.toString("base64url");
}
function decryptText(value) {
  if (!String(value).startsWith("m1:")) return String(value);
  try {
    const [, iv, tag, body] = String(value).split(":");
    const decipher = crypto.createDecipheriv("aes-256-gcm", masterKey, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch { return "[Unable to decrypt this message]"; }
}
function encryptBuffer(value) {
  const iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv("aes-256-gcm",masterKey,iv);
  const encrypted=Buffer.concat([cipher.update(value),cipher.final()]);
  return Buffer.concat([Buffer.from("M1"),iv,cipher.getAuthTag(),encrypted]);
}
function decryptBuffer(value) {
  if(value.subarray(0,2).toString()!=="M1") return value;
  const iv=value.subarray(2,14), tag=value.subarray(14,30), body=value.subarray(30);
  const decipher=crypto.createDecipheriv("aes-256-gcm",masterKey,iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body),decipher.final()]);
}
function randomToken() { return crypto.randomBytes(32).toString("base64url"); }
function cookieValue(req, key) {
  const cookies = Object.fromEntries((req.headers.cookie || "").split(";").map((part) => {
    const index = part.indexOf("=");
    return index < 0 ? ["", ""] : [part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())];
  }));
  return cookies[key];
}
function setCookie(res, token, secure = false, crossSite = false) {
  const sameSite = crossSite ? "None" : "Lax";
  res.setHeader("Set-Cookie", "morrow_session=" + encodeURIComponent(token) + "; Path=/; HttpOnly; SameSite=" + sameSite + "; Max-Age=2592000" + (secure ? "; Secure" : ""));
}
function clearCookie(res, req) {
  const crossSite = crossSiteOrigin(req);
  const secure = crossSite || req?.socket?.encrypted || String(req?.headers?.["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
  res.setHeader("Set-Cookie", "morrow_session=; Path=/; HttpOnly; SameSite=" + (crossSite ? "None" : "Lax") + "; Max-Age=0" + (secure ? "; Secure" : ""));
}
function sessionUser(req) {
  const token = cookieValue(req, "morrow_session");
  if (!token) return null;
  const row = DB.prepare("SELECT user_id, expires_at FROM sessions WHERE token_hash = ?").get(hash(token));
  if (!row || row.expires_at < now()) {
    if (row) DB.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hash(token));
    return null;
  }
  DB.prepare("UPDATE sessions SET last_seen_at=? WHERE token_hash=?").run(now(), hash(token));
  return selectUser.get(row.user_id) || null;
}
function createSession(user, res, req) {
  const token = randomToken();
  const agent = String(req?.headers?.["user-agent"] || "Unknown device").slice(0, 240);
  DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at,created_at,last_seen_at,user_agent) VALUES(?,?,?,?,?,?)")
    .run(hash(token), user.id, now() + 30 * 86400000, now(), now(), agent);
  const crossSite = crossSiteOrigin(req);
  const secure = crossSite || req?.socket?.encrypted || String(req?.headers?.["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
  setCookie(res, token, Boolean(secure), crossSite);
}
async function pushToUser(userId, payload) {
  const subscriptions = DB.prepare("SELECT * FROM push_subscriptions WHERE user_id=?").all(userId);
  for (const sub of subscriptions) {
    try {
      await webPush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 3600 });
    } catch (error) {
      if (error.statusCode === 404 || error.statusCode === 410) DB.prepare("DELETE FROM push_subscriptions WHERE id=?").run(sub.id);
      else console.warn("[morrow push]", error.statusCode || error.message);
    }
  }
}
function broadcastMessage(conversationId, senderId, message) {
  io.to("conversation:" + conversationId).emit("message:new", { conversationId, message });
  for (const member of DB.prepare("SELECT user_id FROM members WHERE conversation_id=? AND user_id<>?").all(conversationId, senderId)) {
    const settings = DB.prepare("SELECT muted,notifications FROM members WHERE conversation_id=? AND user_id=?").get(conversationId, member.user_id);
    const conversationName = getConversationName(conversationId, member.user_id);
    io.to("user:" + member.user_id).emit("notification:new", { conversationId, conversationName, message });
    if (!settings?.muted && settings?.notifications !== 0) pushToUser(member.user_id, { title: conversationName, body: message.content || "Shared something with you.", url: "/", tag: conversationId });
  }
}
function json(res, status, value, headers = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(body);
}
function readBody(req, max = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let chunks = [], size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > max) { reject(Object.assign(new Error("Request is too large."), { status: 413 })); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); }
      catch { reject(Object.assign(new Error("Invalid JSON request."), { status: 400 })); }
    });
    req.on("error", reject);
  });
}
function requireUser(req, res) {
  const user = sessionUser(req);
  if (!user) json(res, 401, { error: "Please sign in to continue." });
  return user;
}
function isMember(conversationId, userId) { return Boolean(selectConversationMember.get(conversationId, userId)); }
function mustMember(conversationId, user, res) {
  if (!isMember(conversationId, user.id)) { json(res, 404, { error: "Conversation not found." }); return false; }
  return true;
}
function getConversationName(conversationId, userId) {
  const row = DB.prepare("SELECT * FROM conversations WHERE id = ?").get(conversationId);
  if (!row) return "Conversation";
  if (row.type === "group") return row.name;
  return DB.prepare("SELECT u.name FROM members m JOIN users u ON u.id=m.user_id WHERE m.conversation_id=? AND m.user_id<>? LIMIT 1").get(conversationId, userId)?.name || "Conversation";
}
function getReactions(messageId, currentUserId) {
  return DB.prepare("SELECT emoji, COUNT(*) AS count, MAX(CASE WHEN user_id=? THEN 1 ELSE 0 END) AS mine FROM reactions WHERE message_id=? GROUP BY emoji ORDER BY count DESC").all(currentUserId, messageId).map((r) => ({ emoji: r.emoji, count: r.count, mine: Boolean(r.mine) }));
}
function getPoll(pollId, userId) {
  const poll = DB.prepare("SELECT * FROM polls WHERE id=?").get(pollId);
  if (!poll) return null;
  const options = DB.prepare("SELECT * FROM poll_options WHERE poll_id=?").all(pollId).map((option) => ({
    ...option,
    votes: DB.prepare("SELECT COUNT(*) AS n FROM poll_votes WHERE option_id=?").get(option.id).n,
    mine: Boolean(DB.prepare("SELECT 1 FROM poll_votes WHERE option_id=? AND user_id=?").get(option.id, userId))
  }));
  return { id: poll.id, question: poll.question, multiple: Boolean(poll.multiple), endsAt: poll.ends_at, total: options.reduce((n, o) => n + o.votes, 0), closed: Boolean(poll.ends_at && Date.parse(poll.ends_at) < now()), options };
}
function getMessage(message, userId) {
  if (!message) return null;
  const sender = selectUser.get(message.sender_id);
  const attachment = message.attachment_id ? DB.prepare("SELECT * FROM attachments WHERE id=?").get(message.attachment_id) : null;
  const reply = message.reply_to_id ? DB.prepare("SELECT m.id,m.content,m.kind,u.name AS sender_name FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.id=?").get(message.reply_to_id) : null;
  const reactions = getReactions(message.id, userId);
  const bookmark = Boolean(DB.prepare("SELECT 1 FROM bookmarks WHERE message_id=? AND user_id=?").get(message.id, userId));
  const pinned = Boolean(DB.prepare("SELECT 1 FROM conversation_pins WHERE conversation_id=? AND message_id=?").get(message.conversation_id,message.id));
  const recipientCount = DB.prepare("SELECT COUNT(*) AS n FROM members WHERE conversation_id=? AND user_id<>?").get(message.conversation_id,message.sender_id).n;
  const readBy = DB.prepare("SELECT COUNT(*) AS n FROM conversation_reads WHERE conversation_id=? AND user_id<>? AND last_read_at>=?").get(message.conversation_id,message.sender_id,message.created_at).n;
  const pollRow = DB.prepare("SELECT id FROM polls WHERE message_id=?").get(message.id);
  return {
    id: message.id, conversationId: message.conversation_id, senderId: message.sender_id,
    sender: sender?.name || "Someone", senderUsername: sender?.username || "",
    mine: message.sender_id === userId, content: message.deleted_at ? "Message deleted" : decryptText(message.content),
    kind: message.deleted_at ? "deleted" : message.kind, edited: Boolean(message.edited_at),
    createdAt: message.created_at, expiresAt: message.expires_at,
    reply: reply ? { id: reply.id, sender: reply.sender_name, content: decryptText(reply.content), kind: reply.kind } : null,
    reactions, bookmarked: bookmark, pinned, readBy, recipientCount,
    attachment: attachment ? { id: attachment.id, name: attachment.filename, mime: attachment.mime, size: attachment.size, url: "/api/attachments/" + attachment.id } : null,
    poll: pollRow ? getPoll(pollRow.id, userId) : null
  };
}
function getConversation(conversationId, userId, includeMessages = true) {
  const c = DB.prepare("SELECT * FROM conversations WHERE id=?").get(conversationId);
  if (!c || !isMember(c.id, userId)) return null;
  const members = DB.prepare("SELECT u.id,u.username,u.name,u.status,m.role,m.pinned,m.archived,m.muted,m.notifications FROM members m JOIN users u ON u.id=m.user_id WHERE m.conversation_id=? ORDER BY CASE m.role WHEN 'owner' THEN 0 ELSE 1 END,u.name").all(c.id).map((m)=>({...m,online:(onlineCounts.get(m.id)||0)>0}));
  const mine = members.find((m) => m.id === userId);
  const readAt = DB.prepare("SELECT last_read_at FROM conversation_reads WHERE conversation_id=? AND user_id=?").get(c.id, userId)?.last_read_at || 0;
  let unread = DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE conversation_id=? AND sender_id<>? AND created_at>? AND deleted_at IS NULL").get(c.id, userId, readAt).n;
  const last = DB.prepare("SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at DESC LIMIT 1").get(c.id);
  const messages = includeMessages ? DB.prepare("SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at DESC LIMIT 120").all(c.id).reverse().map((m) => getMessage(m, userId)) : [];
  return {
    id: c.id, type: c.type, isGroup: c.type === "group",
    name: c.type === "group" ? c.name : (members.find((m) => m.id !== userId)?.name || "New conversation"),
    description: c.description, accent: c.accent, wallpaper: c.wallpaper,
    notifications: Boolean(mine?.notifications ?? c.notifications), muted: Boolean(mine?.muted ?? c.muted),
    pinned: Boolean(mine?.pinned), archived: Boolean(mine?.archived), expirySeconds: c.expiry_seconds,
    lastReadAt: readAt, members, unread, lastMessage: last ? getMessage(last, userId) : null, messages
  };
}
function bootstrap(user) {
  DB.prepare("DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at <= ?").run(now());
  const conversations = DB.prepare("SELECT conversation_id FROM members WHERE user_id=? ORDER BY conversation_id").all(user.id)
    .map((r) => getConversation(r.conversation_id, user.id))
    .filter(Boolean)
    .sort((a, b) => (b.lastMessage?.createdAt || 0) - (a.lastMessage?.createdAt || 0));
  const contacts = DB.prepare("SELECT u.id,u.username,u.name,u.status,u.bio,u.avatar_id FROM contacts c JOIN users u ON u.id=c.contact_id WHERE c.user_id=? ORDER BY u.name").all(user.id).map(({avatar_id,...p})=>({...p,online:(onlineCounts.get(p.id)||0)>0,avatarUrl:avatar_id?"/api/avatars/"+p.id+"?v="+avatar_id:null}));
  const connectedIds = new Set(contacts.map((contact)=>contact.id));
  const people = DB.prepare("SELECT id,username,name,status,bio,avatar_id FROM users WHERE id<>? ORDER BY name COLLATE NOCASE").all(user.id).map(({avatar_id,...p})=>({...p,connected:connectedIds.has(p.id),online:(onlineCounts.get(p.id)||0)>0,avatarUrl:avatar_id?"/api/avatars/"+p.id+"?v="+avatar_id:null}));
  const saved = DB.prepare("SELECT m.* FROM bookmarks b JOIN messages m ON m.id=b.message_id WHERE b.user_id=? ORDER BY b.created_at DESC LIMIT 100").all(user.id).map((m) => getMessage(m, user.id));
  const events = DB.prepare("SELECT e.*,u.name AS creator FROM events e JOIN members m ON m.conversation_id=e.conversation_id JOIN users u ON u.id=e.creator_id WHERE m.user_id=? ORDER BY e.starts_at ASC LIMIT 100").all(user.id).map((e) => ({
    id:e.id, conversationId:e.conversation_id, title:e.title, description:e.description, location:e.location, startsAt:e.starts_at,
    creator:e.creator, responses:DB.prepare("SELECT response,COUNT(*) AS n FROM event_responses WHERE event_id=? GROUP BY response").all(e.id),
    myResponse:DB.prepare("SELECT response FROM event_responses WHERE event_id=? AND user_id=?").get(e.id,user.id)?.response || null,
    availability:DB.prepare("SELECT s.*,COUNT(CASE WHEN v.response='yes' THEN 1 END) AS yes_count,COUNT(CASE WHEN v.response='maybe' THEN 1 END) AS maybe_count,MAX(CASE WHEN v.user_id=? THEN v.response END) AS my_response FROM availability_slots s LEFT JOIN availability_votes v ON v.slot_id=s.id WHERE s.event_id=? GROUP BY s.id ORDER BY s.starts_at").all(user.id,e.id)
  }));
  const tasks = DB.prepare("SELECT t.*,u.name AS creator FROM space_tasks t JOIN members m ON m.conversation_id=t.conversation_id JOIN users u ON u.id=t.created_by WHERE m.user_id=? ORDER BY t.created_at DESC LIMIT 200").all(user.id);
  const memories = DB.prepare("SELECT x.*,a.filename,a.mime,a.id AS file_id,u.name AS creator FROM memories x JOIN members m ON m.conversation_id=x.conversation_id JOIN users u ON u.id=x.created_by LEFT JOIN attachments a ON a.id=x.attachment_id WHERE m.user_id=? ORDER BY x.created_at DESC LIMIT 100").all(user.id).map((x) => ({
    id:x.id, conversationId:x.conversation_id, caption:decryptText(x.caption), createdAt:x.created_at, creator:x.creator,
    attachment:x.file_id ? {id:x.file_id,name:x.filename,mime:x.mime,url:"/api/attachments/"+x.file_id} : null
  }));
  const scheduled = DB.prepare("SELECT s.*,c.name AS group_name FROM scheduled_messages s JOIN conversations c ON c.id=s.conversation_id WHERE s.user_id=? AND s.status='pending' ORDER BY s.send_at ASC LIMIT 100").all(user.id).map((x) => ({ id:x.id, conversationId:x.conversation_id, conversationName:getConversationName(x.conversation_id,user.id), content:decryptText(x.content), sendAt:x.send_at, createdAt:x.created_at }));
  const reminders = DB.prepare("SELECT r.*,m.content FROM reminders r JOIN messages m ON m.id=r.message_id WHERE r.user_id=? AND r.fired_at IS NULL ORDER BY r.remind_at ASC LIMIT 100").all(user.id).map((x) => ({ id:x.id, messageId:x.message_id, conversationId:x.conversation_id, conversationName:getConversationName(x.conversation_id,user.id), content:decryptText(x.content), note:decryptText(x.note), remindAt:x.remind_at, createdAt:x.created_at }));
  const dailyNotes = DB.prepare("SELECT n.id,n.user_id,n.created_at,n.expires_at,u.name,u.username,u.avatar_id,n.content FROM daily_notes n JOIN users u ON u.id=n.user_id WHERE (n.user_id=? OR EXISTS(SELECT 1 FROM contacts c WHERE c.user_id=? AND c.contact_id=n.user_id)) AND n.expires_at>? ORDER BY n.created_at DESC LIMIT 50").all(user.id,user.id,now()).map((x) => ({ id:x.id, userId:x.user_id, name:x.name, username:x.username, avatarUrl:x.avatar_id?"/api/avatars/"+x.user_id:null, content:decryptText(x.content), createdAt:x.created_at, expiresAt:x.expires_at, mine:x.user_id===user.id }));
  const sessions = DB.prepare("SELECT token_hash,created_at,last_seen_at,user_agent FROM sessions WHERE user_id=? AND expires_at>? ORDER BY last_seen_at DESC").all(user.id,now()).map((x) => ({ id:x.token_hash, createdAt:x.created_at, lastSeenAt:x.last_seen_at, userAgent:x.user_agent }));
  return { user:safeUser(selectUser.get(user.id)), conversations, contacts, people, saved, events, tasks, memories, scheduled, reminders, dailyNotes, sessions };
}
function addMember(conversationId, userId, role = "member") {
  DB.prepare("INSERT OR IGNORE INTO members(conversation_id,user_id,role,joined_at) VALUES(?,?,?,?)").run(conversationId,userId,role,now());
  const creatorId=DB.prepare("SELECT created_by FROM conversations WHERE id=?").get(conversationId)?.created_by || userId;
  if(userId!==creatorId) DB.prepare("INSERT OR IGNORE INTO contacts(user_id,contact_id,created_at) VALUES(?,?,?)").run(userId,creatorId,now());
  DB.prepare("INSERT OR IGNORE INTO conversation_reads(conversation_id,user_id,last_read_at) VALUES(?,?,?)").run(conversationId,userId,0);
}
function makeMessage({ conversationId, senderId, content = "", kind = "text", attachmentId = null, replyToId = null }) {
  const c = DB.prepare("SELECT expiry_seconds FROM conversations WHERE id=?").get(conversationId);
  const createdAt = now(), messageId = id();
  const expiresAt = c?.expiry_seconds ? createdAt + c.expiry_seconds * 1000 : null;
  insertMessage.run(messageId, conversationId, senderId, encryptText(content), kind, attachmentId, replyToId, createdAt, expiresAt);
  return messageId;
}
function createConversation(creatorId, memberIds, type, name = "") {
  const unique = [...new Set([creatorId, ...memberIds])];
  if (type === "direct" && unique.length === 2) {
    const existing = DB.prepare(`SELECT c.id FROM conversations c
      JOIN members a ON a.conversation_id=c.id AND a.user_id=?
      JOIN members b ON b.conversation_id=c.id AND b.user_id=?
      WHERE c.type='direct' LIMIT 1`).get(unique[0], unique[1]);
    if (existing) return existing.id;
  }
  const convId = id();
  DB.prepare("INSERT INTO conversations(id,type,name,created_by,created_at) VALUES(?,?,?,?,?)").run(convId,type,name,creatorId,now());
  for (const userId of unique) {
    if (!selectUser.get(userId)) continue;
    addMember(convId,userId,userId === creatorId ? "owner" : "member");
    if(userId!==creatorId) {
      DB.prepare("INSERT OR IGNORE INTO contacts(user_id,contact_id,created_at) VALUES(?,?,?)").run(creatorId,userId,now());
      DB.prepare("INSERT OR IGNORE INTO contacts(user_id,contact_id,created_at) VALUES(?,?,?)").run(userId,creatorId,now());
    }
  }
  return convId;
}

function seedDemo() {
  if (DB.prepare("SELECT COUNT(*) AS n FROM users").get().n) return;
  const createUser = (username,email,name,status) => {
    const userId = id(), salt = crypto.randomBytes(16).toString("hex");
    const pass = crypto.scryptSync(crypto.randomBytes(32).toString("hex"),salt,64).toString("hex");
    DB.prepare("INSERT INTO users(id,username,email,name,salt,password_hash,status,created_at) VALUES(?,?,?,?,?,?,?,?)").run(userId,username,email,name,salt,pass,status,now());
    return userId;
  };
  const main = id(), salt = crypto.randomBytes(16).toString("hex");
  DB.prepare("INSERT INTO users(id,username,email,name,salt,password_hash,status,bio,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
    .run(main,"morrow-demo","demo@morrow.local","Riley Morgan",salt,crypto.scryptSync("morrow-demo",salt,64).toString("hex"),"Around today","Usually up for a good coffee.",now());
  const ava=createUser("ava-bennett","ava@morrow.local","Ava Bennett","Here for a bit");
  const noah=createUser("noah-williams","noah@morrow.local","Noah Williams","Out for coffee");
  const mia=createUser("mia-chen","mia@morrow.local","Mia Chen","Taking it slow");
  const theo=createUser("theo-martin","theo@morrow.local","Theo Martin","Around today");
  const ella=createUser("ella-rose","ella@morrow.local","Ella Rose","Busy for now");
  for (const person of [ava,noah,mia,theo,ella]) {
    DB.prepare("INSERT INTO contacts(user_id,contact_id,created_at) VALUES(?,?,?)").run(main,person,now());
    DB.prepare("INSERT INTO contacts(user_id,contact_id,created_at) VALUES(?,?,?)").run(person,main,now());
  }
  const a=createConversation(main,[ava],"direct");
  const n=createConversation(main,[noah],"direct");
  const m=createConversation(main,[mia],"direct");
  const t=createConversation(main,[theo],"direct");
  const g=createConversation(main,[ava,noah,mia,theo],"group","Sunday people");
  const sample = (conv,sender,text,minsAgo,reply=null) => {
    const createdAt=now()-minsAgo*60000, messageId=id();
    insertMessage.run(messageId,conv,sender,encryptText(text),"text",null,reply,createdAt,null);
    return messageId;
  };
  sample(a,ava,"I found that little bookshop you mentioned.",16);
  sample(a,main,"The one near the canal? I have been meaning to go.",14);
  sample(a,ava,"That one! It is even nicer than the photos.",12);
  sample(a,ava,"That little bookshop was lovely.",10);
  sample(n,noah,"Are we still on for coffee this afternoon?",55);
  sample(n,main,"Absolutely. The usual place?",52);
  sample(n,noah,"Perfect, see you there.",48);
  sample(m,mia,"The light was beautiful this morning.",1500);
  sample(m,mia,"I saved a seat for you next time.",1490);
  sample(t,main,"Here are the notes from yesterday.",3000);
  sample(t,theo,"Thanks for sending that over.",2990);
  sample(g,ava,"I was thinking Sunday afternoon by the park.",120);
  sample(g,noah,"That sounds lovely. I can bring coffee.",110);
  sample(g,mia,"I can bring something to share.",100);
  sample(g,main,"I will bring the board games.",90);
  for(const person of [ava,noah,mia,theo]) addMember(g,person);
  DB.prepare("INSERT INTO space_tasks(id,conversation_id,title,done,created_by,created_at) VALUES(?,?,?,?,?,?)")
    .run(id(),g,"Pick a place for Sunday",0,main,now());
  DB.prepare("INSERT INTO space_tasks(id,conversation_id,title,done,created_by,created_at) VALUES(?,?,?,?,?,?)")
    .run(id(),g,"Bring something to share",0,main,now());
  DB.prepare("INSERT INTO events(id,conversation_id,title,description,location,starts_at,creator_id,created_at) VALUES(?,?,?,?,?,?,?,?)")
    .run(id(),g,"A slow Sunday together","Coffee, a walk, and absolutely no rush.","Planten un Blomen, Hamburg",new Date(now()+3*86400000).toISOString(),main,now());
}
seedDemo();

const server = http.createServer(async (req,res) => {
  const origin = String(req.headers.origin || "");
  if (origin) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
    res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
    res.setHeader("Access-Control-Max-Age", "86400");
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS" && origin) { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, "http://" + (req.headers.host || "localhost"));
  const pathname = url.pathname;
  try {
    if (pathname.startsWith("/api/")) {
      const publicProfileMatch=pathname.match(/^\/api\/public-profile\/([a-z0-9_-]{3,24})$/i);
      if(publicProfileMatch && req.method==="GET") {
        const profile=DB.prepare("SELECT id,username,name,status,bio,avatar_id FROM users WHERE username=? COLLATE NOCASE").get(publicProfileMatch[1]);
        if(!profile) return json(res,404,{error:"Profile not found."});
        return json(res,200,{profile:{id:profile.id,username:profile.username,name:profile.name,status:profile.status,bio:profile.bio,avatarUrl:profile.avatar_id?"/api/public-avatar/"+profile.id:null}});
      }
      if(pathname.startsWith("/api/public-avatar/") && req.method==="GET") {
        const targetId=pathname.slice("/api/public-avatar/".length);
        const profile=DB.prepare("SELECT id,avatar_id FROM users WHERE id=?").get(targetId);
        if(!profile?.avatar_id) return json(res,404,{error:"Profile image not found."});
        const media=DB.prepare("SELECT * FROM profile_media WHERE id=? AND user_id=?").get(profile.avatar_id,targetId);
        if(!media) return json(res,404,{error:"Profile image not found."});
        const buffer=decryptBuffer(fs.readFileSync(path.join(DATA,"avatars",media.disk_name)));
        res.writeHead(200,{"Content-Type":media.mime,"Content-Length":buffer.length,"Cache-Control":"public,max-age=3600","X-Content-Type-Options":"nosniff"});
        res.end(buffer); return;
      }
      if (pathname === "/api/session" && req.method === "GET") {
        const user = sessionUser(req);
        return json(res,200,{ user:safeUser(user) });
      }
      if (pathname === "/api/auth/register" && req.method === "POST") {
        const body=await readBody(req, 32*1024);
        const username=String(body.name||"").trim().toLowerCase().replace(/^@/,"");
        const name=username;
        const password=String(body.password||"");
        if(!/^[a-z0-9_]{3,24}$/.test(username)) return json(res,400,{error:"Choose a name with 3–24 letters, numbers, or underscores."});
        if(password.length<8 || password.length>128) return json(res,400,{error:"Use a password with at least 8 characters."});
        if(!allowAuthAttempt(req,res,"register:"+username,5)) return;
        const email=username+"@accounts.morrow.invalid";
        const salt=crypto.randomBytes(16).toString("hex"), userId=id();
        try {
          DB.prepare("INSERT INTO users(id,username,email,name,salt,password_hash,created_at) VALUES(?,?,?,?,?,?,?)")
            .run(userId,username,email,name,salt,crypto.scryptSync(password,salt,64).toString("hex"),now());
        } catch { return json(res,409,{error:"That name is already in use. Choose another one."}); }
        if (DB.prepare("SELECT COUNT(*) AS n FROM users WHERE is_admin=1").get().n === 0) DB.prepare("UPDATE users SET is_admin=1 WHERE id=?").run(userId);
        const user=selectUser.get(userId); createSession(user,res,req);
        return json(res,201,{user:safeUser(user)});
      }
      if (pathname === "/api/auth/login" && req.method === "POST") {
        const body=await readBody(req, 32*1024);
        const identity=String(body.identity||"").trim().toLowerCase().replace(/^@/,"");
        const password=String(body.password||"");
        if(!allowAuthAttempt(req,res,"login:"+identity,10)) return;
        const user=DB.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE").get(identity);
        if(password.length>128 || !user || !crypto.timingSafeEqual(Buffer.from(crypto.scryptSync(password.slice(0,128),user?.salt||"morrow-invalid-salt",64).toString("hex")),Buffer.from(user?.password_hash||"0".repeat(128))))
          return json(res,401,{error:"That name or password did not match. Check your details and try again."});
        createSession(user,res,req);
        return json(res,200,{user:safeUser(user)});
      }
      if (pathname === "/api/auth/recover" && req.method === "POST") {
        const body=await readBody(req,32*1024);
        const identity=String(body.identity||"").trim().toLowerCase().replace(/^@/,"");
        const code=String(body.code||"").trim().toUpperCase();
        const password=String(body.password||"");
        if(password.length<8 || password.length>128) return json(res,400,{error:"Use a new password with at least 8 characters."});
        const target=DB.prepare("SELECT * FROM users WHERE email=? COLLATE NOCASE OR username=? COLLATE NOCASE").get(identity,identity);
        const recovery=target?DB.prepare("SELECT * FROM recovery_codes WHERE user_id=? AND code_hash=? AND used_at IS NULL AND expires_at>? ORDER BY created_at DESC LIMIT 1").get(target.id,hash(code),now()):null;
        if(!recovery) return json(res,401,{error:"That recovery code is not valid or has expired."});
        const salt=crypto.randomBytes(16).toString("hex");
        const passwordHash=crypto.scryptSync(password,salt,64).toString("hex");
        DB.exec("BEGIN IMMEDIATE");
        try {
          DB.prepare("UPDATE users SET salt=?,password_hash=? WHERE id=?").run(salt,passwordHash,target.id);
          DB.prepare("UPDATE recovery_codes SET used_at=? WHERE id=?").run(now(),recovery.id);
          DB.prepare("DELETE FROM sessions WHERE user_id=?").run(target.id);
          DB.prepare("DELETE FROM push_subscriptions WHERE user_id=?").run(target.id);
          DB.exec("COMMIT");
        } catch(error) {
          DB.exec("ROLLBACK");
          throw error;
        }
        const recovered=selectUser.get(target.id);
        createSession(recovered,res,req);
        return json(res,200,{user:safeUser(recovered)});
      }
      if (pathname === "/api/auth/logout" && req.method === "POST") {
        const token=cookieValue(req,"morrow_session");
        if(token) DB.prepare("DELETE FROM sessions WHERE token_hash=?").run(hash(token));
        clearCookie(res,req); return json(res,200,{ok:true});
      }
      const user=requireUser(req,res);
      if(!user) return;
      if(pathname === "/api/account/recovery-code" && req.method === "POST") {
        const code="MORROW-"+crypto.randomBytes(24).toString("base64url").toUpperCase();
        const codeId=id(),created=now(),expires=created+90*86400000;
        DB.prepare("DELETE FROM recovery_codes WHERE user_id=? AND used_at IS NULL").run(user.id);
        DB.prepare("INSERT INTO recovery_codes(id,user_id,code_hash,created_at,expires_at) VALUES(?,?,?,?,?)").run(codeId,user.id,hash(code),created,expires);
        return json(res,201,{code,expiresAt:expires});
      }
      if(pathname === "/api/bootstrap" && req.method === "GET") return json(res,200,bootstrap(user));
      if(pathname === "/api/call/config" && req.method === "GET") {
        return json(res,200,{ iceServers, turnConfigured: Boolean(process.env.MORROW_TURN_URL) });
      }
      if(pathname==="/api/profile/qr" && req.method==="GET") {
        const origin=(req.headers["x-forwarded-proto"]||"https")+"://"+req.headers.host;
        const url=origin+"/p/"+encodeURIComponent(user.username);
        const data=await QRCode.toDataURL(url,{width:360,margin:2,color:{dark:"#34453a",light:"#ffffff"}});
        return json(res,200,{url,data});
      }
      if(pathname==="/api/profile/avatar" && req.method==="POST") {
        const b=await readBody(req,8*1024*1024), mime=String(b.mime||"").split(";")[0].toLowerCase();
        if(!["image/jpeg","image/png","image/webp"].includes(mime)) return json(res,415,{error:"Use a JPEG, PNG or WebP profile picture."});
        const buffer=Buffer.from(String(b.data||"").replace(/^data:[^,]+,/,""),"base64");
        if(!buffer.length||buffer.length>5*1024*1024) return json(res,413,{error:"Profile pictures must be smaller than 5 MB."});
        const avatarId=id(), diskName=avatarId+".bin";
        fs.mkdirSync(path.join(DATA,"avatars"),{recursive:true,mode:0o700});
        fs.writeFileSync(path.join(DATA,"avatars",diskName),encryptBuffer(buffer),{mode:0o600,flag:"wx"});
        const previous=DB.prepare("SELECT avatar_id FROM users WHERE id=?").get(user.id)?.avatar_id;
        DB.prepare("INSERT INTO profile_media(id,user_id,mime,size,disk_name,created_at) VALUES(?,?,?,?,?,?)").run(avatarId,user.id,mime,buffer.length,diskName,now());
        DB.prepare("UPDATE users SET avatar_id=? WHERE id=?").run(avatarId,user.id);
        if(previous) {
          const old=DB.prepare("SELECT disk_name FROM profile_media WHERE id=?").get(previous);
          DB.prepare("DELETE FROM profile_media WHERE id=?").run(previous);
          if(old) try{fs.unlinkSync(path.join(DATA,"avatars",old.disk_name));}catch{}
        }
        return json(res,200,{user:safeUser(selectUser.get(user.id))});
      }
      if(pathname==="/api/profile/avatar" && req.method==="DELETE") {
        const previous=DB.prepare("SELECT avatar_id FROM users WHERE id=?").get(user.id)?.avatar_id;
        if(previous) {
          const old=DB.prepare("SELECT disk_name FROM profile_media WHERE id=? AND user_id=?").get(previous,user.id);
          DB.prepare("DELETE FROM profile_media WHERE id=? AND user_id=?").run(previous,user.id);
          DB.prepare("UPDATE users SET avatar_id=NULL WHERE id=?").run(user.id);
          if(old) try{fs.unlinkSync(path.join(DATA,"avatars",old.disk_name));}catch{}
        }
        return json(res,200,{user:safeUser(selectUser.get(user.id))});
      }
      const avatarMatch=pathname.match(/^\/api\/avatars\/([^/]+)$/);
      if(avatarMatch && req.method==="GET") {
        const targetId=avatarMatch[1];
        const allowed=Boolean(selectUser.get(targetId));
        const profile=DB.prepare("SELECT avatar_id FROM users WHERE id=?").get(targetId);
        if(!allowed||!profile?.avatar_id) return json(res,404,{error:"Profile image not found."});
        const media=DB.prepare("SELECT * FROM profile_media WHERE id=? AND user_id=?").get(profile.avatar_id,targetId);
        if(!media) return json(res,404,{error:"Profile image not found."});
        const buffer=decryptBuffer(fs.readFileSync(path.join(DATA,"avatars",media.disk_name)));
        res.writeHead(200,{"Content-Type":media.mime,"Content-Length":buffer.length,"Cache-Control":"private,max-age=3600","X-Content-Type-Options":"nosniff"});
        res.end(buffer); return;
      }
      if(pathname==="/api/push/vapid" && req.method==="GET") return json(res,200,{publicKey:vapidKeys.publicKey});
      if(pathname==="/api/push/subscribe" && req.method==="POST") {
        const b=await readBody(req,32*1024);
        const endpoint=String(b.endpoint||"");
        const p256dh=String(b.keys?.p256dh||""), auth=String(b.keys?.auth||"");
        if(!endpoint.startsWith("https://")||!p256dh||!auth) return json(res,400,{error:"The push subscription is incomplete."});
        DB.prepare("INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,created_at) VALUES(?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth")
          .run(id(),user.id,endpoint,p256dh,auth,now());
        return json(res,201,{ok:true});
      }
      if(pathname==="/api/push/subscribe" && req.method==="DELETE") {
        const b=await readBody(req,16*1024);
        if(b.endpoint) DB.prepare("DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?").run(user.id,String(b.endpoint));
        else DB.prepare("DELETE FROM push_subscriptions WHERE user_id=?").run(user.id);
        return json(res,200,{ok:true});
      }
      if(pathname==="/api/notes" && req.method==="POST") {
        const b=await readBody(req,16*1024), content=String(b.content||"").trim().slice(0,180);
        if(content.length<1) return json(res,400,{error:"Write a short daily note first."});
        DB.prepare("DELETE FROM daily_notes WHERE user_id=?").run(user.id);
        const noteId=id(), created=now(), expires=created+86400000;
        DB.prepare("INSERT INTO daily_notes(id,user_id,content,created_at,expires_at) VALUES(?,?,?,?,?)").run(noteId,user.id,encryptText(content),created,expires);
        io.emit("notes:updated",{userId:user.id});
        return json(res,201,{id:noteId,expiresAt:expires});
      }
      if(pathname==="/api/notes" && req.method==="DELETE") {
        DB.prepare("DELETE FROM daily_notes WHERE user_id=?").run(user.id);
        io.emit("notes:updated",{userId:user.id});
        return json(res,200,{ok:true});
      }
      if(pathname==="/api/scheduled" && req.method==="GET") return json(res,200,{scheduled:bootstrap(user).scheduled});
      if(pathname==="/api/scheduled" && req.method==="POST") {
        const b=await readBody(req,32*1024), conversationId=String(b.conversationId||""), content=String(b.content||"").trim().slice(0,12000), sendAt=Number(b.sendAt);
        if(!mustMember(conversationId,user,res)) return;
        if(!content) return json(res,400,{error:"Write a message to schedule."});
        if(!Number.isFinite(sendAt)||sendAt<now()+5000||sendAt>now()+90*86400000) return json(res,400,{error:"Schedule between 5 seconds and 90 days from now."});
        const scheduledId=id();
        DB.prepare("INSERT INTO scheduled_messages(id,conversation_id,user_id,content,send_at,created_at,status) VALUES(?,?,?,?,?,?,'pending')").run(scheduledId,conversationId,user.id,encryptText(content),sendAt,now());
        return json(res,201,{id:scheduledId,sendAt});
      }
      const scheduledMatch=pathname.match(/^\/api\/scheduled\/([^/]+)$/);
      if(scheduledMatch && req.method==="DELETE") {
        const row=DB.prepare("SELECT user_id,status FROM scheduled_messages WHERE id=?").get(scheduledMatch[1]);
        if(!row||row.user_id!==user.id) return json(res,404,{error:"Scheduled message not found."});
        if(row.status!=="pending") return json(res,409,{error:"This message has already been sent."});
        DB.prepare("UPDATE scheduled_messages SET status='cancelled' WHERE id=?").run(scheduledMatch[1]);
        return json(res,200,{ok:true});
      }
      if(pathname==="/api/reminders" && req.method==="POST") {
        const b=await readBody(req,16*1024), message=selectMessage.get(String(b.messageId||"")), remindAt=Number(b.remindAt);
        if(!message||!isMember(message.conversation_id,user.id)) return json(res,404,{error:"Message not found."});
        if(!Number.isFinite(remindAt)||remindAt<now()+5000||remindAt>now()+365*86400000) return json(res,400,{error:"Choose a reminder time in the future, within one year."});
        const reminderId=id();
        DB.prepare("INSERT INTO reminders(id,user_id,message_id,conversation_id,remind_at,note,created_at) VALUES(?,?,?,?,?,?,?)")
          .run(reminderId,user.id,message.id,message.conversation_id,remindAt,encryptText(String(b.note||"").slice(0,180)),now());
        return json(res,201,{id:reminderId,remindAt});
      }
      const reminderMatch=pathname.match(/^\/api\/reminders\/([^/]+)$/);
      if(reminderMatch && req.method==="DELETE") {
        const result=DB.prepare("DELETE FROM reminders WHERE id=? AND user_id=?").run(reminderMatch[1],user.id);
        return json(res,result.changes?200:404,{ok:Boolean(result.changes)});
      }
      if(pathname==="/api/sessions" && req.method==="GET") {
        const current=hash(cookieValue(req,"morrow_session")||"");
        const sessions=DB.prepare("SELECT token_hash,created_at,last_seen_at,user_agent FROM sessions WHERE user_id=? AND expires_at>? ORDER BY last_seen_at DESC").all(user.id,now()).map(x=>({id:x.token_hash,current:x.token_hash===current,createdAt:x.created_at,lastSeenAt:x.last_seen_at,userAgent:x.user_agent}));
        return json(res,200,{sessions});
      }
      const sessionMatch=pathname.match(/^\/api\/sessions\/([a-f0-9]{64})$/);
      if(sessionMatch && req.method==="DELETE") {
        const result=DB.prepare("DELETE FROM sessions WHERE token_hash=? AND user_id=?").run(sessionMatch[1],user.id);
        return json(res,result.changes?200:404,{ok:Boolean(result.changes)});
      }
      if(pathname==="/api/export" && req.method==="GET") {
        const payload=bootstrap(user);
        payload.exportedAt=new Date().toISOString();
        payload.conversations=payload.conversations.map(c=>({...c,messages:c.messages.map(m=>({...m,attachment:m.attachment?{name:m.attachment.name,mime:m.attachment.mime,size:m.attachment.size}:null}))}));
        res.writeHead(200,{"Content-Type":"application/json; charset=utf-8","Content-Disposition":"attachment; filename=\"morrow-export.json\"","Cache-Control":"no-store"});
        res.end(JSON.stringify(payload,null,2)); return;
      }
      if(pathname==="/api/admin/backup" && req.method==="POST") {
        if(!user.is_admin) return json(res,403,{error:"Database backups are available to the installation administrator."});
        const name="morrow-"+new Date().toISOString().replace(/[:.]/g,"-")+".sqlite";
        const backupPath=path.join(DATA,"backups",name).replace(/'/g,"''");
        DB.exec("VACUUM INTO '"+backupPath+"'");
        return json(res,201,{name,path:"/api/admin/backup/"+name});
      }
      const backupMatch=pathname.match(/^\/api\/admin\/backup\/([a-zA-Z0-9._-]+)$/);
      if(backupMatch && req.method==="GET") {
        if(!user.is_admin) return json(res,403,{error:"Administrator access required."});
        const file=path.join(DATA,"backups",path.basename(backupMatch[1]));
        if(!fs.existsSync(file)) return json(res,404,{error:"Backup not found."});
        res.writeHead(200,{"Content-Type":"application/vnd.sqlite3","Content-Disposition":"attachment; filename=\""+path.basename(file)+"\"","Content-Length":fs.statSync(file).size,"Cache-Control":"no-store"});
        fs.createReadStream(file).pipe(res);return;
      }
      if(pathname === "/api/profile" && req.method === "PATCH") {
        const b=await readBody(req,32*1024), name=String(b.name??user.name).trim(), status=String(b.status??user.status).trim(), bio=String(b.bio??user.bio).trim();
        if(name.length<2 || name.length>40 || status.length>60 || bio.length>160) return json(res,400,{error:"Check the length of your profile details."});
        try { DB.prepare("UPDATE users SET name=?,status=?,bio=? WHERE id=?").run(name,status,bio,user.id); }
        catch { return json(res,400,{error:"Could not update your profile."}); }
        return json(res,200,{user:safeUser(selectUser.get(user.id))});
      }
      if(pathname === "/api/people" && req.method === "GET") {
        const q=String(url.searchParams.get("q")||"").trim().slice(0,50);
        const rows=DB.prepare(`SELECT u.id,u.username,u.name,u.status,u.bio,
          EXISTS(SELECT 1 FROM contacts c WHERE c.user_id=? AND c.contact_id=u.id) AS connected
          FROM users u WHERE u.id<>? AND (u.username LIKE ? OR u.name LIKE ?)
          ORDER BY connected DESC,u.name LIMIT 40`).all(user.id,user.id,"%"+q+"%","%"+q+"%");
        return json(res,200,{people:rows.map((p)=>({...p,connected:Boolean(p.connected)}))});
      }
      if(pathname === "/api/contacts" && req.method === "POST") {
        const b=await readBody(req,16*1024), username=String(b.username||"").trim().replace(/^@/,"");
        const target=DB.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE").get(username);
        if(!target || target.id===user.id) return json(res,404,{error:"We couldn't find that person."});
        DB.prepare("INSERT OR IGNORE INTO contacts(user_id,contact_id,created_at) VALUES(?,?,?)").run(user.id,target.id,now());
        DB.prepare("INSERT OR IGNORE INTO contacts(user_id,contact_id,created_at) VALUES(?,?,?)").run(target.id,user.id,now());
        const conversationId=createConversation(user.id,[target.id],"direct");
        io.to("user:"+target.id).emit("conversation:invited",{conversationId});
        return json(res,200,{conversationId,person:safeUser(target)});
      }
      if(pathname === "/api/conversations" && req.method === "POST") {
        const b=await readBody(req,32*1024), memberIds=Array.isArray(b.memberIds)?b.memberIds.filter((x)=>typeof x==="string").slice(0,30):[];
        const type=b.type==="group"?"group":"direct";
        if(type==="direct" && memberIds.length!==1) return json(res,400,{error:"Choose one person for a direct conversation."});
        const allowed=[...new Set(memberIds)].filter((memberId)=>memberId!==user.id && selectUser.get(memberId));
        if(allowed.length!==memberIds.length) return json(res,400,{error:"Choose valid people for your group."});
        if(type==="group" && allowed.length<1) return json(res,400,{error:"Choose at least one person for your group."});
        const name=String(b.name||"").trim().slice(0,60);
        if(type==="group" && !name) return json(res,400,{error:"Give your group a name."});
        const conversationId=createConversation(user.id,allowed,type,name);
        for(const memberId of allowed) io.to("user:"+memberId).emit("conversation:invited",{conversationId});
        return json(res,201,{conversation:getConversation(conversationId,user.id)});
      }
      const convMatch=pathname.match(/^\/api\/conversations\/([^/]+)(?:\/(.*))?$/);
      if(convMatch) {
        const conversationId=convMatch[1], action=convMatch[2]||"";
        if(!mustMember(conversationId,user,res)) return;
        const conversation=DB.prepare("SELECT * FROM conversations WHERE id=?").get(conversationId);
        if(action==="" && req.method==="GET") return json(res,200,{conversation:getConversation(conversationId,user.id)});
        if(action==="board" && req.method==="GET") {
          const notices=DB.prepare("SELECT n.*,u.name AS creator FROM noticeboard n JOIN users u ON u.id=n.created_by WHERE n.conversation_id=? ORDER BY n.is_announcement DESC,n.pinned DESC,n.updated_at DESC").all(conversationId).map(n=>({id:n.id,title:decryptText(n.title),content:decryptText(n.content),creator:n.creator,createdAt:n.created_at,updatedAt:n.updated_at,pinned:Boolean(n.pinned),isAnnouncement:Boolean(n.is_announcement),messageId:n.message_id,canDelete:n.created_by===user.id||DB.prepare("SELECT role FROM members WHERE conversation_id=? AND user_id=?").get(conversationId,user.id)?.role==="owner"}));
          const pinnedMessages=DB.prepare("SELECT m.* FROM conversation_pins p JOIN messages m ON m.id=p.message_id WHERE p.conversation_id=? ORDER BY p.created_at DESC LIMIT 30").all(conversationId).map(m=>getMessage(m,user.id));
          return json(res,200,{notices,pinnedMessages});
        }
        if(action==="board" && req.method==="POST") {
          const b=await readBody(req,24*1024),title=String(b.title||"").trim().slice(0,100),content=String(b.content||"").trim().slice(0,2000);
          if(title.length<2||content.length<2) return json(res,400,{error:"Add a title and a little detail."});
          const announcement=Boolean(b.announcement);
          const role=DB.prepare("SELECT role FROM members WHERE conversation_id=? AND user_id=?").get(conversationId,user.id)?.role;
          if(announcement && role!=="owner") return json(res,403,{error:"Only the group owner can publish an announcement."});
          const noticeId=id(),created=now();
          DB.prepare("INSERT INTO noticeboard(id,conversation_id,created_by,title,content,pinned,is_announcement,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?,?)")
            .run(noticeId,conversationId,user.id,encryptText(title),encryptText(content),announcement?1:0,created,created);
          io.to("conversation:"+conversationId).emit("board:updated",{conversationId});
          if(announcement) {
            io.to("conversation:"+conversationId).emit("announcement:new",{conversationId,title,author:user.name});
            for(const member of DB.prepare("SELECT user_id FROM members WHERE conversation_id=? AND user_id<>?").all(conversationId,user.id)) {
              const preferences=DB.prepare("SELECT muted,notifications FROM members WHERE conversation_id=? AND user_id=?").get(conversationId,member.user_id);
              if(!preferences?.muted && preferences?.notifications!==0) pushToUser(member.user_id,{title:"Announcement · "+conversation.name,body:title,url:"/",tag:"announcement-"+noticeId});
            }
          }
          return json(res,201,{id:noticeId,isAnnouncement:announcement});
        }
        if(action==="read" && req.method==="POST") {
          const lastReadAt=now();
          DB.prepare("INSERT INTO conversation_reads(conversation_id,user_id,last_read_at) VALUES(?,?,?) ON CONFLICT(conversation_id,user_id) DO UPDATE SET last_read_at=excluded.last_read_at").run(conversationId,user.id,lastReadAt);
          io.to("conversation:"+conversationId).emit("conversation:read",{conversationId,userId:user.id,lastReadAt});
          return json(res,200,{ok:true});
        }
        if(action==="settings" && req.method==="PATCH") {
          const b=await readBody(req,16*1024);
          const isOwner=DB.prepare("SELECT role FROM members WHERE conversation_id=? AND user_id=?").get(conversationId,user.id)?.role==="owner";
          const name=String(b.name??conversation.name).trim().slice(0,60), description=String(b.description??conversation.description).trim().slice(0,160);
          const accent=["sage","blue","peach","lavender","mint"].includes(b.accent)?b.accent:conversation.accent;
          const wallpaper=["plain","linen","dots"].includes(b.wallpaper)?b.wallpaper:conversation.wallpaper;
          const expiry=[0,3600,86400,604800].includes(Number(b.expirySeconds))?Number(b.expirySeconds):conversation.expiry_seconds;
          if(conversation.type==="group" && isOwner && name.length<2) return json(res,400,{error:"Group names need at least two characters."});
          DB.prepare("UPDATE members SET pinned=?,archived=?,muted=?,notifications=? WHERE conversation_id=? AND user_id=?")
            .run(b.pinned===undefined?Number(Boolean(DB.prepare("SELECT pinned FROM members WHERE conversation_id=? AND user_id=?").get(conversationId,user.id)?.pinned)):b.pinned?1:0,
              b.archived===undefined?Number(Boolean(DB.prepare("SELECT archived FROM members WHERE conversation_id=? AND user_id=?").get(conversationId,user.id)?.archived)):b.archived?1:0,
              b.muted===undefined?Number(Boolean(DB.prepare("SELECT muted FROM members WHERE conversation_id=? AND user_id=?").get(conversationId,user.id)?.muted)):b.muted?1:0,
              b.notifications===undefined?Number(Boolean(DB.prepare("SELECT notifications FROM members WHERE conversation_id=? AND user_id=?").get(conversationId,user.id)?.notifications)):b.notifications?1:0,
              conversationId,user.id);
          DB.prepare("UPDATE conversations SET name=?,description=?,accent=?,wallpaper=?,expiry_seconds=? WHERE id=?")
            .run(conversation.type==="group"&&isOwner?name:conversation.name,description,accent,wallpaper,expiry,conversationId);
          io.to("conversation:"+conversationId).emit("conversation:updated",{conversationId});
          return json(res,200,{conversation:getConversation(conversationId,user.id)});
        }
        if(action==="members" && req.method==="POST") {
          if(DB.prepare("SELECT role FROM members WHERE conversation_id=? AND user_id=?").get(conversationId,user.id)?.role!=="owner")
            return json(res,403,{error:"Only group owners can invite people."});
          const b=await readBody(req,16*1024), target=DB.prepare("SELECT * FROM users WHERE username=? COLLATE NOCASE").get(String(b.username||"").replace(/^@/,""));
          if(!target) return json(res,404,{error:"We couldn't find that username."});
          addMember(conversationId,target.id,"member");
          DB.prepare("INSERT OR IGNORE INTO contacts(user_id,contact_id,created_at) VALUES(?,?,?)").run(user.id,target.id,now());
          DB.prepare("INSERT OR IGNORE INTO contacts(user_id,contact_id,created_at) VALUES(?,?,?)").run(target.id,user.id,now());
          io.to("user:"+target.id).emit("conversation:invited",{conversationId});
          return json(res,200,{conversation:getConversation(conversationId,user.id)});
        }
        if(action==="members" && req.method==="DELETE") {
          const role=DB.prepare("SELECT role FROM members WHERE conversation_id=? AND user_id=?").get(conversationId,user.id)?.role;
          const targetId=String(url.searchParams.get("userId")||"");
          if(role!=="owner" || !targetId || targetId===user.id) return json(res,403,{error:"Only an owner can remove another member."});
          DB.prepare("DELETE FROM members WHERE conversation_id=? AND user_id=?").run(conversationId,targetId);
          io.to("user:"+targetId).emit("conversation:removed",{conversationId});
          return json(res,200,{ok:true});
        }
        if(action==="leave" && req.method==="POST") {
          if(conversation.type!=="group") return json(res,400,{error:"Direct conversations cannot be left."});
          const role=DB.prepare("SELECT role FROM members WHERE conversation_id=? AND user_id=?").get(conversationId,user.id)?.role;
          const successor=DB.prepare("SELECT user_id FROM members WHERE conversation_id=? AND user_id<>? ORDER BY joined_at ASC LIMIT 1").get(conversationId,user.id);
          if(role==="owner" && successor) DB.prepare("UPDATE members SET role='owner' WHERE conversation_id=? AND user_id=?").run(conversationId,successor.user_id);
          const remaining=DB.prepare("SELECT COUNT(*) AS n FROM members WHERE conversation_id=? AND user_id<>?").get(conversationId,user.id).n;
          if(!remaining) DB.prepare("DELETE FROM conversations WHERE id=?").run(conversationId);
          else io.to("conversation:"+conversationId).emit("conversation:updated",{conversationId});
          DB.prepare("DELETE FROM members WHERE conversation_id=? AND user_id=?").run(conversationId,user.id);
          io.to("user:"+user.id).emit("conversation:removed",{conversationId});
          return json(res,200,{ok:true});
        }
      }
      if(pathname === "/api/messages" && req.method === "POST") {
        const b=await readBody(req), conversationId=String(b.conversationId||"");
        if(!mustMember(conversationId,user,res)) return;
        const content=String(b.content||"").slice(0,12000), kind=["text","voice","image","file","poll","event","memory"].includes(b.kind)?b.kind:"text";
        if(!content.trim() && !b.attachmentId && kind==="text") return json(res,400,{error:"Write a message first."});
        if(b.replyToId && !DB.prepare("SELECT 1 FROM messages WHERE id=? AND conversation_id=?").get(b.replyToId,conversationId))
          return json(res,400,{error:"The message you replied to is no longer available."});
        if(b.attachmentId && !DB.prepare("SELECT 1 FROM attachments WHERE id=? AND conversation_id=? AND uploaded_by=?").get(b.attachmentId,conversationId,user.id))
          return json(res,400,{error:"That attachment is not available."});
        const messageId=makeMessage({conversationId,senderId:user.id,content,kind,attachmentId:b.attachmentId||null,replyToId:b.replyToId||null});
        const message=getMessage(selectMessage.get(messageId),user.id);
        broadcastMessage(conversationId,user.id,message);
        return json(res,201,{message});
      }
      const messageMatch=pathname.match(/^\/api\/messages\/([^/]+)(?:\/(.*))?$/);
      if(messageMatch) {
        const messageId=messageMatch[1], action=messageMatch[2]||"", message=selectMessage.get(messageId);
        if(!message || !isMember(message.conversation_id,user.id)) return json(res,404,{error:"Message not found."});
        if(action==="" && req.method==="PATCH") {
          if(message.sender_id!==user.id) return json(res,403,{error:"You can only edit your own messages."});
          if(now()-message.created_at>15*60000) return json(res,403,{error:"Messages can be edited for 15 minutes after sending."});
          const b=await readBody(req,64*1024), content=String(b.content||"").trim().slice(0,12000);
          if(!content) return json(res,400,{error:"A message cannot be empty."});
          DB.prepare("UPDATE messages SET content=?,edited_at=? WHERE id=?").run(encryptText(content),now(),messageId);
          const updated=getMessage(selectMessage.get(messageId),user.id);
          io.to("conversation:"+message.conversation_id).emit("message:updated",{conversationId:message.conversation_id,message:updated});
          return json(res,200,{message:updated});
        }
        if(action==="" && req.method==="DELETE") {
          if(message.sender_id!==user.id) return json(res,403,{error:"You can only delete your own messages."});
          DB.prepare("DELETE FROM bookmarks WHERE message_id=?").run(messageId);
          DB.prepare("DELETE FROM conversation_pins WHERE message_id=?").run(messageId);
          DB.prepare("UPDATE messages SET deleted_at=?,content=?,attachment_id=NULL WHERE id=?").run(now(),encryptText("Message deleted"),messageId);
          const updated=getMessage(selectMessage.get(messageId),user.id);
          io.to("conversation:"+message.conversation_id).emit("message:updated",{conversationId:message.conversation_id,message:updated});
          return json(res,200,{ok:true});
        }
        if(action==="reactions" && req.method==="POST") {
          const b=await readBody(req,8*1024), emoji=String(b.emoji||"").slice(0,12);
          if(!emoji) return json(res,400,{error:"Choose a reaction."});
          DB.prepare("INSERT OR IGNORE INTO reactions(message_id,user_id,emoji,created_at) VALUES(?,?,?,?)").run(messageId,user.id,emoji,now());
          io.to("conversation:"+message.conversation_id).emit("reaction:updated",{conversationId:message.conversation_id,messageId});
          return json(res,200,{reactions:getReactions(messageId,user.id)});
        }
        if(action.startsWith("reactions/") && req.method==="DELETE") {
          const emoji=decodeURIComponent(action.slice("reactions/".length));
          DB.prepare("DELETE FROM reactions WHERE message_id=? AND user_id=? AND emoji=?").run(messageId,user.id,emoji);
          io.to("conversation:"+message.conversation_id).emit("reaction:updated",{conversationId:message.conversation_id,messageId});
          return json(res,200,{reactions:getReactions(messageId,user.id)});
        }
        if(action==="pin" && req.method==="POST") {
          DB.prepare("INSERT OR IGNORE INTO conversation_pins(conversation_id,message_id,pinned_by,created_at) VALUES(?,?,?,?)").run(message.conversation_id,messageId,user.id,now());
          io.to("conversation:"+message.conversation_id).emit("board:updated",{conversationId:message.conversation_id});
          io.to("conversation:"+message.conversation_id).emit("message:updated",{conversationId:message.conversation_id,messageId});
          return json(res,200,{pinned:true});
        }
        if(action==="pin" && req.method==="DELETE") {
          DB.prepare("DELETE FROM conversation_pins WHERE conversation_id=? AND message_id=?").run(message.conversation_id,messageId);
          io.to("conversation:"+message.conversation_id).emit("board:updated",{conversationId:message.conversation_id});
          io.to("conversation:"+message.conversation_id).emit("message:updated",{conversationId:message.conversation_id,messageId});
          return json(res,200,{pinned:false});
        }
        if(action==="forward" && req.method==="POST") {
          const b=await readBody(req,16*1024), targetId=String(b.conversationId||"");
          if(!mustMember(targetId,user,res)) return;
          let attachmentId=null;
          if(message.attachment_id) {
            const original=DB.prepare("SELECT * FROM attachments WHERE id=?").get(message.attachment_id);
            if(original) {
              const nextId=id(), diskName=nextId+".bin";
              fs.copyFileSync(path.join(UPLOADS,original.disk_name),path.join(UPLOADS,diskName));
              DB.prepare("INSERT INTO attachments(id,conversation_id,uploaded_by,filename,mime,size,disk_name,created_at) VALUES(?,?,?,?,?,?,?,?)")
                .run(nextId,targetId,user.id,original.filename,original.mime,original.size,diskName,now());
              attachmentId=nextId;
            }
          }
          const nextMessage=makeMessage({conversationId:targetId,senderId:user.id,content:decryptText(message.content),kind:message.kind,attachmentId});
          const forwarded=getMessage(selectMessage.get(nextMessage),user.id);
          io.to("conversation:"+targetId).emit("message:new",{conversationId:targetId,message:forwarded});
          return json(res,201,{message:forwarded});
        }
      }
      if(pathname === "/api/bookmarks" && req.method==="POST") {
        const b=await readBody(req,8*1024), message=selectMessage.get(String(b.messageId||""));
        if(!message || !isMember(message.conversation_id,user.id)) return json(res,404,{error:"Message not found."});
        DB.prepare("INSERT OR IGNORE INTO bookmarks(user_id,message_id,created_at) VALUES(?,?,?)").run(user.id,message.id,now());
        return json(res,200,{ok:true});
      }
      const bookmarkMatch=pathname.match(/^\/api\/bookmarks\/([^/]+)$/);
      if(bookmarkMatch && req.method==="DELETE") {
        DB.prepare("DELETE FROM bookmarks WHERE user_id=? AND message_id=?").run(user.id,bookmarkMatch[1]);
        return json(res,200,{ok:true});
      }
      if(pathname === "/api/attachments" && req.method==="POST") {
        const b=await readBody(req,13*1024*1024), conversationId=String(b.conversationId||"");
        if(!mustMember(conversationId,user,res)) return;
        const raw=String(b.data||"").replace(/^data:[^,]+,/,""), buffer=Buffer.from(raw,"base64");
        if(!buffer.length || buffer.length>9*1024*1024) return json(res,413,{error:"Files must be smaller than 9 MB."});
        const requestedMime=String(b.mime||"application/octet-stream").toLowerCase().slice(0,100);
        const allowedMimes=new Set(["image/jpeg","image/png","image/gif","image/webp","audio/webm","audio/ogg","audio/mpeg","audio/wav","audio/mp4","video/mp4","video/webm","video/quicktime","application/pdf","application/zip","application/msword","application/vnd.openxmlformats-officedocument.wordprocessingml.document","text/plain"]);
        const mime=allowedMimes.has(requestedMime.split(";")[0].trim())?requestedMime.split(";")[0].trim():"application/octet-stream";
        const filename=path.basename(String(b.filename||"shared-file").replace(/[\\/]/g,"_")).slice(0,120);
        const attachmentId=id(), diskName=attachmentId+".bin";
        fs.writeFileSync(path.join(UPLOADS,diskName),encryptBuffer(buffer),{mode:0o600,flag:"wx"});
        DB.prepare("INSERT INTO attachments(id,conversation_id,uploaded_by,filename,mime,size,disk_name,created_at) VALUES(?,?,?,?,?,?,?,?)")
          .run(attachmentId,conversationId,user.id,filename,mime,buffer.length,diskName,now());
        const kind=mime.startsWith("image/")?"image":mime.startsWith("audio/")?"voice":"file";
        const messageId=makeMessage({conversationId,senderId:user.id,content:filename,kind,attachmentId});
        const message=getMessage(selectMessage.get(messageId),user.id);
        broadcastMessage(conversationId,user.id,message);
        return json(res,201,{message});
      }
      const attachmentMatch=pathname.match(/^\/api\/attachments\/([^/]+)$/);
      if(attachmentMatch && req.method==="GET") {
        const a=DB.prepare("SELECT * FROM attachments WHERE id=?").get(attachmentMatch[1]);
        if(!a || !isMember(a.conversation_id,user.id)) return json(res,404,{error:"File not found."});
        let fileBuffer;
        try { fileBuffer=decryptBuffer(fs.readFileSync(path.join(UPLOADS,a.disk_name))); }
        catch { return json(res,500,{error:"This attachment could not be opened."}); }
        const inline=new Set(["image/jpeg","image/png","image/gif","image/webp","audio/webm","audio/ogg","audio/mpeg","audio/wav","audio/mp4"]).has(a.mime);
        res.writeHead(200,{"Content-Type":a.mime,"Content-Length":fileBuffer.length,"Content-Disposition":(inline?"inline":"attachment")+"; filename*=UTF-8''"+encodeURIComponent(a.filename),"X-Content-Type-Options":"nosniff","Cache-Control":"private, max-age=3600"});
        res.end(fileBuffer); return;
      }
      if(pathname === "/api/search" && req.method==="GET") {
        const q=String(url.searchParams.get("q")||"").trim().slice(0,100);
        if(q.length<2) return json(res,200,{messages:[]});
        const conversations=DB.prepare("SELECT conversation_id FROM members WHERE user_id=?").all(user.id).map((x)=>x.conversation_id);
        const results=[];
        for(const conversationId of conversations) {
          const rows=DB.prepare("SELECT * FROM messages WHERE conversation_id=? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 500").all(conversationId);
          for(const row of rows) {
            const content=decryptText(row.content);
            if(content.toLowerCase().includes(q.toLowerCase())) results.push({...getMessage(row,user.id),conversationName:getConversationName(conversationId,user.id)});
          }
        }
        return json(res,200,{messages:results.sort((a,b)=>b.createdAt-a.createdAt).slice(0,50)});
      }
      const noticeMatch=pathname.match(/^\/api\/noticeboard\/([^/]+)$/);
      if(noticeMatch && req.method==="DELETE") {
        const notice=DB.prepare("SELECT n.*,m.role FROM noticeboard n JOIN members m ON m.conversation_id=n.conversation_id AND m.user_id=? WHERE n.id=?").get(user.id,noticeMatch[1]);
        if(!notice) return json(res,404,{error:"Notice not found."});
        if(notice.created_by!==user.id&&notice.role!=="owner") return json(res,403,{error:"Only the author or group owner can remove this notice."});
        DB.prepare("DELETE FROM noticeboard WHERE id=?").run(noticeMatch[1]);
        io.to("conversation:"+notice.conversation_id).emit("board:updated",{conversationId:notice.conversation_id});
        return json(res,200,{ok:true});
      }
      const availabilityCreate=pathname.match(/^\/api\/events\/([^/]+)\/availability$/);
      if(availabilityCreate && req.method==="POST") {
        const event=DB.prepare("SELECT * FROM events WHERE id=?").get(availabilityCreate[1]);
        if(!event||!isMember(event.conversation_id,user.id)) return json(res,404,{error:"Event not found."});
        const role=DB.prepare("SELECT role FROM members WHERE conversation_id=? AND user_id=?").get(event.conversation_id,user.id)?.role;
        if(event.creator_id!==user.id&&role!=="owner") return json(res,403,{error:"Only the event creator or group owner can add time options."});
        const b=await readBody(req,24*1024), slots=Array.isArray(b.slots)?b.slots.slice(0,12):[];
        if(slots.length<2) return json(res,400,{error:"Add at least two possible times."});
        for(const slot of slots) {
          if(!slot.label||!Number.isFinite(Date.parse(slot.startsAt))) return json(res,400,{error:"Each option needs a label and valid start time."});
        }
        for(const slot of slots) DB.prepare("INSERT INTO availability_slots(id,event_id,label,starts_at,ends_at,created_by,created_at) VALUES(?,?,?,?,?,?,?)")
          .run(id(),event.id,String(slot.label).slice(0,80),new Date(slot.startsAt).toISOString(),slot.endsAt?new Date(slot.endsAt).toISOString():null,user.id,now());
        io.to("conversation:"+event.conversation_id).emit("event:updated",{conversationId:event.conversation_id});
        return json(res,201,{ok:true});
      }
      const availabilityVote=pathname.match(/^\/api\/availability\/([^/]+)\/vote$/);
      if(availabilityVote && req.method==="POST") {
        const slot=DB.prepare("SELECT s.*,e.conversation_id FROM availability_slots s JOIN events e ON e.id=s.event_id WHERE s.id=?").get(availabilityVote[1]);
        if(!slot||!isMember(slot.conversation_id,user.id)) return json(res,404,{error:"Availability option not found."});
        const b=await readBody(req,8*1024),response=String(b.response||"");
        if(!["yes","maybe","no"].includes(response)) return json(res,400,{error:"Choose yes, maybe, or no."});
        DB.prepare("INSERT INTO availability_votes(slot_id,user_id,response,updated_at) VALUES(?,?,?,?) ON CONFLICT(slot_id,user_id) DO UPDATE SET response=excluded.response,updated_at=excluded.updated_at").run(slot.id,user.id,response,now());
        io.to("conversation:"+slot.conversation_id).emit("event:updated",{conversationId:slot.conversation_id});
        return json(res,200,{ok:true});
      }
      const pollCreate=pathname.match(/^\/api\/conversations\/([^/]+)\/polls$/);
      if(pollCreate && req.method==="POST") {
        const conversationId=pollCreate[1]; if(!mustMember(conversationId,user,res)) return;
        const b=await readBody(req,32*1024), question=String(b.question||"").trim().slice(0,180), options=[...new Set((Array.isArray(b.options)?b.options:[]).map((x)=>String(x).trim().slice(0,90)).filter(Boolean))].slice(0,8);
        if(question.length<3 || options.length<2) return json(res,400,{error:"A poll needs a question and at least two options."});
        const pollId=id(), messageId=makeMessage({conversationId,senderId:user.id,content:question,kind:"poll"});
        DB.prepare("INSERT INTO polls(id,conversation_id,message_id,question,multiple,ends_at,created_at) VALUES(?,?,?,?,?,?,?)")
          .run(pollId,conversationId,messageId,question,b.multiple?1:0,b.endsAt||null,now());
        for(const label of options) DB.prepare("INSERT INTO poll_options(id,poll_id,label) VALUES(?,?,?)").run(id(),pollId,label);
        const message=getMessage(selectMessage.get(messageId),user.id);
        io.to("conversation:"+conversationId).emit("message:new",{conversationId,message});
        return json(res,201,{message});
      }
      const voteMatch=pathname.match(/^\/api\/polls\/([^/]+)\/vote$/);
      if(voteMatch && req.method==="POST") {
        const poll=DB.prepare("SELECT * FROM polls WHERE id=?").get(voteMatch[1]);
        if(!poll || !isMember(poll.conversation_id,user.id)) return json(res,404,{error:"Poll not found."});
        if(poll.ends_at && Date.parse(poll.ends_at)<now()) return json(res,400,{error:"This poll has closed."});
        const b=await readBody(req,8*1024), optionIds=[...new Set(Array.isArray(b.optionIds)?b.optionIds:[])].slice(0,8);
        const valid=optionIds.filter((oid)=>DB.prepare("SELECT 1 FROM poll_options WHERE id=? AND poll_id=?").get(oid,poll.id));
        if(!valid.length) return json(res,400,{error:"Choose at least one option."});
        if(!poll.multiple && valid.length>1) return json(res,400,{error:"Choose only one option."});
        DB.prepare("DELETE FROM poll_votes WHERE poll_id=? AND user_id=?").run(poll.id,user.id);
        for(const oid of valid) DB.prepare("INSERT INTO poll_votes(poll_id,option_id,user_id,created_at) VALUES(?,?,?,?)").run(poll.id,oid,user.id,now());
        io.to("conversation:"+poll.conversation_id).emit("poll:updated",{conversationId:poll.conversation_id,messageId:poll.message_id});
        return json(res,200,{poll:getPoll(poll.id,user.id)});
      }
      const eventCreate=pathname.match(/^\/api\/conversations\/([^/]+)\/events$/);
      if(eventCreate && req.method==="POST") {
        const conversationId=eventCreate[1]; if(!mustMember(conversationId,user,res)) return;
        const b=await readBody(req,32*1024), title=String(b.title||"").trim().slice(0,100), startsAt=String(b.startsAt||"");
        if(title.length<3 || !Number.isFinite(Date.parse(startsAt))) return json(res,400,{error:"Add an event name and a valid date."});
        const eventId=id();
        DB.prepare("INSERT INTO events(id,conversation_id,title,description,location,starts_at,creator_id,created_at) VALUES(?,?,?,?,?,?,?,?)")
          .run(eventId,conversationId,title,String(b.description||"").slice(0,300),String(b.location||"").slice(0,140),startsAt,user.id,now());
        const messageId=makeMessage({conversationId,senderId:user.id,content:"Created an event: "+title,kind:"event"});
        io.to("conversation:"+conversationId).emit("message:new",{conversationId,message:getMessage(selectMessage.get(messageId),user.id)});
        io.to("conversation:"+conversationId).emit("event:updated",{conversationId});
        return json(res,201,{eventId});
      }
      const eventResponse=pathname.match(/^\/api\/events\/([^/]+)\/response$/);
      if(eventResponse && req.method==="POST") {
        const event=DB.prepare("SELECT * FROM events WHERE id=?").get(eventResponse[1]);
        if(!event || !isMember(event.conversation_id,user.id)) return json(res,404,{error:"Event not found."});
        const b=await readBody(req,8*1024), response=String(b.response||"");
        if(!["yes","maybe","no"].includes(response)) return json(res,400,{error:"Choose a response."});
        DB.prepare("INSERT INTO event_responses(event_id,user_id,response) VALUES(?,?,?) ON CONFLICT(event_id,user_id) DO UPDATE SET response=excluded.response").run(event.id,user.id,response);
        io.to("conversation:"+event.conversation_id).emit("event:updated",{conversationId:event.conversation_id});
        return json(res,200,{ok:true});
      }
      const taskCreate=pathname.match(/^\/api\/conversations\/([^/]+)\/tasks$/);
      if(taskCreate && req.method==="POST") {
        const conversationId=taskCreate[1]; if(!mustMember(conversationId,user,res)) return;
        const b=await readBody(req,8*1024), title=String(b.title||"").trim().slice(0,140);
        if(!title) return json(res,400,{error:"Write a task first."});
        const taskId=id();
        DB.prepare("INSERT INTO space_tasks(id,conversation_id,title,created_by,created_at) VALUES(?,?,?,?,?)").run(taskId,conversationId,title,user.id,now());
        io.to("conversation:"+conversationId).emit("space:updated",{conversationId});
        return json(res,201,{id:taskId});
      }
      const taskMatch=pathname.match(/^\/api\/tasks\/([^/]+)$/);
      if(taskMatch && (req.method==="PATCH" || req.method==="DELETE")) {
        const task=DB.prepare("SELECT * FROM space_tasks WHERE id=?").get(taskMatch[1]);
        if(!task || !isMember(task.conversation_id,user.id)) return json(res,404,{error:"Task not found."});
        if(req.method==="DELETE") DB.prepare("DELETE FROM space_tasks WHERE id=?").run(task.id);
        else { const b=await readBody(req,8*1024); DB.prepare("UPDATE space_tasks SET done=? WHERE id=?").run(b.done?1:0,task.id); }
        io.to("conversation:"+task.conversation_id).emit("space:updated",{conversationId:task.conversation_id});
        return json(res,200,{ok:true});
      }
      const memoryCreate=pathname.match(/^\/api\/conversations\/([^/]+)\/memories$/);
      if(memoryCreate && req.method==="POST") {
        const conversationId=memoryCreate[1]; if(!mustMember(conversationId,user,res)) return;
        const b=await readBody(req,13*1024*1024), caption=String(b.caption||"").trim().slice(0,300);
        if(!caption) return json(res,400,{error:"Add a note to this memory."});
        let attachmentId=null;
        if(b.file?.data) {
          const raw=String(b.file.data).replace(/^data:[^,]+,/,""), buffer=Buffer.from(raw,"base64");
          if(!buffer.length || buffer.length>9*1024*1024) return json(res,413,{error:"Memory files must be smaller than 9 MB."});
          const mime=String(b.file.mime||"application/octet-stream").split(";")[0].trim().toLowerCase().slice(0,100);
          if(!mime.startsWith("image/") && !["application/pdf","text/plain"].includes(mime)) return json(res,415,{error:"Memory attachments support images, PDFs and text files."});
          const filename=path.basename(String(b.file.filename||"memory-file").replace(/[\\/]/g,"_")).slice(0,120);
          attachmentId=id();
          const diskName=attachmentId+".bin";
          fs.writeFileSync(path.join(UPLOADS,diskName),encryptBuffer(buffer),{mode:0o600,flag:"wx"});
          DB.prepare("INSERT INTO attachments(id,conversation_id,uploaded_by,filename,mime,size,disk_name,created_at) VALUES(?,?,?,?,?,?,?,?)")
            .run(attachmentId,conversationId,user.id,filename,mime,buffer.length,diskName,now());
        }
        const memoryId=id(), messageId=makeMessage({conversationId,senderId:user.id,content:"Saved a shared memory: "+caption,kind:"memory",attachmentId});
        DB.prepare("INSERT INTO memories(id,conversation_id,message_id,caption,attachment_id,created_by,created_at) VALUES(?,?,?,?,?,?,?)")
          .run(memoryId,conversationId,messageId,encryptText(caption),attachmentId,user.id,now());
        io.to("conversation:"+conversationId).emit("message:new",{conversationId,message:getMessage(selectMessage.get(messageId),user.id)});
        io.to("conversation:"+conversationId).emit("memory:updated",{conversationId});
        return json(res,201,{id:memoryId});
      }
      return json(res,404,{error:"That Morrow route does not exist."});
    }

    if(pathname === "/health") {
      try {
        DB.prepare("SELECT 1 AS healthy").get();
        return json(res,200,{ok:true,status:"operational",service:"morrow"});
      } catch {
        return json(res,503,{ok:false,status:"degraded",service:"morrow"});
      }
    }
    const user=sessionUser(req);
    const requested=pathname==="/"?"/index.html":pathname;
    const file=path.resolve(DIST,"."+requested);
    if(!file.startsWith(DIST+path.sep) && file!==path.join(DIST,"index.html")) return json(res,403,{error:"Forbidden."});
    let target=file;
    if(!fs.existsSync(target) || fs.statSync(target).isDirectory()) target=path.join(DIST,"index.html");
    if(!fs.existsSync(target)) return json(res,503,{error:"Morrow has not been built yet. Run npm run build."});
    const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".svg":"image/svg+xml",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp",".webmanifest":"application/manifest+json; charset=utf-8",".woff2":"font/woff2",".woff":"font/woff"}[path.extname(target)]||"application/octet-stream";
    res.writeHead(200,{"Content-Type":mime,"X-Content-Type-Options":"nosniff","Referrer-Policy":"strict-origin-when-cross-origin","Cache-Control":target.endsWith("index.html")?"no-cache":"public, max-age=31536000, immutable"});
    fs.createReadStream(target).pipe(res);
  } catch (error) {
    console.error("[morrow]", error);
    if (!res.headersSent) json(res,error.status||500,{error:error.status?error.message:"Something went wrong. Please try again."});
    else res.end();
  }
});

const io = new SocketServer(server, { serveClient:false, maxHttpBufferSize: 1e6, cors:{origin:true,credentials:true,methods:["GET","POST"]} });
io.use((socket,next) => {
  const cookies=Object.fromEntries((socket.handshake.headers.cookie||"").split(";").map((p)=>{const i=p.indexOf("=");return i<0?["",""]:[p.slice(0,i).trim(),decodeURIComponent(p.slice(i+1).trim())];}));
  const token=cookies.morrow_session;
  const row=token?DB.prepare("SELECT user_id,expires_at FROM sessions WHERE token_hash=?").get(hash(token)):null;
  if(!row || row.expires_at<now()) return next(new Error("Authentication required"));
  socket.data.user=selectUser.get(row.user_id);
  next();
});
function broadcastPresence(userId, online) {
  // The people directory is shared across all registered accounts, so presence
  // must not depend on a separate contact relationship.
  const targets=DB.prepare("SELECT id AS user_id FROM users WHERE id<>?").all(userId);
  for(const target of targets) io.to("user:"+target.user_id).emit("presence:update",{userId,online});
}

// ---- Voice and video calling (WebRTC signalling over Socket.IO) ----
// 1:1 direct-conversation calls. Media flows peer-to-peer; this server only
// relays offers, answers and ICE candidates, tracks call state, and writes a
// small "call" message into the conversation when a call ends.
const CALL_RING_TIMEOUT = 45000;   // unanswered calls end after 45 seconds
const CALL_GRACE_MS = 20000;        // socket grace period before a dropped user ends an active call
const activeCalls = new Map();      // callId -> call record
const userCalls = new Map();        // userId -> callId (busy detection)
function logCall(conversationId, senderId, info, quiet) {
  const messageId = makeMessage({ conversationId, senderId, content: JSON.stringify(info), kind: "call" });
  const message = getMessage(selectMessage.get(messageId), senderId);
  io.to("conversation:"+conversationId).emit("message:new",{conversationId,message});
  if (quiet) return;
  for (const member of DB.prepare("SELECT user_id FROM members WHERE conversation_id=? AND user_id<>?").all(conversationId, senderId)) {
    const settings = DB.prepare("SELECT muted,notifications FROM members WHERE conversation_id=? AND user_id=?").get(conversationId, member.user_id);
    const conversationName = getConversationName(conversationId, member.user_id);
    io.to("user:"+member.user_id).emit("notification:new",{conversationId,conversationName,message});
    if (!settings?.muted && settings?.notifications!==0)
      pushToUser(member.user_id,{ title: conversationName, body: info.status==="missed" ? "Missed " + (info.type==="video"?"video":"voice") + " call" : "Call ended · " + Math.floor(info.duration/60) + ":" + String(info.duration%60).padStart(2,"0"), url:"/", tag:"call-"+messageId });
  }
}
function finishCall(call, status, endedBy) {
  if (call.closed) return;
  call.closed = true;
  activeCalls.delete(call.id);
  if (userCalls.get(call.callerId)===call.id) userCalls.delete(call.callerId);
  if (userCalls.get(call.calleeId)===call.id) userCalls.delete(call.calleeId);
  const duration = call.answeredAt ? Math.max(1, Math.round((now()-call.answeredAt)/1000)) : 0;
  logCall(call.conversationId, endedBy || call.callerId, { type: call.video ? "video" : "voice", status, duration }, status==="answered");
}
function callEndedFor(call, userId) { return userId===call.callerId ? call.calleeId : call.callerId; }
setInterval(() => {
  try {
    const current = now();
    for (const call of [...activeCalls.values()]) {
      if (call.state==="ringing" && current-call.createdAt>CALL_RING_TIMEOUT+10000) {
        finishCall(call,"missed",call.callerId);
        io.to("user:"+call.callerId).emit("call:expired",{callId:call.id});
        io.to("user:"+call.calleeId).emit("call:canceled",{callId:call.id});
      } else if (call.answeredAt && current-call.answeredAt>6*3600000) {
        finishCall(call,"answered",call.callerId);
        io.to("user:"+call.callerId).emit("call:ended",{callId:call.id,reason:"expired"});
        io.to("user:"+call.calleeId).emit("call:ended",{callId:call.id,reason:"expired"});
      }
    }
  } catch (error) { console.error("[morrow callsweep]",error); }
}, 10000).unref();
io.on("connection",(socket) => {
  const user=socket.data.user;
  const count=(onlineCounts.get(user.id)||0)+1;
  onlineCounts.set(user.id,count);
  socket.join("user:"+user.id);
  for(const row of DB.prepare("SELECT conversation_id FROM members WHERE user_id=?").all(user.id)) socket.join("conversation:"+row.conversation_id);
  if(count===1) broadcastPresence(user.id,true);
  socket.on("conversation:join",(conversationId)=>{if(typeof conversationId==="string"&&isMember(conversationId,user.id))socket.join("conversation:"+conversationId);});
  socket.on("typing",(conversationId)=>{
    if(typeof conversationId!=="string"||!isMember(conversationId,user.id))return;
    const key=socket.id+":"+conversationId;
    clearTimeout(typingTimers.get(key));
    socket.to("conversation:"+conversationId).emit("typing:update",{conversationId,userId:user.id,name:user.name,typing:true});
    const timer=setTimeout(()=>{
      socket.to("conversation:"+conversationId).emit("typing:update",{conversationId,userId:user.id,name:user.name,typing:false});
      typingTimers.delete(key);
    },1700);
    typingTimers.set(key,timer);
  });
  // ---- call signalling ----
  socket.on("call:offer",(payload,ack)=>{
    const respond=typeof ack==="function"?ack:()=>{};
    try {
      if(!payload || typeof payload!=="object" || !payload.sdp || typeof payload.sdp!=="object") throw new Error("That call request was not valid.");
      const callId=String(payload.callId||"")||id();
      const conversationId=String(payload.conversationId||"");
      const calleeId=String(payload.calleeId||"");
      const video=Boolean(payload.video);
      const conversation=DB.prepare("SELECT * FROM conversations WHERE id=?").get(conversationId);
      if(!conversation || conversation.type!=="direct" || !isMember(conversationId,user.id) || !isMember(conversationId,calleeId) || calleeId===user.id)
        throw new Error("Calls are available in direct conversations with both people as members.");
      const myCallId=userCalls.get(user.id);
      if(myCallId && activeCalls.has(myCallId)) return respond({ok:false,error:"You are already on a call."});
      if((onlineCounts.get(calleeId)||0)===0) {
        const callee=selectUser.get(calleeId);
        return respond({ok:false,error:(callee?callee.name:"They")+" is not online right now."});
      }
      const theirCallId=userCalls.get(calleeId);
      if(theirCallId && activeCalls.has(theirCallId)) {
        io.to("user:"+user.id).emit("call:busy",{callId:theirCallId,from:calleeId});
        return respond({ok:false,error:"They are on another call right now."});
      }
      const call={ id:callId, conversationId, callerId:user.id, calleeId, video, state:"ringing", createdAt:now(), answeredAt:null, closed:false };
      activeCalls.set(callId,call);
      userCalls.set(user.id,callId);
      userCalls.set(calleeId,callId);
      io.to("user:"+calleeId).emit("call:incoming",{
        callId, conversationId, video, createdAt:call.createdAt,
        caller:safeUser(user), conversationName:getConversationName(conversationId,calleeId),
        offer:payload.sdp
      });
      respond({ok:true,callId});
    } catch(error) { respond({ok:false,error:error.message}); }
  });
  socket.on("call:answer",(payload,ack)=>{
    const respond=typeof ack==="function"?ack:()=>{};
    try {
      if(!payload || typeof payload!=="object" || !payload.sdp || typeof payload.sdp!=="object") throw new Error("That answer was not valid.");
      const call=activeCalls.get(String(payload.callId||""));
      if(!call || call.calleeId!==user.id) throw new Error("This call is no longer available.");
      if(call.state!=="ringing") throw new Error("This call was already handled.");
      call.state="active";
      call.answeredAt=now();
      io.to("user:"+call.callerId).emit("call:answered",{callId:call.id,sdp:payload.sdp});
      socket.to("user:"+call.calleeId).emit("call:taken",{callId:call.id});
      respond({ok:true});
    } catch(error) { respond({ok:false,error:error.message}); }
  });
  socket.on("call:decline",(payload)=>{
    const call=activeCalls.get(String(payload?.callId||""));
    if(!call || call.calleeId!==user.id) return;
    const reason=String(payload?.reason||"user");
    finishCall(call, reason==="busy"?"busy":reason==="error"?"missed":"declined", user.id);
    io.to("user:"+call.callerId).emit("call:declined",{callId:call.id,reason});
    socket.to("user:"+call.calleeId).emit("call:taken",{callId:call.id});
  });
  socket.on("call:cancel",(payload)=>{
    const call=activeCalls.get(String(payload?.callId||""));
    if(!call || call.callerId!==user.id) return;
    finishCall(call,"missed",user.id);
    io.to("user:"+call.calleeId).emit("call:canceled",{callId:call.id});
    socket.to("user:"+call.callerId).emit("call:taken",{callId:call.id});
  });
  socket.on("call:hangup",(payload)=>{
    const call=activeCalls.get(String(payload?.callId||""));
    if(!call || (call.callerId!==user.id && call.calleeId!==user.id)) return;
    const other=callEndedFor(call,user.id);
    if(call.state!=="active" && user.id===call.callerId) {
      finishCall(call,"missed",user.id);
      io.to("user:"+other).emit("call:canceled",{callId:call.id});
      socket.to("user:"+user.id).emit("call:taken",{callId:call.id});
    } else {
      finishCall(call, call.answeredAt?"answered":"declined", user.id);
      io.to("user:"+other).emit("call:ended",{callId:call.id,reason:"hangup"});
      socket.to("user:"+user.id).emit("call:taken",{callId:call.id});
    }
  });
  socket.on("call:ice",(payload)=>{
    if(!payload || typeof payload!=="object" || !payload.candidate || typeof payload.candidate!=="object") return;
    const call=activeCalls.get(String(payload.callId||""));
    if(!call || (call.callerId!==user.id && call.calleeId!==user.id)) return;
    io.to("user:"+callEndedFor(call,user.id)).emit("call:ice",{callId:call.id,candidate:payload.candidate});
  });
  socket.on("call:renegotiate",(payload)=>{
    if(!payload || typeof payload!=="object" || !payload.sdp || typeof payload.sdp!=="object") return;
    const call=activeCalls.get(String(payload.callId||""));
    if(!call || (call.callerId!==user.id && call.calleeId!==user.id) || call.state!=="active") return;
    io.to("user:"+callEndedFor(call,user.id)).emit("call:renegotiate",{callId:call.id,sdp:payload.sdp});
  });
  socket.on("call:renegotiate-answer",(payload)=>{
    if(!payload || typeof payload!=="object" || !payload.sdp || typeof payload.sdp!=="object") return;
    const call=activeCalls.get(String(payload.callId||""));
    if(!call || (call.callerId!==user.id && call.calleeId!==user.id) || call.state!=="active") return;
    io.to("user:"+callEndedFor(call,user.id)).emit("call:renegotiate-answer",{callId:call.id,sdp:payload.sdp});
  });
  socket.on("disconnect",()=>{
    for(const [key,timer] of typingTimers) {
      if(key.startsWith(socket.id+":")) {
        clearTimeout(timer);
        const conversationId=key.slice(socket.id.length+1);
        socket.to("conversation:"+conversationId).emit("typing:update",{conversationId,userId:user.id,name:user.name,typing:false});
        typingTimers.delete(key);
      }
    }
    const next=Math.max(0,(onlineCounts.get(user.id)||1)-1);
    if(next) onlineCounts.set(user.id,next);
    else {
      onlineCounts.delete(user.id);
      broadcastPresence(user.id,false);
      // Calls survive brief reconnects (signalling only; media keeps flowing).
      // If the user stays offline past the grace period, close their call and
      // let the other side know.
      setTimeout(()=>{
        try {
          if((onlineCounts.get(user.id)||0)>0) return;
          const callId=userCalls.get(user.id);
          const call=callId?activeCalls.get(callId):null;
          if(!call) return;
          const other=callEndedFor(call,user.id);
          if(call.state!=="active") {
            finishCall(call,"missed",call.callerId);
            io.to("user:"+other).emit(user.id===call.callerId?"call:canceled":"call:ended",{callId:call.id,reason:"unavailable"});
          } else {
            finishCall(call,"answered",user.id);
            io.to("user:"+other).emit("call:ended",{callId:call.id,reason:"unavailable"});
          }
        } catch(error) { console.error("[morrow calldisconnect]",error); }
      },CALL_GRACE_MS);
    }
  });
});
setInterval(() => {
  try {
    const current=now();
    DB.prepare("DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at<=?").run(current);
    DB.prepare("DELETE FROM sessions WHERE expires_at<?").run(current);
    DB.prepare("DELETE FROM daily_notes WHERE expires_at<=?").run(current);
    const due=DB.prepare("SELECT * FROM scheduled_messages WHERE status='pending' AND send_at<=? ORDER BY send_at LIMIT 50").all(current);
    for(const job of due) {
      if(!isMember(job.conversation_id,job.user_id)) { DB.prepare("UPDATE scheduled_messages SET status='cancelled' WHERE id=?").run(job.id); continue; }
      const messageId=makeMessage({conversationId:job.conversation_id,senderId:job.user_id,content:decryptText(job.content)});
      DB.prepare("UPDATE scheduled_messages SET status='sent',sent_at=? WHERE id=?").run(current,job.id);
      broadcastMessage(job.conversation_id,job.user_id,getMessage(selectMessage.get(messageId),job.user_id));
      io.to("user:"+job.user_id).emit("scheduled:sent",{id:job.id,conversationId:job.conversation_id});
    }
    const dueReminders=DB.prepare("SELECT * FROM reminders WHERE fired_at IS NULL AND remind_at<=? ORDER BY remind_at LIMIT 100").all(current);
    for(const reminder of dueReminders) {
      DB.prepare("UPDATE reminders SET fired_at=? WHERE id=?").run(current,reminder.id);
      const message=selectMessage.get(reminder.message_id);
      const payload={id:reminder.id,conversationId:reminder.conversation_id,content:message?decryptText(message.content):"",note:decryptText(reminder.note),url:"/"};
      io.to("user:"+reminder.user_id).emit("reminder:due",payload);
      pushToUser(reminder.user_id,{title:"Morrow reminder",body:payload.note||payload.content||"A message you saved is ready to revisit.",url:"/",tag:"reminder-"+reminder.id});
    }
  }
  catch(error) { console.error("[morrow cleanup]",error); }
},60000).unref();

const HOST=process.env.MORROW_HOST||"127.0.0.1";
const PORT=Number(process.env.PORT||5188);
server.listen(PORT,HOST,()=>console.log("Morrow server listening at http://"+HOST+":"+PORT));
