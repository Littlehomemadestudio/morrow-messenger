from pathlib import Path

p = Path("/home/radin/Projects/NordicMessenger/server/index.js")
s = p.read_text()

def rep(old, new, label):
    global s
    n = s.count(old)
    if n != 1:
        raise SystemExit(f"{label}: expected exactly one match, got {n}")
    s = s.replace(old, new, 1)
    print("patched", label)

rep(
'import { fileURLToPath } from "node:url";\nimport { DatabaseSync } from "node:sqlite";',
'import { fileURLToPath } from "node:url";\nimport { createRequire } from "node:module";\nimport { DatabaseSync } from "node:sqlite";',
"runtime imports"
)
rep(
'const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");\nconst DATA = path.join(ROOT, "data");',
'const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");\nconst runtimeRequire = createRequire(path.join(ROOT, ".runtime", "entry.cjs"));\nconst webPush = runtimeRequire("web-push");\nconst QRCode = runtimeRequire("qrcode");\nconst DATA = path.join(ROOT, "data");',
"runtime packages"
)
rep(
'  created_at INTEGER NOT NULL\n);\nCREATE TABLE IF NOT EXISTS sessions (',
'  created_at INTEGER NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0, avatar_id TEXT\n);\nCREATE TABLE IF NOT EXISTS sessions (',
"user admin and avatar columns"
)
rep(
'  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  expires_at INTEGER NOT NULL\n);',
'  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,\n  expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL DEFAULT 0,\n  last_seen_at INTEGER NOT NULL DEFAULT 0, user_agent TEXT NOT NULL DEFAULT \'Unknown device\'\n);',
"session metadata"
)
old = 'CREATE TABLE IF NOT EXISTS memories (\n  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,\n  message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,\n  caption TEXT NOT NULL DEFAULT \'\', attachment_id TEXT REFERENCES attachments(id),\n  created_by TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL\n);\n' + chr(96) + ';'
new = '''CREATE TABLE IF NOT EXISTS memories (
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
  pinned INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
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
''' + chr(96) + ';'
rep(old,new,"new feature tables")
rep(
'DB.exec(schema);\nDB.prepare("DELETE FROM contacts WHERE user_id=contact_id").run();',
'''DB.exec(schema);
function ensureColumn(table, column, definition) {
  const columns = DB.prepare("PRAGMA table_info(" + table + ")").all();
  if (!columns.some((entry) => entry.name === column)) DB.exec("ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition);
}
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
webPush.setVapidDetails("mailto:morrow@localhost", vapidKeys.publicKey, vapidKeys.privateKey);''',
"database migrations and web-push"
)
rep(
'const safeUser = (u) => u && ({ id: u.id, username: u.username, email: u.email, name: u.name, status: u.status, bio: u.bio });',
'const safeUser = (u) => u && ({ id: u.id, username: u.username, email: u.email, name: u.name, status: u.status, bio: u.bio, isAdmin: Boolean(u.is_admin), avatarUrl: u.avatar_id ? "/api/avatars/" + u.id : null });',
"public safe user"
)
rep(
'  return selectUser.get(row.user_id) || null;\n}\nfunction createSession(user, res) {\n  const token = randomToken();\n  DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").run(hash(token), user.id, now() + 30 * 86400000);\n  setCookie(res, token);\n}',
'''  DB.prepare("UPDATE sessions SET last_seen_at=? WHERE token_hash=?").run(now(), hash(token));
  return selectUser.get(row.user_id) || null;
}
function createSession(user, res, req) {
  const token = randomToken();
  const agent = String(req?.headers?.["user-agent"] || "Unknown device").slice(0, 240);
  DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at,created_at,last_seen_at,user_agent) VALUES(?,?,?,?,?,?)")
    .run(hash(token), user.id, now() + 30 * 86400000, now(), now(), agent);
  setCookie(res, token);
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
}''',
"session creation and push helper"
)
rep(
'        const user=selectUser.get(userId); createSession(user,res);',
'        if (DB.prepare("SELECT COUNT(*) AS n FROM users WHERE is_admin=1").get().n === 0) DB.prepare("UPDATE users SET is_admin=1 WHERE id=?").run(userId);\n        const user=selectUser.get(userId); createSession(user,res,req);',
"register session"
)
rep(
'        createSession(user,res);\n        return json(res,200,{user:safeUser(user)});',
'        createSession(user,res,req);\n        return json(res,200,{user:safeUser(user)});',
"login session"
)
rep(
'  return { user:safeUser(user), conversations, contacts, saved, events, tasks, memories };',
'''  const scheduled = DB.prepare("SELECT s.*,c.name AS group_name FROM scheduled_messages s JOIN conversations c ON c.id=s.conversation_id WHERE s.user_id=? AND s.status='pending' ORDER BY s.send_at ASC LIMIT 100").all(user.id).map((x) => ({ id:x.id, conversationId:x.conversation_id, conversationName:getConversationName(x.conversation_id,user.id), content:decryptText(x.content), sendAt:x.send_at, createdAt:x.created_at }));
  const reminders = DB.prepare("SELECT r.*,m.content FROM reminders r JOIN messages m ON m.id=r.message_id WHERE r.user_id=? AND r.fired_at IS NULL ORDER BY r.remind_at ASC LIMIT 100").all(user.id).map((x) => ({ id:x.id, messageId:x.message_id, conversationId:x.conversation_id, conversationName:getConversationName(x.conversation_id,user.id), content:decryptText(x.content), note:decryptText(x.note), remindAt:x.remind_at, createdAt:x.created_at }));
  const dailyNotes = DB.prepare("SELECT n.id,n.user_id,n.created_at,n.expires_at,u.name,u.username,u.avatar_id,n.content FROM daily_notes n JOIN users u ON u.id=n.user_id WHERE (n.user_id=? OR EXISTS(SELECT 1 FROM contacts c WHERE c.user_id=? AND c.contact_id=n.user_id)) AND n.expires_at>? ORDER BY n.created_at DESC LIMIT 50").all(user.id,user.id,now()).map((x) => ({ id:x.id, userId:x.user_id, name:x.name, username:x.username, avatarUrl:x.avatar_id?"/api/avatars/"+x.user_id:null, content:decryptText(x.content), createdAt:x.created_at, expiresAt:x.expires_at, mine:x.user_id===user.id }));
  const sessions = DB.prepare("SELECT token_hash,created_at,last_seen_at,user_agent FROM sessions WHERE user_id=? AND expires_at>? ORDER BY last_seen_at DESC").all(user.id,now()).map((x) => ({ id:x.token_hash, createdAt:x.created_at, lastSeenAt:x.last_seen_at, userAgent:x.user_agent }));
  return { user:safeUser(selectUser.get(user.id)), conversations, contacts, saved, events, tasks, memories, scheduled, reminders, dailyNotes, sessions };''',
"bootstrap extras"
)
p.write_text(s)
print("server schema patch written", len(s), "chars")
