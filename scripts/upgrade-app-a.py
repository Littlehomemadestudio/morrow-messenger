from pathlib import Path
p=Path("/home/radin/Projects/NordicMessenger/src/App.jsx")
s=p.read_text()
def rep(old,new,label):
    global s
    n=s.count(old)
    if n!=1: raise SystemExit(f"{label}: expected 1 match, got {n}")
    s=s.replace(old,new,1)
    print("patched",label)

rep(
'import "./styles.css";',
'import "./styles.css";\nimport { TodayPage, NoticeboardPage, PublicProfilePage, IdentityCard, AvailabilityPanel } from "./PlusFeatures.jsx";\nimport { decodeVapidKey, registerMorrowWorker } from "./pwa.js";',
"feature imports"
)
rep(
'const EMPTY_DATA = { conversations: [], contacts: [], saved: [], events: [], tasks: [], memories: [] };',
'const EMPTY_DATA = { conversations: [], contacts: [], saved: [], events: [], tasks: [], memories: [], scheduled: [], reminders: [], dailyNotes: [], sessions: [] };',
"empty data"
)
rep(
'function Avatar({ name = "", size = "", online = false, color }) {\n  return <span className={"avatar avatar--" + (color || avatarColor(name)) + (size ? " avatar--" + size : "")}>\n    {initials(name)}\n    {online && <i className="avatar-presence" />}\n  </span>;\n}',
'''function Avatar({ name = "", size = "", online = false, color, avatarUrl }) {
  return <span className={"avatar avatar--" + (color || avatarColor(name)) + (size ? " avatar--" + size : "")}>
    {avatarUrl ? <img src={avatarUrl} alt="" /> : initials(name)}
    {online && <i className="avatar-presence" />}
  </span>;
}''',
"avatar photos"
)
rep(
'function MessageItem({ message, user, onReply, onEdit, onDelete, onSave, onForward, onReact, onSelect, selected, showAuthor=true, grouped=false }) {',
'function MessageItem({ message, user, onReply, onEdit, onDelete, onSave, onForward, onReact, onRemind, onSelect, selected, showAuthor=true, grouped=false }) {',
"reminder prop on message"
)
rep(
'        <button onClick={() => {onSave(message);setMenu(false);}}><Bookmark size={14}/>{message.bookmarked ? "Remove saved" : "Save message"}</button>',
'        <button onClick={() => {onSave(message);setMenu(false);}}><Bookmark size={14}/>{message.bookmarked ? "Remove saved" : "Save message"}</button>\n        <button onClick={() => {onRemind(message);setMenu(false);}}><Clock3 size={14}/>Remind me later</button>',
"message reminder menu"
)
rep(
'function ConversationView({ conversation, user, data, onSend, onAttach, onVoice, onReply, replyTo, setReplyTo, onMessageAction, onBulkDelete, onVote, onOpenSettings, onOpenShared, onOpenPoll, onOpenEvent, onBack, draft, setDraft, busy, unreadAfter, voiceDraft, onSendVoice, onDiscardVoice, onTyping, typingUsers, connected }) {',
'function ConversationView({ conversation, user, data, onSend, onAttach, onVoice, onReply, onSchedule, onRemind, replyTo, setReplyTo, onMessageAction, onBulkDelete, onVote, onOpenSettings, onOpenShared, onOpenBoard, onOpenPoll, onOpenEvent, onBack, draft, setDraft, busy, unreadAfter, voiceDraft, onSendVoice, onDiscardVoice, onTyping, typingUsers, connected }) {',
"conversation feature props"
)
rep(
'        <button className="icon-button" title="Shared space" onClick={onOpenShared}><FolderHeart size={18}/></button>\n        <button className="icon-button" title="Create poll" onClick={onOpenPoll}><ListChecks size={18}/></button>',
'        <button className="icon-button" title="Noticeboard" onClick={onOpenBoard}><Pin size={18}/></button>\n        <button className="icon-button" title="Shared space" onClick={onOpenShared}><FolderHeart size={18}/></button>\n        <button className="icon-button" title="Create poll" onClick={onOpenPoll}><ListChecks size={18}/></button>',
"noticeboard header"
)
rep(
'onReact={(m,emoji)=>onMessageAction("react",m,emoji)}/>',
'onReact={(m,emoji)=>onMessageAction("react",m,emoji)} onRemind={onRemind}/>',
"remind action passed"
)
rep(
'        <button className="composer-tool composer-extra" title="Create an event" onClick={onOpenEvent}><CalendarPlus size={18}/></button>',
'        <button className="composer-tool composer-extra" title="Create an event" onClick={onOpenEvent}><CalendarPlus size={18}/></button>\n        <button className="composer-tool composer-extra" title="Schedule this message" onClick={onSchedule} disabled={!draft.trim()}><Clock3 size={18}/></button>',
"schedule message composer"
)
rep(
'    newChat:"Start a conversation", group:"Bring people together", poll:"Ask the group", event:"Make a little plan",\n    memory:"Save a shared memory", settings:"Conversation details", forward:"Forward message", addContact:"Find someone by username"',
'    newChat:"Start a conversation", group:"Bring people together", poll:"Ask the group", event:"Make a little plan",\n    memory:"Save a shared memory", settings:"Conversation details", forward:"Forward message", addContact:"Find someone by username", schedule:"Schedule a message", reminder:"Remind me later"',
"modal labels"
)
rep(
'      {modal.type==="memory" && <>',
'''      {modal.type==="schedule" && <><p className="modal-description">Morrow will send this message at the time you choose. You can cancel it from Your day before it sends.</p><label>Message<textarea className="modal-input modal-textarea" value={fields.content||""} onChange={e=>set("content",e.target.value)} placeholder="Write your message..." /></label><label>Send at<input className="modal-input" type="datetime-local" value={fields.sendAt||""} onChange={e=>set("sendAt",e.target.value)}/></label><button className="primary-button" disabled={busy||!fields.content?.trim()||!fields.sendAt} onClick={run}>Schedule message <Clock3 size={15}/></button></>}
      {modal.type==="reminder" && <><p className="modal-description">Choose when Morrow should bring this message back to you.</p><div className="reminder-quoted">{fields.messagePreview}</div><label>Remind me at<input className="modal-input" type="datetime-local" value={fields.remindAt||""} onChange={e=>set("remindAt",e.target.value)}/></label><label>Personal note (optional)<input className="modal-input" value={fields.note||""} onChange={e=>set("note",e.target.value)} placeholder="Why do I need to remember this?"/></label><button className="primary-button" disabled={busy||!fields.remindAt} onClick={run}>Set reminder <Bell size={15}/></button></>}
      {modal.type==="memory" && <>''',
"schedule reminder modals"
)
rep(
'function SettingsPage({ user, onSaveProfile, onLogout, browserNotifications, setBrowserNotifications }) {',
'function SettingsPage({ user, onSaveProfile, onLogout, browserNotifications, setBrowserNotifications, pushEnabled, onEnablePush, sessions=[], onRevokeSession, onExport, onBackup, onUploadAvatar, canInstall, onInstall, toastError }) {',
"settings props"
)
rep(
'    <section className="profile-card"><Avatar name={user.name} size="large"/><div><b>{user.name}</b><span>@{user.username} · Your personal space</span></div><span className="profile-presence">● Here today</span></section>',
'''    <section className="profile-card profile-card-rich"><Avatar name={user.name} size="large" avatarUrl={user.avatarUrl}/><div><b>{user.name}</b><span>@{user.username} · Your personal space</span><label className="avatar-upload">Change profile photo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.target.files?.[0];if(file)onUploadAvatar(file);e.target.value="";}}/></label></div><span className="profile-presence">● Here today</span></section>
    <IdentityCard user={user} toastError={toastError}/>

    <section className="settings-group"><h3>Devices & sessions</h3><div className="surface-card settings-surface">
      <p className="settings-supporting">See where your account is signed in. Revoke a session you no longer recognize.</p>
      {sessions.map((session,index)=><div className="session-row" key={session.id}><div className="session-icon"><ShieldCheck size={17}/></div><div><b>{session.userAgent}</b><small>{session.current?"This device · ":""}Last active {new Date(session.lastSeenAt||session.createdAt).toLocaleString()}</small></div>{session.current?<span className="setting-status">Current</span>:<button className="quiet-icon-button" title="Revoke session" onClick={()=>onRevokeSession(session.id)}><X size={15}/></button>}</div>)}
      {!sessions.length&&<div className="today-empty">No active sessions found.</div>}
    </div></section>''',
"profile settings card"
)
rep(
'      <div className="setting-row"><Bell size={18}/><div><b>Browser notifications</b><span>Get a quiet notification when a new message arrives.</span></div><button className={"toggle"+(browserNotifications?" toggle--on":"")} role="switch" aria-checked={browserNotifications} onClick={setBrowserNotifications}><i/></button></div>',
'      <div className="setting-row"><Bell size={18}/><div><b>Browser notifications</b><span>In-app alerts while Morrow is open.</span></div><button className={"toggle"+(browserNotifications?" toggle--on":"")} role="switch" aria-checked={browserNotifications} onClick={setBrowserNotifications}><i/></button></div>\n      <div className="setting-row"><ShieldCheck size={18}/><div><b>Background push</b><span>Receive messages and reminders even when Morrow is closed.</span></div><button className={"toggle"+(pushEnabled?" toggle--on":"")} role="switch" aria-checked={pushEnabled} onClick={onEnablePush}><i/></button></div>',
"push setting"
)
rep(
'    <section className="settings-group"><h3>About this space</h3>',
'''    <section className="settings-group"><h3>Your data</h3><div className="surface-card settings-surface">
      <div className="setting-static"><FileText size={18}/><div><b>Export my conversations</b><span>Download a readable JSON copy of your Morrow data.</span></div><button className="secondary-button mini-action" onClick={onExport}>Export</button></div>
      {user.isAdmin && <div className="setting-static"><ShieldCheck size={18}/><div><b>Server backup</b><span>Save a consistent SQLite snapshot in the local backups folder.</span></div><button className="secondary-button mini-action" onClick={onBackup}>Create</button></div>}
      {canInstall && <div className="setting-static"><ArrowDownToLine size={18}/><div><b>Install Morrow</b><span>Add Morrow to your home screen or app launcher.</span></div><button className="secondary-button mini-action" onClick={onInstall}>Install</button></div>}
    </div></section>
    <section className="settings-group"><h3>About this space</h3>''',
"settings data actions"
)
rep(
'    {mobile&&<NavItem active={view==="settings"} icon={Settings} label="You" onClick={()=>{setView("settings");setMobileChatOpen(false);}}/>}',
'    {mobile&&<NavItem active={view==="today"} icon={Clock3} label="Today" onClick={()=>{setView("today");setMobileChatOpen(false);}}/>}\n    {mobile&&<NavItem active={view==="settings"} icon={Settings} label="You" onClick={()=>{setView("settings");setMobileChatOpen(false);}}/>}',
"mobile today nav"
)
rep(
'    {!mobile&&<><NavItem active={view==="memories"} icon={Heart} label="Memories" onClick={()=>setView("memories")}/>',
'    {!mobile&&<><NavItem active={view==="today"} icon={Clock3} label="Your day" onClick={()=>{setView("today");setMobileChatOpen(false);}}/><NavItem active={view==="memories"} icon={Heart} label="Memories" onClick={()=>setView("memories")}/>',
"desktop today nav"
)
rep(
'  const inboxView=["chats","groups","archive"].includes(view);',
'  const inboxView=["chats","groups","archive"].includes(view);',
"view flags"
)
p.write_text(s)
print("app patch A written",len(s),"chars")
