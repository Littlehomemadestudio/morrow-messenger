from pathlib import Path
p=Path("/home/radin/Projects/NordicMessenger/server/index.js")
s=p.read_text()
def rep(old,new,label):
    global s
    n=s.count(old)
    if n!=1: raise SystemExit(f"{label}: expected 1 match, got {n}")
    s=s.replace(old,new,1)
    print("patched",label)

rep(
'    if (pathname.startsWith("/api/")) {\n      if (pathname === "/api/session" && req.method === "GET") {',
'''    if (pathname.startsWith("/api/")) {
      const publicProfileMatch=pathname.match(/^\\/api\\/public-profile\\/([a-z0-9_]{3,24})$/i);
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
      if (pathname === "/api/session" && req.method === "GET") {''',
"public profile routes"
)
rep(
'      const user=requireUser(req,res);\n      if(!user) return;\n      if(pathname === "/api/bootstrap" && req.method === "GET") return json(res,200,bootstrap(user));',
'''      const user=requireUser(req,res);
      if(!user) return;
      if(pathname === "/api/bootstrap" && req.method === "GET") return json(res,200,bootstrap(user));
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
      const avatarMatch=pathname.match(/^\\/api\\/avatars\\/([^/]+)$/);
      if(avatarMatch && req.method==="GET") {
        const targetId=avatarMatch[1];
        const allowed=targetId===user.id||Boolean(DB.prepare("SELECT 1 FROM contacts WHERE user_id=? AND contact_id=?").get(user.id,targetId))||Boolean(DB.prepare("SELECT 1 FROM members a JOIN members b ON a.conversation_id=b.conversation_id WHERE a.user_id=? AND b.user_id=?").get(user.id,targetId));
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
      const scheduledMatch=pathname.match(/^\\/api\\/scheduled\\/([^/]+)$/);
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
      const reminderMatch=pathname.match(/^\\/api\\/reminders\\/([^/]+)$/);
      if(reminderMatch && req.method==="DELETE") {
        const result=DB.prepare("DELETE FROM reminders WHERE id=? AND user_id=?").run(reminderMatch[1],user.id);
        return json(res,result.changes?200:404,{ok:Boolean(result.changes)});
      }
      if(pathname==="/api/sessions" && req.method==="GET") {
        const current=hash(cookieValue(req,"morrow_session")||"");
        const sessions=DB.prepare("SELECT token_hash,created_at,last_seen_at,user_agent FROM sessions WHERE user_id=? AND expires_at>? ORDER BY last_seen_at DESC").all(user.id,now()).map(x=>({id:x.token_hash,current:x.token_hash===current,createdAt:x.created_at,lastSeenAt:x.last_seen_at,userAgent:x.user_agent}));
        return json(res,200,{sessions});
      }
      const sessionMatch=pathname.match(/^\\/api\\/sessions\\/([a-f0-9]{64})$/);
      if(sessionMatch && req.method==="DELETE") {
        const result=DB.prepare("DELETE FROM sessions WHERE token_hash=? AND user_id=?").run(sessionMatch[1],user.id);
        return json(res,result.changes?200:404,{ok:Boolean(result.changes)});
      }
      if(pathname==="/api/export" && req.method==="GET") {
        const payload=bootstrap(user);
        payload.exportedAt=new Date().toISOString();
        payload.conversations=payload.conversations.map(c=>({...c,messages:c.messages.map(m=>({...m,attachment:m.attachment?{name:m.attachment.name,mime:m.attachment.mime,size:m.attachment.size}:null}))}));
        res.writeHead(200,{"Content-Type":"application/json; charset=utf-8","Content-Disposition":"attachment; filename=\\\"morrow-export.json\\\"","Cache-Control":"no-store"});
        res.end(JSON.stringify(payload,null,2)); return;
      }
      if(pathname==="/api/admin/backup" && req.method==="POST") {
        if(!user.is_admin) return json(res,403,{error:"Database backups are available to the installation administrator."});
        const name="morrow-"+new Date().toISOString().replace(/[:.]/g,"-")+".sqlite";
        const backupPath=path.join(DATA,"backups",name).replace(/'/g,"''");
        DB.exec("VACUUM INTO '"+backupPath+"'");
        return json(res,201,{name,path:"/api/admin/backup/"+name});
      }
      const backupMatch=pathname.match(/^\\/api\\/admin\\/backup\\/([a-zA-Z0-9._-]+)$/);
      if(backupMatch && req.method==="GET") {
        if(!user.is_admin) return json(res,403,{error:"Administrator access required."});
        const file=path.join(DATA,"backups",path.basename(backupMatch[1]));
        if(!fs.existsSync(file)) return json(res,404,{error:"Backup not found."});
        res.writeHead(200,{"Content-Type":"application/vnd.sqlite3","Content-Disposition":"attachment; filename=\\\""+path.basename(file)+"\\\"","Content-Length":fs.statSync(file).size,"Cache-Control":"no-store"});
        fs.createReadStream(file).pipe(res);return;
      }''',
"core authenticated endpoints"
)
rep(
'        if(action==="read" && req.method==="POST") {',
'''        if(action==="board" && req.method==="GET") {
          const notices=DB.prepare("SELECT n.*,u.name AS creator FROM noticeboard n JOIN users u ON u.id=n.created_by WHERE n.conversation_id=? ORDER BY n.pinned DESC,n.updated_at DESC").all(conversationId).map(n=>({id:n.id,title:decryptText(n.title),content:decryptText(n.content),creator:n.creator,createdAt:n.created_at,updatedAt:n.updated_at,pinned:Boolean(n.pinned),messageId:n.message_id}));
          const pinnedMessages=DB.prepare("SELECT m.*,u.name AS sender_name FROM messages m JOIN users u ON u.id=m.sender_id JOIN bookmarks b ON b.message_id=m.id AND b.user_id=? WHERE m.conversation_id=? ORDER BY b.created_at DESC LIMIT 30").all(user.id,conversationId).map(m=>getMessage(m,user.id));
          return json(res,200,{notices,pinnedMessages});
        }
        if(action==="board" && req.method==="POST") {
          const b=await readBody(req,24*1024),title=String(b.title||"").trim().slice(0,100),content=String(b.content||"").trim().slice(0,2000);
          if(title.length<2||content.length<2) return json(res,400,{error:"Add a title and a little detail."});
          const noticeId=id(),created=now();
          DB.prepare("INSERT INTO noticeboard(id,conversation_id,created_by,title,content,pinned,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?)").run(noticeId,conversationId,user.id,encryptText(title),encryptText(content),created,created);
          io.to("conversation:"+conversationId).emit("board:updated",{conversationId});
          return json(res,201,{id:noticeId});
        }
        if(action==="read" && req.method==="POST") {''',
"noticeboard routes"
)
rep(
'      const pollCreate=pathname.match(/^\\/api\\/conversations\\/([^/]+)\\/polls$/);',
'''      const noticeMatch=pathname.match(/^\\/api\\/noticeboard\\/([^/]+)$/);
      if(noticeMatch && req.method==="DELETE") {
        const notice=DB.prepare("SELECT n.*,m.role FROM noticeboard n JOIN members m ON m.conversation_id=n.conversation_id AND m.user_id=? WHERE n.id=?").get(user.id,noticeMatch[1]);
        if(!notice) return json(res,404,{error:"Notice not found."});
        if(notice.created_by!==user.id&&notice.role!=="owner") return json(res,403,{error:"Only the author or group owner can remove this notice."});
        DB.prepare("DELETE FROM noticeboard WHERE id=?").run(noticeMatch[1]);
        io.to("conversation:"+notice.conversation_id).emit("board:updated",{conversationId:notice.conversation_id});
        return json(res,200,{ok:true});
      }
      const availabilityCreate=pathname.match(/^\\/api\\/events\\/([^/]+)\\/availability$/);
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
      const availabilityVote=pathname.match(/^\\/api\\/availability\\/([^/]+)\\/vote$/);
      if(availabilityVote && req.method==="POST") {
        const slot=DB.prepare("SELECT s.*,e.conversation_id FROM availability_slots s JOIN events e ON e.id=s.event_id WHERE s.id=?").get(availabilityVote[1]);
        if(!slot||!isMember(slot.conversation_id,user.id)) return json(res,404,{error:"Availability option not found."});
        const b=await readBody(req,8*1024),response=String(b.response||"");
        if(!["yes","maybe","no"].includes(response)) return json(res,400,{error:"Choose yes, maybe, or no."});
        DB.prepare("INSERT INTO availability_votes(slot_id,user_id,response,updated_at) VALUES(?,?,?,?) ON CONFLICT(slot_id,user_id) DO UPDATE SET response=excluded.response,updated_at=excluded.updated_at").run(slot.id,user.id,response,now());
        io.to("conversation:"+slot.conversation_id).emit("event:updated",{conversationId:slot.conversation_id});
        return json(res,200,{ok:true});
      }
      const pollCreate=pathname.match(/^\\/api\\/conversations\\/([^/]+)\\/polls$/);''',
"availability and notice deletion"
)
rep(
'  const events = DB.prepare("SELECT e.*,u.name AS creator FROM events e JOIN members m ON m.conversation_id=e.conversation_id JOIN users u ON u.id=e.creator_id WHERE m.user_id=? ORDER BY e.starts_at ASC LIMIT 100").all(user.id).map((e) => ({\n    id:e.id, conversationId:e.conversation_id, title:e.title, description:e.description, location:e.location, startsAt:e.starts_at,\n    creator:e.creator, responses:DB.prepare("SELECT response,COUNT(*) AS n FROM event_responses WHERE event_id=? GROUP BY response").all(e.id),\n    myResponse:DB.prepare("SELECT response FROM event_responses WHERE event_id=? AND user_id=?").get(e.id,user.id)?.response || null\n  }));',
'''  const events = DB.prepare("SELECT e.*,u.name AS creator FROM events e JOIN members m ON m.conversation_id=e.conversation_id JOIN users u ON u.id=e.creator_id WHERE m.user_id=? ORDER BY e.starts_at ASC LIMIT 100").all(user.id).map((e) => ({
    id:e.id, conversationId:e.conversation_id, title:e.title, description:e.description, location:e.location, startsAt:e.starts_at,
    creator:e.creator, responses:DB.prepare("SELECT response,COUNT(*) AS n FROM event_responses WHERE event_id=? GROUP BY response").all(e.id),
    myResponse:DB.prepare("SELECT response FROM event_responses WHERE event_id=? AND user_id=?").get(e.id,user.id)?.response || null,
    availability:DB.prepare("SELECT s.*,COUNT(CASE WHEN v.response='yes' THEN 1 END) AS yes_count,COUNT(CASE WHEN v.response='maybe' THEN 1 END) AS maybe_count,MAX(CASE WHEN v.user_id=? THEN v.response END) AS my_response FROM availability_slots s LEFT JOIN availability_votes v ON v.slot_id=s.id WHERE s.event_id=? GROUP BY s.id ORDER BY s.starts_at").all(user.id,e.id)
  }));''',
"availability in bootstrap"
)
rep(
'        const message=getMessage(selectMessage.get(messageId),user.id);\n        io.to("conversation:"+conversationId).emit("message:new",{conversationId,message});\n        const members=DB.prepare("SELECT user_id FROM members WHERE conversation_id=? AND user_id<>?").all(conversationId,user.id);\n        for(const m of members) io.to("user:"+m.user_id).emit("notification:new",{conversationId,conversationName:getConversationName(conversationId,m.user_id),message});',
'        const message=getMessage(selectMessage.get(messageId),user.id);\n        broadcastMessage(conversationId,user.id,message);',
"new message uses push broadcaster"
)
rep(
'        const message=getMessage(selectMessage.get(messageId),user.id);\n        io.to("conversation:"+conversationId).emit("message:new",{conversationId,message});\n        for(const m of DB.prepare("SELECT user_id FROM members WHERE conversation_id=? AND user_id<>?").all(conversationId,user.id))\n          io.to("user:"+m.user_id).emit("notification:new",{conversationId,conversationName:getConversationName(conversationId,m.user_id),message});',
'        const message=getMessage(selectMessage.get(messageId),user.id);\n        broadcastMessage(conversationId,user.id,message);',
"attachment uses push broadcaster"
)
rep(
'  try { DB.prepare("DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at<=?").run(now()); DB.prepare("DELETE FROM sessions WHERE expires_at<?").run(now()); }',
'''  try {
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
  }''',
"scheduled message and reminder worker"
)
s=s.replace('io.to("conversation:"+conversationId).emit("board:updated",{conversationId});', 'io.to("conversation:"+conversationId).emit("board:updated",{conversationId});')
p.write_text(s)
print("server routes patch written",len(s),"chars")
